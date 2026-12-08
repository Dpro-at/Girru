// MEM-UI-01 P1 (boards M1 + M8): the scope rail, the scope header and the
// overview of Everything (the memory home) or of one department / project.
import { useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { MemoryScopesController, effectLines } from './memory-scopes';
import { ago, agentLabel, drawerName, oneLine } from './memory-store';
import type { Health, ProjectAction, TreeProject } from './memory-pages-contract.js';
import { UiIcon } from './ui-icons';
import { tr, trn } from './i18n';

const fmt = (n: number | null | undefined) => (n === null || n === undefined ? '…' : n.toLocaleString('en-US'));
const Dot = ({ health }: { health: Health | 'none' }) => <span className="mem-dot" data-health={health} aria-hidden="true"/>;
const HEALTH_WORD: Record<Health, string> = { ok: 'memory-home.healthOk', attention: 'memory-home.healthAttention', problem: 'memory-home.healthProblem' };

/** Left rail: Everything, what waits, pinned, company → departments → projects, people, agents, archived. */
export function ScopeRail({ c, onWaiting, onScope }: { c: MemoryScopesController; onWaiting: () => void; onScope: (scope: string) => void }) {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  const t = s.tree;
  const q = s.find.trim().toLowerCase();
  const match = (name: string) => !q || name.toLowerCase().includes(q);
  const active = (p: TreeProject) => !p.archived && !p.mergedInto;
  const row = (scope: string, label: ReactNode, count: ReactNode, opts: { health?: Health; depth?: number; caret?: string; onCaret?: () => void; tone?: string } = {}) =>
    <div key={scope + (opts.depth ?? '')} className="mem-rail-row" data-depth={opts.depth || undefined} data-tone={opts.tone}>
      {opts.caret !== undefined && <button type="button" className="mem-caret" aria-label={opts.caret === '▾' ? tr('memory-home.close') : tr('memory-home.open')} aria-expanded={opts.caret === '▾'} onClick={opts.onCaret}>{opts.caret}</button>}
      <button type="button" className="mem-rail-pick" aria-current={s.scope === scope ? 'true' : undefined} onClick={() => onScope(scope)}>
        {opts.health && <Dot health={opts.health}/>}<span className="mem-rail-name">{label}</span><span className="mem-count">{count}</span>
      </button>
    </div>;
  const projects = (t?.projects ?? []).filter(active);
  const pinned = projects.filter(p => p.pinned && match(p.name));
  const archived = (t?.projects ?? []).filter(p => p.archived && match(p.name));
  return <aside className="mem-rail" aria-label={tr('memory-home.memoryScopes')}>
    <div className="mem-rail-top">
      <span className="mem-rail-title">{tr('memory-home.memory')}</span>
      <label className="mem-find"><UiIcon name="search" size={13}/><input aria-label={tr('memory-home.findAScope')} placeholder={tr('memory-home.projectPersonDepartment')} value={s.find} onChange={e => c.setFind(e.target.value)}/></label>
    </div>
    <div className="mem-rail-list">
      {row('company', tr('memory-home.everything'), fmt(t?.company.memories))}
      <div className="mem-rail-row" data-tone="warn"><button type="button" className="mem-rail-pick" onClick={onWaiting}><span className="mem-rail-name">{tr('memory-home.waitingForMe')}</span><span className="mem-count">{fmt(t ? t.company.pendingReviews : null)}</span></button></div>
      {pinned.length > 0 && <p className="mem-rail-label">PINNED</p>}
      {pinned.map(p => row(`project:${p.slug}`, p.name, fmt(p.memories), { health: p.health }))}
      <p className="mem-rail-label">COMPANY</p>
      {(t?.departments ?? []).map(d => {
        const inside = projects.filter(p => p.departmentId === d.id && match(p.name));
        if (q && !inside.length && !match(d.name)) return null;
        const open = s.open.includes(d.id) || !!q;
        return [row(`department:${d.id}`, d.name, `${d.projects} ${d.projects === 1 ? 'project' : 'projects'}`, { health: d.health, caret: inside.length ? (open ? '▾' : '▸') : '', onCaret: () => c.toggle(d.id) }),
          ...(open ? inside.map(p => row(`project:${p.slug}`, p.name, fmt(p.memories), { health: p.health, depth: 1 })) : [])];
      })}
      <p className="mem-rail-label">ALSO</p>
      {(() => {
        const people = (t?.people ?? []).filter(p => match(p.key));
        const open = s.open.includes('_people') || (!!q && people.length > 0);
        return [row('_people', tr('memory-home.people'), fmt(people.reduce((n, p) => n + p.memories, 0)), { caret: people.length ? (open ? '▾' : '▸') : '', onCaret: () => c.toggle('_people') }),
          ...(open ? people.slice(0, 200).map(p => row(`people:${p.key}`, p.key, fmt(p.memories), { health: p.health, depth: 1 })) : [])];
      })()}
      {(() => {
        const agents = Object.entries(s.agents).filter(([, name]) => match(name)).sort((a, b) => a[1].localeCompare(b[1]));
        const open = s.open.includes('_agents') || (!!q && agents.length > 0);
        return [row('_agents', tr('memory-home.agents'), fmt(t?.agents.total), { caret: agents.length ? (open ? '▾' : '▸') : '', onCaret: () => c.toggle('_agents') }),
          ...(open ? agents.slice(0, 200).map(([id, name]) => row(`agent:${id}`, name, '', { depth: 1 })) : [])];
      })()}
      {(() => {
        const open = s.open.includes('_archived') || (!!q && archived.length > 0);
        return [row('_archived', tr('memory-home.archivedProjects'), fmt(t ? t.company.archivedProjects : null), { tone: 'muted', caret: archived.length ? (open ? '▾' : '▸') : '', onCaret: () => c.toggle('_archived') }),
          ...(open ? archived.map(p => row(`project:${p.slug}`, p.name, fmt(p.memories), { depth: 1, tone: 'muted' })) : [])];
      })()}
    </div>
  </aside>;
}

/** Breadcrumb, title, health, Pin and Project actions of the open scope. */
export function ScopeHeader({ c, children }: { c: MemoryScopesController; children?: ReactNode }) {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  const p = c.project();
  const dept = s.tree?.departments.find(d => d.id === (p ? p.departmentId : s.scope.startsWith('department:') ? s.scope.slice(11) : ''));
  const title = p ? p.name : dept && s.scope.startsWith('department:') ? dept.name : tr('memory-home.everything');
  const health = p ? p.health : dept && s.scope.startsWith('department:') ? dept.health : s.tree?.company.health;
  const crumbs = p ? [tr('memory-home.company'), dept?.name ?? tr('memory-home.general')] : s.scope.startsWith('department:') ? [tr('memory-home.company')] : [];
  const [menu, setMenu] = useState(false);
  return <div className="mem-head">
    {crumbs.length > 0 && <span className="mem-crumbs">{crumbs.join(' › ')} › </span>}
    <div className="mem-head-row">
      <h2>{title}</h2>
      {health && <span className="mem-pill" data-health={health}>{tr(HEALTH_WORD[health])}</span>}
      {p && <span className="mem-meta">{trn('memory-home.memoryKeyProjectMemories', { slug: p.slug, fmt: fmt(p.memories) })}{p.archived ? tr('memory-home.archivedKeptNotLoaded') : ''}</span>}
      {p && <div className="mem-head-actions">
        <button type="button" onClick={() => void c.previewAction(p.pinned ? 'unpin' : 'pin')} disabled={s.previewBusy || p.archived}>{p.pinned ? tr('memory-home.unpin') : tr('memory-home.pin')}</button>
        <div className="mem-menu-wrap">
          <button type="button" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(m => !m)}>{tr('memory-home.projectActions')}</button>
          {menu && <ProjectMenu c={c} onClose={() => setMenu(false)}/>}
        </div>
      </div>}
    </div>
    {children}
  </div>;
}

function ProjectMenu({ c, onClose }: { c: MemoryScopesController; onClose: () => void }) {
  const p = c.project()!;
  const pick = (a: ProjectAction) => { onClose(); c.startAction(a); };
  return <div className="mem-menu" role="menu" onKeyDown={e => { if (e.key === 'Escape') onClose(); }}>
    {p.archived
      ? <button type="button" role="menuitem" onClick={() => pick('unarchive')}>Unarchive (load again)</button>
      : <button type="button" role="menuitem" onClick={() => pick('archive')}>{tr('memory-home.archiveMemoryKeptNotLoaded')}</button>}
    <button type="button" role="menuitem" onClick={() => pick('merge')} disabled={p.archived}>{tr('memory-home.mergeIntoAnotherProject')}</button>
    <button type="button" role="menuitem" onClick={() => pick('move')}>{tr('memory-home.moveToAnotherDepartment')}</button>
    <button type="button" role="menuitem" onClick={() => { onClose(); void downloadExport(c); }}>{tr('memory-home.exportAsFiles')}</button>
    <button type="button" role="menuitem" className="danger" onClick={() => pick('forget')}>{tr('memory-home.forgetTheWholeProject')}</button>
  </div>;
}

/** Saves the project's readable memory files as one Markdown file. */
async function downloadExport(c: MemoryScopesController) {
  const out = await c.exportProject();
  if (!out || typeof document === 'undefined') { c.note(out ? '' : tr('memory-home.exportCouldNotBeMade')); return; }
  const text = out.files.map(f => `<!-- ${f.name} -->\n${f.content}`).join('\n\n');
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }));
  const a = document.createElement('a'); a.href = url; a.download = `${out.project}-memory.md`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  c.note(`Exported ${out.files.length} ${out.files.length === 1 ? 'file' : 'files'}.`);
}

/** Preview → confirm for a project action (owner OK; nothing changes before Confirm). */
export function ActionDialog({ c }: { c: MemoryScopesController }) {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  const p = c.project();
  const [target, setTarget] = useState('');
  const [dept, setDept] = useState('');
  const [typed, setTyped] = useState('');
  if (!s.action || !p) return null;
  const a = s.action;
  const needsChoice = (a === 'merge' || a === 'move') && !s.preview;
  const verb: Record<ProjectAction, string> = { pin: tr('memory-home.pin'), unpin: tr('memory-home.unpin'), archive: tr('memory-home.actionArchive'), unarchive: tr('memory-home.actionUnarchive'), move: tr('memory-home.actionMove'), merge: tr('memory-home.actionMerge'), forget: tr('memory-home.actionForget') };
  const forget = a === 'forget';
  return <div className="mem-dialog" role="dialog" aria-modal="false" aria-labelledby="mem-action-title">
    <h3 id="mem-action-title">{verb[a]} “{p.name}”</h3>
    {a === 'merge' && <label>{tr('memory-home.mergeInto')}<select value={target} onChange={e => setTarget(e.target.value)}><option value="">{tr('memory-home.chooseAProject')}</option>
      {(s.tree?.projects ?? []).filter(x => x.slug !== p.slug && !x.archived && !x.mergedInto).map(x => <option key={x.slug} value={x.slug}>{x.name}</option>)}</select></label>}
    {a === 'move' && <label>{tr('memory-home.moveTo')}<select value={dept} onChange={e => setDept(e.target.value)}><option value="">{tr('memory-home.chooseADepartment')}</option>
      {(s.tree?.departments ?? []).filter(d => d.id !== p.departmentId).map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>}
    {needsChoice && <div className="actions"><button type="button" className="primary" disabled={s.previewBusy || (a === 'merge' ? !target : !dept)} onClick={() => void c.previewAction(a, a === 'merge' ? { target } : { departmentId: dept })}>{tr('memory-home.preview')}</button><button type="button" onClick={() => c.cancelAction()}>{tr('memory-home.cancel')}</button></div>}
    {s.previewBusy && !s.preview && <p role="status">{tr('memory-home.checkingWhatChanges')}</p>}
    {s.preview && <>
      <ul className="mem-effects">{effectLines(s.preview).map((l, i) => <li key={i}>{l}</li>)}</ul>
      {s.preview.effects.sample && s.preview.effects.sample.length > 0 && <details><summary>{tr('memory-home.seeTheAgents')}</summary><ul>{s.preview.effects.sample.map(x => <li key={x.agentId + x.project}>{x.agentName}: {x.before.read.join(', ') || 'nothing'} → {x.after.read.join(', ') || 'nothing'}</li>)}</ul></details>}
      {forget && <label>{tr('memory-home.typeTheProjectNameTo')}<input value={typed} onChange={e => setTyped(e.target.value)} placeholder={p.name}/></label>}
      <div className="actions">
        <button type="button" className={forget ? 'danger-solid' : 'primary'} disabled={s.previewBusy || (forget && typed.trim() !== p.name)} onClick={() => void c.applyAction()}>{trn('memory-home.confirm', { toLowerCase: verb[a].toLowerCase() })}</button>
        <button type="button" onClick={() => c.cancelAction()} disabled={s.previewBusy}>{tr('memory-home.cancel')}</button>
      </div>
      <p className="fine-print">{tr('memory-home.nothingChangesUntilYouConfirm')}</p>
    </>}
    {s.previewNotice && <p className="card-notice" role="alert">{s.previewNotice}</p>}
  </div>;
}

/** Everything (board M1): stats, drawers, recently learned; what waits, this week, health, import. */
export function HomeView({ c, go }: { c: MemoryScopesController; go: (tab: 'review' | 'explorer' | 'health' | 'import' | 'map', drawer?: string) => void }) {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  const t = s.tree;
  if (!t) return null;
  const drawers = t.company.drawers;
  const sum = (kind: string) => drawers[kind] ?? 0;
  const total = s.readers._total ?? 0;
  const readBy = (k: string) => (s.readers._total === undefined ? '…' : !s.readers[k] ? tr('memory-home.readByNoAgent') : s.readers[k] === total ? tr('memory-home.readByAllAgents') : tr('memory-home.readByAgents', { count: s.readers[k] }));
  const d = s.doctor;
  return <div className="mem-home">
    <div className="mem-col">
      <div className="mem-stats">
        <Stat label={tr('memory-home.memories')} value={fmt(t.company.memories)} note={s.weekCount === null ? '' : tr('memory-home.thisWeek', { weekCount: String(s.weekCount), value: String(s.weekMore ? '+' : '') })}/>
        <Stat label={tr('memory-home.keptByTopic')} value={fmt(s.topics)} note={tr('memory-home.aNewFactOnA')}/>
        <Stat label={tr('memory-home.peopleProjectsInTheMap')} value={fmt(s.mapEntities)} note={s.mapLinks === null ? '' : tr('memory-home.linkCount', { count: s.mapLinks })} onClick={() => go('map')}/>
        <Stat label={tr('memory-home.waitingForReview')} value={fmt(s.waiting?.total)} note={s.waiting ? `${s.waiting.conflicts} ${s.waiting.conflicts === 1 ? 'conflict' : 'conflicts'}` : ''} warn={!!s.waiting?.total} onClick={() => go('review')}/>
      </div>
      <section className="mem-card">
        <div className="mem-card-head"><h3>{tr('memory-home.drawers')}</h3><span className="fine-print">{tr('memory-home.onlyTheDrawersAReply')}</span></div>
        <div className="mem-drawers">{[['owner', tr('memory-home.aboutYou')], ['project', tr('memory-home.projects')], ['experience', tr('memory-home.lessons')], ['task', tr('memory-home.tasks')], ['people', tr('memory-home.people')]].map(([k, label]) =>
          <button key={k} type="button" className="mem-drawer" onClick={() => go('explorer', k)}><span className="mem-drawer-name">{label}</span><span className="mem-drawer-count">{fmt(sum(k))}</span><span className="fine-print">{trn('memory-home.readBy', { readBy: readBy(k) })}</span></button>)}</div>
      </section>
      <section className="mem-card mem-grow">
        <div className="mem-card-head"><h3>{tr('memory-home.recentlyLearned')}</h3><button type="button" className="link-button" onClick={() => go('explorer')}>{tr('memory-home.openExplorer')}</button></div>
        {s.recent.length === 0 ? <p className="fine-print">{tr('memory-home.nothingLearnedYetAgentsAdd')}</p>
          : s.recent.map(r => <div key={r.id} className="mem-recent"><span className="fine-print">{drawerName(r.drawerId)}</span><span className="mem-recent-text" dir="auto" title={oneLine(r.preview)}>{oneLine(r.preview)}</span><span className="fine-print">{agentLabel(r.sourceAgentId, s.agents) || tr('memory-home.you')}</span><span className="fine-print mem-end">{ago(r.createdAt)}</span></div>)}
      </section>
    </div>
    <aside className="mem-side">
      <button type="button" className="mem-card mem-waiting" onClick={() => go('review')}>
        <span className="mem-warn-label">{tr('memory-home.waitingForYou')}</span>
        <span className="mem-big">{s.waiting ? tr('memory-home.toReview', { total: String(s.waiting.total) }) : '…'}</span>
        {s.waiting && <span className="fine-print">{[`${s.waiting.important} important`, `${s.waiting.conflicts} conflicts`, `${s.waiting.links} new links`, ...(s.waiting.imported ? [`${s.waiting.imported} imported`] : []), ...(s.waiting.files ? [`${s.waiting.files} file edits`] : [])].join(' · ')}</span>}
      </button>
      <section className="mem-card">
        <h3>{tr('memory-home.thisWeek2')}</h3>
        {s.weekly ? <p>{trn('memory-home.learnedUpdatedForgot', { created: s.weekly.totals.created, updated: s.weekly.totals.updated, forgotten: s.weekly.totals.forgotten })}{s.weekly.totals.pending ? tr('memory-home.waitForYou', { pending: String(s.weekly.totals.pending) }) : ''}.</p>
          : <p>{s.weekCount === null ? '…' : tr('memory-home.learnedInTheLast7', { weekCount: String(s.weekCount), value: String(s.weekMore ? '+' : ''), value2: String(s.weekCount === 1 ? 'memory' : 'memories') })}</p>}
        {s.weekly?.text && <details className="mem-weekly"><summary>{tr('memory-home.readTheWeeklySummary')}</summary><p className="mem-weekly-text">{s.weekly.text}</p></details>}
      </section>
      <button type="button" className="mem-card mem-health-card" onClick={() => go('health')}>
        <h3>{tr('memory-home.health')}</h3>
        <span className="mem-line"><span>{tr('memory-home.duplicates')}</span><span data-tone={d?.counts.duplicate ? 'warn' : 'ok'}>{fmt(d?.counts.duplicate)}</span></span>
        <span className="mem-line"><span>{tr('memory-home.missingMeaningIndex')}</span><span data-tone={d && d.counts['embedding-missing'] + d.counts['embedding-stale'] ? 'warn' : 'ok'}>{fmt(d ? d.counts['embedding-missing'] + d.counts['embedding-stale'] : null)}</span></span>
        <span className="mem-line"><span>{tr('memory-home.pastRetention')}</span><span data-tone={d?.counts.expired ? 'warn' : 'ok'}>{fmt(d?.counts.expired)}</span></span>
        <span className="mem-line"><span>{tr('memory-home.cacheHitRate')}</span><span>{s.cacheHit === null ? '—' : `${Math.round(s.cacheHit * 100)}%`}</span></span>
      </button>
      <section className="mem-card">
        <h3>{tr('memory-home.import')}</h3>
        <p>{!s.importStatus ? '…' : s.importStatus.enabled ? tr('memory-home.automaticEveryMinutes', { intervalMinutes: String(s.importStatus.intervalMinutes), value: String(s.importStatus.lastRun ? ` · last run ${ago(new Date(s.importStatus.lastRun).toISOString())} ago` : '') }) : tr('memory-home.automaticImportIsOff')}</p>
        <button type="button" className="link-button" onClick={() => go('import')}>{tr('memory-home.importSettings')}</button>
      </section>
    </aside>
  </div>;
}

function Stat({ label, value, note, warn, onClick }: { label: string; value: string; note: string; warn?: boolean; onClick?: () => void }) {
  const body = <><span className="fine-print">{label}</span><span className="mem-stat-value">{value}</span><span className="fine-print" data-tone={warn ? 'warn' : undefined}>{note}</span></>;
  return onClick ? <button type="button" className="mem-stat" onClick={onClick}>{body}</button> : <div className="mem-stat">{body}</div>;
}

/** A department or a project (board M8): stats, pinned facts, topics; who uses it, actions, rules. */
export function OverviewView({ c, go }: { c: MemoryScopesController; go: (tab: 'review' | 'explorer' | 'access') => void }) {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  const p = c.project();
  const dept = s.scope.startsWith('department:') ? s.tree?.departments.find(d => d.id === s.scope.slice(11)) : undefined;
  const counts = p ?? dept;
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  if (!counts) return <p className="empty-note">{tr('memory-home.thisScopeNoLongerExists')}</p>;
  const inherits = p ? s.tree?.departments.find(d => d.id === p.departmentId)?.name ?? tr('memory-home.general') : tr('memory-home.company');
  const own = s.rules.filter(r => r.scope === s.scope && !r.agentId);
  const exceptions = s.rules.filter(r => r.scope === s.scope && r.agentId);
  return <div className="mem-home">
    <div className="mem-col">
      <div className="mem-stats">
        <Stat label={tr('memory-home.memories')} value={fmt(counts.memories)} note=""/>
        <Stat label={tr('memory-home.topics')} value={fmt(s.topicKeys.length)} note=""/>
        <Stat label={tr('memory-home.learnedThisWeek')} value={s.scopeWeek === null ? '…' : `+${s.scopeWeek}`} note=""/>
        <Stat label={tr('memory-home.waitingForReview')} value={fmt(counts.pendingReviews)} note={counts.conflicts ? tr('memory-home.conflictCount', { count: counts.conflicts }) : ''} warn={!!counts.pendingReviews} onClick={() => go('review')}/>
      </div>
      <section className="mem-card" aria-label={tr('memory-home.pinnedFacts')}>
        <h3>{tr('memory-home.pinnedFactsEveryAgent')} {p ? tr('memory-home.inThisProject') : 'here'} {tr('memory-home.getsTheseFirst')}</h3>
        {s.facts.length === 0 && <p className="fine-print">{tr('memory-home.noPinnedFactsYetAdd')}</p>}
        {s.facts.map(f => <div key={f.id} className="mem-fact">
          {editing?.id === f.id
            ? <form className="mem-fact-edit" onSubmit={e => { e.preventDefault(); void c.editFact(f.id, editing.text).then(ok => { if (ok) setEditing(null); }); }}>
              <input aria-label={tr('memory-home.pinnedFact')} value={editing.text} maxLength={1000} dir="auto" onChange={e => setEditing({ id: f.id, text: e.target.value })}/>
              <button type="submit" className="primary" disabled={s.factsBusy || !editing.text.trim()}>{tr('memory-home.save')}</button><button type="button" onClick={() => setEditing(null)}>{tr('memory-home.cancel')}</button></form>
            : <><span dir="auto" className="mem-fact-text">{f.text}</span>
              {confirmRemove === f.id
                ? <span className="confirm-inline">{tr('memory-home.remove')}<button type="button" className="link-button danger" onClick={() => { setConfirmRemove(null); void c.removeFact(f.id); }}>{tr('memory-home.remove2')}</button><button type="button" className="link-button" onClick={() => setConfirmRemove(null)}>{tr('memory-home.keep')}</button></span>
                : <span className="mem-row-actions"><button type="button" className="link-button" onClick={() => setEditing({ id: f.id, text: f.text })}>{tr('memory-home.edit')}</button><button type="button" className="link-button" onClick={() => setConfirmRemove(f.id)}>{tr('memory-home.remove2')}</button></span>}</>}
        </div>)}
        <form className="mem-fact-add" onSubmit={e => { e.preventDefault(); void c.addFact(draft).then(ok => { if (ok) setDraft(''); }); }}>
          <input aria-label={tr('memory-home.newPinnedFact')} placeholder={tr('memory-home.addAPinnedFact')} value={draft} maxLength={1000} dir="auto" onChange={e => setDraft(e.target.value)}/>
          <button type="submit" disabled={s.factsBusy || !draft.trim()}>{tr('memory-home.pinFact')}</button>
        </form>
      </section>
      <section className="mem-card mem-grow" aria-label={tr('memory-home.topics')}>
        <h3>{tr('memory-home.topics')} {p ? tr('memory-home.inThisProject') : 'here'}</h3>
        {s.topicKeys.length === 0 ? <p className="fine-print">{tr('memory-home.noTopicsYet')}</p>
          : <div className="mem-chips">{s.topicKeys.map(k => <button key={k} type="button" className="mem-chip" onClick={() => go('explorer')}>{k}</button>)}</div>}
      </section>
    </div>
    <aside className="mem-side">
      {p && <section className="mem-card" aria-label={tr('memory-home.whoUsesIt')}>
        <h3>{tr('memory-home.whoUsesIt')}</h3>
        {s.usage === null ? <p className="fine-print">{tr('memory-home.checking')}</p> : s.usage.length === 0 ? <p className="fine-print">{tr('memory-home.noAgentMayReadThis')}</p>
          : s.usage.slice(0, 6).map(u => <span key={u.agentId} className="mem-line"><span>{u.name}</span><span className="fine-print">{u.write ? tr('memory-home.readWrite') : 'read'} · {u.why}</span></span>)}
        {s.usage && <button type="button" className="link-button" onClick={() => go('access')}>{s.usage.length > 6 ? tr('memory-home.more', { value: String(s.usage.length - 6) }) : ''}{trn('memory-home.accessSettingsAgentsChecked', { usageChecked: s.usageChecked })}</button>}
      </section>}
      {p && <section className="mem-card" aria-label={tr('memory-home.projectActions2')}>
        <h3>{tr('memory-home.projectActions2')}</h3>
        <ProjectActionsList c={c} project={p}/>
      </section>}
      <section className="mem-card" aria-label={tr('memory-home.rulesHere')}>
        <h3>{tr('memory-home.rulesHere')}</h3>
        <p>{trn('memory-home.inherits', { inherits: inherits })}{own.length ? '' : tr('memory-home.withNoChangesHere')}.</p>
        {own.map(r => <span key={r.id} className="mem-line" data-tone="warn"><span>{trn('memory-home.override', { drawerKind: r.drawerKind })}</span><span>{trn('memory-home.readWrite2', { read: r.read, write: r.write })}</span></span>)}
        {exceptions.length > 0 && <span className="fine-print">{exceptions.length} agent {exceptions.length === 1 ? 'exception' : 'exceptions'}</span>}
        <button type="button" className="link-button" onClick={() => go('access')}>{tr('memory-home.changeAccess')}</button>
      </section>
    </aside>
  </div>;
}

function ProjectActionsList({ c, project: p }: { c: MemoryScopesController; project: TreeProject }) {
  return <div className="mem-action-list">
    {p.archived ? <button type="button" className="link-button" onClick={() => c.startAction('unarchive')}>Unarchive (load again)</button>
      : <button type="button" className="link-button" onClick={() => c.startAction('archive')}>{tr('memory-home.archiveMemoryKeptNotLoaded')}</button>}
    <button type="button" className="link-button" disabled={p.archived} onClick={() => c.startAction('merge')}>{tr('memory-home.mergeIntoAnotherProject')}</button>
    <button type="button" className="link-button" onClick={() => c.startAction('move')}>{tr('memory-home.moveToAnotherDepartment')}</button>
    <button type="button" className="link-button" onClick={() => void downloadExport(c)}>{tr('memory-home.exportAsFiles')}</button>
    <button type="button" className="link-button danger" onClick={() => c.startAction('forget')}>{tr('memory-home.forgetTheWholeProject')}</button>
  </div>;
}
