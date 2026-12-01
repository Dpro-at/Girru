import {ComputerExecutionBadge} from './ComputerDevices';
import { ProjectSheet } from './ChatComposerControls';
import { OutsideTag, useOutsideProjects } from './outside-projects';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from 'react';
import type { ConversationsController, Conversation } from './conversations';
import type { ChatSearchController, ChatSearchState } from './chat-search';
import { validQuery } from './chat-search-contract.js';
import { SearchResults } from './ChatSearch';
import { UiIcon, type UiIconName } from './ui-icons';
import { ContextMenu, Notice, Sheet, useMenu } from './desktop-ui';
import type { MenuItem } from './desktop-ui';
import { ContinueElsewhere, canRevealFolder, openChatWindow, revealFolder } from './chat-actions';
import { CHAT_SECTIONS, DEFAULT_PREFS, moveSection, shortTime } from './chat-sidebar-prefs';
import type { ChatSection, SidebarPrefs } from './chat-sidebar-prefs';

/** Today / Yesterday / Previous 7 days / Older, by last activity (newest first). */
export function dateGroups<T extends { updatedAt: string }>(items: readonly T[], now: Date = new Date()): [string, T[]][] {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const today = day(now);
  const groups = new Map<string, T[]>();
  for (const c of items) {
    const raw = c.updatedAt.includes('T') ? c.updatedAt : `${c.updatedAt.replace(' ', 'T')}Z`;
    const t = new Date(raw); const d = Number.isNaN(t.getTime()) ? today : day(t);
    const label = d >= today ? 'Today' : d >= today - 86_400_000 ? 'Yesterday' : d >= today - 7 * 86_400_000 ? 'Previous 7 days' : 'Older';
    groups.set(label, [...(groups.get(label) ?? []), c]);
  }
  return ['Today', 'Yesterday', 'Previous 7 days', 'Older'].filter(l => groups.has(l)).map(l => [l, groups.get(l)!]);
}

/** CH1: a chat dragged onto a project moves there (the server keeps a started chat on its folder). */
const CHAT_DRAG = 'application/x-girru-chat';
const noSearch = () => () => {};
const EMPTY_SEARCH: ChatSearchState = Object.freeze({ query: '', phase: 'idle', results: [], truncated: false });
const idleSearch = (): ChatSearchState => EMPTY_SEARCH;
type Chat = Conversation & { schedule?: { next?: string } };

/**
 * CHAT-BUILD-01 stage 2 (CH1, CH9): the chat sidebar holds only chats, as
 * plain names. Sections (Scheduled · Running now · Pinned · Projects · Other
 * chats · Archived) show only when they have chats; the person hides or
 * reorders them in Edit (remembered on this computer). A project is a grey
 * folder with its chats; chats an agent opened sit under their chat on a
 * guide line. Status shows only when there is something: a moving dot while
 * someone works, an amber number when approvals wait for the owner.
 * Row actions are on right-click (or the menu key).
 */
export function ConversationList({ controller, onOpen, search, onNewChat, onAddToBoard, trustClient, onOpenInBrowser }: { controller: ConversationsController; onOpen: () => void; search?: ChatSearchController; onNewChat?: () => void; onAddToBoard?: (id: string) => void; /** REPO-TRUST-01: the owner's session, for the outside tag and its two actions. */ trustClient?: { request: (r: never) => Promise<{ status: number; body: unknown }> }; /** BR11: a chat started beside a Browser page opens that page again. */ onOpenInBrowser?: (url: string) => void }) {
  const trust = useOutsideProjects(trustClient);
  const [trustToast, setTrustToast] = useState<{ id: number; text: string; undo: boolean } | null>(null);
  const trustUndo = useRef<(() => Promise<void>) | null>(null);
  async function setOutside(p: { id: string; name: string }, outside: boolean) {
    const u = await trust?.set(p.id, outside);
    if (!u) return;
    trustUndo.current = u;
    setTrustToast({ id: Date.now(), text: outside ? 'Outside now' : 'Trusted', undo: true });
  }
  const s = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const found = useSyncExternalStore(search ? search.subscribe : noSearch, search ? search.getSnapshot : idleSearch, search ? search.getSnapshot : idleSearch);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [projectForm, setProjectForm] = useState<{ id: string | null } | null>(null);
  const [continueFrom, setContinueFrom] = useState<string | null>(null);
  const [dropOn, setDropOn] = useState<string | null>(null);
  const [toast, setToast] = useState<{ id: number; text: string; undo: boolean; chat: string } | null>(null);
  const searchBox = useRef<HTMLInputElement>(null), rootRef = useRef<HTMLDivElement>(null);
  const [searchOpen, setSearchOpen] = useState(false), [recentsFolded, setRecentsFolded] = useState(false);
  const menu = useMenu();
  const prefs = s.sidebar;
  const setPrefs = (p: SidebarPrefs) => void controller.saveSidebar(p);
  useEffect(() => { if (s.access !== 'denied') void controller.loadSidebar(); }, [controller, s.access]);
  const q = query.trim().toLowerCase();
  // CHAT-PRO-02 D: 2+ characters search inside the chats (titles, your messages, agent replies) on the server.
  const searching = !!search && validQuery(query.trim());
  const type = (text: string) => { setQuery(text); search?.setQuery(text, null); };
  // ⌘F (Ctrl+F) searches the chats; ⌘N (Ctrl+N) starts a new chat.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
      const k = e.key.toLowerCase();
      const shown = !!rootRef.current && rootRef.current.offsetParent !== null;
      if (k === 'f' && shown) { e.preventDefault(); setSearchOpen(true); setTimeout(() => searchBox.current?.focus(), 0); }
      else if (k === 'n' && onNewChat && shown) { e.preventDefault(); onNewChat(); }
    };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, [onNewChat]);
  const openHit = (id: string, messageId: string | null) => { void controller.openAt(id, messageId); onOpen(); };
  const projectName = (id: string | null) => (id ? s.projects.find(p => p.id === id)?.name ?? null : null);
  const chats = s.conversations as readonly Chat[];
  const view = useMemo(() => sections(chats, s.projects.map(p => p.id), q), [chats, s.projects, q]);
  // CHAT-MODES-01: Chat (ordinary chats, meetings, scheduled) and Code (projects and their chats), like a desktop chat app.
  const modeOf = (): ChatMode => { const pid = s.conversations.find(c => c.id === s.activeId)?.projectId; return pid && s.projects.some(p => p.id === pid) ? 'code' : s.activeId ? 'chat' : sidebarMode.mode; };
  const [mode, setModeState] = useState<ChatMode>(modeOf);
  const setMode = (m: ChatMode) => { sidebarMode.mode = m; setModeState(m); setPlace('recents'); };
  const [place, setPlace] = useState<'recents' | 'meetings' | 'scheduled'>('recents');
  // Opening a chat of a project moves the switch to Code; any other chat to Chat.
  const activeProject = s.conversations.find(c => c.id === s.activeId)?.projectId ?? null;
  useEffect(() => { if (!s.activeId) return; const m: ChatMode = activeProject && s.projects.some(p => p.id === activeProject) ? 'code' : 'chat'; if (m !== sidebarMode.mode) { sidebarMode.mode = m; setModeState(m); } }, [s.activeId, activeProject]);

  const open = (c: Chat) => { void controller.open(c.id); onOpen(); };
  const archive = async (c: Chat, archived: boolean) => {
    if (await controller.archive(c.id, archived)) setToast({ id: Date.now(), text: archived ? 'Chat archived.' : 'Chat brought back.', undo: true, chat: c.id });
  };
  const rowItems = (c: Chat): MenuItem[] => [
    { label: 'Open', icon: 'message', run: () => open(c) },
    { label: 'Open in a new window', icon: 'open', shortcut: '⌘O', run: () => openChatWindow(c.id) },
    ...(c.origin && onOpenInBrowser ? [{ label: 'Open page in Browser', icon: 'globe' as const, run: () => onOpenInBrowser(c.origin!.url) }] : []),
    ...(s.access !== 'denied' ? [{ label: 'Continue in another folder…', icon: 'folder' as const, run: () => setContinueFrom(c.id) }] : []),
    { label: 'Rename', icon: 'pencil', run: () => setRenaming(c.id) },
    { label: c.pinned ? 'Unpin' : 'Pin', icon: 'pin', shortcut: '⌘P', run: () => void controller.pin(c.id, !c.pinned) },
    ...(onAddToBoard ? [{ label: 'Add to board…', icon: 'board' as const, shortcut: '⌘B', run: () => onAddToBoard(c.id) }] : []),
    'sep',
    { label: 'Export as Markdown', icon: 'download', shortcut: '⇧⌘S', run: () => void controller.exportMarkdown(c.id) },
    { label: c.archived ? 'Bring back from the archive' : 'Archive', icon: 'archive', shortcut: '⌘⌫', run: () => void archive(c, !c.archived) },
    { label: 'Delete…', icon: 'trash', danger: true, shortcut: '⌥⌘⌫', run: () => setConfirmDelete(c.id) },
  ];
  const projectItems = (p: { id: string; name: string; folder?: string | null }): MenuItem[] => [
    { label: 'New chat here', icon: 'compose', run: () => { controller.newChatIn(p.id); onOpen(); } },
    { label: 'Rename…', icon: 'pencil', run: () => setProjectForm({ id: p.id }) },
    { label: 'Folders and variables…', icon: 'folder', run: () => setProjectForm({ id: p.id }) },
    ...(p.folder && canRevealFolder() ? [{ label: navigator.platform.startsWith('Win') ? 'Show in Explorer' : 'Show in Finder', icon: 'open' as const, run: () => revealFolder(p.folder!) }] : []),
    // REPO-TRUST-01: someone else's repository is kept apart; the owner decides.
    ...(trust && !trust.getSnapshot().off ? [trust.isOutside(p.id)
      ? { label: 'Trust this project', icon: 'check' as const, run: () => void setOutside(p, false) }
      : { label: 'Put on Outside projects', icon: 'shield' as const, run: () => void setOutside(p, true) }] : []),
    'sep',
    { label: prefs.folded.includes(p.id) ? 'Unfold' : 'Fold', icon: 'chevron', run: () => fold(p.id) },
    { label: 'Fold all', icon: 'chevron', run: () => setPrefs({ ...prefs, folded: [...new Set([...prefs.folded, ...s.projects.map(x => x.id)])] }) },
    'sep',
    // Delete asks in the project sheet; the project's chats stay (they move out of it).
    { label: 'Delete project…', icon: 'trash', danger: true, run: () => setProjectForm({ id: p.id }) },
  ];
  const sectionItems: MenuItem[] = [{ label: 'Edit sidebar…', icon: 'sliders', run: () => setEditing(true) }];
  const fold = (id: string) => setPrefs({ ...prefs, folded: prefs.folded.includes(id) ? prefs.folded.filter(x => x !== id) : [...prefs.folded, id] });
  const keyMenu = (e: ReactKeyboardEvent, items: MenuItem[]) => { if ((e.key === 'F10' && e.shiftKey) || e.key === 'ContextMenu') menu.at(e, items); };

  const row = (c: Chat, child = false) => renaming === c.id
    ? <form key={c.id} className="chat-row editing" onSubmit={e => { e.preventDefault(); const v = new FormData(e.currentTarget).get('name'); void controller.rename(c.id, String(v ?? '')); setRenaming(null); }}>
      <input autoFocus name="name" aria-label="Chat name" defaultValue={c.title ?? ''} maxLength={120} onBlur={() => setRenaming(null)} onKeyDown={e => { if (e.key === 'Escape') setRenaming(null); }}/>
    </form>
    : confirmDelete === c.id
      ? <div key={c.id} className="chat-row confirm" role="alert">Delete “{title(c)}” for good?
        <button type="button" className="link-button danger" onClick={() => { setConfirmDelete(null); void controller.remove(c.id); }}>Delete</button>
        <button type="button" className="link-button" autoFocus onClick={() => setConfirmDelete(null)}>Keep</button></div>
      : <button key={c.id} type="button" className="chat-row" data-child={child || undefined} aria-current={c.id === s.activeId ? 'true' : undefined} title={title(c)}
        onClick={() => open(c)} onContextMenu={(e: ReactMouseEvent) => menu.at(e, rowItems(c))} onKeyDown={e => keyMenu(e, rowItems(c))}
        draggable={s.access !== 'denied' && s.projects.length > 0} onDragStart={e => { e.dataTransfer.setData(CHAT_DRAG, c.id); e.dataTransfer.effectAllowed = 'move'; }}>
        <span className="chat-row-type" aria-label={c.meeting ? 'Meeting' : c.schedule ? 'Scheduled chat' : 'Chat'} title={c.meeting ? `Meeting · ${c.meeting.state === 'completed' ? 'Finished' : c.meeting.state}` : c.schedule ? 'Scheduled chat' : 'Chat'}><UiIcon name={c.meeting ? 'users' : c.schedule ? 'calendar' : 'message'} size={12}/></span>
        <span className="chat-row-name" dir="auto">{title(c)}<ComputerExecutionBadge sessionId={c.id}/>{c.origin&&<small className="chat-row-origin" title={c.origin.url}><UiIcon name="globe" size={10}/>From Browser · {c.origin.title||new URL(c.origin.url).hostname}</small>}</span>
        {(c.running || (c.id === s.activeId && !!s.runId)) && <span className="chat-row-working" title="Working now" aria-label="Working now"/>}
        {c.waiting ? <span className="chat-row-waits" title={`${c.waiting} ${c.waiting === 1 ? 'approval waits' : 'approvals wait'} for you`} aria-label={`${c.waiting} waiting for you`}>{c.waiting}</span> : null}
        <span className="chat-row-time">{c.schedule?.next ?? shortTime(c.updatedAt)}</span>
      </button>;
  const withChildren = (list: readonly Chat[]) => list.flatMap(c => [row(c), ...(view.children.get(c.id) ?? []).map(k => row(k, true))]);
  const title_ = (id: ChatSection) => CHAT_SECTIONS.find(x => x.id === id)!.name;
  const heading = (id: ChatSection) => <p className="chat-section-title" onContextMenu={(e: ReactMouseEvent) => menu.at(e, sectionItems)} onKeyDown={e => keyMenu(e, sectionItems)} tabIndex={-1}>{id === 'other' ? 'Recents' : title_(id)}</p>;
  const shown = prefs.order.filter(id => !prefs.hidden.includes(id));
  // A hidden section that needs the owner still shows a small amber dot on the sidebar edge.
  const inSection = (id: ChatSection): readonly Chat[] => (id === 'projects' ? [...view.projects.values()].flat() : view[id]);
  const hiddenNeeds = prefs.hidden.some(id => inSection(id).some(c => c.waiting));
  const body = (id: ChatSection) => {
    if (id === 'projects') {
      // Only projects with chats (and the one chosen for a new chat): an empty discovered folder is not listed here.
      // Every project stays in Memory and the composer's project picker; its first chat brings it into this list.
      const projects = s.projects.filter(p => view.projects.has(p.id) || (!q && p.id === s.projectFilter));
      if (!projects.length) return null;
      return <section key={id} aria-label="Projects">{heading(id)}{projects.map(p => {
        const list = view.projects.get(p.id) ?? [];
        const folded = prefs.folded.includes(p.id);
        const count = list.length + list.reduce((n, c) => n + (view.children.get(c.id)?.length ?? 0), 0);
        const needs = list.some(c => c.waiting);
        return <div key={p.id} className="chat-project">
          <button type="button" className="chat-project-row" aria-expanded={!folded} title={p.folder ? `${p.name} · ${p.folder}` : p.name}
            data-drop={dropOn === p.id || undefined}
            onDragOver={e => { if (e.dataTransfer.types.includes(CHAT_DRAG)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setDropOn(p.id); } }}
            onDragLeave={() => setDropOn(d => (d === p.id ? null : d))}
            onDrop={e => { const id = e.dataTransfer.getData(CHAT_DRAG); setDropOn(null); if (id) { e.preventDefault(); void controller.moveToProject(id, p.id); } }}
            onClick={() => fold(p.id)} onContextMenu={(e: ReactMouseEvent) => menu.at(e, projectItems(p))} onKeyDown={e => keyMenu(e, projectItems(p))}>
            <span className="chat-project-chevron" data-open={!folded || undefined}><UiIcon name="chevron" size={11}/></span>
            <UiIcon name="folder" size={13}/><span className="chat-row-name" dir="auto">{p.name}</span><OutsideTag store={trust} projectId={p.id}/>
            {folded && needs && <span className="chat-row-waits small" aria-label="Waiting for you"/>}
            {folded && count > 0 && <span className="chat-row-time">{count}</span>}
          </button>
          {!folded && <div className="chat-project-chats">{list.length ? withChildren(list) : <p className="chat-section-empty">No chats yet.</p>}</div>}
        </div>;
      })}</section>;
    }
    const list = view[id];
    if (!list.length) return null;
    return <section key={id} aria-label={title_(id)}>{heading(id)}{id === 'other' || id === 'pinned' || id === 'archived' ? withChildren(list) : list.map(c => row(c))}</section>;
  };

  if (s.listPhase === 'loading' && !s.conversations.length) return <p className="session-empty">Loading chats…</p>;
  if (s.listPhase === 'error' && !s.conversations.length) return <p className="session-empty">Chats could not be loaded. <button type="button" className="link-button" onClick={() => void controller.load()}>Try again</button></p>;
  const modeSwitch = <div className="chat-mode-switch" role="radiogroup" aria-label="Chat or Code">
    <button type="button" role="radio" aria-checked={mode === 'chat'} aria-label="Chat" title="Chat: conversations, meetings and scheduled chats" onClick={() => setMode('chat')}><UiIcon name="message" size={14}/></button>
    <button type="button" role="radio" aria-checked={mode === 'code'} aria-label="Code" title="Code: projects and their chats" onClick={() => setMode('code')}><UiIcon name="code" size={14}/></button>
  </div>;
  // CHAT-MODES-01: the places, one per line, as in a desktop chat app; the count shows only when there is something.
  const navItem = (key: string, icon: UiIconName, label: string, run: () => void, pressed = false, count = 0, shortcut?: string) =>
    <button key={key} type="button" className="chat-nav-row" aria-pressed={pressed || undefined} title={shortcut ? `${label} (${shortcut})` : label} onClick={run}>
      <UiIcon name={icon} size={15}/><span>{label}</span>{count > 0 && <span className="chat-row-time">{count}</span>}</button>;
  const nav = <nav className="chat-nav" aria-label="Chat places">
    {onNewChat && navItem('new', 'compose', 'New chat', onNewChat, false, 0, '⌘N')}
    {navItem('search', 'search', 'Search', () => { setSearchOpen(v => !v || !!query); setTimeout(() => searchBox.current?.focus(), 0); }, searchOpen || !!query, 0, '⌘F')}
    {navItem('projects', 'folder', 'Projects', () => setMode('code'), mode === 'code')}
    {navItem('meetings', 'users', 'Meetings', () => { if (mode !== 'chat') setMode('chat'); setPlace(place === 'meetings' ? 'recents' : 'meetings'); }, mode === 'chat' && place === 'meetings', view.meetings.length)}
    {navItem('scheduled', 'clock', 'Scheduled', () => { if (mode !== 'chat') setMode('chat'); setPlace(place === 'scheduled' ? 'recents' : 'scheduled'); }, mode === 'chat' && place === 'scheduled', view.scheduled.length)}
  </nav>;
  const header = (searchOpen || query) ? <div className="chat-sidebar-top">
    <label className="conversation-search"><UiIcon name="search" size={13}/><input ref={searchBox} className="conversation-filter" type="search" placeholder="Search chats" aria-label="Search chats (⌘F)" title="Search chats (⌘F)" value={query}
      maxLength={400} onChange={e => type(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); if (query) type(''); else setSearchOpen(false); } }} onBlur={() => { if (!query) setSearchOpen(false); }}/></label>
  </div> : null;
  const moreItems: MenuItem[] = [...(s.access !== 'denied' ? [{ label: 'New project…', icon: 'folder' as const, run: () => setProjectForm({ id: null }) }] : []), ...sectionItems];
  const listTitle = mode === 'code' ? 'Projects' : place === 'meetings' ? 'Meetings' : place === 'scheduled' ? 'Scheduled' : 'Recents';
  const listHead = <div className="chat-list-head">
    <button type="button" className="chat-list-title" aria-expanded={!recentsFolded} onClick={() => setRecentsFolded(v => !v)}>{listTitle}<UiIcon name="chevron-down" size={11}/></button>
    <button type="button" className="chat-list-more" aria-label="More for the chat list" title="New project · Edit sidebar" onClick={(e: ReactMouseEvent) => menu.at(e, moreItems)}><UiIcon name="more" size={14}/></button>
  </div>;
  return <div ref={rootRef} className="conversations chat-sidebar" data-mode={mode}>
    {/* CH9: a hidden section that needs the owner still shows a small amber dot on the sidebar edge. */}
    {hiddenNeeds && <button type="button" className="chat-edge-dot" aria-label="A hidden section has something waiting for you" title="A hidden section has something waiting for you · Edit sidebar…" onClick={() => setEditing(true)}/>}
    {modeSwitch}
    {nav}
    {header}
    {continueFrom && <ContinueElsewhere controller={controller} chatId={continueFrom} onDone={() => { setContinueFrom(null); onOpen(); }}/>}
    {projectForm && <ProjectSheet controller={controller} id={projectForm.id} onClose={() => setProjectForm(null)}/>}
    {!projectForm && s.adoptOffer && <Sheet title={`Start ${s.adoptOffer.name} empty?`} onClose={() => void controller.answerAdoptOffer(false)}
      actions={<><button type="button" onClick={() => void controller.answerAdoptOffer(true)}>Use its memory</button><button type="button" className="primary" autoFocus onClick={() => void controller.answerAdoptOffer(false)}>Start empty</button></>}>
      <p>A project called {s.adoptOffer.name} was deleted earlier. Its memory ({s.adoptOffer.memories === 1 ? '1 memory' : `${s.adoptOffer.memories} memories`}) is still kept.</p>
      <p className="fine-print">Start empty keeps the old memory apart (you find it in Memory). Use its memory moves it to this project.</p>
    </Sheet>}
    {editing ? <SidebarEditor prefs={prefs} onDone={p => { setPrefs(p); setEditing(false); }} onCancel={() => setEditing(false)}/>
      : searching ? <SearchResults state={found} projectName={projectName} onOpen={openHit}/>
      : !s.conversations.length ? <p className="session-empty">No chats yet. Start one with New chat.</p>
      : <>{!q && listHead}{!recentsFolded && (mode === 'code' ? ['projects' as ChatSection, ...(shown.includes('running') ? ['running' as ChatSection] : [])]
          : place === 'meetings' ? ['meetings' as ChatSection] : place === 'scheduled' ? ['scheduled' as ChatSection]
          : shown.filter(id => !['projects', 'meetings', 'scheduled'].includes(id))).map(body)}
        {mode === 'code' && !s.projects.some(p => view.projects.has(p.id)) && !q && <p className="session-empty">No project chats yet. Choose a project under the message box, or right-click New chat for a new project.</p>}
        {mode === 'chat' && place !== 'recents' && !inSection(place).length && <p className="session-empty">{place === 'meetings' ? 'No meetings yet. Start one with Meeting in a chat.' : 'No scheduled chats.'}</p>}
        {q && !shown.some(id => inSection(id).length) && <p className="session-empty">No match.</p>}</>}
    <ContextMenu menu={menu.menu} onClose={menu.close}/>
    <Notice toast={toast} onDone={id => setToast(t => (t?.id === id ? null : t))}
      onUndo={() => { const t = toast; setToast(null); const c = t && chats.find(x => x.id === t.chat); if (c) void controller.archive(c.id, !c.archived); }}/>
    <Notice toast={trustToast} onDone={id => setTrustToast(t => (t?.id === id ? null : t))} onUndo={() => { void trustUndo.current?.(); trustUndo.current = null; setTrustToast(null); }}/>
  </div>;
}

const title = (c: Conversation) => c.title || c.preview || 'New chat';
export type ChatMode = 'chat' | 'code';
/** The switch's position for this window (it follows the chat you open). */
const sidebarMode: { mode: ChatMode } = { mode: 'chat' };

/** Splits the chats into the sidebar sections (a chat may also show under Running now). */
export function sections(chats: readonly Chat[], projectIds: readonly string[], q = '') {
  const match = (c: Chat) => !q || title(c).toLowerCase().includes(q) || c.preview.toLowerCase().includes(q);
  const byId = new Map(chats.map(c => [c.id, c]));
  const children = new Map<string, Chat[]>();
  const top: Chat[] = [];
  for (const c of chats) {
    if (!match(c)) continue;
    const parent = c.parentId ? byId.get(c.parentId) : undefined;
    if (parent && !parent.archived === !c.archived) children.set(parent.id, [...(children.get(parent.id) ?? []), c]);
    else top.push(c);
  }
  const live = top.filter(c => !c.archived);
  const known = new Set(projectIds);
  const projects = new Map<string, Chat[]>();
  // Meetings have their own section, by their names; they never mix into a project or Other chats.
  for (const c of live) if (!c.pinned && !c.meeting && c.projectId && known.has(c.projectId)) projects.set(c.projectId, [...(projects.get(c.projectId) ?? []), c]);
  return {
    scheduled: live.filter(c => !!c.schedule),
    running: chats.filter(c => c.running && !c.archived && match(c)),
    pinned: live.filter(c => c.pinned),
    projects,
    other: live.filter(c => !c.pinned && !c.meeting && !(c.projectId && known.has(c.projectId))),
    meetings: live.filter(c => !c.pinned && !!c.meeting),
    archived: top.filter(c => c.archived),
    children,
  } as Record<Exclude<ChatSection, 'projects'>, Chat[]> & { projects: Map<string, Chat[]>; children: Map<string, Chat[]> };
}

/** CH9: every section with its eye (show/hide) and handle (move); Done saves, Reset restores Girru's order. */
function SidebarEditor({ prefs, onDone, onCancel }: { prefs: SidebarPrefs; onDone: (p: SidebarPrefs) => void; onCancel: () => void }) {
  const [draft, setDraft] = useState<SidebarPrefs>(prefs);
  const [drag, setDrag] = useState<ChatSection | null>(null);
  const toggle = (id: ChatSection) => setDraft(d => ({ ...d, hidden: d.hidden.includes(id) ? d.hidden.filter(x => x !== id) : [...d.hidden, id] }));
  const key = (e: ReactKeyboardEvent, id: ChatSection) => {
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); setDraft(d => ({ ...d, order: moveSection(d.order, id, e.key === 'ArrowUp' ? -1 : 1) })); return; }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); const rows = [...(e.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[data-section]') ?? [])]; const i = rows.indexOf(e.currentTarget as HTMLElement); rows[i + (e.key === 'ArrowUp' ? -1 : 1)]?.focus(); }
    else if (e.key === ' ') { e.preventDefault(); toggle(id); }
    else if (e.key === 'Enter') { e.preventDefault(); onDone(draft); }
  };
  return <div className="chat-sidebar-edit" role="dialog" aria-label="Edit the chat sidebar" onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); onCancel(); } }}>
    {/* CH9: the title with Reset and Done on one line, then one row per section (grip · icon · name · eye). */}
    <div className="chat-edit-head"><b>Edit chats sidebar</b>
      <button type="button" className="ghost-action" onClick={() => setDraft(DEFAULT_PREFS)}>Reset</button>
      <button type="button" className="primary" onClick={() => onDone(draft)}>Done</button></div>
    <div role="list">{draft.order.map(id => {
      const sec = CHAT_SECTIONS.find(x => x.id === id)!;
      const on = !draft.hidden.includes(id);
      return <div key={id} role="listitem" tabIndex={0} data-section={id} className="chat-edit-row" data-off={!on || undefined} data-drag={drag === id || undefined}
        draggable onDragStart={() => setDrag(id)} onDragEnd={() => setDrag(null)}
        onDragOver={e => { e.preventDefault(); if (drag && drag !== id) setDraft(d => { const order = d.order.filter(x => x !== drag); order.splice(order.indexOf(id) + (d.order.indexOf(drag) < d.order.indexOf(id) ? 1 : 0), 0, drag); return { ...d, order }; }); }}
        onKeyDown={e => key(e, id)}>
        <span className="chat-edit-handle" title="Drag to move (⌥↑ ⌥↓)" aria-hidden="true"><UiIcon name="grip" size={13}/></span>
        <UiIcon name={sec.icon} size={14}/>
        <span className="chat-edit-text"><b>{sec.name}</b><small>{sec.note}</small></span>
        <button type="button" className="row-tool" aria-pressed={on} aria-label={`${on ? 'Hide' : 'Show'} ${sec.name}`} title={`${on ? 'Hide' : 'Show'} ${sec.name}`} onClick={() => toggle(id)}><UiIcon name={on ? 'eye' : 'eye-off'} size={16}/></button>
      </div>;
    })}</div>
  </div>;
}
