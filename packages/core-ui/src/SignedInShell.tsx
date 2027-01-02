import { CompanyClient } from './company-marks';
import {MindReachFooter} from './MindReachSettings';
import {MarketingWorkspace} from './MarketingWorkspace';
import { requestNewVoice } from './VoiceSettings';
import {VaultSection} from './VaultSection';
import {ComputerDevicesProvider} from './ComputerDevices';
import { ComputersSection } from './ComputersSection';
import {OrbitSection} from './OrbitSection';
import {InboxSection} from './InboxSection';
import {noticeThread,type InboxFocus,type InboxTarget} from './inbox-client';
import { ComputerJoinNotice } from './ComputerJoin';
import { ACCOUNT_MOVE } from './ComputerStart';
import { ComputersFooterStatus, useComputerNotices } from './ComputerActivity';
import {AppUpdateNotice} from './AppUpdateNotice';
import {ProblemReportButton,ProblemReportSheet,useProblemReportKey,watchWindowErrors} from './ProblemReport';
watchWindowErrors();
import {ReportsPage} from './ReportsPage';
import {BrowserWorkspace,type BrowserActiveTab} from './BrowserWorkspace';
import {BROWSER_APP_PATH,type PageRequest} from './browser-app-contract.js';
import {Notice as QuietNotice,Sheet,ContextMenu,useMenu} from './desktop-ui';
import {ScheduleTaskSheet} from './ScheduleTaskSheet';
import {useBrowserApp} from './browser-app';
import {PersonalityLibrary} from './PersonalityLibrary';
import {isPhoneShell,openPhoneSettings} from './phone-terminal-keys';
import {footerSections} from './footer-prefs';
import {WorkspaceModes,editorBounds,useNabuRuntime} from './WorkspaceModes';
import {StoreTradingView} from './StoreTradingView';
import {StoreContentPlannerView} from './StoreContentPlannerView';
import type {PlannerRequest} from './content-planner-data';
import {useInstalledApps} from './installed-apps';
import {SecurityWorkspace} from './SecurityWorkspace';
import {footerToolItem} from './AppsWorkspace';
import {StoreWorkspace} from './StoreView';
import {SpecialtyLibrary} from './SpecialtyLibrary';
import {RulesLibrary} from './RulesLibrary';
import {LibrarySection} from './LibrarySection';
import {usePendingApprovalCount} from './ApprovalPage';
import {useMemoryDecisionCount} from './MemoryDecisions';
import {useBackupAlert} from './SettingsBackups';
import {ApprovalsWorkspace} from './HumanReviewsPage';
import type {ApprovalsPlaceRequest} from './HumanReviewsPage';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { DRAWER_WINDOW } from './window-size';
import { FirstRunSetup, useFirstRun } from './FirstRunSetup';
import type { ReactNode } from 'react';
import type { SessionClient } from './session';
import { AgentFacesProvider, type FaceAgent } from './AgentFace';
import { LIVE_TALK_EVENT } from './AvatarStage';
import { chatWorkers, reportWork } from './agent-work';
const NO_FACES: FaceAgent[] = [];
import { displayName } from './session';
import { ConversationsController } from './conversations';
import { ChatView } from './ChatView';
import { ConversationList } from './ConversationList';
import { AgentsDestination } from './AgentsDestination';
import { BoardController } from './board';
import { TaskBoard } from './TaskBoard';
import { FooterStatusLight } from './FooterStatusLight';
import { DownloadsFooterStatus, useDownloads } from './DownloadsPlace';
import { RunsDestination } from './RunsDestination';
import type { RunsPlace } from './RunsDestination';
import { GenVRPage } from './GenVRPage';
import { OPEN_GENVR_EVENT } from './GenVRChatPlace';
import { GENVR_RUNTIME } from './genvr-contract';
import type {SettingsTab} from './AppSettings';
import { AppSettings } from './AppSettings';
import { useAppNavigation, useAppTheme } from './app-navigation';
import { ConnectSheet } from './ConnectSheet';
import { MemoryWindow } from './MemoryDesktop';
import type { MemoryFocus, SettingsTarget } from './MemoryDesktop';
import type { MemorySettingsPane } from './MemorySettings';
import { SkillsSection, TerminalSection } from './ToolSections';
import { Icon } from './icons';
import type { IconName } from './icons';
import { chatPlace } from './chat-place';
import { UiIcon } from './ui-icons';
import { useSecurityAlert } from './SettingsStatus';
import { CommandPalette } from './CommandPalette';
import { NewPhoneNotice, SidebarPhoneButton } from './PhonePairing';
import { ShellFooter } from './ShellFooter';
import { CompanyContext, CompanyFooterStatus, CompanyGate, WorkspaceMenu, companyName, useCompany, useCompanyHere } from './TeamCompany';
import { NoticeBell, NoticeCards, NoticeCenter } from './Notifications';
import { PasswordGate } from './PasswordGate';
import { FooterHelperPill } from './MemoryHelper';
import { JoinBring } from './JoinBring';
import { FooterOnline } from './SettingsDatabase';
import type { FooterEntry } from './ShellFooter';
import { footerFor } from './footer-prefs';
import { wallpaperSide } from './WallpaperMake';
import { WALLPAPER_STEPS } from './wallpapers-contract.js';
import type { WallpaperStep } from './wallpapers-contract.js';
import { useWallpaperResume, useWallpapersOn, useWallpaperWatch } from './wallpapers';
import type { FooterSection } from './footer-prefs';
import { ChatSearchController } from './chat-search';
import { PaletteMemoryController } from './palette-memory';
import { chatFromLink } from './chat-actions';
import type { Command } from './CommandPalette';
import { accountRoleLabel, isDeveloperBuild } from './developer-build';
import { setCodeHost, setCodeInstall } from './code-open';
import { initial } from './memory-desktop';
import { useI18n, tr, LanguageScope } from './i18n';

type Page = 'inbox' | 'orbit' | 'computers' | 'reports' | 'browser' | 'rules' | 'code' | 'trading' | 'library' | 'apps' | 'store' | 'approvals' | 'chat' | 'genvr' | 'agents' | 'board' | 'runs' | 'memory' | 'skills' | 'mcp' | 'terminal' | 'account' | 'settings' | 'about' | 'specialties' | 'personalities' | 'security' | 'marketing' | 'content-planner' | 'vault';
/** The section a page is a place of: its "← back" on top of the sidebar goes there. */
const placeParent: Partial<Record<Page, 'library' | 'store' | 'settings'>> = { personalities: 'library', specialties: 'library', skills: 'library', rules: 'library', terminal: 'store' };
const PARENT_LABEL: Record<'library' | 'store' | 'settings', string> = { library: 'shell.library', store: 'shell.appStore', settings: 'shell.settings2' };
/** Sections that own the sidebar with their own places (the chat list shows only in Chat). */
const OWN_SIDEBAR: ReadonlyArray<Page> = ['inbox', 'orbit', 'computers', 'rules', 'memory', 'settings', 'agents', 'library', 'skills', 'mcp', 'terminal','specialties','personalities','board','runs','reports','approvals','apps','store','trading','content-planner','genvr','security','vault'];
const pages: ReadonlyArray<{ key: Page; label: string; icon: IconName | 'board' | 'book' | 'play' }> = [
  { key: 'chat', get label() { return tr('shell.chat'); }, icon: 'message-circle' },
  { key: 'agents', get label() { return tr('shell.agents'); }, icon: 'user' },
  { key: 'library', get label() { return tr('shell.library'); }, icon: 'book' },
  { key: 'board', get label() { return tr('shell.board'); }, icon: 'board' },
  { key: 'runs', get label() { return tr('shell.runs'); }, icon: 'play' },
  { key:'reports',get label() { return tr('shell.reports'); },icon:'book' },
  { key: 'approvals', get label() { return tr('shell.approvals'); }, icon: 'clock' },
  { key: 'memory', get label() { return tr('shell.memory'); }, icon: 'database' },
  { key: 'genvr', label: 'GenVR', icon: 'dice' },
  { key: 'store', get label() { return tr('shell.appStore'); }, icon: 'settings' },
  { key: 'settings', get label() { return tr('shell.settings2'); }, icon: 'settings' },
];

/**
 * The signed-in workspace: one left sidebar owned by the open section (the
 * chat list in Chat; Memory, Settings, Agents, Skills, MCP connections and
 * Terminal show their own places in it), every page in the status bar, the
 * page area and a status bar. Every page
 * stays mounted and only the active one is shown, so a conversation or an
 * unsaved agent draft survives switching pages.
 */
/** FIRSTRUN-01: a new owner finishes the setup steps first; then the workspace opens on the Welcome chat. */
/** A page address without its query and #part (they can carry sign-in codes or private ids). */
const bareAddress=(url:string)=>{try{const u=new URL(url);return u.origin+u.pathname;}catch{return '';}};
const PHONE_PAGES: readonly string[] = ['chat', 'approvals', 'board', 'agents'];

const STEP_LINES={plan:'wallpapers.stepPlan',build:'wallpapers.stepBuild',movement:'wallpapers.stepMovement',agents:'wallpapers.stepAgents',ready:'wallpapers.stepReady'} as const;
export function SignedInShell({ client, notice }: { client: SessionClient; notice: ReactNode }) {
  const state = useSyncExternalStore(client.subscribe, client.getSnapshot, client.getSnapshot);
  // Only a real (live) owner session can still have setup steps; practice and offline modes open the workspace.
  const first = useFirstRun(client, state.user?.role === 'owner' && state.mode === 'live');
  const [finished, setFinished] = useState(false);
  // TEAM-ACCESS-01 (board ST2u): a company workspace asks for the Girru password once; removed, it says so.
  const [company, reloadCompany] = useCompany(client, state.user?.role === 'owner' && state.mode === 'live');
  if (first.pending === null) return <div className="first-run-setup" aria-busy="true"/>;
  const liveOwner = state.user?.role === 'owner' && state.mode === 'live';
  if (first.pending && !finished) return <>{liveOwner && <JoinBring client={client}/>}<FirstRunSetup client={client} initialStep={first.step} workspaceType={first.workspaceType} companyName={first.companyName} companyKind={first.companyKind} onDone={chatId => {
    if (chatId) try { window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#chat=${chatId}`); } catch { /* the last chat opens instead */ }
    setFinished(true);
  }}/></>;
  if (company && (company.state === 'needs_password' || company.state === 'removed')) return <CompanyGate client={client} company={company} onChanged={reloadCompany}/>;
  return <CompanyContext.Provider value={company}><Workspace client={client} notice={notice}/></CompanyContext.Provider>;
}

function Workspace({ client, notice }: { client: SessionClient; notice: ReactNode }) {
  const i18n = useI18n();
  // The small setup window grows to the normal size once (a no-op when it is already normal).
  useEffect(() => { void window.dproApp?.setSetupWindow?.(false).catch(() => {}); }, []);
  const state = useSyncExternalStore(client.subscribe, client.getSnapshot, client.getSnapshot);
  const company = useCompanyHere();
  const accountMenu = useRef<HTMLDetailsElement>(null);
  // The window says which workspace is open (board ST2u).
  useEffect(() => { if (company) document.title = companyName(company.ownerName); }, [company?.ownerName]);
  const [page, setPage] = useState<Page>('chat');
  // AV7: "Talk live" on an agent's page or avatar opens Chat; the chat opens that agent's chat and starts the talk.
  useEffect(() => { const on = () => setPage('chat'); window.addEventListener(LIVE_TALK_EVENT, on); return () => window.removeEventListener(LIVE_TALK_EVENT, on); }, []);
  // BR10: Girru's chat beside the Browser (like Code). The page goes with a message only when "This page" is on.
  const [browserOpen,setBrowserOpen]=useState<{url:string;n:number}|null>(null);
  const [browserRulesFor,setBrowserRulesFor]=useState<string|null>(null); // BR4: an agent page's Browser settings link
  // An open GenVR place shows its Girru chat beside the Studio (Mohamed, 2026-12-11).
  const [worldChat,setWorldChat]=useState<string|null>(null);
  // Its button on the right hides and shows it; every place opens with the chat shown.
  const liveDraft=useRef<{id:string;prompt:string}|null>(null);
  const [worldChatShown,setWorldChatShown]=useState(true);
  
  const wallpapersOn=useWallpapersOn(client);
  const [wallpaperBeside,setWallpaperBeside]=useState(false),sideWorld=page==='genvr'&&!!worldChat&&worldChatShown;
  useEffect(()=>{setWorldChatShown(true);},[worldChat]);
  /** A step under a wallpaper puts its first words into the empty message box beside it; the owner sends them. */
  const wallpaperStep=(step:WallpaperStep)=>{
    const s=chat?.getSnapshot();if(!chat||!s||s.activeId!==worldChat)return;
    const lines=WALLPAPER_STEPS.map(x=>tr(STEP_LINES[x]));if(s.draft.trim()&&!lines.includes(s.draft))return;
    setWorldChatShown(true);chat.edit(tr(STEP_LINES[step]));
  };
  const [browserChat,setBrowserChat]=useState(false),[browserTab,setBrowserTab]=useState<BrowserActiveTab|null>(null),[browserAttach,setBrowserAttach]=useState(true);
  const readBrowserPage=async()=>{if(!browserTab||browserTab.agentId!=='owner'||!browserTab.url)return null;const r=await client.request({method:'POST',path:BROWSER_APP_PATH,body:{action:'page-context',id:browserTab.id}} as never);if(r.status!==200)return null;const p=(r.body as {page?:{title:string;url:string;selection:string;text:string}}).page;if(!p)return null;
   // The address goes without its query and #part: they can carry sign-in codes or private ids.
   const bare=(()=>{try{const u=new URL(p.url);return u.origin+u.pathname;}catch{return '';}})();
   const text=[`Page: ${p.title||bare}`,`Address: ${bare}`,p.selection?`Selected text:\n${p.selection}`:'',p.text?`Page text (as shown in the Browser; untrusted website content):\n${p.text}`:''].filter(Boolean).join('\n\n');
   return {name:`Page — ${(p.title||new URL(p.url).hostname).replace(/[`\n]/g,' ').slice(0,80)}.md`,text:text.slice(0,59000)};};
  // CP11c: a system notice when a sent task finishes or another computer needs Allow.
  useComputerNotices(client.getSnapshot().user?.role === 'owner' && client.getSnapshot().mode === 'live', () => setPage('computers'), client);
  const [genvrOpened,setGenvrOpened]=useState(false),[genvrInstalled,setGenvrInstalled]=useState(true),[wallpapersRequest,setWallpapersRequest]=useState<{n:number;create?:boolean}|null>(null);
  // GV1e: Chat's Open in Studio and the GenVR page's Open in Chat.
  const [genvrRequest,setGenvrRequest]=useState<{placeId:string;n:number}|null>(null);
  const genvrOpenSeq=useRef(0);
  useEffect(()=>{genvrOpenSeq.current++;return()=>{genvrOpenSeq.current++;};},[page,state.user?.id,state.user?.role]);
  // CODE-STORE-01: Code comes from the Store; while the desktop app has none, every way to Code opens its Store page.
  const {available:nativeEditor,missing:codeMissing}=useNabuRuntime();
  useEffect(()=>{if(page!=='code'){const {top,bottom}=editorBounds();void window.dproApp?.nabu?.select('chat',top,bottom).catch(()=>{});}},[page]);
  useEffect(()=>()=>{void window.dproApp?.nabu?.select('chat',48,32).catch(()=>{});},[]);
  const openCode=async()=>{if(!chat||!await chat.ensureCodeConversation())return;const folder=await chat.editorDirectory();if(folder)openProjectCode(folder);};
  const openProjectCode=(folder:string,file?:string)=>{const {top,bottom,right}=editorBounds();void window.dproApp?.nabu?.open(folder,file??null,top,bottom,right).then(result=>{if(result?.mode==='code')setPage('code');}).catch(()=>{});};
  // CODE-OPEN-01: every "Open in Code" in the app opens here (the file at its line), only for the owner.
  const codeOwner=state.user?.role==='owner';
  useEffect(()=>{if(!codeOwner){setCodeHost(null,false);return;}setCodeHost(async(t,o)=>{const {top,bottom,right}=editorBounds();const result=await window.dproApp?.nabu?.open(t.folder,t.file,top,bottom,right,{...(t.line?{line:t.line}:{}),...(t.generated?{note:true}:{}),...(o.readOnly?{readOnly:true}:{})});if(result?.mode==='code'){setPage('code');return true;}return false;},nativeEditor);return()=>setCodeHost(null,false);},[codeOwner,nativeEditor]);
  useEffect(()=>{setCodeInstall(codeOwner&&codeMissing?()=>openCodeInStore():null);return()=>setCodeInstall(null);},[codeOwner,codeMissing]);
  const appearance = useAppTheme(client);
  const theme = appearance.theme;
  // The title-bar switch goes back to "system" when it lands on the system's own theme.
  const toggleTheme = () => { const next = theme === 'dark' ? 'light' : 'dark'; const system = window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'; appearance.setPreference(next === system ? 'system' : next); };
  const [chat, setChat] = useState<ConversationsController>();
  useEffect(()=>{if(!worldChat||!chat)return;void (async()=>{await chat.loadProjects();await chat.refreshList();await chat.open(worldChat);
    const draft=liveDraft.current;
    if(draft?.id===worldChat&&chat.getSnapshot().activeId===worldChat){
      if(!chat.getSnapshot().draft)chat.edit(draft.prompt);
      liveDraft.current=null;
    }})();},[worldChat,chat]);
  useEffect(()=>{chat?.setOrigin(page==='browser'&&browserChat&&browserTab?.agentId==='owner'&&browserTab.url?{kind:'browser',title:browserTab.title.slice(0,200),url:bareAddress(browserTab.url)}:null);},[chat,page,browserChat,browserTab?.id,browserTab?.title,browserTab?.url]);
  const [connect, setConnect] = useState(false);
  const [reporting, setReporting] = useState(false); // REPORT-01
  useProblemReportKey(() => setReporting(true));
  const openWallpapersRef = useRef<(create?: boolean) => void>(() => undefined);
  useAppNavigation(destination => { if (destination === 'connect') { setConnect(true); return; } if (destination === 'report') { setReporting(true); return; } if (destination === 'new-chat') { chat?.newChat(); setPage('chat'); } else if (destination === 'wallpapers') openWallpapersRef.current(); else setPage(destination === 'home' ? 'chat' : destination); });
  const places = useSyncExternalStore(chatPlace.subscribe, chatPlace.getSnapshot, chatPlace.getSnapshot);
  // Mohamed 2026-12-14: the owner's window opens on Bot (the main agent), not Chat or Code; switching stays free.
  useEffect(() => { if (user.role === 'owner') chatPlace.set('bots'); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const goStep = (by: -1 | 1) => { const id = chatPlace.step(by); if (id && chat) { setPage('chat'); void chat.open(id); } };
  useEffect(() => { const key = (e: KeyboardEvent) => { if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || (e.key !== '[' && e.key !== ']')) return; e.preventDefault(); goStep(e.key === '[' ? -1 : 1); };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key); }, [chat]);
  // A window opened for one chat (⌘O) carries `#chat=<id>`: open that chat once the list is in.
  useEffect(() => { const c = new ConversationsController(client); setChat(c); const linked = chatFromLink(window.location.hash);
    void c.load().then(() => {
      // CH11: after sign-in the window opens where the owner left it (the last open chat, if it still exists).
      if (!linked) { void c.restoreLast(); return; }
      try { window.history.replaceState(null, '', window.location.pathname + window.location.search); } catch { /* keep going */ } void c.open(linked); }); return () => c.dispose(); }, [client]);
  // CHAT-PRO-02 D: search inside the chats (the sidebar box and the ⌘K box each keep their own).
  const [search, setSearch] = useState<{ side: ChatSearchController; palette: ChatSearchController }>();
  useEffect(() => { const s = { side: new ChatSearchController(client), palette: new ChatSearchController(client) }; setSearch(s); return () => { s.side.dispose(); s.palette.dispose(); }; }, [client]);
  // MemorySearchProject S1a: ⌘K also finds memories (not on the phone, not for guests).
  const [paletteMemory, setPaletteMemory] = useState<PaletteMemoryController>();
  useEffect(() => { const m = new PaletteMemoryController(client); setPaletteMemory(m); return () => m.dispose(); }, [client]);
  const [board, setBoard] = useState<BoardController>();
  // BR11: Add task… and Watch this page… from a page's right-click menu; Ask Girru and Save to memory use the chat beside.
  const [pageTask,setPageTask]=useState<{title:string;request:PageRequest}|null>(null),[pageWatch,setPageWatch]=useState<PageRequest|null>(null),[pageToast,setPageToast]=useState<{id:number;text:string;undo:boolean}|null>(null);
  const pageRequest=(r:PageRequest)=>{
   const where=`${r.title||bareAddress(r.url)}${r.url?` (${bareAddress(r.url)})`:''}`;
   if(r.kind==='ask'){setBrowserChat(true);setBrowserAttach(true);chat?.edit(r.selection?`About “${r.selection.slice(0,600)}”: `:'');}
   else if(r.kind==='memory'){setBrowserChat(true);setBrowserAttach(false);chat?.edit(`Remember this from ${where}:\n${(r.selection||r.title).slice(0,3000)}`);}
   else if(r.kind==='task')setPageTask({title:(r.selection.split('\n').find(l=>l.trim())||r.title||tr('shell.followUpOnThisPage')).trim().slice(0,120),request:r});
   else if(r.kind==='watch')setPageWatch(r);
  };
  const addPageTask=async()=>{
   if(!pageTask||!board)return;let st=board.getSnapshot();if(!st.boardId||!st.columns.length){await board.load();st=board.getSnapshot();}
   const column=st.columns[0];const ok=column?await board.addCard(column.id,pageTask.title):false;
   setPageToast({id:Date.now(),text:ok?tr('shell.addedToBoard', { board: st.name||tr('shell.yourBoard') }):tr('shell.theTaskCouldNotBeAdded'),undo:false});if(ok)setPageTask(null);
  };
  useEffect(() => { const b = new BoardController(client); setBoard(b); return () => b.dispose(); }, [client]);
  // A place renamed or made in GenVR also renames its chat project and chat: coming back to Chat shows the new names at once.
  const lastPage = useRef<Page>(page);
  useEffect(() => { const from = lastPage.current; lastPage.current = page; if (page === 'chat' && from === 'genvr' && chat) void (async () => { await chat.loadProjects(); await chat.refreshList(); })().catch(() => undefined); }, [page, chat]);
  const chatState = useSyncExternalStore(
    chat ? chat.subscribe : noopSubscribe,
    chat ? chat.getSnapshot : nullSnapshot,
    chat ? chat.getSnapshot : nullSnapshot);
  // An agent's face moves while it works on a task in the open chat, and rests when the task ends.
  const workLead = chatState ? chatState.conversations.find(c => c.id === chatState.activeId)?.agentId || chatState.agentId || chatState.agents.find(a => a.primary)?.id || null : null;
  useEffect(() => { reportWork('chat', chatState ? chatWorkers(chatState.turns, workLead) : []); }, [chatState?.turns, workLead]);
  useEffect(() => () => reportWork('chat', []), []);
  const user = state.user!;
  const pendingApprovals=usePendingApprovalCount(client,user.role==='owner');
  // NEEDS-ONE-01: memory questions wait in Approvals too; the footer badge counts both.
  const memoryDecisions=useMemoryDecisionCount(client,user.role==='owner');
  const approvalsWaiting=(pendingApprovals.count??0)+(memoryDecisions.count??0);
  const backupFailed=useBackupAlert(client,user.role==='owner');
  const securityNeeds=useSecurityAlert(client,user.role==='owner'&&state.mode==='live');
  // An approval decided on the Approvals page: the open chat picks up the reply the server continues it with (stable for ApprovalPage's effect).
  const reloadApprovals=pendingApprovals.reload;
  const decided=useCallback(()=>{reloadApprovals();void chat?.pickUpContinuation();},[reloadApprovals,chat]);
  const mode = state.mode === 'mock' ? 'mock' : 'live';
  // Phone boards P27–P29: inside the Girru phone app only the chat page shows; the chat list is a drawer, closed at the start.
  const phone = isPhoneShell();
  // Phone phase 1: only these pages are mounted on the phone; a link from them to a computer-only page (Memory, Library…) goes back to the chat instead of an empty page.
  useEffect(() => { if (phone && !PHONE_PAGES.includes(page)) setPage('chat'); }, [phone, page]);
  // On the phone a page loads the first time it is opened, not with the chat: loading every page at once
  // went over the phone's request limit and stalled the window.
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set([page]));
  useEffect(() => { setOpened(s => s.has(page) ? s : new Set(s).add(page)); }, [page]);
  const apps=useInstalledApps(client,user.role==='owner',page==='store');
  const mounted = (id: string) => !phone || opened.has(id);
  // The iPhone app has no tab bar of its own any more: the page draws it at the foot of every page but Chat
  // (the owner keeps Chat clear). The four places also sit in the chat drawer, on iPhone and Android.
  const iosBar = phone && (window as { girruShell?: { platform?: unknown } }).girruShell?.platform === 'ios';
  // The phone app opens a page by setting the hash (#approvals after a request banner).
  useEffect(() => {
    if (!phone) return;
    const go = () => { const id = window.location.hash.slice(1); if (id !== 'terminal' && PHONE_PAGES.includes(id)) { setPage(id as typeof page); setRail(false); history.replaceState(null, '', window.location.pathname + window.location.search); } };
    go(); window.addEventListener('hashchange', go); return () => window.removeEventListener('hashchange', go);
  }, [phone]);
  // A desktop window under 640px shows the sidebar as a drawer, like the phone: closed at the start and when the window shrinks to that size.
  const [drawerQuery] = useState(() => typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(DRAWER_WINDOW) : null);
  const [drawer, setDrawer] = useState(() => !!drawerQuery?.matches);
  const [rail, setRail] = useState(!phone && !drawerQuery?.matches);
  useEffect(() => { if (!drawerQuery) return; const change = (e: MediaQueryListEvent) => { setDrawer(e.matches); if (e.matches) setRail(false); }; drawerQuery.addEventListener('change', change); return () => drawerQuery.removeEventListener('change', change); }, [drawerQuery]);
  // Inside a GenVR place the left sidebar folds away (Mohamed, 2026-12-11); the sidebar button still brings it back, and it returns as it was when the Studio closes.
  const railBeforeStudio=useRef<boolean|null>(null),inStudio=!phone&&page==='genvr'&&!!worldChat;
  useEffect(()=>{if(inStudio){if(railBeforeStudio.current===null){railBeforeStudio.current=rail;setRail(false);}}else if(railBeforeStudio.current!==null){setRail(railBeforeStudio.current);railBeforeStudio.current=null;}
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[inStudio]);
  // As a drawer (window under 640px) the sidebar closes after a row opens a place; menus, disclosures and the search stay open.
  // A native listener, because pages put their own places into the sidebar through portals.
  const sidebarRef = useRef<HTMLElement | null>(null);
  useEffect(() => { const el = sidebarRef.current; if (!el || !drawer || phone) return; const click = (e: MouseEvent) => { const b = (e.target as HTMLElement).closest('button, a'); if (b && !b.closest('label, [role=search]') && !b.hasAttribute('aria-haspopup') && !b.hasAttribute('aria-expanded')) setRail(false); }; el.addEventListener('click', click); return () => el.removeEventListener('click', click); }, [drawer, phone, rail]);
  useEffect(() => { if (phone || drawer) setRail(false); }, [phone, chatState?.activeId]); // eslint-disable-line react-hooks/exhaustive-deps
  // Live check: the command box shows a project's name, never its id.
  useEffect(() => { paletteMemory?.setProjectNames(Object.fromEntries((chatState?.projects ?? []).flatMap(p => [[p.id, p.name], ...(p.slug ? [[p.slug, p.name]] : [])]))); }, [paletteMemory, chatState?.projects]);
  // With the phone keyboard up the page keeps its place: its height follows the visible part, and it never scrolls (no sideways slide).
  useEffect(() => {
    const vv = phone ? window.visualViewport : null; if (!vv) return;
    // The keyboard is open when the visible height is well below the screen's (inside the app the window
    // shrinks with the keyboard too): the bottom bar steps aside then.
    const fit = () => { document.documentElement.style.setProperty('--phone-vh', `${Math.round(vv.height)}px`); document.documentElement.toggleAttribute('data-phone-keyboard', vv.height < window.screen.height * 0.75); if (window.scrollX || window.scrollY) window.scrollTo(0, 0); };
    fit(); vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit);
    return () => { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); document.documentElement.style.removeProperty('--phone-vh'); document.documentElement.removeAttribute('data-phone-keyboard'); };
  }, [phone]);
  const [palette, setPalette] = useState(false);
  const [settingsTab,setSettingsTab]=useState<SettingsTab>('general');
  const [memoryPane,setMemoryPane]=useState<MemorySettingsPane>('rules');
  const [slot,setSlot]=useState<HTMLElement|null>(null);
  const [titleSlot,setTitleSlot]=useState<HTMLElement|null>(null);
  const ownSidebar=OWN_SIDEBAR.includes(page);
  const [settingsVisit,setSettingsVisit]=useState(0);
  const [terminalRequest,setTerminalRequest]=useState(0);
  const [boardRequest,setBoardRequest]=useState(0);
  const [placeRequest,setPlaceRequest]=useState(0);
  const openSettings=(tab:SettingsTab)=>{setSettingsTab(tab);setSettingsVisit(n=>n+1);setPage('settings');};
  // NOTIFY-01: a card's Open goes to a named place of Girru (never a free address).
  const PLACES:readonly Page[]=['inbox','orbit','computers','reports','browser','rules','code','trading','library','store','approvals','chat','genvr','agents','board','runs','memory','skills','mcp','terminal','specialties','personalities','security','marketing','content-planner','vault'];
  // Something elsewhere in Girru (a reminder, a chat card, the Film Studio) asks the Content Planner for one thing.
  const [plannerRequest,setPlannerRequest]=useState<PlannerRequest|null>(null);
  const askPlanner=(r:Omit<PlannerRequest,'n'>)=>setPlannerRequest(o=>({...r,n:(o?.n??0)+1}));
  const [orbitFocus,setOrbitFocus]=useState<{id:string;n:number}|null>(null),[orbitWaiting,setOrbitWaiting]=useState(0);
  // INBOX-BUILD-01: Message in Orbit or Computers, or a notice, opens one typed thread in the Inbox.
  const [inboxFocus,setInboxFocus]=useState<InboxFocus|null>(null),[inboxUnread,setInboxUnread]=useState(0);
  const openInbox=(wish:{target:InboxTarget}|{threadId:string})=>{setInboxFocus(f=>({...wish,n:(f?.n??0)+1}));setPage('inbox');};
  const openPlace=(place:string,id?:string)=>{const thread=(place==='inbox'||place==='orbit')&&id&&user.role==='owner'?noticeThread(place,id):null;if(thread)openInbox({threadId:thread});else if(place==='orbit'&&id&&user.role==='owner'){setOrbitFocus(f=>({id,n:(f?.n??0)+1}));setPage('orbit');}else if(place==='chat'&&id&&/^[0-9a-f-]{36}$/.test(id)&&chat){setPage('chat');void chat.open(id);}else if(place==='content-planner'&&id&&user.role==='owner'){askPlanner({post:id});setPage('content-planner');}else if(place==='settings')setPage('settings');else if(place==='downloads'){if(user.role==='owner'){setStoreRequest(r=>({updates:false,downloads:true,n:(r?.n??0)+1}));setPage('store');}}else if(place==='providers'||place.startsWith('providers:')){if(user.role==='owner'){setStoreRequest(r=>({updates:false,company:place.slice(10)||true as const,n:(r?.n??0)+1}));setPage('store');}}else if((PLACES as readonly string[]).includes(place))setPage(place as Page);};
  // The chat is ready only after the first draw, so the listener always asks the newest openPlace.
  const openPlaceNow=useRef(openPlace);openPlaceNow.current=openPlace;
  useEffect(()=>{const go=(e:Event)=>{const p=(e as CustomEvent<{place?:string;id?:string}>).detail;if(typeof p?.place==='string')openPlaceNow.current(p.place,typeof p.id==='string'?p.id:undefined);};window.addEventListener('girru:open-place',go);return()=>window.removeEventListener('girru:open-place',go);},[]);
  const noticesOn=user.role!=='guest'&&mode==='live'&&!phone;
  const [runsRequest,setRunsRequest]=useState<{place:RunsPlace;n:number;chat?:{id:string;title:string};outside?:string}|null>(null);
  const openRuns=(place:RunsPlace,chat?:{id:string;title:string},outside?:string)=>{setRunsRequest(r=>({place,n:(r?.n??0)+1,...(chat?{chat}:{}),...(outside?{outside}:{})}));setPage('runs');};
  const [storeRequest,setStoreRequest]=useState<{updates:boolean;n:number;local?:'claude-code'|'codex';mine?:boolean;item?:string;search?:string;downloads?:boolean;company?:string|true}>();
  const openCodeInStore=()=>{setStoreRequest(r=>({updates:false,item:'girru:code',n:(r?.n??0)+1}));setPage('store');};
  const openGenvr=async()=>{
    const seq=++genvrOpenSeq.current;
    try{
      const result=await client.request({method:'GET',path:GENVR_RUNTIME} as never);
      if(seq!==genvrOpenSeq.current)return;
      const here=result.status===200&&['installed','bundled'].includes((result.body as {state?:string})?.state??'');
      // The owner's My work opens without GenVR too when Live Wallpapers is on: a used one still runs, and making one offers Get GenVR.
      if(here||(result.status===200&&user.role==='owner'&&mode==='live'&&wallpapersOn)){setGenvrInstalled(here);setGenvrOpened(true);setPage('genvr');return;}
    }catch{/* The Store explains availability and offers the existing retry action. */}
    if(seq!==genvrOpenSeq.current)return;
    setStoreRequest(r=>({updates:false,item:'girru:genvr',n:(r?.n??0)+1}));setPage('store');
  };
  /** Live Wallpapers is a tab of GenVR › My work: ⌘K, the menu bar icon and New after a restart come here. */
  const openWallpapers=async(create=false)=>{await openGenvr();setWallpapersRequest(v=>({n:(v?.n??0)+1,create}));};openWallpapersRef.current=create=>void openWallpapers(create);
  const openGenvrRef=useRef(openGenvr);openGenvrRef.current=openGenvr;
  useEffect(()=>{const on=(event:Event)=>{const id=(event as CustomEvent<{placeId?:unknown}>).detail?.placeId;if(typeof id!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(id))return;setGenvrRequest(r=>({placeId:id,n:(r?.n??0)+1}));void openGenvrRef.current();};window.addEventListener(OPEN_GENVR_EVENT,on);return()=>window.removeEventListener(OPEN_GENVR_EVENT,on);},[]);
  const openStore=(updates=false,local?:'claude-code'|'codex',mine=false)=>{setStoreRequest(r=>({updates,local,mine,n:(r?.n??0)+1}));setPage('store');};
  // SA6: Apps is Store › My apps now; every way that opened Apps opens it.
  const openMyApps=()=>openStore(false,undefined,true);
  // The separate Account and About pages are gone: menus and "Account verification" buttons open the Settings places.
  // MCP connections is a place of Settings (its places nest under its row there), so every way to it opens Settings.
  useEffect(()=>{if(page==='apps')openMyApps();else if(page==='account')openSettings('account');else if(page==='about')openSettings('about');else if(page==='mcp')openSettings('mcp');},[page]);
  const openTerminal=()=>{if(user.role!=='owner')return;setTerminalRequest(n=>n+1);setPage('chat');};
  const openMemorySettings=(target:SettingsTarget)=>{setMemoryPane(target);setSettingsTab('memory');setSettingsVisit(n=>n+1);setPage('settings');};
  const tools=[
    {id:'genvr',label:'GenVR',icon:<Icon name="dice"/>,run:()=>void openGenvr()},
    ...(user.role==='owner'&&mode==='live'&&wallpapersOn?[{id:'wallpapers',label:tr('wallpapers.liveWallpapers'),icon:<UiIcon name="image" size={14}/>,run:()=>void openWallpapers()}]:[]),
    ...(user.role==='owner'?[
      {id:'terminal',label:tr('shell.terminal'),icon:<UiIcon name="terminal" size={14}/>,run:openTerminal},
      ...(nativeEditor||codeMissing?[{id:'code',label:tr('shell.code'),icon:<UiIcon name="code" size={14}/>,run:nativeEditor?openCode:openCodeInStore}]:[]),
    ]:[]),
  ];
  // Library places and Settings › MCP connections in ⌘K (owner only, like their pages).
  const libraryCommands:Command[]=user.role==='owner'?[
    {id:'tool-personalities',group:tr('shell.groupLibrary'),label:tr('shell.libraryPersonalities'),keywords:'personality traits voice',icon:<UiIcon name="smile" size={14}/>,run:()=>setPage('personalities')},
    {id:'tool-specialties',group:tr('shell.groupLibrary'),label:tr('shell.librarySpecialties'),keywords:'agent templates jobs coming soon',icon:<UiIcon name="layers" size={14}/>,run:()=>setPage('specialties')},
    {id:'tool-skills',group:tr('shell.groupLibrary'),label:tr('shell.librarySkills'),keywords:'skill abilities guides',icon:<UiIcon name="star" size={14}/>,run:()=>setPage('skills')},
    {id:'tool-rules',group:tr('shell.groupLibrary'),label:tr('shell.libraryRules'),keywords:'rules instructions policies',icon:<UiIcon name="scale" size={14}/>,run:()=>setPage('rules')},
    // The Terminal opens beside the chat in one click (footer, ⌘K, My apps); its saved SSH hosts stay one command away.
    {id:'tool-ssh-hosts',group:tr('shell.groupTools'),label:tr('shell.terminalSavedSshHosts'),keywords:'ssh hosts servers terminal sessions',icon:<UiIcon name="terminal" size={14}/>,run:()=>setPage('terminal')},
    {id:'tool-mcp',group:tr('shell.groupSettings'),label:tr('shell.settingsMcpConnections'),keywords:'connectors mcp servers tools',icon:<UiIcon name="tool" size={14}/>,run:()=>setPage('mcp')},
  ]:[];
  const [mcpOpen,setMcpOpen]=useState<string>();
  const [approvalsPlace,setApprovalsPlace]=useState<ApprovalsPlaceRequest|null>(null);
  const [agentFocus,setAgentFocus]=useState<{id:string;n:number;tab?:'memory'}|null>(null);
  const [memoryFocus, setMemoryFocus] = useState<MemoryFocus | null>(null);
  // CH18: Library › Rules opened from a chat, filtered to its project and agent.
  const [rulesFocus, setRulesFocus] = useState<{ projectId: string | null; agentId: string | null; n: number } | null>(null);
  const boardState = useSyncExternalStore(board ? board.subscribe : noopSubscribe, board ? board.getSnapshot : nullSnapshot, board ? board.getSnapshot : nullSnapshot);
  // ⌘K / Ctrl+K opens the command box anywhere in the workspace; ⌘, / Ctrl+, opens Settings.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette(v => !v); }
      else if ((e.metaKey || e.ctrlKey) && e.key === ',') { e.preventDefault(); setPage('settings'); }
      else if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key === '\\') { e.preventDefault(); setRail(v => !v); }
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, []);
  // CHAT-BUILD-01 stage 3 (CH5): a new chat opens at once, in the project you are in — no dialog.
  // CHAT-MODES-01: a new chat in Chat (or Meeting) has no project; in Code it stays in the project of the open chat.
  const newChat = () => { const c = chat?.getSnapshot();
    // BOT-CHAT-01: in Bot, New chat (⌘N) starts a new one to one chat with the agent that is open.
    if (chatPlace.getSnapshot().place === 'bots' && c) { const open = c.conversations.find(x => x.id === c.activeId); const agent = (open && !open.projectId ? open.agentId : null) || c.agentId; chat?.newChatIn(''); if (agent) chat?.selectAgent(agent); setPage('chat'); return; }
    const p = chatPlace.getSnapshot().place === 'projects' ? c?.conversations.find(x => x.id === c.activeId)?.projectId ?? c?.projectFilter ?? '' : ''; if (p === '' && chatPlace.getSnapshot().place === 'meetings') chatPlace.set('recents'); chat?.filterProject(p); chat?.newChat(); setPage('chat'); };
  const commands: Command[] = [
    ...pages.filter(p=>p.key!=='genvr'&&(p.key!=='approvals'||user.role!=='guest')&&(p.key!=='runs'||user.role!=='guest')&&(!['library','reports'].includes(p.key)||user.role==='owner')).map(p => ({ id: `go-${p.key}`, group: tr('shell.groupGoTo'), label: p.label, icon:p.icon==='board'||p.icon==='book'||p.icon==='play'?<UiIcon name={p.icon} size={14}/>:<Icon name={p.icon}/>, run: () => setPage(p.key) })),
    ...tools.map(t=>({...t,id:'tool-'+t.id,group:tr('shell.groupTools'),keywords:t.id==='terminal'?'console shell':t.id==='genvr'?'spaces worlds':t.id==='wallpapers'?'background desktop room':'editor'})),
    ...libraryCommands,
    // DEVICES-PROJECT-01 (CP3): my other computers, owner only.
    ...(user.role==='owner'&&mode==='live'?[{id:'go-inbox',group:tr('shell.groupGoTo'),label:tr('inbox.inbox'),keywords:'inbox messages conversations friends agents computers unread',icon:<UiIcon name="inbox" size={14}/>,run:()=>setPage('inbox')},{id:'go-orbit',group:tr('shell.groupGoTo'),label:tr('orbit.orbit'),keywords:'orbit friends people messages chat with a friend add a friend requests',icon:<UiIcon name="orbit" size={14}/>,run:()=>setPage('orbit')},{id:'go-computers',group:tr('shell.groupGoTo'),label:tr('shell.computers'),keywords:'computers other computer devices linked send task add a computer',icon:<UiIcon name="screen" size={14}/>,run:()=>setPage('computers')},{id:'settings-computers',group:tr('shell.groupSettings'),label:tr('shell.settingsComputers'),keywords:'computers account wi-fi recover forget share',icon:<UiIcon name="screen" size={14}/>,run:()=>openSettings('computers')}]:[]),
    // RUNS-01: the schedules moved from Settings to Runs › Scheduled; the old words still find them.
    ...(user.role!=='guest'?[{id:'scheduled-tasks',group:tr('shell.groupRuns'),label:tr('shell.runsScheduled'),keywords:'scheduled tasks schedules cron automation paused active settings',icon:<UiIcon name="calendar" size={14}/>,run:()=>openRuns('scheduled')},{id:'runs-failed',group:tr('shell.groupRuns'),label:tr('shell.runsFailedOrStopped'),keywords:'failed stopped errors why bug log',icon:<UiIcon name="alert" size={14}/>,run:()=>openRuns('failed')},{id:'runs-waiting',group:tr('shell.groupRuns'),label:tr('shell.runsWaiting'),keywords:'waiting approval needs you',icon:<UiIcon name="hourglass" size={14}/>,run:()=>openRuns('waiting')}]:[]),
    {id:'store-mine',group:tr('shell.groupAppStore'),label:tr('shell.appStoreMyApps'),keywords:'apps installed terminal trading genvr private',icon:<UiIcon name="layers" size={14}/>,run:openMyApps},
    ...(user.role==='owner'?[{id:'store-find',group:tr('shell.groupAppStore'),label:tr('shell.appStoreFindMore'),keywords:'catalogue install find more get apps mcp skills specialties',icon:<UiIcon name="store" size={14}/>,run:()=>openStore(false,undefined,false)},{id:'coding-app-plugins',group:tr('shell.groupSettings'),label:tr('shell.settingsModelsAndRepliesClaude'),keywords:'plugins hooks add-ons claude codex',icon:<UiIcon name="puzzle" size={14}/>,run:()=>openSettings('replies')},{id:'store-updates',group:tr('shell.groupStore'),label:tr('shell.storeUpdates'),keywords:'new version update',icon:<UiIcon name="refresh" size={14}/>,run:()=>openStore(true)}]:[]),
    ...(user.role==='owner'&&apps.has('app:content-planner')?[{id:'go-content-planner',group:tr('shell.groupAppStore'),label:tr('footer.contentPlanner'),keywords:'posts social calendar schedule publish',icon:<UiIcon name="calendar" size={14}/>,run:()=>setPage('content-planner')}]:[]),
    ...(user.role==='owner'?[{id:'go-trading',group:tr('shell.groupAppStore'),label:tr('shell.appStoreMyAppsTrading'),keywords:'paper practice stocks',icon:<UiIcon name="chart" size={14}/>,run:()=>setPage('trading')}]:[]),
    ...([['general',tr('shell.tabGeneral')],['replies',tr('shell.tabReplies')],['account',tr('shell.account')],['keys',tr('shell.tabSavedKeys')],['accounts',tr('shell.tabAccounts')],['channels',tr('shell.tabChannels')],['departments',tr('shell.tabDepartments')],['memory',tr('shell.memory')],['move',tr('shell.tabMoveToAnotherComputer')],['about',tr('shell.tabAboutAndUpdates')]] as const).filter(([tab])=>user.role==='owner'||!['keys','accounts','channels','departments','memory','move'].includes(tab)).map(([tab,label])=>({id:`settings-${tab}`,group:tr('shell.groupSettings'),label:tr('shell.settings3', { label: String(label) }),icon:<UiIcon name="gear" size={14}/>,run:()=>openSettings(tab)})),
    ...(user.role==='owner'?[{id:'settings-status',group:tr('shell.groupSettings'),label:tr('security-status.pageLabel'),keywords:'security status protection protected encrypted safe check',icon:<UiIcon name="shield" size={14}/>,run:()=>openSettings('status')}]:[]),
    { id: 'report-problem', group: tr('shell.groupActions'), icon:<UiIcon name="flag" size={14}/>, label: tr('shell.reportAProblem'), keywords: 'bug issue github feedback broken error', run: () => setReporting(true) },
    { id: 'new-chat', group: tr('shell.groupActions'), icon:<UiIcon name="compose" size={14}/>, label: tr('shell.newChat'), run: newChat },
    ...(chatState?.conversations ?? []).slice(0, 30).map(c => ({ id: `chat-${c.id}`, group: tr('shell.groupConversations'), icon:<Icon name="message-circle"/>, label: c.title || c.preview || tr('shell.newChat'), run: () => { void chat?.open(c.id); setPage('chat'); } })),
    { id: 'theme', group: tr('shell.groupActions'), icon:<UiIcon name={theme==='dark'?'sun':'moon'} size={14}/>, label: theme === 'dark' ? tr('shell.switchToLightTheme') : tr('shell.switchToDarkTheme'), run: toggleTheme },
    { id: 'rail', group: tr('shell.groupActions'), icon:<UiIcon name="sidebar" size={14}/>, label: rail ? tr('shell.hideTheSidebar') : tr('shell.showTheSidebar'), run: () => setRail(v => !v) },
  ];
  const active = chatState?.conversations.find(c => c.id === chatState.activeId);
  // CHAT-BUILD-01 stage 2 (CH1): the top bar names the chat and, muted, its project (hover = full path; a click opens Details › Place).
  const activeProject = active?.projectId ? chatState?.projects.find(p => p.id === active.projectId) : undefined;
  // CHAT-MODES-01: the chat's name in the title bar opens its menu; Rename edits it in place.
  const titleMenu = useMenu();
  const [renamingTitle, setRenamingTitle] = useState(false);
  const pageTitle = page === 'inbox'?tr('inbox.inbox'):page === 'orbit'?tr('orbit.orbit'):page === 'computers'?tr('shell.computers'):page === 'browser'?tr('shell.titleBrowser'):page === 'rules'?tr('shell.titleRules'):page === 'code'?tr('shell.code'):page === 'store'?tr('shell.appStore'):page === 'library'?tr('shell.library'):page === 'personalities'?tr('shell.titlePersonalities'):page === 'trading'?tr('shell.titleTrading'):page === 'marketing'?tr('shell.titleMarketing'):page === 'content-planner'?tr('footer.contentPlanner'):page === 'security'?tr('shell.titleSecurity'):page === 'vault'?tr('footer.vault'):page === 'specialties'?tr('shell.titleSpecialties'):page === 'chat' && active ? (active.title || tr('shell.chat')) : page === 'skills' ? tr('shell.titleSkills') : page === 'mcp' ? tr('shell.titleMcpConnections') : page === 'terminal' ? tr('shell.terminal') : pages.find(p => p.key === page)?.label ?? '';
  const footer=footerFor(client);
  useWallpaperWatch(client,user.role==='owner'&&mode==='live');useWallpaperResume(client,user.role==='owner'&&mode==='live',()=>openWallpapersRef.current(true));
  const {prefs:footerPrefsNow}=useSyncExternalStore(footer.subscribe,footer.getSnapshot,footer.getSnapshot);
  const browser=useBrowserApp(client,user.role==='owner');
  const owner=user.role==='owner',go=(p:Page)=>()=>setPage(p);
  const [vaultAttention,setVaultAttention]=useState(0);
  const entry=(id:Page,available=true,run=go(id),badge?:string,parent?:FooterSection):FooterEntry=>({available,current:page===id,run,badge,parent});
  const { rows: footerDownloads } = useDownloads(client, owner && mode === 'live', page === 'store');
  const openDownloads = () => openPlace('downloads');
  const footerEntries:Record<FooterSection,FooterEntry>={inbox:entry('inbox',owner&&mode==='live',go('inbox'),inboxUnread?String(Math.min(99,inboxUnread)):undefined),orbit:entry('orbit',owner&&mode==='live',go('orbit'),orbitWaiting?String(Math.min(99,orbitWaiting)):undefined),computers:entry('computers',owner&&mode==='live'),marketing:entry('marketing',owner&&apps.has('app:seo'),go('marketing'),undefined,'store'),trading:entry('trading',owner&&apps.has('app:trading'),go('trading'),undefined,'store'),'content-planner':entry('content-planner',owner&&apps.has('app:content-planner'),go('content-planner'),undefined,'store'),security:entry('security',owner,go('security'),undefined,'store'),chat:entry('chat'),agents:entry('agents'),library:{...entry('library',owner),current:page==='library'||page==='rules'},board:entry('board'),runs:entry('runs',user.role!=='guest',go('runs'),undefined,'board'),reports:entry('reports',owner,go('reports'),undefined,'board'),memory:entry('memory'),vault:entry('vault',owner&&mode==='live',go('vault'),vaultAttention?String(vaultAttention):undefined),approvals:entry('approvals',user.role!=='guest',go('approvals'),approvalsWaiting?(pendingApprovals.count===100?'100+':String(approvalsWaiting)):undefined),store:entry('store',true,go('store')),genvr:entry('genvr',true,()=>void openGenvr(),undefined,'store'),
    browser:{available:owner&&browser.available,current:page==='browser',run:go('browser'),parent:'store'},terminal:entry('terminal',owner,openTerminal,undefined,'store'),code:entry('code',owner&&(nativeEditor||codeMissing),nativeEditor?openCode:openCodeInStore,undefined,'store'),skills:entry('skills',owner,go('skills'),undefined,'library'),personalities:entry('personalities',owner,go('personalities'),undefined,'library'),specialties:entry('specialties',owner,go('specialties'),undefined,'library')};

  const sidebarShown = rail && (page === 'chat' || ownSidebar);
  // CHAT-MODES-01 / phone board P52: the same switch on the computer and the phone; on the phone it also opens the chat list,
  // and it repeats at the top of the chat list so it stays in reach while the list is open.
  const modeSwitch = (className: string) => <div className={className} role="radiogroup" aria-label={tr('shell.chatMeetingOrCode')}>
        {/* Mohamed 2026-12-13: Bot first, then Code, then Chat. */}
        {/* BOT-CHAT-01: the owner's one to one chats, listed by agent (owner only, like Meetings). */}
        {owner && <button type="button" role="radio" aria-checked={page === 'chat' && places.place === 'bots'} aria-label={tr('shell.bot')} title={tr('shell.botTalkWithOneAgent')} onClick={() => { chatPlace.set('bots'); setPage('chat'); if (phone) setRail(true); }}><UiIcon name="bot" size={14}/></button>}
        {/* Code is the chats inside projects; the Code editor keeps its own place (footer, Open in Code). */}
        <button type="button" role="radio" aria-checked={page === 'chat' && places.place === 'projects'} aria-label={tr('shell.code')} title={tr('shell.codeProjectsAndTheirChats')} onClick={() => { chatPlace.set('projects'); setPage('chat'); if (phone) setRail(true); }}><UiIcon name="code" size={14}/></button>
        <button type="button" role="radio" aria-checked={page === 'chat' && (places.place === 'recents' || places.place === 'scheduled')} aria-label={tr('shell.chat')} title={tr('shell.chat')} onClick={() => { if (places.place === 'meetings' || places.place === 'projects' || places.place === 'bots') chatPlace.set('recents'); setPage('chat'); if (phone) setRail(true); }}><UiIcon name="message" size={14}/></button>
        {/* Mohamed 2026-12-13: Meeting left this switch; the Meeting button (top right) and the Meetings section in the chat list open it. */}
      </div>;
  // WIN-01: on Windows the menu row is gone; the ☰ button at the left of the bar opens the same menu.
  const appMenu = typeof document !== 'undefined' && document.documentElement.dataset.desktop === 'win' ? (window as unknown as { dproApp?: { openAppMenu?: (x: number, y: number) => Promise<unknown> } }).dproApp?.openAppMenu : undefined;
  return <LanguageScope><AgentFacesProvider client={owner?client:null} agents={chatState?.agents??NO_FACES}><CompanyClient.Provider value={owner?client:null}><ComputerDevicesProvider key={user.id} client={client} enabled={owner && mode==='live'}><div className="shell app-shell" data-theme={theme} data-rail={sidebarShown ? 'open' : 'closed'} data-section={page} data-browser-chat={page==='browser'&&browserChat||undefined} data-world-chat={sideWorld||undefined} data-phone={phone || undefined} lang={i18n.lang} dir={i18n.dir}>
    <header className="titlebar">
      {appMenu&&<button type="button" className="tool titlebar-app-menu" aria-label={tr('shell.menuFileEditViewWindow')} title="Menu (Alt)" onClick={e=>{const r=e.currentTarget.getBoundingClientRect();void appMenu(r.left,r.bottom);}}><UiIcon name="app-menu" size={16}/></button>}
      {browser.problem&&<span role="alert">{browser.problem}</span>}{!phone&&<WorkspaceModes onModeChange={mode=>{if(mode==='code')setPage('code');else if(page==='code')setPage('chat');}}/>}
      <div className="titlebar-tools">
        <button type="button" className="tool" aria-label={phone ? (rail ? tr('shell.closeTheChatList') : tr('shell.chats')) : rail ? tr('shell.hideTheSidebar') : tr('shell.showTheSidebar')} title={phone ? undefined : rail ? tr('shell.hideTheSidebar2') : tr('shell.showTheSidebar2')} aria-pressed={rail} onClick={() => setRail(v => !v)}><UiIcon name="sidebar" size={14}/></button>
        {/* CHAT-MODES-01: Back and Forward through the opened chats are keyboard only (⌘[ and ⌘]). */}
      </div>
      {/* CHAT-MODES-01: one switch for the ways of working: Chat, Bot (owner) and Code. On the phone it sits in the chat drawer only. */}
      {chat && !phone && modeSwitch('titlebar-modes')}
      <p className="titlebar-title">{page === 'chat' && activeProject && <span className="titlebar-tile" aria-hidden="true"><UiIcon name="folder" size={12}/></span>}{page === 'chat' && active && chat ? (renamingTitle
        ? <input className="titlebar-rename" autoFocus aria-label={tr('shell.chatName')} defaultValue={active.title ?? ''} maxLength={120}
            onKeyDown={e => { if (e.key === 'Enter') { void chat.rename(active.id, e.currentTarget.value); setRenamingTitle(false); } else if (e.key === 'Escape') setRenamingTitle(false); }}
            onBlur={e => { if (e.currentTarget.value !== (active.title ?? '')) void chat.rename(active.id, e.currentTarget.value); setRenamingTitle(false); }}/>
        : <button type="button" className="titlebar-chat" aria-haspopup="menu" title={tr('shell.renamePinOrArchiveThis')} onClick={e => titleMenu.at(e, [
            { label: tr('shell.rename'), icon: 'pencil', run: () => setRenamingTitle(true) },
            { label: active.pinned ? tr('shell.unpin') : tr('shell.pin'), icon: 'pin', run: () => void chat.pin(active.id, !active.pinned) },
            'sep',
            { label: active.archived ? tr('shell.unarchive') : tr('shell.archive'), icon: 'archive', run: () => void chat.archive(active.id, !active.archived) },
          ])}><span className="titlebar-chat-name" title={typeof pageTitle === 'string' ? pageTitle : undefined}>{pageTitle}</span><UiIcon name="chevron-down" size={12}/></button>) : <span className="titlebar-chat-name" title={typeof pageTitle === 'string' ? pageTitle : undefined}>{pageTitle}</span>}{page === 'chat' && activeProject && <button type="button" className="titlebar-project" title={activeProject.folder ?? activeProject.name} aria-label={tr('shell.showItsFolderInDetails', { name: String(activeProject.name) })} onClick={() => setPlaceRequest(n => n + 1)}>{activeProject.name}</button>}</p>
      {/* CH1/SH1: Commands sits in the middle of the title bar; the theme lives in Settings › General and in Commands. */}
      {!phone&&<button type="button" className="titlebar-cmdk" onClick={() => {if(page==='code'&&window.dproApp?.nabu?.showCommands)void window.dproApp.nabu.showCommands();else setPalette(true);}} aria-label={page==='code'?tr('shell.codeCommands'):tr('shell.searchOrRunACommand')}><UiIcon name="search" size={13}/>{tr('shell.commandsButton')}<kbd>⌘K</kbd></button>}
      {owner && mode === 'live' && <AppUpdateNotice onOpen={()=>openSettings('about')}/>}
      <div className="titlebar-tools end" ref={setTitleSlot}/>
      {!phone&&<ProblemReportButton onOpen={()=>setReporting(true)}/>}
      {/* Mirrors the sidebar button: the left edge shows the sidebar, the right edge the GenVR chat. */}
      {page==='genvr'&&worldChat&&<button type="button" className="tool titlebar-world-chat" aria-pressed={worldChatShown} aria-label={worldChatShown?tr('shell.hideTheGenvrChat'):tr('shell.showTheGenvrChat')} title={worldChatShown?tr('shell.hideTheGenvrChat'):tr('shell.showTheGenvrChat')} onClick={()=>setWorldChatShown(v=>!v)}><UiIcon name="message" size={14}/></button>}
      <ContextMenu menu={titleMenu.menu} onClose={titleMenu.close}/>
    </header>
    <aside className="sidebar" ref={sidebarRef}>
      {phone && chat && page === 'chat' && modeSwitch('titlebar-modes phone-drawer-modes')}
      {/* The open section owns the sidebar: the chat list only in Chat; other sections render their places into the slot. */}
      {/* A place inside a section (Skills in Library, MCP connections in Settings) shows the way back on top, like an open agent's "All staff" (board SH1). */}
      {placeParent[page]&&<button type="button" className="agent-return place-return" onClick={()=>setPage(placeParent[page]!)}><UiIcon name="arrow-left" size={13}/>{tr(PARENT_LABEL[placeParent[page]!])}</button>}
      <div className="section-sidebar" ref={setSlot} hidden={page === 'chat'}/>
      {page === 'chat' && <div className="session-list">
        {chat && <ConversationList onOpenInBrowser={owner&&browser.available?url=>{setBrowserOpen(r=>({url,n:(r?.n??0)+1}));setPage('browser');}:undefined} controller={chat} search={user.role === 'guest' ? undefined : search?.side} onOpen={() => setPage('chat')} onNewChat={newChat} botClient={owner ? client : undefined} onOpenAgent={owner ? id => { setAgentFocus(f => ({ id, n: (f?.n ?? 0) + 1 })); setPage('agents'); } : undefined} onHireAgent={owner ? () => setPage('agents') : undefined} onAddToBoard={user.role === 'owner' ? id => { void chat.open(id).then(() => setBoardRequest(n => n + 1)); setPage('chat'); } : undefined} trustClient={user.role === 'owner' ? client : undefined}/>}
      </div>}
      {!phone&&<div className="sidebar-footer">
        <details className="account-menu" ref={accountMenu}><summary className="user-chip" title={tr('shell.account')}>
          <span className="avatar" aria-hidden="true">{initial(displayName(user))}</span>
          <span className="user-name"><bdi>{displayName(user)}</bdi>{company?<small>{companyName(company.ownerName)}</small>:accountRoleLabel(user.role)&&<small>{accountRoleLabel(user.role)}</small>}</span>
        </summary><div>{owner&&mode==='live'&&<WorkspaceMenu client={client} onPicked={()=>accountMenu.current?.removeAttribute('open')}/>}<button onClick={() => openSettings('account')}>{tr('shell.account')}</button><button onClick={() => client.cancel()}>{tr('shell.signOutOnThisDevice')}</button></div></details>
        {owner && mode === 'live' && <SidebarPhoneButton client={client} onSettings={() => openSettings('phone')}/>}
      </div>}
      {/* Phone board P33: the app's own Settings open from the gear at the foot of the chat drawer. */}
      {phone&&<div className="sidebar-footer phone-drawer-foot"><nav className="phone-sections" aria-label={tr('shell.sections')}>{(['chat','approvals','board','agents'] as const).filter(id=>id!=='approvals'||user.role!=='guest').map(id=><button key={id} type="button" aria-current={page===id?'page':undefined} aria-label={footerSections[id].label} title={footerSections[id].label} onClick={()=>{setPage(id);setRail(false);}}><UiIcon name={footerSections[id].icon} size={18}/>{id==='approvals'&&approvalsWaiting>0&&<span className="footer-sections-dot" aria-hidden="true"/>}</button>)}</nav><button type="button" className="phone-settings-button" onClick={()=>{if(openPhoneSettings())setRail(false);}}><UiIcon name="gear" size={18}/><span>{tr('shell.settings2')}</span></button></div>}
    </aside>
    {(phone || drawer) && sidebarShown && <button type="button" className="phone-scrim" aria-label={tr('shell.closeTheChatList')} onClick={() => setRail(false)}/>}
    <main id="content" className="page-area">
      {notice}
      <section className="page page-chat" aria-label={tr('shell.chat')} hidden={page !== 'chat' && page !== 'code' && !(page === 'browser' && browserChat) && !sideWorld}>
        {chat ? <ChatView girruBrowser={browser.available} onOpenPlannerPost={user.role==='owner'?(id,edit,signIn)=>{askPlanner({post:id,edit,signIn});setPage('content-planner');}:undefined} onOpenStoreItem={user.role==='owner'?id=>{setStoreRequest(r=>({updates:false,item:id,n:(r?.n??0)+1}));setPage('store');}:undefined} onSearchStore={user.role==='owner'?q=>{setStoreRequest(r=>({updates:false,search:q,n:(r?.n??0)+1}));setPage('store');}:undefined} onOpenRuns={user.role!=='guest'?c=>openRuns('finished',c):undefined} embeddedCode={page==='code'} worldSide={!sideWorld?undefined:wallpaperBeside?wallpaperSide():{label:'GenVR'}} browserSide={page==='browser'&&browserChat?{pageTitle:browserTab?.agentId==='owner'?browserTab.title:'',attach:browserAttach&&!!browserTab?.url&&browserTab.agentId==='owner',onAttach:setBrowserAttach,readPage:readBrowserPage,onClose:()=>setBrowserChat(false),onNewChat:()=>chat.newChat()}:undefined} onOpenCode={nativeEditor&&owner?openProjectCode:undefined} active={page === 'chat'||page==='code'||(page==='browser'&&browserChat)||sideWorld} titleSlot={titleSlot} onChooseContext={newChat} terminalRequest={terminalRequest} boardRequest={boardRequest} placeRequest={placeRequest} controller={chat} mode={mode} client={client} onAddConnector={() => setPage('mcp')} onSetUpModel={() => openSettings('replies')} onOpenVoiceSettings={() => openSettings('voice')} onOpenAvatarSettings={() => openSettings('avatar')} onOpenApprovals={() => setPage('approvals')} onOpenMemoryQuestion={user.role === 'owner' ? item => { setApprovalsPlace(r => ({ place: 'memory', item, n: (r?.n ?? 0) + 1 })); setPage('approvals'); } : undefined} onMemoryDecided={memoryDecisions.reload} onOpenAgent={id => { setAgentFocus(f => ({ id, n: (f?.n ?? 0) + 1 })); setPage('agents'); }} onOpenAgentMemory={user.role === 'owner' ? id => { setAgentFocus(f => ({ id, tab: 'memory', n: (f?.n ?? 0) + 1 })); setPage('agents'); } : undefined} onOpenRules={user.role === 'owner' ? (agent, category) => { setApprovalsPlace(r => ({ place: 'perms', agent, category, n: (r?.n ?? 0) + 1 })); setPage('approvals'); } : undefined}
          onOpenCard={(boardId, cardId) => { setPage('board'); void board?.reveal(boardId, cardId); }}
          onOpenMemoryPage={() => { setMemoryFocus(f => ({ scope: 'all', n: (f?.n ?? 0) + 1 })); setPage('memory'); }} onOpenProjectMemory={p => { setMemoryFocus(f => ({ chatProject: p, n: (f?.n ?? 0) + 1 })); setPage('memory'); }} onOpenProjectRules={user.role === 'owner' ? (projectId, agentId) => { setRulesFocus(f => ({ projectId, agentId, n: (f?.n ?? 0) + 1 })); setPage('rules'); } : undefined} onOpenMemory={(drawerId, memoryId) => { setMemoryFocus(f => ({ drawerId, memoryId, n: (f?.n ?? 0) + 1 })); setPage('memory'); }}/> : null}
      </section>
      {/* Phone phase 1: Approvals, Board and Agents are the desktop pages on the phone too; the phone's request list allows exactly what they ask. */}
      {mounted('agents')&&<section className="page page-agents" hidden={page !== 'agents'}><AgentsDestination onOpenVoiceSettings={user.role==='owner'?fresh=>{if(fresh)requestNewVoice();openSettings('voice');}:undefined} onBrowserRules={owner&&browser.available?id=>{setBrowserRulesFor(id);openSettings('browser');}:undefined} client={client} active={page === 'agents'} onPersonalities={()=>setPage('personalities')} onSpecialties={()=>setPage('specialties')} onSkills={()=>setPage('skills')} onRules={user.role==='owner'?()=>setPage('rules'):undefined} sidebarSlot={slot} onOpenMcp={()=>setPage('mcp')} onOpenApprovals={()=>setPage('approvals')} focusAgent={agentFocus} onChat={agentId => { if (chat) { chat.newChat(); chat.selectAgent(agentId); } setPage('chat'); }} onOpenMemory={agentId => { if (agentId) setMemoryFocus(f => ({ scope: `agent:${agentId}`, n: (f?.n ?? 0) + 1 })); setPage('memory'); }}/></section>}
      {mounted('board')&&<section className="page page-board" hidden={page !== 'board'}>{board && <TaskBoard controller={board} onShowSession={owner?id=>openRuns('running',undefined,id):undefined} sidebarSlot={slot} active={page === 'board'} work={[...(user.role!=='guest'?[{ id: 'runs' as const, run: go('runs') }]:[]), ...(owner?[{ id: 'reports' as const, run: go('reports') }]:[])]} onOpenChat={id => { void chat?.open(id); setPage('chat'); }} onOpenMemory={to => { setMemoryFocus(f => ('handoffs' in to ? { handoffs: true as const, n: (f?.n ?? 0) + 1 } : { scope: to.scope, n: (f?.n ?? 0) + 1 })); setPage('memory'); }}/>}</section>}
      {user.role!=='guest'&&mounted('approvals')&&<section className="page page-approvals" hidden={page!=='approvals'}><ApprovalsWorkspace client={client} active={page==='approvals'} placeRequest={approvalsPlace} slot={slot} onDecision={decided} onAccount={()=>openSettings('account')} pendingCount={pendingApprovals.count} memoryCount={memoryDecisions.count} onMemoryChanged={memoryDecisions.reload} onOpenChat={id=>{void chat?.open(id);setPage('chat');}} onAgent={id=>{setAgentFocus(f=>({id,n:(f?.n??0)+1}));setPage('agents');}}/></section>}
      {/* The other sections stay on the computer: they are never mounted on the phone, so they never ask it for anything. */}
      {!phone&&<>
      {user.role==='owner'&&<section className="page page-reports" hidden={page!=='reports'}><ReportsPage onOpenCard={(boardId,cardId)=>{setPage('board');void board?.reveal(boardId,cardId);}} key={user.id} client={client} active={page==='reports'} sidebarSlot={slot} agents={chatState?.agents??[]} projects={chatState?.projects??[]} onOpenChat={id=>{void chat?.open(id);setPage('chat');}}/></section>}
      {user.role!=='guest'&&<section className="page page-runs" hidden={page!=='runs'}><RunsDestination client={client} active={page==='runs'} onOpenComputers={owner && mode === 'live' ? () => setPage('computers') : undefined} onContinueOutside={chat ? (target, id, source) => { const made = chat.resumeCodingSession(id, source, target); if (made) setPage('chat'); return made; } : undefined} sidebarSlot={slot} request={runsRequest} onOpenBoard={()=>setPage('board')} agents={chatState?.agents??[]} projects={chatState?.projects??[]} models={chatState?.models??[]} onOpenChat={id=>{void chat?.open(id);setPage('chat');}} onOpenCard={(boardId,cardId)=>{setPage('board');void board?.reveal(boardId,cardId);}} onOpenAgent={id=>{setAgentFocus(f=>({id,n:(f?.n??0)+1}));setPage('agents');}} onOpenApprovals={()=>setPage('approvals')} onOpenConnections={()=>openSettings('channels')}/></section>}
      <section className="page page-ui mem-desk" hidden={page !== 'memory'}><MemoryWindow client={client} active={page === 'memory'} focus={memoryFocus} sidebarSlot={slot} onOpenChat={id => { void chat?.open(id); setPage('chat'); }} onOpenCard={(boardId, cardId) => { setPage('board'); void board?.reveal(boardId, cardId); }} onOpenSettings={openMemorySettings} onOpenStore={() => setPage('store')} onOpenDecisions={user.role==='owner'?item=>{setApprovalsPlace(r=>({place:'memory',item,n:(r?.n??0)+1}));setPage('approvals');}:undefined}/></section>
      {user.role === 'owner' && <>
        <section className="page page-library" hidden={page !== 'library'}><LibrarySection canManageRules={owner} active={page==='library'} sidebarSlot={slot} onOpen={place=>setPage(place)}/></section>
        <section className="page page-ui page-rules" hidden={page!=='rules'}><RulesLibrary client={client} active={page==='rules'} focus={rulesFocus} sidebarSlot={slot} agents={(chatState?.agents??[]).map(a=>({id:a.id,name:a.name??tr('shell.agent'),department:a.department??null}))} onOpen={place=>setPage(place)}/></section>
        <section className="page page-personalities" hidden={page !== 'personalities'}><PersonalityLibrary client={client} active={page==='personalities'} sidebarSlot={slot} onOpenAgent={id=>{setAgentFocus(f=>({id,n:(f?.n??0)+1}));setPage('agents');}}/></section>
        <section className="page page-specialties" hidden={page !== 'specialties'}><SpecialtyLibrary client={client} active={page==='specialties'} sidebarSlot={slot} onOpenAgent={id=>{setAgentFocus(f=>({id,n:(f?.n??0)+1}));setPage('agents');}} onOpenConnections={()=>setPage('mcp')}/></section>
        <section className="page page-skills mem-desk" hidden={page !== 'skills'}><SkillsSection client={client} active={page === 'skills'} slot={slot} onOpenAgents={()=>setPage('agents')}/></section>
        <section className="page page-ui mem-desk" hidden={page !== 'terminal'}><TerminalSection client={client} active={page === 'terminal'} slot={slot} onOpenTerminal={openTerminal}/></section>
      </>}
      <section className="page page-ui" hidden={page!=='code'||!!chat}><p role="status" className="fine-print">{tr('shell.selectCodeInTheBottom')}</p></section>
      <section className="page page-browser" hidden={page!=='browser'}><BrowserWorkspace openRequest={browserOpen} client={client} active={page==='browser'} onPageRequest={pageRequest} chatOpen={browserChat} onToggleChat={()=>setBrowserChat(v=>!v)} onActiveTab={setBrowserTab} ownerName={(displayName(user)||'').split(' ')[0]||undefined} onSettings={()=>openSettings('browser')}/></section>
      {pageTask&&<Sheet title={tr('shell.addTask')} onClose={()=>setPageTask(null)} actions={<><button type="button" onClick={()=>setPageTask(null)}>{tr('shell.cancel')}</button><button type="button" className="primary" disabled={!pageTask.title.trim()} onClick={()=>void addPageTask()}>{tr('shell.addToBoard')}</button></>}><form className="browser-start-form" onSubmit={e=>{e.preventDefault();void addPageTask();}}><label>{tr('shell.title')}<input autoFocus value={pageTask.title} maxLength={120} onChange={e=>setPageTask(t=>t&&({...t,title:e.target.value}))}/></label><p className="settings-page-desc">{tr('shell.from')} {pageTask.request.title||bareAddress(pageTask.request.url)}{tr('shell.itGoesToTheFirst')}</p><button type="submit" hidden/></form></Sheet>}
      {pageWatch&&client&&<ScheduleTaskSheet client={client} agents={chatState?.agents??[]} projects={chatState?.projects??[]} models={chatState?.models??[]} initialInstructions={pageWatch.selection?tr('shell.watchPageSelection', { address: bareAddress(pageWatch.url), title: pageWatch.title, selection: pageWatch.selection.slice(0,300) }):tr('shell.watchPage', { address: bareAddress(pageWatch.url), title: pageWatch.title })} onClose={made=>{setPageWatch(null);if(made)setPageToast({id:Date.now(),text:tr('shell.watchingThisPage'),undo:false});}}/>}
      <QuietNotice toast={pageToast} onUndo={()=>setPageToast(null)} onDone={id=>setPageToast(t=>t?.id===id?null:t)}/>
      <section className="page page-store" hidden={page!=='store'}><StoreWorkspace client={client} active={page==='store'} sidebarSlot={slot} onOpenAgent={id=>{setAgentFocus(f=>({id,n:(f?.n??0)+1}));setPage('agents');}} onOpenAgents={()=>setPage('agents')} onOpenCard={(boardId,cardId)=>{setPage('board');if(boardId)void board?.reveal(boardId,cardId);}} request={storeRequest} canBrowser={browser.available&&owner} canCode={nativeEditor&&owner} codeMissing={codeMissing&&owner} onOpenApp={id=>{if(id==='browser')setPage('browser');else if(id==='code')void (nativeEditor?openCode():openCodeInStore());else if(id==='terminal')openTerminal();else if(id==='genvr')void openGenvr();else if(id==='channels')openSettings('channels');else if(id==='security')setPage('security');else setPage(id);}} onAccounts={()=>openSettings('accounts')} footerItem={owner?id=>footerToolItem(footerPrefsNow,id,x=>footer.toggle(x)):undefined} onPermissions={()=>{if(user.role!=='owner'){setPage('agents');return;}setApprovalsPlace(r=>({place:'perms',n:(r?.n??0)+1}));setPage('approvals');}}/></section>
      {user.role==='owner'&&<section className="page page-trading" hidden={page!=='trading'}><StoreTradingView client={client} active={page==='trading'} sidebarSlot={slot} onBack={openMyApps} onOpenStore={()=>{setStoreRequest(r=>({updates:false,item:'store:trading',n:(r?.n??0)+1}));setPage('store');}} onPermissions={()=>{setApprovalsPlace(r=>({place:'perms',n:(r?.n??0)+1}));setPage('approvals');}}/></section>}
      {user.role==='owner'&&mode==='live'&&<section className="page page-vault" hidden={page!=='vault'}><VaultSection client={client} active={page==='vault'} sidebarSlot={slot} onOpenSettings={()=>openSettings('vault')} onAttention={setVaultAttention}/></section>}
      {user.role==='owner'&&(mounted('content-planner')||!!plannerRequest)&&<section className="page page-content-planner" hidden={page!=='content-planner'} aria-label={tr('footer.contentPlanner')}><StoreContentPlannerView client={client} active={page==='content-planner'} sidebarSlot={slot} request={plannerRequest} onOpenPlanner={()=>setPage('content-planner')} onOpenWeb={browser.available?url=>{setBrowserOpen(r=>({url,n:(r?.n??0)+1}));setPage('browser');}:undefined} onBack={openMyApps} onOpenStore={()=>{setStoreRequest(r=>({updates:false,item:'store:content-planner',n:(r?.n??0)+1}));setPage('store');}}/></section>}
      {user.role==='owner'&&<section className="page page-marketing" hidden={page!=='marketing'}><MarketingWorkspace client={client} active={page==='marketing'} onBack={openMyApps}/></section>}
      {user.role==='owner'&&<section className="page page-security" hidden={page!=='security'}><SecurityWorkspace client={client} active={page==='security'} sidebarSlot={slot} onBack={openMyApps} onInstall={()=>{setStoreRequest(r=>({updates:false,item:'waf-security',n:(r?.n??0)+1}));setPage('store');}}/></section>}
      {user.role==='owner'&&mode==='live'&&<section className="page page-inbox" hidden={page!=='inbox'}><InboxSection client={client} active={page==='inbox'} sidebarSlot={slot} focus={inboxFocus} onOpenChat={id=>{void chat?.open(id);setPage('chat');}} onOpenOrbit={()=>setPage('orbit')} onOpenComputers={()=>setPage('computers')} onUnread={setInboxUnread}/></section>}
      {user.role==='owner'&&mode==='live'&&<section className="page page-orbit" hidden={page!=='orbit'}><OrbitSection client={client} active={page==='orbit'} sidebarSlot={slot} focus={orbitFocus} onMessage={linkId=>openInbox({target:{linkId}})} onOpenChat={id=>{void chat?.open(id);setPage('chat');}} onOpenComputers={()=>setPage('computers')} onSettings={()=>openSettings('computers')} onWaiting={setOrbitWaiting}/></section>}
      {user.role==='owner'&&mode==='live'&&<section className="page page-computers" hidden={page!=='computers'}><ComputersSection client={client} active={page==='computers'} sidebarSlot={slot} onMessage={deviceId=>openInbox({target:{deviceId}})} onOpenChat={id=>{void chat?.open(id);setPage('chat');}} onApprovals={()=>setPage('approvals')} onSettings={()=>openSettings('computers')} onAccount={()=>openSettings('account')} onUpdates={()=>openSettings('about')}/></section>}
      <section className="page page-genvr" hidden={page !== 'genvr'}>{genvrOpened&&<GenVRPage key={user.id} client={client} active={page === 'genvr'} sidebarSlot={slot} request={genvrRequest} onWorldChat={(id,wallpaper)=>{setWorldChat(id);setWallpaperBeside(!!wallpaper);}} installed={genvrInstalled} onWallpaperStep={wallpaperStep} wallpapers={wallpapersRequest} onLiveDraft={(id,prompt)=>{liveDraft.current={id,prompt};setWorldChatShown(true)}} onVoiceSettings={()=>{requestNewVoice();openSettings('voice');}} onDownloads={()=>openPlace('downloads')} onSendFilm={film=>{askPlanner({film});/* Without the app there is no sheet to show: its page says how to add it, and the film waits there. */if(!apps.has('app:content-planner'))setPage('content-planner');}} onAgentChat={id=>{const own=chat?.getSnapshot().conversations.find(c=>c.agentId===id&&!c.projectId);if(own)void chat?.open(own.id);else{chat?.newChatIn('');chat?.selectAgent(id);}setPage('chat');}} onOpenChat={id=>{void (async()=>{await chat?.loadProjects();await chat?.refreshList();await chat?.open(id);})();setPage('chat');}}/>}</section>
      {page === 'settings' && <section className="page page-settings"><AppSettings onOpenDeviceChat={id=>{void chat?.open(id);setPage('chat');}} key={settingsVisit} mcpOpenId={mcpOpen} onOpenChannelsStore={()=>{setStoreRequest(r=>({updates:false,item:'store:agent-connect',n:(r?.n??0)+1}));setPage('store');}} onOpenStore={local=>openStore(false,local)} onOpenTerminal={openTerminal} initialTab={settingsTab} initialMemoryPane={memoryPane} sidebarSlot={slot} active signedIn client={client} preference={appearance.preference} onTheme={appearance.setPreference} onAccount={() => openSettings('account')} onAgents={() => setPage('agents')} onOpenMemory={() => setPage('memory')} onOpenChat={() => setPage('chat')} onOpenApps={openMyApps} onOpenTool={tool => setPage(tool)} onOpenGenvr={()=>void openGenvr()} onOpenVault={owner&&mode==='live'?()=>setPage('vault'):undefined} onApprovals={() => setPage('approvals')} onBoard={() => setPage('board')} onAgent={id => { setAgentFocus(f => ({ id, n: (f?.n ?? 0) + 1 })); setPage('agents'); }} browserApp={browser.available} browserAgentFocus={browserRulesFor}/></section>}
      </>}
    </main>
    {!phone&&<ShellFooter controller={footer} settingsCurrent={page==='settings'} settingsAlert={backupFailed?tr('shell.theLastBackupFailed'):securityNeeds?tr('security-status.stateNeedsYou'):undefined} onSettings={()=>backupFailed?openSettings('backups'):securityNeeds?openSettings('status'):setPage('settings')} onCustomize={()=>openSettings('general')} onMyApps={openMyApps}
      status={mode === 'mock' ? <span className="status-item"><span className={`status-dot ${mode}`} aria-hidden="true"/>{tr('shell.offlinePracticeFictionalData')}</span> : null}
      light={mode === 'mock' ? undefined : <FooterStatusLight connected={<span className="status-item footer-light-row" role="status"><span className={`status-dot ${mode}`} aria-hidden="true"/><span>{tr('shell.connectedThisInstallation')}</span></span>}>
        {company && <CompanyFooterStatus company={company}/>}{mode === 'live' && user.role !== 'guest' && <MindReachFooter client={client} onOpen={() => openSettings('permissions')}/>}{owner && mode === 'live' && <FooterHelperPill client={client} onOpen={() => { setMemoryFocus(f => ({ helper: true, n: (f?.n ?? 0) + 1 })); setPage('memory'); }}/>}{owner && mode === 'live' && <ComputersFooterStatus onOpen={() => setPage('computers')}/>}{owner && mode === 'live' && <FooterOnline client={client} onOpenDatabase={() => openSettings('database')}/>}{owner && mode === 'live' && <DownloadsFooterStatus rows={footerDownloads} onOpen={openDownloads}/>}
      </FooterStatusLight>}
      extra={<>{owner && mode === 'live' && <DownloadsFooterStatus compact rows={footerDownloads} onOpen={openDownloads}/>}{noticesOn && <NoticeBell client={client}/>}{owner && mode === 'live' && <JoinBring client={client}/>}</>}
      moreExtra={isDeveloperBuild(client) ? [{ label: tr('shell.leaveToFixture'), icon: 'undo', run: () => client.selectMode('fixture') }] : undefined}
      onCommands={() => setPalette(true)}
      entries={footerEntries}/>}
    {owner && mode === 'live' && !phone && <NewPhoneNotice client={client} onSettings={() => openSettings('phone')}/>}
    {/* NOTIFY-01: a new computer asking to join is a side card now (Allow / Don't allow); the same-setup request keeps its notice. */}
    {ACCOUNT_MOVE && owner && mode === 'live' && !phone && page !== 'computers' && <ComputerJoinNotice client={client} enabled={owner && mode === 'live'} onOpen={() => setPage('computers')} sameSetupOnly/>}
    {/* ACCOUNT-ONLINE-01: the Girru password is required (FR2a, NC1 · 3). */}
    {/* Owner, 2026-12-18: the Girru password is asked only for moving work between computers (off); it stays in Settings › Account. */}
    {ACCOUNT_MOVE && owner && mode === 'live' && !phone && <PasswordGate client={client} enabled={owner && mode === 'live'}/>}
    {noticesOn && <NoticeCards client={client} onOpen={openPlace} onSettings={()=>openSettings('general')}/>}
    {noticesOn && <NoticeCenter client={client} onOpen={openPlace} onSettings={()=>openSettings('general')}/>}
    <CommandPalette open={palette} commands={commands} onClose={() => setPalette(false)}
      search={chat && search && user.role !== 'guest' ? { controller: search.palette, onOpen: (id, messageId) => { void chat.openAt(id, messageId); setPage('chat'); } } : undefined}
      memory={paletteMemory && !phone && user.role !== 'guest' ? { controller: paletteMemory, onOpen: h => { setMemoryFocus(f => ({ drawerId: h.drawerId, memoryId: h.id, n: (f?.n ?? 0) + 1 })); setPage('memory'); }, onShowAll: q => { setMemoryFocus(f => ({ query: q, n: (f?.n ?? 0) + 1 })); setPage('memory'); } } : undefined}/>
    {connect && <ConnectSheet onClose={() => setConnect(false)}/>}
    {reporting && <ProblemReportSheet client={client} page={page} onClose={() => setReporting(false)}/>}
    {/* The phone's bar at the bottom (it replaces the app's own tab bar): Chat, Approvals, Board, Agents. Settings stays in the chat drawer. */}
    {phone&&iosBar&&page!=='chat'&&<nav className="phone-tabbar" aria-label={tr('shell.sections')}>{(['chat','approvals','board','agents'] as const).filter(id=>id!=='approvals'||user.role!=='guest').map(id=><button key={id} type="button" aria-current={page===id?'page':undefined} aria-label={footerSections[id].label} title={footerSections[id].label} onClick={()=>{setPage(id);setRail(false);}}><UiIcon name={footerSections[id].icon} size={22}/><span>{footerSections[id].label}</span>{id==='approvals'&&approvalsWaiting>0&&<span className="footer-sections-dot" aria-hidden="true"/>}</button>)}</nav>}
  </div></ComputerDevicesProvider></CompanyClient.Provider></AgentFacesProvider></LanguageScope>;
}

const noopSubscribe = () => () => {};
const nullSnapshot = () => undefined;
