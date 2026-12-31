// BOT-CHAT-01 (boards B1–B9): Chat › Bot — the owner's one to one chats, listed by agent.
// The main agent is pinned first; agents follow by department, the head first. A row opens the
// latest direct chat with that agent (or a new one); the main area stays the usual chat.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from 'react';
import type { ConversationsController, Conversation } from './conversations';
import type { SessionClient } from './session';
import { AgentFace } from './AgentFace';
import { UiIcon } from './ui-icons';
import { ContextMenu, Notice, Popover, useMenu } from './desktop-ui';
import type { MenuItem } from './desktop-ui';
import { departmentIcon, departmentTone, tileStyle } from './agent-look';
import { shortTime } from './chat-sidebar-prefs';
import { tr } from './i18n';

export type BotMark = 'main' | 'head' | 'member';
export type BotAgent = Readonly<{ id: string; name: string; department: string | null; departmentId: string | null; mark: BotMark; pinned: boolean; hidden: boolean;
  chat: Readonly<{ id: string; title?: string | null; preview: string; updatedAt: string; running?: true; waiting?: number }> | null }>;
export type BotDepartment = Readonly<{ id: string; name: string; headId: string | null }>;
export type BotData = Readonly<{ agents: readonly BotAgent[]; departments: readonly BotDepartment[] }>;

/** '' = all departments; NONE = agents without a department. Kept for this window while it is open. */
const NONE = '-';
const windowState = { filter: '', folded: new Set<string>(), showHidden: false };

/** Pinned (main agent first, then the owner's pins) and the rest grouped by department, in the server's order. */
export function botGroups(agents: readonly BotAgent[], filter: string, showHidden: boolean): { pinned: BotAgent[]; groups: [string, BotAgent[]][] } {
  const visible = agents.filter(a => (showHidden || !a.hidden || a.mark === 'main')
    && (!filter || a.mark === 'main' || (filter === NONE ? !a.departmentId && !a.department : a.departmentId === filter)));
  const pinned = visible.filter(a => a.mark === 'main' || a.pinned);
  const groups = new Map<string, BotAgent[]>();
  for (const a of visible) {
    if (pinned.includes(a)) continue;
    const key = a.department ?? '';
    groups.set(key, [...(groups.get(key) ?? []), a]);
  }
  return { pinned, groups: [...groups] };
}

/** The agent whose direct chat is open now (the selected row). */
export function selectedAgent(agents: readonly BotAgent[], active: Conversation | undefined, activeId: string | null, draftAgent: string): string | null {
  if (!activeId) return draftAgent || null;
  const byChat = agents.find(a => a.chat?.id === activeId);
  if (byChat) return byChat.id;
  return active && active.agentId && !active.projectId && !active.meeting && !active.parentId ? active.agentId : null;
}

export function BotList({ controller, client, onOpen, onOpenAgent, onHire }: { controller: ConversationsController; client: SessionClient; onOpen: () => void; onOpenAgent?: (id: string) => void; onHire?: () => void }) {
  const s = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const [data, setData] = useState<BotData | null>(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilterState] = useState(windowState.filter);
  const [showHidden, setShowHiddenState] = useState(windowState.showHidden);
  const [folded, setFolded] = useState<ReadonlySet<string>>(windowState.folded);
  const [filterOpen, setFilterOpen] = useState(false);
  const [toast, setToast] = useState<{ id: number; text: string; undo: boolean } | null>(null);
  const undo = useRef<(() => void) | null>(null);
  const menu = useMenu();
  const listRef = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: '', at: 0 });
  const setFilter = (v: string) => { windowState.filter = v; setFilterState(v); };
  const setShowHidden = (v: boolean) => { windowState.showHidden = v; setShowHiddenState(v); };

  const load = useCallback(async () => {
    try {
      const r = await client.request({ method: 'GET', path: '/api/chat/agents' } as never);
      if (r.status !== 200) throw Error(String(r.status));
      setData(r.body as BotData); setFailed(false);
    } catch { setFailed(true); }
  }, [client]);
  // Read again when the chats change (a new direct chat, a reply, an approval that waits).
  const signature = useMemo(() => s.conversations.filter(c => c.agentId && !c.projectId).map(c => `${c.id}:${c.updatedAt}:${c.running ? 1 : 0}:${c.waiting ?? 0}`).join('|'), [s.conversations]);
  useEffect(() => { const t = setTimeout(() => void load(), data ? 400 : 0); return () => clearTimeout(t); }, [load, signature, s.agents.length]);

  const agents = data?.agents ?? [];
  const active = s.conversations.find(c => c.id === s.activeId);
  const selected = selectedAgent(agents, active, s.activeId, s.agentId);
  const { pinned, groups } = botGroups(agents, filter, showHidden);
  const departments = data?.departments ?? [];
  const hiddenCount = agents.filter(a => a.hidden && a.mark !== 'main').length;
  const noDepartment = agents.some(a => !a.departmentId && !a.department && a.mark !== 'main');
  const filterName = filter === NONE ? tr('bot-list.noDepartment') : departments.find(d => d.id === filter)?.name;
  // A department that is gone (renamed, merged) falls back to all departments.
  useEffect(() => { if (filter && data && !filterName) setFilter(''); }, [filter, data, filterName]);

  function open(a: BotAgent, fresh = false) {
    if (a.chat && !fresh) void controller.open(a.chat.id);
    else { controller.newChatIn(''); controller.selectAgent(a.id); }
    onOpen();
  }
  async function savePref(a: BotAgent, change: { pinned?: boolean; hidden?: boolean }, notice?: string) {
    const before = { pinned: a.pinned, hidden: a.hidden };
    const r = await client.request({ method: 'PUT', path: '/api/chat/agents/prefs', body: { agentId: a.id, ...change } } as never).catch(() => null);
    if (r?.status !== 200) { setToast({ id: Date.now(), text: tr('bot-list.couldNotSave'), undo: false }); return; }
    await load();
    if (notice) {
      undo.current = () => { void client.request({ method: 'PUT', path: '/api/chat/agents/prefs', body: { agentId: a.id, ...before } } as never).then(() => load()); };
      setToast({ id: Date.now(), text: notice, undo: true });
    }
  }
  const hide = (a: BotAgent) => { if (a.mark !== 'main') void savePref(a, { hidden: !a.hidden }, a.hidden ? tr('bot-list.shownAgain', { name: a.name }) : tr('bot-list.hidden', { name: a.name })); };
  const earlier = (a: BotAgent) => s.conversations.filter(c => c.agentId === a.id && !c.projectId && !c.meeting && !c.parentId && !c.archived && c.id !== a.chat?.id).slice(0, 5);
  const items = (a: BotAgent): MenuItem[] => {
    const before = earlier(a);
    return [
      { label: tr('bot-list.openChat'), icon: 'message', shortcut: '↩', run: () => open(a) },
      { label: tr('bot-list.newChatWith', { name: a.name }), icon: 'compose', shortcut: '⌥↩', run: () => open(a, true) },
      ...(before.length ? ['sep' as const, ...before.map(c => ({ label: c.title || c.preview || tr('bot-list.earlierChat'), icon: 'history' as const, run: () => { void controller.open(c.id); onOpen(); } }))] : []),
      'sep',
      ...(onOpenAgent ? [{ label: tr('bot-list.openProfile', { name: a.name }), icon: 'person' as const, shortcut: '⌘I', run: () => onOpenAgent(a.id) }, 'sep' as const] : []),
      ...(a.mark === 'main' ? [] : [
        { label: a.pinned ? tr('bot-list.unpin') : tr('bot-list.pin'), icon: 'pin' as const, run: () => void savePref(a, { pinned: !a.pinned }) },
        { label: a.hidden ? tr('bot-list.showInList') : tr('bot-list.hideFromList'), icon: (a.hidden ? 'eye' : 'archive') as 'eye' | 'archive', shortcut: '⌫', run: () => hide(a) },
      ]),
    ];
  };

  function rowKey(e: ReactKeyboardEvent<HTMLButtonElement>, a: BotAgent) {
    const rows = [...(listRef.current?.querySelectorAll<HTMLButtonElement>('.bot-row') ?? [])];
    const at = rows.indexOf(e.currentTarget);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); rows[Math.max(0, Math.min(rows.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus(); return; }
    if (e.key === 'Enter') { e.preventDefault(); open(a, e.altKey); return; }
    if ((e.key === 'F10' && e.shiftKey) || e.key === 'ContextMenu') { menu.at(e, items(a)); return; }
    if ((e.key === 'Backspace' || e.key === 'Delete') && !e.metaKey) { e.preventDefault(); hide(a); return; }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'i' && onOpenAgent) { e.preventDefault(); onOpenAgent(a.id); return; }
    // Typing a name jumps to it, like a Finder list.
    if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey && /\S/.test(e.key)) {
      const now = Date.now();
      typed.current = { text: (now - typed.current.at < 900 ? typed.current.text : '') + e.key.toLowerCase(), at: now };
      rows.find(r => (r.dataset.name ?? '').toLowerCase().startsWith(typed.current.text))?.focus();
    }
  }

  const row = (a: BotAgent) => {
    const role = a.mark === 'main' ? tr('bot-list.mainAgent') : a.mark === 'head' ? tr('bot-list.headOf', { department: a.department ?? '' }) : a.department ?? tr('bot-list.noDepartment');
    // The chip names the role and the group or filter names the department, so the line shows only the chat.
    const line = a.chat?.preview || a.chat?.title || tr('bot-list.noMessagesYet');
    return <button key={a.id} type="button" className="bot-row" data-name={a.name} data-hidden={a.hidden || undefined} aria-current={a.id === selected ? 'true' : undefined}
      title={`${a.name} · ${role}`} onClick={e => open(a, e.altKey)} onContextMenu={(e: ReactMouseEvent) => menu.at(e, items(a))} onKeyDown={e => rowKey(e, a)}>
      <span className="bot-face"><AgentFace name={a.name} agentId={a.id} size={24}/>
        {a.mark === 'main' && <span className="bot-mark main" title={tr('bot-list.mainAgent')}><UiIcon name="star" size={8}/></span>}
        {a.mark === 'head' && <span className="bot-mark head" title={role}><UiIcon name="check" size={8}/></span>}
      </span>
      <span className="bot-row-text">
        <span className="bot-row-name" dir="auto">{a.name}</span>
        <span className="bot-row-sub">{a.mark === 'main' ? <span className="bot-role main">{tr('bot-list.mainAgent')}</span> : a.mark === 'head' ? <span className="bot-role head">{tr('bot-list.head')}</span> : null}<span dir="auto">{line}</span></span>
      </span>
      <span className="bot-row-meta">
        {a.chat && <span className="chat-row-time">{shortTime(a.chat.updatedAt)}</span>}
        {a.chat?.running && <span className="chat-row-working" title={tr('bot-list.workingNow')} aria-label={tr('bot-list.workingNow')}/>}
        {a.chat?.waiting ? <span className="chat-row-waits" title={tr('bot-list.waiting', { count: String(a.chat.waiting) })} aria-label={tr('bot-list.waiting', { count: String(a.chat.waiting) })}>{a.chat.waiting}</span> : null}
      </span>
    </button>;
  };
  const fold = (key: string) => { const next = new Set(folded); if (next.has(key)) next.delete(key); else next.add(key); windowState.folded = next; setFolded(next); };

  const head = <div className="chat-list-head bot-head">
    <span className="chat-list-title">{tr('bot-list.bots')}</span>
    {filter
      ? <span className="bot-filter is-on"><button type="button" data-popover-anchor className="bot-filter-name" title={tr('bot-list.changeDepartment')} onClick={() => setFilterOpen(v => !v)}><UiIcon name={filter === NONE ? 'inbox' : departmentIcon(filterName)} size={12}/><span>{filterName}</span></button>
          <button type="button" className="bot-filter-clear" aria-label={tr('bot-list.showAllDepartments')} title={tr('bot-list.showAllDepartments')} onClick={() => setFilter('')}><UiIcon name="close" size={10}/></button></span>
      : <button type="button" data-popover-anchor className="bot-filter" aria-expanded={filterOpen} title={tr('bot-list.showOneDepartment')} onClick={() => setFilterOpen(v => !v)}><UiIcon name="filter" size={11}/><span>{tr('bot-list.allDepartments')}</span><UiIcon name="chevron-down" size={10}/></button>}
    <Popover open={filterOpen} onClose={() => setFilterOpen(false)} label={tr('bot-list.departments')}>
      <div className="bot-filter-menu" role="menu">
        <button type="button" role="menuitemradio" aria-checked={!filter} onClick={() => { setFilter(''); setFilterOpen(false); }}><UiIcon name="users" size={13}/><span>{tr('bot-list.allDepartments')}</span>{!filter && <UiIcon name="check" size={12}/>}</button>
        <hr/>
        {departments.map(d => <button key={d.id} type="button" role="menuitemradio" aria-checked={filter === d.id} onClick={() => { setFilter(d.id); setFilterOpen(false); }}>
          <span className="bot-dept-tile" style={tileStyle(departmentTone(d.name))}><UiIcon name={departmentIcon(d.name)} size={11}/></span><span>{d.name}</span>{filter === d.id && <UiIcon name="check" size={12}/>}</button>)}
        {noDepartment && <button type="button" role="menuitemradio" aria-checked={filter === NONE} onClick={() => { setFilter(NONE); setFilterOpen(false); }}><UiIcon name="inbox" size={13}/><span>{tr('bot-list.noDepartment')}</span>{filter === NONE && <UiIcon name="check" size={12}/>}</button>}
        {hiddenCount > 0 && <><hr/><button type="button" role="menuitemcheckbox" aria-checked={showHidden} onClick={() => { setShowHidden(!showHidden); setFilterOpen(false); }}><UiIcon name="eye" size={13}/><span>{tr('bot-list.showHidden', { count: String(hiddenCount) })}</span>{showHidden && <UiIcon name="check" size={12}/>}</button></>}
      </div>
    </Popover>
  </div>;

  if (!data) return <div className="bot-list">{failed
    ? <p className="session-empty">{tr('bot-list.couldNotLoad')} <button type="button" className="link-button" onClick={() => void load()}>{tr('bot-list.tryAgain')}</button></p>
    : <p className="session-empty">{tr('bot-list.loading')}</p>}</div>;
  if (!agents.length) return <div className="bot-list bot-empty"><UiIcon name="bot" size={20}/><p>{tr('bot-list.noAgentsYet')}</p>{onHire && <button type="button" className="primary" onClick={onHire}><UiIcon name="plus" size={13}/>{tr('bot-list.hireAnAgent')}</button>}</div>;
  return <div className="bot-list" ref={listRef}>
    {head}
    <div className="bot-rows" role="list" aria-label={tr('bot-list.agents')}>
      {pinned.length > 0 && <section aria-label={tr('bot-list.pinned')}><div className="bot-group"><UiIcon name="pin" size={11}/>{tr('bot-list.pinned')}</div>{pinned.map(row)}</section>}
      {groups.map(([name, list]) => {
        const key = name || NONE, shut = !filter && folded.has(key);
        return <section key={key} aria-label={name || tr('bot-list.noDepartment')}>
          {!filter && <button type="button" className="bot-group" aria-expanded={!shut} onClick={() => fold(key)}><span className="chat-project-chevron" data-open={!shut || undefined}><UiIcon name="chevron" size={10}/></span>{name || tr('bot-list.noDepartment')}</button>}
          {!shut && list.map(row)}
        </section>;
      })}
      {!pinned.length && !groups.length && <p className="session-empty">{tr('bot-list.noAgentsHere')}</p>}
    </div>
    <ContextMenu menu={menu.menu} onClose={menu.close}/>
    <Notice toast={toast} onDone={id => setToast(t => (t?.id === id ? null : t))} onUndo={() => { setToast(null); undo.current?.(); undo.current = null; }}/>
  </div>;
}
