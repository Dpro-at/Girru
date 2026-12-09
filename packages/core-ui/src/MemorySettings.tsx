// Settings › Memory (boards M25–M27, M29, M31 J6, M32 K4): the advanced
// memory options moved out of the Memory window. Rules · Folders and drives ·
// Sources · Documents · Projects · Access · Health and backup · Schedule. Each pane reuses
// the controller the old Memory tabs used, so nothing is lost on the way.
import { CodingAppsController } from './coding-apps';
import { CodingAppsView } from './CodingApps';
import { NightWorkController } from './MemoryNightWork';
import { MemoryHelperSettingsPane } from './MemoryHelperPlace';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useStoreP2, useStoreP3 } from './store-switches';
import type { SessionClient } from './session';
import type {BackgroundMemoryConsentResponse,NativeMemoryProfile} from './memory-encryption-contract.js';
import { MemoryHealthController } from './memory-health';
import { HealthView } from './MemoryHealth';
import { MemoryAccessController } from './memory-access';
import { AccessView } from './MemoryAccess';
import { MemoryBridgeController } from './memory-bridge';
import { BridgeView } from './MemoryBridge';
import { MemoryScopesController } from './memory-scopes';
import { MemoryDesktopController } from './memory-desktop';
import { DiscoveryController } from './discovery-controller';
import { DiscoveryView, FolderTree } from './Discovery';
import { LocalImport } from './LocalImport';
import { FilesView } from './MemoryPlaces';
import { UiIcon } from './ui-icons';
import { MemoryHelperRow } from './MemoryHelper';
import { DocumentsPane } from './MemoryDocuments';
import { Tile, useMenu, ContextMenu, IconButton, Notice, Sheet } from './desktop-ui';
import { OutsideTag, useOutsideProjects, verdictWhy } from './outside-projects';
import type { ProjectGroup } from './memory-desktop-contract.js';
import type { ScopeRules } from './memory-pages-contract.js';
import { tr, trn } from './i18n';

export type MemorySettingsPane = 'rules' | 'folders' | 'sources' | 'documents' | 'projects' | 'access' | 'health' | 'schedule';
export const MEMORY_PANES: ReadonlyArray<{ key: MemorySettingsPane; label: string }> = [
  { key: 'rules', get label() { return tr('memory-settings.rules'); } }, { key: 'folders', get label() { return tr('memory-settings.foldersAndDrives'); } }, { key: 'sources', get label() { return tr('memory-settings.sources'); } }, { key: 'documents', get label() { return tr('memory-settings.documents'); } }, { key: 'projects', get label() { return tr('memory-settings.projects'); } },
  { key: 'access', get label() { return tr('memory-settings.access'); } }, { key: 'health', get label() { return tr('memory-settings.healthAndBackup'); } }, { key: 'schedule', get label() { return tr('memory-settings.memoryHelper'); } },
];

function useOnce<T extends { dispose(): void }>(make: () => T, deps: unknown[]): T | undefined {
  const [x, setX] = useState<T>();
  useEffect(() => { const v = make(); setX(v); return () => v.dispose(); }, deps);
  return x;
}
const use = <S,>(c: { subscribe: (f: () => void) => () => void; getSnapshot: () => S } | undefined) =>
  useSyncExternalStore(c?.subscribe ?? (() => () => {}), c?.getSnapshot ?? (() => undefined as S | undefined), c?.getSnapshot ?? (() => undefined as S | undefined));

export function MemorySettings({ client, pane, onOpenMemory }: { client: SessionClient; pane: MemorySettingsPane; onOpenMemory?: () => void }) {
  const health = useOnce(() => new MemoryHealthController(client), [client]);
  const scopes = useOnce(() => new MemoryScopesController(client), [client]);
  const disc = useOnce(() => new DiscoveryController(client), [client]);
  const ss = use(scopes);
  useEffect(() => { if (scopes && !ss?.tree) void scopes.load(); }, [scopes]);
  useEffect(() => { if (disc && (pane === 'folders' || pane === 'projects' || pane === 'schedule' || pane === 'sources')) { if (disc.getSnapshot().phase === 'idle') void disc.load(); if (pane === 'folders' && !disc.getSnapshot().places.top) void disc.loadPlaces(); } }, [disc, pane]);
  const [files, setFiles] = useState(false);
  const title = MEMORY_PANES.find(p => p.key === pane)?.label ?? tr('memory-settings.memoryTitle');
  return <section className="mem-settings" aria-label={tr('memory-settings.memory', { title: String(title) })}>
    <h3>{title}</h3>
    {pane === 'rules' && health && <RulesPane client={client} health={health} scopes={scopes}/>}
    {pane === 'folders' && disc && <><p className="fine-print">{tr('memory-settings.tickFoldersDrivesOrPartitions')}</p><FolderTree c={disc}/></>}
    {pane === 'sources' && <SourcesPane client={client} disc={disc}/>}
    {pane === 'documents' && <DocumentsPane client={client}/>}
    {pane === 'projects' && scopes && disc && <ProjectsPane client={client} scopes={scopes} disc={disc}/>}
    {pane === 'access' && <AccessPane client={client} tree={ss?.tree ?? null}/>}
    {pane === 'health' && health && <>{files ? <><button type="button" className="link-button" onClick={() => setFiles(false)}>{tr('memory-settings.backToHealthAndBackup')}</button><FilesView client={client} agents={ss?.agents ?? {}} drawers={[{ id: 'owner', name: tr('memory-settings.aboutYou') }, { id: 'experience', name: tr('memory-settings.lessons') }, ...(ss?.tree?.projects ?? []).filter(p => !p.archived && !p.mergedInto && !p.trashedAt).map(p => ({ id: `project:${p.slug}`, name: p.name }))]}/></>
      : <><DataJobs client={client}/><MemoryEncryptionStatus client={client}/><MemoryHelperRow client={client}/><HealthLoader c={health} part="health" onReview={onOpenMemory} onFiles={() => setFiles(true)}/></>}</>}
    {pane === 'schedule' && disc && health && <SchedulePane client={client} disc={disc} health={health}/>}
  </section>;
}

function HealthLoader({ c, part, onReview, onFiles }: { c: MemoryHealthController; part: 'health' | 'rules'; onReview?: () => void; onFiles?: () => void }) {
  const s = use(c);
  useEffect(() => { if (s?.phase === 'idle') void c.load('company'); }, [c]);
  return <HealthView c={c} part={part} conflicts={null} onReview={onReview ?? (() => {})} onFiles={onFiles ?? (() => {})}/>;
}

// ---------------------------------------------------------------- Rules
function RulesPane({ client, health, scopes }: { client: SessionClient; health: MemoryHealthController; scopes?: MemoryScopesController }) {
  const s = use(health); const ss = use(scopes);
  const p2 = useStoreP2(client);
  // The standing rules, read in the chosen language each time the pane draws.
  const STANDING = [
    [tr('memory-settings.standingReadsMemory'), tr('memory-settings.standingReadsMemoryNote')],
    [tr('memory-settings.standingKeepsDesign'), tr('memory-settings.standingKeepsDesignNote')],
    [tr('memory-settings.standingKeepsDocuments'), tr('memory-settings.standingKeepsDocumentsNote')],
    [tr('memory-settings.standingSavesLearned'), tr('memory-settings.standingSavesLearnedNote')],
    [tr('memory-settings.standingFollowsDesign'), tr('memory-settings.standingFollowsDesignNote')],
    [tr('memory-settings.standingLeavesHandoff'), tr('memory-settings.standingLeavesHandoffNote')],
  ] as const;
  /** STORE-MAP-01 P2 (MD4): what agents save, first in the list while the switch is on. */
  const SAVE_ROW = [tr('memory-settings.standingSavesOnly'), tr('memory-settings.standingSavesOnlyNote')] as const;
  const [scope, setScope] = useState('company');
  // How long Trash keeps things: the company's rules (MEM-TRASH-01).
  const [trashDays, setTrashDays] = useState<number | null>(null);
  useEffect(() => { void health.load(scope); }, [health, scope]);
  useEffect(() => { void (async () => { try { const r = await client.request({ method: 'GET', path: '/api/memory/scopes/rules?scope=company' } as never); if (r.status === 200) setTrashDays((r.body as ScopeRules).effective.trashDays); } catch { /* shown as 30 */ } })(); }, [client]);
  const [saved, setSaved] = useState<string | null>(null);
  async function setTrash(days: number) {
    const before = trashDays; setTrashDays(days);
    try {
      const r = await client.request({ method: 'PUT', path: '/api/memory/scopes/rules', body: { scope: 'company', trashDays: days } } as never);
      if (r.status === 200) setSaved(tr('memory-settings.saved')); else { setTrashDays(before); setSaved(tr('memory-settings.notSaved')); }
    } catch { setTrashDays(before); setSaved(tr('memory-settings.notSavedNoConnection')); }
  }
  const projects = (ss?.tree?.projects ?? []).filter(p => !p.archived && !p.mergedInto);
  return <div className="mem-settings-body">
    <label className="settings-row"><span>{trn('memory-settings.rulesFor', { span: <span className="fine-print">{tr('memory-settings.eachProjectOrDepartmentCan')}</span> })}</span>
      <select value={scope} onChange={e => setScope(e.target.value)}><option value="company">{tr('memory-settings.theWholeCompany')}</option>
        {(ss?.tree?.departments ?? []).map(d => <option key={d.id} value={`department:${d.id}`}>{trn('memory-settings.department', { name: d.name })}</option>)}
        {projects.map(p => <option key={p.slug} value={`project:${p.slug}`}>{trn('memory-settings.project', { name: p.name })}</option>)}</select></label>
    {s?.phase === 'ready' ? <HealthView c={health} part="rules" conflicts={null} onReview={() => {}} onFiles={() => {}}/> : <p className="fine-print" role="status">{tr('memory-settings.readingTheRules')}</p>}
    <h4>{tr('memory-settings.archiveOrTrash')}</h4>
    <div className="mem-two"><div><b><UiIcon name="archive" size={13}/> {tr('memory-settings.archived')}</b><p className="fine-print">{tr('memory-settings.keptForGoodNotLoaded')}</p></div>
      <div><b><UiIcon name="trash" size={13}/> {tr('memory-settings.trash')}</b><p className="fine-print">{tr('memory-settings.deletedAgentsNoLongerRead')}</p></div></div>
    <label className="settings-row"><span>{trn('memory-settings.forgetWhatIsInTrash', { span: <span className="fine-print">{tr('memory-settings.emptyTrashIsTheOnly')}</span> })}</span>
      <select value={trashDays ?? 30} disabled={trashDays === null} onChange={e => void setTrash(Number(e.target.value))}><option value={7}>7 days</option><option value={30}>30 days</option><option value={90}>90 days</option><option value={0}>{tr('memory-settings.neverOnItsOwn')}</option></select></label>
    {saved && <p className="fine-print" role="status">{saved}</p>}
    <details className="preference-help"><summary>{tr('memory-settings.defaultProjectBehaviour')}</summary><h4>{tr('memory-settings.whatEveryAgentDoesIn')}</h4>
    <p className="fine-print">{tr('memory-settings.thisComesWithGirruS')}</p>
    <ul className="mem-standing">{(p2 ? [SAVE_ROW, ...STANDING] : STANDING).map(([a, b]) => <li key={a}><UiIcon name="check" size={13}/><span><b>{a}</b><span className="fine-print">{b}</span></span></li>)}</ul>
    <p className="fine-print">{tr('memory-settings.designMdIsWrittenInto')}</p></details>
  </div>;
}

// ---------------------------------------------------------------- Sources
function SourcesPane({ client, disc }: { client: SessionClient; disc?: DiscoveryController }) {
  const [tab, setTab] = useState<'computer' | 'conversations' | 'apps'>('computer');
  const bridge = useOnce(() => new MemoryBridgeController(client), [client]);
  const apps = useOnce(() => new CodingAppsController(client), [client]);
  const unify = use(apps)?.unify === true;
  useEffect(() => { if (tab === 'apps' && bridge) void bridge.load(); if (tab === 'apps' && apps) void apps.load(); }, [tab, bridge, apps]);
  return <div className="mem-settings-body">
    <p className="fine-print">{tr('memory-settings.chooseWhereMemoryComesFrom')}</p>
    <div className="dk-segmented" role="group" aria-label={tr('memory-settings.sources')}>{([['computer', 'memory-settings.sourcesOnThisComputer'], ['conversations', 'memory-settings.sourcesConversations'], ['apps', 'memory-settings.sourcesCodingApps']] as const).map(([v, l]) => <button key={v} type="button" aria-pressed={tab === v} onClick={() => setTab(v)}>{tr(l)}</button>)}</div>
    {tab === 'computer' && <AutomaticMemoryImport client={client}/>}
    {tab === 'computer' && disc && <><DiscoveryView c={disc} active kinds={['memory', 'note', 'tool', 'design', 'database']} noFolders/>
      <p className="fine-print">{tr('memory-settings.skillsMcpServersAndSsh')}</p></>}
    {tab === 'conversations' && <LocalImport client={client} active onReview={() => {}}/>}
    {/* MEM-UNIFY-01 (board M42): with the shared memory on, the open list of apps; the connection and folders move under it. */}
    {tab === 'apps' && bridge && apps && unify && <CodingAppsView c={apps} details={<BridgeView c={bridge}/>}/>}
    {tab === 'apps' && bridge && !unify && <><p className="fine-print">{tr('memory-settings.whenYouAllowMemoryFrom')}</p><BridgeView c={bridge}/></>}
  </div>;
}

// ---------------------------------------------------------------- Projects
function ProjectsPane({ client, scopes, disc }: { client: SessionClient; scopes: MemoryScopesController; disc: DiscoveryController }) {
  const ss = use(scopes); const ds = use(disc);
  const desk = useOnce(() => new MemoryDesktopController(client), [client]);
  const dk = use(desk);
  const menu = useMenu();
  useEffect(() => { if (desk) void desk.loadGroups(); }, [desk]);
  // REPO-TRUST-01 (board R1): someone else's repositories are listed apart, under the owner's projects.
  const trust = useOutsideProjects(client);
  const [toast, setToast] = useState<{ id: number; text: string; undo: boolean } | null>(null);
  const undo = useRef<(() => Promise<void>) | null>(null);
  const [adding, setAdding] = useState(false);
  const trustIdOf = (p: { slug: string; name: string }) => trust?.getSnapshot().view?.projects.find(v => v.projectId === p.slug)?.projectId
    ?? trust?.getSnapshot().view?.projects.find(v => v.name === p.name)?.projectId ?? null;
  async function setOutside(id: string, name: string, outside: boolean) {
    const u = await trust?.set(id, outside);
    if (!u) { setToast({ id: Date.now(), text: tr('memory-settings.notChangedTryAgain'), undo: false }); return; }
    undo.current = u;
    setToast({ id: Date.now(), text: outside ? `${name} is on Outside projects` : `${name} is trusted`, undo: true });
  }
  const outsideList = (trust?.getSnapshot().view?.projects ?? []).filter(v => v.outside);
  // MR3: library folders (Go module folder, node_modules…) are never projects; one can come back.
  const notProjects = ss?.tree?.notProjects ?? [];
  const [showAllLibs, setShowAllLibs] = useState(false);
  async function setKind(slug: string, name: string, kind: 'project' | 'library') {
    if (!(await scopes.setProjectKind(slug, kind))) { setToast({ id: Date.now(), text: tr('memory-settings.notChangedTryAgain'), undo: false }); return; }
    undo.current = async () => { await scopes.setProjectKind(slug, kind === 'project' ? 'library' : 'project'); };
    setToast({ id: Date.now(), text: kind === 'project' ? `${name} is a project again` : `${name} moved to Not projects`, undo: true });
  }
  const libName = (p: { slug: string; name: string }) => /^(.*?)-v\d+-\d+-\d+/.exec(p.name)?.[1] || p.name;
  const projects = (ss?.tree?.projects ?? []).filter(p => !p.archived && !p.mergedInto && !trust?.isOutside(trustIdOf(p)));
  const groups: readonly ProjectGroup[] = Array.isArray(dk?.groups) ? dk!.groups as readonly ProjectGroup[] : [];
  const roots = ds?.view?.roots ?? [];
  const foldersOf = (slug: string, name: string) => roots.filter(r => (r.project ?? '').toLowerCase() === slug || r.name.toLowerCase() === name.toLowerCase());
  const row = (p: typeof projects[number]) => {
    const rs = foldersOf(p.slug, p.name);
    return <li key={p.slug} className="mem-project" onContextMenu={e => menu.at(e, [
      ...groups.filter(g => !g.projects.includes(p.slug)).map(g => ({ label: tr('memory-settings.moveTo', { name: String(g.name) }), icon: 'group' as const, run: () => void desk?.moveToGroup(p.slug, g.id) })),
      ...(rs.some(r => r.group) ? [{ label: tr('memory-settings.separate'), icon: 'diff' as const, run: () => { const r = rs.find(x => x.group); if (r) void disc.separate(r.id); } }] : []),
      ...(rs.length ? [{ label: tr('memory-settings.mergeWithAnotherFolder'), icon: 'folder' as const, run: () => disc.startMerge([rs[0].id], p.name) }] : []),
      ...(trustIdOf(p) ? ['sep' as const, { label: tr('memory-settings.putOnOutsideProjects'), icon: 'shield' as const, run: () => void setOutside(trustIdOf(p)!, p.name, true) }] : []),
      ...(!p.chatProject ? ['sep' as const, { label: tr('memory-settings.notAProject'), icon: 'archive' as const, run: () => void setKind(p.slug, p.name, 'library') }] : []),
    ])}>
      <Tile name={p.name}/><span className="mem-project-name"><b>{p.name}</b><span className="fine-print">{p.memories} memories</span></span>
      <span className="mem-project-folders">{rs.length ? rs.flatMap(r => r.group ? r.group.members.map(m => <span key={m.id} className="fine-print dk-path" title={m.path}>{trn('memory-settings.joinedByYou', { path: m.path })}</span>) : [<span key={r.id} className="fine-print dk-path" title={r.path ?? ''}>{r.path ?? r.name} · {r.path ? tr('memory-settings.thisComputer') : tr('memory-settings.olderComputerNoFolderHere')}</span>]) : <span className="fine-print">{tr('memory-settings.noFolderFoundYet')}</span>}</span>
    </li>;
  };
  const grouped = new Set(groups.flatMap(g => g.projects));
  const sugg = ds?.view?.suggestions ?? [];
  return <div className="mem-settings-body">
    <p className="fine-print">{tr('memory-settings.groupsOfProjectsAClient')}</p>
    {sugg.map(s => <div key={s.key} className="dk-ask"><p>{trn('memory-settings.sameProjectAnd', { b: <b>{s.a.name}</b>, b2: <b>{s.b.name}</b> })}{s.reason ? <span className="fine-print"> · {s.reason}</span> : null}</p>
      <div className="actions"><button type="button" className="primary" onClick={() => disc.startMerge([s.a.id, s.b.id], s.a.name)}>{tr('memory-settings.join')}</button><button type="button" onClick={() => void disc.dismissSuggestion(s)}>{tr('memory-settings.notTheSame')}</button></div></div>)}
    {ds?.merge && <div className="dk-ask"><label className="dk-field">{tr('memory-settings.oneProjectNamed')}<input value={ds.merge.name} onChange={e => disc.setMerge({ name: e.target.value })}/></label>
      <label className="dk-field">{tr('memory-settings.withFolder')}<select value="" onChange={e => { if (e.target.value) disc.setMerge({ ids: [...ds.merge!.ids, e.target.value] }); }}><option value="">{tr('memory-settings.addAFolder')}</option>{roots.filter(r => r.id !== 'computer' && !ds.merge!.ids.includes(r.id)).map(r => <option key={r.id} value={r.id}>{r.name}{r.path ? ` · ${r.path}` : ''}</option>)}</select></label>
      <p className="fine-print">{trn('memory-settings.foldersTheFoldersStayWhere', { length: ds.merge.ids.length })}</p>
      <div className="actions"><button type="button" onClick={() => disc.cancelMerge()}>{tr('memory-settings.cancel')}</button><button type="button" className="primary" disabled={ds.merge.ids.length < 2 || !ds.merge.name.trim()} onClick={() => void disc.merge()}>{tr('memory-settings.join')}</button></div></div>}
    {ds?.result && <p className="fine-print" role="status">{ds.result}</p>}
    {groups.map(g => <section key={g.id} className="mem-group"><h4><Tile name={g.name}/>{g.name}{g.label ? <span className="fine-print"> · {g.label}</span> : null}</h4><ul className="mem-projects">{projects.filter(p => g.projects.includes(p.slug)).map(row)}</ul></section>)}
    <section className="mem-group">{groups.length > 0 && <h4>{tr('memory-settings.notInAGroup')}</h4>}<ul className="mem-projects">{projects.filter(p => !grouped.has(p.slug)).map(row)}</ul></section>
    {dk?.groups === 'missing' && <p className="fine-print">{tr('memory-settings.groupsOfProjectsArriveWith')}</p>}
    <p className="fine-print">{tr('memory-settings.rightClickAProjectMove')}</p>
    {notProjects.length > 0 && <section className="mem-group not-projects-group" aria-label={tr('memory-settings.notProjects')}>
      <h4><UiIcon name="archive" size={14}/>{tr('memory-settings.notProjects')}<span className="fine-print"> · {notProjects.length} library {notProjects.length === 1 ? 'folder' : 'folders'}</span></h4>
      <p className="fine-print">{tr('memory-settings.codeThatWasDownloadedFor')}</p>
      <ul className="mem-projects">{(showAllLibs ? notProjects : notProjects.slice(0, 8)).map(p => <li key={p.slug} className="mem-project" onContextMenu={e => menu.at(e, [{ label: tr('memory-settings.itSAProject'), icon: 'check', run: () => void setKind(p.slug, libName(p), 'project') }])}>
        <Tile name={libName(p)}/><span className="mem-project-name"><b>{libName(p)}</b><span className="fine-print">{p.notProjectReason ?? tr('memory-settings.downloadedCode')}</span></span>
        <span className="outside-actions"><button type="button" onClick={() => void setKind(p.slug, libName(p), 'project')}>{tr('memory-settings.itSAProject')}</button></span>
      </li>)}</ul>
      {notProjects.length > 8 && <button type="button" className="link-button" onClick={() => setShowAllLibs(v => !v)}>{showAllLibs ? tr('memory-settings.showFewer') : tr('memory-settings.showAll', { length: String(notProjects.length) })}</button>}
    </section>}
    {trust && !trust.getSnapshot().off && <section className="mem-group outside-group" aria-label={tr('memory-settings.outsideProjects')}>
      <h4><UiIcon name="shield" size={14}/>{tr('memory-settings.outsideProjects')}</h4>
      <p className="fine-print">{tr('memory-settings.someoneElseSRepositoriesTheir')}</p>
      {outsideList.length ? <ul className="mem-projects">{outsideList.map(v => <li key={v.projectId} className="mem-project outside-row" onContextMenu={e => menu.at(e, [{ label: tr('memory-settings.trustIt'), icon: 'check', run: () => void setOutside(v.projectId, v.name ?? tr('memory-settings.project2'), false) }])}>
        <Tile name={v.name ?? tr('memory-settings.project2')}/><span className="mem-project-name"><b>{v.name ?? tr('memory-settings.project2')}<OutsideTag store={trust} projectId={v.projectId}/></b><span className="fine-print">{verdictWhy(v)}</span></span>
        <span className="outside-actions"><button type="button" onClick={() => void setOutside(v.projectId, v.name ?? tr('memory-settings.project2'), false)}>{tr('memory-settings.trustIt')}</button></span>
      </li>)}</ul> : <p className="fine-print">{tr('memory-settings.noneAProjectWhoseFolder')}</p>}
      <p className="fine-print outside-accounts">{tr('memory-settings.yourAccounts')} {(trust.getSnapshot().view?.owners ?? []).map((o, i) => <span key={`${o.host}/${o.name}`}>{i ? ' · ' : ''}<b title={o.host}>{o.name}</b>{!o.builtIn && <IconButton icon="close" label={tr('memory-settings.stopCountingAsYours', { name: String(o.name) })} onClick={() => void trust.removeAccount(o.name, o.host)}/>}</span>)} · <button type="button" className="link-button" onClick={() => setAdding(true)}>{tr('memory-settings.addAnAccount')}</button></p>
    </section>}
    {adding && trust && <AddAccountSheet onClose={() => setAdding(false)} onAdd={async (name, host) => { setAdding(false); if (!(await trust.addAccount(name, host))) setToast({ id: Date.now(), text: tr('memory-settings.accountNotAdded'), undo: false }); }}/>}
    <Notice toast={toast} onUndo={() => { void undo.current?.(); undo.current = null; setToast(null); }} onDone={id => setToast(t => (t?.id === id ? null : t))}/>
    <ContextMenu menu={menu.menu} onClose={menu.close}/>
  </div>;
}

// ---------------------------------------------------------------- Access
function AccessPane({ client, tree }: { client: SessionClient; tree: import('./memory-pages-contract.js').ScopeTree | null }) {
  const access = useOnce(() => new MemoryAccessController(client), [client]);
  const [scope, setScope] = useState('company');
  useEffect(() => { if (access) void access.load(scope); }, [access, scope]);
  return <div className="mem-settings-body">
    <p className="fine-print">{tr('memory-settings.whichAgentsMayReadAnd')}</p>
    <label className="settings-row"><span>{tr('memory-settings.for')}</span><select value={scope} onChange={e => setScope(e.target.value)}><option value="company">{tr('memory-settings.theWholeCompany')}</option>
      {(tree?.departments ?? []).map(d => <option key={d.id} value={`department:${d.id}`}>{trn('memory-settings.department', { name: d.name })}</option>)}
      {(tree?.projects ?? []).filter(p => !p.archived).map(p => <option key={p.slug} value={`project:${p.slug}`}>{trn('memory-settings.project', { name: p.name })}</option>)}</select></label>
    {access && <AccessView c={access} scope={scope} tree={tree}/>}
  </div>;
}

// ---------------------------------------------------------------- Schedule
function SchedulePane({ client, disc, health }: { client: SessionClient; disc: DiscoveryController; health: MemoryHealthController }) {
  const ds = use(disc); const hs = use(health);
  // MEM-READ-01 MR9: night work replaces the every 15/30/60-minute imports while it is on.
  const night = useMemo(() => new NightWorkController(client as never), [client]);
  // Stop its 2-second reading while night work runs once the pane closes.
  useEffect(() => () => night.dispose(), [night]);
  const ns = useSyncExternalStore(night.subscribe, night.getSnapshot, night.getSnapshot);
  const nightOn = ns.settings?.enabled !== false;
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => { if (hs?.phase === 'idle') void health.load('company'); }, [health]);
  const v = ds?.view; const id = hs?.importDraft;
  return <div className="mem-settings-body">
    <p className="fine-print">{tr('memory-settings.theMemoryHelperHowMuch')}</p>
    <MemoryHelperSettingsPane client={client} night={night}/>
    <label className="settings-row"><span>{trn('memory-settings.readThisComputerAgain', { span: <span className="fine-print">{tr('memory-settings.findsNewAndChangedFiles')}</span> })}</span>
      <select value={v ? (v.settings.watch ? v.settings.intervalMinutes : 0) : 0} disabled={!v} onChange={e => { const n = Number(e.target.value); void disc.setWatch(n > 0, (n || v!.settings.intervalMinutes) as 15 | 30 | 60); }}>
        <option value={0}>{tr('memory-settings.onlyWhenIScan')}</option><option value={15}>{tr('memory-settings.every15Minutes')}</option><option value={30}>{tr('memory-settings.every30Minutes')}</option><option value={60}>{tr('memory-settings.every60Minutes')}</option></select></label>
    {nightOn ? <p className="fine-print">{tr('memory-settings.importsOfProjectNotesAnd')}</p> : <><AutomaticMemoryImport client={client}/>
    <label className="settings-row"><span>{tr('memory-settings.importFromOtherAgentsConversations')}</span>
      <select value={id ? (id.enabled ? id.intervalMinutes : 0) : 0} disabled={!id} onChange={e => { const n = Number(e.target.value); health.editImport(n ? { enabled: true, intervalMinutes: n as 15 | 30 | 60 } : { enabled: false }); void health.saveRules().then(() => setNote(tr('memory-settings.saved'))); }}>
        <option value={0}>{tr('memory-settings.off')}</option><option value={15}>{tr('memory-settings.every15Minutes')}</option><option value={30}>{tr('memory-settings.every30Minutes')}</option><option value={60}>{tr('memory-settings.every60Minutes')}</option></select></label></>}
    <p className="fine-print">{tr('memory-settings.theWeeklySummaryTimeIs')}</p>
    {(note || ds?.result) && <p className="fine-print" role="status">{note ?? ds?.result}</p>}
  </div>;
}


type AutomaticSettings = {
  enabled: boolean; intervalMinutes: 15 | 30 | 60; status?: string;
  lastImported?: number; lastProposed?: number; notice?: string;
};

function AutomaticMemoryImport({ client }: { client: SessionClient }) {
  const [settings, setSettings] = useState<AutomaticSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  useEffect(() => {
    if (busy) return;
    let live = true;
    async function load() {
      try {
        const response = await client.request({ method: 'GET', path: '/api/memory/import/local/automatic' } as never);
        if (!live) return;
        if (response.status !== 200) { setError(tr('memory-settings.automaticImportSettingsAreUnavailable')); return; }
        setSettings((response.body as { settings: AutomaticSettings }).settings);
        setError(null);
      } catch { if (live) setError(tr('memory-settings.cannotConnectToAutomaticImport')); }
    }
    void load();
    const timer = setInterval(() => void load(), 15000);
    return () => { live = false; clearInterval(timer); };
  }, [client, busy]);
  async function save(value: number) {
    if (!settings || busy) return;
    setBusy(true); setSaveError(null);
    try {
      const response = await client.request({ method: 'PUT', path: '/api/memory/import/local/automatic', body: {
        enabled: value > 0, intervalMinutes: value || settings.intervalMinutes,
      } } as never);
      if (response.status === 200) setSettings((response.body as { settings: AutomaticSettings }).settings);
      else setSaveError(tr('memory-settings.notSavedPreviousUnchanged'));
    } catch { setSaveError(tr('memory-settings.notSavedCheckConnection')); }
    finally { setBusy(false); }
  }
  return <section aria-label={tr('memory-settings.automaticMemoryImport')}>
    <label className="settings-row"><span>{trn('memory-settings.automaticallyImportMemoryFiles', { span: <span className="fine-print">{tr('memory-settings.findRecognizedMemoryAndProject')}</span> })}</span>
      <select disabled={!settings || busy} value={settings?.enabled ? settings.intervalMinutes : 0} onChange={e => void save(Number(e.target.value))}>
        <option value={0}>{tr('memory-settings.off')}</option><option value={15}>{tr('memory-settings.every15Minutes')}</option><option value={30}>{tr('memory-settings.every30Minutes')}</option><option value={60}>{tr('memory-settings.every60Minutes')}</option>
      </select></label>
    <p className="fine-print">{tr('memory-settings.skillsMcpConnectionsAndSsh')}</p>
    <p className="fine-print" role="status">{saveError ?? error ?? (settings ? settings.notice || (settings.enabled ? tr('memory-settings.automaticImport', { value: String(settings.status ?? 'idle') }) : tr('memory-settings.automaticImportIsOff')) : tr('memory-settings.loadingAutomaticImportSettings'))}</p>
  </section>;
}

const JOB_LABEL: Readonly<Record<string, { icon: 'database' | 'history'; label: string }>> = {
  vectors: { icon: 'database', get label() { return tr('memory-settings.fasterMemorySearchSmallerStored'); } },
  sources: { icon: 'history', get label() { return tr('memory-settings.whereEachMemoryCameFrom'); } },
};
/**
 * STORE-MAP-01 P3 (FD4d): long data jobs after an update run in the background
 * and never block Girru; one quiet part here while any is not done.
 */
function DataJobs({ client }: { client: SessionClient }) {
  const p3 = useStoreP3(client);
  const [jobs, setJobs] = useState<Array<{ id: string; done: number; total: number }> | null>(null);
  useEffect(() => {
    if (!p3) return;
    let live = true, timer: ReturnType<typeof setTimeout> | undefined;
    const read = async () => {
      try {
        const r = await client.request({ method: 'GET', path: '/api/memory/scopes/jobs' } as never);
        if (!live) return;
        const list = r.status === 200 ? (r.body as { jobs: Array<{ id: string; done: number; total: number }> }).jobs : [];
        setJobs(list);
        if (list.some(j => j.done < j.total)) timer = setTimeout(() => void read(), 5000);
      } catch { /* shown as nothing */ }
    };
    void read();
    return () => { live = false; if (timer) clearTimeout(timer); };
  }, [client, p3]);
  if (!p3 || !jobs?.length || jobs.every(j => j.done >= j.total)) return null;
  return <section className="mem-jobs" aria-label={tr('memory-settings.dataJobsAfterTheUpdate')}><h4>{tr('memory-settings.dataJobsAfterTheUpdate')}</h4>
    <ul>{jobs.map(j => <li key={j.id}><UiIcon name={JOB_LABEL[j.id]?.icon ?? 'database'} size={14}/><span>{JOB_LABEL[j.id]?.label ?? j.id}</span>
      <span className="fine-print">{j.done >= j.total ? tr('memory-settings.done') : tr('memory-settings.resumesAfterARestart', { value: String(j.total ? Math.floor((j.done / j.total) * 100) : 0) })}</span></li>)}</ul>
    <p className="fine-print">{tr('memory-settings.girruWorksNormallyMeanwhileA')}</p></section>;
}

/** REPO-TRUST-01: an account (or group) whose repositories count as the owner's own. */
function AddAccountSheet({ onClose, onAdd }: { onClose: () => void; onAdd: (name: string, host: string) => void }) {
  const [name, setName] = useState('');
  const [host, setHost] = useState('github.com');
  const ok = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}(\/[A-Za-z0-9][A-Za-z0-9._-]{0,99}){0,4}$/.test(name.trim()) && !name.includes('..') && /^[A-Za-z0-9][A-Za-z0-9.-]{0,252}$/.test(host.trim());
  return <Sheet title={tr('memory-settings.anAccountOfYours')} onClose={onClose} actions={<><button type="button" onClick={onClose}>{tr('memory-settings.cancel')}</button><button type="button" className="primary" disabled={!ok} onClick={() => onAdd(name.trim(), host.trim().toLowerCase())}>{tr('memory-settings.add')}</button></>}>
    <label className="dk-field">{tr('memory-settings.accountOrGroup')}<input autoFocus value={name} placeholder="my-org" onChange={e => setName(e.target.value)}/></label>
    <label className="dk-field">{tr('memory-settings.site')}<input value={host} onChange={e => setHost(e.target.value)}/></label>
    <p className="fine-print">{tr('memory-settings.repositoriesOfThisAccountOn')}</p>
  </Sheet>;
}


function MemoryEncryptionStatus({client}:{client:SessionClient}){
 const [status,setStatus]=useState<'loading'|'unavailable'|'prepared'|'locked'>('loading');
 const [ids,setIds]=useState<string[]>([]),[review,setReview]=useState<{id:string;kind:'addition'|'conflict'|'import';entries?:Array<{content:string;type:string;importance:number}>;before:string|null;reviewHash:string;content:string;type:string;importance:number}|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const [importText,setImportText]=useState('');
 const [graphMemories,setGraphMemories]=useState<Array<{id:string;label:string}>>([]);
 const revision=useRef(0);useEffect(()=>()=>{revision.current++;},[client]);
 const request=async(path:string,body?:unknown)=>{const at=++revision.current;setBusy(true);setNotice('');try{const response=await client.request((body===undefined?{method:'GET',path}:{method:'POST',path,body}) as never);if(at!==revision.current)return;if(response.status!==200)throw Error('Unavailable');if(path.endsWith('/decision')){const result=response.body as {memoryId?:string;memoryIds?:string[]};const accepted=result.memoryIds??(result.memoryId?[result.memoryId]:[]);if(accepted.length)setGraphMemories(accepted.map((id,index)=>({id,label:(review?.entries?.[index]?.content??review?.content??tr('memory-settings.approvedMemory')).replace(/\s+/g,' ').slice(0,120)})));setReview(null);setIds(current=>current.filter(id=>!path.includes('/'+id+'/')));setNotice(tr('memory-settings.decisionSaved'));}else if(path.endsWith('/import')){setImportText('');setReview(null);setIds(current=>[...new Set([...current,(response.body as {proposalId:string}).proposalId])]);setNotice(tr('memory-settings.encryptedImportQueuedOpenThe'));}else if(path.endsWith('/proposals')){setReview(null);setIds((response.body as {ids:string[]}).ids);}else setReview(response.body as NonNullable<typeof review>);}catch{if(at===revision.current){setReview(null);setNotice(tr('memory-settings.reviewUnavailableReloadTheProposal'));}}finally{if(at===revision.current)setBusy(false);}};
 useEffect(()=>{let live=true;setStatus('loading');setImportText('');setGraphMemories([]);setIds([]);setReview(null);setNotice('');setBusy(false);void client.request({method:'GET',path:'/api/memory/encryption/status'} as never).then(response=>{
  if(!live)return;const body=response.body as {state?:string;activationReady?:boolean};
  setStatus(response.status!==200||body.activationReady!==false?'unavailable':body.state==='ready'?'prepared':'locked');
 }).catch(()=>{if(live)setStatus('unavailable');});return()=>{live=false;};},[client]);
 return <section className="mem-jobs" aria-label={tr('memory-settings.memoryEncryption')}><h4>{tr('memory-settings.memoryEncryption')}</h4><NativeMemoryProfiles client={client}/><BackgroundMemoryConsent client={client}/><p className="fine-print">{status==='loading'?tr('memory-settings.readingEncryptionAvailability'):status==='prepared'?tr('memory-settings.preparedOnTheExplicitlySelected'):status==='locked'?tr('memory-settings.theSelectedEncryptedMemorySession'):tr('memory-settings.encryptionIsNotAvailableFor')}</p>
  {status==='prepared'&&<><EncryptedDocumentStatus client={client}/><EncryptedDocumentImport client={client}/><label>{tr('memory-settings.importTextForEncryptedReview')}<textarea aria-label={tr('memory-settings.textForEncryptedMemoryReview')} value={importText} maxLength={512*1024} disabled={busy} onChange={event=>setImportText(event.target.value)}/></label><button type="button" disabled={busy||!importText.trim()} onClick={()=>void request('/api/memory/encryption/import',{text:importText,format:'text',drawer:'owner'})}>{tr('memory-settings.queueTextForReview')}</button><button type="button" className="link-button" disabled={busy} onClick={()=>void request('/api/memory/encryption/proposals')}>{tr('memory-settings.reviewPendingMemories')}</button>
   {ids.length>0&&<ul>{ids.map(id=><li key={id}><button type="button" className="link-button" disabled={busy} onClick={()=>void request('/api/memory/encryption/proposals/'+encodeURIComponent(id))}>{trn('memory-settings.openProposal', { id: id })}</button></li>)}</ul>}
   {review&&<section aria-label={tr('memory-settings.reviewedMemoryChange')}>{review.kind==='conflict'&&<><h5>{tr('memory-settings.existingMemory')}</h5><p style={{whiteSpace:'pre-wrap'}}>{review.before}</p><h5>{tr('memory-settings.proposedMemory')}</h5></>}{review.kind==='import'?<><h5>{trn('memory-settings.importedAdditions', { length: review.entries?.length })}</h5>{review.entries?.map((entry,index)=><div key={index}><p className="fine-print">{trn('memory-settings.importance', { type: entry.type, importance: entry.importance })}</p><p style={{whiteSpace:'pre-wrap'}}>{entry.content}</p></div>)}</>:<><p className="fine-print">{trn('memory-settings.importance', { type: review.type, importance: review.importance })}</p><p style={{whiteSpace:'pre-wrap'}}>{review.content}</p></>}
    <button type="button" disabled={busy} onClick={()=>void request('/api/memory/encryption/proposals/'+encodeURIComponent(review.id)+'/decision',{decision:'approve',reviewHash:review.reviewHash})}>{review.kind==='conflict'?tr('memory-settings.keepProposedMemory'):review.kind==='import'?tr('memory-settings.approveAllImportedAdditions'):tr('memory-settings.approveAddition')}</button>{' '}
    <button type="button" disabled={busy} onClick={()=>void request('/api/memory/encryption/proposals/'+encodeURIComponent(review.id)+'/decision',{decision:'reject',reviewHash:review.reviewHash})}>{review.kind==='conflict'?tr('memory-settings.keepExistingMemory'):review.kind==='import'?tr('memory-settings.rejectImport'):tr('memory-settings.rejectAddition')}</button>
   </section>}
   {graphMemories.length>0&&<EncryptedGraphReview client={client} memories={graphMemories}/>}
  </>}{notice&&<p role="status" className="fine-print">{notice}</p>}</section>;
}


function NativeMemoryProfiles({client}:{client:SessionClient}){
 const [profiles,setProfiles]=useState<NativeMemoryProfile[]>([]),[source,setSource]=useState<{sourceId:string;name:string;mode:string}|null>(null),[prepared,setPrepared]=useState<(NativeMemoryProfile&{reviewNonce:string})|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[available,setAvailable]=useState<boolean|null>(null);const revision=useRef(0);
 const invoke=async(action:'profiles'|'select-source-copy'|'prepare-new-profile'|'activate-profile',body?:unknown)=>{const response=await client.request((action==='profiles'?{method:'GET',path:'/api/memory/encryption/native/profiles'}:{method:'POST',path:'/api/memory/encryption/native/'+action,body}) as never);if(response.status!==200)throw Error('Native preparation unavailable');return response.body;};
 const refresh=async()=>{const at=++revision.current;setBusy(true);setNotice('');try{const rows=await invoke('profiles');if(at!==revision.current)return;if(!Array.isArray(rows))throw Error('Invalid profile list');setProfiles(rows as NativeMemoryProfile[]);setAvailable(true);}catch{if(at===revision.current){setAvailable(false);setNotice(tr('memory-settings.nativeEncryptedProfilePreparationIs'));}}finally{if(at===revision.current)setBusy(false);}};
 useEffect(()=>{setProfiles([]);setSource(null);setPrepared(null);setAvailable(null);void refresh();return()=>{revision.current++;};},[client]);
 const choose=async()=>{const at=++revision.current;setBusy(true);setNotice('');setSource(null);setPrepared(null);try{const selected=await invoke('select-source-copy',{}) as {sourceId:string;name:string;mode:string};if(at===revision.current){setSource(selected);setAvailable(true);setNotice(tr('memory-settings.copySelectedPreparationStillRequires'));}}catch{if(at===revision.current)setNotice(tr('memory-settings.noVerifiedCopyWasSelected'));}finally{if(at===revision.current)setBusy(false);}};
 const prepare=async(sourceId:string|null)=>{const at=++revision.current;setBusy(true);setNotice('');setPrepared(null);try{const result=await invoke('prepare-new-profile',{sourceId}) as NativeMemoryProfile&{reviewNonce:string};if(at===revision.current){setPrepared(result);setProfiles(rows=>[...rows.filter(row=>row.profileId!==result.profileId),result]);setAvailable(true);setNotice(tr('memory-settings.profilePreparedReviewAndActivate'));}}catch{if(at===revision.current)setNotice(tr('memory-settings.preparationDidNotCompleteThe'));}finally{if(at===revision.current)setBusy(false);}};
 const activate=async(profile:NativeMemoryProfile&{reviewNonce:string}|null=prepared)=>{if(!profile)return;const at=++revision.current,request={profileId:profile.profileId,reviewNonce:profile.reviewNonce};setBusy(true);setNotice('');setPrepared(null);try{const result=await invoke('activate-profile',request) as {profileId:string;state:'active'};if(at===revision.current){setProfiles(rows=>rows.map(row=>row.profileId===result.profileId?{...row,state:'active',activationReady:true,reviewNonce:undefined}:row));setNotice(tr('memory-settings.encryptedProfileActivatedAfterNative'));}}catch{if(at===revision.current)setNotice(tr('memory-settings.activationWasRefusedOrInterrupted'));}finally{if(at===revision.current)setBusy(false);}};
 return <section aria-label={tr('memory-settings.encryptedProfilePreparation')}><h5>{tr('memory-settings.privateEncryptedProfiles')}</h5><p className="fine-print">{tr('memory-settings.prepareANewEmptyProfile')}</p><button type="button" className="link-button" disabled={busy} onClick={()=>void refresh()}>{busy?tr('memory-settings.working'):tr('memory-settings.refreshProfiles')}</button>{available&&<><button type="button" disabled={busy} onClick={()=>void prepare(null)}>{tr('memory-settings.prepareEmptyProfile')}</button>{' '}<button type="button" disabled={busy} onClick={()=>void choose()}>{tr('memory-settings.choosePreparedCopy')}</button>{source&&<p className="fine-print">{trn('memory-settings.selectedCopy', { name: source.name })} {source.mode==='plaintext-fresh-owner-reimport'?tr('memory-settings.newContentReimportRequiresOwner'):tr('memory-settings.currentEncryptedAuthorityAndCustody')} <button type="button" disabled={busy} onClick={()=>void prepare(source.sourceId)}>{tr('memory-settings.prepareFromThisCopy')}</button></p>}</>}{profiles.length>0&&<ul>{profiles.map(profile=><li key={profile.profileId}>{profile.name} · {profile.state==='requires-native-revalidation'?tr('memory-settings.requiresNativeRevalidation'):profile.state}{profile.state==='requires-native-revalidation'&&profile.reviewNonce&&<button type="button" disabled={busy} onClick={()=>void activate({...profile,reviewNonce:profile.reviewNonce!})}>{tr('memory-settings.reviewAndResume')}</button>}{profile.profileId===prepared?.profileId&&<button type="button" disabled={busy} onClick={()=>void activate()}>{tr('memory-settings.reviewAndActivate')}</button>}</li>)}</ul>}{notice&&<p role="status" className="fine-print">{notice}</p>}</section>;
}


function EncryptedDocumentStatus({client}:{client:SessionClient}){
 const [value,setValue]=useState<{documentsNeedOwnerReimport:boolean;pendingImports:number;sources:Array<{id:string;kind:string;refId:string;files:number;chunks:number;documentsNeedOwnerReimport:boolean;invalidatedFileCount:number;invalidatedChunkCount:number}>}|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');const revision=useRef(0);
 const refresh=async()=>{const at=++revision.current;setBusy(true);setValue(null);setNotice('');try{const response=await client.request({method:'GET',path:'/api/memory/encryption/documents/status'} as never);if(at!==revision.current)return;if(response.status!==200)throw Error('Unavailable');setValue(response.body as NonNullable<typeof value>);}catch{if(at===revision.current)setNotice(tr('memory-settings.documentReviewStatusIsUnavailable'));}finally{if(at===revision.current)setBusy(false);}};
 useEffect(()=>{void refresh();return()=>{revision.current++;};},[client]);
 return <section aria-label={tr('memory-settings.encryptedDocumentReviewStatus')}><h5>{tr('memory-settings.indexedDocuments')}</h5>{value?.documentsNeedOwnerReimport&&<p role="status">{tr('memory-settings.documentsNeedANewOwner')}</p>}{value&&<><p className="fine-print">{trn('memory-settings.documentImportsWaitingForReview', { pendingImports: value.pendingImports })}</p>{value.sources.some(source=>source.documentsNeedOwnerReimport)&&<ul>{value.sources.filter(source=>source.documentsNeedOwnerReimport).map(source=><li key={source.id}>{trn('memory-settings.filesAndChunksNeedReview', { kind: source.kind, refId: source.refId, invalidatedFileCount: source.invalidatedFileCount, invalidatedChunkCount: source.invalidatedChunkCount })}</li>)}</ul>}</>}<button type="button" className="link-button" disabled={busy} onClick={()=>void refresh()}>{busy?tr('memory-settings.readingDocumentStatus'):tr('memory-settings.refreshDocumentStatus')}</button>{notice&&<p role="status" className="fine-print">{notice}</p>}</section>;
}


type EncryptedDocumentPreview={admissionId:string;reviewHash:string;state:string;file:string;bytes:number;pages:number|null;unreadable:string|null;contents:Array<{heading:string|null;page:number|null;text:string}>;confirmation:string};
function EncryptedDocumentImport({client}:{client:SessionClient}){
 const [preview,setPreview]=useState<EncryptedDocumentPreview|null>(null),[busy,setBusy]=useState(false),[confirmed,setConfirmed]=useState(false),[notice,setNotice]=useState('');const revision=useRef(0);
 useEffect(()=>()=>{revision.current++;},[client]);
 const request=async(path:string,body:unknown)=>{const result=await client.request({method:'POST',path,body} as never);if(result.status!==200)throw Error('Unavailable');return result.body;};
 const choose=async()=>{const at=++revision.current;setBusy(true);setPreview(null);setConfirmed(false);setNotice('');try{const picked=await request('/api/memory/encryption/native/pick-document',{}) as {fileId:string;name:string};if(at!==revision.current)return;const result=await request('/api/memory/encryption/document-imports',{fileId:picked.fileId}) as EncryptedDocumentPreview;if(at===revision.current)setPreview(result);}catch{if(at===revision.current)setNotice(tr('memory-settings.documentSelectionOrPreviewDid'));}finally{if(at===revision.current)setBusy(false);}};
 const decide=async(decision:'approve'|'reject')=>{if(!preview||decision==='approve'&&!confirmed)return;const at=++revision.current,selected=preview;setBusy(true);setNotice('');try{await request('/api/memory/encryption/document-imports/'+encodeURIComponent(selected.admissionId)+'/decision',{decision,reviewHash:selected.reviewHash,...(decision==='approve'?{confirmation:selected.confirmation}:{})});if(at===revision.current){setPreview(null);setConfirmed(false);setNotice(decision==='approve'?tr('memory-settings.theReviewedDocumentSnapshotWas'):tr('memory-settings.documentImportRejected'));}}catch{if(at===revision.current){setPreview(null);setConfirmed(false);setNotice(tr('memory-settings.documentDecisionWasRefusedSelect'));}}finally{if(at===revision.current)setBusy(false);}};
 return <section aria-label={tr('memory-settings.importAnEncryptedDocument')}><h5>{tr('memory-settings.reviewADocumentSnapshot')}</h5><p className="fine-print">{tr('memory-settings.chooseAProjectOrAgent')}</p><button type="button" disabled={busy} onClick={()=>void choose()}>{busy?tr('memory-settings.working'):tr('memory-settings.chooseDocument')}</button>{preview&&<><h5>{preview.file}</h5><p className="fine-print">{preview.bytes} bytes{preview.pages!==null?tr('memory-settings.pages', { pages: String(preview.pages) }):''}</p>{preview.unreadable&&<p role="status">{trn('memory-settings.theDocumentCouldNotBe', { unreadable: preview.unreadable })}</p>}<div style={{maxHeight:320,overflow:'auto'}}>{preview.contents.map((chunk,index)=><article key={index}>{chunk.heading&&<h6>{chunk.heading}</h6>}{chunk.page!==null&&<p className="fine-print">{trn('memory-settings.page', { page: chunk.page })}</p>}<p style={{whiteSpace:'pre-wrap'}}>{chunk.text}</p></article>)}</div><label><input type="checkbox" checked={confirmed} disabled={busy} onChange={event=>setConfirmed(event.target.checked)}/> {tr('memory-settings.importThisDisplayedContentAs')}</label><button type="button" disabled={busy||!confirmed||preview.unreadable!==null} onClick={()=>void decide('approve')}>{tr('memory-settings.approveDocumentSnapshot')}</button>{' '}<button type="button" disabled={busy} onClick={()=>void decide('reject')}>{tr('memory-settings.reject')}</button></>}{notice&&<p role="status" className="fine-print">{notice}</p>}</section>;
}


function EncryptedGraphReview({client,memories}:{client:SessionClient;memories:Array<{id:string;label:string}>}){
 const [review,setReview]=useState<{memoryId:string;reviewHash:string;entities:Array<{name:string;kind:string;aliases?:string[]}>;links:Array<{from:string;to:string;type:string}>}|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const generation=useRef(0);useEffect(()=>{generation.current++;setReview(null);setNotice('');setBusy(false);return()=>{generation.current++;};},[client,memories]);
 const request=async(id:string,decision?:'approve'|'reject')=>{const at=++generation.current,selected=review;setBusy(true);setNotice('');try{
  if(decision&&(!selected||selected.memoryId!==id))throw Error('Review required');const path='/api/memory/encryption/graph/'+encodeURIComponent(id)+(decision?'/decision':'');
  const response=await client.request((decision?{method:'POST',path,body:{decision,reviewHash:selected!.reviewHash}}:{method:'GET',path}) as never);if(at!==generation.current)return;if(response.status!==200)throw Error('Unavailable');
  if(decision){setReview(null);setNotice(decision==='approve'?tr('memory-settings.relationshipsApprovedForEncryptedRecall'):tr('memory-settings.relationshipsExcludedFromEncryptedRecall'));}else setReview(response.body as NonNullable<typeof review>);
 }catch{if(at===generation.current){setReview(null);setNotice(tr('memory-settings.relationshipReviewUnavailableOpenIt'));}}finally{if(at===generation.current)setBusy(false);}};
 return <section aria-label={tr('memory-settings.encryptedRelationshipReview')}><h5>{tr('memory-settings.reviewMemoryRelationships')}</h5><p className="fine-print">{tr('memory-settings.onlyRelationshipsYouApproveAre')}</p>
  <ul>{memories.map(memory=><li key={memory.id}><button type="button" className="link-button" disabled={busy} onClick={()=>void request(memory.id)}>{memory.label||tr('memory-settings.approvedMemory')}</button></li>)}</ul>
  {review&&<><ul>{review.entities.map(entity=><li key={entity.name}>{entity.name} · {entity.kind}{entity.aliases?.length?tr('memory-settings.alsoNamed', { join: String(entity.aliases.join(', ')) }):''}</li>)}</ul><ul>{review.links.map((link,index)=><li key={index}>{link.from} → {link.type.replace(/_/g,' ')} → {link.to}</li>)}</ul>
   <button type="button" disabled={busy} onClick={()=>void request(review.memoryId,'approve')}>{tr('memory-settings.approveDisplayedRelationships')}</button>{' '}<button type="button" disabled={busy} onClick={()=>void request(review.memoryId,'reject')}>{tr('memory-settings.excludeRelationships')}</button>
  </>}{notice&&<p className="fine-print" role="status">{notice}</p>}
 </section>;
}

function BackgroundMemoryConsent({client}:{client:SessionClient}){
 const [choices,setChoices]=useState<Array<{kind:'task'|'agent-cron';id:string;label:string}>>([]),[selected,setSelected]=useState(''),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[ready,setReady]=useState(false);const revision=useRef(0);
 useEffect(()=>()=>{revision.current++;},[]);
 const request=async(method:'GET'|'POST',suffix:string,body?:unknown)=>{const response=await client.request({method,path:'/api/memory/encryption/native/'+suffix,...(body===undefined?{}:{body})} as never);if(response.status!==200)throw Error('Background consent unavailable');return response.body as BackgroundMemoryConsentResponse;};
 const status=(result:BackgroundMemoryConsentResponse)=>{if(result.state==='waiting-owner-unlock')return tr('memory-settings.backgroundUnlockFirst');if(result.state==='unsupported-legacy-layout')return tr('memory-settings.backgroundUnsupportedLayout');return '';};
 const refresh=async()=>{const at=++revision.current;setBusy(true);setReady(false);setNotice('');setChoices([]);setSelected('');try{const result=await request('GET','background-definitions');if(at!==revision.current)return;if(result.state==='ready'){setChoices(result.definitions);setReady(true);setNotice(result.definitions.length?tr('memory-settings.chooseAnExistingTaskOr'):tr('memory-settings.noEligibleLocalTaskOr'));}else setNotice(status(result));}catch{if(at===revision.current)setNotice(tr('memory-settings.backgroundAccessIsUnavailableNo'));}finally{if(at===revision.current)setBusy(false);}};
 const approve=async()=>{const choice=choices.find(row=>row.kind+':'+row.id===selected);if(!choice)return;const at=++revision.current;setBusy(true);setNotice('');try{const result=await request('POST','background-approve',{kind:choice.kind,id:choice.id});if(at!==revision.current)return;setNotice(result.state==='approved'?tr('memory-settings.backgroundAccessApprovedWhileThe', { value: String('bound' in result&&'waiting' in result?` ${result.bound} queued runs linked; ${result.waiting} still need review.`:'') }):status(result));}catch{if(at===revision.current)setNotice(tr('memory-settings.reviewWasCancelledExpiredOr'));}finally{if(at===revision.current)setBusy(false);}};
 return <section aria-label={tr('memory-settings.backgroundMemoryAccess')}><h5>{tr('memory-settings.backgroundMemoryAccess')}</h5><p className="fine-print">{tr('memory-settings.reviewAnExistingLocalTask')}</p><button type="button" className="link-button" disabled={busy} onClick={()=>void refresh()}>{busy?tr('memory-settings.working'):tr('memory-settings.loadEligibleTasksAndSchedules')}</button>{ready&&choices.length>0&&<><label>{tr('memory-settings.taskOrSchedule')} <select disabled={busy} value={selected} onChange={event=>setSelected(event.target.value)}><option value="">{tr('memory-settings.choose')}</option>{choices.map(choice=><option key={choice.kind+':'+choice.id} value={choice.kind+':'+choice.id}>{choice.label} · {choice.kind==='task'?tr('memory-settings.task'):tr('memory-settings.agentSchedule')}</option>)}</select></label><button type="button" disabled={busy||!selected} onClick={()=>void approve()}>{tr('memory-settings.reviewBackgroundAccess')}</button></>}{notice&&<p role="status" className="fine-print">{notice}</p>}</section>;
}
