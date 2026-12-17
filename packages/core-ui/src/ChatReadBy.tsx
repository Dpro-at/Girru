// CH18: "Read by" in the chat side panel's From memory part: the agents that read this chat project's memory,
// each with its access (Read + write, Read, Read · until a date). Click an agent = its page › Memory.
// Right-click = Read only / Read + write / Remove access, applied at once (the same preview + apply the
// Memory access page uses, so the same owner gate) with Undo, which puts the agent's own rule back as it was.
import { useEffect, useState } from 'react';
import type { MouseEvent as ReactMouseEvent, KeyboardEvent as ReactKeyboardEvent } from 'react';
import { AgentFace } from './AgentFace';
import { ContextMenu, useMenu } from './desktop-ui';
import type { MenuItem } from './desktop-ui';
import type { SessionClient } from './session';
import type { AccessChange, AccessOverview, AccessPreview, ScopeAgents } from './memory-pages-contract.js';
import { tr, trn } from './i18n';

export type Reader = { id: string; name: string; write: boolean; until: string | null };
export type ReaderAccess = 'read' | 'write' | 'none';

/** "Read + write", "Read", "Read · until Dec 20". */
export function readerWords(r: Reader): string {
  const access = r.write ? tr('chat-details.accessReadWrite') : tr('chat-details.accessRead');
  if (!r.until) return access;
  const day = new Date(r.until).toLocaleDateString('en', { month: 'short', day: 'numeric' });
  return tr('chat-details.accessUntil', { access, date: day });
}

/** The agent's own rule for this project's memory: the change that gives `access`, and the one that puts the old rule back. */
export function readerChanges(scope: string, agentId: string, access: ReaderAccess, rules: AccessOverview['rules']): { change: AccessChange; undo: AccessChange } {
  const old = rules.find(r => r.scope === scope && r.agentId === agentId && r.drawerKind === 'project' && !r.expired);
  const change: AccessChange = { op: 'set_rule', scope, agentId, drawerKind: 'project', read: access === 'none' ? 'deny' : 'allow', write: access === 'write' ? 'allow' : 'deny', endsAt: null, reason: null };
  const undo: AccessChange = old ? { op: 'set_rule', scope, agentId, drawerKind: 'project', read: old.read, write: old.write, endsAt: old.endsAt, reason: old.reason } : { op: 'clear_rule', scope, agentId, drawerKind: 'project' };
  return { change, undo };
}

type Req = (method: string, path: string, body?: unknown) => Promise<{ status: number; body: unknown }>;

export function ChatReadBy({ client, project, onOpenAgentMemory }: { client: SessionClient; project: { id: string; slug: string }; onOpenAgentMemory?: (agentId: string) => void }) {
  const req: Req = async (method, path, body) => { const r = await client.request({ method, path, ...(body === undefined ? {} : { body }) } as never); return { status: r.status, body: r.body }; };
  const [scope, setScope] = useState<string | null>(null);
  const [readers, setReaders] = useState<Reader[] | null>(null);
  const [tick, setTick] = useState(0);
  const [notice, setNotice] = useState<{ text: string; undo?: AccessChange } | null>(null);
  const [busy, setBusy] = useState(false);
  const [all, setAll] = useState(false);
  const menu = useMenu();
  useEffect(() => {
    let on = true;
    void (async () => {
      // A project's memory key is its id (STORE-MAP-01 P3) or, with P3 off, its slug.
      for (const key of [...new Set([project.id, project.slug])]) {
        const s = `project:${key}`;
        try {
          const r = await req('GET', `/api/memory/access/agents?scope=${encodeURIComponent(s)}&column=project&mode=read&limit=50`);
          if (r.status !== 200) continue;
          const b = r.body as ScopeAgents;
          if (on) { setScope(s); setReaders(b.agents.filter(a => a.read).map(a => ({ id: a.id, name: a.name, write: a.write, until: a.until ?? null }))); }
          return;
        } catch { break; }
      }
      if (on) { setScope(null); setReaders(null); }
    })();
    return () => { on = false; };
  }, [client, project.id, project.slug, tick]);

  /** Preview, then apply exactly that preview. */
  const send = async (change: AccessChange): Promise<boolean> => {
    const p = await req('POST', '/api/memory/access/preview', { changes: [change] });
    if (p.status !== 200) return false;
    const a = await req('POST', '/api/memory/access/apply', { changes: [change], expectedPreviewHash: (p.body as AccessPreview).previewHash, confirm: true });
    return a.status === 200;
  };
  const set = async (r: Reader, access: ReaderAccess) => {
    if (!scope || busy) return;
    setBusy(true);
    try {
      const o = await req('GET', '/api/memory/access');
      if (o.status !== 200) { setNotice({ text: tr('chat-details.accessNotChanged') }); return; }
      const { change, undo } = readerChanges(scope, r.id, access, (o.body as AccessOverview).rules);
      const ok = await send(change);
      setNotice(ok ? { text: access === 'none' ? tr('chat-details.accessRemoved', { name: r.name }) : tr('chat-details.accessNow', { name: r.name, access: access === 'write' ? tr('chat-details.accessReadWrite') : tr('chat-details.accessRead') }), undo } : { text: tr('chat-details.accessNotChanged') });
    } catch { setNotice({ text: tr('chat-details.accessNotChanged') }); }
    finally { setBusy(false); setTick(t => t + 1); }
  };
  const undo = async (change: AccessChange) => {
    setBusy(true);
    try { setNotice((await send(change)) ? null : { text: tr('chat-details.accessNotChanged') }); } catch { setNotice({ text: tr('chat-details.accessNotChanged') }); }
    finally { setBusy(false); setTick(t => t + 1); }
  };
  if (!readers) return null;
  const items = (r: Reader): MenuItem[] => [
    ...(onOpenAgentMemory ? [{ label: tr('chat-details.openAgentMemory', { name: r.name }), icon: 'brain' as const, run: () => onOpenAgentMemory(r.id) }, 'sep' as const] : []),
    { label: tr('chat-details.menuReadOnly'), icon: 'eye', run: () => void set(r, 'read') },
    { label: tr('chat-details.menuReadWrite'), icon: 'pencil', run: () => void set(r, 'write') },
    { label: tr('chat-details.menuRemoveAccess'), icon: 'trash', run: () => void set(r, 'none') },
  ];
  const context = (r: Reader) => (e: ReactMouseEvent | ReactKeyboardEvent) => menu.at(e, items(r));
  return <div className="details-readby" aria-busy={busy || undefined}>
    <p className="panel-quiet">{tr('chat-details.readBy')}</p>
    {readers.length ? readers.slice(0, all ? readers.length : 4).map(r => <button key={r.id} type="button" className="details-row" title={tr('chat-details.readerTip')}
      onClick={() => onOpenAgentMemory?.(r.id)} onContextMenu={context(r)} onKeyDown={e => { if ((e.key === 'F10' && e.shiftKey) || e.key === 'ContextMenu') context(r)(e); }}>
      <span className="details-face"><AgentFace className="composer-face" name={r.name} size={24}/></span>
      <span className="pop-text"><b title={r.name}>{r.name}</b></span><span className="panel-end">{readerWords(r)}</span></button>)
      : <p className="panel-quiet">{tr('chat-details.noReaders')}</p>}
    {!all && readers.length > 4 && <button type="button" className="link-button panel-more" onClick={() => setAll(true)}>{trn('chat-details.showMore', { n: readers.length - 4 })}</button>}
    {notice && <p className="panel-quiet" role="status">{notice.text}{notice.undo && <> <button type="button" className="link-button" disabled={busy} onClick={() => void undo(notice.undo!)}>{tr('chat-details.undo')}</button></>}</p>}
    <ContextMenu menu={menu.menu} onClose={menu.close}/>
  </div>;
}
