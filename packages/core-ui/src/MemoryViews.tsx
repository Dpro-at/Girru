import { useEffect, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import type { SessionClient } from './session';
import { MemoryItemsController, drawerId } from './memory-items';
import { drawerKinds, memoryTypes } from './agent-card-contract.js';
import type { Drawer, MemoryItem, MemoryType } from './agent-card-contract.js';
import { MemoryPanel } from './SessionPanels';
import { UiIcon } from './ui-icons';
import { ViewTabs } from './ViewTabs';
import { LocalImport } from './LocalImport';
import { MemoryScopesController } from './memory-scopes';
import { ActionDialog, HomeView, OverviewView, ScopeHeader, ScopeRail } from './MemoryHome';
import { MemoryReviewController } from './memory-review';
import { ReviewInbox } from './MemoryReviewInbox';
import { MemoryExplorerController } from './memory-explorer';
import { Explorer } from './MemoryExplorer';
import { MemoryMapController } from './memory-map';
import { KnowledgeMap } from './MemoryMap';
import { MemoryHealthController } from './memory-health';
import { HealthView } from './MemoryHealth';
import { MemoryAccessController } from './memory-access';
import { AccessView } from './MemoryAccess';
import { MemoryHandoffsController } from './memory-handoffs';
import { HandoffsView } from './MemoryHandoffs';
import { MemoryBridgeController } from './memory-bridge';
import { BridgeView } from './MemoryBridge';
import { MemoryMoveController } from './memory-move';
import { MoveDialog } from './MemoryDialogs';
import { tr, trn } from './i18n';

// Id → label key tables; the text is translated where it is shown (`label(TABLE, id)`).
const KIND_LABEL: Record<string, string> = { owner: 'memory-views.kindAboutYou', experience: 'memory-views.kindLessons', project: 'memory-views.kindProject', task: 'memory-views.kindTask', people: 'memory-views.kindPerson' };
const KIND_NAME: Record<string, string> = { project: 'memory-views.projectName', task: 'memory-views.taskName', people: 'memory-views.personName' };
const KIND_PLURAL: Record<string, string> = { project: 'memory-views.kindProjects', task: 'memory-views.kindTasks', people: 'memory-views.kindPeople' };
const KIND_HINT: Record<string, string> = {
  owner: 'memory-views.hintOwner', experience: 'memory-views.hintExperience',
  project: 'memory-views.hintProject', task: 'memory-views.hintTask', people: 'memory-views.hintPeople',
};
const TYPE_LABEL: Record<MemoryType, string> = { fact: 'memory-views.typeFact', event: 'memory-views.typeEvent', context: 'memory-views.typeContext', insight: 'memory-views.typeInsight', preference: 'memory-views.typePreference', skill: 'memory-views.typeSkill', relationship: 'memory-views.typeRelationship', task: 'memory-views.typeTask' };
const label = (table: Readonly<Record<string, string>>, id: string, fallback: string = id): string => (table[id] ? tr(table[id]) : fallback);

/** "About you", "Project: launch", … */
export function drawerLabel(d: Pick<Drawer, 'kind'> & { key?: string }): string {
  return d.key ? `${label(KIND_LABEL, d.kind)}: ${d.key}` : label(KIND_LABEL, d.kind);
}

/** Importance as five short bars (1-10 → 0-5 filled). */
function Importance({ value }: { value: number }) {
  const filled = Math.round(value / 2);
  return <span className="imp" role="img" aria-label={tr('memory-views.importanceOf10', { value: String(value) })}>{[0, 1, 2, 3, 4].map(i => <i key={i} data-on={i < filled || undefined}/>)}</span>;
}

/** One memory, read-only or with actions. */
export function MemoryCard({ item, actions, children, focused }: { item: MemoryItem; actions?: ReactNode; children?: ReactNode; focused?: boolean }) {
  return <article className="memory-card" data-type={item.type} id={`memory-${item.id}`} data-focus={focused || undefined}>
    <header className="memory-card-head">
      <span className="chip">{label(TYPE_LABEL, item.type)}</span>
      <Importance value={item.importance}/>
      <span className="memory-drawer">{drawerLabel(item.drawer)}</span>
      <span className="memory-date">{item.createdAt.slice(0, 10)}</span>
      {actions && <span className="memory-actions">{actions}</span>}
    </header>
    <p className="memory-text" dir="auto">{item.content}</p>
    {children}
  </article>;
}

/**
 * The Memory page (boards M1 + M8): the scope rail on the left (Everything,
 * what waits, pinned, company → departments → projects, people, agents,
 * archived) and the open scope on the right with its views: Overview (the
 * memory home for Everything), Review, Explorer and Import.
 */
export type MemoryTab = 'home' | 'review' | 'explorer' | 'map' | 'handoffs' | 'access' | 'health' | 'bridge' | 'import';
export function MemoryPage({ client, active = false, focus, onOpenChat, onOpenProjects }: { client: SessionClient; active?: boolean; focus?: MemoryFocus | null; onOpenChat?: (conversationId: string) => void; onOpenProjects?: () => void }) {
  const [tab, setTab] = useState<MemoryTab>('home');
  const owner = useSyncExternalStore(client.subscribe, client.getSnapshot, client.getSnapshot).user?.role === 'owner';
  const [c, setC] = useState<MemoryExplorerController>();
  const [scopes, setScopes] = useState<MemoryScopesController>();
  useEffect(() => { const x = new MemoryExplorerController(client); setC(x); return () => x.dispose(); }, [client]);
  useEffect(() => { const x = new MemoryScopesController(client); setScopes(x); return () => x.dispose(); }, [client]);
  const [review, setReview] = useState<MemoryReviewController>();
  const [map, setMap] = useState<MemoryMapController>();
  const [access, setAccess] = useState<MemoryAccessController>();
  useEffect(() => { const x = new MemoryAccessController(client); setAccess(x); return () => x.dispose(); }, [client]);
  const [health, setHealth] = useState<MemoryHealthController>();
  useEffect(() => { const x = new MemoryHealthController(client); setHealth(x); return () => x.dispose(); }, [client]);
  useEffect(() => { const x = new MemoryMapController(client); setMap(x); return () => x.dispose(); }, [client]);
  useEffect(() => { if (active && map && owner && tab === 'map') void map.load(); }, [active, map, owner, tab]);
  const [handoffs, setHandoffs] = useState<MemoryHandoffsController>();
  useEffect(() => { const x = new MemoryHandoffsController(client); setHandoffs(x); return () => x.dispose(); }, [client]);
  useEffect(() => { if (active && handoffs && owner && tab === 'handoffs') void handoffs.load(); }, [active, handoffs, owner, tab]);
  const [bridge, setBridge] = useState<MemoryBridgeController>();
  useEffect(() => { const x = new MemoryBridgeController(client); setBridge(x); return () => x.dispose(); }, [client]);
  useEffect(() => { if (active && bridge && owner && tab === 'bridge') void bridge.load(); }, [active, bridge, owner, tab]);
  const [mover, setMover] = useState<MemoryMoveController>();
  useEffect(() => { if (!c) return; const x = new MemoryMoveController(client, (id, drawer) => c.moved(id, drawer)); setMover(x); return () => x.dispose(); }, [client, c]);
  const [explorerView, setExplorerView] = useState<'table' | 'files'>('table');
  useEffect(() => { if (!scopes) return; const x = new MemoryReviewController(client, () => void scopes.load(true)); setReview(x); return () => x.dispose(); }, [client, scopes]);
  useEffect(() => { if (active && scopes && owner) void scopes.load(); }, [active, scopes, owner]);
  useEffect(() => { if (active && review && owner && tab === 'review') void review.load(); }, [active, review, owner, tab]);
  // Opening the explorer reads the current scope again (agents may have learned meanwhile).
  useEffect(() => { if (active && c && owner && tab === 'explorer') void c.load(); }, [active, c, owner, tab]);
  // CHAT-PRO-02 E: "Open in Memory" from a chat opens the memory's drawer and the memory itself.
  useEffect(() => {
    if (!focus || !c) return;
    setTab('explorer'); setExplorerView('table');
    if ('scope' in focus) { c.setScope(focus.scope); return; }
    c.setScope(focus.drawerId); void c.openMemory(focus.memoryId);
  }, [focus?.n, c]);
  const s = useSyncExternalStore(scopes?.subscribe ?? noop, scopes?.getSnapshot ?? none, scopes?.getSnapshot ?? none);
  // Health & rules shows the review rules of the open scope (company, a department or a project).
  const ruleScope = s?.scope && (s.scope.startsWith('department:') || s.scope.startsWith('project:')) ? s.scope : 'company';
  useEffect(() => { if (active && health && owner && tab === 'health') void health.load(ruleScope); }, [active, health, owner, tab, ruleScope]);
  useEffect(() => { if (active && access && owner && tab === 'access') void access.load(ruleScope); }, [active, access, owner, tab, ruleScope]);
  function pickScope(scope: string) {
    if (!scopes) return;
    if (scope.startsWith('_')) { scopes.toggle(scope); return; }
    if (scope.startsWith('people:') || scope.startsWith('agent:')) { setTab('explorer'); setExplorerView('table'); c?.setScope(scope); return; }
    scopes.select(scope);
    // The explorer and Access follow the scope; the other views stay where they are.
    if (tab === 'explorer') c?.setScope(scope);
  }
  function go(next: 'review' | 'explorer' | 'health' | 'import' | 'map' | 'access', drawer?: string) {
    if (next === 'review' || next === 'explorer' || next === 'import' || next === 'map' || next === 'health' || next === 'access') setTab(next);
    if (next === 'explorer' && c) { setExplorerView('table'); c.setQuery(''); c.setScope(drawer === 'owner' || drawer === 'experience' ? drawer : s?.scope ?? 'company'); }
  }
  const waiting = s?.tree?.company.pendingReviews;
  const tabs: { value: MemoryTab; label: string }[] = [
    { value: 'home', label: s && s.scope !== 'company' ? tr('memory-views.overview') : tr('memory-views.home') }, { value: 'review', label: waiting ? tr('memory-views.review', { waiting: String(waiting) }) : tr('memory-views.review2') }, { value: 'explorer', label: tr('memory-views.explorer') }, { value: 'map', label: tr('memory-views.map') }, { value: 'handoffs', label: tr('memory-views.handoffs') }, { value: 'access', label: tr('memory-views.access') }, { value: 'health', label: tr('memory-views.healthRules') }, { value: 'bridge', label: tr('memory-views.codingApps') },
    ...(owner ? [{ value: 'import' as const, label: tr('memory-views.import') }] : []),
  ];
  return <section className="mem" aria-label={tr('memory-views.memory')}>
    {scopes && owner && <ScopeRail c={scopes} onWaiting={() => setTab('review')} onScope={pickScope}/>}
    <div className="mem-main">
      {(() => {
        const row = <div className="mem-tabs-row">
          <ViewTabs id="memory-view" label={tr('memory-views.memoryViews')} value={tab} onChange={setTab} tabs={tabs}/>
          {owner && <form className="memory-search mem-head-search" role="search" onSubmit={e => { e.preventDefault(); const q = (e.currentTarget.elements.namedItem('q') as HTMLInputElement).value; if (c) { setTab('explorer'); setExplorerView('table'); c.setQuery(q); void c.searchMeaning(); } }}>
            <UiIcon name="search" size={13}/><input name="q" type="search" placeholder={tr('memory-views.searchAllMemoryEnterBy')} aria-label={tr('memory-views.searchMemories')}/>
          </form>}
          {owner && <button type="button" className="primary" onClick={() => { setTab('explorer'); setExplorerView('table'); c?.startAdd(); }}><UiIcon name="plus" size={12}/>{tr('memory-views.addMemory')}</button>}
        </div>;
        return scopes && owner ? <ScopeHeader c={scopes}>{row}</ScopeHeader>
          : <div className="mem-head"><div className="mem-head-row"><h2>{tr('memory-views.memory')}</h2>{!owner && <span className="mem-meta">{tr('memory-views.onlyTheOwnerManagesThe')}</span>}</div>{row}</div>;
      })()}
      {s?.notice && <p className="card-notice" role="status">{s.notice}</p>}
      {scopes && <ActionDialog c={scopes}/>}
      {mover && <MoveDialog c={mover}/>}
      <div id="memory-view-panel" role="tabpanel" aria-labelledby={`memory-view-${tab}`} className="mem-panel">
        {tab === 'home' && scopes && (s?.phase === 'error' ? <p className="empty-note">{s.notice} <button type="button" className="link-button" onClick={() => void scopes.load()}>{tr('memory-views.tryAgain')}</button></p>
          : s?.phase !== 'ready' ? <p className="empty-note" role="status">{tr('memory-views.loadingMemory')}</p>
          : s.scope === 'company' ? <HomeView c={scopes} go={go}/> : <OverviewView c={scopes} go={go}/>)}
        {tab === 'explorer' && <>
          <div className="mem-view-toggle" role="group" aria-label={tr('memory-views.explorerView')}><button type="button" aria-pressed={explorerView === 'table'} onClick={() => setExplorerView('table')}>{tr('memory-views.table')}</button><button type="button" aria-pressed={explorerView === 'files'} onClick={() => setExplorerView('files')}>{tr('memory-views.files')}</button></div>
          {explorerView === 'files' ? <><p className="fine-print">{tr('memory-views.agentFilesAndReviewsEach')}</p><MemoryPanel client={client} active={active && tab === 'explorer'}/></>
            : c ? <Explorer c={c} agents={s?.agents ?? {}} onMove={m => void mover?.open(m)}/> : null}
        </>}
        {tab === 'map' && map && <KnowledgeMap c={map} agents={s?.agents ?? {}} onOpenMemories={name => { if (!c) return; setTab('explorer'); setExplorerView('table'); c.setQuery(name); c.setScope('company'); }}/>}
        {tab === 'access' && access && <AccessView c={access} scope={s?.scope.startsWith('project:') || s?.scope.startsWith('department:') ? s.scope : 'company'} tree={s?.tree ?? null}/>}
        {tab === 'health' && health && <HealthView c={health} conflicts={s?.tree ? s.tree.company.conflicts : null} onReview={() => setTab('review')} onFiles={() => { setTab('explorer'); setExplorerView('files'); }}/>}
        {tab === 'handoffs' && handoffs && <HandoffsView c={handoffs} onOpenChat={onOpenChat}/>}
        {tab === 'bridge' && bridge && <BridgeView c={bridge} onChangeFolder={onOpenProjects ? () => onOpenProjects() : undefined}/>}
        {tab === 'import' && <LocalImport client={client} active={active} onReview={() => setTab('review')}/>}
        {tab === 'review' && review && <ReviewInbox c={review}/>}
      </div>
    </div>
  </section>;
}
const noop = () => () => {};
const none = () => undefined;

/** A memory to show when the page opens from elsewhere (n changes on every request). */
export type MemoryFocus = { drawerId: string; memoryId: string; n: number } | { scope: string; n: number };

export function ItemsView({ c, focused }: { c: MemoryItemsController; focused?: string }) {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  useEffect(() => { if (focused && s.phase === 'ready') document.getElementById(`memory-${focused}`)?.scrollIntoView?.({ block: 'center' }); }, [focused, s.phase, s.open]);
  const [confirm, setConfirm] = useState<string | null>(null);
  if (s.phase === 'error') return <p className="empty-note">{s.notice} <button type="button" className="link-button" onClick={() => void c.load()}>{tr('memory-views.tryAgain')}</button></p>;
  if (s.phase !== 'ready') return <p className="empty-note" role="status">{tr('memory-views.loadingMemory')}{s.loaded !== undefined && ` ${tr('memory-views.loadedOf', { loaded: String(s.loaded), total: String(s.total ?? '…') })}`}</p>;
  const total = s.items.length;
  const kinds = drawerKinds.map(k => ({ kind: k, drawers: s.drawers.filter(d => d.kind === k) }));
  const matches = c.visible();
  const items = matches.slice(s.offset, s.offset + 50);
  const openDrawer = s.open === 'all' ? null : s.drawers.find(d => drawerId(d) === s.open) ?? null;
  const openKind = openDrawer?.kind ?? (s.open === 'all' ? null : s.open.split(':')[0]);
  const readers = openKind ? s.readers[openKind] ?? [] : [];
  return <div className="memory-layout">
    <nav className="drawer-nav" aria-label={tr('memory-views.drawers')}>
      <button type="button" className="drawer-row" aria-current={s.open === 'all' || undefined} onClick={() => c.openDrawer('all')}><span>{tr('memory-views.allMemories')}</span><span className="count">{total}</span></button>
      {kinds.map(({ kind, drawers }) => {
        const single = kind === 'owner' || kind === 'experience';
        const count = drawers.reduce((n, d) => n + d.count, 0);
        return <div key={kind} className="drawer-group">
          {single
            ? <button type="button" className="drawer-row" aria-current={s.open === kind || undefined} onClick={() => c.openDrawer(kind)}><span>{label(KIND_LABEL, kind)}</span><span className="count">{count}</span></button>
            : <><p className="drawer-kind">{label(KIND_PLURAL, kind)}</p>
              {drawers.length === 0 && <p className="drawer-empty">{tr('memory-views.noneYet')}</p>}
              {drawers.map(d => <button key={drawerId(d)} type="button" className="drawer-row nested" aria-current={s.open === drawerId(d) || undefined} onClick={() => c.openDrawer(drawerId(d))}><span><bdi>{d.key}</bdi></span><span className="count">{d.count}</span></button>)}</>}
        </div>;
      })}
    </nav>
    <div className="memory-main">
      <div className="memory-toolbar">
        <div className="memory-title">
          <h3>{s.open === 'all' ? tr('memory-views.allMemories') : drawerLabel(openDrawer ?? { kind: s.open as Drawer['kind'] })}</h3>
          <p className="fine-print">{s.open === 'all' ? tr('memory-views.in', { total: String(total), value: tr('memory.entryNoun', { count: total }), length: String(s.drawers.length), value2: tr('memory-views.drawerNoun', { count: s.drawers.length }) }) : label(KIND_HINT, openKind ?? '', '')}
            {openKind && <> {tr('memory-views.readBy')} {readers.length ? readers.map(n => <span key={n} className="chip">{n}</span>) : tr('memory-views.noAgent')}.</>}</p>
        </div>
        <form className="memory-search" role="search" onSubmit={e => { e.preventDefault(); void c.searchServer(); }}>
          <UiIcon name="search" size={13}/>
          <input type="search" placeholder={tr('memory-views.searchMemoriesEnterSearchesBy')} aria-label={tr('memory-views.searchMemories')} value={s.query} onChange={e => c.setQuery(e.target.value)}/>
        </form>
        <button type="button" className="ghost" onClick={() => void c.load()} disabled={s.busy}>{tr('memory-views.refresh')}</button>
        <button type="button" className="primary" onClick={() => c.startAdd()} disabled={!!s.adding}><UiIcon name="plus" size={12}/>{tr('memory-views.addMemory')}</button>
      </div>
      {s.notice && <p className="card-notice" role="alert">{s.notice}</p>}
      {s.found && <p className="fine-print">{trn('memory-views.foundByMeaning', { length: matches.length })} <button type="button" className="link-button" onClick={() => c.setQuery(s.query)}>{tr('memory-views.showWordMatches')}</button></p>}
      {s.adding && <AddForm c={c}/>}
      {matches.length > 0 && <nav className="memory-pagination" aria-label={tr('memory-views.memoryPages')}>
        <span className="fine-print" role="status">{trn('memory-views.showingOfMemories', { value: s.offset + 1, min: Math.min(s.offset + 50, matches.length), length: matches.length })}</span>
        <button type="button" className="ghost" disabled={s.offset === 0 || s.busy || !!s.editing || !!s.adding} onClick={() => c.movePage(-1)}>{tr('memory-views.previous')}</button>
        <button type="button" className="ghost" disabled={s.offset + 50 >= matches.length || s.busy || !!s.editing || !!s.adding} onClick={() => c.movePage(1)}>{tr('memory-views.next')}</button>
      </nav>}
      {items.length === 0 && !s.adding ? <div className="empty-note">
        <p>{s.query ? tr('memory-views.noMemoryMatches') : tr('memory-views.thisDrawerIsEmpty')}</p>
        {!s.query && <p className="fine-print">{tr('memory-views.agentsAddMemoriesWhileThey')}</p>}
      </div> : <div className="memory-list">{items.map(m => s.editing === m.id
        ? <MemoryCard key={m.id} item={m}>
          <textarea className="memory-edit" rows={Math.min(10, Math.max(3, s.draft.split('\n').length + 1))} value={s.draft} dir="auto" maxLength={50000} onChange={e => c.editDraft(e.target.value)}/>
          <div className="card-actions">
            <label className="field inline"><span>{tr('memory-views.importance')}</span><input type="range" min={1} max={10} value={s.draftImportance} onChange={e => c.editImportance(Number(e.target.value))}/><span>{s.draftImportance}</span></label>
            <button type="button" className="primary" disabled={s.busy || !s.draft.trim()} onClick={() => void c.saveEdit()}>{tr('memory-views.save')}</button>
            <button type="button" className="ghost" onClick={() => c.cancelEdit()}>{tr('memory-views.cancel')}</button>
          </div>
        </MemoryCard>
        : <MemoryCard key={m.id} item={m} focused={m.id === focused} actions={confirm === m.id
          ? <span className="confirm-inline">{tr('memory-views.forgetForGood')}<button type="button" className="link-button danger" onClick={() => { setConfirm(null); void c.forget(m.id); }}>{tr('memory-views.forget')}</button><button type="button" className="link-button" onClick={() => setConfirm(null)}>{tr('memory-views.keep')}</button></span>
          : <>
            <button type="button" className="ghost-action" onClick={() => c.startEdit(m.id)}>{tr('memory-views.edit')}</button>
            <button type="button" className="ghost-action" aria-expanded={!!s.history[m.id]} onClick={() => void c.toggleHistory(m.id)}>{tr('memory-views.history')}</button>
            <button type="button" className="ghost-action" onClick={() => setConfirm(m.id)}>{tr('memory-views.forget')}</button>
          </>}>
          {s.history[m.id] && <ol className="memory-history">{[...s.history[m.id]].sort((x, y) => y.version - x.version).map(v => <li key={v.version}>
            <span className="version-n">v{v.version}</span><span className="chip">{v.change}</span><span className="memory-date">{v.createdAt.slice(0, 16).replace('T', ' ')}</span>
            <p dir="auto">{v.content}</p></li>)}</ol>}
        </MemoryCard>)}</div>}
    </div>
  </div>;
}

function AddForm({ c }: { c: MemoryItemsController }) {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  const a = s.adding!;
  const keyed = a.drawer.kind === 'project' || a.drawer.kind === 'task' || a.drawer.kind === 'people';
  return <form className="memory-card adding" onSubmit={e => { e.preventDefault(); void c.saveAdd(); }} aria-label={tr('memory-views.newMemory')}>
    <div className="field-grid three">
      <label className="field"><span>{tr('memory-views.drawer')}</span>
        <select value={a.drawer.kind} onChange={e => c.editAdd({ drawer: { kind: e.target.value as Drawer['kind'] } })}>
          {drawerKinds.map(k => <option key={k} value={k}>{label(KIND_LABEL, k)}</option>)}</select></label>
      {keyed && <label className="field"><span>{label(KIND_NAME, a.drawer.kind)}</span>
        <input value={a.drawer.key ?? ''} placeholder={a.drawer.kind === 'project' ? tr('memory-views.eGLaunch') : a.drawer.kind === 'people' ? tr('memory-views.eGMona') : tr('memory-views.eGLogo')} maxLength={64} onChange={e => c.editAdd({ drawer: { kind: a.drawer.kind, key: e.target.value } })}/></label>}
      <label className="field"><span>{tr('memory-views.type')}</span>
        <select value={a.type} onChange={e => c.editAdd({ type: e.target.value as MemoryType })}>{memoryTypes.map(t => <option key={t} value={t}>{label(TYPE_LABEL, t)}</option>)}</select></label>
    </div>
    <label className="field"><span>{tr('memory-views.whatToRemember')}</span>
      <textarea rows={3} autoFocus value={a.content} dir="auto" maxLength={50000} onChange={e => c.editAdd({ content: e.target.value })}/></label>
    <div className="card-actions">
      <label className="field inline"><span>{tr('memory-views.importance')}</span><input type="range" min={1} max={10} value={a.importance} onChange={e => c.editAdd({ importance: Number(e.target.value) })}/><span>{a.importance}</span></label>
      <button type="submit" className="primary" disabled={s.busy || !a.content.trim()}>{tr('memory-views.saveMemory')}</button>
      <button type="button" className="ghost" onClick={() => c.cancelAdd()}>{tr('memory-views.cancel')}</button>
    </div>
    <p className="fine-print">{tr('memory-views.importance8OrMoreIs')}</p>
  </form>;
}
