import { CompanyProblemCard, CompanyWaitCard } from './CompanyChat';
import { CompanyMark, companyModel, companyParts } from './company-marks';
import { PROVIDER_CODES, type ProviderCode } from './providers-contract.js';
import { CODING_APPS, ProviderMark } from './providers';
import { ReadOnlyLine, useCompanyHere } from './TeamCompany';
import {ComputerTaskRequest} from './ComputerTaskRequest';
import { AgentFace } from './AgentFace';
import { GenVRChatPlace } from './GenVRChatPlace';
import {ComputerExecutionBadge} from './ComputerDevices';
import { ChatVoice } from './ChatVoice';
import { VoiceBubble, VoiceRecordButton } from './VoiceNote';
import { useVoiceReplyStatus } from './voice-reply-status';
import { useOutsideProjects } from './outside-projects';
import {CodeChatResize} from './CodeChatResize';
import { DepartmentBadge } from './DepartmentBadge';
import { MeetingPanels } from './MeetingPanels';
import { MeetingPeople, undoAttendance } from './MeetingPeople';
import { Meetings } from './Meetings';
import { chatPlace } from './chat-place';
import { meetingSummaryText } from './meeting-summary';
import type { MeetingRecord } from './meetings-contract.js';
import { AgentFaceCard } from './AgentFaceCard';
import { ChatDetails, DetailsRail } from './ChatDetails';
import { ChatReadBy } from './ChatReadBy';
import { isPhoneShell } from './phone-terminal-keys';
import { PhoneMeetingBar } from './Meetings';
import type { PanelPart } from './ChatDetails';
import { reviewDiff } from './edit-review';
import { ChatAudio } from './ChatAudio';
import { ChatGif } from './ChatGif';
import { ChatTasksPanel, OpenCardContext, StepCard, sessionTasks, tasksOfTurns, type ChatRunningRow, type TaskView } from './ChatTasks';
import { ApprovalCard, useApprovalDock, ChangesLine, ChoiceCard, StoreCards, PlannerPosts, VoiceSetupCard, DelegationCard, MadeFiles, madeFiles, MomentsContext, replyFiles, NoticeCard, SessionsCard, StartedByLine, SteerLine, TitleFaces, chatPeople, redoTarget, FolderRefused, folderOfAsk, familyOf, familyAsks } from './ChatMoments';
import { ScheduleSheet } from './ScheduleSheet';
import { KeysSheet, ModeButton, ModelButton, PlusButton, ProjectChip, ProjectSheet, SlashList, WhoButton, slashMatches } from './ChatComposerControls';
import { modelDisplayName } from './model-names';
import {ChatAddons} from './ChatAddons';
import {DocumentEditor} from './DocumentEditor';
import { RecoveryApprovals } from './RecoveryApprovals';
import { speakable } from './ChatAvatar';
import {CodingSessions} from './CodingSessions';
import { Fragment, createContext, useCallback, useContext, useEffect, useMemo, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { isNarrowWindow, useOnNarrowWindow } from './window-size';
import { mentionList, splitTags } from './mention-suggest';
import { departmentIcon, departmentName } from './agent-look';
import { createPortal } from 'react-dom';
import type { KeyboardEvent, ReactNode } from 'react';
import type { ConversationsController, ModelOption } from './conversations';
import { splitAttached } from './conversations';
import { AgentPanel } from './AgentPanel';
import { ChangesPane, FilesPane } from './ProjectPanes';
import { PanesController } from './panes';
import { ChatOrb } from './ChatOrb';
import { EmberBackdrop } from './EmberBackdrop';
import { orbStateOf } from './chat-orb';
import { TerminalPrefsController, TerminalTabs } from './terminal';
import { TerminalPane } from './TerminalPane';
import { MicController } from './mic';
import type { PaneName } from './panes';
import type { SessionClient } from './session';
import { Markdown, MarkdownActionsContext, terminalLine } from './markdown';
import { FileRefsContext, ReplyPathsContext } from './FileRef';
import { fileMenu, openFile as openInCodeFile } from './CodeOpen';
import { joinPath } from './code-open';
import { UiIcon } from './ui-icons';
import type { UiIconName } from './ui-icons';
import { approxTokens, duration, groupLabel, liveCalls, livePhase, planOf, splitWork, toolCount, toolView, turnChoice, turnStoreCards, turnPlannerPosts, turnStoreQuery, turnVoiceSetup, turnOutputs, turnOffer, turnProjectAsk, turnSessions, turnSuggestions, withoutPlan, workGroups, workSegments, type WorkItem } from './turns';
import type { CardSuggestion, ComputerOffer, ProjectAsk } from './turns';
import { ComputerOfferCard } from './ComputerOfferCard';
import { ProjectProposalCard } from './ProjectProposalCard';
import { ChatMemoryQuestions } from './ChatMemoryQuestions';
import { ChatCardsController, activityLine, cardDraftFrom } from './chat-board';
import type { ChatCard, ChatProgress } from './chat-board';
import type { Priority } from './board';
import { ChatMemoryController, messageRef, proposalsByRun, rememberDraft, MAX_REMEMBER } from './chat-memory';
import type { ChatMemory, RememberDrawer, RememberType } from './chat-memory';
import { drawerLabel } from './MemoryViews';
import { ChatRecallController } from './chat-recall';
import { PDF_BYTES, PDF_UNREADABLE, readPdf } from './doc-index';
import { ContextCard, HandoffCard, RecallChip, RecallPanel, SpeedDetails } from './ChatRecall';
import { MemoryMoveController } from './memory-move';
import { MoveDialog } from './MemoryDialogs';
import { exportConversation, exportNote } from './chat-export';
import { ContextMenu, IconButton, Notice, Sheet, useMenu } from './desktop-ui';
import { avatarChanged } from './AvatarFace';
import { avatarApplied } from './avatar-applied';
import type { MenuItem } from './desktop-ui';
import { ContinueElsewhere, openChatWindow } from './chat-actions';
import { secretLabel, splitSecrets } from './chat-secrets';
import { SavedKeys } from './SavedKeys';
import { useStoreP8 } from './store-switches';
import { ChatRunNotes } from './RunNotes';
import type { Part, ToolCall, ToolKind, Turn } from './turns';
import { tr, trn, dateLocale } from './i18n';

/** Pixels from the bottom within which the thread keeps following new text. */
export const FOLLOW_PX = 80;
/** How long a message opened from search stays highlighted. */
export const HIGHLIGHT_MS = 2400;
/** A busy turn with no new output for this long shows the working row. */
export const QUIET_MS = 1500;
/** In a long live step only the newest tool rows stay open; older ones fold. */
export const LIVE_ROWS = 4;


/**
 * The chat page: a reading column (the user's messages right-aligned in a
 * quiet bubble that stays pinned while its answer scrolls; the agent's work
 * as one-line rows; its answer as plain prose) and a docked composer. A
 * finished turn folds its work into "Worked for …". Behaviour lives in
 * ConversationsController; this file is layout and local view state only.
 */
/** The server's automatic message after an approval is decided (CONTINUE_MESSAGE): shown as a quiet line, not as the owner's words. */
const APPROVAL_CONTINUE = 'I decided the waiting approval. Continue the task with its result.';

/**
 * CHAT-AUTO-LINE-01 (board CH15): a turn Girru started by itself (automatic continuation, a finished session or a
 * finished board card waking this chat) is one quiet centred line, never a bubble that looks like the owner wrote it.
 * Hover shows the full text the agent got.
 */
export function autoLineText(content: string): string {
  if (content.startsWith('The session with id')) return tr('chat-view.autoSessionEnded');
  if (content.startsWith('The board card with id')) return tr('chat-view.autoCardEnded');
  return tr('chat-view.autoContinued');
}
function AutoLine({ turn }: { turn: Turn }) {
  const icon: UiIconName = turn.content.startsWith('The board card with id') || turn.content.startsWith('The session with id') ? 'check' : 'refresh';
  return <p className="moment-line auto-line" data-message-id={turn.key} title={turn.content}><UiIcon name={icon} size={12}/>{autoLineText(turn.content)}</p>;
}

/** The chat beside a world: from the first width on it has room for the panel's icons, from the second for the panel itself (320px). */
const SIDE_CHAT_ICONS = 580, SIDE_CHAT_PANEL = 760;
/** The chat beside an open GenVR place: the place's own Girru chat, its name tagged in the heading. */
/** The chat beside a place: its tag, and (when the place has its own way to begin) the words and choices of the empty chat. */
export type WorldSide = { label: string; icon?: UiIconName; title?: string; text?: string; starters?: { icon: UiIconName; label: string; note: string; send: string }[] };
export type BrowserSide = { pageTitle: string; attach: boolean; onAttach: (on: boolean) => void; readPage: () => Promise<{ name: string; text: string } | null>; onClose: () => void; onNewChat: () => void };
/** Clears what is typed on the shell's line first (Ctrl+U; Esc in PowerShell). */
const SIGN_IN_CLEAR = typeof navigator !== 'undefined' && /win/i.test(navigator.platform) ? '\u001b' : '\u0015';
export function ChatView({ embeddedCode=false, browserSide, worldSide, onOpenCode, controller, mode, productName = 'Girru', client, onAddConnector, onOpenCard, onOpenMemory, onOpenMemoryPage, onOpenProjectMemory, onOpenProjectRules, onOpenAgentMemory, onOpenRuns, onChooseContext, onSetUpModel, onOpenVoiceSettings, onOpenAvatarSettings, onOpenApprovals, onOpenMemoryQuestion, onMemoryDecided, onOpenAgent, onOpenRules, onOpenStoreItem, onSearchStore, onOpenPlannerPost, girruBrowser, terminalRequest = 0, boardRequest = 0, placeRequest = 0, active = true, titleSlot = null }: { embeddedCode?:boolean; browserSide?: BrowserSide; worldSide?: WorldSide; onOpenCode?:(folder:string,file?:string)=>void; titleSlot?: HTMLElement | null; placeRequest?: number; controller: ConversationsController; mode: 'live' | 'mock'; productName?: string; terminalRequest?: number; boardRequest?: number; client?: SessionClient; onChooseContext?:()=>void; onAddConnector?: () => void; onSetUpModel?: () => void; onOpenVoiceSettings?: () => void; /** AV12: Settings › Avatar. */ onOpenAvatarSettings?: () => void; onOpenApprovals?: () => void; /** NEEDS-ONE-01: Approvals › Memory questions at one item. */ onOpenMemoryQuestion?: (item: string) => void; onMemoryDecided?: () => void; onOpenAgent?: (agentId: string) => void; onOpenRules?: (agentId: string, category: string) => void; /** STORE-SUGGEST-01: open a Store item's page (owner only). */ onOpenStoreItem?: (id: string) => void; /** CHAT-STORE-01: the Store's search with these words (owner only). */ onSearchStore?: (query: string) => void; onOpenPlannerPost?: (id: string, edit?: boolean, signIn?: import('./content-planner-data').Browser) => void; /** Girru's own Browser is added. */ girruBrowser?: boolean; onOpenCard?: (boardId: string, cardId: string) => void; onOpenMemory?: (drawerId: string, memoryId: string) => void; onOpenMemoryPage?: () => void; /** CH18: Memory at this chat's project. */ onOpenProjectMemory?: (project: { id: string; slug: string }) => void; /** CH18: Library › Rules for this chat's project and agent. */ onOpenProjectRules?: (projectId: string | null, agentId: string | null) => void; /** CH18: an agent's page › Memory. */ onOpenAgentMemory?: (agentId: string) => void; /** CHAT-BG-01: Runs filtered to one chat. */ onOpenRuns?: (chat: { id: string; title: string }) => void; active?: boolean }) {
  const s = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const [meetingMeta, setMeetingMeta] = useState<MeetingRecord | null>(null);
  // Mohamed: New meeting lives in the chat's ⋯ menu; the meeting bar shows only while a meeting is on.
  const [meetingCreate, setMeetingCreate] = useState(0);
  const [meetingCall, setMeetingCall] = useState(false), [meetingStage, setMeetingStage] = useState<HTMLDivElement | null>(null);
  useEffect(() => { if (meetingCall) { setPane(null); setTermOpen(false); } }, [meetingCall]);
  const thread = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const [following, setFollowing] = useState(true);
  const [below, setBelow] = useState(false);
  const running = !!s.runId;
  const busy = running || s.starting;

  // Follow the newest output only while the reader is near the bottom.
  useLayoutEffect(() => {
    const el = thread.current;
    if (!el) return;
    if (following) el.scrollTop = el.scrollHeight;
    else setBelow(true);
  }, [s.turns]);
  // Opening another conversation starts at its end.
  useLayoutEffect(() => { const el = thread.current; if (el) el.scrollTop = el.scrollHeight; setFollowing(true); setBelow(false); }, [s.activeId, s.threadPhase === 'ready']);
  const onScroll = () => {
    const el = thread.current;
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < FOLLOW_PX;
    setFollowing(near);
    if (near) setBelow(false);
  };
  // CHAT-PRO-02 D: a search hit scrolls to its message and highlights it briefly.
  const [flash, setFlash] = useState<string | null>(null);
  useLayoutEffect(() => {
    const f = s.focus; const el = thread.current;
    if (!f || !el || s.threadPhase !== 'ready') return;
    controller.clearFocus();
    const target = [...el.querySelectorAll<HTMLElement>('[data-message-id]')].find(n => n.dataset.messageId === f.messageId);
    if (!target) return;
    // Scroll only the thread (never the page around it). A user message is sticky,
    // so its place in the thread is measured with the stickiness off.
    const sticky = target.style.position;
    target.style.position = 'static';
    const top = target.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
    target.style.position = sticky;
    el.scrollTop = Math.max(0, top - el.clientHeight / 3);
    setFollowing(false);
    setFlash(f.messageId);
  }, [s.focus, s.threadPhase]);
  useEffect(() => { if (!flash) return; const t = setTimeout(() => setFlash(null), HIGHLIGHT_MS); return () => clearTimeout(t); }, [flash]);
  const jump = () => { const el = thread.current; if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' }); setFollowing(true); setBelow(false); };

  // The composer grows with its text up to a cap.
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [s.draft]);
  useEffect(() => { input.current?.focus(); }, [s.activeId]);
  // CHAT-BUILD-01: a reply the server started by itself (after an approval) shows up when the window is back in front, or within 20 s.
  useEffect(() => {
    if (mode !== 'live' || !s.activeId) return;
    const refresh = () => { if (document.visibilityState === 'visible') void controller.refreshActive(); };
    const timer = setInterval(refresh, 20_000);
    window.addEventListener('focus', refresh);
    return () => { clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [controller, mode, s.activeId]);
  // Coming back to the chat from another page (an approval allowed in Approvals) picks up the continued reply at once.
  useEffect(() => { if (mode === 'live' && active && s.activeId) void controller.refreshActive(); }, [controller, mode, active, s.activeId]);

  // BR10: beside the Browser, "This page" goes with the message as an attached page (read only now, when sent).
  const submit = async () => {
    if (!s.draft.trim() && !s.attachments.length) return;
    setFollowing(true);
    if (browserSide?.attach) { const page = await browserSide.readPage().catch(() => null); if (page) controller.attach([page]); }
    void controller.send();
  };
  const picker = useRef<HTMLInputElement>(null);
  const [mic, setMic] = useState<MicController | null>(null);
  useEffect(() => {
    if (!client) return;
    const m = new MicController(client, text => { const d = controller.getSnapshot().draft; controller.edit(d.trim() ? `${d.replace(/\s+$/, '')} ${text}` : text); input.current?.focus(); });
    setMic(m); void m.check();
    return () => m.dispose();
  }, [client, controller]);
  const [longDraft,setLongDraft]=useState(false);
  const [attachmentPreview,setAttachmentPreview]=useState<string|null>(null);
  const [attachError, setAttachError] = useState<string | null>(null);
  const onFiles = async (list: FileList | null) => {
    if (!list?.length) return;
    try {
      // CHAT-GAPS-01: images go to a model that can see; other binary files are still refused.
      const pics=[...list].filter(f=>/^image\/(png|jpeg|gif|webp)$/.test(f.type));
      if(pics.length){const read=await Promise.all(pics.map(f=>new Promise<{name:string;type:string;data:string}>((ok,no)=>{const r=new FileReader();r.onload=()=>ok({name:f.name,type:f.type,data:String(r.result).replace(/^data:[^,]*,/,'')});r.onerror=()=>no(r.error);r.readAsDataURL(f);})));setAttachError(controller.attachImages(read));if(pics.length===list.length){if(picker.current)picker.current.value='';return;}}
      // KNOW-INDEX-01: a PDF is read with Girru's own reader (its text, pages marked); never guessed when it can't be read.
      const pdfs=[...list].filter(f=>!pics.includes(f)&&(f.type==='application/pdf'||/\.pdf$/i.test(f.name)));
      if([...list].some(f=>!pics.includes(f)&&!pdfs.includes(f)&&(/^(image|audio|video)\//.test(f.type)||/\.(zip|gz|png|jpe?g|gif|webp|mp4|mov|mp3|wav|svg)$/i.test(f.name)))){setAttachError(tr('chat-view.thisChatAttachesTextAndCode'));return;}
      if([...list].some(f=>!pdfs.includes(f)&&f.size>2_000_000)){setAttachError(tr('chat-view.chooseSmallerTextFiles'));return;}
      if(pdfs.some(f=>f.size>PDF_BYTES)){setAttachError(tr('chat-view.chooseASmallerPdf'));return;}
      const pdfErrors:string[]=[];
      const read = await Promise.all(pdfs.map(async f => { if(!client){pdfErrors.push(`${f.name}: PDFs need the desktop app.`);return null;} const r = await readPdf(client, f); if('text' in r)return { name: f.name, text: r.text }; pdfErrors.push(`${f.name}: ${PDF_UNREADABLE[r.reason] ?? PDF_UNREADABLE.unreadable}`); return null; }));
      const files = [...read.filter((x): x is { name: string; text: string } => !!x), ...await Promise.all([...list].filter(f=>!pics.includes(f)&&!pdfs.includes(f)).map(async f => ({ name: f.name, text: await f.text() })))];
      // CH3: the files that can be read are added; each one that cannot shows its reason in a red chip.
      const errors = [...pdfErrors, ...files.map(f => controller.attach([f])).filter((e): e is string => !!e)];
      setAttachError(errors.length ? errors.join(' · ') : null);
    } catch { setAttachError(tr('chat-view.theFileCouldNotBeRead')); }
    if (picker.current) picker.current.value = '';
  };
  // CHAT-PRO-02 I / CHAT-MENTION-01: "@" at the start of a word suggests agents, then departments
  // (a department's head answers); picking one fills in its name.
  const mention = /(^|\s)@([^\s@]{0,40})$/.exec(s.draft);
  // Esc closes the list until the draft changes.
  const [mentionOff, setMentionOff] = useState<string | null>(null);
  const mentionShown = mention && mentionOff !== s.draft ? mentionList(s.agents, mention[2]) : null;
  const suggestions = mentionShown?.rows ?? [];
  // CH13 (4/4): every agent and department name, so a sent "@Name" shows in the accent colour.
  const tagNames = [...s.agents.map(a => a.name), ...new Set(s.agents.map(a => a.department ? departmentName(a.department) : '').filter(Boolean))];
  const [pick, setPick] = useState(0);
  const choose = (name: string) => { if (!mention) return; controller.edit(`${s.draft.slice(0, s.draft.length - mention[2].length - 1)}@${name} `); setPick(0); input.current?.focus(); };
  // CHAT-BUILD-01 stage 3 (CH3): the composer's popovers, the chat's keys and "/" commands.
  const [popover, setPopover] = useState<'who' | 'model' | 'mode' | null>(null);
  // "Other model" on a company's card: the kept message goes out again with the model picked next.
  const resend = useRef(false);
  const otherModel = () => { resend.current = true; setPopover('model'); };
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [projectSheet, setProjectSheet] = useState<{ id: string | null; folder?: string } | null>(null);
  const slashQuery = /^\/[a-z]*$/.test(s.draft) ? s.draft : null;
  const slash = slashQuery ? slashMatches(slashQuery) : [];
  const runSlash = (c: string) => {
    controller.edit('');
    const last = [...s.turns].reverse().find(t => t.role === 'assistant' && t.status === 'complete');
    if (c === '/agent') setPopover('who');
    else if (c === '/model') setPopover('model');
    else if (c === '/export' && s.activeId) void controller.exportMarkdown(s.activeId);
    else if (c === '/remember' && last && canRemember) openRemember(last, last.content);
    else if (c === '/board' && owner && cardsCtl && s.activeId) openCardForm();
    // CH3: "/note" opens Details › Where we left off for editing (owner, an open chat with an agent to write it for).
    else if (c === '/note' && recallCtl && s.activeId && (convAgentId || s.agentId || s.agents[0]?.id)) { setPane('details'); setFocusPart(f => ({ id: 'memory', n: (f?.n ?? 0) + 1 })); setPick(0); void recallCtl.editHandoff(); return; }
    setPick(0); input.current?.focus();
  };
  useEffect(() => {
    if (!active) return;
    const key = (e: globalThis.KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      const hit = (fn: () => void) => { e.preventDefault(); fn(); };
      if (k === 'j' && !e.shiftKey) hit(() => setPopover(p => (p === 'who' ? null : 'who')));
      else if (k === 'm' && e.shiftKey) hit(() => setPopover(p => (p === 'model' ? null : 'model')));
      else if (k === 'p' && e.shiftKey) hit(() => setPopover(p => (p === 'mode' ? null : 'mode')));
      else if (k === 'u' && !e.shiftKey) hit(() => picker.current?.click());
      else if (k === 'e' && e.shiftKey) hit(() => setLongDraft(true));
      else if (k === '/') hit(() => setShortcutsOpen(v => !v));
      else if (k === 'n' && e.shiftKey && client?.getSnapshot().user?.role === 'owner') hit(() => setProjectSheet({ id: null }));
    };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, [active, client]);
  // CH3: hold ⌥Space to dictate; letting go turns the speech into text. The keys never type a space into the box.
  useEffect(() => {
    if (!active || !mic) return;
    const down = (e: globalThis.KeyboardEvent) => { if (e.code !== 'Space' || !e.altKey || e.metaKey || e.ctrlKey || e.isComposing || ['unknown', 'off'].includes(mic.getSnapshot().phase)) return; e.preventDefault(); if (!e.repeat) mic.hold(); };
    const up = (e: globalThis.KeyboardEvent) => { if (e.code === 'Space' || e.key === 'Alt') mic.release(); };
    const blur = () => mic.release();
    window.addEventListener('keydown', down, true); window.addEventListener('keyup', up, true); window.addEventListener('blur', blur);
    return () => { window.removeEventListener('keydown', down, true); window.removeEventListener('keyup', up, true); window.removeEventListener('blur', blur); mic.release(); };
  }, [active, mic]);
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (slash.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setPick(p => (p + (e.key === 'ArrowDown' ? 1 : slash.length - 1)) % slash.length); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); runSlash(slash[Math.min(pick, slash.length - 1)].c); return; }
    }
    if (mentionShown && e.key === 'Escape') { e.preventDefault(); setMentionOff(s.draft); return; }
    if (suggestions.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setPick(p => (p + (e.key === 'ArrowDown' ? 1 : suggestions.length - 1)) % suggestions.length); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); choose(suggestions[Math.min(pick, suggestions.length - 1)].name); return; }
    }
    // CHAT-BUILD-01 stage 5 (CH10): while the agent works, Enter steers it now; ⌥Enter waits until it finishes.
    if (e.key === 'Enter' && !e.shiftKey && running && !e.altKey && s.draft.trim()) { e.preventDefault(); if (!e.repeat) void controller.steer(); return; }
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (!e.repeat) submit(); return; }
    if (e.key === 'Escape' && running) { e.preventDefault(); void controller.stop(); return; }
    if (e.key === 'ArrowUp' && !s.draft) { const last = controller.recall(); if (last) { e.preventDefault(); controller.edit(last); } }
  };

  const lastUser = [...s.turns].reverse().find(t => t.role === 'user');
  // News Girru wrote is not an answer: a question above it stays open.
  const lastReplyAt = s.turns.length - 1 - Math.max(0, [...s.turns].reverse().findIndex(t => !isNews(t)));
  const agentName = s.agents.find(a => a.id === (meetingMeta ? s.replyAgent || s.agentId : s.agentId))?.name;
  const who = whoAnswers(s.model, s.models);
  const activeConv = s.conversations.find(c => c.id === s.activeId);
  // CHAT-LIVE-01 (LW1 §3): a short re-attach is silent; only 5 s without news shows a quiet "Catching up…".
  const [catchingUp, setCatchingUp] = useState(false);
  useEffect(() => { if (!s.reconnecting) { setCatchingUp(false); return; } const t = setTimeout(() => setCatchingUp(true), 5000); return () => clearTimeout(t); }, [s.reconnecting]);
  // CHAT-ORCH-01 (LW4): while a sub-session of this chat works, the list (their states) refreshes every 5 s; nothing when none works.
  const sessionsWorking = !!s.activeId && s.conversations.some(c => c.parentId === s.activeId && (c as { running?: boolean; waiting?: number }).running);
  // A session just started and not yet in the list also refreshes it (once it shows, sessionsWorking takes over).
  const lastReply = [...s.turns].reverse().find(t => t.role === 'assistant');
  const startedNow = !!lastReply && turnSessions(lastReply.parts).some(x => !s.conversations.some(c => c.id === x.id));
  useEffect(() => { if (!sessionsWorking && !startedNow) return; const t = setInterval(() => void controller.refreshList(), 5000); return () => clearInterval(t); }, [sessionsWorking, startedNow, controller]);
  // A chat started elsewhere (the phone, another computer) joins the list: when the window comes back, and every 10 s while the chat page shows.
  useEffect(() => {
    if (mode !== 'live' || !active) return;
    const now = () => { if (document.visibilityState === 'visible') void controller.refreshList(); };
    const t = setInterval(now, 10_000);
    window.addEventListener('focus', now); document.addEventListener('visibilitychange', now);
    return () => { clearInterval(t); window.removeEventListener('focus', now); document.removeEventListener('visibilitychange', now); };
  }, [mode, active, controller]);
  const convAgentId = activeConv?.agentId ?? null;
  const nameOf = (id: string | null | undefined) => (id ? s.agents.find(a => a.id === id)?.name : s.agents.find(a => a.primary)?.name) ?? tr('chat-view.mainAgent');
  const departmentOf = (id?: string | null) => (id ? s.agents.find(a => a.id === id) : s.agents.find(a => a.primary))?.department;
  const convAgentName = nameOf(convAgentId);
  const empty = s.turns.length === 0 && s.threadPhase !== 'loading';

  const project = controller.activeProject();
  // TEAM-ACCESS-01 (board ST2u screen 9): a company project shared with Read only can be read, not written in.
  const company = useCompanyHere();
  const readOnlyHere = !!project && company?.levels?.[project.id] === 'read';
  // CHAT-BUILD-01 stage 4 (CH8): the side panel opens on Details; hidden, it is a thin rail. The terminal is its own panel under the chat.
  // Phone boards P27/P5: inside the Girru phone app the details are a drawer from the right, closed at the start.
  const phone = isPhoneShell();
  // A narrow window starts with the panel closed and closes it when the window shrinks (window-size.ts);
  // opened there, it is a layer over the conversation (styles.css), so the conversation keeps its width.
  const [pane, setPane] = useState<PaneName | null>(phone || isNarrowWindow() ? null : 'details');
  useOnNarrowWindow(useCallback(() => setPane(null), []));
  // CHAT-TASKS-01: a task line opens the Tasks tab on its task; the sessions this chat started add theirs (D2).
  const [tasksFocus, setTasksFocus] = useState<{ id: string; n: number } | null>(null);
  const openTasks = (id?: string) => { setPane('tasks'); if (id) setTasksFocus(f => ({ id, n: (f?.n ?? 0) + 1 })); };
  const [childTasks, setChildTasks] = useState<TaskView[]>([]);
  const [codeExpanded,setCodeExpanded]=useState(false);
  const compact = embeddedCode || !!browserSide || !!worldSide;
  useEffect(()=>{if(compact)setPane(null);},[compact]);
  // Beside an open world: made wider, the chat shows its side panel like the Chat page, first as icons, then whole. Below that the title bar's button lays it over the chat.
  const besideWorld = !!worldSide && !browserSide, layout = useRef<HTMLDivElement>(null), [sideWide, setSideWide] = useState<'icons' | 'panel' | null>(null);
  useEffect(() => {
    const el = layout.current;
    if (!besideWorld || !el || typeof ResizeObserver === 'undefined') { setSideWide(null); return; }
    const watch = new ResizeObserver(() => setSideWide(el.clientWidth >= SIDE_CHAT_PANEL ? 'panel' : el.clientWidth >= SIDE_CHAT_ICONS ? 'icons' : null)); watch.observe(el);
    return () => watch.disconnect();
  }, [besideWorld]);
  useEffect(() => { if (besideWorld) setPane(p => sideWide === 'panel' ? p ?? 'details' : null); }, [besideWorld, sideWide]);
  const [focusPart, setFocusPart] = useState<{ id: PanelPart; n: number } | null>(null);
  const [termOpen, setTermOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [panes, setPanes] = useState<PanesController | null>(null);
  const [terminal, setTerminal] = useState<{ tabs: TerminalTabs; prefs: TerminalPrefsController } | null>(null);
  const [maximized, setMaximized] = useState(false);
  useEffect(() => { if (!client) return; const p = new PanesController(client); setPanes(p); const t = { tabs: new TerminalTabs(client), prefs: new TerminalPrefsController(client) }; setTerminal(t); return () => { p.dispose(); t.tabs.dispose(); t.prefs.dispose(); }; }, [client]);
  const owner = client?.getSnapshot().user?.role === 'owner';
  // The company from the Store behind the next reply (its card says why a reply did not come).
  const answering = controller.answeringModel(), companyOf = { id: companyParts(answering)?.company ?? null, name: companyModel(answering, s.models)?.name ?? tr('model-providers.theCompany') };
  /** Phone: the Vault was opened on the computer, and nothing was written in this chat since. */
  const companyReady = async () => {
    const id = s.activeId, last = s.turns.at(-1)?.runId;
    if (!client || !id || !companyOf.id) return false;
    const models = await client.request({ method: 'GET', path: '/api/models' } as never), list = (models.body as { models?: readonly ModelOption[] } | null)?.models;
    if (models.status !== 200 || !list?.some(m => m.company === companyOf.id && m.companyState === 'ready')) return false;
    const saved = await client.request({ method: 'GET', path: `/api/chat/conversations/${id}/messages?limit=1` } as never), messages = (saved.body as { messages?: readonly { runId: string | null }[] } | null)?.messages;
    return saved.status === 200 && messages?.at(-1)?.runId === last;
  };
  // REPO-TRUST-01 (board R1 · R2): the first chat in a project Girru found to be someone else's says so once.
  const trust = useOutsideProjects(owner ? client : null);
  // Shown only while the verdict is Girru's own: either answer is the owner's choice (kept on the server), so it never comes back.
  const outsideNotice = (() => {
    const v = project ? trust?.verdict(project.id) : null;
    if (!project || !v?.outside || v.source !== 'auto') return null;
    return { project, remote: v.remote };
  })();
  const p8 = useStoreP8(client);
  useEffect(()=>{if(terminalRequest>0&&owner)setTermOpen(true);},[terminalRequest,owner]);
  // The phone app opens the terminal with #terminal (after its own fingerprint check): full size, then the hash is dropped.
  useEffect(()=>{
    if(typeof window==='undefined'||!(window as {girruShell?:unknown}).girruShell)return;
    const open=()=>{if(window.location.hash!=='#terminal'||!owner)return;setTermOpen(true);setMaximized(true);history.replaceState(null,'',window.location.pathname+window.location.search);};
    open();window.addEventListener('hashchange',open);return()=>window.removeEventListener('hashchange',open);
  },[owner]);
  // CH1/CH8c: the side panel on one of its parts (the faces open Team, the title bar's project name opens Place).
  const openPart = (id: PanelPart) => { setPane('details'); setFocusPart(f => ({ id, n: (f?.n ?? 0) + 1 })); };
  useEffect(() => { if (placeRequest > 0) openPart('place'); }, [placeRequest]);
  // CH3 ⇧⌘Z: the changes cards on screen register here, so the key redoes the newest undone one.
  const changeCards = useRef(new Map<string, { undone: boolean; redo: () => void }>()).current;
  // In a meeting ⌥⌘I shows its People panel; ⇧⌘M starts a meeting (owner, desktop chat).
  const meetingOn = useRef(false), meetingAllowed = useRef(false);
  useEffect(() => { meetingOn.current = !!meetingMeta && meetingMeta.state !== 'completed'; if (!meetingMeta) setPane(p => p === 'people' ? 'details' : p); }, [meetingMeta]);
  // ⌥⌘I hides or shows the side panel, ⌃` the terminal, ⌘. stops everything in this chat.
  useEffect(() => {
    if (!active) return;
    const key = (e: globalThis.KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.altKey && e.code === 'KeyT') { e.preventDefault(); setPane(p => (p === 'tasks' ? null : 'tasks')); }
      else if (e.metaKey && e.altKey && e.code === 'KeyI') { e.preventDefault(); const own = meetingOn.current ? 'people' : 'details'; setPane(p => (p === own ? null : own)); }
      else if (e.metaKey && e.shiftKey && !e.altKey && e.code === 'KeyM' && meetingAllowed.current) { e.preventDefault(); setMeetingCreate(n => n + 1); }
      // A narrow window shows the side panel over the chat: Esc closes it from anywhere (menus and sheets close first).
      else if (e.key === 'Escape' && !e.defaultPrevented && window.innerWidth <= 1100 && !document.querySelector('[role="dialog"], .dk-menu')) setPane(p => (p ? null : p));
      else if (e.ctrlKey && e.shiftKey && !e.metaKey && e.code === 'Backquote' && terminal && client?.getSnapshot().user?.role === 'owner') { e.preventDefault(); setTermOpen(true); terminal.tabs.add(); }
      else if (e.ctrlKey && !e.metaKey && e.code === 'Backquote' && terminal && client?.getSnapshot().user?.role === 'owner') { e.preventDefault(); setTermOpen(v => !v); }
      else if ((e.metaKey || e.ctrlKey) && e.key === '.' && controller.getSnapshot().activeId) { e.preventDefault(); void controller.stopAll(); }
      // ⌥⌘N (Ctrl+Alt+N): a new chat in this chat's project, like the sidebar's "New chat here" (⌥ changes e.key on a Mac, so the key's code is read).
      else if ((e.metaKey || e.ctrlKey) && e.altKey && !e.shiftKey && e.code === 'KeyN') { e.preventDefault(); const snap = controller.getSnapshot(); controller.newChatIn(snap.conversations.find(c => c.id === snap.activeId)?.projectId ?? snap.projectFilter ?? ''); input.current?.focus(); }
      else chatKeys(e);
    };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, [active, terminal, client, controller]);
  // CH1: keys for the open chat — ⌘P pin, ⇧⌘S export, ⌘⌫ archive, ⌥⌘⌫ delete (asks), ⇧⌘C copy the last reply.
  const chatKeys = (e: globalThis.KeyboardEvent) => {
    const snap = controller.getSnapshot(), id = snap.activeId, conv = snap.conversations.find(c => c.id === id);
    if (!id || !conv || !(e.metaKey || e.ctrlKey)) return;
    const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));
    const k = e.key.toLowerCase(), hit = (fn: () => void) => { e.preventDefault(); fn(); };
    if (k === 'p' && !e.shiftKey && !e.altKey) hit(() => void controller.pin(id, !conv.pinned));
    else if (k === 's' && e.shiftKey && !e.altKey) hit(() => setExportKey(Date.now()));
    else if (k === 'backspace' && !typing) hit(() => (e.altKey ? setChatSheet('delete') : void controller.archive(id, !conv.archived)));
    // ⇧⌘Z (Ctrl+Shift+Z) redoes the newest undone file change; in a text box it stays the system's redo, and with nothing undone it does nothing.
    else if (k === 'z' && e.shiftKey && !e.altKey && !typing) { const target = redoTarget(snap.turns, changeCards); if (target) hit(() => changeCards.get(target)?.redo()); }
    else if (k === 'c' && e.shiftKey && !e.altKey) {
      const last = [...snap.turns].reverse().find(t => t.role === 'assistant' && t.content);
      if (last && navigator.clipboard) hit(() => void navigator.clipboard.writeText(last.content).catch(() => undefined));
    }
  };
  const [keysOpen, setKeysOpen] = useState<string | null>(null);
  // CHAT-PRO-02 I step 2: board cards made from this conversation.
  const [cardsCtl, setCardsCtl] = useState<ChatCardsController | null>(null);
  useEffect(() => { if (!client) return; const c = new ChatCardsController(client); setCardsCtl(c); return () => c.dispose(); }, [client]);
  useEffect(() => { cardsCtl?.setConversation(s.activeId); }, [cardsCtl, s.activeId]);
  // A reply that ends may have moved the work on; read the cards again.
  const wasRunning = useRef(false);
  // CHAT-PRO-02 E: memories from this conversation ("Remember this", agent proposals).
  const [memCtl, setMemCtl] = useState<ChatMemoryController | null>(null);
  useEffect(() => { if (!client) return; const m = new ChatMemoryController(client); setMemCtl(m); return () => m.dispose(); }, [client]);
  useEffect(() => { memCtl?.setConversation(s.activeId); setRemember(null); }, [memCtl, s.activeId]);
  // A memory decided elsewhere (Memory › Review, Approvals, another window) shows here when the chat is seen again.
  useEffect(() => { if (active) void memCtl?.refresh(); }, [active, memCtl]);
  useEffect(() => {
    if (!memCtl || typeof document === 'undefined') return;
    const again = () => { if (document.visibilityState === 'visible' && active) void memCtl.refresh(); };
    document.addEventListener('visibilitychange', again); window.addEventListener('focus', again);
    return () => { document.removeEventListener('visibilitychange', again); window.removeEventListener('focus', again); };
  }, [memCtl, active]);
  const mem = useSyncExternalStore(memCtl ? memCtl.subscribe : noopSubscribe, memCtl ? memCtl.getSnapshot : nullSnapshot, memCtl ? memCtl.getSnapshot : nullSnapshot);
  // MEM-UI-01 (board M5): what each reply remembered, and the conversation's handoff.
  const [recallCtl, setRecallCtl] = useState<ChatRecallController | null>(null);
  useEffect(() => { if (!client || !owner) return; const r = new ChatRecallController(client); setRecallCtl(r); return () => r.dispose(); }, [client, owner]);
  useEffect(() => { recallCtl?.setConversation(s.activeId); }, [recallCtl, s.activeId]);
  // Board M15 → M13: a reply's "Wrong place" opens the move dialog; the reply then shows "moved".
  const [moveCtl, setMoveCtl] = useState<MemoryMoveController | null>(null);
  useEffect(() => { if (!client || !owner || !recallCtl) return; const m = new MemoryMoveController(client, (id, drawer) => recallCtl.moved(id, drawer)); setMoveCtl(m); return () => m.dispose(); }, [client, owner, recallCtl]);
  const [remember, setRemember] = useState<RememberSeed | null>(null);
  const canRemember = owner && !!memCtl && !!s.activeId;
  const openRemember = (t: Turn, text: string) => { const ref = messageRef(t); if (ref) setRemember({ ref, text: rememberDraft(text), key: Date.now() }); };
  // ⌘⇧R / Ctrl+Shift+R: Remember this — the last reply (or the last message) of the open chat (board M28).
  useEffect(() => {
    if (!active || !canRemember) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || !e.shiftKey || e.key.toLowerCase() !== 'r') return;
      const last = [...s.turns].reverse().find(t => messageRef(t) && t.content.trim());
      if (!last) return;
      e.preventDefault(); openRemember(last, last.content);
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, [active, canRemember, s.turns]);
  const byRun = proposalsByRun(mem?.memories ?? [], s.turns);
  // NEEDS-ONE-01: memory questions from this chat; the ones a reply already shows with Accept / Reject are left out.
  const shownInline = new Set([...byRun.values()].flat().map(m => m.proposalId).filter((id): id is string => !!id && !!mem?.reviews[id]));
  const [repliesEnded, setRepliesEnded] = useState(0);
  useEffect(() => { if (wasRunning.current && !running) { void cardsCtl?.refresh(); void memCtl?.refresh(); setRepliesEnded(n => n + 1); } wasRunning.current = running; }, [running, cardsCtl, memCtl]);
  const [cardForm, setCardForm] = useState<CardFormSeed | null>(null);
  const openCardForm = (seed?: CardSuggestion) => {
    const draft = cardDraftFrom(s.turns, activeConv?.title ?? null);
    const ids = (seed?.agents ?? []).map(n => s.agents.find(a => a.name.toLowerCase() === n.toLowerCase() || a.id === n)?.id).filter((x): x is string => !!x);
    setCardForm({ title: seed?.title ?? draft.title, description: seed ? [seed.description, draft.description].filter(Boolean).join('\n\n') : draft.description, agents: ids, priority: seed?.priority ?? 'normal', key: Date.now() });
  };
  // The agent's face beside the conversation (GenVR avatar frame); remembered on this device.
  const folderProject = project?.folder ? project.id : null;
  // TEAM-AUTO-CARDS: Changes and Files of an open chat read the folder its agents work in (its task branch).
  useEffect(() => { panes?.setProject(folderProject, s.activeId); }, [panes, folderProject, s.activeId]);
  // CHAT-TASKS-01 (CH14): Details · Tasks · Changes · Files (D3). The Tasks tab shows what waits (badge) and gets a dot
  // when work runs while another tab is open (D1: it never switches by itself).
  const tasks = tasksOfTurns(s.turns, id => nameOf(id ?? convAgentId), activeConv?.waiting ?? 0);
  const allTasks = [...tasks, ...childTasks];
  const tasksBusy = allTasks.some(t => t.state === 'working' || t.state === 'waits');
  // Go to it in the chat: scroll the thread to the reply that holds the task and highlight it.
  const goToTurn = (id: string) => {
    const el = thread.current; const target = el ? [...el.querySelectorAll<HTMLElement>('[data-message-id]')].find(n => n.dataset.messageId === id) : undefined;
    if (!el || !target) return;
    el.scrollTop = Math.max(0, target.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - el.clientHeight / 3);
    setFollowing(false); setFlash(id);
  };
  // Also running in this chat: the sessions it started that work now (Open, Stop).
  const tasksOpen = pane === 'tasks';
  const tasksRev = `${s.activeId}:${s.turns.length}:${lastReply?.status ?? ''}`;
  // CHAT-BG-01 (CH15): Running now = everything this chat has working (its reply, sessions it started, card runs,
  // coding apps), read from the server with the Runs gates; read again every few seconds while something runs.
  const [work, setWork] = useState<{ running: ChatRunningRow[]; ended: { finished: number; failed: number } }>({ running: [], ended: { finished: 0, failed: 0 } });
  const [workTick, setWorkTick] = useState(0);
  useEffect(() => { if (!tasksOpen || !client || !s.activeId || !owner) { setChildTasks([]); setWork({ running: [], ended: { finished: 0, failed: 0 } }); return; } let live = true;
    void sessionTasks(client, s.activeId, id => nameOf(id)).then(w => { if (live) { setChildTasks(w.tasks); setWork({ running: w.running, ended: w.ended }); } }); return () => { live = false; }; }, [tasksOpen, tasksRev, workTick]);
  useEffect(() => { if (!tasksOpen || !work.running.length) return; const t = setInterval(() => { if (document.visibilityState !== 'hidden') setWorkTick(n => n + 1); }, 5000); return () => clearInterval(t); }, [tasksOpen, work.running.length]);
  const stopRun = async (id: string) => { if (!client) return; await client.request({ method: 'POST', path: `/api/runs/item/${encodeURIComponent(id)}/stop` } as never).catch(() => null); setWorkTick(n => n + 1); };
  const runningHere = owner && client ? work.running.map(r => {
    const elsewhere = !!r.sessionId && r.sessionId !== s.activeId;
    const who = r.agentName ?? r.app ?? productName;
    const about = r.card ? tr('chat-view.runningBoardCard', { title: r.title }) : r.kind === 'code' ? r.title : elsewhere ? tr('chat-view.runningSession', { title: r.title }) : tr('chat-view.runningReplyHere');
    const icon: UiIconName | undefined = r.card ? 'board' : r.kind === 'code' ? 'code' : elsewhere ? 'sub-agent' : undefined;
    return { id: r.id, name: who, about, icon, onOpen: elsewhere ? () => void controller.open(r.sessionId!) : undefined, onStop: () => void stopRun(r.id) };
  }) : s.turns.flatMap(t => (t.role === 'assistant' ? turnSessions(t.parts) : [])).filter(x => (s.conversations.find(c => c.id === x.id) as { running?: boolean } | undefined)?.running)
    .map(x => ({ id: x.id, name: x.title, about: `session started here${x.agentId ? ` · ${nameOf(x.agentId)}` : ''}`, onOpen: () => void controller.open(x.id), onStop: () => void controller.stopChat(x.id) }));
  const endedHere = owner ? { ...work.ended, onOpen: onOpenRuns && s.activeId ? () => onOpenRuns({ id: s.activeId!, title: activeConv?.title ?? '' }) : undefined } : undefined;
  // MEM-SIDE-01 (CH15): memory work of this chat in the Tasks tab — notes saved from it, notes that wait for the owner.
  const memoryHere = owner && mem ? { learned: mem.memories.filter(m => m.status === 'saved').length,
    waiting: mem.memories.filter(m => m.kind === 'proposed' && m.status === 'pending').map(m => ({ id: m.id, text: m.text })), onCheck: onOpenMemoryPage } : undefined;
  // ui_open_panel (an agent shows the owner a tab): once per call, only while the reply runs (never from history).
  const shownPanels = useRef(new Set<string>());
  useEffect(() => {
    if (!lastReply || lastReply.status !== 'running') return;
    for (const p of lastReply.parts) if (p.kind === 'tools') for (const c of p.calls) {
      if (c.name !== 'ui_open_panel' || c.isError || !c.output || shownPanels.current.has(c.id)) continue;
      shownPanels.current.add(c.id);
      try { const tab = (JSON.parse(c.input) as { tab?: unknown }).tab;
        // CHAT-ENV-ROWS: the Details rows' places, for a chat in a project (the tool refuses a chat without one).
        if (tab === 'rules' && project && onOpenProjectRules) { onOpenProjectRules(project.id, null); continue; }
        if (tab === 'memory' && project && onOpenProjectMemory) { onOpenProjectMemory({ id: project.id, slug: project.slug }); continue; }
        if (tab === 'tasks' || tab === 'details' || ((tab === 'changes' || tab === 'files') && panes)) setPane(tab as PaneName); } catch { /* not a tab */ }
    }
  }, [lastReply]);
  // BOT-CHAT-01: chat_open_with_agent — show Chat › Bot and open the direct chat with that agent (once per call, only live).
  const botOpened = useRef(new Set<string>());
  useEffect(() => {
    if (!lastReply || lastReply.status !== 'running') return;
    for (const p of lastReply.parts) if (p.kind === 'tools') for (const c of p.calls) {
      if (c.name !== 'chat_open_with_agent' || c.isError || !c.output || botOpened.current.has(c.id)) continue;
      botOpened.current.add(c.id);
      let input: { agent_id?: unknown; new?: unknown } = {};
      try { input = JSON.parse(c.input) as typeof input; } catch { /* no agent: only the list */ }
      chatPlace.set('bots');
      if (typeof input.agent_id !== 'string') continue;
      const agentId = input.agent_id;
      const direct = s.conversations.filter(x => x.agentId === agentId && !x.projectId && !x.meeting && !x.parentId && !x.archived).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
      if (direct && input.new !== true) void controller.open(direct.id);
      else { controller.newChatIn(''); controller.selectAgent(agentId); }
    }
  }, [lastReply]);
  // AVATAR-MAKE-01 (AV15): the agent put its new avatar in use — the usual notice with Undo (once per call, only live).
  const appliedSeen = useRef(new Set<string>());
  const [avatarToast, setAvatarToast] = useState<{ id: number; text: string; undo: boolean; then: () => void } | null>(null);
  useEffect(() => {
    if (!lastReply || lastReply.status !== 'running' || !client) return;
    for (const p of lastReply.parts) if (p.kind === 'tools') for (const c of p.calls) {
      const seen = `${lastReply.key}:${c.id}`; // tool ids of a coding app restart at 1 in every reply
      if (c.name !== 'avatar_design' || c.isError || !c.output || appliedSeen.current.has(seen)) continue;
      const done = avatarApplied(c.output);
      if (!done) continue;
      appliedSeen.current.add(seen);
      avatarChanged(done.agentId);
      setAvatarToast({ id: Date.now(), text: tr('chat-view.avatarChanged'), undo: true, then: () => {
        void client.request({ method: 'POST', path: `/api/agents/${encodeURIComponent(done.agentId)}/avatar`, body: done.previous ? { action: 'use', version: done.previous } : { action: 'remove' } } as never)
          .then(r => { if (r.status === 200) avatarChanged(done.agentId); }).catch(() => undefined);
      } });
    }
  }, [lastReply]);
  const paneButtons: { name: PaneName; icon: UiIconName; label: string; badge?: number; dot?: boolean }[] = [
    { name: 'details', icon: 'info', label: tr('chat-view.details') },
    { name: 'tasks', icon: 'list', label: tr('chat-view.tasks'), badge: activeConv?.waiting || undefined, dot: pane !== 'tasks' && tasksBusy },
    ...(panes ? [{ name: 'changes' as const, icon: 'diff' as const, label: tr('chat-view.changes') }, { name: 'files' as const, icon: 'folder' as const, label: tr('chat-view.files') }] : []),
  ];
  const previewFile=s.attachments.find(f=>f.name===attachmentPreview);
  // CHAT-BUILD-01 follow-up (CH5): ⋯ "More for this chat" — the rest of the chat's actions live here.
  const moreMenu = useMenu();
  const [exportKey, setExportKey] = useState(0);
  const [chatSheet, setChatSheet] = useState<'rename' | 'delete' | 'continue' | null>(null);
  const canBoard = owner && !!cardsCtl && !!s.activeId;
  // Add to board from the chat list's right-click: the chat opens, then its card form.
  useEffect(() => { if (boardRequest > 0 && canBoard) openCardForm(); }, [boardRequest]);
  const rememberAll = () => {
    const last = [...s.turns].reverse().find(t => t.role === 'assistant' && t.status === 'complete');
    if (!last) return;
    openRemember(last, s.turns.filter(t => t.content.trim()).map(t => `${t.role === 'user' ? 'You' : nameOf(t.agentId ?? convAgentId)}: ${t.content.trim()}`).join('\n\n'));
  };
  const openChatCode=async()=>{if(!onOpenCode)return;if(!await controller.ensureCodeConversation())return;const folder=controller.activeProject()?.folder??await controller.editorDirectory();if(folder)onOpenCode(folder);};
  const canMeet = !phone && !compact && mode === 'live' && !!client && client.getSnapshot().user?.role === 'owner';
  meetingAllowed.current = canMeet;
  // MEETING-JOIN-01: one click starts the meeting with the main agent; invitations are on the People panel.
  const meetingItem: MenuItem = { label: tr('chat-view.startMeeting'), icon: 'users', shortcut: '⇧⌘M', run: () => setMeetingCreate(n => n + 1) };
  const tightTitle = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 600px)').matches;
  const moreItems = (): MenuItem[] => {
    if (!s.activeId || !activeConv) return canMeet ? [meetingItem] : [];
    const id = s.activeId;
    const all: MenuItem[] = [
      { label: tr('chat-view.rename'), icon: 'pencil', run: () => setChatSheet('rename') },
      { label: activeConv.pinned ? tr('chat-view.unpin') : tr('chat-view.pin'), icon: 'pin', shortcut: '⌘P', run: () => void controller.pin(id, !activeConv.pinned) },
      'sep',
      // Under 600px the title bar hides Terminal and Add to board; they move into this menu.
      ...(tightTitle() && terminal && owner ? [{ label: tr('chat-view.terminal'), icon: 'terminal' as const, run: () => setTermOpen(true) }] : []),
      ...(tightTitle() && canBoard && !phone ? [{ label: tr('chat-view.addToBoard'), icon: 'board' as const, run: () => openCardForm() }] : []),
      ...(canMeet ? [meetingItem] : []),
      { label: tr('chat-view.openInANewWindow'), icon: 'open', shortcut: '⌘O', run: () => openChatWindow(id) },
      ...(onOpenCode ? [{label:tr('chat-view.openInCode'),icon:'code' as const,run:()=>void openChatCode()}] : []),
      { label: tr('chat-view.continueInAnotherFolder'), icon: 'folder', run: () => setChatSheet('continue') },
      { label: tr('chat-view.export'), icon: 'download', shortcut: '⇧⌘S', run: () => setExportKey(Date.now()) },
      ...(canRemember ? [{ label: tr('chat-view.rememberTheWholeChat'), icon: 'brain' as const, disabled: !s.turns.some(t => t.role === 'assistant' && t.status === 'complete'), run: rememberAll }] : []),
      'sep',
      { label: tr('chat-view.delete'), icon: 'trash', danger: true, shortcut: '⌥⌘⌫', run: () => setChatSheet('delete') },
    ];
    // Phone board P18: no windows, Code, avatar or folder picker on the phone; Add to board moves here from the title bar.
    if (!phone) return all;
    const kept = all.filter(i => i === 'sep' || !PHONE_OFF.test(i.label));
    return canBoard ? [...kept.slice(0, -2), { label: tr('chat-view.addToBoard'), icon: 'board', run: () => openCardForm() }, ...kept.slice(-2)] : kept;
  };
  useEffect(() => {
    if (!active) return;
    const key = (e: globalThis.KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
      if (e.target instanceof HTMLElement && e.target.closest('[contenteditable="true"], .document-editor')) return;
      const k = e.key.toLowerCase();
      if (k === 'o' && s.activeId) { e.preventDefault(); openChatWindow(s.activeId); }
      else if (k === 'b' && canBoard) { e.preventDefault(); if (cardForm) setCardForm(null); else openCardForm(); }
    };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  });
  // CHAT-BUILD-01 stage 5: what the trust moments in the thread need (approvals, undo, switch to Auto, start fresh).
  // CH6: while a reply works, the step each delegated agent is on (read every 3 s from the chat's team) — only while it hands work to someone (CHAT-LIVE-01).
  const liveReply = s.turns.find(t => t.status === 'running');
  const handingOff = !!liveReply && (liveReply.previewSteps ?? []).some(x => x.name === 'team_delegate' && !x.done) || !!liveReply?.parts.some(p => p.kind === 'tools' && p.calls.some(c => c.name === 'team_delegate' && c.running));
  const [steps, setSteps] = useState<readonly { agentId: string; tool: string; at: string }[]>([]);
  useEffect(() => {
    if (!client || !s.activeId || !s.runId || !handingOff) { setSteps([]); return; }
    let on = true; const id = s.activeId;
    const read = async () => { try { const r = await client.request({ method: 'GET', path: `/api/chat/conversations/${id}/team` } as never); if (on && r.status === 200) setSteps(((r.body as { steps?: { agentId: string; tool: string; at: string }[] }).steps) ?? []); } catch { /* the card keeps "Thinking…" */ } };
    void read(); const t = setInterval(() => void read(), 3000);
    return () => { on = false; clearInterval(t); };
  }, [client, s.activeId, s.runId, handingOff]);
  // CHAT-CONTENT-01: files and commands named in replies: open beside the chat, Code, Finder, copy path, run in your Terminal.
  const fileCtl = useMenu();
  const folder = project?.folder ?? null;
  const say = (t: string) => controller.say(t);
  const openBeside = (rel: string, mark?: string) => { if (!panes || !folder) return; setPane('files'); void panes.openFile(rel.replace(/^\.\//, ''), { mark }); };
  const runInTerminal = (command: string) => {
    if (!owner || !terminal) return;
    const line = terminalLine(command);
    if (!line) { say(tr('chat-view.thisCommandHasSeveralLines')); return; }
    setTermOpen(true);
    // Typed into your own Terminal beside the chat; nothing runs until you press Enter.
    let tries = 0;
    const put = () => { const st = terminal.tabs.getSnapshot(); const tab = st.tabs.find(t => t.key === st.active) ?? st.tabs[0];
      if (tab && tab.terminal.getSnapshot().phase === 'open') { tab.terminal.write(line); return; }
      if (++tries < 40) setTimeout(put, 150); else say(tr('chat-view.theTerminalDidNotOpen')); };
    setTimeout(put, 150);
  };
  // A coding app that is not signed in: its own sign-in command (the same one setup uses) runs in a new Terminal tab.
  const signInFromChat = async (notice: string) => {
    if (!owner || !terminal || !client) return;
    let tools: { id: string; name: string; installed: boolean; signIn: string }[] = [];
    try { const r = await client.request({ method: 'GET', path: '/api/first-run/tools' } as never); if (r.status === 200) tools = (r.body as { tools?: typeof tools }).tools ?? []; } catch { /* handled below */ }
    const tool = tools.find(t => t.installed && notice.startsWith(t.name)) ?? tools.find(t => t.installed && notice.includes(t.name));
    if (!tool?.signIn) { say(tr('chat-view.openSettingsModelsToSignIn')); return; }
    const tab = terminal.tabs.add();
    if (!tab) { say(tr('chat-view.closeATerminalTabFirst')); return; }
    setTermOpen(true);
    // Typed once the shell has printed its prompt, then run: the owner asked for it with the button.
    let typed = false;
    const off = tab.terminal.onOutput(() => { if (typed) return; typed = true; setTimeout(() => { off(); tab.terminal.write(SIGN_IN_CLEAR + tool.signIn + '\r'); }, 150); });
  };
  const commandRun = (command: string, start = false) => {
    if (!owner || !terminal || !s.activeId) return null;
    const key = `${s.activeId}:${command}`;
    const previous = terminal.tabs.getSnapshot().tabs.find(t => t.commandKey === key);
    if (start && previous?.terminal.getSnapshot().phase === 'exited' && previous.terminal.getSnapshot().exitCode !== undefined) terminal.tabs.close(previous.key);
    const tab = terminal.tabs.getSnapshot().tabs.find(t => t.commandKey === key) ?? (start ? terminal.tabs.command(key, command, folderProject) : null);
    if (!tab) { if (start) say(tr('chat-view.closeATerminalTabBeforeRunning')); return null; }
    return { terminal: tab.terminal, prefs: terminal.prefs, show: () => { terminal.tabs.select(tab.key); setTermOpen(true); } };
  };
  const mdActions = { ...(folder ? { openFile: (rel: string) => openBeside(rel) } : {}), ...(folder && client ? { openInCode: (rel: string) => void openInCodeFile(client, joinPath(folder, rel), null, say) } : {}),
    ...(owner && terminal ? { runCommand: runInTerminal, commandRun } : {}), ...(folder ? { folderName: folder.split(/[\\/]/).filter(Boolean).at(-1) } : {}),
    // CHAT-TIDY-01: the JSON render's AudioPlayer plays a file from this chat's folder (owner only, never by itself).
    ...(owner && client && s.activeId ? { renderAudio: (file: string, title: string) => <ChatAudio client={client} chatId={s.activeId!} file={file} title={title}/> } : {}),
    // GIF-01: the GifCard part, drawn through Girru's own server by its GIPHY id.
    ...(client ? { renderGif: (id: string, title: string) => <ChatGif client={client} id={id} title={title}/> } : {}),
    // Content Planner posts are a JSON render part of the message, like the ones above.
    ...(owner && client ? { renderPosts: (ids: readonly string[]) => <PlannerPosts ids={ids}/> } : {}) };
  useEffect(()=>{panes?.clearReply();},[panes,s.activeId]);
  // APPROVAL-CALM-01 (CH16 D1): what waits for you shows above the message box, one calm box at a time (1 of N).
  const [dockEl, setDockEl] = useState<HTMLElement | null>(null);
  const approvalDock = useApprovalDock(dockEl);
  const [stepSlot, setStepSlot] = useState<HTMLElement | null>(null);
  // APPROVAL-IN-CHAT-01: what the sessions this chat started wait for shows in this chat's box too (with that agent's name).
  const family = useMemo(() => familyOf(s.activeId, s.conversations as readonly { id: string; parentId?: string }[]), [s.activeId, s.conversations]);
  const familyWaiting = s.conversations.filter(c => family.has(c.id)).map(c => `${c.id}:${(c as { waiting?: number }).waiting ?? 0}`).join(',');
  const [sessionAsks, setSessionAsks] = useState<ReturnType<typeof familyAsks>>([]);
  useEffect(() => {
    if (!client || !owner || !/:[1-9]/.test(familyWaiting)) { setSessionAsks([]); return; }
    let live = true;
    void client.request({ method: 'GET', path: '/api/approvals?status=pending' } as never).then(r => { if (live && r.status === 200) setSessionAsks(familyAsks(r.body, family)); }, () => {});
    return () => { live = false; };
  }, [client, owner, familyWaiting]);
  // CHAT-FOLDER-ASK-01 (CH15a): folder asks that wait in the dock, for the waiting row in Details › Place.
  const folderAsks = s.turns.flatMap(t => t.parts.flatMap(p => (p.kind === 'tools' ? p.calls : []))).filter(c => c.name === 'chat_add_folder' && c.approvalId && approvalDock.ids.includes(c.approvalId))
    .flatMap(c => { const f = folderOfAsk((() => { try { return JSON.parse(c.input); } catch { return null; } })()); return f ? [{ id: c.approvalId!, path: f.path, who: nameOf(convAgentId) }] : []; });
  // CHAT-FOLDER-ASK-01: the project's added folders (Undo after Allow, "Allow writing too?") and removing one again.
  const removeFolder = async (path: string) => { const p = controller.activeProject(); if (!p) return false; return (await controller.editProject(p.id, { name: p.name, folder: p.folder ?? '', repoUrl: p.repoUrl ?? '', folders: (p.folders ?? []).filter(f => f.path !== path) })) === null; };
  const moments = { client, conversationId: s.activeId, onOpenApprovals, steps, changeCards, onOpenProposed: panes ? (r: import('./edit-review').EditReview) => { const d = reviewDiff(r); panes.openProposed({ path: r.path, diff: d.diff, truncated: false, binary: false, hidden: false }, d.added, d.removed); setPane('changes'); } : undefined, onOpenTasks: openTasks, taskFor: (key: string) => tasks.find(t => t.id === key), stepSlot, setStepSlot, nativeCode:embeddedCode, folder, dock: approvalDock, projectFolders: project?.folders, onRemoveFolder: removeFolder,
    ...(folder ? { onOpenFile: openBeside } : {}), ...(folder && client ? { onFileMenu: (e: React.MouseEvent, rel: string) => fileCtl.at(e, fileMenu(client, joinPath(folder, rel), null, say)) } : {}),
    // CH6/CH10 team moments: Hand it again adds to the box (never sends), Set a model opens the agent, Always allow opens What agents may do.
    onOpenAgent, onOpenRules, onAnswer: (text: string) => { void controller.send(text); }, ...(onOpenStoreItem ? { onOpenStoreItem } : {}), ...(onSearchStore ? { onSearchStore } : {}), ...(onOpenPlannerPost ? { onOpenPlannerPost, girruBrowser } : {}), storeClient: client,
    onOpenChat: (id: string) => { void controller.open(id); }, onStopChat: (id: string) => { void controller.stopChat(id); },
    chatState: (id: string) => { const x = s.conversations.find(c => c.id === id) as (typeof s.conversations[number] & { running?: boolean; waiting?: number }) | undefined; return x ? { running: x.running === true, waiting: x.waiting ?? 0, title: x.title ?? undefined } : undefined; }, onDraft: (text: string) => { const d = controller.getSnapshot().draft.trim(); controller.edit(d ? `${d}\n\n${text}` : text); },
    agentAbout: (id?: string) => s.agents.find(a => a.id === id)?.about, subAgentOf: (id?: string) => s.agents.find(a => a.id === id)?.subAgentOf, onStop: () => void controller.stopAll(), agentName: (id?: string) => (id ? s.agents.find(a => a.id === id)?.name ?? id : nameOf(convAgentId)),
    onSwitchAuto: () => controller.selectModel('auto'), onSignIn: (notice: string) => void signInFromChat(notice), onReviewChanges: () => {panes?.clearReply();setPane('changes');}, onReviewFile:(messageId:string,path:string,changes:import('./conversation-contract.js').WireChanges)=>{if(panes&&s.activeId){setPane('changes');void panes.openReplyDiff(s.activeId,messageId,path,changes);}}, onChanged: () => void controller.refreshGit(), onDecided: () => { void controller.pickUpContinuation(); void controller.refreshList(); void controller.loadProjects(); if (panes?.getSnapshot().proposed) panes.clearReply(); setTimeout(() => void controller.loadProjects(), 2000); },
    onStartFresh: (summary: string) => { const title = activeConv?.title ?? 'the last chat'; controller.newChat(); controller.edit(`Continue from “${title}”. ${summary}`.slice(0, 4000)); } };
  // MEETING-JOIN-02: an empty meeting chat suggests whom to invite; a suggestion is sent as the owner's message (the main agent invites).
  const [inviteRequest, setInviteRequest] = useState<{ n: number; scope: 'all' | 'departments' }>({ n: 0, scope: 'departments' });
  const meetingLive = !!meetingMeta && (meetingMeta.state === 'active' || meetingMeta.state === 'paused');
  const meetingChips = meetingLive && owner ? MEETING_SUGGESTIONS : [];
  const meetingUndo = meetingMeta && client && (meetingMeta.state === 'active' || meetingMeta.state === 'paused') ? async (previous: string[]) => { const r = await undoAttendance(client, meetingMeta, previous); setMeetingMeta(r.meeting); controller.meetingChanged(); } : null;
  const fileRefs = { ...(moments.onOpenFile ? { open: moments.onOpenFile } : {}), ...(moments.onFileMenu ? { menu: moments.onFileMenu } : {}) };
  return <MeetingUndoContext.Provider value={meetingUndo}><MarkdownActionsContext.Provider value={mdActions}><MomentsContext.Provider value={moments}><FileRefsContext.Provider value={fileRefs}><div ref={layout} className="chat-layout" data-side-wide={sideWide??undefined} data-code-expanded={embeddedCode&&codeExpanded||undefined} data-panel={pane ?? 'rail'} data-empty={empty || undefined} data-max={(maximized && termOpen) || undefined}>
  {compact&&<CodeChatResize onResize={()=>setCodeExpanded(false)}/>}
  <div className="chat-screen" onDragOver={e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault();}} onDrop={e=>{if(e.dataTransfer.files.length){e.preventDefault();void onFiles(e.dataTransfer.files);}}}>
    {/* START-SCREEN: ambient ASCII embers fill the whole chat screen (behind the composer), so the fire rises from the window's bottom edge; fades while typing. */}
    {empty && !compact && <EmberBackdrop dim={!!s.draft}/>}
    {worldSide&&!browserSide&&<div className="code-chat-heading browser-chat-heading world-chat-heading"><span className="world-chat-title"><strong>{activeConv?.title||tr('chat-view.newChat')}</strong><span className="world-chat-tag"><UiIcon name={worldSide.icon??'box'} size={11}/>{worldSide.label}</span></span></div>}
    {browserSide&&<div className="code-chat-heading browser-chat-heading"><span className="browser-chat-title"><strong>{activeConv?.title||tr('chat-view.newChat')}</strong><button type="button" className="browser-chat-page" aria-pressed={browserSide.attach} title={browserSide.attach?tr('chat-view.thisPageGoesWithYour'):tr('chat-view.clickToSendThisPage')} onClick={()=>browserSide.onAttach(!browserSide.attach)}><UiIcon name="globe" size={11}/><span>{browserSide.attach?tr('chat-view.thisPage'):tr('chat-view.pageLeftOut')}{browserSide.pageTitle?` · ${browserSide.pageTitle}`:''}</span></button></span>
      <button type="button" className="tool" aria-label={tr('chat-view.openAnotherChat')} title={tr('chat-view.openAnotherChatO')} aria-haspopup="menu" onClick={e=>moreMenu.at(e,s.conversations.filter(c=>!c.archived).slice(0,14).map(c=>({label:c.title||tr('chat-view.untitledChat'),icon:'message' as const,checked:c.id===s.activeId,run:()=>void controller.open(c.id)})))}><UiIcon name="message" size={14}/></button>
      <button type="button" className="tool" aria-label={tr('chat-view.newChatHere')} title={tr('chat-view.newChatHere')} onClick={browserSide.onNewChat}><UiIcon name="plus" size={14}/></button>
      <button type="button" className="tool" aria-label={tr('chat-view.closeChat')} title={tr('chat-view.closeChatJ')} onClick={browserSide.onClose}><UiIcon name="close" size={13}/></button></div>}
    {embeddedCode&&<div className="code-chat-heading"><strong>{activeConv?.title||tr('chat-view.chat')}</strong><button type="button" className="tool" aria-label={codeExpanded?tr('chat-view.narrowChat'):tr('chat-view.expandChat')} aria-expanded={codeExpanded} title={codeExpanded?tr('chat-view.narrowChat'):tr('chat-view.expandChat')} onClick={()=>setCodeExpanded(v=>!v)}><UiIcon name="expand" size={14}/></button></div>}
    {/* CH1: the chat's tools sit in the window's title bar (Terminal · Add to board · ⋯ · side panel); no second bar. */}
    {active && titleSlot && createPortal(<span className="chat-title-tools" role="toolbar" aria-label={tr('chat-view.thisChat')}><ComputerExecutionBadge sessionId={s.activeId}/>{client&&s.activeId&&owner&&<ComputerTaskRequest client={client} conversationId={s.activeId}/>}
      {!phone && pane === null && s.activeId && s.turns.length > 0 && <TitleFaces names={chatPeople(s.turns, convAgentId, nameOf)} onOpen={() => openPart('team')}/>}
      {client && s.activeId && s.threadPhase !== 'loading' && <ExportMenu key={s.activeId} client={client} conversationId={s.activeId} disabled={running} openKey={exportKey} bare/>}
      {terminal && owner && <button type="button" className="tool chat-term-button" aria-pressed={termOpen} aria-label={tr('chat-view.terminal')} title={termOpen ? tr('chat-view.hideTheTerminal') : 'Terminal (⌃`)'} onClick={() => { if (phone) { setTermOpen(true); setMaximized(true); } else setTermOpen(v => !v); }}><UiIcon name="terminal" size={15}/></button>}
      {onOpenCode && !phone && <button type="button" className="tool" aria-label={tr('chat-view.openInCode')} title={tr('chat-view.openThisProjectInCode')} onClick={()=>void openChatCode()}><UiIcon name="code" size={15}/></button>}
      {canBoard && !phone && <button type="button" className="tool chat-to-board" onClick={() => cardForm ? setCardForm(null) : openCardForm()} aria-pressed={!!cardForm} aria-label={tr('chat-view.addToBoard')} title={tr('chat-view.addToBoardB')}>
        <UiIcon name="board" size={15}/></button>}
      {/* MEETING-JOIN-01 (Mohamed): a clear, labelled button, not only inside ⋯. Hidden while a meeting is on (its bar is there). */}
      {canMeet && !meetingMeta && <button type="button" className="chat-start-meeting" aria-label={tr('chat-view.startMeeting')} title={tr('chat-view.startAMeetingWithThe')} onClick={() => setMeetingCreate(n => n + 1)}><UiIcon name="users" size={14}/><span>{tr('chat-view.meeting')}</span></button>}
      {((s.activeId && activeConv) || canMeet) && <button type="button" className="tool chat-more" aria-label={tr('chat-view.moreForThisChat')} title={tr('chat-view.startMeetingRenamePinExport')} aria-haspopup="menu"
        onClick={e => moreMenu.at(e, moreItems())}><UiIcon name="more" size={15}/></button>}
      {/* Beside a GenVR place the shell's own button (a chat bubble) opens and closes the chat; this one is its side panel, as on the Chat page. */}
      <button type="button" className="tool" aria-pressed={pane !== null} aria-label={pane !== null ? tr('chat-view.hideTheSidePanel') : tr('chat-view.showTheSidePanel')} title={pane !== null ? tr('chat-view.hideTheSidePanelI') : tr('chat-view.showTheSidePanelI')}
        onClick={() => setPane(p => p === null ? 'details' : null)}><UiIcon name="inspector" size={15}/>{pane === null && (activeConv?.waiting ?? 0) > 0 && <span className="pane-dot" data-tone="needs" aria-label={tr('chat-view.somethingWaitsForYou')}/>}</button>
    </span>, titleSlot)}
    {phone && mode === 'live' && client && <PhoneMeetingBar client={client} controller={controller} active={active}/>}
    {!phone && !compact && mode === 'live' && client && client.getSnapshot().user?.role === 'owner' && <Meetings key={s.activeId ?? 'new'} client={client} controller={controller} active={active} onMeetingChanged={setMeetingMeta} createRequest={meetingCreate} onStarted={() => setPane('people')} onOpenPeople={() => setPane('people')} callTarget={meetingStage} onCallChanged={setMeetingCall} onOpenCard={onOpenCard}/>}
    <MeetingPanels active={meetingCall} onStage={setMeetingStage}>
    {outsideNotice && <div className="outside-notice" role="status"><UiIcon name="shield" size={16}/>
        <span><b>{trn('chat-view.isSomeoneElseSRepository', { name: outsideNotice.project.name })}</b>{outsideNotice.remote ? ` (${outsideNotice.remote.host}/${outsideNotice.remote.owner})` : ''}{tr('chat-view.girruReadsItsFilesAs')}</span>
        <button type="button" onClick={() => void trust?.set(outsideNotice.project.id, false)}>{tr('chat-view.trustIt')}</button>
        <IconButton icon="close" label={tr('chat-view.okKeepItOutside')} onClick={() => void trust?.set(outsideNotice.project.id, true)}/></div>}
    <div className="chat-thread" ref={thread} onScroll={onScroll} aria-label={tr('chat-view.conversation')}>
      {s.threadPhase === 'loading' && <div className="chat-opening" role="status"><p className="chat-opening-head"><ChatOrb state="load"/>{tr('chat-view.loadingTheChat')}</p><div className="sk" style={{ inlineSize: '70%' }}/><div className="sk" style={{ inlineSize: '90%' }}/><div className="sk" style={{ inlineSize: '55%' }}/></div>}
      {empty ? <div className="chat-empty">
        {/* CHAT-BUILD-01 stage 3 (CH5): one sentence and three ideas. */}
        <span className="chat-empty-tile" aria-hidden="true"><UiIcon name="message" size={22}/></span>
        {meetingChips.length > 0 ? <><h2 className="chat-wordmark">{tr('chat-view.theMeetingHasStarted')}</h2>
          <p className="chat-tagline">{tr('chat-view.talkToTheMainAgent')}</p>
          <div className="meeting-chips" role="group" aria-label={tr('chat-view.suggestions')}>{meetingChips.map(c => <button key={c.label} type="button" onClick={() => c.send ? void controller.send(c.send) : (setPane('people'), setInviteRequest(r => ({ n: r.n + 1, scope: 'departments' })))}>{c.label}</button>)}</div>
        </> : <><h2 className="chat-wordmark">{worldSide&&!browserSide?worldSide.title??tr('chat-view.whatShouldWeBuildHere'):browserSide?tr('chat-view.askAboutThisPage'):embeddedCode?tr('chat-view.whatAreWeWorkingOn'):tr('chat-view.whatShouldTheTeamDo')}</h2>
        <p className="chat-tagline">{mode === 'mock'
          ? tr('chat-view.offlinePracticeRepliesAreFictional')
          : worldSide && !browserSide ? worldSide.text ?? tr('chat-view.askTheAgentToBuildHere') : browserSide ? tr('chat-view.askAQuestionOrAsk') : embeddedCode ? tr('chat-view.askAboutThisProjectReview') : tr('chat-view.writeItTheWayYou')}</p>
        {worldSide?.starters && !browserSide && <div className="world-chat-starters" role="group" aria-label={tr('chat-view.suggestions')}>{worldSide.starters.map(b => <button key={b.label} type="button" onClick={() => void controller.send(b.send)}><UiIcon name={b.icon} size={16}/><span>{b.label}<small>{b.note}</small></span></button>)}</div>}</>}
        {/* CH5 first run: nothing on this computer can answer yet (no local model, no key, no signed-in coding app). */}
        {mode === 'live' && owner && s.modelsLoaded && s.models.length === 0 && onSetUpModel && <div className="first-run-card" role="note">
          <UiIcon name="cpu" size={20}/>
          <b>{tr('chat-view.yourTeamNeedsAModel')}</b>
          <span>{tr('chat-view.girruFoundNoModelOn')}</span>
          <span className="first-run-actions"><button type="button" className="primary" onClick={onSetUpModel}>{tr('chat-view.useACodingApp')}</button>
            <button type="button" className="ghost-action" onClick={onSetUpModel}>{tr('chat-view.localModel')}</button></span>
        </div>}
      </div> : <div className="chat-column" role="log" aria-live="polite" aria-relevant="additions">
        {activeConv?.parentId && <StartedByLine parentId={activeConv.parentId} parentTitle={s.conversations.find(c => c.id === activeConv.parentId)?.title ?? undefined}/>}
        {s.hasEarlier && <button type="button" className="ghost-action chat-earlier" disabled={s.loadingEarlier} onClick={() => void controller.loadEarlier()}>{s.loadingEarlier ? tr('chat-view.loadingEarlierMessages') : tr('chat-view.showEarlierMessages')}</button>}
        {s.turns.map((t, i) => t.role === 'user' && t.content.startsWith(APPROVAL_CONTINUE)
          ? <p key={t.key} className="moment-line"><UiIcon name="check" size={12}/>{tr('chat-view.decidedTheAgentCarriesOn')}</p>
          : t.role === 'user' && t.runId?.startsWith('auto-')
          ? <AutoLine key={t.key} turn={t}/>
          : t.role === 'user'
          ? <UserMessage key={t.key} turn={t} tagNames={tagNames} highlight={flash === t.key} onKey={client ? setKeysOpen : undefined} onEdit={running ? undefined : text => { controller.edit(text); input.current?.focus(); }} onRemember={canRemember && messageRef(t) ? () => openRemember(t, t.content) : undefined}/>
          : <AssistantTurn recovery={t.code === 'run_interrupted' && client && s.activeId ? <RecoveryApprovals key={`${s.activeId}:${client.getSnapshot().epoch}`} client={client} conversationId={s.activeId}/> : undefined} /* One reply per run: the saved copy takes the live one's place without closing what is open in it. */ key={t.runId ? `reply:${t.runId}` : t.key} turn={t} company={companyModel(t.model ?? (t.status === 'running' || isCompanyCode(t.code) ? answering : ''), s.models)} problem={client && owner && i === lastReplyAt && isCompanyCode(t.code) ? retry => <CompanyProblemCard client={client} code={t.code as ProviderCode} company={companyParts(t.model ?? '')?.company ?? companyOf.id} name={companyModel(t.model ?? '', s.models)?.name ?? companyOf.name} phone={phone} onOther={otherModel} onRetry={retry} waiting={companyReady}/> : undefined} highlight={flash === t.key} writer={nameOf(t.agentId ?? convAgentId)} writerDepartment={departmentOf(t.agentId ?? convAgentId)} writerRole={s.agents.find(a => a.id === (t.agentId ?? convAgentId))?.primary || (!(t.agentId ?? convAgentId) && s.agents.some(a => a.primary)) ? tr('chat-view.mainAgentLower') : undefined} last={i === lastReplyAt} onRetry={lastUser && !isNews(t) ? () => void controller.send(t.code === 'run_interrupted' ? 'Continue the interrupted work from the saved checkpoints. Review what is already done and inspect unknown outcomes before repeating any action. Ask me to approve each tool call.' : lastUser.content) : undefined}
            projectCard={owner && i === lastReplyAt ? (a => <ProjectProposalCard controller={controller} ask={a}/>) : undefined}
            offerCard={owner && client && i === lastReplyAt ? (o => <ComputerOfferCard client={client} offer={o} conversationId={s.activeId} onKeepHere={() => void controller.send('Keep it here: do this work on this computer.')}/>) : undefined}
            onSuggest={owner && cardsCtl && s.activeId ? openCardForm : undefined} onOpenCard={owner ? onOpenCard : undefined} onRemember={canRemember && messageRef(t) ? text => openRemember(t, text) : undefined}
            proposals={t.runId && memCtl ? <MemoryProposals controller={memCtl} items={byRun.get(t.runId) ?? []}/> : null} recall={recallCtl} onWrongPlace={moveCtl ? m => void moveCtl.open(m) : undefined}/>)}
        {moveCtl && <MoveDialog c={moveCtl} from="From a reply’s “wrong place”"/>}
        {owner && client && s.activeId && <ChatMemoryQuestions client={client} conversationId={s.activeId} active={active} refresh={repliesEnded} skip={shownInline} onOpen={onOpenMemoryQuestion} onChanged={onMemoryDecided}/>}
        {s.starting && !s.turns.some(t => t.status === 'running') && <WorkingRow since={Date.now()} label={tr('chat-view.starting')}/>}
      </div>}
    </div>
    {client && keysOpen !== null && <SavedKeys client={client} owner={owner} highlight={keysOpen || undefined} onClose={() => setKeysOpen(null)}/>}
    {below && !empty && <button type="button" className="chat-jump" onClick={jump} aria-label={tr('chat-view.jumpToTheLatestMessage')}><UiIcon name="arrow-down" size={15}/></button>}
    {previewFile&&<DocumentEditor title={tr('chat-view.attachedFile')} files={[{id:previewFile.name,name:previewFile.name,content:previewFile.text,readOnly:true}]} maxLength={60000} onChange={()=>{}} onClose={()=>setAttachmentPreview(null)}/>}
    {shortcutsOpen && <KeysSheet onClose={() => setShortcutsOpen(false)}/>}
    {projectSheet && <ProjectSheet controller={controller} id={projectSheet.id} folder={projectSheet.folder} onClose={() => setProjectSheet(null)}/>}
    {longDraft&&<DocumentEditor title={tr('chat-view.messageDraft')} files={[{id:'message',name:'message.md',content:s.draft}]} maxLength={100000} onChange={(_,text)=>controller.edit(text)} onClose={()=>setLongDraft(false)}/>}
    {/* CH13: while the "@" or "/" list is open the dock must not clip it (it scrolls otherwise). */}
    <div className="chat-dock" data-popup={(mentionShown && s.agents.length > 0) || slash.length > 0 || undefined}>
      {s.companyWait && s.runId && <CompanyWaitCard name={companyOf.name} until={s.companyWait} onOther={() => { void controller.stop(); otherModel(); }}/>}
      {s.notice && <p className="chat-notice" role="status">{s.notice}</p>}
      {mem?.notice && !remember && <p className="chat-notice" role="status">{mem.notice} <button type="button" className="link-button" onClick={() => memCtl?.clearNotice()}>OK</button></p>}
      <ContextMenu menu={moreMenu.menu} onClose={moreMenu.close}/>
      {chatSheet === 'continue' && s.activeId && <ContinueElsewhere controller={controller} chatId={s.activeId} onDone={() => setChatSheet(null)}/>}
      {chatSheet === 'rename' && activeConv && <RenameSheet title={activeConv.title ?? ''} onClose={() => setChatSheet(null)} onSave={t => { void controller.rename(activeConv.id, t); setChatSheet(null); }}/>}
      {chatSheet === 'delete' && activeConv && <Sheet title={tr('chat-view.deleteThisChat')} onClose={() => setChatSheet(null)} actions={<>
        <button type="button" autoFocus onClick={() => setChatSheet(null)}>{tr('chat-view.keep')}</button>
        <button type="button" className="danger" onClick={() => { void controller.remove(activeConv.id); setChatSheet(null); }}>{tr('chat-view.delete2')}</button></>}>
        <p>“{activeConv.title || tr('chat-view.newChat')}{tr('chat-view.andItsMessagesAreDeleted')}</p></Sheet>}
      {remember && memCtl && <RememberForm key={remember.key} controller={memCtl} seed={remember} project={project?.name ?? null} agent={convAgentName} onClose={() => setRemember(null)}/>}
      {cardForm && cardsCtl && <ChatCardForm key={cardForm.key} controller={cardsCtl} seed={cardForm} agents={s.agents} onClose={() => setCardForm(null)}/>}
      {catchingUp && <p className="chat-notice" role="status">{tr('chat-view.catchingUp')}</p>}
      {s.elsewhere && s.queue.length > 0 && !s.queuePaused && <p className="chat-notice" role="status">{tr('chat-view.thisChatIsWorkingIn')}</p>}
      {s.queuePaused && s.queue.length > 0 && <p className="chat-notice" role="status">{tr('chat-view.stoppedTheWaiting')} {s.queue.length === 1 ? tr('chat-view.messageStays') : tr('chat-view.messagesStay')} {tr('chat-view.hereUntilYouSend')} {tr('chat-view.queuedPronoun', { count: s.queue.length })}.</p>}
      {s.queue.length > 0 && <ul className="chat-queue" aria-label={tr('chat-view.waitingToSend')}>
        {s.queue.map((q, i) => <li key={q.key}>
          <span className="chat-queue-n">{i === 0 ? tr('chat-view.next') : `${i + 1}.`}</span>
          <span className="chat-queue-text" dir="auto">{q.text}</span>
          {s.queuePaused && !busy && <button type="button" className="ghost-action strong" onClick={() => controller.sendQueued(q.key)}>{tr('chat-view.sendNow')}</button>}
          <button type="button" className="ghost-action" onClick={() => controller.editQueued(q.key)}>{tr('chat-view.edit')}</button>
          <button type="button" className="ghost-action" aria-label={tr('chat-view.removeFromTheQueue')} onClick={() => controller.removeQueued(q.key)}><UiIcon name="trash" size={13}/></button>
        </li>)}
      </ul>}
      {sessionAsks.map(a => <ApprovalCard key={`f${a.id}`} session={a.sessionId} call={{ id: `approval-${a.id}`, name: a.toolName, input: JSON.stringify({ by: a.agentId ?? '' }), running: false, approvalId: a.id }}/>)}
      <div className="approval-dock" ref={setDockEl}/>
      {readOnlyHere && company ? <ReadOnlyLine company={company}/> : <>
      <form className="chat-composer" method="post" onSubmit={e => { e.preventDefault(); submit(); }}
        onDragOver={e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }} onDrop={e => { if (e.dataTransfer.files.length) { e.preventDefault(); void onFiles(e.dataTransfer.files); } }}>
        <label htmlFor="chat-input" className="sr-only">{tr('chat-view.message')}</label>
        {/* CH3: files sit above the text, inside the box. */}
        {(s.attachments.length > 0 || s.images.length > 0 || attachError) && <div className="chat-attachments" aria-label={tr('chat-view.attachedFiles')}>
          {s.images.map(i => <span key={i.key} className="attach-chip image" dir="ltr"><img src={`data:${i.type};base64,${i.data}`} alt="" className="attach-thumb"/><span className="attach-name">{i.name}</span>
            <button type="button" className="row-tool" aria-label={tr('chat-view.remove', { name: String(i.name) })} onClick={() => controller.detachImage(i.key)}><UiIcon name="close" size={11}/></button></span>)}
          {s.attachments.map(f => <span key={f.name} className="attach-chip" dir="ltr"><button type="button" className="attachment-preview" title={tr('chat-view.read', { name: String(f.name) })} onClick={()=>setAttachmentPreview(f.name)}><UiIcon name="file" size={12}/>{f.name}</button><small>{Math.ceil(f.text.length / 1024)} KB</small>
            <button type="button" className="row-tool" aria-label={tr('chat-view.remove', { name: String(f.name) })} onClick={() => controller.detach(f.name)}><UiIcon name="close" size={11}/></button></span>)}
          {attachError && <span className="attach-chip bad" role="alert"><UiIcon name="alert" size={13}/><span className="attach-name">{attachError}</span></span>}
        </div>}
        {slash.length > 0 && <SlashList query={slashQuery!} index={pick} onPick={runSlash}/>}
        {mentionShown && s.agents.length > 0 && (mentionShown.title === 'none'
          ? <div className="mention-list mention-empty" role="status"><b>{trn('chat-view.noAgentOrDepartmentNamed', { typed: mentionShown.typed })}</b><small>{tr('chat-view.keepTypingOrRemoveLetters')}</small></div>
          : <ul className="mention-list" role="listbox" aria-label={tr('chat-view.agentsAndDepartments')}>{suggestions.map((a, i) => <Fragment key={a.key}>
          {i === 0 && <li role="presentation" className="mention-group">{mentionShown.title === 'closest' ? tr('chat-view.closestNames') : a.kind === 'agent' ? tr('chat-view.agents') : tr('chat-view.departments')}</li>}
          {i > 0 && a.kind === 'department' && suggestions[i - 1].kind !== 'department' && mentionShown.title !== 'closest' && <li role="presentation" className="mention-group">{tr('chat-view.departments')}</li>}
          <li role="option" aria-selected={i === Math.min(pick, suggestions.length - 1)}><button type="button" title={a.kind === 'department' ? (a.noHead ? tr('chat-view.hasNoHeadYetAnswers', { name: String(a.name), value: String(a.head ?? 'its first agent') }) : tr('chat-view.theHeadOfAnswers', { name: String(a.name) })) : undefined} onMouseDown={e => { e.preventDefault(); choose(a.name); }}>
            {a.kind === 'agent' ? <><AgentFace className="avatar" name={a.name} size={24}/>{a.name}<small className="mention-note">{a.department ? `${departmentName(a.department)}${a.head ? ' · head' : ''}` : a.primary ? tr('chat-view.mainAgent') : tr('chat-view.noDepartment')}</small></>
              : <><span className="mention-dept" aria-hidden="true"><UiIcon name={departmentIcon(a.department)} size={12}/></span>{a.name}<small className="mention-note">{a.noHead ? tr('chat-view.noHeadYetAnswers', { value: String(a.head ?? 'its first agent') }) : tr('chat-view.headAnswers', { head: String(a.head) })}</small></>}</button></li></Fragment>)}</ul>)}
        <textarea id="chat-input" ref={input} rows={1} dir="auto" value={s.draft} maxLength={100000}
          placeholder={running ? tr('chat-view.steerTheWorkNowOr') : agentName ? tr('chat-view.message2', { agentName: String(agentName) }) : s.turns.length ? tr('chat-view.replyOrTypeToBring') : tr('chat-view.askAnythingAddFilesOr')}
          onChange={e => controller.edit(e.target.value)} onPaste={e=>{if(e.clipboardData.files.length){e.preventDefault();void onFiles(e.clipboardData.files);}}} onKeyDown={onKeyDown} disabled={s.access === 'denied'}/>
        <div className="chat-composer-row">
          <input ref={picker} type="file" multiple hidden onChange={e => void onFiles(e.target.files)}
            accept=".txt,.md,.pdf,application/pdf,.csv,.json,.yml,.yaml,.xml,.toml,.ini,.log,.ts,.tsx,.js,.jsx,.mjs,.cjs,.py,.rb,.go,.rs,.java,.php,.sh,.sql,.html,.css,text/*,image/png,image/jpeg,image/gif,image/webp"/>
          {!s.activeId && onChooseContext && <ProjectChip controller={controller} onNewProject={folder => setProjectSheet({ id: null, folder })}/>}
          <PlusButton onFiles={() => picker.current?.click()} onLong={() => setLongDraft(true)}/>
          <ModeButton value={s.mode} onChange={m => void controller.setMode(m)} open={popover === 'mode'} setOpen={v => setPopover(v ? 'mode' : null)}/>
          <span className="composer-spacer"/>
          {!meetingMeta && s.agents.length > 0 && <WhoButton team={{ id: '', name: (s.activeId ? convAgentName : s.agents.find(a => a.primary)?.name) ?? tr('chat-view.mainAgent'), department: departmentOf(convAgentId) }}
            agents={s.agents.filter(a => s.activeId ? (a.id !== convAgentId && !(a.primary && !convAgentId)) : !a.primary).map(a => ({ id: a.id, name: a.name, department: a.department }))}
            value={s.activeId ? s.replyAgent : s.agentId} label={s.activeId ? convAgentName : tr('chat-view.team')}
            onChange={id => (s.activeId ? controller.setReplyAgent(id) : controller.selectAgent(id))} open={popover === 'who'} setOpen={v => setPopover(v ? 'who' : null)}/>}
          {owner && <ModelButton controller={controller} client={phone ? null : client} open={popover === 'model'} setOpen={v => { if (!v) resend.current = false; setPopover(v ? 'model' : null); }} onPicked={() => { if (resend.current && lastUser) { resend.current = false; void controller.send(lastUser.content); } }}/>}
          {/* CHAT-VOICE-01: in a chat with Main Agent the microphone records voice messages (right-click dictates); elsewhere it dictates. */}
          {/* P57: on the phone the mic takes the send button's place while the box is empty (no dictation: the keyboard has its own). */}
          {mic && (client && owner && mode === 'live' && !meetingMeta && (!phone || (!running && !s.draft.trim() && !s.attachments.length)) ? <VoiceRecordButton controller={controller} mic={mic} disabled={running || s.starting}/> : phone ? null : <MicButton mic={mic}/>)}
          {client && owner && mode === 'live' && !meetingMeta && <ChatVoice client={client} controller={controller} active={active} onOpenVoiceSettings={onOpenVoiceSettings}/>}
          {running && !s.draft.trim()
            ? <button type="button" className="round-button stop" onClick={() => void controller.stop()} disabled={s.stopping} aria-label={s.stopping ? tr('chat-view.stopping') : tr('chat-view.stopTheReply')}><UiIcon name="stop" size={10}/></button>
            : <button type="submit" className="round-button" disabled={(!s.draft.trim() && !s.attachments.length) || s.access === 'denied'} aria-label={busy ? tr('chat-view.queueTheMessage') : tr('chat-view.send')}><UiIcon name="arrow-up" size={15}/></button>}
        </div>
      </form>
      </>}
    </div>
    </MeetingPanels>
    {terminal && termOpen && <section className="chat-terminal" aria-label={tr('chat-view.terminal')}><TerminalPane tabs={terminal.tabs} prefs={terminal.prefs} projectId={folderProject} maximized={maximized} onToggleMax={() => setMaximized(v => !v)} onClose={() => { setMaximized(false); setTermOpen(false); }}/></section>}
  </div>
  {pane === 'details' ? <ChatDetails controller={controller} client={client} recall={recallCtl}
      readBy={client && owner && project ? <ChatReadBy key={project.id} client={client} project={{ id: project.id, slug: project.slug }} onOpenAgentMemory={onOpenAgentMemory}/> : undefined}
      face={client && owner && mode === 'live' ? <AgentFaceCard client={client} controller={controller} onAvatarSettings={() => (onOpenAvatarSettings ?? onOpenVoiceSettings)?.()}/> : undefined} onSettings={onAddConnector} onSignIn={onSetUpModel} onClose={() => setPane(null)} folderAsks={folderAsks} onReviewAsk={id => approvalDock.show?.(id)}
      memoryCard={s.activeId ? <>{recallCtl && <HandoffCard c={recallCtl} agentId={convAgentId || s.agentId || s.agents[0]?.id || ''} agentName={convAgentName}/>}{memCtl && <ChatMemoryCard controller={memCtl} onOpen={onOpenMemory}/>}</> : undefined}
      resultsExtra={withRunNotes(project?.folder && s.git?.branch ? <GitHubCard git={s.git} pr={owner && client ? { client, projectId: project.id, conversationId: s.activeId } : undefined} onRefresh={() => void controller.refreshGit()}/> : undefined, p8 && owner && client && s.runId ? <ChatRunNotes client={client} runId={s.runId}/> : undefined)}
      placeExtra={client && owner && project ? <>{<GenVRChatPlace key={project.id} client={client} chatProjectId={project.id} projectName={project.name}/>}{project.folder ? <details className="details-more"><summary>{tr('chat-view.codingSessionsInThisFolder')}</summary><CodingSessions key={project.id + ':' + project.folder} client={client} controller={controller} folder={project.folder}/></details> : null}</> : undefined}
      onOpenPane={(p, file) => { if (p === 'terminal') setTermOpen(true); else { setPane(p); if (p === 'files' && file) void panes?.openFile(file); } }} onStop={() => void controller.stopAll()}
      onSchedule={() => setScheduleOpen(true)} onAddFolder={() => project && setProjectSheet({ id: project.id })} onChooseFolder={!s.activeId || !s.turns.length ? () => setProjectSheet({ id: null }) : undefined} onOpenMemory={project && onOpenProjectMemory ? () => onOpenProjectMemory({ id: project.id, slug: project.slug }) : onOpenMemoryPage} onOpenRules={onOpenProjectRules ? () => onOpenProjectRules(project?.id ?? null, null) : undefined} onContinue={() => setChatSheet('continue')} focusPart={focusPart}
      switcher={<PaneSwitch items={paneButtons} pane={pane} onPane={setPane}/>}/>
    : pane === null && (!compact || sideWide) && !phone && <DetailsRail controller={controller} client={client} onOpen={openPart}/>}
  {pane === 'people' && meetingMeta && client && <MeetingPeople key={meetingMeta.id} client={client} meeting={meetingMeta} inviteRequest={inviteRequest} onChanged={m => { setMeetingMeta(m); controller.meetingChanged(); }} onAnswer={a => controller.setMeetingReplyAgent(a)} onClose={() => setPane(null)}/>}
  {phone && pane !== null && <button type="button" className="phone-scrim" aria-label={tr('chat-view.closeTheDetails')} onClick={() => setPane(null)}/>}
  {scheduleOpen && client && s.activeId && <ScheduleSheet client={client} chatId={s.activeId} onClose={() => setScheduleOpen(false)}/>}
  {pane === 'tasks' && <aside className="chat-panel chat-pane" aria-label={tr('chat-view.tasks')} onKeyDown={e => { if (e.key === 'Escape' && !e.defaultPrevented) setPane(null); }}><PaneSwitch items={paneButtons} pane={pane} onPane={setPane}/>
    <ChatTasksPanel tasks={allTasks} focus={tasksFocus} running={runningHere} ended={endedHere} memory={memoryHere}
      board={cardsCtl ? <ChatCards controller={cardsCtl} nameOf={id => s.agents.find(a => a.id === id)?.name ?? tr('chat-view.formerAgent')} onOpen={onOpenCard}/> : undefined}
      onGoTo={goToTurn} onDraft={text => { const d = controller.getSnapshot().draft.trim(); controller.edit(d ? `${d}\n\n${text}` : text); }} onStop={() => void controller.stopAll()}
      onAddToBoard={canBoard ? () => openCardForm() : undefined} onOpenSession={id => void controller.open(id)}/>
  </aside>}
  {panes && (pane === 'changes' || pane === 'files') && <aside className="chat-panel chat-pane" aria-label={pane === 'changes' ? tr('chat-view.changes') : tr('chat-view.files')} onKeyDown={e => { if (e.key === 'Escape') setPane(null); }}><PaneSwitch items={paneButtons} pane={pane} onPane={setPane}/>
    {pane === 'changes' ? <ChangesPane panes={panes} client={client} folder={project?.folder ?? null}/> : <FilesPane panes={panes} onOpenCode={onOpenCode&&project?.folder?file=>onOpenCode(project.folder!,file):undefined}/>}
  </aside>}

  <ContextMenu menu={fileCtl.menu} onClose={fileCtl.close}/>
  <Notice toast={avatarToast} onUndo={() => { const t = avatarToast?.then; setAvatarToast(null); t?.(); }} onDone={id => setAvatarToast(t => t?.id === id ? null : t)}/>
  </div></FileRefsContext.Provider></MomentsContext.Provider></MarkdownActionsContext.Provider></MeetingUndoContext.Provider>;
}

const PHONE_OFF = /^(Open in a new window|Open in Code|Continue in another folder)/;
const TERMINAL_APPS = CODING_APPS.map(a => ({ id: a.id, get label() { return a.words.chatName; } }));
type TerminalApp = (typeof TERMINAL_APPS)[number];

/** Which coding app answers (if any), with its chosen model: `subscription:<app>[:<session>][/<model>]`. */
export function whoAnswers(model: string, models: readonly ModelOption[]): { app: TerminalApp | null; base: string; variant: string; text: string } {
  const [base, variant = ''] = model.split('/');
  const app = model.startsWith('subscription:') ? TERMINAL_APPS.find(a => base === a.id || base.startsWith(`${a.id}:`)) ?? null : null;
  if (!app) return { app: null, base: '', variant: '', text: '' };
  const label = variant ? models.find(m => m.id === app.id)?.variants?.find(v => v.id === variant)?.label ?? variant : '';
  return { app, base, variant, text: [app.label, base !== app.id ? tr('chat-view.previousSession') : '', label].filter(Boolean).join(' · ') };
}



function SessionDisclosure({title,icon,summary,children}:{title:string;icon:UiIconName;summary?:ReactNode;children:ReactNode}){return <details className="session-disclosure"><summary><UiIcon name={icon} size={15}/><span>{title}</span>{summary&&<small>{summary}</small>}<UiIcon name="chevron" size={12}/></summary><div className="session-disclosure-body">{children}</div></details>;}

function ContextUsage({c,keys}:{c:ChatRecallController;keys:readonly string[]}){useSyncExternalStore(c.subscribe,c.getSnapshot,c.getSnapshot);const trace=c.latest(keys);if(!trace||!trace.context.numCtx||!trace.context.promptTokens)return <span>{tr('chat-view.noMeasurement')}</span>;const value=Math.min(100,Math.round(trace.context.promptTokens/trace.context.numCtx*100));return <span className="session-context-usage"><span>{value}%</span><meter min={0} max={100} value={value} aria-label={tr('chat-view.measuredContextWindowUsage')} title={tr('chat-view.ofTokens', { promptTokens2: String(trace.context.promptTokens.toLocaleString()), numCtx2: String(trace.context.numCtx.toLocaleString()) })}/></span>;}

/** Details › Context of the newest reply that has a trace. */
function RecallContext({ c, keys }: { c: ChatRecallController; keys: readonly string[] }) {
  useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  return <ContextCard trace={c.latest(keys)} c={c}/>;
}

/** The branch against GitHub: upstream, ahead/behind (last known state, offline), last commit, links to open on github.com. */
function GitHubCard({ git, pr, onRefresh }: { git: NonNullable<ReturnType<ConversationsController['getSnapshot']>['git']>; pr?: PrSource; onRefresh: () => void }) {
  const gh = git.github;
  const live = usePullRequest(gh && git.upstream ? pr : undefined, git.branch);
  const when = git.lastCommit?.date ? new Date(git.lastCommit.date) : null;
  // CH8: the branch, its pull request, the repository and the last commit as quiet rows (tile · name · one muted line).
  const sync = git.upstream ? `${git.upstream}${git.ahead !== null && git.ahead !== undefined ? ` · ↑${git.ahead} ↓${git.behind ?? 0}` : ''}` : tr('chat-view.notOnGithubYetNeverPushed');
  const note = [git.upstream && (git.ahead ?? 0) > 0 ? tr('chat-view.commitsOnlyOnThisComputer', { count: git.ahead ?? 0 }) : '',
    (git.behind ?? 0) > 0 ? tr('chat-view.githubHasNewerCommits', { count: git.behind ?? 0 }) : ''].filter(Boolean).join(' ');
  return <section className="git-rows" aria-label={gh ? 'GitHub' : tr('chat-view.git')} title={live ? tr('chat-view.countsAreFromTheLast') : tr('chat-view.countsAreFromTheLast2')}>
    {live && <div className="details-row"><span className="details-icon git-tile" data-state={live.pr?.state ?? 'none'}><UiIcon name="pr" size={13}/></span>
      <span className="pop-text">{live.pr
        ? <><b title={live.pr.title}><a href={live.pr.url} target="_blank" rel="noopener noreferrer">{live.pr.title || `#${live.pr.number}`}</a></b><small>{trn('chat-view.pullRequest', { number: live.pr.number, span: <span className="pr-state" data-state={live.pr.state}>{tr(PR_WORD[live.pr.state]).toLowerCase()}</span> })}{live.pr.checks && <> · {tr(CHECKS_WORD[live.pr.checks]).toLowerCase()}</>}</small></>
        : <><b>{live.unavailable ? tr('chat-view.pullRequestStateUnavailable') : tr('chat-view.noPullRequestYet')}</b><small dir="ltr">{git.branch}</small></>}</span>
      {live.pr?.checks && <span className="pr-checks" data-checks={live.pr.checks} title={tr(CHECKS_WORD[live.pr.checks])}><span className="pr-dot" aria-hidden="true"/></span>}</div>}
    <div className="details-row"><span className="details-icon git-tile"><UiIcon name="branch" size={13}/></span>
      <span className="pop-text"><b dir="ltr">{git.branch}</b><small dir="ltr">{sync}</small></span>
      <button type="button" className="row-tool" aria-label={tr('chat-view.reloadGitStatus')} title={tr('chat-view.reload')} onClick={onRefresh}><UiIcon name="refresh" size={11}/></button></div>
    {gh && <div className="details-row"><span className="details-icon git-tile"><UiIcon name="globe" size={13}/></span>
      <span className="pop-text"><b dir="ltr"><a href={gh.repoUrl} target="_blank" rel="noopener noreferrer">{gh.owner}/{gh.repo}</a></b><small>GitHub</small></span></div>}
    {git.lastCommit && <div className="details-row" title={`${git.lastCommit.author}${when ? ` · ${when.toLocaleString(dateLocale())}` : ''}`}><span className="details-icon git-tile"><UiIcon name="check" size={13}/></span>
      <span className="pop-text"><b dir="auto">{git.lastCommit.subject}</b><small dir="ltr"><code>{git.lastCommit.hash}</code> · {git.lastCommit.author}</small></span></div>}
    {pr?.conversationId && <OtherBranches src={pr} branch={git.branch}/>}
    {note && <p className="git-note">{note}</p>}
    {gh && (gh.branchUrl || gh.compareUrl) && <div className="git-links">
      {gh.branchUrl && <a className="link-button" href={gh.branchUrl} target="_blank" rel="noopener noreferrer">{tr('chat-view.openBranch')}</a>}
      {gh.compareUrl && <a className="link-button" href={gh.compareUrl} target="_blank" rel="noopener noreferrer" title={tr('chat-view.compareWithAndOpenA', { defaultBranch: String(git.defaultBranch), branch: String(git.branch) })}>{tr('chat-view.comparePullRequest')}</a>}
    </div>}
  </section>;
}

/** CHAT-BRANCHES-01: the other folders this chat's agents work in (the project's added folders), each with its own branch
 *  and pull request, so the panel shows every branch really being worked on, not only the project folder's. */
type WorkBranch = { name: string; main: boolean; git: { branch: string | null }; pr: PrLive['pr'] };
function OtherBranches({ src, branch }: { src: PrSource; branch: string | null }) {
  const [rows, setRows] = useState<WorkBranch[]>([]);
  const { client, conversationId } = src;
  useEffect(() => {
    let on = true;
    void client.request({ method: 'GET', path: `/api/chat/conversations/${conversationId}/branches` } as never)
      .then((r) => { if (on) setRows(r.status === 200 && Array.isArray((r.body as { branches?: unknown }).branches) ? ((r.body as { branches: WorkBranch[] }).branches).filter((b) => !b.main && b.git.branch) : []); })
      .catch(() => { if (on) setRows([]); });
    return () => { on = false; };
  }, [client, conversationId, branch]);
  return <>{rows.map((b) => <div key={`${b.name}:${b.git.branch}`} className="details-row" title={b.name}>
    <span className="details-icon git-tile" data-state={b.pr?.state ?? 'none'}><UiIcon name={b.pr ? 'pr' : 'branch'} size={13}/></span>
    <span className="pop-text"><b dir="ltr">{b.pr ? <a href={b.pr.url} target="_blank" rel="noopener noreferrer">{b.git.branch}</a> : b.git.branch}</b>
      <small><span dir="ltr">{b.name}</span> · {b.pr ? trn('chat-view.pullRequest', { number: b.pr.number, span: <span className="pr-state" data-state={b.pr.state}>{tr(PR_WORD[b.pr.state]).toLowerCase()}</span> }) : tr('chat-view.noPullRequestYet')}</small></span>
  </div>)}</>;
}

const PR_WORD = { open: 'chat-view.prOpen', merged: 'chat-view.prMerged', closed: 'chat-view.prClosed', draft: 'chat-view.prDraft' } as const;
const CHECKS_WORD = { passing: 'chat-view.checksPass', pending: 'chat-view.checksRunning', failing: 'chat-view.checksFail' } as const;
type PrLive = { pr: { number: number; title: string; state: keyof typeof PR_WORD; url: string; checks: keyof typeof CHECKS_WORD | null } | null; unavailable?: true };
/** Where the pull request is read: the open chat's own work folder (its task branch), else the project's folder. */
type PrSource = { client: SessionClient; projectId: string; conversationId?: string | null };
/** CH8: the branch's pull request (owner only): read when the card shows, when the branch changes and when the window comes back. */
function usePullRequest(src: PrSource | undefined, branch: string | null): PrLive | null {
  const [live, setLive] = useState<PrLive | null>(null);
  const client = src?.client, projectId = src?.projectId, conversationId = src?.conversationId ?? null;
  useEffect(() => {
    if (!client || !projectId) { setLive(null); return; }
    let on = true;
    const load = async () => {
      try { const r = await client.request({ method: 'GET', path: conversationId ? `/api/chat/conversations/${conversationId}/pr` : `/api/chat/projects/${projectId}/pr` } as never); if (on) setLive(r.status === 200 ? r.body as PrLive : { pr: null, unavailable: true }); }
      catch { if (on) setLive({ pr: null, unavailable: true }); }
    };
    void load();
    const focus = () => { if (document.visibilityState === 'visible') void load(); };
    window.addEventListener('focus', focus); document.addEventListener('visibilitychange', focus);
    return () => { on = false; window.removeEventListener('focus', focus); document.removeEventListener('visibilitychange', focus); };
  }, [client, projectId, conversationId, branch]);
  return live;
}

/** CHAT-VOICE-01: the text of a voice message whose words could not be written out (the controller uses the same). */
const VOICE_MESSAGE_TEXT = '(Voice message)';

/** Dictation: record, then the words land in the composer (transcribed on this computer). */
function MicButton({ mic }: { mic: MicController }) {
  const m = useSyncExternalStore(mic.subscribe, mic.getSnapshot, mic.getSnapshot);
  // Shown only when speech-to-text is set up on this computer (nothing to fix from here otherwise).
  if (m.phase === 'unknown' || m.phase === 'off') return null;
  const clock = `${Math.floor(m.seconds / 60)}:${String(m.seconds % 60).padStart(2, '0')}`;
  return <span className="composer-mic">
    {m.error && <span className="mic-error" role="alert">{m.error}</span>}
    {m.phase === 'recording' && <><span className="mic-clock" aria-live="polite"><i className="mic-dot" aria-hidden="true"/><span className="mic-status">{tr('chat-view.listening')}</span>{clock}</span>
      <button type="button" className="row-tool" aria-label={tr('chat-view.discardTheRecording')} title={tr('chat-view.discard')} onClick={() => void mic.cancel()}><UiIcon name="close" size={11}/></button></>}
    {m.phase === 'transcribing' && <span className="mic-clock" aria-live="polite"><span className="mic-status">{tr('chat-view.writingItDown')}</span></span>}
    <button type="button" className="tool mic-button" data-phase={m.phase} disabled={m.phase === 'transcribing'}
      aria-label={m.phase === 'recording' ? tr('chat-view.stopAndTurnIntoText') : m.phase === 'transcribing' ? tr('chat-view.turningSpeechIntoText') : tr('chat-view.dictate')}
      title={m.phase === 'recording' ? tr('chat-view.stopAndTurnIntoText') : m.phase === 'transcribing' ? tr('chat-view.turningSpeechIntoText2') : tr('chat-view.dictateSpeechToTextOn')}
      onClick={() => void (m.phase === 'recording' ? mic.stop() : mic.start())}>
      {m.phase === 'recording' ? <UiIcon name="stop" size={11}/> : m.phase === 'transcribing' ? <span className="pulse" aria-hidden="true"/> : <UiIcon name="mic" size={16}/>}
    </button>
  </span>;
}

/** Where this conversation works: project, folder, git branch and repository. */
/** CHAT-BUILD-01 follow-up: rename the open chat from its ⋯ menu. */
function RenameSheet({ title, onClose, onSave }: { title: string; onClose: () => void; onSave: (title: string) => void }) {
  const [value, setValue] = useState(title);
  return <Sheet title={tr('chat-view.renameChat')} onClose={onClose} actions={<>
    <button type="button" onClick={onClose}>{tr('chat-view.cancel')}</button>
    <button type="button" className="primary" onClick={() => onSave(value)}>{tr('chat-view.rename')}</button></>}>
    <form onSubmit={e => { e.preventDefault(); onSave(value); }}><input autoFocus aria-label={tr('chat-view.chatName')} value={value} maxLength={120} onChange={e => setValue(e.target.value)}/></form>
  </Sheet>;
}

/** CHAT-PRO-02 F: "Export" — the conversation as a Markdown file, optionally with a summary of the tool calls. */
function ExportMenu({ client, conversationId, disabled, openKey = 0, bare = false }: { client: SessionClient; conversationId: string; disabled: boolean; openKey?: number; bare?: boolean }) {
  const [open, setOpen] = useState(false);
  useEffect(() => { if (openKey) { setOpen(true); } }, [openKey]);
  const [tools, setTools] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const run = async () => {
    setBusy(true); setNote(null);
    const r = await exportConversation(client, conversationId, tools);
    setBusy(false);
    setNote(r.ok ? exportNote(r.file) : r.message);
  };
  return <span className="chat-export">
    {!bare && <button type="button" className="tool chat-export-button" aria-expanded={open} aria-haspopup="dialog" aria-label={tr('chat-view.export2')} title={tr('chat-view.exportAsMarkdown')}
      onClick={() => { setOpen(v => !v); setNote(null); }}><UiIcon name="download" size={14}/></button>}
    {open && <div className="chat-export-pop" role="dialog" aria-label={tr('chat-view.exportThisConversation')} onKeyDown={e => { if (e.key === 'Escape') setOpen(false); }}>
      <strong>{tr('chat-view.exportAsMarkdown')}</strong>
      <label className="chat-export-check"><input type="checkbox" checked={tools} onChange={e => setTools(e.target.checked)}/> {tr('chat-view.includeToolCallsCollapsedSummary')}</label>
      <p className="chat-export-hint">{tr('chat-view.yourMessagesAndTheAgents')}</p>
      <div className="chat-export-actions">
        <button type="button" className="primary" disabled={busy} onClick={() => void run()}>{busy ? tr('chat-view.preparing') : tr('chat-view.downloadMd')}</button>
        <button type="button" className="link-button" onClick={() => setOpen(false)}>{tr('chat-view.close')}</button>
      </div>
      {disabled && !note && <p className="chat-export-hint">{tr('chat-view.theAgentIsStillAnswering')}</p>}
      {note && <p className="chat-export-note" role="status">{note}</p>}
    </div>}
  </span>;
}

/** CH1/CH8: the side panel's three views, a switch with their names on its top (not a row of buttons in the chat). */
function PaneSwitch({ items, pane, onPane }: { items: { name: PaneName; icon: UiIconName; label: string; badge?: number; dot?: boolean }[]; pane: PaneName | null; onPane: (p: PaneName) => void }) {
  return <div className="pane-switch" role="radiogroup" aria-label={tr('chat-view.sidePanelView')}>{items.map(b =>
    <button key={b.name} type="button" role="radio" aria-checked={pane === b.name} title={b.name === 'tasks' ? 'Tasks (⌥⌘T)' : b.label} onClick={() => onPane(b.name)}>{b.label}
      {b.badge ? <span className="pane-badge" aria-label={tr('chat-view.forYou', { badge: String(b.badge), value: tr('chat-view.waitVerb', { count: b.badge }) })}>{b.badge}</span> : b.dot ? <span className="pane-dot" aria-label={tr('chat-view.workIsRunning')}/> : null}</button>)}</div>;
}


/** The user's message: right-aligned, pinned while its answer scrolls; long text folds. */
/** CH2: an image sent in this chat, read from the chat (never from the internet). */
function ChatImage({ id, name }: { id: string; name: string }) {
  const { client, conversationId } = useContext(MomentsContext);
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (!client || !conversationId) return;
    let live = true;
    void client.request({ method: 'GET', path: `/api/chat/conversations/${conversationId}/images/${id}` } as never)
      .then(r => { const v = (r.body as { image?: { type: string; data: string } } | null)?.image; if (live && r.status === 200 && v) setSrc(`data:${v.type};base64,${v.data}`); }).catch(() => undefined);
    return () => { live = false; };
  }, [client, conversationId, id]);
  return src ? <img className="user-image" src={src} alt={name} title={name}/> : <span className="user-image placeholder" title={name}><UiIcon name="image" size={14}/></span>;
}

function UserMessage({ turn, onRemember, onKey, onEdit, highlight, tagNames = [] }: { turn: Turn; onRemember?: () => void; onKey?: (id: string) => void; onEdit?: (text: string) => void; highlight?: boolean; tagNames?: readonly string[] }) {
  const [open, setOpen] = useState(false);
  // CH2: files sent with the message show as chips in the bubble, not as their text.
  const { text, files } = splitAttached(turn.content);
  // The pinned bubble stays short (3 lines) so the answer under it stays readable.
  // CHAT-VOICE-01: a voice message shows its player; its words are one click away.
  const voice = turn.parts.find(p => p.kind === 'voice');
  const long = !voice && (text.length > 220 || text.split('\n').length > 3);
  return <div className="chat-user" data-pending={turn.pending || undefined} data-message-id={turn.key} data-highlight={highlight || undefined}>
    <div className="user-bubble" data-folded={long && !open || undefined}>
      <p className="sr-only">{tr('chat-view.you')}</p>
      {voice ? <VoiceBubble id={voice.id} seconds={voice.seconds} from="owner" text={text === VOICE_MESSAGE_TEXT ? '' : text}/> : <div className="turn-text" dir="auto">{splitSecrets(text).map((p, i) => p.kind === 'text' ? splitTags(p.text, tagNames).map((x, j) => x.tag ? <span key={`${i}-${j}`} className="chat-tag">{x.text}</span> : x.text)
        : <SecretChip key={i} type={p.type} id={p.id} onOpen={onKey}/>)}</div>}
      {files.length > 0 && <span className="user-files">{files.map(f => <span key={f.name} className="user-file" title={tr('chat-view.kb', { name: String(f.name), kb: String(f.kb) })}><UiIcon name="file" size={12}/>{f.name}</span>)}</span>}
      {turn.parts.map((p, i) => p.kind === 'images' ? <div key={i} className="user-images">{p.images.map(img => <ChatImage key={img.id} id={img.id} name={img.name}/>)}</div> : null)}
    </div>
    <div className="user-actions">
      {long && <button type="button" className="chat-more" onClick={() => setOpen(v => !v)}>{open ? tr('chat-view.showLess') : tr('chat-view.showAll')}</button>}
      {onEdit && <button type="button" className="ghost-action" aria-label={tr('chat-view.editAndSendAgain')} title={tr('chat-view.editInAnEmptyBox')} onClick={() => onEdit(text)}><UiIcon name="pencil" size={14}/></button>}
      <Copy text={text} label={tr('chat-view.copy')}/>
      {onRemember && <RememberButton onClick={onRemember}/>}
    </div>
  </div>;
}

/** CHAT-SECRETS-01: a secret of the message, kept in the key store; the chip opens the saved keys. */
function SecretChip({ type, id, onOpen }: { type: string; id: string; onOpen?: (id: string) => void }) {
  const label = `${secretLabel(type)} saved securely`;
  const body = <><UiIcon name="lock" size={11}/>{label}</>;
  return onOpen
    ? <button type="button" className="secret-chip" title={tr('chat-view.storedEncryptedInTheKey')} onClick={() => onOpen(id)}>{body}</button>
    : <span className="secret-chip" title={tr('chat-view.storedEncryptedInTheKey2')}>{body}</span>;
}

const isCompanyCode = (code: string | undefined): code is ProviderCode => (PROVIDER_CODES as readonly string[]).includes(code ?? '');
/** One assistant turn: live parts in order while running; work folded once finished. */
function AssistantTurn({ turn, company, problem, last, onRetry, writer, writerDepartment, writerRole, recovery, onSuggest, onOpenCard, onRemember, proposals, highlight, recall, onWrongPlace, offerCard, projectCard }: { onOpenCard?: (boardId: string, cardId: string) => void; offerCard?: (offer: ComputerOffer) => ReactNode; projectCard?: (ask: ProjectAsk) => ReactNode; turn: Turn; /** The company from the Store that wrote it. */ company?: ReturnType<typeof companyModel>; /** The card of a company from the Store that could not answer. */ problem?: (retry?: () => void) => ReactNode; last: boolean; onRetry?: () => void; writer?: string; writerDepartment?: string | null; writerRole?: string; recovery?: ReactNode; onSuggest?: (s: CardSuggestion) => void; onRemember?: (text: string) => void; proposals?: ReactNode; highlight?: boolean; recall?: ChatRecallController | null; onWrongPlace?: (m: { id: string; text: string; drawerId: string }) => void }) {
  const live = turn.status === 'running';
  const plan = planOf(turn);
  const suggestions = turnSuggestions(turn.parts);
  const choice = turnChoice(turn.parts);
  const storeCards = turnStoreCards(turn.parts);
  const plannerPosts = turnPlannerPosts(turn.parts);
  const voiceSetup = turnVoiceSetup(turn.parts);
  const sessions = turnSessions(turn.parts);
  const { onOpenTasks, taskFor, setStepSlot } = useContext(MomentsContext);
  const taskView = taskFor?.(turn.key);
  const offer = turnOffer(turn.parts);
  const projectAsk = turnProjectAsk(turn.parts);
  // The company's card already says why it stopped; the stop line would say it twice.
  const own = problem ? turn.parts.filter(p => p.kind !== 'notice' || p.code !== 'run_stopped') : turn.parts;
  const allParts = plan || suggestions.length || choice || sessions.length || offer || projectAsk ? withoutPlan(own) : own;
  // CHAT-TIDY-01: the question card says it waits; the backend's stand-in line "Waiting for your choice." is not shown too.
  const parts = choice ? allParts.filter(p => !(p.kind === 'text' && p.text.trim() === 'Waiting for your choice.')) : allParts;
  // CHAT-LIVE-01 (LW1): while it runs, the steps so far come from the live preview (the checked parts replace them at the end).
  const liveSteps = live && parts.length === 0 ? liveCalls(turn.previewSteps) : [];
  const phase = livePhase(turn);
  const { work, answer } = splitWork(parts.filter(p => p.kind !== 'voice'));
  // CHAT-VOICE-01: asked by voice, the answer is a voice message; its text is one click away.
  const spoken = turn.parts.find((p): p is Extract<Part, { kind: 'voice' }> => p.kind === 'voice');
  // CHAT-VOICE-01: while the answer's voice is made (or if it failed) the state sits under this answer.
  const voiceState = useVoiceReplyStatus(turn.runId ?? undefined);
  const tools = toolCount(parts);
  const touched = replyFiles(turn.parts), paths = touched.map(f => f.path);
  const answerText = answer.filter(p => p.kind === 'text').map(p => (p as { text: string }).text).join('');
  const [quiet, since] = useQuiet(turn, live);
  return <ReplyPathsContext.Provider value={paths}><article className="chat-assistant" aria-busy={live || undefined} data-message-id={turn.key} data-highlight={highlight || undefined}>
    {/* CH1/CH2: who wrote it, their role and the time, beside their face. */}
    {writer ? <p className="reply-writer"><AgentFace className="avatar" name={writer} agentId={turn.agentId} size={32} live={last}/><span className="reply-writer-name">{writer}</span><DepartmentBadge department={writerDepartment}/>{(writerRole || turn.at) && <span className="reply-meta">{[writerRole, turn.at ? clockTime(turn.at) : ''].filter(Boolean).map(x => ` · ${x}`).join('')}</span>}{company && <span className="reply-company"><CompanyMark id={company.company} size={14}/>{company.name} · {company.label}</span>}</p> : <p className="sr-only">{tr('chat-view.agent')}</p>}
    {live
      ? <>{parts.map((p, i) => <PartView key={i} part={p} live last={i === parts.length - 1}/>)}
        {/* CHAT-BUILD-01 stage 5: the reply as it is written (checked text replaces it at the end). */}
        {!parts.some(p => p.kind === 'text') && turn.preview && <div className="chat-prose turn-text md-host chat-live" aria-live="off"><Markdown text={turn.preview}/><span className="orb-caret" aria-hidden="true"/></div>}
        {liveSteps.length > 0 && <ToolStep calls={liveSteps} live/>}
        {/* CHAT-TIDY-01 RT1 (D1): the steps sit in a quiet card under the message, above the live line. */}
        {plan && taskView && <StepCard task={taskView} live onOpen={onOpenTasks} askSlot={setStepSlot}/>}
        {(quiet || parts.length === 0) && <WorkingRow since={since} label={parts.length && !turn.previewSteps ? tr('chat-view.working') : phase.verb} target={phase.target}/>}</>
      : <>
        {tools > 0
          ? <WorkedRow parts={work} ms={turn.durationMs}/>
          : work.map((p, i) => <PartView key={i} part={p}/>)}
        {/* CH1: the plan's quiet line comes after the work row. */}
        {/* CHAT-LIVE-01: a finished reply keeps its plan as one line that opens to the steps (the box above is for live work). */}
        {plan && taskView && <StepCard task={taskView} live={false} ms={turn.durationMs} onOpen={onOpenTasks}/>}
        {/* CHAT-BUILD-01 stage 5: hand-offs, what waits for you and notices stay in view when the work is folded. */}
        {/* CH6: a hand-off to a sub-agent of someone handed work in the same reply sits inside that person's card. */}
        <HandOffs calls={work.flatMap(p => (p.kind === 'tools' ? p.calls : [])).filter(c => c.name === 'team_delegate')}/>
        {work.flatMap(p => (p.kind === 'tools' ? p.calls : [])).filter(c => c.approvalId && c.name !== 'team_delegate').map(c => <ApprovalCard key={`p${c.id}`} call={c} who={writer}/>)}
        {tools > 0 && work.filter(p => p.kind === 'steer' || p.kind === 'notice').map((p, i) => <PartView key={`n${i}`} part={p}/>)}
        {spoken ? <VoiceBubble id={spoken.id} seconds={spoken.seconds} from="agent" text={speakable(answerText)}>{answer.length ? <div className="voice-text">{answer.map((p, i) => <PartView key={`a${i}`} part={p}/>)}</div> : undefined}</VoiceBubble>
          : answer.map((p, i) => <PartView key={`a${i}`} part={p}/>)}
        {!spoken && voiceState && <div className="voice-reply-state" data-kind={voiceState.kind} role="status"><UiIcon name={voiceState.kind === 'making' ? 'mic' : 'alert'} size={13}/><span>{voiceState.kind === 'making' ? tr('chat.makingTheVoice') : voiceState.message ?? tr('chat.voiceFailed')}</span></div>}
        {turn.changes && <ChangesLine turn={turn} messageId={turn.key}/>}
        {turn.status === 'error' && problem?.(last ? onRetry : undefined)}
        {turn.status === 'error' && !problem && !isCompanyCode(turn.code) && <div className="chat-error" role="alert">
          <span className="chat-state-mark" data-kind="fail" aria-hidden="true"><svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="9"/><path d="M7 7l6 6M13 7l-6 6"/></svg></span>
          <strong>{turn.code === 'run_interrupted' ? tr('chat-view.workInterruptedByRestart') : turn.code === 'subscription_org_blocked' ? tr('chat-view.claudeSubscriptionAccessIsDisabled') : turn.code === 'usage_limit' ? tr('chat-view.theCodingAppHitIts') : turn.code === 'lmstudio_not_running' ? tr('chat-view.lmStudioIsNotRunning') : turn.code === 'local_model_missing' ? tr('chat-view.theLocalModelIsNot') : turn.code === 'model_unavailable' ? tr('chat-view.theModelDidNotAnswer') : tr('chat-view.thisReplyDidNotFinish')}</strong>
          <span>{turn.code === 'usage_limit' ? tr('chat-view.yourPlanSUsageLimit') : turn.code === 'run_interrupted' ? tr('chat-view.yourRequestAndToolCheckpoints') : turn.code === 'subscription_org_blocked' ? tr('chat-view.yourOrganizationHasDisabledClaude') : turn.code === 'lmstudio_not_running' ? tr('chat-view.openLmStudioLoadThe') : turn.code === 'local_model_missing' ? tr('chat-view.thisAgentAnswersWithA') : turn.code === 'model_unavailable' ? tr('chat-view.theModelOrCodingApp') : tr('chat-view.somethingWentWrongBeforeThe')}</span>
          {last && onRetry && <button type="button" className="chat-error-action" onClick={onRetry}><UiIcon name="refresh" size={12}/>{turn.code === 'run_interrupted' ? tr('chat-view.continueSafely') : tr('chat-view.tryAgain')}</button>}
        </div>}
        {/* CHAT-FILES-02: a file it made, in one quiet line; what it read or changed is in its steps and in Changes. */}
        <MadeFiles files={madeFiles(touched, answerText)}/>
        {sessions.length > 0 && <SessionsCard sessions={sessions}/>}
        {choice && <ChoiceCard choice={choice} open={last}/>}
        {storeCards.length > 0 && <StoreCards items={storeCards} query={turnStoreQuery(turn.parts)}/>}
        {plannerPosts.length > 0 && !live && <PlannerPosts ids={plannerPosts}/>}
        {voiceSetup && !live && <VoiceSetupCard offer={voiceSetup}/>}
        {suggestions.map((g, i) => <CardSuggestionView key={i} suggestion={g} onCreate={onSuggest} onOpenCard={onOpenCard}/>)}
        {offer && offerCard?.(offer)}
        {projectAsk && projectCard?.(projectAsk)}
        {proposals}
        {recovery}
        <TurnFooter text={isNews(turn) ? answerText.replace(/```spec\n[\s\S]*?\n```/g, '').trim() : answerText || turn.content} ms={isNews(turn) ? null : turn.durationMs} stopped={turn.status === 'stopped'} onRemember={onRemember} recall={recall ? <RecallChip c={recall} turn={turn}/> : null}
          onAgain={last && turn.status === 'complete' && !isNews(turn) ? onRetry : undefined}/>
        {recall && <RecallPanel c={recall} turnKey={turn.key} onWrongPlace={onWrongPlace}/>}
      </>}
  </article></ReplyPathsContext.Provider>;
}

/** An agent's suggestion to put the task on the board; only the owner creates the card (in Auto it is already created). */
function CardSuggestionView({ suggestion, onCreate, onOpenCard }: { suggestion: CardSuggestion; onCreate?: (s: CardSuggestion) => void; onOpenCard?: (boardId: string, cardId: string) => void }) {
  const made = suggestion.created;
  return <section className="card-suggestion" data-state={made ? 'created' : 'suggested'} aria-label={made ? tr('chat-view.boardCardCreated') : tr('chat-view.suggestedBoardCard')}>
    <UiIcon name="board" size={13}/>
    <span className="card-suggestion-text"><span className="card-suggestion-label">{made ? tr('chat-view.cardCreated') : tr('chat-view.suggestedCard')}</span><strong dir="auto">{suggestion.title}</strong>
      {suggestion.agents.length > 0 && <small>for {suggestion.agents.join(', ')}</small>}</span>
    {made ? onOpenCard && <button type="button" className="ghost-action strong" onClick={() => onOpenCard(made.boardId, made.cardId)}>{tr('chat-view.openCard')}</button>
      : onCreate ? <button type="button" className="ghost-action strong" onClick={() => onCreate(suggestion)}>{tr('chat-view.reviewAndCreate')}</button> : <small>{tr('chat-view.theOwnerDecides')}</small>}
  </section>;
}

type CardFormSeed = { title: string; description: string; agents: string[]; priority: Priority; key: number };

/** "Add to board": pick a board and column, the title, the description and the agents the task needs. */
function ChatCardForm({ controller, seed, agents, onClose }: { controller: ChatCardsController; seed: CardFormSeed; agents: readonly { id: string; name: string }[]; onClose: () => void }) {
  const st = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const [boardId, setBoardId] = useState('');
  const [columnId, setColumnId] = useState('');
  const [title, setTitle] = useState(seed.title);
  const [description, setDescription] = useState(seed.description);
  const [picked, setPicked] = useState<string[]>(seed.agents);
  const [priority, setPriority] = useState<Priority>(seed.priority);
  useEffect(() => { void controller.loadBoards().then(id => { if (id) setBoardId(b => b || id); }); }, [controller]);
  useEffect(() => { if (st.columns.length && !st.columns.some(c => c.id === columnId)) setColumnId((st.columns.find(c => c.name.toLowerCase() === 'to do') ?? st.columns[0]).id); }, [st.columns, columnId]);
  const submit = async () => { if (await controller.create({ boardId, columnId: columnId || undefined, title, description, priority, agents: picked })) onClose(); };
  return <form className="chat-card-form" aria-label={tr('chat-view.addThisTaskToA')} onSubmit={e => { e.preventDefault(); void submit(); }}>
    <div className="chat-card-form-head"><UiIcon name="board" size={14}/><strong>{tr('chat-view.addThisTaskToA')}</strong>
      <button type="button" className="row-tool" aria-label={tr('chat-view.close')} onClick={onClose}><UiIcon name="close" size={12}/></button></div>
    <div className="chat-card-form-row">
      <label>{tr('chat-view.board')}<select value={boardId} onChange={e => { setBoardId(e.target.value); setColumnId(''); void controller.pickBoard(e.target.value); }} disabled={!st.boards.length}>
        {st.boards.length ? st.boards.map(b => <option key={b.id} value={b.id}>{b.name}</option>) : <option value="">{tr('chat-view.readingTheBoards')}</option>}</select></label>
      <label>{tr('chat-view.column')}<select value={columnId} onChange={e => setColumnId(e.target.value)} disabled={!st.columns.length}>
        {st.columns.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label>{tr('chat-view.priority')}<select value={priority} onChange={e => setPriority(e.target.value as Priority)}>
        {(['low', 'normal', 'high', 'urgent'] as const).map(p => <option key={p} value={p}>{p[0].toUpperCase() + p.slice(1)}</option>)}</select></label>
    </div>
    <label>{tr('chat-view.title')}<input value={title} maxLength={200} onChange={e => setTitle(e.target.value)} dir="auto" required/></label>
    <label>{tr('chat-view.description')}<textarea value={description} rows={3} maxLength={5000} onChange={e => setDescription(e.target.value)} dir="auto"/></label>
    {agents.length > 0 && <fieldset className="chat-card-agents"><legend>{tr('chat-view.agentsItNeeds')}</legend>
      {agents.map(a => <label key={a.id} className="chat-card-agent"><input type="checkbox" checked={picked.includes(a.id)} onChange={e => setPicked(p => e.target.checked ? [...p, a.id] : p.filter(x => x !== a.id))}/>
        <AgentFace className="avatar" name={a.name} agentId={a.id} size={24}/>{a.name}</label>)}</fieldset>}
    {st.notice && <p className="chat-card-notice" role="status">{st.notice}</p>}
    <div className="chat-card-form-actions">
      <span className="fine-print">{tr('chat-view.theCardLinksBackTo')}</span>
      <button type="button" className="ghost-action" onClick={onClose}>{tr('chat-view.cancel')}</button>
      <button type="submit" className="primary" disabled={st.saving || !boardId || !title.trim()}>{st.saving ? tr('chat-view.adding') : tr('chat-view.addCard')}</button>
    </div>
  </form>;
}

/** The board cards made from this conversation: column, agents and their progress, newest board activity. */
function ChatCards({ controller, nameOf, onOpen }: { controller: ChatCardsController; nameOf: (agentId: string) => string; onOpen?: (boardId: string, cardId: string) => void }) {
  const st = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const [more, setMore] = useState(false);
  if (!st.owner || !st.cards.length) return null;
  const shown = more ? st.cards : st.cards.slice(0, CARDS_SHOWN);
  return <>
    <h3 className="tasks-group">{tr('chat-view.onTheBoard')}</h3>
    {shown.map(c => <ChatCardBlock key={c.id} card={c} progress={st.progress} nameOf={nameOf} onOpen={onOpen}/>)}
    {st.cards.length > CARDS_SHOWN && <button type="button" className="link-button tasks-more" onClick={() => setMore(v => !v)}>
      {more ? tr('chat-view.showFewer') : tr('chat-view.showMoreCards', { count: st.cards.length - CARDS_SHOWN })}</button>}
  </>;
}

/** Board cards shown before "Show N more" in the Tasks tab. */
const CARDS_SHOWN = 5;

/** The card's place as a status colour: to do, in progress, review, done, archived. */
export function cardStage(card: Pick<ChatCard, 'column' | 'done' | 'archived'>): 'todo' | 'active' | 'review' | 'done' | 'archived' {
  if (card.archived) return 'archived';
  if (card.done) return 'done';
  const c = card.column.toLowerCase();
  return /review|check/.test(c) ? 'review' : /progress|doing|working/.test(c) ? 'active' : /done|finished/.test(c) ? 'done' : 'todo';
}

function ChatCardBlock({ card, progress, nameOf, onOpen }: { card: ChatCard; progress: ChatProgress; nameOf: (agentId: string) => string; onOpen?: (boardId: string, cardId: string) => void }) {
  // Owner 2026-12-08: a board card in the Tasks tab is one closed line (title, column); a click opens it and closes the
  // card or task that was open. Outside the Tasks tab (no shared context) it opens on its own.
  const shared = useContext(OpenCardContext);
  const [own, setOwn] = useState(false);
  const key = `card:${card.id}`;
  const expanded = shared ? shared.open === key : own;
  const toggle = () => (shared ? shared.toggle(key) : setOwn(v => !v));
  const [all, setAll] = useState(false);
  const status = card.archived ? 'archived' : card.done ? 'done' : 'open';
  const people = card.agents.map(id => ({ id, p: progress.agents.find(a => a.agentId === id) }));
  const running = people.some(x => x.p?.running);
  const recent = all ? card.activity : card.activity.slice(-3);
  return <section className="chat-card-block" data-status={status} data-open={expanded || undefined} aria-label={tr('chat-view.boardCard', { title: String(card.title) })}>
    <button type="button" className="chat-card-head" aria-expanded={expanded} title={card.title} onClick={toggle}>
      <span className="chat-card-stage" data-stage={cardStage(card)} aria-hidden="true"/>
      <span className="chat-card-title" dir="auto">{card.title}</span>
      {running && <span className="chat-card-live" aria-label={tr('chat-view.workingNow')}/>}
      <span className="chat-card-col">{card.archived ? tr('chat-view.archived') : card.done ? tr('chat-view.done') : card.column}</span>
    </button>
    {expanded && <div className="chat-card-body">
      <p className="chat-card-where-row"><span className="chat-card-where">{card.boardName}</span><span aria-hidden="true">·</span>
        <span className="chat-card-where-col">{card.archived ? tr('chat-view.archived') : card.done ? tr('chat-view.done') : card.column}</span></p>
      {people.length > 0 && <ul className="chat-card-people" aria-label={tr('chat-view.agentsOnThisCard')}>{people.map(({ id, p }) =>
        <li key={id} data-running={p?.running || undefined}>
          <AgentFace className="avatar" name={nameOf(id)} agentId={id} size={24} active={!!p?.running}/>
          <span>{nameOf(id)}</span>
          <small>{p?.running ? (p.plan?.active ? tr('chat-view.workingOn', { active: String(p.plan.active) }) : tr('chat-view.workingNow'))
            : p?.plan ? tr('chat-view.planOf', { done: String(p.plan.done), total: String(p.plan.total) }) : p?.replies ? tr('chat-view.replyCount', { count: p.replies }) : tr('chat-view.notStarted')}</small>
          {p?.plan && p.plan.total > 0 && <span className="plan-bar" aria-hidden="true"><i style={{ inlineSize: `${Math.round((p.plan.done / p.plan.total) * 100)}%` }}/></span>}
        </li>)}</ul>}
      {(card.checklist.total > 0 || card.comments > 0) && <p className="chat-card-meta">
        {card.checklist.total > 0 && <span>{trn('chat-view.checklist', { done: card.checklist.done, total: card.checklist.total })}</span>}
        {card.comments > 0 && <span>{card.comments} {card.comments === 1 ? 'comment' : 'comments'}</span>}</p>}
      {recent.length > 0 && <ol className="chat-card-activity" aria-label={tr('chat-view.boardUpdates')}>{recent.map(a =>
        <li key={a.id} data-kind={a.kind}><span dir="auto">{activityLine(a, nameOf)}</span><time>{a.createdAt.slice(5, 16).replace('T', ' ')}</time></li>)}</ol>}
      {(card.activity.length > 3 || (onOpen && !card.archived)) && <div className="chat-card-foot">
        {card.activity.length > 3 && <button type="button" className="link-button" onClick={() => setAll(v => !v)}>{all ? tr('chat-view.fewerUpdates') : tr('chat-view.allUpdates', { length: String(card.activity.length) })}</button>}
        {onOpen && !card.archived && <button type="button" className="chat-card-open" title={tr('chat-view.openOnTheBoard')} aria-label={tr('chat-view.openOnTheBoard')} onClick={() => onOpen(card.boardId, card.id)}>{tr('chat-view.open')}<UiIcon name="open" size={11}/></button>}</div>}
    </div>}
  </section>;
}


/** True when a live turn produced nothing for QUIET_MS; returns when that quiet began. */
function useQuiet(turn: Turn, live: boolean): [boolean, number] {
  const [quiet, setQuiet] = useState(false);
  const [since, setSince] = useState(() => turn.startedAt ?? Date.now());
  useEffect(() => {
    if (!live) { setQuiet(false); return; }
    setQuiet(false); const t0 = Date.now(); setSince(t0);
    const timer = setTimeout(() => setQuiet(true), QUIET_MS);
    return () => clearTimeout(timer);
  }, [turn.lastSeq, live]);
  return [quiet, since];
}

/** News Girru wrote itself: what happened, in the owner's language; the run behind it is one click away. */
const isNews = (t: Turn) => t.parts[0]?.kind === 'news';
const NEWS_ICON: Record<string, UiIconName> = { ready: 'eye', working: 'hourglass', posted: 'check', needs: 'alert', due: 'clock', done: 'check', stopped: 'close', failed: 'alert' };
function newsText(p: Extract<Part, { kind: 'news' }>): string {
  const title = p.title ?? '', count = p.count ?? 0;
  if (p.from === 'content-planner') return p.code === 'ready' ? tr('chat-moments.newsPostsReady', { count }) : p.code === 'working' ? tr('chat-moments.newsPostsWorking', { count, total: p.total ?? count }) : p.code === 'posted' ? tr('chat-moments.newsPostsOut', { count }) : p.code === 'due' ? tr('chat-moments.newsTimeToPost') : tr('chat-moments.newsPostsNeedYou');
  if (p.from === 'reminder') return tr('chat-moments.newsReminder', { title });
  if (p.from === 'schedule') return p.code === 'done' ? tr('chat-moments.newsTaskDone', { title }) : p.code === 'needs' ? tr('chat-moments.newsTaskNeedsYou', { title }) : p.code === 'stopped' ? tr('chat-moments.newsTaskStopped', { title }) : tr('chat-moments.newsTaskFailed', { title });
  return title;
}
function NewsLine({ part }: { part: Extract<Part, { kind: 'news' }> }) {
  const text = newsText(part), warn = part.code === 'needs' || part.code === 'failed';
  return text ? <p className="chat-news" data-warn={warn || undefined}><UiIcon name={part.from === 'reminder' ? 'clock' : NEWS_ICON[part.code] ?? 'info'} size={14}/><b dir="auto">{text}</b>
    {part.chatId && <button type="button" className="chat-store-btn" onClick={() => window.dispatchEvent(new CustomEvent('girru:open-place', { detail: { place: 'chat', id: part.chatId } }))}><UiIcon name="message" size={12}/>{tr('chat-moments.newsOpenItsChat')}</button>}</p> : null;
}

function PartView({ part, live = false, last = false }: { part: Part; live?: boolean; last?: boolean }) {
  if (part.kind === 'text') return part.text ? <div className="chat-prose turn-text md-host"><Markdown text={meetingSummaryText(part.text) ?? part.text}/></div> : null;
  if (part.kind === 'reasoning') return part.text.trim() ? <Thinking part={part} live={live && last && part.endedAt === undefined}/> : null;
  if (part.kind === 'steer') return <SteerLine part={part}/>;
  if (part.kind === 'notice') return <NoticeCard part={part}/>;
  if (part.kind === 'news') return <NewsLine part={part}/>;
  // AVATAR-MAKE-01: pictures the agent shows, read from the chat like the owner's own, each with its name under it.
  if (part.kind === 'images') return part.images.length ? <div className="user-images reply-images">{part.images.map(img => <figure key={img.id}><ChatImage id={img.id} name={img.name}/><figcaption dir="auto">{img.name}</figcaption></figure>)}</div> : null;
  if (part.kind === 'voice') return null;
  return <ToolStep calls={part.calls} live={live}/>;
}

function Thinking({ part, live }: { part: Extract<Part, { kind: 'reasoning' }>; live: boolean }) {
  const [open, setOpen] = useState<boolean | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const shown = open ?? live;
  useLayoutEffect(() => { if (live && body.current) body.current.scrollTop = body.current.scrollHeight; }, [part.text, live]);
  const secs = part.startedAt !== undefined && part.endedAt !== undefined ? Math.round((part.endedAt - part.startedAt) / 1000) : undefined;
  const label = live ? tr('chat-view.thinking') : secs === undefined ? tr('chat-view.thought') : secs < 1 ? tr('chat-view.thoughtBriefly') : tr('chat-view.thoughtFor', { duration: duration(secs * 1000) });
  return <div className="scaffold thinking" data-open={shown || undefined}>
    <button type="button" className="scaffold-row" aria-expanded={shown} onClick={() => setOpen(!shown)}>
      <UiIcon name="brain" size={12}/><span className={live ? 'shimmer' : undefined}>{label}</span>
      {live && part.startedAt !== undefined && <Elapsed since={part.startedAt}/>}
      <span className="caret" aria-hidden="true"><UiIcon name="chevron" size={11}/></span>
    </button>
    {shown && <div ref={body} className="thinking-body" data-live={live || undefined} dir="auto"><Markdown text={part.text}/></div>}
  </div>;
}

/** One model step's tool calls; in a long live step the older rows fold under a count. */
/** MEETING-JOIN-02 (board 2): what an empty meeting chat suggests. With `send` the text goes as the owner's message; without it the Invite picker opens on Departments. */
export const MEETING_SUGGESTIONS: readonly { label: string; send?: string }[] = [
  { get label() { return tr('chat-view.inviteTheDepartmentHeads'); }, send: 'Invite the department heads' },
  { get label() { return tr('chat-view.inviteEveryone'); }, send: 'Invite everyone' },
  { get label() { return tr('chat-view.inviteADepartment'); } },
];
/** MEETING-JOIN-01: the main agent's meeting_attendance result as an action card with Undo (while the meeting is open here). */
export const MeetingUndoContext = createContext<((previous: string[]) => Promise<void>) | null>(null);
export function meetingInviteSummary(output: string): { text: string; previous: string[] } {
  const lines = output.trim().split('\n'), before = /^Before this change: (.*)\.$/.exec(lines[lines.length - 1] ?? '');
  const previous = before ? before[1].split(',').map(x => x.trim()).filter(x => /^[A-Za-z0-9_-]{1,64}$/.test(x)) : [];
  return { text: (before ? lines.slice(0, -1) : lines).join(' ').replace(/ The owner can undo this in the meeting\./, ''), previous };
}
function MeetingInviteCard({ call }: { call: ToolCall }) {
  const undo = useContext(MeetingUndoContext), [state, setState] = useState<'idle' | 'busy' | 'undone' | 'failed'>('idle');
  const v = meetingInviteSummary(call.output ?? '');
  return <div className="meeting-invite-card" role="group" aria-label={tr('chat-view.meetingInvitation')}>
    <UiIcon name="users" size={14}/><span dir="auto">{state === 'undone' ? tr('chat-view.undoneAttendanceIsBackAs') : v.text}</span>
    {undo && v.previous.length > 0 && state !== 'undone' && <button type="button" className="link-button" disabled={state === 'busy'} onClick={() => { setState('busy'); undo(v.previous).then(() => setState('undone'), () => setState('failed')); }}>{state === 'failed' ? tr('chat-view.undoFailedRetry') : tr('chat-view.undo')}</button>}
  </div>;
}

function ToolStep({ calls, live }: { calls: readonly ToolCall[]; live: boolean }) {
  const [all, setAll] = useState(false);
  const hidden = live && !all && calls.length > LIVE_ROWS ? calls.length - LIVE_ROWS : 0;
  return <div className="scaffold tool-step">
    {hidden > 0 && <button type="button" className="scaffold-row muted" onClick={() => setAll(true)}>{hidden} earlier {hidden === 1 ? 'step' : 'steps'}</button>}
    {calls.slice(hidden).map(c => c.name === 'meeting_attendance' && !c.running && !c.isError && c.output ? <MeetingInviteCard key={c.id} call={c}/> : live && c.name === 'team_delegate' ? <DelegationCard key={c.id} call={c}/> : c.name === 'chat_add_folder' && !c.approvalId && c.isError && !c.running ? <div key={c.id}><ToolRow call={c}/><FolderRefused call={c}/></div> : <div key={c.id}><ToolRow call={c}/>{live && c.approvalId && <ApprovalCard call={c}/>}</div>)}
  </div>;
}

const KIND_ICON: Record<ToolKind, UiIconName> = { command: 'terminal', read: 'file', write: 'file', edit: 'pencil', search: 'search', web: 'globe', browser: 'globe', memory: 'brain', board: 'board', other: 'tool' };

const stepTime = (ms: number) => (duration(ms) === '0s' ? `${(ms / 1000).toFixed(1)}s` : duration(ms));

/** `bare`: inside a "Ran 6 commands" group a command shows only its text (the group says what was done). */
function ToolRow({ call, bare = false }: { call: ToolCall; bare?: boolean }) {
  const [open, setOpen] = useState(false);
  const v = toolView(call);
  const hasDetail = !!(call.output || call.input.length > 2);
  const plain = bare && v.kind === 'command' && !!v.target;
  return <div className="tool-row" data-error={call.isError || undefined} data-open={open || undefined}>
    {(() => { const Row = hasDetail ? 'button' : 'div'; return <Row {...(hasDetail ? { type: 'button' as const, 'aria-expanded': open, onClick: () => setOpen(v => !v) } : {})} className="scaffold-row" data-static={hasDetail ? undefined : true}>
      {call.running ? <span className="spinner" aria-hidden="true"/> : <UiIcon name={call.isError ? 'alert' : KIND_ICON[v.kind]} size={12}/>}
      <span className="tool-title">{plain ? <span className="sr-only">{v.verb}</span> : <span className={call.running ? 'shimmer' : 'tool-verb'}>{v.verb}</span>}{v.target && <span className="tool-target" dir="auto">{v.kind === 'command' ? <code>{v.target}</code> : v.target}</span>}</span>
      {call.isError && <span className="tool-meta error">failed</span>}
      {!call.running && call.ms !== undefined && call.ms >= 100 && <span className="tool-meta">{stepTime(call.ms)}</span>}
      {hasDetail && <span className="caret" aria-hidden="true"><UiIcon name="chevron" size={11}/></span>}
    </Row>; })()}
    {open && <ToolDetail call={call} kind={v.kind} command={v.command} args={v.args}/>}
  </div>;
}

function ToolDetail({ call, kind, command, args }: { call: ToolCall; kind: ToolKind; command?: string; args: Record<string, unknown> }) {
  const entries = Object.entries(args).filter(([k]) => !(kind === 'command' && ['command', 'cmd'].includes(k)));
  return <div className="tool-detail">
    {kind === 'command' && command && <pre className="tool-cmd" dir="ltr"><span aria-hidden="true">$ </span>{command}</pre>}
    {entries.length > 0 && <dl className="tool-args">{entries.slice(0, 12).map(([k, val]) =>
      <div key={k}><dt>{k}</dt><dd dir="auto">{typeof val === 'string' ? val.slice(0, 400) : JSON.stringify(val).slice(0, 400)}</dd></div>)}</dl>}
    {call.output !== undefined && <div className="tool-output">
      <div className="tool-output-head"><span>{call.isError ? tr('chat-view.error') : tr('chat-view.output')}</span><Copy text={call.output} label={tr('chat-view.copyOutput')}/></div>
      {kind === 'command' ? <CommandOutput call={call}/> : <pre dir="ltr">{call.output || '(no output)'}</pre>}
    </div>}
    {call.running && <p className="tool-running">{tr('chat-view.running')}</p>}
  </div>;
}

/** CHAT-CONTENT-01: a command's output folds after 6 lines; its end state shows (the exit code when the output gives it). */
export const OUTPUT_FOLD_LINES = 6;
export function exitOf(output: string, isError?: boolean): string {
  const m = /\bexit(?:ed)?(?: with)?(?: code| status)?[:=\s]+(-?\d{1,3})\b/i.exec(output);
  const code = m ? Number(m[1]) : null;
  return code !== null ? (code === 0 && !isError ? tr('chat-view.doneExit0') : tr('chat-view.failedExit', { code: String(code) })) : isError ? tr('chat-view.failedPlain') : tr('chat-view.done');
}
function CommandOutput({ call }: { call: ToolCall }) {
  const [all, setAll] = useState(false);
  const lines = (call.output ?? '').split('\n');
  const fold = !all && lines.length > OUTPUT_FOLD_LINES;
  const end = call.running ? null : exitOf(call.output ?? '', call.isError);
  return <>
    <pre dir="ltr">{(fold ? lines.slice(0, OUTPUT_FOLD_LINES).join('\n') : call.output) || '(no output)'}</pre>
    {fold && <button type="button" className="md-code-more" onClick={() => setAll(true)}>{trn('chat-view.showMoreLines', { value: lines.length - OUTPUT_FOLD_LINES })}</button>}
    {end && <p className="tool-exit" data-failed={/^Failed/.test(end) || undefined}>{end}{call.ms !== undefined ? ` · ${stepTime(call.ms)}` : ''}</p>}
  </>;
}

function HandOffs({ calls }: { calls: ToolCall[] }) {
  const { subAgentOf } = useContext(MomentsContext);
  const target = (c: ToolCall) => { try { return (JSON.parse(c.input) as { agent_id?: string }).agent_id; } catch { return undefined; } };
  const ids = new Set(calls.map(target));
  const inside = (c: ToolCall) => { const p = subAgentOf?.(target(c)); return !!p && ids.has(p); };
  return <>{calls.filter(c => !inside(c)).map(c => <DelegationCard key={`h${c.id}`} call={c}>
    {calls.filter(k => inside(k) && subAgentOf?.(target(k)) === target(c)).map(k => <DelegationCard key={`s${k.id}`} call={k} nested/>)}
  </DelegationCard>)}</>;
}

export function WorkedRow({ parts, ms }: { parts: Part[]; ms: number | null }) {
  const [open, setOpen] = useState(false);
  // CH10 item 10: one part per kind, "Thought for 12s › · Ran 6 commands › · Read 4 files ›".
  const segments = workSegments(parts);
  return <div className="scaffold worked" data-open={open || undefined}>
    <button type="button" className="scaffold-row" aria-expanded={open} onClick={() => setOpen(v => !v)}>
      <span className="chat-state-mark" data-kind="done" aria-hidden="true"><svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="9"/><path d="M5.5 10.5l3 3 6-6.5"/></svg></span><span>{ms !== null ? tr('chat-view.workedFor', { duration: String(duration(ms)) }) : tr('chat-view.worked')}</span>
      {segments.length > 0 && <span className="worked-summary">{segments.map(s => <span key={s.kind} className="worked-seg" data-error={s.failed > 0 || undefined}><span aria-hidden="true">· </span>{s.label}{s.failed > 0 && tr('chat-view.failed', { failed: String(s.failed) })}<span className="worked-seg-caret" aria-hidden="true"> ›</span></span>)}</span>}
      <span className="caret" aria-hidden="true"><UiIcon name="chevron" size={11}/></span>
    </button>
    {open && <div className="worked-body">{workGroups(parts).map((it, i) => <WorkItemView key={i} item={it}/>)}</div>}
  </div>;
}

/** CH2 item 4: back-to-back steps of one kind are one line ("Ran 6 commands") that opens to each step. */
function WorkItemView({ item }: { item: WorkItem }) {
  if (item.kind === 'part') return <PartView part={item.part}/>;
  if (item.entries.length === 1) return <div className="scaffold tool-step"><ToolRow call={item.calls[0]}/></div>;
  return <ToolGroup item={item}/>;
}

function ToolGroup({ item }: { item: Extract<WorkItem, { kind: 'group' }> }) {
  const failed = item.calls.filter(c => c.isError).length;
  const [open, setOpen] = useState(failed > 0);
  const ms = item.calls.reduce((n, c) => n + (c.ms ?? 0), 0);
  return <div className="scaffold tool-step tool-group" data-error={failed > 0 || undefined} data-open={open || undefined}>
    <button type="button" className="scaffold-row" aria-expanded={open} onClick={() => setOpen(v => !v)}>
      <UiIcon name={failed ? 'alert' : KIND_ICON[item.tool]} size={12}/>
      <span className="tool-title"><span className="tool-verb">{groupLabel(item.tool, item.calls.length)}</span></span>
      {failed > 0 && <span className="tool-meta error">{failed} failed</span>}
      {ms >= 100 && <span className="tool-meta">{stepTime(ms)}</span>}
      <span className="caret" aria-hidden="true"><UiIcon name="chevron" size={11}/></span>
    </button>
    {open && <div className="tool-group-body">{item.entries.map((e, i) => ('kind' in e ? <PartView key={`t${i}`} part={e}/> : <ToolRow key={e.id} call={e} bare/>))}</div>}
  </div>;
}

function WorkingRow({ since, label, target }: { since: number; label: string; target?: string }) {
  // CHAT-LOADER-01: the agent's orb; its ring and motion follow the phase words.
  return <p className="scaffold working orb-row" role="status"><ChatOrb state={orbStateOf(label)}/><span className="shimmer">{label}</span>{target && <span className="working-target" dir="auto">{target}</span>}<Elapsed since={since}/></p>;
}

function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const s = Math.max(0, Math.floor((now - since) / 1000));
  return <span className="elapsed">{s >= 1 ? duration(s * 1000) : ''}</span>;
}

function TurnFooter({ text, ms, stopped, onRemember, recall, onAgain }: { text: string; ms: number | null; stopped: boolean; onRemember?: (text: string) => void; recall?: ReactNode; onAgain?: () => void }) {
  return <div className="turn-actions">
    {recall}
    {stopped && <span className="turn-chip">{tr('chat-view.stopped')}</span>}
    {ms !== null && <span className="turn-time" title={tr('chat-view.thisReplyTook', { duration: String(duration(ms)) })}>{duration(ms)}</span>}
    {text && <Copy text={text} label={tr('chat-view.copyReplyC')}/>}
    {onAgain && <button type="button" className="ghost-action" aria-label={tr('chat-view.answerAgain')} title={tr('chat-view.answerAgainAsksTheSame')} onClick={onAgain}><UiIcon name="refresh" size={12}/></button>}
    {text && onRemember && <RememberButton onClick={() => onRemember(text)}/>}
  </div>;
}

function RememberButton({ onClick }: { onClick: () => void }) {
  return <button type="button" className="ghost-action" aria-label={tr('chat-view.rememberThis')} title={tr('chat-view.rememberThisR')} onClick={onClick}><UiIcon name="brain" size={13}/></button>;
}

type RememberSeed = { ref: { messageId: string } | { runId: string }; text: string; key: number };
const TYPE_CHOICES: { value: RememberType; label: string }[] = [
  { value: 'fact', get label() { return tr('chat-view.fact'); } }, { value: 'preference', get label() { return tr('chat-view.preference'); } }, { value: 'context', get label() { return tr('chat-view.context'); } }, { value: 'insight', get label() { return tr('chat-view.insight'); } },
  { value: 'event', get label() { return tr('chat-view.event'); } }, { value: 'task', get label() { return tr('chat-view.task'); } }, { value: 'skill', get label() { return tr('chat-view.skill'); } }, { value: 'relationship', get label() { return tr('chat-view.relationship'); } },
];

/** "Remember this": the message text (editable) and the drawer it goes to. */
export function RememberForm({ controller, seed, project, agent, onClose }: { controller: ChatMemoryController; seed: RememberSeed; project: string | null; agent: string; onClose: () => void }) {
  const st = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const [text, setText] = useState(seed.text);
  const [drawer, setDrawer] = useState<RememberDrawer>(project ? 'project' : 'owner');
  const [type, setType] = useState<RememberType>('fact');
  const [importance, setImportance] = useState(7);
  const left = MAX_REMEMBER - [...text].length;
  const save = async () => { if (await controller.remember({ ...seed.ref, content: text, drawer, type, importance })) onClose(); };
  return <form className="chat-card-form remember-form" aria-label={tr('chat-view.rememberThis')} onSubmit={e => { e.preventDefault(); void save(); }}>
    <div className="chat-card-form-head"><UiIcon name="brain" size={13}/><strong>{tr('chat-view.rememberThis')}</strong>
      <button type="button" className="row-tool" aria-label={tr('chat-view.close')} onClick={onClose}><UiIcon name="close" size={11}/></button></div>
    <label className="field"><span>{trn('chat-view.whatToRemember', { small: <small className="muted">{tr('chat-view.editItToKeepOnly')}</small> })}</span>
      <textarea rows={Math.min(8, Math.max(3, text.split('\n').length + 1))} value={text} dir="auto" onChange={e => setText(e.target.value)} autoFocus/></label>
    <div className="chat-card-form-row">
      <label className="field"><span>{tr('chat-view.drawer')}</span>
        <select value={drawer} onChange={e => setDrawer(e.target.value as RememberDrawer)}>
          {project && <option value="project">{trn('chat-view.project', { project: project })}</option>}
          <option value="owner">{tr('chat-view.aboutYou')}</option>
          <option value="experience">{trn('chat-view.sLessons', { agent: agent })}</option>
        </select></label>
      <label className="field"><span>{tr('chat-view.type')}</span>
        <select value={type} onChange={e => setType(e.target.value as RememberType)}>{TYPE_CHOICES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}</select></label>
      <label className="field"><span>{trn('chat-view.importance', { importance: importance })}</span><input type="range" min={1} max={10} value={importance} onChange={e => setImportance(Number(e.target.value))}/></label>
    </div>
    {st.notice && <p className="card-notice" role="alert">{st.notice}</p>}
    <div className="remember-actions">
      <span className={left < 0 ? 'attach-error' : 'muted'}>{left < 0 ? tr('chat-view.charactersTooLong', { value: String(-left) }) : tr('chat-view.charactersLeft', { left: String(left) })} {tr('chat-view.secretsAreLeftOut')}</span>
      <button type="submit" className="primary" disabled={st.saving || !text.trim() || left < 0}>{st.saving ? tr('chat-view.saving') : tr('chat-view.saveToMemory')}</button>
      <button type="button" className="ghost" onClick={onClose}>{tr('chat-view.cancel')}</button>
    </div>
  </form>;
}

const STATUS_LABEL: Record<ChatMemory['status'], string> = { saved: 'chat-view.memorySaved', removed: 'chat-view.memoryRemovedFromMemory', pending: 'chat-view.memoryWaitingForYou', rejected: 'chat-view.memoryNotSaved', stale: 'chat-view.memoryOutOfDate', cancelled: 'chat-view.memoryWithdrawn' };

/** An agent's memory proposals under its reply: Accept or Reject (never saved by itself). */
export function MemoryProposals({ controller, items }: { controller: ChatMemoryController; items: readonly ChatMemory[] }) {
  const st = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  if (!items.length) return null;
  return <>{items.map(m => {
    const live = st.memories.find(x => x.id === m.id) ?? m;
    const review = live.proposalId ? st.reviews[live.proposalId] : undefined;
    return <section key={m.id} className="memory-proposal" data-status={live.status} aria-label={tr('chat-view.memorySuggestedByTheAgent')}>
      <UiIcon name="brain" size={13}/>
      <span className="card-suggestion-text"><span className="card-suggestion-label">{trn('chat-view.rememberThis2', { drawerLabel: drawerLabel(drawerRef(review?.drawerId ?? live.drawerId)) })}</span>
        <span className="memory-proposal-text" dir="auto">{review?.text ?? live.text}</span></span>
      {live.status === 'pending'
        ? <span className="memory-proposal-actions">
          <button type="button" className="ghost-action strong" disabled={!!st.deciding || !review} onClick={() => void controller.decide(live, 'approve')}>{st.deciding === live.proposalId ? '…' : tr('chat-view.accept')}</button>
          <button type="button" className="ghost-action" disabled={!!st.deciding || !review} onClick={() => void controller.decide(live, 'reject')}>{tr('chat-view.reject')}</button></span>
        : <small className="turn-chip">{tr(STATUS_LABEL[live.status])}</small>}
    </section>;
  })}</>;
}

/** The side panel list: what this conversation put into memory, each opening on the Memory page. */
export function ChatMemoryCard({ controller, onOpen }: { controller: ChatMemoryController; onOpen?: (drawerId: string, memoryId: string) => void }) {
  const st = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  if (!st.owner) return null;
  const items = [...st.memories].reverse();
  return <section className="panel-card" aria-label={tr('chat-view.memoryFromThisChat')}>
    <h3>{tr('chat-view.memoryFromThisChat')}</h3>
    {items.length === 0 ? <p className="muted">{tr('chat-view.useTheBrainButtonOn')}</p>
      : <ul className="panel-memories">{items.slice(0, 30).map(m => <li key={m.id} data-status={m.status}>
        <span className="panel-memory-text" dir="auto" title={m.text}>{m.text}</span>
        <span className="panel-memory-meta">{drawerLabel(drawerRef(m.drawerId))} · {m.kind === 'proposed' ? tr('chat-view.suggestedByTheAgent') : tr('chat-view.remembered')} · {tr(STATUS_LABEL[m.status])}
          {m.status === 'saved' && m.memoryId && onOpen && <> · <button type="button" className="link-button" onClick={() => onOpen(m.drawerId, m.memoryId!)}>{tr('chat-view.openInMemory')}</button></>}</span>
      </li>)}</ul>}
  </section>;
}

const drawerRef = (id: string) => { const i = id.indexOf(':'); return (i < 0 ? { kind: id } : { kind: id.slice(0, i), key: id.slice(i + 1) }) as { kind: 'owner' }; };
const noopSubscribe = () => () => {};
const nullSnapshot = () => undefined;

/** "10:42" for a message time (local clock). */
const clockTime = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' }); };

function Copy({ text, label }: { text: string; label: string }): ReactNode {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle');
  const copy = () => {
    const done = (s: 'done' | 'failed') => { setState(s); setTimeout(() => setState('idle'), 1500); };
    if (!navigator.clipboard) { done('failed'); return; }
    navigator.clipboard.writeText(text).then(() => done('done'), () => done('failed'));
  };
  return <button type="button" className="ghost-action" aria-label={state === 'done' ? tr('chat-view.copied') : state === 'failed' ? tr('chat-view.copyFailed') : label} title={label} onClick={copy}>
    <UiIcon name={state === 'done' ? 'check' : 'copy'} size={13}/>
  </button>;
}

/** STORE-MAP-01 P8c: a running reply's working notes join Details › Results (nothing changes while the switch is off). */
function withRunNotes(git: ReactNode, notes: ReactNode): ReactNode { return notes ? <>{git}{notes}</> : git; }
