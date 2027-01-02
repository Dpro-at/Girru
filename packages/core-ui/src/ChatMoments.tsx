import {NativeFileReview} from './NativeFileReview';
import { AgentFace } from './AgentFace';
import {FileEditReview} from './FileEditReview';
import {editReview} from './edit-review';
// CHAT-BUILD-01 stage 5 (CH2, CH6, CH10): the quiet lines and cards in the conversation that make a
// team of agents trustworthy — Allow once / Deny where an agent waits for you, hand-off cards, what you
// said while it worked, text that tried to give orders, the chat summed up, a plan limit, undo what an
// agent changed — and the task list above the box. Each is one sentence and at most one action.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ReactNode } from 'react';
import type {WireChanges} from './conversation-contract.js';
import type { SessionClient } from './session';
import { ChatOrb } from './ChatOrb';
import { ChatStoreCard } from './ChatStoreCard';
import type { Browser } from './content-planner-data';
import { ChatPlannerCard, useTellPlannerCards } from './ChatPlannerCard';
import { ChatVoiceSetupCard } from './ChatVoiceSetupCard';
import type { ChoiceAsk, StoreSuggestion, VoiceSetupOffer, Part, PlanStep, StartedSession, ToolCall, Turn } from './turns';
import { duration, planOf, toolView } from './turns';
import { UiIcon } from './ui-icons';
import { FileRef, fileKind } from './FileRef';
import { Avatar, ContextMenu, useMenu } from './desktop-ui';
import type { MenuItem } from './desktop-ui';
import { ApprovalVerificationSheet } from './ApprovalVerificationSheet';
import { handOffTask, paramView, requestTitle } from './ApprovalPage';
import { permissionCategories } from './hire-contract.js';
import { DocumentEditor } from './DocumentEditor';
import { TASK_MAX, taskText } from './approvals-contract.js';
import { tr, trn } from './i18n';

export type Moments = {
  nativeCode?:boolean;
  /** CP15: the chat's project folder, shown on a Run card for a command. */
  folder?: string | null;
  client?: SessionClient; conversationId?: string | null; agentName?: (id?: string) => string;
  /** CH6: an agent's short description, whose sub-agent it is, and the step each delegated agent runs now (while a reply works). */
  agentAbout?: (id?: string) => string | undefined; subAgentOf?: (id?: string) => string | undefined; steps?: readonly { agentId: string; tool: string; at: string }[];
  onSwitchAuto?: () => void; onSignIn?: (notice: string) => void; onStartFresh?: (summary: string) => void; onReviewChanges?: () => void; onReviewFile?:(messageId:string,path:string,changes:WireChanges)=>void; onChanged?: () => void; onDecided?: () => void; onOpenApprovals?: () => void; onStop?: () => void;
  /** CH3 ⇧⌘Z: each changes card on screen, by message id — whether its changes are undone, and its own Redo. */
  changeCards?: Map<string, { undone: boolean; redo: () => void }>;
  /** CH6/CH10 team moments: put text in the box (never sent by itself), open an agent's page, open what an agent may do for one action. */
  onDraft?: (text: string) => void; onOpenAgent?: (agentId: string) => void; onOpenRules?: (agentId: string, category: string) => void;
  /** CHAT-LIVE-01 (LW2): send the owner's answer to a choice as the next message. */
  onAnswer?: (text: string) => void;
  /** STORE-SUGGEST-01: open a Store item's page (owner only), where Get shows what it asks for. */
  onOpenStoreItem?: (id: string) => void;
  /** Content Planner: open one of its posts (owner only); without it no post card shows. */
  onOpenPlannerPost?: (id: string, edit?: boolean, signIn?: Browser) => void;
  /** Girru's own Browser is added. */
  girruBrowser?: boolean;
  /** CHAT-STORE-01: the window's client, so a Store card installs in the chat (through the Store's own route). */
  storeClient?: SessionClient;
  /** CHAT-STORE-01: "Show all in the Store" — the Store's search with these words (owner only). */
  onSearchStore?: (query: string) => void;
  /** CHAT-ORCH-01 (LW4): open a chat (a sub-session), and a chat's live state from the sidebar list. */
  /** CHAT-CONTENT-01: a file the reply named: open it beside the chat (mark = text to find in it), or its right-click menu. */
  onOpenFile?: (path: string, mark?: string) => void; onFileMenu?: (e: React.MouseEvent, path: string) => void;
  onOpenChat?: (id: string) => void; onStopChat?: (id: string) => void; chatState?: (id: string) => { running: boolean; waiting: number; title?: string } | undefined;
  /** APPROVAL-CALM-01 (CH16): the place above the message box where the calm box of what waits shows, one at a time. */
  dock?: ApprovalDock;
  /** CHAT-TIDY-01 D2 (Mohamed 2026-12-13): the place inside the waiting step of the running task; when it is there the
   *  ask shows inside that step instead of the box above the message box. */
  stepSlot?: HTMLElement | null; setStepSlot?: (el: HTMLElement | null) => void;
  /** CHAT-TASKS-01 (CH14): open the Tasks tab on a task (its reply), and a reply's task as the tab shows it. */
  /** APPROVAL-CALM-01 (CH16): Open in Changes — the waiting file change in the side panel's Changes, before it is applied. */
  onOpenProposed?: (review: import('./edit-review').EditReview) => void;
  onOpenTasks?: (id?: string) => void; taskFor?: (key: string) => import('./ChatTasks').TaskView | undefined;
  /** CHAT-FOLDER-ASK-01 (CH15): the project's added folders now (Undo, "Allow writing too?"), and removing one again. */
  projectFolders?: readonly { path: string; write: boolean; addedBy?: string }[];
  onRemoveFolder?: (path: string) => Promise<boolean>;
};
/** APPROVAL-CALM-01: the waiting asks of this chat in order; `index` is the one shown (1 of N, ⌥⌘↓ / ⌥⌘↑). */
export type ApprovalDock = { el: HTMLElement | null; ids: readonly string[]; index: number; add: (id: string) => void; remove: (id: string) => void; step: (by: number) => void; show?: (id: string) => void };
export const MomentsContext = createContext<Moments>({});
/** APPROVAL-CALM-01: the dock's list of waiting asks. The shown ask is kept by id, never by position, so a request that
 * finishes elsewhere never moves another one under the pointer. */
export function useApprovalDock(el: HTMLElement | null): ApprovalDock {
  const [ids, setIds] = useState<readonly string[]>([]);
  const [shown, setShown] = useState<string | null>(null);
  const idsRef = useRef<readonly string[]>([]); idsRef.current = ids;
  const add = useCallback((id: string) => setIds(v => (v.includes(id) ? v : [...v, id])), []);
  const remove = useCallback((id: string) => setIds(v => v.filter(x => x !== id)), []);
  const step = useCallback((by: number) => setShown(cur => { const v = idsRef.current; if (!v.length) return null; const at = Math.max(0, v.indexOf(cur && v.includes(cur) ? cur : v[0])); return v[((at + by) % v.length + v.length) % v.length]; }), []);
  const current = shown && ids.includes(shown) ? shown : ids[0] ?? null;
  const index = current ? ids.indexOf(current) : 0;
  const show = useCallback((id: string) => setShown(id), []);
  return useMemo(() => ({ el, ids, index, add, remove, step, show }), [el, ids, index, add, remove, step, show]);
}

/** APPROVAL-IN-CHAT-01: the ids of the chats this one started (sessions, and theirs), from the chat list. */
export function familyOf(id: string | null, list: readonly { id: string; parentId?: string }[]): Set<string> {
  const out = new Set<string>();
  if (!id) return out;
  let added = true;
  while (added) { added = false; for (const c of list) if (c.parentId && (c.parentId === id || out.has(c.parentId)) && !out.has(c.id)) { out.add(c.id); added = true; } }
  return out;
}

/** The pending requests of those chats (from the Approvals list), as cards for this chat's box. */
export function familyAsks(rows: unknown, family: ReadonlySet<string>): { id: string; toolName: string; agentId: string | null; sessionId: string }[] {
  const list = Array.isArray((rows as { approvals?: unknown })?.approvals) ? (rows as { approvals: any[] }).approvals : [];
  return list.filter(a => a && a.status === 'pending' && typeof a.id === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(a.id) && typeof a.toolName === 'string' && typeof a.sessionId === 'string' && family.has(a.sessionId))
    .map(a => ({ id: a.id, toolName: a.toolName, agentId: typeof a.agentId === 'string' ? a.agentId : null, sessionId: a.sessionId }));
}

/** The agent that asked, for a card the chat added for work it handed out (its call id is `approval-<id>`, input `{ by }`). */
export function askedBy(call: ToolCall, agentName?: (id?: string) => string): string | undefined {
  if (!call.id.startsWith('approval-')) return undefined;
  try { const by = JSON.parse(call.input)?.by; return typeof by === 'string' && by ? agentName?.(by) ?? by : undefined; } catch { return undefined; }
}

/** CP15: one plain line on what a command may do, shown on its Run card. */
export function commandHint(command: string): string {
  const c = command.toLowerCase();
  if (/\b(rm|rmdir|del|erase|rd|remove-item|unlink)\b|-delete\b|git\s+clean\b/.test(c)) return tr('chat-moments.hintDeletesFiles');
  if (/git\s+push\b|\bpublish\b|gh\s+(pr|release)\b/.test(c)) return tr('chat-moments.hintSendsToGithub');
  if (/git\s+(reset|rebase|checkout|restore)\b|--force\b/.test(c)) return tr('chat-moments.hintChangesHistory');
  if (/\b(npm|pnpm|yarn|pip3?|brew|cargo|apt|winget)\s+(i|install|add|update|upgrade)\b/.test(c)) return tr('chat-moments.hintInstallsSoftware');
  if (/\b(curl|wget|git\s+(pull|fe[t]ch|clone)|invoke-webrequest)\b/.test(c)) return tr('chat-moments.hintReachesInternet');
  if (/\bsudo\b|\brunas\b/.test(c)) return tr('chat-moments.hintRunsAsAdmin');
  return '';
}

/** CH10 Steer now: what the owner said while the agent worked, and the step it was seen at. */
export function SteerLine({ part }: { part: Extract<Part, { kind: 'steer' }> }) {
  return <p className="moment-steer"><UiIcon name="send" size={12}/><span>{trn('chat-moments.seenAtStep', { b: <b>{tr('chat-moments.you')}</b>, step: part.step })}</span><span dir="auto">{part.text}</span></p>;
}

/** CH10: notices kept with a reply. */
export function NoticeCard({ part }: { part: Extract<Part, { kind: 'notice' }> }) {
  const m = useContext(MomentsContext);
  const [shown, setShown] = useState(false);
  if (part.code === 'injection') return <div className="moment-card" data-tone="needs" role="note">
    <p><UiIcon name="shield" size={14}/>{tr('chat-moments.aPageOrFileAsked')}</p>
    {part.text && <div className="moment-actions"><button type="button" className="link-button" aria-expanded={shown} onClick={() => setShown(v => !v)}>{shown ? tr('chat-moments.hideTheText') : tr('chat-moments.showTheText')}</button></div>}
    {shown && part.text && <blockquote dir="auto">{part.text}</blockquote>}
  </div>;
  // FIRSTRUN-01 / ONBOARD-CHAT-01: quick answers under the Main agent's setup question; a click puts the answer in the box.
  if (part.code === 'choices') { const options = (part.text ?? '').split('\n').map(t => t.trim()).filter(Boolean).slice(0, 8);
    return options.length ? <div className="moment-choices" role="group" aria-label={tr('chat-moments.quickAnswers')}>{options.map(o => <button key={o} type="button" className="moment-choice" disabled={!m.onDraft} onClick={() => m.onDraft?.(o)}>{o}</button>)}</div> : null; }
  if (part.code === 'images_not_seen') return <p className="moment-line"><UiIcon name="image" size={12}/>{part.text ?? tr('chat-moments.thisModelDoesNotSee')}</p>;
  // A coding app that is not signed in: one click opens Girru's Terminal with its own sign-in command running.
  if (part.code === 'not_signed_in') return <div className="moment-card" data-tone="needs" role="note">
    <p><UiIcon name="alert" size={14}/>{part.text ?? tr('chat-moments.theCodingAppIsNot')}</p>
    {m.onSignIn && <div className="moment-actions"><button type="button" className="moment-main" onClick={() => m.onSignIn!(part.text ?? '')}><UiIcon name="terminal" size={13}/>{tr('chat-moments.signInInTerminal')}</button></div>}
  </div>;
  // A reply that ended early says why (timeout, exit code, an error, or the owner stopped it).
  if (part.code === 'claim_unchecked' && part.text) return <p className="moment-line" role="note"><UiIcon name="alert" size={12}/>{part.text}</p>;
  if (part.code === 'run_stopped') return <p className="moment-line" role="note"><UiIcon name="alert" size={12}/>{part.text ?? tr('chat-moments.thisReplyStoppedEarly')}</p>;
  if (part.code === 'plan_limit' && shown) return <p className="moment-line"><UiIcon name="pulse" size={12}/>{tr('chat-moments.keptTheModelItAnswers')}</p>;
  if (part.code === 'plan_limit') return <div className="moment-card" data-tone="needs" role="note">
    <p><UiIcon name="pulse" size={14}/>{part.text ?? tr('chat-moments.theCodingAppHitIts')}</p>
    {m.onSwitchAuto && <div className="moment-actions"><button type="button" className="moment-main" onClick={m.onSwitchAuto}>{tr('chat-moments.switchToAuto')}</button>
      <button type="button" className="link-button" onClick={() => setShown(true)}>{tr('chat-moments.keepThisModel')}</button></div>}
  </div>;
  // The first paragraph says what happened; the rest is the summary itself.
  const [head, ...rest] = (part.text ?? tr('chat-moments.olderMessagesSummedUp')).split('\n\n');
  const summary = rest.join('\n\n').trim();
  return <div className="moment-card" role="note">
    <p><UiIcon name="layers" size={14}/>{trn('chat-moments.nothingIsDeletedTheFull', { head: head })}</p>
    <div className="moment-actions">
      {summary && <button type="button" className="link-button" aria-expanded={shown} onClick={() => setShown(v => !v)}>{shown ? tr('chat-moments.hideTheSummary') : tr('chat-moments.readTheSummary')}</button>}
      {m.onStartFresh && <button type="button" className="link-button" onClick={() => m.onStartFresh!(summary || head)}>{tr('chat-moments.startFreshWithThisSummary')}</button>}
    </div>
    {shown && summary && <blockquote dir="auto" className="moment-summary">{summary}</blockquote>}
  </div>;
}

/** CH1/CH6: an agent waits for you — review what it wants, then Allow once / Deny right in the chat (also in Approvals).
 * The stored request must be this call's tool in this chat; its parameters are shown before Allow once. */
type Detail = { id: string; toolName: string; sessionId?: string; status: string; paramsHash: string; params: unknown; maskedFields?: string[]; verificationRequired?: boolean; agentId?: string | null; category?: string | null; editedAt?: string; canAlways?: boolean; changes?: readonly ApprovalChange[]; changesComplete?: boolean };
/** CH6: a waiting hand-off's task (its `request`), or null when the request has none. */
export function taskOf(d: Pick<Detail, 'toolName' | 'params'> | null): string | null { return handOffTask(d); }
/** CH6/CH10: after Deny, how long "You said no" offers Allow now before the no is sent (a sent no is final). */
export const DENY_UNDO_MS = 6000;
/** `what`: the request in the owner's words ("hand this to QA Tester"); the tool's title otherwise.
 * CH6 Change the task… (a waiting hand-off only): the owner rewrites the task in the long-text editor; the server makes a
 * new paramsHash over the edited text, so Allow once covers exactly it. `onTask` hears the task the card will allow. */
export function ApprovalCard({ call, who: writer, what, onTask, session }: { call: ToolCall; who?: string; what?: string; onTask?: (text: string, changed: boolean) => void; /** A request from a session this chat started: the chat it belongs to. */ session?: string }) {
  const { nativeCode, client, conversationId, onOpenApprovals, onOpenRules, onDecided, folder, dock, stepSlot, projectFolders, onRemoveFolder, onOpenProposed, agentName } = useContext(MomentsContext);
  // APPROVAL-IN-CHAT-01: a request from an agent this reply handed work to names that agent, not the reply's writer.
  const who = askedBy(call, agentName) ?? writer;
  const [folderUndo, setFolderUndo] = useState<'' | 'busy' | 'done' | 'failed'>('');
  const [state, setState] = useState<'waiting' | 'busy' | 'review' | 'saidNo' | 'allowed' | 'denied' | 'gone'>('waiting');
  const denyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const more = useMenu();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [notice, setNotice] = useState('');
  const [verify, setVerify] = useState(false);
  const [task, setTask] = useState<string | null>(null);
  const [taskError, setTaskError] = useState('');
  // ALWAYS-ALLOW-01: the owner pressed Always allow (a code may still be asked first); Undo makes the tool ask again.
  const wantAlways = useRef(false);
  const [standing, setStanding] = useState<'' | 'on' | 'busy' | 'off' | 'failed'>('');
  const id = call.approvalId ?? '';
  const send = async (path: string, body?: unknown) => client!.request(body === undefined ? { method: 'POST', path } as never : { method: 'POST', path, body } as never);
  const review = async () => {
    setState('busy'); setNotice('');
    try {
      const d = await client!.request({ method: 'GET', path: `/api/approvals/${id}` } as never);
      const v = (d.body as any)?.approval as Detail | undefined;
      if (d.status !== 200 || !v) { setState('gone'); return; }
      if (v.toolName !== call.name || ((session ?? conversationId) && v.sessionId && v.sessionId !== (session ?? conversationId))) { setState('gone'); setNotice(tr('chat-moments.thisCardDoesNotMatch')); return; }
      if (v.status !== 'pending') { setState(v.status === 'denied' ? 'denied' : v.status === 'expired' ? 'gone' : 'allowed'); return; }
      setDetail(v); setState('review');
    } catch { setState('waiting'); setNotice(tr('chat-moments.noConnectionTryAgain')); }
  };
  const allow = async (receipt?: string, always = wantAlways.current) => {
    wantAlways.current = false;
    if (!detail) return;
    setState('busy');
    try {
      const r = await send(`/api/approvals/${id}/approve`, { paramsHash: detail.paramsHash, ...(receipt ? { verificationReceipt: receipt } : {}), ...(always ? { always: true } : {}) });
      if (r.status === 200 && always && (r.body as { result?: { ok?: boolean } })?.result?.ok) setStanding('on');
      if (r.status === 200) { setState('allowed'); onDecided?.(); return; }
      // Decided in another place first (Approvals, another window): show what really happened.
      const d = await client!.request({ method: 'GET', path: `/api/approvals/${id}` } as never);
      const v = (d.body as any)?.approval as Detail | undefined;
      if (d.status === 200 && v && v.status !== 'pending') {
        if (v.status === 'denied') setState('denied'); else if (v.status === 'expired') setState('gone'); else { setState('allowed'); onDecided?.(); }
        return;
      }
      setState('review'); setNotice(tr('chat-moments.itWasNotAllowedOpen'));
    } catch { setState('review'); setNotice(tr('chat-moments.noConnectionTryAgain')); }
  };
  useEffect(() => { const t = taskOf(detail); if (t !== null) onTask?.(t, !!detail?.editedAt); }, [detail]);
  const saveTask = async () => {
    if (!detail || task === null || state === 'busy') return;
    if (!taskText(task)) { setTaskError(`Write the task first: 1 to ${TASK_MAX.toLocaleString()} characters.`); return; }
    if (task === taskOf(detail)) { setTask(null); return; }
    setState('busy'); setTaskError('');
    try {
      const r = await send(`/api/approvals/${id}/request`, { paramsHash: detail.paramsHash, request: task });
      const v = (r.body as any)?.approval as Detail | undefined;
      if (r.status === 200 && v && v.id === id && v.status === 'pending' && taskOf(v) === task) { setDetail(v); setTask(null); setState('review'); setNotice(tr('chat-moments.taskChangedAllowOnceRuns')); return; }
      if (r.status === 400) { setState('review'); setTaskError(`Write the task first: 1 to ${TASK_MAX.toLocaleString()} characters.`); return; }
      // It changed or stopped waiting meanwhile: read it again, so Allow once never uses an old hash.
      setTask(null); setDetail(null); await review(); setNotice(tr('chat-moments.theRequestChangedOrStopped'));
    } catch { setState('review'); setTaskError(tr('chat-moments.noConnectionTryAgain')); }
  };
  // The request is read at once, so its details and Allow once show without an extra step (what is shown is what is allowed).
  useEffect(() => { if (client && id && state === 'waiting' && !detail) void review(); }, [id]);
  // APPROVE-BY-WORD-01: answered elsewhere (typed in the chat, the phone, Approvals): the card follows by itself.
  useEffect(() => {
    if (!client || !id || state !== 'review') return;
    const t = setInterval(() => void client.request({ method: 'GET', path: `/api/approvals/${id}` } as never).then(r => {
      const s = r.status === 200 ? ((r.body as any)?.approval as Detail | undefined)?.status : undefined;
      if (!s || s === 'pending') return;
      setState(now => now !== 'review' ? now : s === 'denied' ? 'denied' : s === 'expired' ? 'gone' : 'allowed');
      if (s !== 'denied' && s !== 'expired') onDecided?.();
    }, () => {}), 3000);
    return () => clearInterval(t);
  }, [client, id, state]);
  const sendDeny = async () => { denyTimer.current = null; setState('busy'); try { const r = await send(`/api/approvals/${id}/deny`); setState(r.status === 200 ? 'denied' : 'waiting'); if (r.status === 200) onDecided?.(); } catch { setState('waiting'); } };
  // CH6/CH10 "You said no": a reviewed request waits a few seconds before the no is sent, so Allow now can still allow it
  // (with the owner's click and the same Allow once request; nothing is allowed by itself). Leaving the chat sends the no at once.
  const deny = () => { if (state !== 'review' || !detail) { void sendDeny(); return; } setState('saidNo'); denyTimer.current = setTimeout(() => void sendDeny(), DENY_UNDO_MS); };
  const allowNow = () => { if (denyTimer.current) clearTimeout(denyTimer.current); denyTimer.current = null; setState('review'); if (detail?.verificationRequired) setVerify(true); else void allow(); };
  useEffect(() => () => { if (denyTimer.current) { clearTimeout(denyTimer.current); void client?.request({ method: 'POST', path: `/api/approvals/${id}/deny` } as never).catch(() => null); } }, []);
  // APPROVAL-CALM-01: while it waits, the ask is listed in the dock above the message box (one box at a time).
  const waiting = state === 'waiting' || state === 'busy' || state === 'review';
  const [later, setLater] = useState(false);
  useEffect(() => { if (!dock || !id || !waiting || later) return; dock.add(id); return () => dock.remove(id); }, [!!dock, id, waiting, later]);
  if (!client || !id) return null;
  const commandText = call.name === 'run_command_owner' ? (() => { try { const p = JSON.parse(call.input) as { command?: unknown }; return typeof p.command === 'string' ? p.command : null; } catch { return null; } })() : null;
  const title = commandText ? `run ${commandText.split('\n')[0].slice(0, 80)}` : requestTitle(call.name, null);
  const askedFolder = call.name === 'chat_add_folder' ? folderOfAsk(detail?.params) ?? folderOfAsk((() => { try { return JSON.parse(call.input); } catch { return null; } })()) : null;
  const folderName = askedFolder ? baseName(askedFolder.path) : '';
  const said = what ?? (askedFolder ? `add the ${folderName} folder` : title);
  if (askedFolder && state === 'allowed') {
    // CH15b-1: the chat line says what was allowed, with Undo (removes the folder again; the files stay).
    const have = projectFolders?.find(f => f.path === askedFolder.path);
    if (folderUndo === 'done') return <p className="moment-line"><UiIcon name="close" size={12}/>{trn('chat-moments.undoneIsNoLongerIn', { folderName: folderName })}</p>;
    return <p className="moment-line"><UiIcon name="check" size={12}/>{trn('chat-moments.youAllowedAddedToThis', { folderName: folderName })} {(have?.write ?? askedFolder.write) ? tr('chat-moments.readAndWrite') : tr('chat-moments.readOnly')}
      {have && onRemoveFolder && <button type="button" className="link-button" disabled={folderUndo === 'busy'} onClick={() => { setFolderUndo('busy'); onRemoveFolder(have.path).then(ok => setFolderUndo(ok ? 'done' : 'failed'), () => setFolderUndo('failed')); }}>{folderUndo === 'failed' ? tr('chat-moments.undoFailedRetry') : tr('chat-moments.undo')}</button>}</p>;
  }
  if (askedFolder && state === 'denied') return <p className="moment-line"><UiIcon name="close" size={12}/>{trn('chat-moments.youSaidNo', { folderName: folderName })} {who ?? tr('chat-moments.theAgent')} {tr('chat-moments.goesOnWithoutIt')}</p>;
  if (state === 'allowed' && standing) {
    const undo = () => { setStanding('busy'); void client.request({ method: 'DELETE', path: `/api/agents/${detail?.agentId}/always-allowed/${call.name}` } as never).then(r => setStanding(r.status === 200 ? 'off' : 'failed'), () => setStanding('failed')); };
    return <p className="moment-line" role="status"><UiIcon name="check" size={12}/>{standing === 'off' ? tr('chat-moments.itAsksAgain', { title }) : tr('chat-moments.alwaysAllowedNow', { title })}
      {standing !== 'off' && <button type="button" className="link-button" disabled={standing === 'busy'} onClick={undo}>{standing === 'failed' ? tr('chat-moments.undoFailedRetry') : tr('chat-moments.undo')}</button>}</p>;
  }
  if (state === 'allowed') return <p className="moment-line"><UiIcon name="check" size={12}/>{trn('chat-moments.allowedTheChatCarriesOn', { title: title })}</p>;
  // CH16-6: after the answer the chat keeps one line; a command said “not now”, anything else “no”; the agent goes on without it.
  if (state === 'denied') return <p className="moment-line"><UiIcon name="close" size={12}/>{commandText !== null ? tr('chat-moments.youSaidNotNow', { slice: String(commandText.split('\n')[0].slice(0, 80)) }) : tr('chat-moments.youSaidNo2', { said: String(said) })} — {who ?? tr('chat-moments.theAgent')} {tr('chat-moments.goesOnWithoutIt')}</p>;
  if (state === 'saidNo') return <p className="moment-line" role="status"><UiIcon name="close" size={12}/>{trn('chat-moments.youSaidNo3', { said: said })}<button type="button" className="link-button" onClick={allowNow}>{tr('chat-moments.allowNow')}</button></p>;
  if (state === 'gone') return <p className="moment-line">{notice || tr('chat-moments.thisRequestIsNoLonger')}</p>;
  const view = detail ? paramView(detail.params, detail.maskedFields ?? []) : null;
  const fileReview=detail?editReview(detail.toolName,detail.params,detail.maskedFields??[]):null;
  const changes=detail?.changes??[];const reviewComplete=!!fileReview||!!view?.complete||!!(changes.length&&detail?.changesComplete);
  const sheet = verify && detail && <ApprovalVerificationSheet client={client} id={detail.id} paramsHash={detail.paramsHash} toolName={title} onClose={() => { setVerify(false); wantAlways.current = false; }} onApprove={receipt => { setVerify(false); void allow(receipt); }}/>;
  const codeInBox = verify && detail ? <ApprovalVerificationSheet inline client={client} id={detail.id} paramsHash={detail.paramsHash} toolName={title} onClose={() => { setVerify(false); wantAlways.current = false; }} onApprove={receipt => { setVerify(false); void allow(receipt); }}/> : undefined;
  if(nativeCode&&fileReview&&detail)return <><NativeFileReview value={{id,path:fileReview.path,before:(detail.params as Record<string,string>).before,after:(detail.params as Record<string,string>).after}} onDecision={decision=>{if(state==='review'){if(decision==='approve'){if(detail.verificationRequired)setVerify(true);else void allow();}else void sendDeny();}}}/>{sheet}</>;
  const command = call.name === 'run_command_owner' ? (() => { const p = (detail?.params ?? (() => { try { return JSON.parse(call.input); } catch { return {}; } })()) as { command?: unknown }; return typeof p.command === 'string' ? p.command : null; })() : null;
  const who_ = who ?? tr('chat-moments.theAgent2');
  // A command in an added folder names that folder in full (from the stored request); otherwise the chat's folder.
  const addedFolder = call.name === 'run_command_owner' && typeof (detail?.params as { folder?: unknown } | undefined)?.folder === 'string' ? (detail!.params as { folder: string }).folder : null;
  const place = addedFolder ?? (folder ? folder.split(/[\\/]/).filter(Boolean).at(-1) : null);
  const hand = taskOf(detail) !== null || call.name === 'team_delegate';
  // Two plain sentences, one question; the exact request stays folded under “Show …” (what is shown is what is allowed).
  // CH15: a folder ask names the full path and the agent's reason; "Read only instead" narrows a write ask (server-checked).
  const folderAsk = call.name === 'chat_add_folder' && detail && !(detail.maskedFields ?? []).length ? folderOfAsk(detail.params) : null;
  // TEAM-FILES-01: folders for other agents, one row per agent, and when they end.
  const grants = call.name === 'team_folders' && changes.length > 0;
  const upgrade = !!folderAsk?.write && !!projectFolders?.some(f => f.path === folderAsk.path && !f.write);
  const mac = detail && !(detail.maskedFields ?? []).length ? macAskWords(who_, call.name, detail.params) : null;
  const ask = mac ? mac : folderAsk ? folderWords(who_, folderAsk, upgrade) : grants ? folderGrantWords(who_, changes, detail?.params) : calmAsk({ who: who_, what: changes.length ? changesWords(changes) : said, command, place, hint: command !== null ? commandHint(command) : '', file: fileReview?.path ?? null, hand });
  const changeAccess = async (access: 'read' | 'write') => {
    if (!detail || state !== 'review') return;
    setState('busy');
    try {
      const r = await send(`/api/approvals/${id}/request`, { paramsHash: detail.paramsHash, request: access });
      const v = (r.body as any)?.approval as Detail | undefined;
      if (r.status === 200 && v && v.id === id && v.status === 'pending' && (v.params as { access?: unknown })?.access === access) { setDetail(v); setState('review'); return; }
      setDetail(null); await review(); setNotice(tr('chat-moments.theRequestChangedOrStopped2'));
    } catch { setState('review'); setNotice(tr('chat-moments.noConnectionTryAgain')); }
  };
  const canAnswer = state === 'review' && (command !== null || reviewComplete);
  const main = () => { if (canAnswer) { if (detail?.verificationRequired) setVerify(true); else void allow(); } };
  const mainAlways = () => { if (canAnswer) { wantAlways.current = true; if (detail?.verificationRequired) setVerify(true); else void allow(undefined, true); } };
  const menuItems: MenuItem[] = onOpenApprovals ? [{ label: tr('chat-moments.openInApprovals'), icon: 'open', run: onOpenApprovals }, ...(detail?.canAlways ? [] : [alwaysAllow(detail, onOpenRules ?? (() => onOpenApprovals()))])] : [];
  // The command is never folded away: its first lines always show before Run; the whole text when it is longer.
  const lines = command !== null ? command.split('\n') : [];
  const shortCmd = command !== null && lines.length <= 3 && command.length <= 240;
  // CH16: a file change shows its first changed lines always; the whole change is under Show, and Open in Changes.
  const changed = fileReview ? fileReview.rows.filter(r => r.kind !== 'context') : [];
  const always = command !== null ? <pre className="tool-cmd" dir="ltr"><code>{shortCmd ? command : `${lines.slice(0, 3).join('\n').slice(0, 240)}…`}</code></pre>
    : mac ? null
    : fileReview ? <div className="approval-file-first"><pre className="tool-cmd" dir="ltr"><code>{changed.slice(0, 6).map(r => `${r.kind === 'del' ? '-' : '+'} ${r.text}`).join('\n')}</code></pre>
      <span className="moment-hint">{changed.length > 6 ? tr('chat-moments.more', { value: String(changed.length - 6), value2: tr('chat-moments.lineNoun', { count: changed.length - 6 }) }) : ''}{onOpenProposed && <button type="button" className="link-button" onClick={() => onOpenProposed(fileReview)}>{tr('chat-moments.openInChanges')}</button>}</span></div> : changes.length ? <ChangeList changes={changes} short/> : undefined;
  if (command !== null && !shortCmd) ask.recap += ` The command is longer: ${lines.length} line${lines.length === 1 ? '' : 's'}; open it before you run it.`;
  const details = command !== null ? (shortCmd ? null : <pre className="tool-cmd" dir="ltr"><code>{command}</code></pre>)
    : fileReview ? <FileEditReview review={fileReview}/>
    : changes.length && detail?.changesComplete ? <ChangeList changes={changes}/>
    : view ? (view.complete ? <dl className="approval-plain">{view.rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd dir="auto">{v}</dd></div>)}</dl>
      : <p className="moment-hint">{tr('chat-moments.theFullRequestIsToo')}</p>) : <p className="moment-hint">{tr('chat-moments.readingTheRequest')}</p>;
  const folderLink = folderAsk && !upgrade && state === 'review' ? <button type="button" className="link-button" onClick={() => void changeAccess(folderAsk.write ? 'read' : 'write')}>{folderAsk.write ? tr('chat-moments.readOnlyInstead') : tr('chat-moments.readAndWriteInstead')}</button> : null;
  const changeTask = state === 'review' && reviewComplete && taskOf(detail) !== null && (() => {
    const hidden = (detail?.maskedFields ?? []).some(f => f === 'request' || f.startsWith('request.'));
    return <button type="button" className="link-button" disabled={hidden} title={hidden ? tr('chat-moments.partOfThisTaskIs') : tr('chat-moments.changeTheTaskBeforeYou')}
      onClick={() => { setTaskError(''); setTask(taskOf(detail)); }}>{tr('chat-moments.changeTheTask')}</button>;
  })();
  const index = dock ? dock.ids.indexOf(id) : -1;
  const box = <ApprovalBox recap={ask.recap} question={folderLink ? <>{ask.question} {folderLink}</> : ask.question} main={ask.main} other={ask.other} busy={state === 'busy'} ready={canAnswer}
    onMain={main} onAlways={detail?.canAlways ? mainAlways : undefined} onOther={() => void deny()} onLater={dock ? () => setLater(true) : undefined}
    show={ask.show} always={mac?.steps ? <ol className="approval-steps">{mac.steps.map((s, i) => <li key={i} dir="auto">{s}</li>)}</ol> : always} details={folderAsk ? <><code className="approval-exact" dir="ltr">{folderAsk.path}</code><span className="approval-folder-note">{tr('chat-moments.addedToThisChatS')}</span></> : details || changeTask ? <>{details}{changeTask}</> : undefined} count={dock && dock.ids.length > 1 && index >= 0 ? { at: index + 1, of: dock.ids.length, step: dock.step } : undefined}
    notice={notice} code={codeInBox} onMenu={menuItems.length ? e => more.at(e, menuItems) : undefined}/>;
  const shown = !dock?.el ? 'inline' : !later && index === dock.index ? 'dock' : 'none';
  // CHAT-TIDY-01 D2: the ask shown now sits inside the waiting step when the running task has one.
  const target = shown === 'dock' && stepSlot ? stepSlot : dock?.el;
  return <>
    {shown !== 'inline' && !(shown === 'dock' && stepSlot) && <p className="moment-line approval-wait" onContextMenu={menuItems.length ? e => { e.preventDefault(); more.at(e, menuItems); } : undefined}>
      <span className="approval-wait-dot" aria-hidden="true"/><span className="approval-wait-text" title={said}>{trn('chat-moments.waitsForYou', { said: said })}</span>{later && <button type="button" className="link-button" onClick={() => setLater(false)}>{tr('chat-moments.answerNow')}</button>}</p>}
    {shown === 'inline' ? box : shown === 'dock' && target ? createPortal(box, target) : null}
    <ContextMenu menu={more.menu} onClose={more.close}/>
    {task !== null && detail && <DocumentEditor title={what ? tr('chat-moments.changeTheTask2', { what: String(what) }) : tr('chat-moments.changeTheTask3')} files={[{ id: 'task', name: 'Task.md', content: task }]} maxLength={TASK_MAX}
      note={tr('chat-moments.allowRunsOnlyTheSaved')} saveLabel="Save the task" message={taskError}
      onChange={(_, text) => { setTask(text); setTaskError(''); }} onSave={() => void saveTask()} onClose={() => { setTask(null); setTaskError(''); }}/>}
  </>;
}

/** What a team request changes, in names. The server writes it from the stored request, never the model. */
export type ApprovalChange = { agent: string; field: string; from: string; to: string };
const FIELD_KEYS: Record<string, string> = { name: 'chat-moments.fieldName', description: 'chat-moments.fieldDescription', emoji: 'chat-moments.fieldIcon', system_prompt: 'chat-moments.fieldInstructions', department: 'chat-moments.fieldDepartment', role: 'chat-moments.fieldRole', model: 'chat-moments.fieldModel', allow: 'chat-moments.fieldNewTools', take_away: 'chat-moments.fieldToolsTaken', folder_read: 'chat-moments.fieldFolderRead', folder_edit: 'chat-moments.fieldFolderEdit', delete: 'chat-moments.fieldDelete' };
const fieldName = (f: string) => FIELD_KEYS[f] ? tr(FIELD_KEYS[f]) : f.replace(/^mode_/, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
const agentsIn = (changes: readonly ApprovalChange[]) => [...new Set(changes.map(c => c.agent))];
export function changesWords(changes: readonly ApprovalChange[]): string {
  const names = agentsIn(changes);
  return names.length === 1 ? tr('chat-moments.changeOneAgent', { name: names[0] }) : tr('chat-moments.changeAgents', { count: names.length });
}
/** short = one line per value (the whole text is under Show details). */
export function ChangeList({ changes, short }: { changes: readonly ApprovalChange[]; short?: boolean }) {
  return <ul className="approval-changes" data-short={short || undefined}>{agentsIn(changes).map(name => <li key={name}><Avatar name={name} size={20}/><div><b dir="auto">{name}</b>
    {changes.filter(c => c.agent === name).map(c => <p key={c.field}><span>{fieldName(c.field)}</span>{c.from && <><del dir="auto">{c.from}</del> <UiIcon name="arrow-right" size={11}/> </>}{(c.to || c.from) && <ins dir="auto">{c.to || tr('chat-moments.empty')}</ins>}</p>)}</div></li>)}</ul>;
}
/** TEAM-FILES-01: who gets which folder is in the rows; these words say what it is and when it ends. */
export function folderGrantWords(who: string, changes: readonly ApprovalChange[], params: unknown) {
  const task = (params as { task?: unknown } | null)?.task, count = agentsIn(changes).length;
  return { recap: `${tr('chat-moments.wantsToGiveFolders', { who })} ${typeof task === 'string' && task.trim() ? tr('chat-moments.endsWithTheTask', { task: task.trim().slice(0, 120) }) : tr('chat-moments.endsWithThisWork')}`, question: tr('chat-moments.giveFolderOutside', { count }), main: tr('chat-moments.allow'), other: tr('chat-moments.dontAllow'), show: tr('chat-moments.showDetails') };
}
const baseName = (p: string) => p.split(/[\\/]/).filter(Boolean).at(-1) ?? p;
/** SCREEN-SWITCH-01: one task in chosen apps, or one press that is always asked. Only the stored request is shown; the server checked its names. */
export function macAskWords(who: string, tool: string, params: unknown): { recap: string; question: string; main: string; other: string; show: string; steps?: string[] } | null {
  const p = (params && typeof params === 'object' ? params : {}) as Record<string, unknown>, show = tr('chat-moments.showDetails');
  const texts = (v: unknown): v is string[] => Array.isArray(v) && v.length > 0 && v.every(x => typeof x === 'string');
  if (tool === 'mac_task_start' && texts(p.apps) && texts(p.steps))
    return { recap: `${tr('chat-moments.wantsToUseApps', { who, apps: new Intl.ListFormat(typeof document === 'undefined' ? 'en' : document.documentElement.lang || 'en').format(p.apps) })} ${tr('chat-moments.onlyForThisTask')}`, question: tr('chat-moments.allowTheseApps'), main: tr('chat-moments.allowForThisTask'), other: tr('chat-moments.dontAllow'), show, steps: p.steps };
  if (tool !== 'mac_press_owner' || typeof p.app !== 'string') return null;
  const recap = typeof p.keys === 'string' ? tr('chat-moments.pressKeyIn', { who, key: p.keys, app: p.app, on: String(p.on ?? '') }) : typeof p.label === 'string' && p.label.trim() ? tr('chat-moments.pressNamedIn', { who, label: p.label, app: p.app }) : tr('chat-moments.pressUnnamedIn', { who, app: p.app });
  return { recap, question: tr('chat-moments.pressItOnceQuestion'), main: tr('chat-moments.pressItOnce'), other: tr('chat-moments.dontPress'), show };
}
/** CHAT-FOLDER-ASK-01: the folder, access and reason of a chat_add_folder request, or null. */
export function folderOfAsk(p: unknown): { path: string; write: boolean; reason: string } | null {
  const v = p as { path?: unknown; access?: unknown; reason?: unknown } | null;
  return v && typeof v.path === 'string' && (v.access === 'read' || v.access === 'write') ? { path: v.path, write: v.access === 'write', reason: typeof v.reason === 'string' ? v.reason : '' } : null;
}
/** CH15b-3: the guard's own reasons; only these show the calm "not asked of you" box (other errors stay a tool row). */
const GUARD_REASONS = ['that is the whole disk', 'that is your whole home folder', 'that is a system folder', 'that folder holds keys or passwords', 'that folder holds keys, passwords or app settings', 'that folder holds Girru’s own data'];
/** The shown sentence for each guard reason above, in the same order (the reasons stay as the server writes them). */
const GUARD_SENTENCE_KEYS = ['chat-moments.guardWholeDisk', 'chat-moments.guardWholeHome', 'chat-moments.guardSystemFolder', 'chat-moments.guardKeysOrPasswords', 'chat-moments.guardKeysPasswordsSettings', 'chat-moments.guardGirruData'];
/** CH15b-3: a folder Girru refused before asking — one calm box with OK; after OK one quiet line. */
export function FolderRefused({ call, who }: { call: ToolCall; who?: string }) {
  const [ok, setOk] = useState(false);
  const out = typeof call.output === 'string' ? call.output : '';
  const reason = GUARD_REASONS.find(r => out.startsWith(`Folder not asked for: ${r}.`));
  const asked = folderOfAsk((() => { try { return JSON.parse(call.input); } catch { return null; } })());
  if (!reason || !asked) return null;
  const sentence = tr(GUARD_SENTENCE_KEYS[GUARD_REASONS.indexOf(reason)]);
  if (ok) return <p className="moment-line"><UiIcon name="close" size={12}/>{trn('chat-moments.notAsked', { path: asked.path, sentence: sentence })}</p>;
  return <div className="approval-box folder-refused" role="status">
    <p className="approval-recap">{trn('chat-moments.askedForNeverGiven', { who: who ?? tr('chat-moments.theAgent2'), path: <code dir="ltr">{asked.path}</code>, sentence })}</p>
    <div className="approval-buttons"><button type="button" className="approval-other" onClick={() => setOk(true)}>OK</button></div>
  </div>;
}

/** CHAT-FOLDER-ASK-01 (CH15): the words of a folder ask — the full path, why, and read or read-and-write. */
export function folderWords(who: string, f: { path: string; write: boolean; reason: string }, upgrade = false) {
  const name = baseName(f.path);
  const why = f.reason.trim().replace(/[.\s]+$/, '');
  // CH15b-4: read only first, now it wants to write — one more calm ask.
  if (upgrade) return { recap: `${tr('chat-moments.wantsToWriteIn', { who, name: String(name) })}${why ? ` ${why}.` : ''}`, question: tr('chat-moments.allowWritingInToo', { name: String(name) }), main: tr('chat-moments.allowWriting'), other: tr('chat-moments.notNow'), show: tr('chat-moments.showTheFolder') };
  return { recap: `${tr('chat-moments.needsOutsideFolder', { who, path: f.path })}${why ? ` ${why}.` : ''}`, question: f.write ? tr('chat-moments.letReadAndWriteIn', { who: String(who), name: String(name) }) : tr('chat-moments.letRead', { who: String(who), name: String(name) }), main: tr('chat-moments.allow'), other: tr('chat-moments.deny'), show: tr('chat-moments.showTheFolder') };
}

/** APPROVAL-CALM-01 (CH16): the words of one ask — who wants what and what it changes, one question, the two buttons
 * (light = the recommended answer), and the label of the folded exact details. */
export function calmAsk({ who, what, command, place, hint, file, hand }: { who: string; what: string; command: string | null; place?: string | null; hint?: string; file?: string | null; hand?: boolean }) {
  const clean = (t: string) => t.replace(/[.\s]+$/, '');
  if (command !== null) return { recap: `${place ? tr('chat-moments.wantsToRunCommandIn', { who, place }) : tr('chat-moments.wantsToRunCommandHere', { who })}${hint ? ` ${clean(hint)}.` : ''}`, question: tr('chat-moments.runThisCommandNow'), main: tr('chat-moments.run'), other: tr('chat-moments.notNow'), show: tr('chat-moments.showTheWholeCommand') };
  if (file) return { recap: tr('chat-moments.wantsToChangeFile', { who, file }), question: tr('chat-moments.makeThisChange'), main: tr('chat-moments.allow'), other: tr('chat-moments.deny'), show: tr('chat-moments.showTheChange') };
  if (hand) return { recap: tr('chat-moments.wantsToNothingRuns', { who, what: clean(what) }), question: `${clean(what).replace(/^hand this/, tr('chat-moments.handThisPart'))}?`.replace(/^./, c => c.toUpperCase()), main: tr('chat-moments.allow'), other: tr('chat-moments.deny'), show: tr('chat-moments.showTheTask') };
  return { recap: tr('chat-moments.wantsToColonNothingRuns', { who, what: clean(what) }), question: tr('chat-moments.allowThisOnce'), main: tr('chat-moments.allow'), other: tr('chat-moments.deny'), show: tr('chat-moments.showDetails') };
}

/** Kinds of ask whose exact details the owner keeps open (this window, until it closes). */
export const shownKinds = new Set<string>();
/** A box that just appeared (or replaced another) waits this long before its main button works. */
export const SETTLE_MS = 600;
/** APPROVAL-CALM-01 (CH16): one calm box for every ask — two sentences, one question, the recommended answer light and
 * first, the other dark, X = later (never a no), the exact details folded under “Show …”, 1 of N when several wait.
 * ⌘↩ answers with the light button; Esc is later. */
export function ApprovalBox({ recap, question, main, other, onMain, onAlways, onOther, onLater, details, always, code, show, ready = true, busy, count, notice, onMenu }: {
  recap: ReactNode; question: ReactNode; main: string; other: string; onMain: () => void; /** ALWAYS-ALLOW-01: allow, and never ask for this kind again; only when the server says the kind may stand. */ onAlways?: () => void; onOther: () => void; onLater?: () => void;
  details?: ReactNode; always?: ReactNode; code?: ReactNode; show?: string; ready?: boolean; busy?: boolean; count?: { at: number; of: number; step: (by: number) => void }; notice?: string; onMenu?: (e: React.MouseEvent) => void;
}) {
  // CH16 rule 5: once “Show …” is opened for a kind of ask (the command, the change, the task), it stays open for that kind.
  const [open, setOpenState] = useState(() => !!show && shownKinds.has(show));
  const setOpen = (f: (v: boolean) => boolean) => setOpenState(v => { const next = f(v); if (show) { if (next) shownKinds.add(show); else shownKinds.delete(show); } return next; });
  // Docked, another ask can take this place: the main button waits a moment so a click or ⌘↩ meant for one never answers the next.
  const [settle, setSettle] = useState(!!onLater);
  useEffect(() => { if (!onLater) return; setSettle(true); const t = setTimeout(() => setSettle(false), SETTLE_MS); return () => clearTimeout(t); }, [recap, question, !!onLater]);
  ready = ready && !settle;
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' && onLater) { e.preventDefault(); onLater(); }
    else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && ready && !busy) { e.preventDefault(); onMain(); }
    else if (count && e.altKey && (e.metaKey || e.ctrlKey) && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); count.step(e.key === 'ArrowDown' ? 1 : -1); }
  };
  return <section className="approval-box" role="group" aria-label={tr('chat-moments.waitsForYou2')} onKeyDown={keys} onContextMenu={onMenu ? e => { e.preventDefault(); onMenu(e); } : undefined}>
    <div className="approval-box-head">
      {count && <span className="approval-box-count"><button type="button" className="dk-icon" aria-label={tr('chat-moments.previousRequest')} title={tr('chat-moments.previousRequest2')} onClick={() => count.step(-1)}><UiIcon name="chevron-left" size={12}/></button>
        {count.at} of {count.of}<button type="button" className="dk-icon" aria-label={tr('chat-moments.nextRequest')} title={tr('chat-moments.nextRequest2')} onClick={() => count.step(1)}><UiIcon name="chevron" size={12}/></button></span>}
      <span style={{ flex: 1 }}/>
      {onMenu && <button type="button" className="dk-icon" aria-label={tr('chat-moments.moreForThisRequest')} title={tr('chat-moments.moreForThisRequest')} onClick={onMenu}><UiIcon name="more" size={14}/></button>}
      {onLater && <button type="button" className="dk-icon" aria-label={tr('chat-moments.later')} title={tr('chat-moments.laterItStaysInApprovals')} onClick={onLater}><UiIcon name="close" size={13}/></button>}
    </div>
    <p className="approval-box-recap">{recap}</p>
    {always}
    {details && show && <div className="approval-box-details">
      <button type="button" className="link-button" aria-expanded={open} onClick={() => setOpen(v => !v)}>{open ? tr('chat-moments.hide', { show: String(show) }) : tr('chat-moments.show', { show: String(show) })}</button>
      {open && <div className="approval-box-exact">{details}</div>}
    </div>}
    {code ?? <div className="approval-box-ask">
      <b dir="auto">{question}</b>
      <span className="approval-box-buttons">
        <button type="button" className="approval-main" disabled={!ready || busy} title={`${main} (⌘↩)`} onClick={onMain}>{main}</button>
        {onAlways && <button type="button" className="approval-other" disabled={!ready || busy} title={tr('chat-moments.alwaysAllowHint')} onClick={onAlways}><UiIcon name="check" size={13}/>{tr('chat-moments.alwaysAllow')}</button>}
        <button type="button" className="approval-other" disabled={busy} onClick={onOther}>{other}</button>
      </span>
    </div>}
    {notice && <p className="moment-hint" role="status">{notice}</p>}
  </section>;
}

/** CH6/CH10 Stop asking for one person: "What agents may do" with that agent and action picked (its Allow is the rule).
 * Hand-offs, commands and a tool's own request always ask; no rule lifts them, so the item says so. */
export function alwaysAllow(detail: Pick<Detail, 'agentId' | 'category'> | null, open: (agentId: string, category: string) => void): Exclude<MenuItem, 'sep'> {
  const category = detail?.category ?? '';
  if (!detail?.agentId || !(permissionCategories as readonly string[]).includes(category)) return { label: tr('chat-moments.alwaysAsksNoRuleCan'), icon: 'lock', disabled: true, run: () => {} };
  return { label: tr('chat-moments.alwaysAllowThisWhatAgents'), icon: 'check', run: () => open(detail.agentId!, category) };
}

/** CH6/CH10: why a hand-off did not finish, from the hand-off's own receipt ("Team request did not finish (timed_out): …"). */
export type HandOffFailure = 'timed_out' | 'no_model' | 'model_unavailable';
export function handOffFailure(call: Pick<ToolCall, 'name' | 'output' | 'running'>): HandOffFailure | null {
  if (call.name !== 'team_delegate' || call.running || !call.output) return null;
  return (/^Team request did not finish \((timed_out|no_model|model_unavailable)\): /.exec(call.output)?.[1] as HandOffFailure | undefined) ?? null;
}

/** CH6/CH10: a hand-off that ran out of time or whose person cannot answer — one sentence and the owner's next step. */
function HandOffMoment({ why, name, agentId, request }: { why: HandOffFailure; name: string; agentId?: string; request?: string }) {
  const { onDraft, onOpenAgent } = useContext(MomentsContext);
  const timed = why === 'timed_out';
  // Hand it again only drafts a message to the lead; it is sent (and approved) like any other.
  const act = timed ? (onDraft && request ? { label: tr('chat-moments.handItAgain'), run: () => onDraft(`Hand this to ${name} again: ${request}`) } : null)
    : onOpenAgent && agentId ? { label: tr('chat-moments.setAModel'), run: () => onOpenAgent(agentId) } : null;
  return <div className="moment-card team-moment" data-tone="needs" role="note">
    <p><UiIcon name={timed ? 'clock' : 'cpu'} size={14}/>{timed ? tr('chat-moments.ranOutOfTime', { name: String(name) }) : tr('chat-moments.cannotAnswer', { name: String(name), value: why === 'no_model' ? tr('chat-moments.noModelSet') : tr('chat-moments.modelUnavailable') })}</p>
    {act && <div className="moment-actions"><button type="button" className="moment-main" onClick={act.run}>{act.label}</button></div>}
  </div>;
}

/** CH6: a part of the work handed to another agent — the ask, then its report. */
export function DelegationCard({ call, nested, children }: { call: ToolCall; nested?: boolean; children?: ReactNode }) {
  const { agentName, agentAbout, subAgentOf, steps, onStop } = useContext(MomentsContext);
  const [open, setOpen] = useState(false);
  // CH6: the task the waiting approval holds now (the owner may have changed it before Allow once).
  const [task, setTask] = useState<{ text: string; changed: boolean } | null>(null);
  let input: { agent_id?: string; request?: string } = {};
  try { input = JSON.parse(call.input); } catch { /* shown without the ask */ }
  const name = agentName?.(input.agent_id) ?? input.agent_id ?? 'an agent';
  const about = agentAbout?.(input.agent_id);
  const parentId = subAgentOf?.(input.agent_id);
  const why = handOffFailure(call);
  const state = call.running ? tr('chat-moments.handStateWorking') : call.approvalId ? tr('chat-moments.handStateWaits') : why === 'timed_out' ? tr('chat-moments.handStateTimedOut') : why ? tr('chat-moments.handStateCannotAnswer') : call.isError ? tr('chat-moments.handStateDidNotFinish') : tr('chat-moments.done');
  const moment = why && <HandOffMoment why={why} name={name} agentId={input.agent_id} request={input.request}/>;
  const time = call.ms && !call.running ? ` · ${duration(call.ms)}` : '';
  // CH6: a hand-off to a sub-agent says whose it is; under its lead's card it is one nested line.
  const verb = call.approvalId ? tr('chat-moments.verbWantsToHandTo') : nested && parentId ? (agentName?.(parentId) ? tr('chat-moments.verbNamedHandedToSub', { name: agentName(parentId)! }) : tr('chat-moments.verbItHandedToSub')) : parentId ? (agentName?.(parentId) ? tr('chat-moments.verbHandedToNamedSub', { name: agentName(parentId)! }) : tr('chat-moments.verbHandedToALeadSub')) : tr('chat-moments.verbHandedTo');
  const step = call.running ? steps?.find(x => x.agentId === input.agent_id) : undefined;
  const head = <p className="handoff-head">{!nested && <UiIcon name="handoff" size={14}/>}<span className="handoff-verb">{verb}</span><AgentFace className="composer-face" name={name} size={24}/><b>{name}</b>{about && !nested && <span className="handoff-about">{about}</span>}<span className="moment-hint handoff-state">{state}{time}</span></p>;
  if (nested) return <div className="handoff-sub">{head}{input.request && <p className="handoff-ask" dir="auto">{input.request}</p>}{moment}</div>;
  return <div className="moment-card handoff" data-tone={call.approvalId ? 'needs' : undefined}>
    {head}
    {(task?.text ?? input.request) && <p className="handoff-ask" dir="auto">{task?.text ?? input.request}</p>}
    {call.approvalId && task && (task.changed || task.text !== input.request) && <p className="moment-hint handoff-changed"><UiIcon name="pencil" size={11}/>{tr('chat-moments.youChangedTheTaskAllow')}</p>}
    {children}
    {/* CH6: while it works, one live line with the step it is on and Stop. */}
    {call.running && <div className="handoff-live" role="status"><span className="pulse" aria-hidden="true"/><span className="handoff-step">{stepLabel(step?.tool)}</span>
      {step && <Since at={step.at}/>}
      {onStop && <button type="button" className="row-tool handoff-stop" aria-label={tr('chat-moments.stop')} title={tr('chat-moments.stopAlsoStopsWhatIt')} onClick={onStop}><UiIcon name="stop" size={10}/></button>}</div>}
    {moment}
    {call.output && !call.approvalId && !why && <><button type="button" className="handoff-fold" aria-expanded={open} onClick={() => setOpen(v => !v)}><span className="caret" aria-hidden="true"><UiIcon name="chevron" size={12}/></span>{trn('chat-moments.sReport', { name: String(name) })}</button>
      {open && <div className="handoff-report" dir="auto">{call.output}</div>}</>}
    {call.approvalId && <ApprovalCard call={call} who={tr('chat-moments.theLead')} what={tr('chat-moments.handThisTo', { name: String(name) })} onTask={(text, changed) => setTask({ text, changed })}/>}
  </div>;
}

/** The step a delegated agent is on, in plain words ("Reading Hero.tsx" style verbs; the tool name otherwise). */
function stepLabel(tool?: string): string {
  if (!tool || tool === 'thinking') return tr('chat-moments.thinking');
  const v = toolView({ name: tool, input: '{}', running: true });
  return v.verb && v.target && v.target !== tool.toLowerCase() ? `${v.verb} ${v.target}` : v.verb || tool;
}

/** "0:32" since a time, ticking every second. */
function Since({ at }: { at: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const s = Math.max(0, Math.floor((now - Date.parse(at)) / 1000));
  return Number.isFinite(s) ? <span className="moment-hint">{Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}</span> : null;
}

/** CH10 Undo: a reply that changed files says so in one line with Review and Undo; afterwards Redo. */
export function ChangesLine({ turn, messageId }: { turn: Turn; messageId: string }) {
  const { client, conversationId, onReviewChanges, onReviewFile, onChanged, changeCards } = useContext(MomentsContext);
  const [undone, setUndone] = useState(turn.changes?.undone ?? false);
  const [files,setFiles]=useState<WireChanges|null>(null),[filesError,setFilesError]=useState(false);
  const [open,setOpen]=useState(false);
  useEffect(()=>{let live=true;setFiles(null);setFilesError(false);if(open&&client&&conversationId&&turn.changes?.files&&!turn.changes.unavailable){void client.request({method:'GET',path:`/api/chat/conversations/${conversationId}/messages/${messageId}/changes`} as never).then(response=>{if(!live)return;if(response.status===200)setFiles(response.body as WireChanges);else setFilesError(true);}).catch(()=>{if(live)setFilesError(true);});}return()=>{live=false;};},[client,conversationId,messageId,turn.changes?.files,turn.changes?.unavailable,open]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const go = async (redo: boolean) => {
    if (!client || !conversationId || busy) return;
    setBusy(true); setError('');
    try {
      const r = await client.request({ method: 'POST', path: `/api/chat/conversations/${conversationId}/messages/${messageId}/undo`, body: redo ? { redo: true } : {} } as never);
      if (r.status === 200) { setUndone(!redo); onChanged?.(); }
      else setError(r.status === 409 ? tr('chat-moments.someOfTheseFilesChanged') : tr('chat-moments.itDidNotWorkTry'));
    } catch { setError(tr('chat-moments.noConnectionTryAgain')); }
    setBusy(false);
  };
  // ⇧⌘Z in the chat redoes the newest undone card (ChatView picks it); the card runs its own Redo, so its errors show here.
  const usable = !!turn.changes?.files && !turn.changes.unavailable && !!client && !!conversationId;
  useEffect(() => {
    if (!changeCards || !usable) return;
    changeCards.set(messageId, { undone, redo: () => void go(true) });
    return () => { changeCards.delete(messageId); };
  });
  if (turn.changes?.unavailable) return <p className="moment-line changes"><UiIcon name="lock" size={12}/>{tr('chat-moments.undoNotAvailableForThis')}</p>;
  if (!usable || !turn.changes) return null;
  const n = turn.changes.files;
  // CHAT-FILES-02 (Mohamed, 2026-12-30): Changes beside the chat shows the change itself, so here stands one quiet line.
  // Its files open under it; Review and Undo show when the pointer or the keyboard is on it (always on a phone).
  return <div className="reply-changes" role="note" data-undone={undone || undefined}>
    <p className="moment-line changes">
      <button type="button" className="reply-changes-what" aria-expanded={open} onClick={() => setOpen(v => !v)}><span>{undone ? tr('chat-moments.undoneBackAsBefore', { n: String(n), value: tr('chat-moments.restoredFiles', { count: n }) }) : tr('chat-moments.changed', { n: String(n), value: tr('chat-moments.fileNoun', { count: n }) })}</span>
        {!undone && turn.changes?.added !== undefined && <span className="reply-changes-sum"><span className="diff-add">+{turn.changes.added}</span> <span className="diff-del">−{turn.changes.removed}</span></span>}<UiIcon name="chevron" size={11}/></button>
      <span className="reply-changes-do">
        {!undone && onReviewChanges && <button type="button" className="link-button" onClick={onReviewChanges}>{tr('chat-moments.review')}</button>}
        <button type="button" className="link-button" disabled={busy} onClick={() => void go(undone)}>{undone ? tr('chat-moments.redo') : tr('chat-moments.undoTheseChanges')}</button>
      </span>
      {error && <span className="moment-hint" role="alert">{error}</span>}
    </p>
    {open && <>
    {files&&<ul className="reply-change-files" aria-label={tr('chat-moments.filesChangedInThisReply')}>{files.changes.map(file=><li key={file.path}><button type="button" disabled={!onReviewFile} title={file.path} onClick={()=>onReviewFile?.(messageId,file.path,files)}><span className="reply-change-path" dir="ltr">{file.path}</span><span className="reply-change-count">{file.added===null||file.removed===null?<span>{tr('chat-moments.binary')}</span>:<><span className="diff-add">+{file.added}</span><span className="diff-del">−{file.removed}</span></>}</span></button></li>)}</ul>}
    {files?.truncated&&<p className="moment-hint">{tr('chat-moments.onlyTheFirst1000Files')}</p>}
    {!files&&<p className="moment-hint">{filesError?tr('chat-moments.savedFileListUnavailable'):tr('chat-moments.loadingChangedFiles')}</p>}
    </>}
  </div>;
}

/** CH3 ⇧⌘Z: the newest reply whose file changes are undone (its card is on screen), or null when there is none. */
export function redoTarget(turns: readonly Turn[], cards: ReadonlyMap<string, { undone: boolean }>): string | null {
  for (let i = turns.length - 1; i >= 0; i--) { const t = turns[i]; if (t.role === 'assistant' && t.changes?.files && cards.get(t.key)?.undone) return t.key; }
  return null;
}

/** CH1/CH8c: who works or answered in this chat — the lead, each agent that wrote a reply, then each agent handed a part (first seen first). */
export function chatPeople(turns: readonly Turn[], leadId: string | null, nameOf: (id: string | null | undefined) => string): string[] {
  const ids: (string | null)[] = [leadId];
  for (const t of turns) {
    if (t.role !== 'assistant') continue;
    ids.push(t.agentId ?? leadId);
    for (const p of t.parts) if (p.kind === 'tools') for (const c of p.calls) if (c.name === 'team_delegate') { try { const a = (JSON.parse(c.input) as { agent_id?: unknown }).agent_id; if (typeof a === 'string' && a) ids.push(a); } catch { /* no target */ } }
  }
  return [...new Set(ids.map(nameOf))];
}

/** CH1/CH8c: with the side panel hidden, up to three small faces in the title bar; the tooltip names everyone, a click opens Team. */
export function TitleFaces({ names, onOpen }: { names: readonly string[]; onOpen: () => void }): ReactNode {
  if (!names.length) return null;
  const all = names.join(', ');
  return <button type="button" className="tool title-faces" aria-label={tr('chat-moments.team', { all: String(all) })} title={tr('chat-moments.openTeam', { all: String(all) })} onClick={onOpen}>
    {names.slice(0, 3).map((n, i) => <AgentFace key={i} className="composer-face" name={n} size={24}/>)}
  </button>;
}

/** CH2: the chat's task list above the box (the latest plan), folded to one line. */
export function TaskList({ turns, who, waits = 0 }: { turns: readonly Turn[]; who?: string; waits?: number }): ReactNode {
  const [open, setOpen] = useState(false);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.altKey && (e.metaKey || e.ctrlKey) && e.code === 'KeyT') { e.preventDefault(); setOpen(v => !v); } }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, []);
  // CHAT-LIVE-01 (LW3): one plan per task. The newest reply's plan (live while it runs); an older plan stays only while it has steps left.
  const replies = turns.filter(t => t.role === 'assistant');
  const lastReply = replies.at(-1);
  const last = [...replies].reverse().find(t => planOf(t));
  const steps = last ? planOf(last) : null;
  if (!steps?.length || !last) return null;
  const finished = steps.every(s => s.status === 'done' || s.status === 'skipped');
  // A finished plan leaves the box; the reply keeps its one line ("Plan · 3 of 3 done").
  if (finished && last.status !== 'running') return null;
  const main = steps.filter(s => !s.parent);
  const done = main.filter(s => s.status === 'done').length;
  const running = last.status === 'running';
  const working = running ? steps.find(s => s.status === 'active' && s.parent) ?? steps.find(s => s.status === 'active') ?? steps.find(s => s.status === 'pending') : undefined;
  return <section className="task-list" aria-label={tr('chat-moments.tasks')} data-live={running || undefined}>
    <button type="button" className="task-head" aria-expanded={open} onClick={() => setOpen(v => !v)} title="Tasks (⌥⌘T)">
      <span className="chat-project-chevron" data-open={open || undefined}><UiIcon name="chevron" size={11}/></span>
      <b>{tr('chat-moments.tasks')}</b><span>{done} of {main.length} done</span>{working && <span className="task-now">· {working.title}</span>}
      {/* CH1: approvals of this chat that wait for the owner, in amber. */}
      {waits > 0 && <span className="task-waits">· {waits} {waits === 1 ? 'waits' : 'wait'} {tr('chat-moments.forYou')}</span>}
      {running && <span className="task-bar" aria-hidden="true"><span style={{ width: `${main.length ? Math.round(done / main.length * 100) : 0}%` }}/></span>}</button>
    {open && <ol>{steps.map((s: PlanStep, i) => <li key={i} data-state={s.status} data-sub={s.parent ? true : undefined}>{running && s === working ? <ChatOrb state="work" size={14}/> : <span className="task-dot" aria-hidden="true">{s.status === 'done' ? <UiIcon name="check" size={10}/> : null}</span>}<span dir="auto">{s.title}</span>{who && !s.parent && (s === working || s.status === 'done') && <small>{who}</small>}</li>)}</ol>}
  </section>;
}

/** Desktop notification when long work ends while the window is in the back (CH10). */
export function notifyDone(title: string, body: string) {
  try {
    if (typeof document === 'undefined' || document.visibilityState === 'visible') return;
    const desktop = typeof window === 'undefined' ? undefined : (window as unknown as { dproApp?: { notifyDone?: () => Promise<boolean> } }).dproApp;
    if (desktop?.notifyDone) { void desktop.notifyDone().catch(() => {}); return; }
    if (typeof Notification === 'undefined') return;
    if (Notification.permission === 'granted') new Notification(title, { body, silent: false });
    else if (Notification.permission === 'default') void Notification.requestPermission();
  } catch { /* notifications are optional */ }
}

/** CHAT-LIVE-01 (LW2) + CHAT-CONTENT-01: the agent's question: numbered answers (its pick first, marked Recommended, a reason under each),
 * "Something else…", 1–5 to answer, Esc to skip; several can be picked when the agent allows it. After an answer it is one line. */
/** True when the text's first strong letter reads right to left (Arabic, Hebrew, Persian…). */
export function rtlText(text: string): boolean {
  const m = /[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF]|[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.exec(text);
  return !!m && /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.test(m[0]);
}

export function ChoiceCard({ choice, open, answered }: { choice: ChoiceAsk; open: boolean; answered?: string }) {
  const { onAnswer, onDraft } = useContext(MomentsContext);
  const [picked, setPicked] = useState<string[]>([]);
  const [own, setOwn] = useState<string | null>(null);
  const [sent, setSent] = useState<string | undefined>(answered);
  const [skipped, setSkipped] = useState(false);
  const card = useRef<HTMLElement>(null);
  const done = sent ?? answered;
  // 1–5 work at once: the card takes the focus when it appears, unless you are typing somewhere.
  useEffect(() => { if (!open || done) return; const a = document.activeElement; if (!a || a === document.body || !(a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement)) card.current?.focus({ preventScroll: true }); }, [open, done]);
  const send = (text: string) => { const t = text.trim(); if (!t || !onAnswer) return; setSent(t); onAnswer(t); };
  const order = choice.suggested ? [choice.suggested - 1, ...choice.options.map((_, i) => i).filter(i => i !== choice.suggested! - 1)] : choice.options.map((_, i) => i);
  const pick = (i: number) => { const o = choice.options[i]; if (choice.multiple) setPicked(v => v.includes(o) ? v.filter(x => x !== o) : [...v, o]); else send(o); };
  if (done || !open || skipped) return <p className="moment-line choice-done"><UiIcon name={done ? 'check' : 'info'} size={12}/>{done ? <>{trn('chat-moments.youChose', { b: <b dir="auto">{done}</b> })}</> : skipped ? <span>{trn('chat-moments.skipped', { span: <span dir="auto">{choice.question}</span> })}</span> : <span dir="auto">{choice.question}</span>}
    {(done || skipped) && open && onDraft && <button type="button" className="link-button" onClick={() => { setSkipped(false); onDraft(`About "${choice.question}": `); }}>{done ? tr('chat-moments.change') : tr('chat-moments.answer')}</button>}</p>;
  // CHAT-TIDY-01: the card follows the question's reading direction (Arabic from the right), hint line included.
  return <section ref={card} className="moment-card choice-card" dir={rtlText(choice.question) ? 'rtl' : undefined} aria-label={tr('chat-moments.aChoiceForYou')} tabIndex={-1}
    onKeyDown={e => {
      if (e.target instanceof HTMLInputElement) { if (e.key === 'Escape') { e.preventDefault(); setOwn(null); } return; }
      const n = Number(e.key);
      if (n >= 1 && n <= order.length) { e.preventDefault(); pick(order[n - 1]); }
      else if (e.key === 'Escape') { e.preventDefault(); setSkipped(true); }
    }}>
    <strong className="choice-question" dir="auto">{choice.question}</strong>
    <div className="choice-options" role="group" aria-label={tr('chat-moments.answers')}>
      {order.map((i, k) => { const on = picked.includes(choice.options[i]); const rec = choice.suggested === i + 1;
        return <button key={choice.options[i]} type="button" className="choice-option" data-recommended={rec || undefined} aria-pressed={choice.multiple ? on : undefined} disabled={!onAnswer} onClick={() => pick(i)}>
          <span className="choice-num" aria-hidden="true">{choice.multiple && on ? <UiIcon name="check" size={11}/> : k + 1}</span>
          <span className="choice-text"><span className="choice-label" dir="auto">{choice.options[i]}{rec && <small className="choice-rec">{tr('chat-moments.recommended')}</small>}</span>
            {choice.reasons?.[i] && <span className="choice-reason" dir="auto">{choice.reasons[i]}</span>}</span>
        </button>; })}
      {own === null
        ? <button type="button" className="choice-option choice-else" onClick={() => setOwn('')}><span className="choice-num" aria-hidden="true"><UiIcon name="pencil" size={11}/></span><span dir="auto">{tr('chat-moments.somethingElse')}</span></button>
        : <form className="choice-own" onSubmit={e => { e.preventDefault(); send(own); }}><UiIcon name="pencil" size={12}/><input autoFocus value={own} onChange={e => setOwn(e.target.value)} placeholder={tr('chat-moments.sayItYourWayThen')} aria-label={tr('chat-moments.yourOwnAnswer')} dir="auto"/></form>}
    </div>
    {choice.multiple && <span className="moment-actions"><button type="button" className="moment-main" disabled={!picked.length || !onAnswer} onClick={() => send(picked.join(', '))}>{tr('chat-moments.continueWith')} {picked.length || 'none'}</button></span>}
    <p className="choice-hint"><span>{tr('chat-moments.press')} {order.slice(0, 3).map((_, k) => k + 1).join(', ')}{order.length > 3 ? '…' : ''} {tr('chat-moments.orTypeYourOwnEsc')}</span>{choice.multiple && <span>{tr('chat-moments.severalCanBePicked')}</span>}</p>
  </section>;
}

/** VOICE-SETUP-01: the voice change the agent offered; done here after the owner's press. */
export function VoiceSetupCard({ offer }: { offer: VoiceSetupOffer }) {
  const { storeClient } = useContext(MomentsContext);
  if (!storeClient) return null;
  return <ChatVoiceSetupCard client={storeClient} offer={offer}/>;
}

/** STORE-SUGGEST-01 + CHAT-STORE-01: Store items the agent found; installed here after the owner's press. */
export function StoreCards({ items, query = '' }: { items: readonly StoreSuggestion[]; query?: string }) {
  const { onOpenStoreItem, storeClient, onSearchStore } = useContext(MomentsContext);
  if (!items.length || !storeClient) return null;
  return <ChatStoreCard client={storeClient} items={items} owner={!!onOpenStoreItem} onOpen={onOpenStoreItem} {...(query && onSearchStore ? { onShowAll: () => onSearchStore(query) } : {})}/>;
}

/** Content Planner (board P9): the posts this reply wrote, approved here by the owner's press. */
export function PlannerPosts({ ids }: { ids: readonly string[] }) {
  const { storeClient, onOpenPlannerPost, girruBrowser } = useContext(MomentsContext);
  useTellPlannerCards();
  return ids.length && storeClient && onOpenPlannerPost ? <ChatPlannerCard client={storeClient} ids={ids} onOpen={onOpenPlannerPost} girruBrowser={girruBrowser}/> : null;
}

/** CHAT-ORCH-01 (LW4): the sessions a reply started, each with its live state and Open. */
export function SessionsCard({ sessions }: { sessions: readonly StartedSession[] }) {
  const { onOpenChat, onStopChat, chatState, agentName } = useContext(MomentsContext);
  if (!sessions.length) return null;
  const rows = sessions.map(x => ({ ...x, st: chatState?.(x.id) }));
  const working = rows.filter(r => r.st?.running && !r.st.waiting).length, needs = rows.filter(r => (r.st?.waiting ?? 0) > 0).length;
  return <section className="moment-card sessions-card" aria-label={tr('chat-moments.sessions')}>
    <p className="sessions-head"><UiIcon name="branch" size={13}/>{trn('chat-moments.started', { length: rows.length })} {rows.length === 1 ? 'session' : 'sessions'}{working ? tr('chat-moments.working', { working: String(working) }) : ''}{needs ? tr('chat-moments.needsYou', { needs: String(needs) }) : ''}</p>
    {rows.map(r => <div key={r.id} className="session-row" data-state={r.st?.waiting ? 'needs' : r.st?.running ? 'working' : 'idle'}>
      <AgentFace className="avatar" name={agentName?.(r.agentId) ?? '?'} agentId={r.agentId} size={24}/>
      <span className="session-text"><b dir="auto">{r.st?.title || r.title}</b><small>{agentName?.(r.agentId) ?? r.agentId} · {r.st?.waiting ? tr('chat-moments.needsYou2') : r.st?.running ? tr('chat-moments.working2') : r.st ? tr('chat-moments.done') : tr('chat-moments.notInTheList')}</small></span>
      <span className="session-actions">{onOpenChat && <button type="button" className="ghost-action" title={tr('chat-moments.openTheSessionEnter')} onClick={() => onOpenChat(r.id)}>{tr('chat-moments.open')}</button>}
        {onStopChat && r.st?.running && <button type="button" className="ghost-action" aria-label={tr('chat-moments.stop2', { title: String(r.title) })} title={tr('chat-moments.stopWhatItDidSo')} onClick={() => onStopChat(r.id)}><UiIcon name="stop" size={12}/></button>}</span>
    </div>)}
  </section>;
}

/** CHAT-ORCH-01 (LW4 §6): inside a sub-session, who started it and where it reports. */
export function StartedByLine({ parentId, parentTitle }: { parentId: string; parentTitle?: string }) {
  const { onOpenChat } = useContext(MomentsContext);
  return <p className="moment-line started-by"><UiIcon name="branch" size={12}/>{tr('chat-moments.startedFrom')} {onOpenChat ? <button type="button" className="link-button" onClick={() => onOpenChat(parentId)}>{parentTitle || tr('chat-moments.itsParentChat')}</button> : parentTitle || tr('chat-moments.itsParentChat')} {tr('chat-moments.reportsBackThere')}</p>;
}

/** CHAT-CONTENT-01: the files a reply changed, wrote or read. `fresh`: it made this file, it was not there to read before. */
export type ReplyFile = { path: string; status: 'changed' | 'written' | 'read'; fresh?: boolean; detail?: string; mark?: string };
export function replyFiles(parts: readonly Part[]): ReplyFile[] {
  const out = new Map<string, ReplyFile>();
  const rank = { read: 0, written: 1, changed: 2 } as const;
  for (const p of parts) if (p.kind === 'tools') for (const c of p.calls) {
    if (c.isError || c.running || c.output === undefined || /private draft|^Waiting for owner approval/.test(c.output)) continue;
    const v = toolView({ ...c, running: false });
    if (v.kind !== 'read' && v.kind !== 'write' && v.kind !== 'edit') continue;
    const path = ['path', 'file', 'file_path', 'filename'].map(k => v.args[k]).find((x): x is string => typeof x === 'string' && !!x && x !== '.');
    if (!path || /\/$/.test(path) || /^Folder /.test(c.output)) continue;
    const status: ReplyFile['status'] = v.kind === 'edit' ? 'changed' : v.kind === 'write' ? 'written' : 'read';
    const bytes = /\((\d+) bytes\)/.exec(c.output)?.[1];
    const lines = /lines \d+–\d+ of (\d+)/.exec(c.output)?.[1];
    const detail = bytes ? (Number(bytes) < 1024 ? `${bytes} B` : `${Math.round(Number(bytes) / 1024)} KB`) : lines ? `${lines} lines` : undefined;
    const mark = typeof v.args.pattern === 'string' ? v.args.pattern : undefined;
    const prev = out.get(path);
    const fresh = prev ? prev.fresh === true : status === 'written' && !/\b(?:updated|overwr\w+|replaced)\b/i.test(c.output.slice(0, 300));
    if (!prev || rank[status] >= rank[prev.status]) out.set(path, { path, status, ...(fresh ? { fresh } : {}), ...(detail ? { detail } : {}), ...(mark ?? prev?.mark ? { mark: mark ?? prev?.mark } : {}) });
  }
  return [...out.values()].slice(0, 12);
}
/**
 * CHAT-FILES-02 (Mohamed, 2026-12-30): what a reply read or changed stays in its steps and in Changes beside the chat.
 * Under the answer stands only a file it newly made, and only when the answer does not name it already. Of several new
 * files only documents and media are named: many new code files are a change, not something to open one by one.
 */
export function madeFiles(files: readonly ReplyFile[], answer: string): ReplyFile[] {
  const made = files.filter(f => f.fresh);
  const shown = made.length > 1 ? made.filter(f => !['code', 'js', 'ts', 'css', 'shell', 'data'].includes(fileKind(f.path))) : made;
  return shown.filter(f => !answer.includes(f.path.split('/').at(-1) ?? f.path));
}
const MADE_SHOWN = 3;
export function MadeFiles({ files }: { files: readonly ReplyFile[] }) {
  const [all, setAll] = useState(false);
  if (!files.length) return null;
  return <p className="made-files" role="group" aria-label={tr('chat-moments.filesInThisReply')}>
    {(all ? files : files.slice(0, MADE_SHOWN)).map(f => <FileRef key={f.path} path={f.path}/>)}
    {!all && files.length > MADE_SHOWN && <button type="button" className="link-button" onClick={() => setAll(true)}>+{files.length - MADE_SHOWN}</button>}
  </p>;
}
