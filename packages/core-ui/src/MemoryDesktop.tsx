// The Memory window as a desktop program (boards M21–M24, M32, M34): the
// section's own sidebar (places, groups of projects, Also), a quiet list and
// an inspector for the selected memory, one main button (Add), a ⋯ menu
// and right-click menus for everything else, sheets for short tasks, and Undo
// (⌘Z and the notice) for every reversible change.
import { OutsideTag, useOutsideProjects } from './outside-projects';
import type { OutsideProjects } from './outside-projects';
import { skillTitle } from './skill-display';
import { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { DragEvent, KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { SessionClient } from './session';
import { UiIcon } from './ui-icons';
import { AppLogo } from './BoardTaskFile';
import type { UiIconName } from './ui-icons';
import { MemoryDesktopController, placeScope } from './memory-desktop';
import type { Place } from './memory-desktop';
import { MemoryExplorerController, searchTime } from './memory-explorer';
import { MemoryScopesController, effectLines } from './memory-scopes';
import { MemoryReviewController } from './memory-review';
import { MemoryMoveController } from './memory-move';
import { MemoryMapController } from './memory-map';
import { MemoryHandoffsController } from './memory-handoffs';
import { DiscoveryController } from './discovery-controller';
import { KnowledgeMap } from './MemoryMap';
import { HandoffsView } from './MemoryHandoffs';
import { ago, drawerName, oneLine } from './memory-store';
import type { ExplorerItem, PinnedFact, ProjectAction, TreeProject, WeeklySummary } from './memory-pages-contract.js';
import { memoryTypes } from './agent-card-contract.js';
import type { MemoryType } from './agent-card-contract.js';
import { Avatar, ContextMenu, IconButton, Notice, Popover, Sheet, Tile, WithSwatches, useMenu } from './desktop-ui';
import type { MenuItem } from './desktop-ui';
import type { ProjectGroup } from './memory-desktop-contract.js';
import { HiddenKeysController, KeyText, hiddenSummary } from './memory-hidden-keys';
import { NightWorkController } from './MemoryNightWork';
import { MemoryHelperPlace, ReadLastNightLine } from './MemoryHelperPlace';
import { DocumentEditor, MarkdownDocument } from './DocumentEditor';
import { GirruFilesList, ProjectDocumentsList, UpdatePreviewBody, WhereItAppears, WorkStands } from './MemoryProjectWork';
import type { AppWhere, MemoryWhere, OwnerFileMatch, UpdatePreview } from './project-files-contract.js';
import { canRevealFolder, revealFolder } from './chat-actions';

/** MEM-READ-01 MR1: how a memory came ("Imported", "Saved by you", "Learned"), else its kind. */
/** MR1: the inspector shows the title on top and the text without an imported file name or the repeated title. */
export function readableBody(text: string, title?: string): { heading: string | null; body: string } {
  const t = text.trim();
  if (/^\s{0,3}#{1,3}\s/.test(t) || !title) return { heading: null, body: t };
  const noFile = t.replace(/^(?:[a-z0-9]+[-_.][a-z0-9._-]*|[a-z0-9]+(?:[-_][a-z0-9]+)+)\s*:\s+/i, '');
  const plainStart = noFile.replace(/\*\*|__|`/g, '');
  if (plainStart.startsWith(title)) {
    // Drop the title (as written, with its Markdown marks) and the " — " after it.
    let i = 0, seen = 0; while (i < noFile.length && seen < title.length) { if (!/[*_`]/.test(noFile[i]) || noFile[i] === title[seen]) seen++; i++; }
    const body = noFile.slice(i).replace(/^\s*(?:—|-|:)\s*/, '');
    return { heading: title, body: /^[\s.!?…]*$/.test(body) ? '' : body };
  }
  return { heading: title, body: t };
}
/** A table of text keys read as a table of shown words: each value is translated when it is read. */
function trTable<K extends string>(keys: Readonly<Record<K, string>>): Record<K, string> {
  const table = {} as Record<K, string>;
  for (const key of Object.keys(keys) as K[]) Object.defineProperty(table, key, { get: () => i18nTr(keys[key]), enumerable: true });
  return table;
}
const FROM_WORD: Record<string, string> = trTable({ import: 'memory-desktop.wordImported', memory_file: 'memory-desktop.wordImported', conversation: 'memory-desktop.wordImported', owner: 'memory-desktop.wordSavedByYou', agent: 'memory-desktop.wordLearned', learning: 'memory-desktop.wordLearned', chat: 'memory-desktop.wordFromAChat', retention: 'memory-desktop.wordSummary', outsider: 'memory-desktop.wordFromOutside' });
import { useStoreP3, useStoreP6, useStoreP8, useStoreP9, useStoreP9b } from './store-switches';
import { MemoryTrustController } from './memory-trust';
import { fileMenu } from './CodeOpen';
import { HowSureRows, TrustChip, VERIFY_SHORTCUT } from './MemoryTrust';
import { MemoryPeopleController, personName } from './memory-people';
import { ExportPersonSheet, ForgetPersonSheet, PersonInspector, personMenu } from './MemoryPeople';
import type { PersonSheet } from './MemoryPeople';
import { staysLocalDefault } from './project-files';
import { ProjectFilesController, bridgeProjectFor } from './project-files';
import { CompareSheet, ProjectFilesInspector, ProjectFilesView, ProjectSwitches, projectFilesMenu } from './MemoryProjectFiles';
import { FilesView, GroupView, TrashView } from './MemoryPlaces';
import { tr as i18nTr, trn as i18nTrn, dateLocale, joinNames } from './i18n';
import { MemoryCameFrom } from './MemoryCameFrom';

/** Where a memory came from, as a kind icon and a short word (board rule 13: show things, not codes). */
export function kindOf(i: Pick<ExplorerItem, 'type' | 'source' | 'drawerId' | 'sourceAgentId'>): { icon: UiIconName; word: string } {
  if (i.drawerId === 'experience' || i.source === 'learning' || i.type === 'insight' || i.type === 'skill') return { icon: 'bulb', word: i18nTr('memory-desktop.wordLesson') };
  if (i.source === 'chat' || i.source === 'conversation') return { icon: 'message', word: i18nTr('memory-desktop.wordFromAChat') };
  if (i.source === 'memory_file') return { icon: 'file', word: i18nTr('memory-desktop.wordFromProjectNotes') };
  if (i.source === 'import') return { icon: 'download', word: i18nTr('memory-desktop.wordImported') };
  if (i.source === 'coding_app') return { icon: 'code', word: i18nTr('memory-desktop.wordFromACodingApp') };
  if (i.source === 'owner') return { icon: 'avatar', word: i18nTr('memory-desktop.wordSavedByYou') };
  if (i.source === 'agent' || i.sourceAgentId) return { icon: 'sparkle', word: i18nTr('memory-desktop.wordLearned') };
  if (i.type === 'event') return { icon: 'calendar', word: i18nTr('memory-desktop.wordEvent') };
  if (i.type === 'relationship') return { icon: 'link', word: i18nTr('memory-desktop.wordWhoWorksWithWhom') };
  return { icon: 'sparkle', word: i18nTr('memory-desktop.wordRemembered') };
}
const PLACE_NAME: Record<string, string> = trTable({ helper: 'memory-desktop.placeHelper', all: 'memory-desktop.allMemories', owner: 'memory-desktop.aboutYou', experience: 'memory-desktop.lessons', tasks: 'memory-desktop.tasks', people: 'memory-desktop.people', agents: 'memory-desktop.agents', archived: 'memory-desktop.placeArchived', trash: 'memory-desktop.placeTrash' });
const TYPE_LABEL: Record<string, string> = trTable({ fact: 'memory-desktop.typeFact', event: 'memory-desktop.wordEvent', context: 'memory-desktop.typeContext', insight: 'memory-desktop.wordLesson', preference: 'memory-desktop.typePreference', skill: 'memory-desktop.typeSkill', relationship: 'memory-desktop.typeRelationship', task: 'memory-desktop.typeTask' });
/** STORE-MAP-01 P3 (D11): the three trust words. */
const TRUST_LABEL = trTable({ checked: 'memory-desktop.trustChecked', unchecked: 'memory-desktop.trustUnchecked', imported: 'memory-desktop.trustImported' });
/** Names of the project views opened from the project panel or the ⋯ menu (S1c: no view row). Design and
 * Databases left Memory (Mohamed 2026-12-01: project memory only); agents keep project_design and the
 * database access levels, and their screens get a new home later (DESIGN-HOME-01). */
const PROJECT_VIEW_NAME: Record<string, string> = trTable({ files: 'memory-desktop.memoryFiles' });
const CAME_FROM: Record<string, { label: string; chip: string; icon: UiIconName }> = {
  chat: { get label() { return i18nTr('memory-desktop.fromChats'); }, get chip() { return i18nTr('memory-desktop.chipChats'); }, icon: 'message' }, conversation: { get label() { return i18nTr('memory-desktop.fromImportedChats'); }, get chip() { return i18nTr('memory-desktop.chipImportedChats'); }, icon: 'message' },
  memory_file: { get label() { return i18nTr('memory-desktop.fromProjectFiles'); }, get chip() { return i18nTr('memory-desktop.chipFiles'); }, icon: 'file' }, import: { get label() { return i18nTr('memory-desktop.cameFromImported'); }, get chip() { return i18nTr('memory-desktop.wordImported'); }, icon: 'download' },
  owner: { get label() { return i18nTr('memory-desktop.addedByYou'); }, get chip() { return i18nTr('memory-desktop.chipAddedByYou'); }, icon: 'pencil' }, agent: { get label() { return i18nTr('memory-desktop.savedByAgents'); }, get chip() { return i18nTr('memory-desktop.agents'); }, icon: 'users' },
  learning: { get label() { return i18nTr('memory-desktop.cameFromLearned'); }, get chip() { return i18nTr('memory-desktop.lessons'); }, icon: 'layers' }, retention: { get label() { return i18nTr('memory-desktop.fromSummaries'); }, get chip() { return i18nTr('memory-desktop.summaries'); }, icon: 'note' }, outsider: { get label() { return i18nTr('memory-desktop.fromOutsideSenders'); }, get chip() { return i18nTr('memory-desktop.chipOutsideSenders'); }, icon: 'inbox' },
};
/**
 * MemorySearchProject S1f: chips on top of the list keep only one kind of source (All shows every memory).
 * Shown when the list has two kinds or more, or while one kind is kept. Same filter as Filter › From.
 */
export function SourceChips({ source, active, onPick }: { source: Readonly<Record<string, number>> | undefined; active: string; onPick: (source: string) => void }) {
  const kinds = cameFrom(source);
  if (kinds.length < 2 && !active) return null;
  return <div className="dk-chips" role="group" aria-label={i18nTr('memory-desktop.whereTheyCameFrom')}>
    <button type="button" className="dk-chip-button" aria-pressed={!active} onClick={() => onPick('')}>{i18nTr('memory-desktop.all')}</button>
    {kinds.map(c => <button key={c.source} type="button" className="dk-chip-button" aria-pressed={active === c.source} title={i18nTr('memory-desktop.onlyTheOnes', { label: String(c.label), n: String(c.n) })} onClick={() => onPick(active === c.source ? '' : c.source)}><UiIcon name={c.icon} size={12}/>{c.chip}</button>)}
  </div>;
}
/** MEM-UNIFY-01 (board M38/M40): where a memory came from, as tabs: All, Girru, the coding apps, Files. */
const ORIGIN_TABS: ReadonlyArray<{ id: string; label: () => string; app?: string; icon?: UiIconName; hint: () => string }> = [
  { id: '', label: () => i18nTr('memory-desktop.tabAll'), hint: () => i18nTr('memory-desktop.tabAllHint') },
  { id: 'girru', label: () => 'Girru', icon: 'brain', hint: () => i18nTr('memory-desktop.tabGirruHint') },
  { id: 'claude-code', label: () => 'Claude Code', app: 'Claude Code', hint: () => i18nTr('memory-desktop.tabClaudeHint') },
  { id: 'codex', label: () => 'Codex', app: 'Codex', hint: () => i18nTr('memory-desktop.tabCodexHint') },
  { id: 'antigravity', label: () => 'Antigravity', app: 'Antigravity', hint: () => i18nTr('memory-desktop.tabAntigravityHint') },
  { id: 'files', label: () => i18nTr('memory-desktop.tabFiles'), icon: 'file', hint: () => i18nTr('memory-desktop.tabFilesHint') },
];
export function OriginTabs({ active, onPick }: { active: string; onPick: (id: string) => void }) {
  return <div className="dk-origin-tabs" role="tablist" aria-label={i18nTr('memory-desktop.cameFromTabs')}>
    {ORIGIN_TABS.map(t => <button key={t.id || 'all'} type="button" role="tab" className="dk-origin-tab" aria-selected={active === t.id} title={t.hint()} onClick={() => onPick(t.id)}>
      {t.app ? <AppLogo name={t.app} size={13}/> : t.icon ? <UiIcon name={t.icon} size={13}/> : null}{t.label()}</button>)}
  </div>;
}
const APP_LABEL: Record<string, string> = { 'claude-code': 'Claude Code', codex: 'Codex', antigravity: 'Antigravity' };

/** "Where its memories came from" (S1c): one row per source that has memories, largest first. */
export function cameFrom(source: Readonly<Record<string, number>> | undefined): Array<{ source: string; n: number; label: string; chip: string; icon: UiIconName }> {
  return Object.entries(source ?? {}).filter(([k, n]) => n > 0 && CAME_FROM[k]).sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ source: k, n, ...CAME_FROM[k]! }));
}
const SOURCE_LABEL: Record<string, string> = trTable({ owner: 'memory-desktop.you', agent: 'memory-desktop.sourceAnAgent', chat: 'memory-desktop.sourceAChat', conversation: 'memory-desktop.sourceAnImportedChat', learning: 'memory-desktop.sourceLearning', import: 'memory-desktop.import', memory_file: 'memory-desktop.sourceProjectNotes', outsider: 'memory-desktop.sourceOutsideSender', retention: 'memory-desktop.wordSummary', coding_app: 'memory-desktop.sourceACodingApp' });
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent ?? '');
const mod = isMac ? '⌘' : 'Ctrl+';

export type MemoryFocus = { drawerId: string; memoryId: string; n: number } | { chatProject: { id: string; slug: string }; n: number } | { scope: string; n: number } | { handoffs: true; n: number } | { helper: true; n: number } | { query: string; n: number };
export type SettingsTarget = 'rules' | 'folders' | 'sources' | 'projects' | 'access' | 'health' | 'schedule';

/** Controllers of the window, made once per client. */
function useControllers(client: SessionClient) {
  const [c, setC] = useState<{ d: MemoryDesktopController; x: MemoryExplorerController; sc: MemoryScopesController; rv: MemoryReviewController; mv: MemoryMoveController; map: MemoryMapController; ho: MemoryHandoffsController; disc: DiscoveryController; pf: ProjectFilesController; pp: MemoryPeopleController; tr: MemoryTrustController; hk: HiddenKeysController; nw: NightWorkController }>();
  useEffect(() => {
    const x = new MemoryExplorerController(client), sc = new MemoryScopesController(client);
    const d = new MemoryDesktopController(client, () => { void x.load(); void sc.load(true); });
    sc.light = true;
    const rv = new MemoryReviewController(client, () => void sc.load(true));
    const mv = new MemoryMoveController(client, (id, drawer) => x.moved(id, drawer));
    const map = new MemoryMapController(client), ho = new MemoryHandoffsController(client), disc = new DiscoveryController(client);
    // STORE-MAP-01 P6: project files, task numbers and place switches (asks nothing until the switch is on).
    const pf = new ProjectFilesController(client); pf.say = text => d.say(text); pf.onSuggestions = () => void rv.load();
    // STORE-MAP-01 P9: one person's export and forget (asks nothing until a person is opened).
    const pp = new MemoryPeopleController(client);
    // STORE-MAP-01 P9b: how sure, corrected after use, open questions (asks nothing until the switch is on).
    const tr = new MemoryTrustController(client, d);
    // MEM-READ-01 MR2: hidden keys (lock chips, Show, the Needs you row).
    const hk = new HiddenKeysController(client);
    const nw = new NightWorkController(client as never);
    setC({ d, x, sc, rv, mv, map, ho, disc, pf, pp, tr, hk, nw });
    return () => { d.dispose(); x.dispose(); sc.dispose(); rv.dispose(); mv.dispose(); map.dispose(); ho.dispose(); disc.dispose(); pf.dispose(); pp.dispose(); tr.dispose(); nw.dispose(); };
  }, [client]);
  return c;
}
const noop = () => () => {};
/** STORE-MAP-01 P3: source, trust and replaced facts show only while the backend switch is on. */
const P3 = createContext(false);
function useStore<S>(store: { subscribe: (fn: () => void) => () => void; getSnapshot: () => S } | undefined): S | undefined {
  return useSyncExternalStore(store?.subscribe ?? noop, store?.getSnapshot ?? (() => undefined), store?.getSnapshot ?? (() => undefined)) as S | undefined;
}

export function MemoryWindow({ client, active = false, focus, sidebarSlot, onOpenChat, onOpenCard, onOpenSettings, onOpenStore, onOpenDecisions }: {
  client: SessionClient; active?: boolean; focus?: MemoryFocus | null; sidebarSlot?: HTMLElement | null;
  onOpenChat?: (conversationId: string) => void; onOpenCard?: (boardId: string, cardId: string) => void; onOpenSettings?: (target: SettingsTarget) => void;
  /** MEM-PANEL-01: Memory helper › Add a tool opens the Store. */ onOpenStore?: () => void;
  /** NEEDS-ONE-01: memory questions live in Approvals › Memory questions; `item` opens one (`p:<id>`). */ onOpenDecisions?: (item?: string) => void;
}) {
  const owner = useSyncExternalStore(client.subscribe, client.getSnapshot, client.getSnapshot).user?.role === 'owner';
  const trust = useOutsideProjects(owner ? client : null);
  const [trustToast, setTrustToast] = useState<{ id: number; text: string; undo: boolean } | null>(null);
  const trustUndo = useRef<(() => Promise<void>) | null>(null);
  const k = useControllers(client);
  const p3 = useStoreP3(client);
  const p6 = useStoreP6(client);
  const p6Ref = useRef(p6); p6Ref.current = p6;
  const p8 = useStoreP8(client);
  const p9 = useStoreP9(client);
  const p9Ref = useRef(p9); p9Ref.current = p9;
  const p9b = useStoreP9b(client);
  const p9bRef = useRef(p9b); p9bRef.current = p9b;
  // STORE-MAP-01 P8: a task's notes opened from its page (Memory › Tasks › T-n) keep that task's place as the list.
  // MR7: the project panel opens with the project; hidden only when the owner hides it (kept while the app runs).
  const [panelHidden, setPanelHidden] = useState(() => panelPrefs.hidden);
  const togglePanel = () => setPanelHidden(h => { panelPrefs.hidden = !h; if (!h) k?.d.showDetails(null); return !h; });
  const taskScope = useRef<string | null>(null);
  const ds = useStore(k?.d), xs = useStore(k?.x), ss = useStore(k?.sc), rs = useStore(k?.rv), ms = useStore(k?.mv), fs = useStore(k?.pf), ts = useStore(k?.tr);
  const menu = useMenu();
  const [sheet, setSheet] = useState<null | { kind: 'remember' } | { kind: 'history' } | { kind: 'weekly' } | { kind: 'group'; projects: string[] } | { kind: 'rename-group'; id: string } | { kind: 'project'; action: ProjectAction; slug: string } | { kind: 'forget'; ids?: string[] } | { kind: 'trash-project'; slug: string } | { kind: 'edit-pinned'; fact: PinnedFact } | PersonSheet>(null);
  const [filters, setFilters] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const filesSearchRef = useRef<HTMLInputElement>(null);

  // First open: the tree, groups, what waits, the list.
  useEffect(() => {
    if (!active || !owner || !k) return;
    void k.sc.load(); void k.d.loadGroups(); void k.rv.load();
    void k.d.aboutYouCleanup(); // one notice with Undo when older imports' notes were moved out of About you
    if (k.x.getSnapshot().phase === 'idle') k.x.setScope('company');
  }, [active, owner, k]);
  // P6: which projects need you (the sidebar badge) and the task-number questions.
  useEffect(() => {
    if (!active || !owner || !k || !p6) return;
    void k.pf.load(); void k.pf.loadProblems();
  }, [active, owner, k, p6]);
  // P9b: what waits (the badge) and how sure the shown memories are.
  useEffect(() => { if (active && owner && k && p9b) void k.tr.loadWaiting(); }, [active, owner, k, p9b, ds?.place]);
  useEffect(() => { if (k && p9b && xs?.phase === 'ready' && xs.items.length) void k.tr.loadTrust(xs.items.slice(0, 200).map(i => i.id)); }, [k, p9b, xs?.items]);
  // NEEDS-ONE-01: Needs you left Memory. Anything that still opens it (an old notice's Show) opens Approvals › Memory questions.
  const openDecisions = useRef(onOpenDecisions); openDecisions.current = onOpenDecisions;
  useEffect(() => {
    if (!k || ds?.place !== 'needs') return;
    k.d.open('all'); openDecisions.current?.();
  }, [k, ds?.place]);
  // The list follows the place.
  useEffect(() => {
    if (!k || !ds) return;
    if (ds.place !== 'tasks') taskScope.current = null;
    const scope = ds.place === 'tasks' && taskScope.current ? taskScope.current : placeScope(ds.place);
    if (scope && k.x.getSnapshot().scope !== scope) k.x.setScope(scope);
    if (ds.place.startsWith('project:')) k.sc.select(ds.place);
  }, [ds?.place, k]);
  useEffect(() => { if (k && ds?.extra === 'map') void k.map.load(); if (k && ds?.extra === 'handoffs') void k.ho.load(); }, [ds?.extra, k]);
  // "Open in Memory" from a chat or an agent.
  useEffect(() => {
    if (!focus || !k) return;
    if ('handoffs' in focus) { k.d.setExtra('handoffs'); return; }
    // CH18: a chat's project. Its memory key is the project's id (STORE-MAP-01 P3) or, with P3 off, its slug.
    if ('chatProject' in focus) {
      const { id, slug } = focus.chatProject, tree = k.sc.getSnapshot().tree;
      const key = tree?.projects.some(p => p.slug === id) ? id : tree?.projects.some(p => p.slug === slug) ? slug : id;
      k.d.setExtra(null); k.d.open(`project:${key}` as Place); return;
    }
    if ('helper' in focus) { k.d.setExtra(null); k.d.open('helper'); return; }
    // S1a: "Show all" from ⌘K opens all memory with the same search by meaning.
    if ('query' in focus) {
      k.d.setExtra(null); k.d.open('all');
      const scope = placeScope('all');
      if (scope && k.x.getSnapshot().scope !== scope) k.x.setScope(scope);
      k.x.setQuery(focus.query); void k.x.searchMeaning(); return;
    }
    if ('scope' in focus && focus.scope.startsWith('task:')) {
      taskScope.current = focus.scope; k.d.setExtra(null);
      if (k.d.getSnapshot().place === 'tasks') k.x.setScope(focus.scope); else k.d.open('tasks');
      return;
    }
    if ('scope' in focus) { k.d.open(focus.scope.startsWith('agent:') || focus.scope.startsWith('project:') ? focus.scope as Place : 'all'); return; }
    const place: Place = focus.drawerId === 'owner' || focus.drawerId === 'experience' ? focus.drawerId : focus.drawerId.startsWith('project:') ? focus.drawerId as Place : focus.drawerId.startsWith('people:') ? (p9Ref.current ? focus.drawerId as Place : 'people') : focus.drawerId.startsWith('task:') ? 'tasks' : 'all';
    k.d.open(place); void k.x.openMemory(focus.memoryId);
  }, [focus?.n, k]);

  const project = ss?.tree && ds?.place.startsWith('project:') ? ss.tree.projects.find(p => p.slug === ds.place.slice(8)) ?? null : null;
  const open = xs?.open ? xs.items.find(i => i.id === xs.open) ?? null : null;
  const selection = xs?.checked ?? [];

  // Window keys: ⌘N Add, ⌘F search, ⌘Z undo, ⌘⇧M map, ⌘M move, Delete → Trash, Enter edit, Esc closes.
  useEffect(() => {
    if (!active || !owner || !k) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = !!t.closest?.('input, textarea, select, [contenteditable="true"]');
      const cmd = e.metaKey || e.ctrlKey; const key = e.key.toLowerCase();
      if (document.querySelector('.dk-sheet-scrim, .dk-menu')) return;
      // MR7: ⌥⌘I shows or hides the project's side panel, like Chat.
      if (cmd && e.altKey && (key === 'i' || e.code === 'KeyI')) { e.preventDefault(); togglePanel(); return; }
      const files = p6Ref.current && k.d.getSnapshot().extra === 'project-files';
      if (files && cmd && key === 'f') { e.preventDefault(); filesSearchRef.current?.focus(); }
      else if (files && cmd && key === 'r' && !e.shiftKey) { e.preventDefault(); const sel = k.pf.getSnapshot().selected; if (sel && !k.pf.getSnapshot().busy) void k.pf.rewrite(sel); }
      else if (cmd && key === 'e' && !e.shiftKey && p9Ref.current && k.d.getSnapshot().place.startsWith('people:') && !k.d.getSnapshot().extra) { e.preventDefault(); setSheet({ kind: 'export-person', key: k.d.getSnapshot().place.slice(7) }); }
      else if (cmd && key === 'n' && !e.shiftKey) { e.preventDefault(); k.x.startAdd(); setSheet({ kind: 'remember' }); }
      else if (cmd && key === 'f') { e.preventDefault(); searchRef.current?.focus(); }
      else if (cmd && key === 'z' && !e.shiftKey && !typing) { e.preventDefault(); void k.d.undo().then(() => { void k.x.afterUndo(); void k.sc.load(true); }); }
      else if (cmd && e.shiftKey && key === 'm') { e.preventDefault(); k.d.setExtra('map'); }
      else if (cmd && e.shiftKey && key === 'v' && !typing && p9bRef.current) { const id = k.x.getSnapshot().open; if (id && k.tr.getSnapshot().trust[id]?.level !== 'verified') { e.preventDefault(); void k.tr.verify(id); } }
      else if (cmd && key === 'm' && !typing) { const i = k.x.item(k.x.getSnapshot().open); if (i) { e.preventDefault(); void k.mv.open({ id: i.id, text: i.preview, drawerId: i.drawerId, topicKey: i.topicKey }); } }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && !typing) {
        const xs2 = k.x.getSnapshot(); const ids = xs2.checked.length ? [...xs2.checked] : xs2.open ? [xs2.open] : [];
        if (ids.length) { e.preventDefault(); void trashIds(ids); }
      }
      else if (e.key === 'Escape' && !typing) {
        const xs2 = k.x.getSnapshot(); const ds2 = k.d.getSnapshot();
        if (xs2.checked.length) k.x.checkAllShown(false);
        else if (xs2.open) k.x.close();
        else if (ds2.place.startsWith('project:') && !ds2.extra && ds2.projectView !== 'memories') k.d.setView('memories');
        else k.x.close();
      }
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, [active, owner, k]);

  async function trashIds(ids: readonly string[]) {
    if (!k) return;
    const items = ids.map(id => ({ id, text: k.x.item(id)?.preview ?? 'memory' }));
    if (await k.d.trash(items)) { k.x.removed(ids); void k.sc.load(true); }
  }

  if (!owner) return <section className="dk-mem" aria-label={i18nTr('memory-desktop.memory')}><div className="dk-empty"><p>{i18nTr('memory-desktop.onlyTheOwnerManagesThe')}</p></div></section>;
  if (!k || !ds || !xs || !ss || !rs || !fs || !ts) return <section className="dk-mem" aria-label={i18nTr('memory-desktop.memory')}><p className="dk-empty" role="status">{i18nTr('memory-desktop.openingMemory')}</p></section>;
  const { d, x, sc, rv, mv, pf, pp, tr } = k;
  // STORE-MAP-01 P9 (board P9c): the open person (Memory › People › X).
  const person = p9 && ds.place.startsWith('people:') ? ds.place.slice(7) : null;
  const peopleLocal = p6 && fs.phase === 'ready' ? pf.staysLocal('people') : staysLocalDefault('people');
  const openPerson = (s: PersonSheet) => setSheet(s);

  const filesOpen = p6 && ds.extra === 'project-files';
  const filesProject = filesOpen ? pf.project(fs.selected) : null;
  const filesMenu = (e: React.MouseEvent, p: import('./project-files-contract.js').ProjectFiles) => menu.at(e, projectFilesMenu(pf, d, p));

  const memoryMenu = (i: ExplorerItem): MenuItem[] => [
    ...(p9b && ts.trust[i.id] && ts.trust[i.id].level !== 'verified' ? [{ label: i18nTr('memory-desktop.markAsVerified'), icon: 'check' as const, shortcut: VERIFY_SHORTCUT, run: () => void tr.verify(i.id) }] : []),
    { label: i18nTr('memory-desktop.edit'), icon: 'pencil', shortcut: '↩', run: () => { void x.openMemory(i.id).then(() => x.startEdit()); } },
    { label: i18nTr('memory-desktop.pinForEveryAgent'), icon: 'pin', run: () => void d.pin(i.preview, i.drawerId) },
    { label: i18nTr('memory-desktop.move'), icon: 'move', shortcut: `${mod}M`, run: () => void mv.open({ id: i.id, text: i.preview, drawerId: i.drawerId, topicKey: i.topicKey }) },
    { label: i18nTr('memory-desktop.history'), icon: 'history', run: () => { void x.openMemory(i.id); setSheet({ kind: 'history' }); } },
    'sep',
    { label: i18nTr('memory-desktop.moveToTrash'), icon: 'trash', shortcut: '⌫', run: () => void trashIds(xs.checked.includes(i.id) ? xs.checked : [i.id]) },
  ];
  // REPO-TRUST-01: someone else's repository shows "outside"; the owner trusts it or puts it there (Undo).
  const trustIdOf = (p: TreeProject) => trust?.getSnapshot().view?.projects.find(v => v.projectId === p.slug)?.projectId
    ?? trust?.getSnapshot().view?.projects.find(v => v.name === p.name)?.projectId ?? null;
  async function setOutside(p: TreeProject, outside: boolean) {
    const id = trustIdOf(p);
    const u = id ? await trust?.set(id, outside) : null;
    if (!u) return;
    trustUndo.current = u;
    setTrustToast({ id: Date.now(), text: outside ? `${p.name} is on Outside projects` : `${p.name} is trusted`, undo: true });
  }
  const projectMenu = (p: TreeProject): MenuItem[] => {
    const groups = Array.isArray(ds.groups) ? (ds.groups as readonly ProjectGroup[]) : [];
    const inGroup = d.groupOf(p.slug);
    const tid = trustIdOf(p);
    return [
      { label: i18nTr('memory-desktop.open'), icon: 'folder', run: () => d.open(`project:${p.slug}`) },
      { label: p.pinned ? i18nTr('memory-desktop.unpinProject') : i18nTr('memory-desktop.pinProject'), icon: 'pin', run: () => projectAction(p.slug, p.pinned ? 'unpin' : 'pin') },
      'sep',
      ...groups.filter(g => g.id !== inGroup?.id).slice(0, 8).map(g => ({ label: i18nTr('memory-desktop.moveTo', { name: String(g.name) }), icon: 'group' as const, run: () => void d.moveToGroup(p.slug, g.id) })),
      ...(inGroup ? [{ label: i18nTr('memory-desktop.takeOutOf', { name: String(inGroup.name) }), icon: 'arrow-left' as const, run: () => void d.moveToGroup(p.slug, null) }] : []),
      { label: i18nTr('memory-desktop.newGroupWithThisProject'), icon: 'plus', run: () => setSheet({ kind: 'group', projects: [p.slug] }) },
      'sep',
      { label: i18nTr('memory-desktop.addAFolder'), icon: 'folder', run: () => onOpenSettings?.('projects') },
      { label: i18nTr('memory-desktop.separate'), icon: 'diff', run: () => onOpenSettings?.('projects') },
      { label: i18nTr('memory-desktop.rulesForThisProject'), icon: 'sliders', run: () => onOpenSettings?.('rules') },
      { label: i18nTr('memory-desktop.codingAppsForThisProject'), icon: 'code', run: () => onOpenSettings?.('sources') },
      ...(tid && trust && !trust.getSnapshot().off ? [trust.isOutside(tid)
        ? { label: i18nTr('memory-desktop.trustThisProject'), icon: 'check' as const, run: () => void setOutside(p, false) }
        : { label: i18nTr('memory-desktop.putOnOutsideProjects'), icon: 'shield' as const, run: () => void setOutside(p, true) }] : []),
      'sep',
      { label: 'Archive (kept, not loaded)', icon: 'archive', run: () => projectAction(p.slug, 'archive') },
      { label: i18nTr('memory-desktop.moveTheWholeProjectTo'), icon: 'trash', danger: true, run: () => setSheet({ kind: 'trash-project', slug: p.slug }) },
    ];
  };
  function projectAction(slug: string, action: ProjectAction) {
    if (d.getSnapshot().place !== `project:${slug}`) d.open(`project:${slug}`);
    sc.select(`project:${slug}`);
    if (action === 'merge' || action === 'move') { sc.startAction(action); setSheet({ kind: 'project', action, slug }); return; }
    sc.startAction(action); void sc.previewAction(action); setSheet({ kind: 'project', action, slug });
  }
  const moreMenu: MenuItem[] = [
    ...(person ? [...personMenu(person, openPerson), 'sep' as const] : []),
    { label: i18nTr('memory-desktop.showTheMap'), icon: 'map', shortcut: `${mod}⇧M`, run: () => d.setExtra('map') },
    { label: i18nTr('memory-desktop.handoffNotes'), icon: 'note', run: () => d.setExtra('handoffs') },
    { label: i18nTr('memory-desktop.openAsFiles'), icon: 'file', run: () => d.setExtra('files') },
    { label: i18nTr('memory-desktop.weeklySummary'), icon: 'calendar', run: () => setSheet({ kind: 'weekly' }) },
    'sep',
    ...(project ? [
      { label: i18nTr('memory-desktop.memoryFiles'), icon: 'file' as const, run: () => d.setView('files') },
      'sep' as const,
      { label: project.pinned ? i18nTr('memory-desktop.unpinProject') : i18nTr('memory-desktop.pinProject'), icon: 'pin' as const, run: () => projectAction(project.slug, project.pinned ? 'unpin' : 'pin') },
      { label: i18nTr('memory-desktop.addAFolder'), icon: 'folder' as const, run: () => onOpenSettings?.('projects') },
      { label: i18nTr('memory-desktop.moveToGroup'), icon: 'group' as const, run: () => setSheet({ kind: 'group', projects: [project.slug] }) },
      { label: i18nTr('memory-desktop.mergeWithAnotherProject'), icon: 'diff' as const, run: () => projectAction(project.slug, 'merge') },
      { label: i18nTr('memory-desktop.moveToAnotherDepartment'), icon: 'users' as const, run: () => projectAction(project.slug, 'move') },
      { label: 'Archive (kept, not loaded)', icon: 'archive' as const, run: () => projectAction(project.slug, 'archive') },
      { label: i18nTr('memory-desktop.exportAsFiles'), icon: 'download' as const, run: () => void exportProject() },
      'sep' as const,
      { label: i18nTr('memory-desktop.moveTheWholeProjectTo'), icon: 'trash' as const, danger: true, run: () => setSheet({ kind: 'trash-project', slug: project.slug }) },
    ] : [
      { label: i18nTr('memory-desktop.memorySettings'), icon: 'gear' as const, shortcut: `${mod},`, run: () => onOpenSettings?.('rules') },
      { label: i18nTr('memory-desktop.moveAllToTrash'), icon: 'trash' as const, danger: true, disabled: !xs.items.length, run: () => { x.checkAllShown(true); } },
    ]),
  ];
  async function exportProject() {
    const e = await sc.exportProject();
    if (!e) { d.say(i18nTr('memory-desktop.projectNotExported')); return; }
    const text = e.files.map(f => `<!-- ${f.name} -->\n${f.content}`).join('\n\n');
    try { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/markdown' })); a.download = `${e.project}-memory.md`; a.click(); URL.revokeObjectURL(a.href); d.say(i18nTr('memory-desktop.exportedFiles', { count: e.files.length })); } catch { d.say(i18nTr('memory-desktop.exportCouldNotBeSaved')); }
  }

  const sidebar = <MemorySidebar trust={trust} k={k} p6={p6} p9={p9} peopleLocal={peopleLocal} onPersonMenu={(e, key) => menu.at(e, personMenu(key, openPerson))} filesNeedYou={p6 ? pf.needsCount() : 0} searchRef={searchRef} onRemember={() => { x.startAdd(); setSheet({ kind: 'remember' }); }} menu={menu} projectMenu={projectMenu}
    onNewGroup={projects => setSheet({ kind: 'group', projects })} onRenameGroup={id => setSheet({ kind: 'rename-group', id })}/>;

  // ---- the content of the open place ----
  const place = ds.place;
  const projectSub = project && !ds.extra && ds.projectView !== 'memories' ? PROJECT_VIEW_NAME[ds.projectView] : null;
  const title = ds.extra === 'map' ? i18nTr('memory-desktop.titleMap') : ds.extra === 'handoffs' ? i18nTr('memory-desktop.handoffNotes') : ds.extra === 'files' ? i18nTr('memory-desktop.openAsFiles') : ds.extra === 'project-files' ? i18nTr('memory-desktop.projectFiles')
    : project ? project.name : place.startsWith('group:') ? (Array.isArray(ds.groups) ? (ds.groups as readonly ProjectGroup[]).find(g => g.id === place.slice(6))?.name ?? i18nTr('memory-desktop.group') : i18nTr('memory-desktop.group'))
    : place.startsWith('agent:') ? ss.agents[place.slice(6)] ?? i18nTr('memory-desktop.agent') : person ? personName(person) : xs.query && !place.startsWith('project:') && placeScope(place) ? i18nTr('memory-desktop.titleSearch') : PLACE_NAME[place] ?? i18nTr('memory-desktop.memory');
  const sub = ds.extra === 'map' ? i18nTr('memory-desktop.subMap') : ds.extra === 'handoffs' ? i18nTr('memory-desktop.subHandoffs') : ds.extra === 'files' ? i18nTr('memory-desktop.subOpenAsFiles') : ds.extra === 'project-files' ? i18nTr('memory-desktop.subProjectFiles')
    : place === 'trash' ? (ds.trash && ds.trash !== 'missing' && !ds.trash.trashDays ? i18nTr('memory-desktop.subTrashUntilEmptied') : i18nTr('memory-desktop.subTrashDays', { days: String(ds.trash && ds.trash !== 'missing' ? ds.trash.trashDays : 30) }))
    : projectSub ? '' : project ? i18nTr(project.archived ? 'memory-desktop.subProjectMemoriesArchived' : 'memory-desktop.subMemories', { count: project.memories }) : placeScope(place) && xs.phase === 'ready' ? i18nTr('memory-desktop.subMemories', { count: xs.total }) : '';
  const listPlace = !ds.extra && !!placeScope(place) && (!project || ds.projectView === 'memories');
  const filterCount = [xs.type, xs.topic, xs.source, xs.agent, xs.importance, xs.since].filter(Boolean).length;

  const content = ds.extra === 'map' ? <KnowledgeMap c={k.map} agents={ss.agents} onOpenMemories={name => { d.setExtra(null); d.open('all'); x.setQuery(name); void x.load(); }}/>
    : ds.extra === 'handoffs' ? <HandoffsView c={k.ho} onOpenChat={onOpenChat} onOpenCard={p8 ? onOpenCard : undefined}/>
    : filesOpen ? <ProjectFilesView c={pf} onMenu={filesMenu} searchRef={filesSearchRef}/>
    : ds.extra === 'files' ? <FilesView client={client} agents={ss.agents} drawers={[{ id: 'owner', name: i18nTr('memory-desktop.aboutYou') }, { id: 'experience', name: i18nTr('memory-desktop.lessons') }, ...(ss.tree?.projects ?? []).filter(p => !p.archived && !p.mergedInto && !p.trashedAt).map(p => ({ id: `project:${p.slug}`, name: p.name }))]}/>
    : place === 'helper' ? <MemoryHelperPlace client={client} night={k.nw} projectName={slug => ss.tree?.projects.find(p => p.slug === slug)?.name ?? slug} onOpenNeeds={onOpenDecisions ? () => onOpenDecisions() : undefined}
      ideaTitle={id => rs?.texts[`p:${id}`]} onOpenIdea={onOpenDecisions ? id => onOpenDecisions(`p:${id}`) : undefined}
        onOpenSettings={pane => onOpenSettings?.(pane)} onOpenStore={onOpenStore}/>
    : place === 'trash' ? <TrashView d={d} me={client.getSnapshot().user?.id} onAsk={ids => setSheet({ kind: 'forget', ids })}/>
    : place.startsWith('group:') ? <GroupView d={d} sc={sc} groupId={place.slice(6)}/>
    : place === 'agents' ? <AgentsPlace names={ss.agents} onOpen={id => d.open(`agent:${id}`)}/>
    : place === 'archived' ? <ArchivedPlace projects={(ss.tree?.projects ?? []).filter(p => p.archived)} onOpen={slug => d.open(`project:${slug}`)} onBack={slug => projectAction(slug, 'unarchive')}/>
    : project && ds.projectView === 'files' ? <div className="dk-list"><ReadLastNightLine night={k.nw} slug={project.slug} onOpenHelper={() => d.open('helper')}/><ProjectDocumentsList sc={sc} slug={project.slug}/>
      {p6 && <WrittenFiles k={k} project={project} onOpen={() => d.setExtra('project-files')}/>}
      <section className="dk-list-group"><h3>{i18nTr('memory-desktop.asAnAgentReadsIt')}</h3><FilesView client={client} agents={ss.agents} drawers={[{ id: `project:${project.slug}`, name: project.name }]}/></section></div>
    : <MemoryList k={k} onAdd={() => { x.startAdd(); setSheet({ kind: 'remember' }); }} projectName={project?.name} footer={project ? <WorkStands sc={sc} slug={project.slug}/> : undefined} p9b={p9b} pinned={ds.pinned} showPinned={place === 'all' || !!project} onMenu={(e, i) => menu.at(e, memoryMenu(i))} onPinnedMenu={(e, f) => menu.at(e, [{ label: i18nTr('memory-desktop.edit2'), icon: 'pencil', run: () => setSheet({ kind: 'edit-pinned', fact: f }) }, { label: i18nTr('memory-desktop.unpin'), icon: 'pin', run: () => void d.unpin(f) }])}
      empty={project ? <><p>{i18nTr('memory-desktop.nothingRememberedHereYetGirru')}</p><button type="button" className="dk-empty-action" onClick={() => { x.startAdd(); setSheet({ kind: 'remember' }); }}><UiIcon name="plus" size={12}/>{i18nTr('memory-desktop.add')}</button></>
        : xs.query ? <p>{i18nTr('memory-desktop.noMemoryMatchesPutWords')}</p> : <p>{i18nTr('memory-desktop.nothingHereYetGirruRemembers')}</p>}/>;

  const inspector = filesOpen ? (filesProject ? <ProjectFilesInspector c={pf} d={d} project={filesProject} onMenu={filesMenu} client={client} onFileMenu={(e, path) => menu.at(e, fileMenu(client, path, null, t => d.say(t)))}/> : null)
    : ds.extra ? null
    : xs.open && open && listPlace ? <MemoryInspector k={k} item={open} p6={p6} p9b={p9b} onHistory={() => setSheet({ kind: 'history' })} onTrash={() => void trashIds([open.id])} onRules={onOpenSettings ? () => onOpenSettings('rules') : undefined} onCodingApps={onOpenSettings ? () => onOpenSettings('sources') : undefined}/>
    : person ? <PersonInspector c={pp} personKey={person} staysLocal={peopleLocal}/>
    : project && !projectSub && (ds.details === 'project' || !panelHidden) ? <ProjectInspector k={k} p6={p6} project={project} onOpenFiles={() => d.setView('files')} onSettings={onOpenSettings} onGroup={() => setSheet({ kind: 'group', projects: [project.slug] })}/>
    : null;

  return <P3.Provider value={p3}><section className="dk-mem" aria-label={i18nTr('memory-desktop.memory')} data-inspector={inspector ? 'open' : undefined} data-inline-sidebar={sidebarSlot ? undefined : 'true'}>
    {sidebarSlot ? (active ? createPortal(sidebar, sidebarSlot) : null) : sidebar}
    <div className="dk-content">
      <header className="dk-toolbar">
        {ds.extra && !filesOpen && <IconButton icon="arrow-left" label={i18nTr('memory-desktop.backToTheList')} shortcut="Esc" onClick={() => d.setExtra(null)}/>}
        {projectSub && <IconButton icon="arrow-left" label={i18nTr('memory-desktop.backToTheMemories')} shortcut="Esc" onClick={() => d.setView('memories')}/>}
        <div className="dk-title">
          {projectSub && project ? <span className="dk-title-person"><Tile name={project.name}/><h2>{title} <span className="dk-crumb">› {projectSub}</span></h2></span>
            : project && !ds.extra ? <button type="button" className="dk-title-button" title={i18nTr('memory-desktop.projectSettingsI')} aria-pressed={!panelHidden} onClick={togglePanel}><Tile name={project.name}/><h2>{title}</h2></button> : person && !ds.extra ? <span className="dk-title-person"><Avatar name={title}/><h2>{title}</h2></span> : <h2>{title}</h2>}
          {sub && <span className="dk-sub">{sub}</span>}
        </div>
        <ImportStatus client={client} active={active} onReview={onOpenDecisions ? () => onOpenDecisions() : undefined}/>
        <span className="dk-toolbar-gap"/>
        {listPlace && <span className="dk-anchor" data-popover-anchor><IconButton icon="filter" label={i18nTr('memory-desktop.filter')} pressed={filters || filterCount > 0} badge={filterCount || undefined} onClick={() => setFilters(v => !v)}/>
          <Popover open={filters} onClose={() => setFilters(false)} label={i18nTr('memory-desktop.filter')}><FilterPopover k={k} tree={ss.tree} agents={ss.agents}/></Popover></span>}
        {ds.undoDepth > 0 && <IconButton icon="undo" label={i18nTr('memory-desktop.undo')} shortcut={`${mod}Z`} disabled={ds.busy} onClick={() => void d.undo().then(() => { void x.afterUndo(); void sc.load(true); })}/>}
        {project && !ds.extra && !projectSub && <IconButton icon="gear" label={i18nTr('memory-desktop.projectSettings')} shortcut="⌥⌘I" pressed={!panelHidden || ds.details === 'project'} onClick={togglePanel}/>}
        {place === 'helper' && !ds.extra && onOpenSettings && <IconButton icon="gear" label={i18nTr('memory-desktop.memoryHelperSettings')} onClick={() => onOpenSettings('schedule')}/>}
        {place === 'owner' && !ds.extra && <IconButton icon="sparkle" label={i18nTr('memory-desktop.askMyAiAppsWhat')} disabled={ds.busy} onClick={() => void d.askApps().then(n => { if (n > 0) void x.load(); })}/>}
        <IconButton icon="more" label={i18nTr('memory-desktop.more')} onClick={e => menu.at(e, moreMenu)}/>
      </header>
      {selection.length > 0 && listPlace && <div className="dk-bulk" role="toolbar" aria-label={i18nTr('memory-desktop.selectedMemories')}>
        <span>{selection.length} selected</span>
        <IconButton icon="move" label={i18nTr('memory-desktop.move')} shortcut={`${mod}M`} onClick={() => { const i = x.item(selection[0]); if (i) void mv.open({ id: i.id, text: i.preview, drawerId: i.drawerId, topicKey: i.topicKey }); }}/>
        <IconButton icon="pin" label={i18nTr('memory-desktop.pinForEveryAgent')} onClick={() => { for (const id of selection) { const i = x.item(id); if (i) void d.pin(i.preview, i.drawerId); } }}/>
        <IconButton icon="trash" label={i18nTr('memory-desktop.moveToTrash')} shortcut="⌫" onClick={() => void trashIds(selection)}/>
        <IconButton icon="close" label={i18nTr('memory-desktop.clearTheSelection')} shortcut="Esc" onClick={() => x.checkAllShown(false)}/>
      </div>}
      {(xs.notice || ss.notice) && listPlace && <p className="dk-inline-notice" role="alert">{xs.notice ?? ss.notice}</p>}
      <div className="dk-body">{content}</div>
    </div>
    {inspector && <aside className="dk-inspector" aria-label={i18nTr('memory-desktop.details')}>{inspector}</aside>}
    <ContextMenu menu={menu.menu} onClose={menu.close}/>
    {sheet?.kind === 'remember' && xs.adding && <RememberSheet k={k} onClose={() => { x.cancelAdd(); setSheet(null); }} onSaved={() => { setSheet(null); d.say(xs.adding?.drawer.kind === 'project' ? i18nTr('memory-desktop.rememberedIn', { name: ss?.tree?.projects.find(p => p.slug === xs.adding!.drawer.key)?.name ?? drawerName(`project:${xs.adding.drawer.key}`) }) : i18nTr('memory-desktop.rememberedToast')); void sc.load(true); }}/>}
    {sheet?.kind === 'history' && <HistorySheet k={k} onClose={() => setSheet(null)}/>}
    {sheet?.kind === 'weekly' && <WeeklySheet k={k} onClose={() => setSheet(null)} onOpen={() => { setSheet(null); d.open('all'); x.setSince('7'); }} onSettings={() => { setSheet(null); onOpenSettings?.('rules'); }}/>}
    {sheet?.kind === 'group' && <GroupSheet k={k} projects={sheet.projects} onClose={() => setSheet(null)}/>}
    {sheet?.kind === 'rename-group' && <RenameGroupSheet k={k} id={sheet.id} onClose={() => setSheet(null)}/>}
    {sheet?.kind === 'project' && <ProjectActionSheet k={k} onClose={() => { sc.cancelAction(); setSheet(null); }} onDone={() => { setSheet(null); void sc.load(true); }}/>}
    {sheet?.kind === 'trash-project' && <Sheet title={i18nTr('memory-desktop.moveTheWholeProjectTo2')} onClose={() => setSheet(null)}
      actions={<><button type="button" onClick={() => setSheet(null)}>{i18nTr('memory-desktop.cancel')}</button><button type="button" className="primary" onClick={() => { const slug = sheet.slug; setSheet(null); void d.trashProject(slug, ss.tree?.projects.find(p => p.slug === slug)?.name ?? slug).then(ok => { if (ok) void sc.load(true); }); }}>{i18nTr('memory-desktop.moveToTrash')}</button></>}>
      <p>{i18nTr('memory-desktop.allMemoriesOf')} <b>{ss.tree?.projects.find(p => p.slug === sheet.slug)?.name ?? sheet.slug}</b> {i18nTrn('memory-desktop.goToTrashNoAgent', { mod: mod })}</p>
    </Sheet>}
    {sheet?.kind === 'forget' && <ForgetSheet k={k} ids={sheet.ids} onClose={() => setSheet(null)}/>}
    {ms?.memory && <MoveSheet k={k} several={selection.length > 1 ? [...selection] : null} onClose={() => mv.close()}/>}
    {sheet?.kind === 'edit-pinned' && <EditPinnedSheet k={k} fact={sheet.fact} onClose={() => setSheet(null)}/>}
    {p9 && sheet?.kind === 'export-person' && <ExportPersonSheet c={pp} personKey={sheet.key} onClose={() => setSheet(null)} onSaved={() => { setSheet(null); d.say(`Saved everything about ${personName(sheet.key)}.`); }}/>}
    {p9 && sheet?.kind === 'forget-person' && <ForgetPersonSheet c={pp} personKey={sheet.key} onClose={() => setSheet(null)} onExport={() => setSheet({ kind: 'export-person', key: sheet.key })}
      onForgotten={text => { setSheet(null); if (d.getSnapshot().place === `people:${sheet.key}`) d.open('people'); d.say(text); void x.load(); void sc.load(true); void rv.load(); }}/>}
    {p6 && <CompareSheet c={pf} d={d}/>}
    <Notice toast={ds.toast} onUndo={() => void d.undo().then(() => { void x.afterUndo(); void sc.load(true); })} onShow={ds.toast?.show ? () => { if (ds.toast!.show === 'needs') onOpenDecisions?.(); else d.open(ds.toast!.show!); } : undefined} onDone={id => d.dismiss(id)}/>
    <Notice toast={trustToast} onUndo={() => { void trustUndo.current?.(); trustUndo.current = null; setTrustToast(null); }} onDone={id => setTrustToast(t => (t?.id === id ? null : t))}/>
  </section></P3.Provider>;
}

// ---------------------------------------------------------------- sidebar
type K = NonNullable<ReturnType<typeof useControllers>>;

function MemorySidebar({ trust, k, p6, p9, peopleLocal, onPersonMenu, filesNeedYou, searchRef, onRemember, menu, projectMenu, onNewGroup, onRenameGroup }: {
  trust: OutsideProjects | null; k: K; p6: boolean; p9: boolean; peopleLocal: boolean; onPersonMenu: (e: React.MouseEvent, key: string) => void; filesNeedYou: number; searchRef: React.RefObject<HTMLInputElement | null>; onRemember: () => void; menu: ReturnType<typeof useMenu>;
  projectMenu: (p: TreeProject) => MenuItem[]; onNewGroup: (projects: string[]) => void; onRenameGroup: (id: string) => void;
}) {
  const { d, x, sc } = k;
  const ds = useStore(d)!, xs = useStore(x)!, ss = useStore(sc)!;
  const [drop, setDrop] = useState<string | null>(null);
  const [query, setQuery] = useState(xs.query);
  // A search started outside the box (⌘K "Show all") shows in it.
  useEffect(() => { setQuery(xs.query); }, [xs.query]);
  const tree = ss.tree;
  const projects = (tree?.projects ?? []).filter(p => !p.archived && !p.mergedInto && !p.trashedAt).sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.name.localeCompare(b.name));
  const groups = Array.isArray(ds.groups) ? (ds.groups as readonly ProjectGroup[]) : [];
  const grouped = new Set(groups.flatMap(g => g.projects));
  const trashCount = ds.trash && ds.trash !== 'missing' ? ds.trash.items.length : null;
  const go = (p: Place) => { if (xs.query) { setQuery(''); x.setQuery(''); } d.open(p); };
  function search(q: string) {
    setQuery(q); x.setQuery(q);
    if (!placeScope(d.getSnapshot().place)) d.open('all');
  }
  function submit() {
    const q = query.trim();
    if (/^".*"$/.test(q)) { x.setQuery(q.slice(1, -1)); void x.load(); } else if (q.length >= 2) void x.searchMeaning(); else void x.load();
  }
  const row = (p: Place, icon: UiIconName, label: string, count?: number | null, badge?: boolean) =>
    <button key={p} type="button" className="nav-item dk-place" aria-current={ds.place === p && !ds.extra ? 'page' : undefined} onClick={() => go(p)}>
      <UiIcon name={icon} size={15}/><span className="dk-place-name">{label}</span>{count ? <span className={badge ? 'dk-badge-pill' : 'dk-count'}>{count}</span> : null}
    </button>;
  const dragStart = (e: DragEvent, slug: string) => { e.dataTransfer.setData('text/x-dpro-project', slug); e.dataTransfer.effectAllowed = 'move'; };
  const dragOver = (e: DragEvent, key: string) => { if ([...e.dataTransfer.types].includes('text/x-dpro-project')) { e.preventDefault(); setDrop(key); } };
  const dropOn = (e: DragEvent, target: { project?: string; group?: string | null }) => {
    const slug = e.dataTransfer.getData('text/x-dpro-project'); setDrop(null);
    if (!slug) return; e.preventDefault();
    if (target.project && target.project !== slug) {
      const g = d.groupOf(target.project);
      if (g) void d.moveToGroup(slug, g.id); else onNewGroup([target.project, slug]);
    } else if (target.group !== undefined) void d.moveToGroup(slug, target.group);
  };
  const projectRow = (p: TreeProject, nested: boolean) => <button key={p.slug} type="button" className="nav-item dk-place" data-nested={nested || undefined} data-drop={drop === `p:${p.slug}` || undefined}
    aria-current={ds.place === `project:${p.slug}` && !ds.extra ? 'page' : undefined} draggable onDragStart={e => dragStart(e, p.slug)} onDragOver={e => dragOver(e, `p:${p.slug}`)} onDragLeave={() => setDrop(null)} onDrop={e => dropOn(e, { project: p.slug })}
    onClick={() => go(`project:${p.slug}`)} onContextMenu={e => menu.at(e, projectMenu(p))} title={drop === `p:${p.slug}` ? i18nTr('memory-desktop.dropOnMakeAGroup', { name: String(p.name) }) : i18nTr('memory-desktop.folder', { name: String(p.name) })}>
    <Tile name={p.name}/><span className="dk-place-name">{skillTitle(p.name)}</span><OutsideTag store={trust} projectId={trust?.getSnapshot().view?.projects.find(v => v.projectId === p.slug || v.name === p.name)?.projectId}/>{p.pinned && <UiIcon name="pin" size={11}/>}{p.pendingReviews ? <span className="dk-count">{p.pendingReviews}</span> : null}
  </button>;
  return <nav className="dk-sidebar" aria-label={i18nTr('memory-desktop.memoryPlaces')}>
    <div className="dk-side-top">
      <label className="dk-search"><UiIcon name="search" size={13}/><input ref={searchRef} type="search" placeholder={i18nTr('memory-desktop.searchMemory')} aria-label={i18nTr('memory-desktop.searchMemory')} value={query}
        onChange={e => search(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } }}/><kbd className="dk-search-key" aria-hidden="true">{mod}F</kbd></label>
      <button type="button" className="primary dk-main" title={i18nTr('memory-desktop.addShortcut', { shortcut: `${mod}N` })} onClick={onRemember}><UiIcon name="plus" size={12}/>{i18nTr('memory-desktop.add')}</button>
    </div>
    {row('helper', 'brain', PLACE_NAME.helper)}
    {row('all', 'layers', PLACE_NAME.all)}
    {row('owner', 'avatar', PLACE_NAME.owner, tree?.company.drawers.owner)}
    {row('tasks', 'check', PLACE_NAME.tasks, tree?.company.drawers.task)}
    <p className="section-label dk-label" onDragOver={e => dragOver(e, 'out')} onDragLeave={() => setDrop(null)} onDrop={e => dropOn(e, { group: null })} data-drop={drop === 'out' || undefined}>
      <span>{i18nTr('memory-desktop.projects')}</span><button type="button" className="dk-label-add" aria-label={i18nTr('memory-desktop.newGroup')} title={i18nTr('memory-desktop.newGroupOfProjects')} onClick={() => onNewGroup([])}><UiIcon name="plus" size={11}/></button>
    </p>
    {ss.phase === 'loading' && !tree && <p className="dk-side-note" role="status">{i18nTr('memory-desktop.loading')}</p>}
    {groups.map(g => {
      const closed = ds.collapsed.includes(g.id);
      const members = projects.filter(p => g.projects.includes(p.slug));
      return <div key={g.id} className="dk-group">
        <button type="button" className="nav-item dk-place" data-drop={drop === `g:${g.id}` || undefined} aria-current={ds.place === `group:${g.id}` && !ds.extra ? 'page' : undefined} aria-expanded={!closed}
          onDragOver={e => dragOver(e, `g:${g.id}`)} onDragLeave={() => setDrop(null)} onDrop={e => dropOn(e, { group: g.id })}
          onClick={() => go(`group:${g.id}`)} onContextMenu={e => menu.at(e, [
            { label: i18nTr('memory-desktop.rename'), icon: 'pencil', run: () => onRenameGroup(g.id) },
            { label: g.shareWithin ? i18nTr('memory-desktop.keepEachProjectToItself') : i18nTr('memory-desktop.letItsProjectsReadEach'), icon: 'link', run: () => void d.updateGroup(g.id, { shareWithin: !g.shareWithin }) },
            'sep', { label: i18nTr('memory-desktop.ungroupProjectsStay'), icon: 'layers', run: () => void d.ungroup(g.id) },
          ])}>
          <span className="dk-chevron" role="presentation" data-open={!closed || undefined} onClick={e => { e.stopPropagation(); d.toggleCollapsed(g.id); }}><UiIcon name="chevron" size={11}/></span>
          <Tile name={g.name}/><span className="dk-place-name">{g.name}</span><span className="dk-muted">{g.label ?? i18nTr('memory-desktop.groupProjectCount', { count: members.length })}</span>
        </button>
        {!closed && members.map(p => projectRow(p, true))}
      </div>;
    })}
    {projects.filter(p => !grouped.has(p.slug)).map(p => projectRow(p, false))}
    {tree && !projects.length && <p className="dk-side-note">{i18nTr('memory-desktop.projectsAppearHereWhenGirru')}</p>}
    {ds.groups === 'missing' && projects.length > 1 && <p className="dk-side-note">{i18nTr('memory-desktop.groupsOfProjectsArriveWith')}</p>}
    <p className="section-label dk-label"><span>{i18nTr('memory-desktop.also')}</span></p>
    {row('people', 'users', PLACE_NAME.people, tree?.company.drawers.people)}
    {p9 && (tree?.people ?? []).slice().sort((a, b) => a.key.localeCompare(b.key)).map(p => <button key={p.key} type="button" className="nav-item dk-place" data-nested
      aria-current={ds.place === `people:${p.key}` && !ds.extra ? 'page' : undefined} onClick={() => go(`people:${p.key}`)} onContextMenu={e => onPersonMenu(e, p.key)}>
      <Avatar person name={personName(p.key)} size={16}/><span className="dk-place-name">{personName(p.key)}</span>{peopleLocal && <span className="dk-muted" title={i18nTr('memory-desktop.staysOnThisComputer')} aria-label={i18nTr('memory-desktop.staysOnThisComputer')}><UiIcon name="lock" size={11}/></span>}
    </button>)}
    {row('agents', 'sparkle', PLACE_NAME.agents)}
    {row('archived', 'archive', PLACE_NAME.archived, tree?.company.archivedProjects)}
    {row('trash', 'trash', PLACE_NAME.trash, trashCount)}
    {p6 && <>
      <p className="section-label dk-label"><span>{i18nTr('memory-desktop.codingApps')}</span></p>
      <button type="button" className="nav-item dk-place" aria-current={ds.extra === 'project-files' ? 'page' : undefined} onClick={() => d.setExtra('project-files')}>
        <UiIcon name="code" size={15}/><span className="dk-place-name">{i18nTr('memory-desktop.projectFiles')}</span>{filesNeedYou ? <span className="dk-badge-pill" title={i18nTr('memory-desktop.projectsThatNeedYou')}>{filesNeedYou}</span> : null}</button>
      <button type="button" className="nav-item dk-place" aria-current={ds.extra === 'handoffs' ? 'page' : undefined} onClick={() => d.setExtra('handoffs')}>
        <UiIcon name="handoff" size={15}/><span className="dk-place-name">{i18nTr('memory-desktop.handoffs')}</span></button>
    </>}
  </nav>;
}

// ---------------------------------------------------------------- list
/** S1b: what a meaning search looked in; inside a project one click searches all memory.
 * MEM-SEARCH-TIME-01 (MT1–MT2): how long it took, why when slow, and "As <agent>" (what that agent's own search finds). */
export function MeaningNotice({ k, projectName, s, agents }: { k: K; projectName: string | null; s?: ExplorerSnap; agents?: Record<string, string> }) {
  const words = <button type="button" className="link-button" onClick={() => void k.x.load()}>{i18nTr('memory-desktop.wordMatchesOnly')}</button>;
  const info = s?.searchInfo ?? null;
  const as = s && agents && Object.keys(agents).length > 0 ? <label className="mem-chip-select mem-as" title={i18nTr('memory-desktop.searchAsSeeWhatAn')}>{i18nTr('memory-desktop.as')}<select aria-label={i18nTr('memory-desktop.searchAs')} value={s.as} onChange={e => k.x.setAs(e.target.value)}>
    <option value="">{i18nTr('memory-desktop.you')}</option>
    {Object.entries(agents).sort((a, b) => a[1].localeCompare(b[1])).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
  </select></label> : null;
  const time = info ? <> · <span className="mem-search-time" title={i18nTr('memory-desktop.timeTheSearchTookOn')}>{searchTime(info)}</span></> : null;
  const off = info?.mode === 'words' ? <> {i18nTr('memory-desktop.meaningSearchIsOffThe')}</> : null;
  const by = info?.mode === 'words' ? i18nTr('memory-desktop.searchByWordsOnly') : i18nTr('memory-desktop.searchByMeaning');
  if (info?.as && s) {
    const n = s.items.length; const f = s.docs.length;
    return <p className="dk-inline-ok mem-search-line" role="status">{as}<span>{i18nTrn('memory-desktop.asFindsIt', { name: info.as.name, n: n })} {i18nTr('memory-desktop.memoryNoun', { count: n })}{f ? i18nTr('memory-desktop.file', { f: String(f), value: i18nTr('memory-desktop.partNoun', { count: f }) }) : ''}{time}{off}</span></p>;
  }
  if (!projectName) return <p className="dk-inline-ok mem-search-line">{as}<span>{i18nTrn('memory-desktop.foundBy', { by: by, time: time, off: off })}{info ? ' · ' : '. '}{words}</span></p>;
  const all = () => { k.d.setExtra(null); k.d.open('all'); const scope = placeScope('all'); if (scope && k.x.getSnapshot().scope !== scope) k.x.setScope(scope); void k.x.searchMeaning(); };
  return <p className="dk-inline-ok mem-search-line">{as}<span>{i18nTrn('memory-desktop.foundByIn', { by: by, b: <b>{projectName}</b>, time: time, off: off })} <button type="button" className="link-button" onClick={all}>{i18nTr('memory-desktop.searchAllMemory')}</button> · {words}</span></p>;
}
type ExplorerSnap = ReturnType<MemoryExplorerController['getSnapshot']>;

function MemoryList({ k, p9b = false, pinned, showPinned, onMenu, onPinnedMenu, empty, footer, projectName, onAdd }: { k: K; onAdd?: () => void; footer?: ReactNode; projectName?: string; p9b?: boolean; pinned: readonly PinnedFact[]; showPinned: boolean; onMenu: (e: React.MouseEvent, i: ExplorerItem) => void; onPinnedMenu: (e: React.MouseEvent, f: PinnedFact) => void; empty: ReactNode }) {
  const { x } = k;
  const s = useStore(x)!;
  const trust = useStore(k.tr)?.trust;
  const ss = useStore(k.sc);
  // Under id keys a project drawer's key is an id: show the project's name.
  const placeName = (drawer: string) => drawer.startsWith('project:') ? ss?.tree?.projects.find(p => p.slug === drawer.slice(8))?.name ?? drawerName(drawer) : drawerName(drawer);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [anchor, setAnchor] = useState<string | null>(null);
  const groups = useMemo(() => {
    const by = new Map<string, ExplorerItem[]>();
    for (const i of s.items) { const key = i.topicKey ?? ''; by.set(key, [...(by.get(key) ?? []), i]); }
    const named = [...by.entries()].filter(([key]) => key).sort((a, b) => b[1].length - a[1].length);
    return [...named, ...(by.has('') ? [['', by.get('')!] as [string, ExplorerItem[]]] : [])];
  }, [s.items]);
  const flat = groups.flatMap(([, items]) => items);
  // The list loads more by itself near the end.
  useEffect(() => {
    const el = bodyRef.current; if (!el) return;
    const on = () => { if (el.scrollTop + el.clientHeight > el.scrollHeight - 200) void x.more(); };
    el.addEventListener('scroll', on); return () => el.removeEventListener('scroll', on);
  }, [x]);
  useEffect(() => { if (s.open) bodyRef.current?.querySelector(`[data-id="${CSS.escape(s.open)}"]`)?.scrollIntoView?.({ block: 'nearest' }); }, [s.open]);
  if (s.phase === 'error') return <div className="dk-empty"><p>{s.notice}</p><button type="button" onClick={() => void x.load()}>{i18nTr('memory-desktop.tryAgain')}</button></div>;
  if (s.phase !== 'ready') return <p className="dk-empty" role="status">{i18nTr('memory-desktop.loadingMemories')}</p>;
  function click(e: React.MouseEvent, i: ExplorerItem) {
    if (e.metaKey || e.ctrlKey) { x.toggleCheck(i.id); setAnchor(i.id); return; }
    if (e.shiftKey && (anchor ?? s.open)) {
      const a = flat.findIndex(f => f.id === (anchor ?? s.open)); const b = flat.findIndex(f => f.id === i.id);
      for (const f of flat.slice(Math.min(a, b), Math.max(a, b) + 1)) if (!s.checked.includes(f.id)) x.toggleCheck(f.id);
      return;
    }
    if (s.checked.length) x.checkAllShown(false);
    setAnchor(i.id); void x.openMemory(i.id);
  }
  function keys(e: ReactKeyboardEvent) {
    if ((e.target as HTMLElement).closest('input, textarea, select')) return;
    const at = flat.findIndex(f => f.id === s.open);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = flat[Math.max(0, Math.min(flat.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))];
      if (next) { void x.openMemory(next.id); setAnchor(next.id); }
    } else if (e.key === 'Enter' && s.open) { e.preventDefault(); x.startEdit(); }
  }
  const count = s.items.length + (showPinned ? pinned.length : 0);
  return <div className="dk-list" ref={bodyRef} tabIndex={0} role="listbox" aria-label={i18nTr('memory-desktop.memories')} aria-multiselectable="true" onKeyDown={keys}>
    {s.result && <p className="dk-inline-ok" role="status">{s.result}</p>}
    {s.meaning && <MeaningNotice k={k} s={s} agents={ss?.agents} projectName={s.meaningIn ? projectName ?? s.meaningIn : null}/>}
    {!s.meaning && <OriginTabs active={s.app} onPick={v => x.setApp(v)}/>}
    {showPinned && pinned.length > 0 && !s.query && <section className="dk-list-group"><h3>{i18nTr('memory-desktop.pinnedForEveryAgent')}</h3>
      {pinned.map(f => <div key={f.id} className="dk-row" role="option" aria-selected={false} onContextMenu={e => onPinnedMenu(e, f)}>
        <span className="dk-row-icon"><UiIcon name="pin" size={14}/></span><span className="dk-row-text"><span className="dk-row-main" dir="auto"><WithSwatches text={oneLine(f.text)}/></span><span className="dk-row-sub">{i18nTr('memory-desktop.pinned')} {f.scope === 'company' ? i18nTr('memory-desktop.companyRule') : i18nTr('memory-desktop.forThisProject')}</span></span>
      </div>)}
    </section>}
    {groups.map(([topic, items]) => <section key={topic || '_'} className="dk-list-group">{(topic || groups.length > 1) && <h3>{topic ? topic.replace(/-/g, ' ').replace(/^./, c => c.toUpperCase()) : i18nTr('memory-desktop.other')}</h3>}
      {items.map(i => { const kind = kindOf(i); const checked = s.checked.includes(i.id); return <div key={i.id} data-id={i.id} className="dk-row" role="option" aria-selected={s.open === i.id || checked} data-checked={checked || undefined} data-replaced={i.supersededBy ? true : undefined}
        onClick={e => click(e, i)} onDoubleClick={() => { void x.openMemory(i.id).then(() => x.startEdit()); }} onContextMenu={e => { if (!checked && s.open !== i.id) void x.openMemory(i.id); onMenu(e, i); }}>
        <span className="dk-row-icon" title={kind.word}><UiIcon name={kind.icon} size={14}/></span>
        <span className="dk-row-text"><span className="dk-row-main dk-row-title" dir="auto"><KeyText text={i.title || oneLine(i.preview)}/></span>
          {i.lines && <span className="dk-row-lines" dir="auto"><KeyText text={i.lines}/></span>}
          <span className="dk-row-sub">{i.supersededBy ? i18nTr('memory-desktop.notTrueAnyMore') : ''}{i.originFile ? i.originFile : i.sourceApp ? i18nTr('memory-desktop.from', { sourceApp: String(i.sourceApp) }) : FROM_WORD[i.source ?? ''] ?? kind.word} · {ago(i.createdAt)}{!i.drawerId.startsWith('project:') || placeScope(k.d.getSnapshot().place) === 'company' ? ` · ${placeName(i.drawerId)}` : ''}{hiddenSummary(i.preview) ? <span className="dk-key-count"><UiIcon name="lock" size={10}/>{hiddenSummary(i.preview)}</span> : null}
            {s.open !== i.id && <> · <button type="button" className="link-button dk-read-more" tabIndex={-1}>{i18nTr('memory-desktop.readMore')}</button></>}</span></span>
        {p9b && <TrustChip t={trust?.[i.id]}/>}
      </div>; })}
    </section>)}
    {s.docs.length > 0 && <section className="dk-list-group"><h3>{i18nTr('memory-desktop.partsOfProjectFiles')}</h3>
      {s.docs.map((f, n) => <div key={`doc-${n}`} className="dk-row" role="option" aria-selected={false}>
        <span className="dk-row-icon" title={i18nTr('memory-desktop.partOfAProjectFile')}><UiIcon name="file" size={14}/></span>
        <span className="dk-row-text"><span className="dk-row-main" dir="auto" title={f.text}>“{oneLine(f.text).slice(0, 160)}”</span><span className="dk-row-sub">{f.file}{f.page ? i18nTr('memory-desktop.page', { page: String(f.page) }) : ''}</span></span>
      </div>)}
    </section>}
    {count === 0 && s.docs.length === 0 && <div className="dk-empty">{s.searchInfo?.as
      ? <><p>{i18nTrn('memory-desktop.findsNothingForInA', { name: s.searchInfo.as.name, oneLine: oneLine(s.query), name2: s.searchInfo.as.name })}</p>{onAdd && <button type="button" className="dk-empty-action" onClick={onAdd}><UiIcon name="plus" size={12}/>{i18nTr('memory-desktop.addToMemory')}</button>}</>
      : empty}</div>}
    {s.nextCursor && <p className="dk-more-row" role="status">{s.busy ? i18nTr('memory-desktop.loadingMore') : <button type="button" className="link-button" onClick={() => void x.more()}>{i18nTr('memory-desktop.loadMore')}</button>}</p>}
    {!s.nextCursor && !s.query && footer}
  </div>;
}

// ---------------------------------------------------------------- inspector
/**
 * MEM-READ-01 MR4: Edit opens Girru's shared document editor as a sheet (Text / Side by side / Preview,
 * find, undo, ⌘S, Esc). Importance sits in its bottom bar; "changed while you edit" stays a notice on top.
 * Hidden keys are lock chips in the preview; their references cannot reveal a value here.
 */
function MemoryEditSheet({ k, item, onSaved }: { k: K; item: ExplorerItem; onSaved: () => void }) {
  const { x } = k;
  const s = useStore(x)!; const ss = useStore(k.sc);
  const where = item.drawerId.startsWith('project:') ? ss?.tree?.projects.find(p => p.slug === item.drawerId.slice(8))?.name ?? drawerName(item.drawerId) : drawerName(item.drawerId);
  const save = (force = false) => { if (!s.busy && s.draft.trim()) void x.saveEdit(force).then(ok => { if (ok) onSaved(); }); };
  return <DocumentEditor title={i18nTr('memory-desktop.edit3', { value: String(item.title || 'Memory') })} note={where} maxLength={50000}
    files={[{ id: item.id, name: item.title || i18nTr('memory-desktop.memory'), content: s.draft }]} onChange={(_, t) => x.editDraft(t)} onClose={() => x.cancelEdit()} onSave={() => save()}
    message={s.busy ? i18nTr('memory-desktop.saving') : s.notice ?? i18nTr('memory-desktop.savedAsANewVersion')}
    leaf={(t, key) => <KeyText key={key} text={t}/>}
    ask={Object.keys(ss?.agents ?? {}).length ? { agents: Object.entries(ss!.agents).map(([id, name]) => ({ id, name })), run: (agentId, request, text) => k.sc.askAgent(agentId, request, text, item.drawerId) } : undefined}
    banner={s.conflict ? <div className="dk-ask" role="alert"><p>{i18nTrn('memory-desktop.nothingWasOverwrittenSavedMeanwhile', { b: <b>{i18nTr('memory-desktop.thisMemoryChangedWhileYou')}</b> })}</p><p className="dk-insp-text" dir="auto">{s.conflict.content}</p>
      <div className="actions"><button type="button" className="primary" disabled={s.busy} onClick={() => save(true)}>{i18nTr('memory-desktop.saveMineAsTheNewest')}</button><button type="button" disabled={s.busy} onClick={() => void x.keepTheirs()}>{i18nTr('memory-desktop.keepTheirs')}</button></div></div> : undefined}
    footer={<label className="doc-importance">{i18nTr('memory-desktop.importance')}<input type="range" min={1} max={10} value={s.draftImportance} onChange={e => x.editImportance(Number(e.target.value))}/><b>{s.draftImportance}</b></label>}/>;
}

function MemoryInspector({ k, item, p6 = false, p9b = false, onHistory, onTrash, onChecked, onRules, onCodingApps }: { k: K; item: ExplorerItem; p6?: boolean; p9b?: boolean; onHistory: () => void; onTrash: () => void; onChecked?: (id: string) => void; onCodingApps?: () => void; /** Opens Library › Rules for its project. */ onRules?: () => void }) {
  const { x, d, mv, sc, tr } = k;
  const s = useStore(x)!; const ss = useStore(sc)!; const ts = useStore(tr)!;
  const t = p9b ? ts.trust[item.id] : undefined;
  const insMenu = useMenu();
  useEffect(() => { if (p9b) void tr.loadTrust([item.id]); }, [p9b, item.id, s.full]);
  const det = s.detail; const kind = kindOf(item); const p3 = useContext(P3); const v = det?.id === item.id ? det.validity ?? null : null;
  const by = item.sourceAgentId ? ss.agents[item.sourceAgentId] ?? i18nTr('memory-desktop.sourceAnAgent') : item.sourceApp ?? SOURCE_LABEL[item.source ?? ''] ?? kind.word;
  const before = { content: s.full ?? item.preview, importance: item.importance };
  return <div className="dk-insp">
    {s.editing && <MemoryEditSheet k={k} item={item} onSaved={() => { d.edited(item.id, before); tr.forgetTrust(item.id); }}/>}
    {<div className="dk-insp-text dk-insp-md" dir="auto">{(() => { const r = readableBody(s.full ?? item.preview, item.title); return <>
      {r.heading && <h1>{r.heading}</h1>}
      <MarkdownDocument text={r.body} leaf={(t, key) => <KeyText key={key} text={t} reveal={id => k.hk.reveal(id)}/>}/></>; })()}</div>}
    {!s.editing && <div className="dk-insp-icons">
      <IconButton icon="pencil" label={i18nTr('memory-desktop.edit')} shortcut="↩" onClick={() => x.startEdit()}/>
      <IconButton icon="pin" label={i18nTr('memory-desktop.pinForEveryAgent')} onClick={() => void d.pin(s.full ?? item.preview, item.drawerId)}/>
      <IconButton icon="move" label={i18nTr('memory-desktop.move')} shortcut={`${mod}M`} onClick={() => void mv.open({ id: item.id, text: item.preview, drawerId: item.drawerId, topicKey: item.topicKey })}/>
      <IconButton icon="trash" label={i18nTr('memory-desktop.moveToTrash')} shortcut="⌫" onClick={onTrash}/>
      {p9b && <IconButton icon="more" label={i18nTr('memory-desktop.more')} onClick={e => insMenu.at(e, [
        { label: i18nTr('memory-desktop.markAsVerified'), icon: 'check', shortcut: VERIFY_SHORTCUT, disabled: !t || t.level === 'verified', run: () => void tr.verify(item.id) },
        { label: i18nTr('memory-desktop.history'), icon: 'history', run: onHistory },
      ])}/>}
    </div>}
    {p9b && <ContextMenu menu={insMenu.menu} onClose={insMenu.close}/>}
    {s.conflict && !s.editing && <div className="dk-ask" role="alert"><p>{i18nTrn('memory-desktop.nothingWasOverwrittenSavedMeanwhile', { b: <b>{i18nTr('memory-desktop.thisMemoryChangedWhileYou')}</b> })}</p><p className="dk-insp-text" dir="auto">{s.conflict.content}</p>
      <div className="actions"><button type="button" className="primary" disabled={s.busy} onClick={() => void x.saveEdit(true).then(ok => { if (ok) d.edited(item.id, before); })}>{i18nTr('memory-desktop.saveMineAsTheNewest')}</button><button type="button" disabled={s.busy} onClick={() => void x.keepTheirs()}>{i18nTr('memory-desktop.keepTheirs')}</button></div>
      <p className="fine-print">{i18nTr('memory-desktop.savingYoursMakesANew')}</p></div>}
    {p3 && v?.validTo && <div className="dk-ask dk-replaced"><p><UiIcon name="history" size={13}/> {i18nTrn('memory-desktop.notTrueAnyMoreSince', { toLocaleDateString: new Date(v.validTo).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' }) })}</p>
      {v.supersededBy && <div className="actions"><button type="button" className="link-button" onClick={() => void x.openMemory(v.supersededBy!)}>{i18nTr('memory-desktop.openTheNewerOne')}</button></div>}</div>}
    <dl className="dk-facts">
      <dt>{i18nTr('memory-desktop.from2')}</dt><dd><Avatar name={by}/>{by}, {new Date(`${item.createdAt}Z`).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' })}</dd>
      {p3 && v?.trust && <><dt>{i18nTr('memory-desktop.trust')}</dt><dd className="dk-trust" data-trust={v.trust}><UiIcon name={v.trust === 'checked' ? 'check' : v.trust === 'imported' ? 'download' : 'sparkle'} size={13}/>{TRUST_LABEL[v.trust]}
        {v.trust !== 'checked' && <button type="button" className="link-button" disabled={s.busy} onClick={() => void x.setChecked(item.id, true).then(ok => { if (ok) onChecked?.(item.id); })}>{i18nTr('memory-desktop.markAsChecked')}</button>}</dd></>}
      {p3 && v && v.replaces.length > 0 && <><dt>{i18nTr('memory-desktop.valid')}</dt><dd>since {v.validFrom ? new Date(v.validFrom).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' }) : i18nTr('memory-desktop.itWasSaved')} {i18nTr('memory-desktop.replacesAnOlderFact')} <button type="button" className="link-button" onClick={() => { const older = v.replaces[0]; void (s.replaced ? x.openMemory(older) : x.showReplaced(true).then(() => x.openMemory(older))); }}>open</button></dd></>}
      <dt>{i18nTr('memory-desktop.where')}</dt><dd>{item.drawerId.startsWith('project:') ? ss.tree?.projects.find(p => p.slug === item.drawerId.slice(8))?.name ?? drawerName(item.drawerId) : drawerName(item.drawerId)}</dd>
      {p9b && <HowSureRows t={t} names={ss.agents}/>}
      <dt>{i18nTr('memory-desktop.used')}</dt><dd>{det ? (det.usage.usedIn ? (det.usage.lastUsedAt ? i18nTr('memory-desktop.inRepliesLast', { count: det.usage.usedIn, ago: String(ago(det.usage.lastUsedAt)) }) : i18nTr('memory-desktop.inReplies', { count: det.usage.usedIn })) : i18nTr('memory-desktop.notUsedInAReply')) : '…'}</dd>
      <dt>{i18nTr('memory-desktop.readBy')}</dt><dd>{det ? (det.readers.all ? i18nTr('memory-desktop.everyAgent') : i18nTr('memory-desktop.ofAgents', { count: String(det.readers.count), total: String(det.readers.total) })) : '…'}</dd>
      {det && det.graph.entities.length > 0 && <><dt>{i18nTr('memory-desktop.onTheMap')}</dt><dd className="dk-chips">{det.graph.entities.slice(0, 6).map(e => <span key={e.id} className="dk-chip">{e.name}</span>)}</dd></>}
      {item.topicKey && <><dt>{i18nTr('memory-desktop.topic')}</dt><dd>{item.topicKey.replace(/-/g, ' ')}</dd></>}
      {onRules && item.drawerId.startsWith('project:') && <><dt>{i18nTr('memory-desktop.rules')}</dt><dd><button type="button" className="link-button" onClick={onRules}>{i18nTr('memory-desktop.rulesForThisProject')}</button></dd></>}
      {item.alsoIn?.length ? <AlsoInRow k={k} item={item} name={ss.tree?.projects.find(p => p.slug === item.drawerId.slice(8))?.name ?? ''} onCodingApps={onCodingApps}/> : null}
      <dt>{i18nTr('memory-desktop.inGirru')}</dt><dd>{i18nTr('memory-desktop.databaseAndFile')}</dd>
      <dt>{i18nTr('memory-desktop.history')}</dt><dd><button type="button" className="link-button" onClick={onHistory}>{s.versions ? `${s.versions.length} ${s.versions.length === 1 ? 'version' : 'versions'}` : 'versions'}</button></dd>
    </dl>
    {/* Board MS (MS1): where an imported memory came from, first. */}
    <MemoryCameFrom disc={k.disc} memoryId={item.id} version={s.versions?.length ?? 0}/>
    {p6 && item.drawerId.startsWith('project:') && <MemoryWhereLoader k={k} memoryId={item.id} slug={item.drawerId.slice(8)} name={ss.tree?.projects.find(p => p.slug === item.drawerId.slice(8))?.name ?? ''} versions={s.versions?.length ?? 0}/>}
    <p className="fine-print">{i18nTrn('memory-desktop.rightClickAMemoryFor', { mod: mod })}</p>
  </div>;
}

/**
 * MEM-UNIFY-01 (board M41): "Also in" — where Girru wrote this memory in each coding app. One row of the apps' logos;
 * colour only when something needs you. Hover a logo = the file and line; click a logo = open that file;
 * click the row = where it is written. Waiting / changed by hand (Use mine, ⋯ › Use Girru's) / could not write
 * (Show = Settings › Coding apps) / switched off (grey logo) / only in Girru (private).
 */
const APP_STATE_TEXT: Record<AppWhere['state'], () => string> = {
  written: () => i18nTr('memory-desktop.appStateWritten'), waiting: () => i18nTr('memory-desktop.appStateWaiting'), changed: () => i18nTr('memory-desktop.appStateChanged'),
  failed: () => i18nTr('memory-desktop.appStateFailed'), off: () => i18nTr('memory-desktop.appStateOff'), private: () => i18nTr('memory-desktop.appStatePrivate'),
};
function AlsoInRow({ k, item, name, onCodingApps }: { k: K; item: ExplorerItem; name: string; onCodingApps?: () => void }) {
  const fs = useStore(k.pf)!;
  const [where, setWhere] = useState<MemoryWhere | null>(null);
  const [round, setRound] = useState(0);
  const [open, setOpen] = useState(false);
  const menu = useMenu();
  useEffect(() => { if (fs.phase === 'idle') void k.pf.load(); }, [k.pf]);
  const projectId = fs.phase === 'ready' && item.drawerId.startsWith('project:') ? bridgeProjectFor(item.drawerId.slice(8), name, fs.projects)?.projectId ?? null : null;
  useEffect(() => {
    if (!projectId) { setWhere(null); return; }
    let live = true;
    void k.pf.where(projectId, item.id).then(w => { if (live) setWhere(w && w !== 'error' ? w : null); });
    return () => { live = false; };
  }, [k.pf, projectId, item.id, round]);
  const apps = where?.apps;
  const label = <dt>{i18nTr('memory-desktop.alsoIn')}</dt>;
  // Before the answer comes (or without the shared memory): the logos of the apps it is written to.
  if (!apps) return <>{label}<dd className="dk-also-in" title={i18nTr('memory-desktop.alsoInHint')}>{(item.alsoIn ?? []).map(a => <AppLogo key={a} name={APP_LABEL[a] ?? a} size={13}/>)}</dd></>;
  if (apps.every(a => a.state === 'private' || a.state === 'off') && apps.some(a => a.state === 'private')) return <>{label}<dd className="fine-print" title={i18nTr('memory-desktop.onlyInGirruHint')}>{i18nTr('memory-desktop.onlyInGirru')}</dd></>;
  const where1 = (a: AppWhere) => `${a.path}${a.line ? ` · ${i18nTr('memory-desktop.lineN', { line: String(a.line) })}` : ''}`;
  const tip = (a: AppWhere) => a.state === 'off' ? i18nTr('memory-desktop.appSwitchedOff', { name: a.name }) : `${a.name} · ${where1(a)}`;
  const reveal = (a: AppWhere) => { if (a.absolute && canRevealFolder()) revealFolder(a.absolute); };
  const waiting = apps.filter(a => a.state === 'waiting'), changed = apps.find(a => a.state === 'changed'), failed = apps.find(a => a.state === 'failed');
  const useMine = (a: AppWhere) => { if (!a.text) return; k.x.startEdit(); k.x.editDraft(a.text); void k.x.saveEdit().then(() => setRound(n => n + 1)); };
  const useGirrus = (a: AppWhere) => {
    if (!projectId) return;
    void k.pf.useGirru(projectId, a.path).then(token => {
      setRound(n => n + 1);
      if (token) k.d.remember(i18nTr('memory-desktop.girruPartBackIn', { file: a.path }), async () => { const ok = await k.pf.undo(projectId, token); setRound(n => n + 1); return ok; });
    });
  };
  return <>{label}<dd className="dk-also-in" data-popover-anchor>
    {apps.filter(a => a.state !== 'private').map(a => <button key={a.app} type="button" className="dk-also-in-app" data-state={a.state} title={tip(a)} aria-label={tip(a)} onClick={() => (a.absolute ? reveal(a) : setOpen(true))}><AppLogo name={a.name} size={13}/></button>)}
    {failed ? <span className="dk-also-in-bad">{i18nTr('memory-desktop.appCouldNotWrite', { name: failed.name, why: failed.reason === 'folder_not_found' ? i18nTr('memory-desktop.folderNotFound') : i18nTr('memory-desktop.couldNotWrite') })}{onCodingApps && <button type="button" className="link-button" onClick={onCodingApps}>{i18nTr('memory-desktop.show')}</button>}</span>
      : changed ? <span>{i18nTr('memory-desktop.changedIn', { file: changed.path })}{changed.text && <button type="button" className="link-button" disabled={fs.busy} onClick={() => useMine(changed)}>{i18nTr('memory-desktop.useMine')}</button>}
        <IconButton icon="more" label={i18nTr('memory-desktop.more')} onClick={e => menu.at(e, [{ label: i18nTr('memory-desktop.useGirrus'), icon: 'undo', run: () => useGirrus(changed) }])}/></span>
      : waiting.length ? <span className="fine-print">{i18nTr('memory-desktop.appWaits', { name: waiting.map(a => a.name).join(', ') })}</span>
      : apps.some(a => a.state === 'written') ? <UiIcon name="check" size={13}/> : null}
    <button type="button" className="link-button" onClick={() => setOpen(o => !o)}>{i18nTr('memory-desktop.whereItIsWritten')}</button>
    <Popover open={open} onClose={() => setOpen(false)} label={i18nTr('memory-desktop.whereItIsWritten')}>
      <ul className="dk-also-in-list">{apps.filter(a => a.state !== 'private').map(a => <li key={a.app} data-state={a.state}>
        <AppLogo name={a.name} size={14}/><span><b>{a.name}</b><small dir="ltr">{where1(a)}</small></span>
        <span className="fine-print">{APP_STATE_TEXT[a.state]()}</span>
        {a.absolute && canRevealFolder() && <button type="button" className="link-button" onClick={() => reveal(a)}>{i18nTr('memory-desktop.open')}</button>}
      </li>)}</ul>
      <p className="fine-print">{i18nTr('memory-desktop.sameWordsInAll')}</p>
    </Popover>
    <ContextMenu menu={menu.menu} onClose={menu.close}/>
  </dd></>;
}

/** MemorySearchProject S1e: loads "Where it appears" for a project memory (asked again after an edit makes a new version). */
function MemoryWhereLoader({ k, memoryId, slug, name, versions }: { k: K; memoryId: string; slug: string; name: string; versions: number }) {
  const fs = useStore(k.pf)!;
  const [where, setWhere] = useState<MemoryWhere | null | 'error' | 'loading'>('loading');
  const [round, setRound] = useState(0);
  useEffect(() => { if (fs.phase === 'idle') void k.pf.load(); }, [k.pf]);
  const projectId = fs.phase === 'ready' ? bridgeProjectFor(slug, name, fs.projects)?.projectId ?? null : null;
  useEffect(() => {
    if (!projectId) { setWhere(fs.phase === 'ready' || fs.phase === 'missing' ? null : 'loading'); return; }
    let live = true; setWhere(w => (w && w !== 'error' && w !== 'loading' && w.id === memoryId ? w : 'loading'));
    void k.pf.where(projectId, memoryId).then(w => { if (live) setWhere(w); });
    return () => { live = false; };
  }, [k.pf, projectId, memoryId, versions, round, fs.phase]);
  const [update, setUpdate] = useState<UpdatePreview | null>(null);
  const openUpdate = (f: OwnerFileMatch) => { if (projectId && f.line) void k.pf.previewUpdate(projectId, { id: memoryId, path: f.path, line: f.line }).then(setUpdate); };
  const writeUpdate = (p: UpdatePreview) => {
    if (!projectId) return;
    void k.pf.applyUpdate(projectId, memoryId, p).then(token => {
      if (!token) return;
      setUpdate(null); setRound(n => n + 1);
      k.d.remember(`Updated ${p.path}, line ${p.line}.`, async () => { const ok = await k.pf.undoUpdate(projectId, token); setRound(n => n + 1); return ok; });
    });
  };
  return <>
    <WhereItAppears where={where} busy={fs.busy}
      onWriteAgain={projectId ? () => void k.pf.rewrite(projectId).then(() => setRound(n => n + 1)) : undefined}
      onCopy={() => { void navigator.clipboard?.writeText(memoryId); k.d.say(i18nTr('memory-desktop.memoryNumberCopied')); }}
      onUpdate={projectId ? openUpdate : undefined}/>
    {update && <Sheet title={i18nTr('memory-desktop.updateTheFile')} onClose={() => setUpdate(null)} actions={<><button type="button" onClick={() => setUpdate(null)}>{i18nTr('memory-desktop.cancel')}</button>
      <button type="button" className="primary" disabled={fs.busy} onClick={() => writeUpdate(update)}>{i18nTr('memory-desktop.updateTheFile')}</button></>}>
      <UpdatePreviewBody preview={update}/></Sheet>}
  </>;
}

/** MR7: a size in tokens, short ("18.4k"). */
const kTokens = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k` : String(n));
/** MR7: folded parts and the panel's shown/hidden choice last while the app runs (the app keeps no browser storage). */
/** The project panel starts closed: the middle shows the project's memories, and Project settings (⌥⌘I) opens the panel. */
const panelPrefs = { folded: [] as string[], hidden: true };
function readFolded(): string[] { return [...panelPrefs.folded]; }

/** MemorySearchProject S1d: the memory files Girru writes into this project's folder, with how each stands. */
export function WrittenFiles({ k, project, onOpen }: { k: Pick<K, 'pf'>; project: Pick<TreeProject, 'slug' | 'name'>; onOpen?: () => void }) {
  const fs = useStore(k.pf)!;
  useEffect(() => { if (fs.phase === 'idle') void k.pf.load(); }, [k.pf]);
  return <GirruFilesList files={fs.phase === 'ready' ? bridgeProjectFor(project.slug, project.name, fs.projects) : null} onOpen={onOpen}/>;
}

/** A part of the project panel you can fold, like Chat's side panel; remembered on this computer. */
function PanelPart({ id, title, aside, folded, onFold, children }: { id: string; title: string; aside?: ReactNode; folded: boolean; onFold: (id: string) => void; children: ReactNode }) {
  return <section className="dk-part" data-folded={folded || undefined} aria-label={title}>
    <h4><button type="button" className="dk-part-head" aria-expanded={!folded} onClick={() => onFold(id)}><UiIcon name={folded ? 'chevron' : 'chevron-down'} size={12}/>{title}</button>{aside && <span className="dk-part-aside">{aside}</span>}</h4>
    {!folded && children}
  </section>;
}

/**
 * MEM-READ-01 MR7: the project's side panel, like Chat's: a status line (memory in tokens, what an agent loads per reply),
 * then parts to fold — Read by (each agent's Read only / Read + write, changed here with Undo), Coding apps, Size, Project.
 */
export function ProjectInspector({ k, p6 = false, project, onSettings, onGroup, onOpenFiles }: { k: K; p6?: boolean; project: TreeProject; onSettings?: (t: SettingsTarget) => void; onGroup: () => void; onOpenFiles: () => void }) {
  const { d, sc, disc, pf, x } = k;
  const ss = useStore(sc)!; const ds = useStore(d)!; const dv = useStore(disc); const fs = useStore(pf)!; const xs = useStore(x)!;
  // MemorySearchProject S1c: counts by source of this project's list (the explorer's facets; no extra request).
  const came = xs.scope === `project:${project.slug}` && xs.phase === 'ready' ? cameFrom(xs.facets.source) : null;
  useEffect(() => { if (!dv?.view) void disc.load(); }, [disc]);
  useEffect(() => { if (p6 && fs.phase === 'idle') void pf.load(); }, [p6, pf]);
  // P6c1: the memory project's folder for coding apps (same id with P3, else the one with the same name).
  const files = p6 && fs.phase === 'ready' ? bridgeProjectFor(project.slug, project.name, fs.projects) : null;
  const roots = (dv?.view?.roots ?? []).filter(r => (r.project ?? '').toLowerCase() === project.slug || r.name.toLowerCase() === project.name.toLowerCase());
  const folders = roots.flatMap(r => r.group ? r.group.members.map(m => ({ path: m.path, how: i18nTr('memory-desktop.folderJoinedByYou') })) : [{ path: r.path ?? r.name, how: r.path?.startsWith('/') ? i18nTr('memory-desktop.folderThisComputer') : i18nTr('memory-desktop.folderOlderComputer') }]);
  const suggestion = (dv?.view?.suggestions ?? []).find(s => roots.some(r => r.id === s.a.id || r.id === s.b.id));
  const group = d.groupOf(project.slug);
  const dept = ss.tree?.departments.find(x => x.id === project.departmentId);
  const [allReaders, setAllReaders] = useState(false);
  const [folded, setFolded] = useState<string[]>(readFolded);
  const [busyAgent, setBusyAgent] = useState<string | null>(null);
  const fold = (id: string) => setFolded(f => { const next = f.includes(id) ? f.filter(x => x !== id) : [...f, id]; panelPrefs.folded = next; return next; });
  const size = ss.size;
  const readers = ss.usage ?? [];
  const writers = readers.filter(u => u.write).length;
  async function setWrite(agentId: string, name: string, write: boolean) {
    setBusyAgent(agentId);
    const undo = await sc.setReaderWrite(project.slug, agentId, write);
    setBusyAgent(null);
    if (!undo) { d.say(i18nTr('memory-desktop.agentNotChangedTryAgain', { name })); return; }
    d.remember(i18nTr(write ? 'memory-desktop.agentNowReadsAndWrites' : 'memory-desktop.agentNowOnlyReads', { name, project: project.name }), undo);
  }
  return <div className="dk-insp dk-project-panel">
    <div className="dk-insp-head"><Tile name={project.name} size={28}/><div><h3>{project.name}</h3>
      <p className="fine-print dk-status-line">{size ? <>{i18nTrn('memory-desktop.tokensOfMemoryAgentsLoad', { kTokens: kTokens(size.total), kTokens2: kTokens(size.perReply) })}</> : folders.length > 1 ? i18nTr('memory-desktop.oneProjectMadeOfFolders', { length: String(folders.length) }) : i18nTr('memory-desktop.itsMemory')}</p></div></div>
    <PanelPart id="came" title={i18nTr('memory-desktop.whereItsMemoriesCameFrom')} folded={folded.includes('came')} onFold={fold}>
      {came === null ? <p className="fine-print">{i18nTr('memory-desktop.counting')}</p> : came.length ? <ul className="dk-came">{came.map(c => <li key={c.source}>
        <button type="button" className="dk-came-row" aria-pressed={xs.source === c.source} title={xs.source === c.source ? i18nTr('memory-desktop.showEveryMemory') : i18nTr('memory-desktop.showOnlyTheOnes', { label: String(c.label) })} onClick={() => x.setSource(xs.source === c.source ? '' : c.source)}>
          <UiIcon name={c.icon} size={13}/><span>{c.n} {c.label}</span></button></li>)}</ul>
        : <p className="fine-print">{i18nTr('memory-desktop.nothingRememberedHereYet')}</p>}
    </PanelPart>
    <PanelPart id="readers" title={i18nTr('memory-desktop.readBy')} folded={folded.includes('readers')} onFold={fold}
      aside={<>{ss.usage === null ? '…' : i18nTr('memory-desktop.canWrite', { length: String(readers.length), value: String(readers.length === 1 ? 'agent' : 'agents'), writers: String(writers) })} · <button type="button" className="link-button" onClick={() => onSettings?.('access')}>{i18nTr('memory-desktop.change')}</button></>}>
      {readers.length ? <ul className="dk-readers">{(allReaders ? readers : readers.slice(0, 6)).map(u => <li key={u.agentId}><Avatar name={u.name}/><span className="dk-reader-name"><b>{u.name}</b><span className="fine-print">{u.why}</span></span>
        <button type="button" className="dk-level-tag" data-write={u.write || undefined} disabled={busyAgent === u.agentId} title={u.write ? i18nTr('memory-desktop.clickReadOnly') : i18nTr('memory-desktop.clickReadWrite')} onClick={() => void setWrite(u.agentId, u.name, !u.write)}>{u.write ? i18nTr('memory-desktop.readWrite') : i18nTr('memory-desktop.readOnly')}</button></li>)}</ul>
        : <p className="fine-print">{ss.usage === null ? i18nTr('memory-desktop.checkingWhoReadsIt') : i18nTr('memory-desktop.noAgentReadsThisProject')}</p>}
      <div className="actions">{readers.length > 6 && <button type="button" className="link-button" onClick={() => setAllReaders(v => !v)}>{allReaders ? i18nTr('memory-desktop.showFewer') : i18nTr('memory-desktop.seeAll', { length: String(readers.length) })}</button>}<button type="button" onClick={() => onSettings?.('access')}>{i18nTr('memory-desktop.addAnAgent')}</button></div>
      <p className="fine-print">{i18nTr('memory-desktop.onlyAgentsWithReadWrite')}</p>
    </PanelPart>
    {p6 && (fs.phase === 'ready' || fs.phase === 'loading') && <PanelPart id="apps" title={i18nTr('memory-desktop.codingApps')} folded={folded.includes('apps')} onFold={fold}>
      {files ? <ProjectSwitches c={pf} d={d} project={files}/> : fs.phase === 'ready' && <p className="fine-print">{i18nTr('memory-desktop.thisProjectHasNoFolder')}</p>}</PanelPart>}
    <PanelPart id="files" title={i18nTr('memory-desktop.memoryFiles')} folded={folded.includes('files')} onFold={fold} aside={<button type="button" className="link-button" onClick={onOpenFiles}>{i18nTr('memory-desktop.open')}</button>}>
      <p className="fine-print">{size ? i18nTr('memory-desktop.readForMemoryAndThe', { value: String(size.keyFiles.count + size.documents.count), value2: String(size.keyFiles.count + size.documents.count === 1 ? 'file' : 'files') }) : i18nTr('memory-desktop.theFilesReadForMemory')}</p>
    </PanelPart>
    <PanelPart id="size" title={i18nTr('memory-desktop.size')} aside={size ? `≈ ${kTokens(size.total)} tokens` : '…'} folded={folded.includes('size')} onFold={fold}>
      {size ? <><dl className="dk-facts dk-size">
        <dt>{size.memories.count} {size.memories.count === 1 ? 'memory' : 'memories'}</dt><dd>≈ {kTokens(size.memories.tokens)}</dd>
        <dt>{size.keyFiles.count} key {size.keyFiles.count === 1 ? 'file' : 'files'}</dt><dd>≈ {kTokens(size.keyFiles.tokens)}</dd>
        <dt>{size.documents.count} other {size.documents.count === 1 ? 'document' : 'documents'}</dt><dd>≈ {kTokens(size.documents.tokens)}</dd>
        {size.summaries.count > 0 && <><dt>{i18nTr('memory-desktop.summaries')}</dt><dd>≈ {kTokens(size.summaries.tokens)}</dd></>}
      </dl>{size.biggest && <p className="fine-print">{i18nTrn('memory-desktop.biggest', { name: size.biggest.name, kTokens: kTokens(size.biggest.tokens) })}</p>}
      <p className="fine-print">{i18nTr('memory-desktop.estimatesAnAgentLoadsThe')}</p></> : <p className="fine-print">{i18nTr('memory-desktop.counting')}</p>}
    </PanelPart>
    <PanelPart id="project" title={i18nTr('memory-desktop.project')} folded={folded.includes('project')} onFold={fold}>
      {folders.length > 0 && <ul className="dk-folders">{folders.map(f => <li key={f.path}><UiIcon name="folder" size={13}/><span className="dk-path" title={f.path}>{f.path}</span><span className="fine-print">{f.how}</span></li>)}</ul>}
      <div className="actions"><button type="button" onClick={() => onSettings?.('projects')}>{i18nTr('memory-desktop.addAFolder')}</button>{folders.length > 1 && <button type="button" onClick={() => onSettings?.('projects')}>{i18nTr('memory-desktop.separate')}</button>}</div>
      {suggestion && <div className="dk-ask"><p>{i18nTrn('memory-desktop.looksLikeTheSameProject', { b: <b>{suggestion.a.name}</b>, b2: <b>{suggestion.b.name}</b> })}</p>
        <div className="actions"><button type="button" className="primary" onClick={() => disc.startMerge([suggestion.a.id, suggestion.b.id], project.name)}>{i18nTr('memory-desktop.join')}</button><button type="button" onClick={() => void disc.dismissSuggestion(suggestion)}>{i18nTr('memory-desktop.notTheSame')}</button></div></div>}
      <dl className="dk-facts">
        <dt>{i18nTr('memory-desktop.group')}</dt><dd>{group ? group.name : <button type="button" className="link-button" onClick={onGroup}>{ds.groups === 'missing' ? 'none' : i18nTr('memory-desktop.addToAGroup')}</button>}</dd>
        <dt>{i18nTr('memory-desktop.department')}</dt><dd>{dept?.name ?? '—'}</dd>
        <dt>{i18nTr('memory-desktop.memories')}</dt><dd>{project.memories}</dd>
        <dt>{i18nTr('memory-desktop.rules')}</dt><dd>{ss.rules.length ? i18nTr('memory-desktop.itsOwn') : i18nTr('memory-desktop.sameAs', { value: String(dept?.name ?? 'the company') })} · <button type="button" className="link-button" onClick={() => onSettings?.('rules')}>change</button></dd>
      </dl>
    </PanelPart>
  </div>;
}

// ---------------------------------------------------------------- other places
function AgentsPlace({ names, onOpen }: { names: Readonly<Record<string, string>>; onOpen: (id: string) => void }) {
  const list = Object.entries(names).sort((a, b) => a[1].localeCompare(b[1]));
  if (!list.length) return <div className="dk-empty"><p>{i18nTr('memory-desktop.noAgentsYetEachAgent')}</p></div>;
  return <div className="dk-list" role="listbox" aria-label={i18nTr('memory-desktop.agents')}>{list.map(([id, name]) => <div key={id} className="dk-row" role="option" aria-selected={false} onClick={() => onOpen(id)}>
    <span className="dk-row-icon"><Avatar name={name}/></span><span className="dk-row-text"><span className="dk-row-main">{name}</span><span className="dk-row-sub">{i18nTr('memory-desktop.whatItKnowsItsLessons')}</span></span></div>)}</div>;
}
function ArchivedPlace({ projects, onOpen, onBack }: { projects: TreeProject[]; onOpen: (slug: string) => void; onBack: (slug: string) => void }) {
  if (!projects.length) return <div className="dk-empty"><p>{i18nTr('memory-desktop.archivedProjectsAreKeptFor')}</p></div>;
  return <div className="dk-list" role="listbox" aria-label={i18nTr('memory-desktop.archivedProjects')}>{projects.map(p => <div key={p.slug} className="dk-row" role="option" aria-selected={false} onClick={() => onOpen(p.slug)}>
    <span className="dk-row-icon"><Tile name={p.name}/></span><span className="dk-row-text"><span className="dk-row-main">{p.name}</span><span className="dk-row-sub">{i18nTrn('memory-desktop.memoriesArchived', { memories: p.memories })} {p.archivedAt ? ago(p.archivedAt) : ''}</span></span>
    <button type="button" onClick={e => { e.stopPropagation(); onBack(p.slug); }}>{i18nTr('memory-desktop.bringBack')}</button></div>)}</div>;
}

// ---------------------------------------------------------------- toolbar bits
function FilterPopover({ k, tree, agents }: { k: K; tree: import('./memory-pages-contract.js').ScopeTree | null; agents: Readonly<Record<string, string>> }) {
  const { x, d } = k; const s = useStore(x)!; const ds = useStore(d)!;
  const projects = (tree?.projects ?? []).filter(p => !p.archived && !p.mergedInto);
  const types = Object.keys(s.facets.type).length ? Object.keys(s.facets.type) : [...memoryTypes];
  return <div className="dk-filter">
    <h4>{i18nTr('memory-desktop.filter')}</h4>
    <label>{i18nTr('memory-desktop.where')}<select value={placeScope(ds.place) ?? 'company'} onChange={e => d.open((e.target.value === 'company' ? 'all' : e.target.value === 'kind:task' ? 'tasks' : e.target.value === 'kind:people' ? 'people' : e.target.value) as Place)}>
      <option value="company">{i18nTr('memory-desktop.allMemories')}</option><option value="owner">{i18nTr('memory-desktop.aboutYou')}</option><option value="experience">{i18nTr('memory-desktop.lessons')}</option><option value="kind:task">{i18nTr('memory-desktop.tasks')}</option><option value="kind:people">{i18nTr('memory-desktop.people')}</option>
      {projects.map(p => <option key={p.slug} value={`project:${p.slug}`}>{p.name}</option>)}</select></label>
    <label>{i18nTr('memory-desktop.kind')}<select value={s.type} onChange={e => x.setType(e.target.value)}><option value="">{i18nTr('memory-desktop.filterAny')}</option>{types.map(t => <option key={t} value={t}>{TYPE_LABEL[t] ?? t}{s.facets.type[t] ? ` (${s.facets.type[t]})` : ''}</option>)}</select></label>
    <label>{i18nTr('memory-desktop.agent')}<select value={s.agent} onChange={e => x.setAgent(e.target.value)}><option value="">{i18nTr('memory-desktop.filterAny')}</option>{Object.entries(agents).map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
    <label>{i18nTr('memory-desktop.topic')}<select value={s.topic} onChange={e => x.setTopic(e.target.value as '' | 'has' | 'none')}><option value="">{i18nTr('memory-desktop.filterAny')}</option><option value="has">{i18nTr('memory-desktop.hasATopic')}</option><option value="none">{i18nTr('memory-desktop.noTopic')}</option></select></label>
    <label>{i18nTr('memory-desktop.from2')}<select value={s.source} onChange={e => x.setSource(e.target.value)}><option value="">{i18nTr('memory-desktop.filterAny')}</option>{Object.entries(SOURCE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
    <label>{i18nTr('memory-desktop.importance')}<select value={s.importance} onChange={e => x.setImportance(e.target.value as typeof s.importance)}><option value="">{i18nTr('memory-desktop.filterAny')}</option><option value="8-10">{i18nTr('memory-desktop.importanceHigh')}</option><option value="5-7">{i18nTr('memory-desktop.importanceMedium')}</option><option value="1-4">{i18nTr('memory-desktop.importanceLow')}</option></select></label>
    <label>{i18nTr('memory-desktop.date')}<select value={s.since} onChange={e => x.setSince(e.target.value as typeof s.since)}><option value="">{i18nTr('memory-desktop.anyTime')}</option><option value="7">{i18nTr('memory-desktop.last7Days')}</option><option value="30">{i18nTr('memory-desktop.last30Days')}</option><option value="90">{i18nTr('memory-desktop.last90Days')}</option></select></label>
    {useContext(P3) && <><label>{i18nTr('memory-desktop.trust')}<select value={s.trust} onChange={e => x.setTrust(e.target.value as typeof s.trust)}><option value="">{i18nTr('memory-desktop.filterAny')}</option>{(Object.keys(TRUST_LABEL) as Array<keyof typeof TRUST_LABEL>).map(t => <option key={t} value={t}>{TRUST_LABEL[t]}</option>)}</select></label>
      <label className="dk-check"><input type="checkbox" checked={s.replaced} onChange={e => x.showReplaced(e.target.checked)}/>{i18nTr('memory-desktop.showReplacedFacts')}</label></>}
    <p className="fine-print">{i18nTr('memory-desktop.searchFindsByMeaningPut')}</p>
    <div className="actions"><button type="button" onClick={() => x.clearFilters()}>{i18nTr('memory-desktop.clear')}</button></div>
  </div>;
}

/** An import runs quietly in the toolbar: progress, Pause/Resume, Review them now (board M34 N5). */
function ImportStatus({ client, active, onReview }: { client: SessionClient; active: boolean; /** Opens Approvals › Memory questions. */ onReview?: () => void }) {
  const [auto, setAuto] = useState<{ status: string; lastProposed: number } | null>(null);
  const [job, setJob] = useState<{ id: string; status: string; done: number; total: number; proposed: number } | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!active) return;
    let stop = false; let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      try {
        const r = await client.request({ method: 'GET', path: '/api/memory/import/local/automatic' } as never);
        const st = r.status === 200 ? (r.body as { settings: { status: string; lastProposed: number } }).settings : null;
        if (!stop) setAuto(st ? { status: st.status, lastProposed: st.lastProposed } : null);
      } catch { /* quiet: the toolbar shows nothing */ }
      if (!stop) timer = setTimeout(tick, 15000);
    };
    void tick();
    return () => { stop = true; if (timer) clearTimeout(timer); };
  }, [active, client]);
  // The running job (for its progress and Pause / Resume) is read when the popover opens.
  useEffect(() => {
    if (!open) return;
    void (async () => { try {
      const r = await client.request({ method: 'GET', path: '/api/memory/import/local' } as never);
      const j = r.status === 200 ? (r.body as { job?: { id: string; status: string; done: number; total: number; proposed: number } }).job : undefined;
      setJob(j && j.status !== 'done' ? j : null);
    } catch { setJob(null); } })();
  }, [open, client]);
  const running = auto && (auto.status === 'importing' || auto.status === 'scanning');
  if (!running && !job) return null;
  const act = async (verb: 'pause' | 'resume') => { if (!job) return; try { const r = await client.request({ method: 'POST', path: `/api/memory/import/local/jobs/${job.id}/${verb}` } as never); if (r.status === 200) setJob((r.body as { job: typeof job }).job); } catch { /* shown next time */ } };
  return <span className="dk-anchor" data-popover-anchor>
    <button type="button" className="dk-status" onClick={() => setOpen(v => !v)}><span className="dk-spinner" data-paused={job?.status === 'paused' || undefined}/>{job?.status === 'paused' ? i18nTr('memory-desktop.importPaused') : auto?.status === 'scanning' ? i18nTr('memory-desktop.readingThisComputer') : i18nTr('memory-desktop.importing')}{job ? i18nTr('memory-desktop.of', { done: String(job.done), total: String(job.total) }) : ''}</button>
    <Popover open={open} onClose={() => setOpen(false)} label={i18nTr('memory-desktop.import')}>
      <div className="dk-filter"><h4>{i18nTr('memory-desktop.importing')}</h4><p>{job ? i18nTr('memory-desktop.ofReadByTheLocal', { done: String(job.done), total: String(job.total) }) : ''}{(job?.proposed ?? auto?.lastProposed) ? i18nTr('memory-desktop.factsWaitForYouRoutine', { value: String(job?.proposed ?? auto?.lastProposed) }) : i18nTr('memory-desktop.routineFactsAreSavedOn')}</p>
        <div className="actions">{job && (job.status === 'paused' ? <button type="button" onClick={() => void act('resume')}>{i18nTr('memory-desktop.resume')}</button> : <button type="button" onClick={() => void act('pause')}>{i18nTr('memory-desktop.pause')}</button>)}{onReview && <button type="button" className="primary" title={i18nTr('memory-desktop.opensApprovalsMemoryQuestions')} onClick={() => { setOpen(false); onReview(); }}>{i18nTr('memory-desktop.reviewThemNow')}</button>}</div></div>
    </Popover>
  </span>;
}

// ---------------------------------------------------------------- sheets
function RememberSheet({ k, onClose, onSaved }: { k: K; onClose: () => void; onSaved: () => void }) {
  const { x, sc } = k; const s = useStore(x)!; const ss = useStore(sc)!;
  const [more, setMore] = useState(false);
  const a = s.adding!;
  const where = a.drawer.kind === 'project' || a.drawer.kind === 'task' || a.drawer.kind === 'people' ? `${a.drawer.kind}:${a.drawer.key ?? ''}` : a.drawer.kind;
  const projects = (ss.tree?.projects ?? []).filter(p => !p.archived && !p.mergedInto);
  function setWhere(v: string) {
    const i = v.indexOf(':');
    x.editAdd({ drawer: i < 0 ? { kind: v as 'owner' } : { kind: v.slice(0, i) as 'project', key: v.slice(i + 1) } });
  }
  const p3 = useContext(P3);
  const save = async () => {
    const before = x.getSnapshot().result;
    // P3 (FD1b): a new project name becomes a real project (also in Chat and Board) before the memory is saved.
    const cur = x.getSnapshot().adding;
    if (p3 && cur && cur.drawer.kind === 'project' && cur.drawer.key && !projects.some(p => p.slug === cur.drawer.key)) {
      const key = await x.makeProject(cur.drawer.key);
      if (!key) return;
      x.editAdd({ drawer: { kind: 'project', key } });
      void sc.load(true);
    }
    await x.saveAdd(); const after = x.getSnapshot(); if (!after.adding && after.result !== before) onSaved();
  };
  return <Sheet title={i18nTr('memory-desktop.add')} onClose={onClose} actions={<><button type="button" onClick={onClose}>{i18nTr('memory-desktop.cancel')}</button><button type="button" className="primary" disabled={s.busy || !a.content.trim()} onClick={() => void save()}>{i18nTr('memory-desktop.add')}</button></>}>
    <label className="dk-field">{i18nTr('memory-desktop.whatToRemember')}<textarea autoFocus rows={3} dir="auto" value={a.content} maxLength={50000} onChange={e => x.editAdd({ content: e.target.value })}
      onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void save(); } }}/></label>
    <label className="dk-field">{i18nTr('memory-desktop.where')}<select value={where.endsWith(':') ? `${a.drawer.kind}:` : where} onChange={e => setWhere(e.target.value)}>
      <option value="owner">{i18nTr('memory-desktop.aboutYou')}</option><option value="experience">{i18nTr('memory-desktop.lessons')}</option>
      {projects.map(p => <option key={p.slug} value={`project:${p.slug}`}>{p.name}</option>)}
      {where.startsWith('project:') && !projects.some(p => `project:${p.slug}` === where) && <option value={where}>{where.slice(8) || i18nTr('memory-desktop.newProject')}</option>}
      <option value="project:">{i18nTr('memory-desktop.newProject')}</option><option value="task:">{i18nTr('memory-desktop.aTask')}</option><option value="people:">{i18nTr('memory-desktop.aPerson')}</option></select></label>
    {(where === 'project:' || where.startsWith('task:') || where.startsWith('people:') || (where.startsWith('project:') && !projects.some(p => `project:${p.slug}` === where))) &&
      <label className="dk-field">{i18nTr('memory-desktop.name')}<input value={a.drawer.key ?? ''} placeholder={a.drawer.kind === 'people' ? i18nTr('memory-desktop.eGMona') : a.drawer.kind === 'task' ? i18nTr('memory-desktop.eGLogo') : p3 ? i18nTr('memory-desktop.eGNewShop') : 'e.g. new-shop'} maxLength={p3 && a.drawer.kind === 'project' ? 80 : 64} onChange={e => x.editAdd({ drawer: { kind: a.drawer.kind, key: e.target.value } })}/></label>}
    <button type="button" className="link-button dk-disclose" aria-expanded={more} onClick={() => setMore(v => !v)}><UiIcon name="chevron" size={11}/>More (kind, importance, topic)</button>
    {more && <div className="dk-more-fields">
      <label className="dk-field">{i18nTr('memory-desktop.kind')}<select value={a.type} onChange={e => x.editAdd({ type: e.target.value as MemoryType })}>{memoryTypes.map(t => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}</select></label>
      <label className="dk-field">{i18nTrn('memory-desktop.importance3', { importance: a.importance })}<input type="range" min={1} max={10} value={a.importance} onChange={e => x.editAdd({ importance: Number(e.target.value) })}/></label>
      <label className="dk-field">{i18nTr('memory-desktop.topic')}<input value={a.topicKey} placeholder={i18nTr('memory-desktop.eGPostingSchedule')} maxLength={80} onChange={e => x.editAdd({ topicKey: e.target.value })}/></label>
      <p className="fine-print">{i18nTr('memory-desktop.importance8OrMoreIs')}</p>
    </div>}
    {s.notice && <p className="dk-inline-notice" role="alert">{s.notice}</p>}
  </Sheet>;
}

function MoveSheet({ k, several, onClose }: { k: K; several: string[] | null; onClose: () => void }) {
  const { mv, d, x } = k; const s = useStore(mv)!;
  const m = s.memory!;
  const toName = s.to ? s.targets.find(t => t.drawer === s.to)?.name ?? drawerName(s.to) : null;
  const move = async () => {
    const to = s.to; if (!to) return;
    if (several) {
      // Several at once: each keeps where it was, so Undo moves each one back.
      const from = several.map(id => ({ id, drawer: x.item(id)?.drawerId ?? '' })).filter(f => f.drawer && f.drawer !== to);
      x.askBulk('move'); x.setBulkTo(to); await x.runBulk(); mv.close();
      d.movedMany(from, to);
      return;
    }
    const from = m.drawerId; if (await mv.move()) d.moved(m.id, from, to, m.text);
  };
  return <Sheet title={several ? i18nTr('memory-desktop.moveMemories', { length: String(several.length) }) : i18nTr('memory-desktop.moveToAnotherPlace')} onClose={onClose} actions={<><button type="button" onClick={onClose}>{i18nTr('memory-desktop.cancel')}</button><button type="button" className="primary" disabled={!s.to || s.busy} onClick={() => void move()}>{i18nTr('memory-desktop.move2')}</button></>}>
    <p className="dk-quote" dir="auto">{several ? i18nTr('memory-desktop.memoriesTheFirst', { length: String(several.length) }) : ''}<WithSwatches text={oneLine(m.text)}/></p>
    <label className="dk-field">{i18nTr('memory-desktop.to')}<input type="search" autoFocus placeholder={i18nTr('memory-desktop.searchProjectsAndPlaces')} value={s.query} onChange={e => void mv.search(e.target.value)}/></label>
    <div className="dk-pick" role="listbox" aria-label={i18nTr('memory-desktop.places')}>
      {s.targets.length === 0 && <p className="fine-print">{i18nTr('memory-desktop.noPlaceMatches')}</p>}
      {s.targets.map(t => <button key={t.drawer} type="button" role="option" aria-selected={s.to === t.drawer} onClick={() => void mv.pick(t.drawer)}>
        {t.drawer.startsWith('project:') ? <Tile name={t.name}/> : <UiIcon name={t.drawer === 'owner' ? 'avatar' : t.drawer === 'experience' ? 'bulb' : 'users'} size={14}/>}<span>{t.name}</span><span className="fine-print">{t.note}</span></button>)}
    </div>
    <label className="dk-field">{i18nTr('memory-desktop.whyOptionalKeptInIts')}<input placeholder={i18nTr('memory-desktop.savedInTheWrongProject')} value={s.reason} maxLength={200} onChange={e => mv.setReason(e.target.value)}/></label>
    <p className="fine-print">{toName ? i18nTr('memory-desktop.readByTheAgentsOf', { toName: String(toName), value: String(s.readersAfter ?? '…'), value2: String(s.readersNow ?? '…') }) : i18nTr('memory-desktop.pickWhereItBelongs')} {i18nTrn('memory-desktop.undoWithZ', { mod: mod })}</p>
    {s.notice && <p className="dk-inline-notice" role="alert">{s.notice}</p>}
  </Sheet>;
}

/** P3 (FD3d): who made a version and why, in plain words. */
function versionWho(by: string | undefined, agents: Readonly<Record<string, string>>): string {
  if (!by || by === 'system') return 'Girru';
  if (by.startsWith('agent:')) return agents[by.slice(6)] ?? i18nTr('memory-desktop.versionByAnAgent');
  return i18nTr('memory-desktop.versionByYou');
}
function versionWhy(reason: string): string {
  if (/^learning(:|$)/.test(reason)) return i18nTr('memory-desktop.versionWhyLearned');
  if (reason === 'api' || reason === 'edit') return i18nTr('memory-desktop.versionWhyEdited');
  if (/^(import|memory_file)/.test(reason)) return i18nTr('memory-desktop.versionWhyFromFile');
  return /^[a-z_:-]+$/.test(reason) ? '' : reason.slice(0, 80);
}

function HistorySheet({ k, onClose }: { k: K; onClose: () => void }) {
  const { x, d, sc } = k; const s = useStore(x)!; const ss = useStore(sc)!; const p3 = useContext(P3); const v = s.detail?.validity ?? null;
  const [pick, setPick] = useState<number | null>(null);
  const versions = (s.versions ?? []).filter(v => v.change !== 'forget');
  const current = s.full ?? '';
  const chosen = versions.find(v => v.version === pick) ?? null;
  return <Sheet title={i18nTr('memory-desktop.history')} onClose={onClose} wide actions={<><button type="button" onClick={onClose}>{i18nTr('memory-desktop.close')}</button>
    <button type="button" className="primary" disabled={!chosen || chosen.content === current || !s.open} onClick={() => { if (chosen && s.open) void d.bringBack(s.open, current, chosen.content).then(ok => { if (ok) { void x.openMemory(s.open!); void x.load(); onClose(); } }); }}>{i18nTr('memory-desktop.bringBack')}</button></>}>
    {s.versions === null ? <p role="status">{i18nTr('memory-desktop.readingTheHistory')}</p> : !versions.length ? <p>{i18nTr('memory-desktop.noEarlierVersions')}</p>
      : <ol className="dk-history" role="listbox" aria-label={i18nTr('memory-desktop.versions')}>{versions.map((v, i) => <li key={v.version}><button type="button" role="option" aria-selected={pick === v.version} onClick={() => setPick(v.version)}>
        <span dir="auto"><WithSwatches text={oneLine(v.content)}/></span><span className="fine-print">{i === 0 ? i18nTr('memory-desktop.nowWord') : ago(v.createdAt)} · {v.change === 'move' ? i18nTr('memory-desktop.movedWord') : v.change === 'delete' ? i18nTr('memory-desktop.movedToTrash') : v.change === 'create' ? i18nTr('memory-desktop.firstSaved') : i18nTr('memory-desktop.changedWord')}{p3 ? ` ${i18nTr('memory-desktop.byWho', { who: String(versionWho(v.by, ss.agents)) })}${versionWhy(v.reason) ? ` · ${versionWhy(v.reason)}` : ''}` : ''}</span>
      </button></li>)}</ol>}
    {p3 && v && (v.supersededBy || v.replaces.length > 0) && <p className="fine-print">{v.supersededBy ? i18nTr('memory-desktop.replacedByANewerFact') : i18nTr('memory-desktop.replacesKeptHereAsNot', { value: String(v.replaces.length === 1 ? 'an older fact' : `${v.replaces.length} older facts`) })}</p>}
    <p className="fine-print">{i18nTrn('memory-desktop.selectAVersionToSee', { mod: mod })}</p>
  </Sheet>;
}

function WeeklySheet({ k, onClose, onOpen, onSettings }: { k: K; onClose: () => void; onOpen: () => void; onSettings: () => void }) {
  const { d } = k;
  const [w, setW] = useState<WeeklySummary | null | 'error'>(null);
  useEffect(() => { void d.weekly().then(x => setW(x ?? 'error')); }, [d]);
  const week = w && w !== 'error' ? w : null;
  const range = week ? `${new Date(week.periodStart).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' })}–${new Date(week.periodEnd).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' })}` : '';
  return <Sheet title={i18nTr('memory-desktop.weeklySummary2', { value: String(range ? ` · ${range}` : '') })} onClose={onClose} actions={<><button type="button" onClick={onClose}>{i18nTr('memory-desktop.close')}</button><button type="button" className="primary" disabled={!week?.totals.created} onClick={onOpen}>{i18nTr('memory-desktop.openThe')} {week?.totals.created ?? ''} memories</button></>}>
    {w === null ? <p role="status">{i18nTr('memory-desktop.readingTheWeek')}</p> : w === 'error' ? <p>{i18nTr('memory-desktop.theWeeklySummaryCouldNot')}</p> : <>
      <p className="fine-print">{i18nTrn('memory-desktop.learnedUpdatedMovedToTrash', { created: w.totals.created, updated: w.totals.updated, deleted: w.totals.deleted, pending: w.totals.pending })}</p>
      <p dir="auto">{w.text || i18nTr('memory-desktop.aQuietWeekNothingNew')}</p>
    </>}
    <p className="fine-print">{i18nTr('memory-desktop.madeEveryWeekAtThe')} <button type="button" className="link-button" onClick={onSettings}>{i18nTr('memory-desktop.settingsMemoryRules')}</button>.</p>
  </Sheet>;
}
function GroupSheet({ k, projects, onClose }: { k: K; projects: string[]; onClose: () => void }) {
  const { d, sc } = k; const ds = useStore(d)!; const ss = useStore(sc)!;
  const [name, setName] = useState('');
  const [chosen, setChosen] = useState<string[]>(projects);
  const groups = Array.isArray(ds.groups) ? (ds.groups as readonly ProjectGroup[]) : [];
  const all = (ss.tree?.projects ?? []).filter(p => !p.archived && !p.mergedInto);
  const names = chosen.map(s => all.find(p => p.slug === s)?.name ?? s);
  const make = async () => { if (await d.createGroup(name, chosen)) onClose(); };
  return <Sheet title={i18nTr('memory-desktop.newGroup')} onClose={onClose} actions={<><button type="button" onClick={onClose}>{i18nTr('memory-desktop.cancel')}</button><button type="button" className="primary" disabled={!name.trim() || ds.groups === 'missing'} onClick={() => void make()}>{i18nTr('memory-desktop.makeGroup')}</button></>}>
    <label className="dk-field">{i18nTr('memory-desktop.name')}<input autoFocus value={name} maxLength={80} placeholder={i18nTr('memory-desktop.eGAClientOr')} onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && name.trim()) { e.preventDefault(); void make(); } }}/></label>
    <p className="fine-print">{names.length ? `${joinNames(names)}. ` : ''}{i18nTr('memory-desktop.callItAfterAClient')}</p>
    {projects.length === 1 && groups.length > 0 && <div className="dk-pick" role="listbox" aria-label={i18nTr('memory-desktop.orMoveToAGroup')}>{groups.map(g => <button key={g.id} type="button" role="option" aria-selected={false} onClick={() => { void d.moveToGroup(projects[0], g.id); onClose(); }}><Tile name={g.name}/><span>{i18nTrn('memory-desktop.moveTo', { name: g.name })}</span></button>)}</div>}
    <details><summary>{i18nTr('memory-desktop.moreProjects')}</summary><div className="dk-checks">{all.map(p => <label key={p.slug}><input type="checkbox" checked={chosen.includes(p.slug)} onChange={e => setChosen(c => e.target.checked ? [...c, p.slug] : c.filter(x => x !== p.slug))}/><Tile name={p.name}/>{p.name}</label>)}</div></details>
    {ds.groups === 'missing' && <p className="dk-inline-notice">{i18nTr('memory-desktop.groupsOfProjectsArriveWith2')}</p>}
  </Sheet>;
}
function RenameGroupSheet({ k, id, onClose }: { k: K; id: string; onClose: () => void }) {
  const { d } = k; const ds = useStore(d)!;
  const g = Array.isArray(ds.groups) ? (ds.groups as readonly ProjectGroup[]).find(x => x.id === id) : undefined;
  const [name, setName] = useState(g?.name ?? '');
  const save = async () => { if (await d.updateGroup(id, { name: name.trim() })) onClose(); };
  return <Sheet title={i18nTr('memory-desktop.renameGroup')} onClose={onClose} actions={<><button type="button" onClick={onClose}>{i18nTr('memory-desktop.cancel')}</button><button type="button" className="primary" disabled={!name.trim() || name.trim() === g?.name} onClick={() => void save()}>{i18nTr('memory-desktop.rename2')}</button></>}>
    <label className="dk-field">{i18nTr('memory-desktop.name')}<input autoFocus value={name} maxLength={80} onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void save(); } }}/></label>
  </Sheet>;
}

function ProjectActionSheet({ k, onClose, onDone }: { k: K; onClose: () => void; onDone: () => void }) {
  const { sc } = k; const s = useStore(sc)!;
  const p = sc.project();
  const [target, setTarget] = useState('');
  const [dept, setDept] = useState('');
  if (!s.action || !p) return null;
  const a = s.action;
  const verb: Record<ProjectAction, string> = { pin: i18nTr('memory-desktop.pinProject'), unpin: i18nTr('memory-desktop.unpinProject'), archive: i18nTr('memory-desktop.actionArchive'), unarchive: i18nTr('memory-desktop.bringBack'), move: i18nTr('memory-desktop.actionMove'), merge: i18nTr('memory-desktop.actionMerge'), forget: i18nTr('memory-desktop.forgetForGood3') };
  const needsChoice = (a === 'merge' || a === 'move') && !s.preview;
  const apply = async () => { await sc.applyAction(); if (!sc.getSnapshot().action) onDone(); };
  return <Sheet title={`${verb[a]} · ${p.name}`} onClose={onClose} actions={<><button type="button" onClick={onClose}>{i18nTr('memory-desktop.cancel')}</button>
    {needsChoice ? <button type="button" className="primary" disabled={s.previewBusy || (a === 'merge' ? !target : !dept)} onClick={() => void sc.previewAction(a, a === 'merge' ? { target } : { departmentId: dept })}>{i18nTr('memory-desktop.next')}</button>
      : <button type="button" className="primary" disabled={s.previewBusy || !s.preview} onClick={() => void apply()}>{verb[a]}</button>}</>}>
    {a === 'merge' && <label className="dk-field">{i18nTr('memory-desktop.into')}<select autoFocus value={target} onChange={e => setTarget(e.target.value)}><option value="">{i18nTr('memory-desktop.chooseAProject')}</option>
      {(s.tree?.projects ?? []).filter(x => x.slug !== p.slug && !x.archived && !x.mergedInto).map(x => <option key={x.slug} value={x.slug}>{x.name}</option>)}</select></label>}
    {a === 'move' && <label className="dk-field">{i18nTr('memory-desktop.to')}<select autoFocus value={dept} onChange={e => setDept(e.target.value)}><option value="">{i18nTr('memory-desktop.chooseADepartment')}</option>
      {(s.tree?.departments ?? []).filter(x => x.id !== p.departmentId).map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>}
    {s.previewBusy && <p role="status">{i18nTr('memory-desktop.checkingWhoReadsItAfter')}</p>}
    {s.preview && <><h4>{i18nTr('memory-desktop.whoReadsItAfter')}</h4><ul className="dk-effects">{effectLines(s.preview).map((l, i) => <li key={i}>{l}</li>)}</ul>
      {s.preview.effects.sample && s.preview.effects.sample.length > 0 && <ul className="dk-who-after">{s.preview.effects.sample.slice(0, 8).map(x => <li key={x.agentId + x.project}><Avatar name={x.agentName}/>{x.agentName}<span className="fine-print">{x.before.read.length && !x.after.read.length ? i18nTr('memory-desktop.stopsReading') : !x.before.read.length && x.after.read.length ? i18nTr('memory-desktop.startsReading') : i18nTr('memory-desktop.asBefore')}</span></li>)}</ul>}
      <p className="fine-print">{i18nTrn('memory-desktop.nothingChangesUntilYouClick', { value: verb[a] })}</p></>}
    {s.previewNotice && <p className="dk-inline-notice" role="alert">{s.previewNotice}</p>}
  </Sheet>;
}

function ForgetSheet({ k, ids, onClose }: { k: K; ids?: string[]; onClose: () => void }) {
  const { d } = k; const ds = useStore(d)!;
  const items = ds.trash && ds.trash !== 'missing' ? ds.trash.items.filter(i => !ids || ids.includes(i.id)) : [];
  const n = items.reduce((a, i) => a + (i.kind === 'project' ? i.count || 1 : 1), 0);
  const projects = items.filter(i => i.kind === 'project');
  return <Sheet title={ids ? i18nTr('memory-desktop.forgetForGood') : i18nTr('memory-desktop.forgetForGood2', { n: String(n), value: String(n === 1 ? 'memory' : 'memories') })} onClose={onClose}
    actions={<><button type="button" onClick={onClose}>{i18nTr('memory-desktop.cancel')}</button><button type="button" className="danger-solid" disabled={ds.busy || !items.length} onClick={() => void d.forgetForGood(ids).then(ok => { if (ok) onClose(); })}>{i18nTr('memory-desktop.forgetForGood3')}</button></>}>
    <p>{i18nTr('memory-desktop.theirTextAndHistoryAre')}</p>
    {projects.map(p => <p key={p.id} className="fine-print">{i18nTrn('memory-desktop.alsoTheMemoriesOfThe', { count: p.count })} {p.text || p.id.slice(8)}.</p>)}
  </Sheet>;
}

function EditPinnedSheet({ k, fact, onClose }: { k: K; fact: PinnedFact; onClose: () => void }) {
  const { d } = k;
  const [text, setText] = useState(fact.text);
  const save = async () => { if (await d.editPinned(fact, text.trim())) onClose(); };
  return <Sheet title={i18nTr('memory-desktop.editPinnedFact')} onClose={onClose} actions={<><button type="button" onClick={onClose}>{i18nTr('memory-desktop.cancel')}</button><button type="button" className="primary" disabled={!text.trim() || text.trim() === fact.text} onClick={() => void save()}>{i18nTr('memory-desktop.save')}</button></>}>
    <label className="dk-field">{fact.scope === 'company' ? `${i18nTr('memory-desktop.everyAgent2')} ${i18nTr('memory-desktop.readsThisFirst')}` : i18nTr('memory-desktop.everyAgentOfReadsThisFirst', { drawer: String(drawerName(fact.scope)) })}<textarea autoFocus rows={3} dir="auto" maxLength={1000} value={text} onChange={e => setText(e.target.value)}/></label>
  </Sheet>;
}
