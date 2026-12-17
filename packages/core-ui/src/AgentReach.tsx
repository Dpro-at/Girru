// R40 (board 3, 3b): two parts of an agent's page.
// - Rules: what this agent reads before every task (everywhere, its projects, rules naming it); edited in Library › Rules.
// - Memory › Projects it can reach: each project, its level (Read + write / Read / Read · until / None) and why on hover.
//   Changing the level is the agent's own rule for that project's memory, through the same preview + apply
//   (and owner gate) as Settings › Memory › Access, with Undo.
import { useEffect, useState } from 'react';
import type { SessionClient } from './session';
import type { AccessOverview, AccessPreview, EffectiveAccess, WhyStep } from './memory-pages-contract.js';
import { readerChanges, readerWords } from './ChatReadBy';
import type { ReaderAccess } from './ChatReadBy';
import { reaches } from './agent-rules';
import type { Rule, RuleAgent } from './agent-rules';
import { UiIcon } from './ui-icons';
import { tr, trn } from './i18n';

type Req = (method: string, path: string, body?: unknown) => Promise<{ status: number; body: unknown }>;
const reqOf = (client: SessionClient): Req => async (method, path, body) => { const r = await client.request({ method, path, ...(body === undefined ? {} : { body }) } as never); return { status: r.status, body: r.body }; };

/** The rules an agent gets somewhere: active, not paused, and reaching it (everywhere, a project, or naming it). */
export function rulesFor(rules: readonly Rule[], agent: RuleAgent): Rule[] {
  return rules.filter(r => r.status === 'active' && !r.paused && reaches(r, agent, r.projectId ?? null));
}

export function AgentRulesPart({ client, agent, onOpenLibrary }: { client: SessionClient; agent: RuleAgent; onOpenLibrary?: () => void }) {
  const [list, setList] = useState<{ rules: Rule[]; projects: { id: string; name: string }[] } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let on = true;
    const req = reqOf(client);
    void Promise.all([req('GET', '/api/agent-rules'), req('GET', '/api/chat/projects').catch(() => ({ status: 0, body: null }))]).then(([r, p]) => {
      if (!on) return;
      const b = r.body as { rules?: Rule[] } | null;
      const projects = ((p.body as { projects?: { id: string; name?: string }[] } | null)?.projects ?? []).map(x => ({ id: String(x.id), name: String(x.name ?? '') }));
      if (r.status === 200 && Array.isArray(b?.rules)) setList({ rules: b!.rules!, projects }); else setFailed(true);
    }, () => { if (on) setFailed(true); });
    return () => { on = false; };
  }, [client, agent.id]);
  const mine = list ? rulesFor(list.rules, agent) : [];
  const where = (r: Rule) => r.projectId ? list?.projects.find(p => p.id === r.projectId)?.name ?? tr('agent-rules.oneProject') : r.who === 'agents' ? tr('agent-rules.chosenAgents') : tr('agent-rules.everywhere');
  return <div className="ag-part ag-rules-part">
    <div className="ag-head-row"><h3>{tr('agent-rules.rules')}</h3><small className="ag-muted">{tr('agent-reach.whatReads', { name: agent.name })}</small><span className="dk-toolbar-gap"/>{onOpenLibrary && <button type="button" onClick={onOpenLibrary}>{tr('agent-reach.editInLibrary')}</button>}</div>
    {failed ? <p className="ag-muted" role="alert">{tr('agent-reach.rulesCouldNotBeRead')}</p>
      : !list ? <p className="ag-muted" role="status">{tr('agent-rules.loadingTheRules')}</p>
      : !mine.length ? <p className="ag-muted">{tr('agent-reach.noRuleReaches')}</p>
      : <div className="ag-rule-list">{mine.map(r => <div key={r.id} className="ag-rule-row" title={r.when ? tr('agent-rules.when', { when: r.when }) : undefined}><span dir="auto">{r.text}</span><small>{where(r)}</small></div>)}</div>}
  </div>;
}

export type Reach = { key: string; name: string; access: ReaderAccess; until: string | null; why: string };

/** Why an agent has (or lacks) access: the last layer that decided it, in words. */
export function whyWords(steps: readonly WhyStep[], allowed: boolean): string {
  const last = [...steps].reverse().find(s => s.layer !== 'agent-permissions') ?? steps[steps.length - 1];
  if (!last) return '';
  switch (last.layer) {
    case 'agent-project': case 'agent-department': case 'agent-company': return tr('agent-reach.whyException');
    case 'project': return allowed ? tr('agent-reach.whyInProject') : tr('agent-reach.whyNotInProject');
    case 'department': return tr('agent-reach.whyDepartment');
    case 'company': return allowed ? tr('agent-reach.whyCompany') : tr('agent-reach.whyCompanyNo');
    case 'role-template': return tr('agent-reach.whyRole', { name: last.name ?? '' });
    default: return allowed ? tr('agent-reach.whyDefault') : tr('agent-reach.whyNotInProject');
  }
}

export function AgentReach({ client, agentId, name, onDone }: { client: SessionClient; agentId: string; name: string; onDone?: (text: string, undo?: () => void) => void }) {
  const req = reqOf(client);
  const [rows, setRows] = useState<Reach[] | null>(null);
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  useEffect(() => {
    let on = true;
    void (async () => {
      try {
        const t = await req('GET', '/api/memory/scopes/tree');
        const projects = ((t.body as { projects?: { slug: string; name: string; archived?: boolean }[] } | null)?.projects ?? []).filter(p => !p.archived).slice(0, 40);
        const out = await Promise.all(projects.map(async p => {
          const r = await req('GET', `/api/memory/access/effective/${encodeURIComponent(agentId)}?project=${encodeURIComponent(p.slug)}`);
          if (r.status !== 200) return null;
          const k = (r.body as EffectiveAccess).kinds?.project;
          if (!k) return null;
          const until = (r.body as EffectiveAccess).exceptions.filter(x => x.scope === `project:${p.slug}` && x.drawerKind === 'project' && x.endsAt && !x.expired).map(x => x.endsAt!).sort()[0] ?? null;
          return { key: p.slug, name: p.name, access: k.write ? 'write' : k.read ? 'read' : 'none', until, why: whyWords(k.readWhy, k.read) } as Reach;
        }));
        if (on) setRows(out.filter((x): x is Reach => !!x));
      } catch { if (on) setRows([]); }
    })();
    return () => { on = false; };
  }, [client, agentId, tick]);
  const apply = async (changes: unknown[]) => {
    const p = await req('POST', '/api/memory/access/preview', { changes });
    if (p.status !== 200) return false;
    const a = await req('POST', '/api/memory/access/apply', { changes, expectedPreviewHash: (p.body as AccessPreview).previewHash, confirm: true });
    return a.status === 200;
  };
  const set = async (row: Reach, access: ReaderAccess) => {
    if (busy || access === row.access) return;
    setBusy(true); setNote('');
    try {
      const o = await req('GET', '/api/memory/access');
      const { change, undo } = readerChanges(`project:${row.key}`, agentId, access, (o.body as AccessOverview).rules ?? []);
      if (!(await apply([change]))) { setNote(tr('chat-details.accessNotChanged')); return; }
      setTick(n => n + 1);
      const text = access === 'none' ? tr('agent-reach.noLonger', { name, project: row.name }) : tr('agent-reach.nowReads', { name, project: row.name, access: access === 'write' ? tr('chat-details.accessReadWrite') : tr('chat-details.accessRead') });
      onDone?.(text, () => { void apply([undo]).then(() => setTick(n => n + 1)); });
    } catch { setNote(tr('chat-details.accessNotChanged')); }
    finally { setBusy(false); }
  };
  return <>
    <h4 className="ag-sub-head">{tr('agent-reach.projectsItCanReach')}</h4>
    {rows === null ? <p className="ag-muted" role="status">{tr('agent-reach.reading')}</p>
      : !rows.length ? <p className="ag-muted">{tr('agent-reach.noProjects')}</p>
      : <div className="ag-reach-list">{rows.map(r => <div key={r.key} className="ag-reach-row" title={tr('agent-reach.why', { why: r.why })}>
        <UiIcon name="folder" size={14}/><span className="ag-reach-name">{r.name}</span>
        <select aria-label={tr('agent-reach.levelIn', { project: r.name })} value={r.access} disabled={busy} onChange={e => void set(r, e.target.value as ReaderAccess)}>
          <option value="write">{tr('chat-details.accessReadWrite')}</option>
          <option value="read">{r.access === 'read' && r.until ? readerWords({ id: '', name: '', write: false, until: r.until }) : tr('chat-details.accessRead')}</option>
          <option value="none">{tr('agent-reach.none')}</option>
        </select></div>)}</div>}
    <p className="ag-muted fine-print">{tr('agent-reach.hint')}</p>
    {note && <p className="ag-alert" role="alert">{note}</p>}
  </>;
}
