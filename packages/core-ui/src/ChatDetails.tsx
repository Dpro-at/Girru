// CHAT-BUILD-01 stage 4 (CH8): the chat's side panel. One status line on top (how full the chat is,
// tokens by model, who works now), then only the parts that have something, in the person's order:
// Place (folders, schedule) · Team (who works, with their model; Stop) · Results (changes, files made)
// · Rules and Memory rows (CHAT-ENV-ROWS: open Library › Rules and the project's Memory) · From memory · MCP connections. Each part folds (a one-line summary stays) and moves (drag or ⌥↑/⌥↓);
// folds and order are saved per person. Hidden, the panel becomes a thin rail of icons with dots.
import { companyName, companyParts } from './company-marks';
import { ProviderMark } from './providers';
import { codingAppOf, providerOfModel, type CodingAppId } from './provider-list.js';
import { useProjectCounts } from './project-links';
import { AgentFace } from './AgentFace';
import { Fragment, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { ServiceLogo, serviceMark } from './ServiceLogo';
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, ReactNode } from 'react';
import type { ConversationsController } from './conversations';
import type { SessionClient } from './session';
import type { ChatRecallController } from './chat-recall';
import { ContextCard } from './ChatRecall';
import { UiIcon } from './ui-icons';
import type { UiIconName } from './ui-icons';
import { ContextMenu, useMenu } from './desktop-ui';
import type { MenuItem } from './desktop-ui';
import { turnOutputs } from './turns';
import { canRevealFolder, revealFolder } from './chat-actions';
import { answersLabel } from './ChatComposerControls';
import { tr, trn } from './i18n';
import { isPhoneShell } from './phone-terminal-keys';

// CHAT-PANEL-ARRANGE: 'places' = the Memory and Rules rows after Team; From memory last. Arrange the panel hides parts.
export type PanelPart = 'places' | 'place' | 'team' | 'results' | 'mcp' | 'memory';
export const PANEL_PARTS: readonly { id: PanelPart; name: string; icon: UiIconName }[] = [
  { id: 'place', get name() { return tr('chat-details.partPlace'); }, icon: 'folder' }, { id: 'team', get name() { return tr('chat-details.team'); }, icon: 'users' }, { id: 'places', get name() { return tr('chat-details.partPlaces'); }, icon: 'scale' }, { id: 'results', get name() { return tr('chat-details.results'); }, icon: 'diff' },
  { id: 'mcp', get name() { return tr('chat-details.mcpConnections'); }, icon: 'tool' }, { id: 'memory', get name() { return tr('chat-details.fromMemory'); }, icon: 'brain' },
];
export type PanelPrefs = { order: PanelPart[]; folded: PanelPart[]; hidden: PanelPart[] };
export const DEFAULT_PANEL: PanelPrefs = { order: PANEL_PARTS.map(p => p.id), folded: ['memory'], hidden: [] };
export const PANEL_PATH = '/api/chat/panel';
const isPart = (x: unknown): x is PanelPart => typeof x === 'string' && PANEL_PARTS.some(p => p.id === x);
export function readPanel(raw: unknown): PanelPrefs {
  const v = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  let order = [...new Set((Array.isArray(v.order) ? v.order as unknown[] : []).filter(isPart))];
  // Adopt the new default for older layouts, preserving deliberately reordered panels.
  const legacy = order.length > 0 && !order.includes('places');
  const previousDefault = order.join(',') === 'places,place,team,results,mcp,memory';
  for (const p of DEFAULT_PANEL.order) if (!order.includes(p)) order.push(p);
  if (legacy || previousDefault) {
    order = order.filter(p => p !== 'places' && p !== 'memory');
    order.splice(order.indexOf('team') + 1, 0, 'places');
    order.push('memory');
  }
  const list = (y: unknown) => [...new Set((y as unknown[]).filter(isPart))];
  return { order, folded: Array.isArray(v.folded) ? list(v.folded) : [...DEFAULT_PANEL.folded], hidden: Array.isArray(v.hidden) ? list(v.hidden) : [] };
}
export function movePart(order: readonly PanelPart[], id: PanelPart, by: -1 | 1): PanelPart[] {
  const i = order.indexOf(id), j = i + by;
  if (i < 0 || j < 0 || j >= order.length) return [...order];
  const next = [...order]; [next[i], next[j]] = [next[j], next[i]]; return next;
}

export type Usage = { model: string; tokensIn: number; tokensOut: number; replies: number; /** Text the company reused from its cache, kept apart; null when not reported. */ tokensCached?: number | null; /** Replies whose tokens the app counted itself. */ exactReplies?: number };
/** Every reply was counted by the app itself; otherwise the number is shown as an estimate (~). */
export const counted = (u: Usage) => u.replies > 0 && (u.exactReplies ?? 0) >= u.replies;
export type Delegation = { agentId: string; agentName: string; model: string; status: 'started' | 'answered' | 'waiting_approval' | 'failed'; at: string };
export type Schedule = { every: 'hourly' | 'daily' | 'weekly'; at: string; weekday: number | null; message: string; paused: boolean; nextRun: string };
export type Connection = { id: string; name: string; about: string; enabled: boolean; needsYou: boolean };
/** A coding app (Claude Code, Codex, Gemini) doing a part for an agent of this chat, while it runs. */
export type CodingApp = { id: string; app: string; agentName: string | null; about: string; startedAt: string };
type Live = { usage: Usage[]; team: Delegation[]; apps: CodingApp[]; schedule: Schedule | null; connections: Connection[] | null };
const WEEKDAYS = ['chat-details.sunday', 'chat-details.monday', 'chat-details.tuesday', 'chat-details.wednesday', 'chat-details.thursday', 'chat-details.friday', 'chat-details.saturday'];
/** The schedule in words: "Runs every day at 09:00"; bare drops "Runs" ("every day at 09:00"). */
export const scheduleWords = (s: Schedule, bare = false) => s.every === 'hourly' ? tr(bare ? 'chat-details.everyHourAt' : 'chat-details.runsEveryHourAt', { minute: s.at.slice(3) }) : s.every === 'daily' ? tr(bare ? 'chat-details.everyDayAt' : 'chat-details.runsEveryDayAt', { time: s.at }) : tr(bare ? 'chat-details.everyWeekdayAt' : 'chat-details.runsEveryWeekdayAt', { day: tr(WEEKDAYS[s.weekday ?? 0]), time: s.at });
const kTokens = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
/** How long something has run, from its start time: 0:42, 12:05, 1:02:09 (empty for a bad or future time). */
export function elapsed(since: string, now: number): string {
  const utc = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(since) ? `${since.replace(' ', 'T')}Z` : since;
  const s = Math.floor((now - Date.parse(utc)) / 1000);
  if (!Number.isFinite(s) || s < 0) return '';
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}
/** The newest reply whose file changes can still be undone (its message id carries the checkpoint). */
export function undoTarget(turns: readonly { key: string; role: string; changes?: { undone?: boolean } }[]): string | null {
  for (let i = turns.length - 1; i >= 0; i--) { const t = turns[i]; if (t.role === 'assistant' && t.changes) return t.changes.undone ? null : t.key; }
  return null;
}
const copy = (text: string) => { void navigator.clipboard?.writeText(text).catch(() => undefined); };
const localModel = (m: string) => providerOfModel(m)?.local === true;

/** CH12: the app that answers for a model id (its mark is drawn from brand-icons; a model on this computer gets the chip). */
export type ModelApp = { id: CodingAppId | 'claude' | 'local' | `provider:${string}`; name: string };
export function modelApp(model: string): ModelApp | null {
  if (!model || model === 'auto') return null;
  const app = codingAppOf(model);
  if (app) return { id: app.id, name: app.name };
  const store = companyParts(model);
  if (store) return { id: `provider:${store.company}`, name: companyName(store.company) };
  const provider = providerOfModel(model);
  // An id Girru does not know has no mark: it is never shown as a model on this computer.
  if (!provider) return null;
  return provider.id === 'claude' ? { id: 'claude', name: provider.name } : { id: 'local', get name() { return tr('chat-details.localModelApp'); } };
}
export function AppMark({ app, size = 12 }: { app: ModelApp; size?: number }) {
  return <ProviderMark id={app.id} size={size}/>;
}
export type ModelUse = { app: ModelApp; agents: { name: string; label: string }[]; tokens: number };
/** CH12: which apps and models worked in this chat: each app once, with the agents that used it and its tokens. */
export function modelsUsed(people: readonly { name: string; model: string }[], usage: readonly Usage[], label: (model: string) => string): ModelUse[] {
  const out = new Map<string, ModelUse>();
  for (const p of people) {
    const app = modelApp(p.model); if (!app) continue;
    const u = out.get(app.id) ?? { app, agents: [], tokens: 0 };
    if (!u.agents.some(a => a.name === p.name)) u.agents.push({ name: p.name, label: label(p.model) });
    out.set(app.id, u);
  }
  for (const x of usage) { const u = out.get(modelApp(x.model)?.id ?? ''); if (u) u.tokens += x.tokensIn + x.tokensOut; }
  return [...out.values()];
}

/** The chat's live data for the panel (usage, delegations, schedule, connections); quiet on failure. */
function useLive(client: SessionClient | undefined, chatId: string | null, owner: boolean, tick: number, agentId: string | null, pulse = 0): Live {
  const [live, setLive] = useState<Live>({ usage: [], team: [], apps: [], schedule: null, connections: null });
  useEffect(() => {
    if (!client || !chatId) { setLive({ usage: [], team: [], apps: [], schedule: null, connections: null }); return; }
    let on = true;
    const get = async (path: string) => { try { const r = await client.request({ method: 'GET', path } as never); return r.status === 200 ? r.body as Record<string, unknown> : null; } catch { return null; } };
    void (async () => {
      const [u, t, s, c] = await Promise.all([get(`/api/chat/conversations/${chatId}/usage`), get(`/api/chat/conversations/${chatId}/team`), owner ? get(`/api/chat/conversations/${chatId}/schedule`) : null, owner ? get('/api/mcp/servers') : null]);
      // MCP-ONE-01: a chat uses the connections of the agent it talks to, so only those show here.
      const g = owner && agentId ? await get(`/api/agents/${encodeURIComponent(agentId)}/tool-grants`) : null;
      const granted = Array.isArray(g?.grants) ? (g!.grants as { tool?: unknown }[]).map(x => String(x.tool ?? '')) : null;
      if (!on) return;
      setLive({
        usage: Array.isArray(u?.usage) ? u!.usage as Usage[] : [],
        team: Array.isArray(t?.team) ? t!.team as Delegation[] : [],
        apps: Array.isArray(t?.apps) ? t!.apps as CodingApp[] : [],
        schedule: (s?.schedule as Schedule) ?? null,
        connections: Array.isArray(c?.servers) && granted ? (c!.servers as Record<string, unknown>[]).filter(x => granted.some(t => t.startsWith(`mcp__${String(x.name)}__`) || t.startsWith(`mcp:${String(x.name)}:`))).map(x => ({ id: String(x.id), name: String(x.name ?? x.id), about: typeof x.description === 'string' ? x.description.trim() : '', enabled: x.enabled === true, needsYou: x.enabled === true && (!!x.lastError || x.active === false) })) : null,
      });
    })();
    return () => { on = false; };
  }, [client, chatId, owner, tick, agentId]);
  // CHAT-LIVE-01 (LW6): while a reply runs only Team is read again (coding apps an agent starts); usage, schedule and connections wait for the next turn.
  useEffect(() => {
    if (!client || !chatId || !pulse) return;
    let on = true;
    void (async () => { try { const r = await client.request({ method: 'GET', path: `/api/chat/conversations/${chatId}/team` } as never); const t = r.status === 200 ? r.body as Record<string, unknown> : null;
      if (on && t) setLive(l => ({ ...l, team: Array.isArray(t.team) ? t.team as Delegation[] : l.team, apps: Array.isArray(t.apps) ? t.apps as CodingApp[] : l.apps })); } catch { /* the next pulse tries again */ } })();
    return () => { on = false; };
  }, [client, chatId, pulse]);
  return live;
}

export function ChatDetails({ controller, client, recall, memoryCard, readBy, face, placeExtra, resultsExtra, onOpenPane, onSettings, onClose, onStop, onSchedule, onAddFolder, onChooseFolder, onOpenMemory, onOpenRules, onContinue, onSignIn, focusPart, switcher, folderAsks = [], onReviewAsk }: {
  /** CHAT-FOLDER-ASK-01 (CH15a): folders an agent asked for that wait for the owner, and Review (shows that ask above the message box). */
  folderAsks?: readonly { id: string; path: string; who: string }[]; onReviewAsk?: (id: string) => void;
  switcher?: ReactNode; onSignIn?: () => void; onContinue?: () => void; focusPart?: { id: PanelPart; n: number } | null;
  onChooseFolder?: () => void; onOpenMemory?: () => void;
  /** CHAT-ENV-ROWS: Library › Rules filtered to this chat's project (with onOpenMemory, the Details rows). */
  onOpenRules?: () => void;
  /** CH18: the agents that read this chat project's memory (From memory › Read by). */
  readBy?: ReactNode;
  controller: ConversationsController; client?: SessionClient; recall?: ChatRecallController | null; memoryCard?: ReactNode; face?: ReactNode; placeExtra?: ReactNode; resultsExtra?: ReactNode;
  onOpenPane: (pane: 'changes' | 'files' | 'terminal', file?: string) => void; onSettings?: () => void; onClose: () => void; onStop: () => void;
  onSchedule: () => void; onAddFolder: () => void;
}) {
  const s = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const owner = client?.getSnapshot().user?.role === 'owner';
  const [prefs, setPrefsState] = useState<PanelPrefs>(DEFAULT_PANEL);
  const [more, setMore] = useState<Set<PanelPart>>(new Set());
  const [byModel, setByModel] = useState(false);
  const [card, setCard] = useState<string | null>(null);
  const [drag, setDrag] = useState<PanelPart | null>(null);
  const menu = useMenu();
  // CHAT-PANEL-ARRANGE: the Arrange the panel menu, under its button (or under the panel top from a header's menu).
  const [arrange, setArrange] = useState<{ x: number; y: number; invoker: HTMLElement | null } | null>(null);
  const arrangeButton = useRef<HTMLButtonElement>(null);
  const openArrange = () => { const b = arrangeButton.current, r = b?.getBoundingClientRect(); setArrange({ x: r ? r.left : 8, y: r ? r.bottom + 4 : 48, invoker: b ?? null }); };
  // While a reply runs, look again every few seconds so coding apps an agent starts show up (and leave) in Team.
  const [pulse, setPulse] = useState(0);
  useEffect(() => { if (!s.runId) return; const t = setInterval(() => setPulse(p => p + 1), 4000); return () => clearInterval(t); }, [s.runId]);
  // Team badges follow each agent's current model: read the agents again when a reply ends and when the window comes back.
  useEffect(() => { if (!s.runId) void controller.loadAgents?.(true); }, [s.runId, controller]);
  useEffect(() => { if (typeof window === 'undefined' || !window.addEventListener) return; const again = () => void controller.loadAgents?.(true); window.addEventListener('focus', again); return () => window.removeEventListener('focus', again); }, [controller]);
  const [scheduleRevision, setScheduleRevision] = useState(0);
  const chatAgent = s.conversations.find(c => c.id === s.activeId)?.agentId ?? s.agentId ?? s.agents.find(a => a.primary)?.id ?? null;
  const live = useLive(client, s.activeId, owner, s.turns.length + (s.runId ? 1 : 0) + scheduleRevision, chatAgent, pulse);
  const subs = s.activeId ? (s.conversations as readonly (typeof s.conversations[number] & { running?: boolean; waiting?: number })[]).filter(c => c.parentId === s.activeId) : [];
  // CH8: running times (1:12) tick once a second while an agent or a coding app works for this chat.
  const [now, setNow] = useState(() => Date.now());
  const ticking = live.team.some(d => d.status === 'started') || live.apps.length > 0;
  useEffect(() => { if (!ticking) return; setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [ticking]);
  const [notice, setNotice] = useState('');
  const pause = async (paused: boolean) => {
    const sc = live.schedule; if (!sc || !s.activeId) return;
    try {
      const r = await client?.request({ method: 'PUT', path: `/api/chat/conversations/${s.activeId}/schedule`, body: { every: sc.every, at: sc.at, weekday: sc.weekday, message: sc.message, paused } } as never);
      setNotice(r?.status === 200 ? '' : tr('chat-details.theScheduleDidNotChange'));
    } catch { setNotice(tr('chat-details.noConnectionTryAgain')); }
    setScheduleRevision(v => v + 1);
  };
  const folderItems = (path: string): MenuItem[] => [
    ...(canRevealFolder() ? [{ label: navigator.platform.startsWith('Win') ? tr('chat-details.showInExplorer') : tr('chat-details.showInFinder'), icon: 'open' as const, run: () => revealFolder(path) }] : []),
    { label: tr('chat-details.copyPath'), icon: 'copy', run: () => copy(path) }];
  const undoId = undoTarget(s.turns);
  const undo = async () => {
    if (!undoId || !s.activeId) return;
    try {
      const r = await client?.request({ method: 'POST', path: `/api/chat/conversations/${s.activeId}/messages/${undoId}/undo`, body: {} } as never);
      setNotice(r?.status === 200 ? '' : r?.status === 409 ? tr('chat-details.someOfTheseFilesChanged') : tr('chat-details.itDidNotWorkTry'));
      if (r?.status === 200) { void controller.refreshGit(); void controller.refreshActive(); }
    } catch { setNotice(tr('chat-details.noConnectionTryAgain')); }
  };
  const stopApp = (id: string) => { if (!s.activeId) return; void client?.request({ method: 'POST', path: `/api/chat/conversations/${s.activeId}/apps/${id}/stop` } as never).catch(() => undefined).finally(() => setPulse(p => p + 1)); };
  useEffect(() => { void (async () => { try { const r = await client?.request({ method: 'GET', path: PANEL_PATH } as never); if (r?.status === 200) setPrefsState(readPanel((r.body as any)?.panel)); } catch { /* the usual order */ } })(); }, [client]);
  const setPrefs = (p: PanelPrefs) => { setPrefsState(p); void client?.request({ method: 'PUT', path: PANEL_PATH, body: p } as never).catch(() => undefined); };
  const project = controller.activeProject();
  const conv = s.conversations.find(c => c.id === s.activeId);
  const nameOf = (id: string | null | undefined) => (id ? s.agents.find(a => a.id === id)?.name : s.agents.find(a => a.primary)?.name) ?? tr('chat-details.mainAgent');
  const lead = nameOf(conv?.agentId ?? s.agentId);
  const running = s.turns.find(t => t.role === 'assistant' && t.status === 'running');
  const writers = [...new Set(s.turns.filter(t => t.role === 'assistant').map(t => t.agentId ?? conv?.agentId ?? ''))];
  const working = [...(running ? [nameOf(running.agentId ?? conv?.agentId)] : []), ...live.team.filter(d => d.status === 'started').map(d => d.agentName), ...live.apps.map(a => a.app)];
  const waits = (conv?.waiting ?? 0) + live.team.filter(d => d.status === 'waiting_approval').length;
  const trace = recall?.latest(s.turns.filter(t => t.role === 'assistant').map(t => t.key));
  const ctx = trace?.context.numCtx && trace.context.promptTokens ? Math.min(100, Math.round(trace.context.promptTokens / trace.context.numCtx * 100)) : null;
  const tokens = live.usage.reduce((n, u) => n + u.tokensIn + u.tokensOut, 0);
  const outputs = turnOutputs(s.turns);
  const changed = s.git?.files ?? 0;
  const conns = (live.connections ?? []).filter(c => c.enabled);
  // CH12: the lead answers with the chat's choice (or, on Auto, the one model its replies used); each helper with the model its hand-off really ran on.
  // Other writers answer with the model their agent is set to (replies do not carry their model).
  const agentModel = (id: string | null | undefined) => (id ? s.agents.find(a => a.id === id)?.model : undefined) ?? '';
  const leadModel = s.model && s.model !== 'auto' ? s.model : live.usage.length === 1 ? live.usage[0].model : agentModel(chatAgent || s.agents.find(a => a.primary)?.id);
  const helpers = [...new Map(live.team.map(d => [d.agentId, d])).values()];
  const others = writers.filter(w => w && w !== (conv?.agentId || s.agents.find(a => a.primary)?.id));
  const used = modelsUsed([{ name: lead, model: leadModel }, ...others.map(w => ({ name: nameOf(w), model: agentModel(w) })), ...helpers.map(d => ({ name: d.agentName, model: d.model }))], live.usage, m => answersLabel(m, s.models, 'normal'));
  const people = 1 + others.length + helpers.length;
  const teamTitle = `${people} ${people === 1 ? 'agent' : 'agents'}${used.length ? ` · ${used.length} ${used.length === 1 ? 'model' : 'models'}` : ''}`;
  const signedOut = (model: string) => s.modelsLoaded && model.startsWith('subscription:') && !s.models.some(m => m.provider === 'subscription' && model.split('/')[0] === m.id);
  const answers = (model: string) => { const app = modelApp(model), words = answersLabel(model, s.models, 'normal'); return app ? <><span className="details-app" aria-hidden="true"><AppMark app={app} size={10}/></span>{app.id === 'local' ? tr('chat-details.onThisComputer', { words: String(words) }) : words}</> : words; };

  // Each part: does it have something, its one-line summary, and its body.
  const parts: Record<Exclude<PanelPart, 'places'>, { has: boolean; summary: string; tone?: 'work' | 'needs'; side?: ReactNode; body: ReactNode; more?: ReactNode }> = {
    place: { has: true, summary: [project?.folder ?? tr('chat-details.noFolderYet'), live.schedule && !live.schedule.paused ? scheduleWords(live.schedule, true) : ''].filter(Boolean).join(' · '),
      side: owner && project ? <button type="button" className="link-button" onClick={onAddFolder}><UiIcon name="plus" size={11}/>{tr('chat-details.addAFolder')}</button> : undefined,
      body: <>
        {project?.folder ? <Row icon="folder" name={project.folder} sub={[tr('chat-details.mainFolder'), s.git?.branch ?? '', s.turns.length ? tr('chat-details.fixedSinceTheFirstMessage') : ''].filter(Boolean).join(' · ')} ltr items={folderItems(project.folder)} onMenu={menu.at}/>
          : <><p className="panel-quiet">{tr('chat-details.noFolderYetAChat')}</p>
            {owner && onChooseFolder && !s.turns.length && <button type="button" className="link-button panel-add" onClick={onChooseFolder}><UiIcon name="folder" size={12}/>{tr('chat-details.chooseAFolder')}</button>}</>}
        {project?.folders?.map(f => { const save = (folders: typeof f[]) => void controller.editProject(project.id, { name: project.name, folder: project.folder ?? '', repoUrl: project.repoUrl ?? '', folders });
          const remove = () => save((project.folders ?? []).filter(x => x.path !== f.path));
          const access = () => save((project.folders ?? []).map(x => (x.path === f.path ? { ...x, write: !x.write } : x)));
          return <Row key={f.path} icon="folder" name={f.path} sub={`${f.addedBy ? tr('chat-details.addedByAllowedByYou', { name: String(nameOf(f.addedBy)) }) : tr('chat-details.added')} · ${f.write ? tr('chat-details.readAndWrite') : tr('chat-details.readOnly')}`} ltr onMenu={menu.at}
            items={[...folderItems(f.path), ...(owner ? ['sep' as const, { label: f.write ? tr('chat-details.makeReadOnly') : tr('chat-details.allowWriting'), icon: 'pencil' as const, run: access }, { label: tr('chat-details.removeFromThisChat'), icon: 'trash' as const, run: remove }] : [])]}
            end={owner ? <button type="button" className="link-button" title={tr('chat-details.removeThisAddedFolderThe')} onClick={remove}>{tr('chat-details.remove')}</button> : undefined}/>; })}
        {folderAsks.map(a => <Row key={a.id} icon="folder" name={a.path} ltr sub={`${a.who} asks to add it · waits for you`} onMenu={menu.at} items={[{ label: tr('chat-details.copyPath'), icon: 'copy', run: () => copy(a.path) }]}
          end={onReviewAsk ? <button type="button" className="link-button" onClick={() => onReviewAsk(a.id)}>{tr('chat-details.review')}</button> : undefined}/>)}
        {/* Phone board P18: no folder picker on the phone. */}{owner && onContinue && s.activeId && s.turns.length > 0 && !isPhoneShell() && <button type="button" className="link-button panel-add" onClick={onContinue}><UiIcon name="folder" size={12}/>{tr('chat-details.continueInAnotherFolder')}</button>}
        {live.schedule ? <Row icon="clock" name={scheduleWords(live.schedule)} sub={live.schedule.paused ? tr('chat-details.schedulePaused') : tr('chat-details.scheduleNext', { when: new Date(live.schedule.nextRun).toLocaleString('en', { weekday: 'short', hour: '2-digit', minute: '2-digit' }) })}
          onMenu={menu.at} items={owner ? [{ label: tr('chat-details.change'), icon: 'pencil', run: onSchedule }, { label: live.schedule.paused ? tr('chat-details.resume') : tr('chat-details.pause'), icon: live.schedule.paused ? 'play' : 'pause', run: () => void pause(!live.schedule!.paused) }] : undefined}
          end={owner ? <span className="panel-end"><button type="button" className="link-button" onClick={onSchedule}>{tr('chat-details.change2')}</button> <button type="button" className="link-button" onClick={() => void pause(!live.schedule!.paused)}>{live.schedule.paused ? tr('chat-details.resume') : tr('chat-details.pause')}</button></span> : undefined}/>
          : owner && s.activeId ? <button type="button" className="link-button panel-add" onClick={onSchedule}><UiIcon name="clock" size={12}/>{tr('chat-details.runThisChatOnA')}</button> : null}
      </>, more: placeExtra },
    team: { has: writers.length > 0 || !!running || live.team.length > 0 || live.apps.length > 0 || subs.length > 0, summary: working.length ? tr('chat-details.countWorking', { n: String(working.length) }) : waits ? tr('chat-details.waitsForYou', { waits: String(waits) }) : teamTitle, tone: working.length ? 'work' : waits ? 'needs' : undefined,
      side: <small className="details-sum">{teamTitle}</small>,
      body: <>
        <Row face={lead} badge={modelApp(leadModel)} name={lead} sub={tr('chat-details.leadsRole')} end={running && !running.agentId ? <span className="panel-end">{running.startedAt ? elapsed(new Date(running.startedAt).toISOString(), now) : ''} <StopButton onStop={onStop}/></span> : <span className="panel-end">{running ? tr('chat-details.working') : tr('chat-details.ready')}</span>}
          onMenu={menu.at} items={[...(running ? [{ label: tr('chat-details.stop'), icon: 'stop' as const, run: onStop }] : []), { label: tr('chat-details.copyName'), icon: 'copy', run: () => copy(lead) }]}/>
        {others.map(w => <Row key={w} face={nameOf(w)} badge={modelApp(agentModel(w))} name={nameOf(w)} sub="Wrote a reply here" end={running?.agentId === w ? <StopButton onStop={onStop}/> : undefined}
          onMenu={menu.at} items={[...(running?.agentId === w ? [{ label: tr('chat-details.stop'), icon: 'stop' as const, run: onStop }] : []), { label: tr('chat-details.copyName'), icon: 'copy', run: () => copy(nameOf(w)) }]}/>)}
        {live.team.slice(0, more.has('team') ? 50 : 3).map((d, i) => <Row key={`${d.agentId}-${i}`} face={d.agentName} badge={modelApp(d.model)} name={d.agentName} sub={<>{trn('chat-details.handedAPart', { answers: answers(d.model) })}{signedOut(d.model) ? tr('chat-details.notSignedIn') : ''}</>} indent
          onMenu={menu.at} items={[...(d.status === 'started' ? [{ label: tr('chat-details.stop'), icon: 'stop' as const, run: onStop }] : []), { label: tr('chat-details.copyName'), icon: 'copy', run: () => copy(d.agentName) }]}
          end={d.status === 'started' ? <span className="panel-end">{elapsed(d.at, now)} <StopButton onStop={onStop}/></span> : signedOut(d.model) && onSignIn ? <button type="button" className="link-button" title={tr('chat-details.signInToThisApp')} onClick={onSignIn}>{tr('chat-details.signIn')}</button> : <span className="panel-end" data-tone={d.status === 'waiting_approval' ? 'needs' : d.status === 'failed' ? 'error' : undefined}>{d.status === 'waiting_approval' && <span className="details-needs-dot" aria-hidden="true"/>}{d.status === 'answered' ? tr('chat-details.done') : d.status === 'waiting_approval' ? tr('chat-details.waitsForYou2') : d.status === 'failed' ? tr('chat-details.failed') : ''}</span>}/>)}
        {live.apps.map(a => <Row key={a.id} icon="terminal" name={a.app} indent sub={[a.agentName ? tr('chat-details.workingFor', { name: a.agentName }) : tr('chat-details.working'), a.about].filter(Boolean).join(' · ')}
          onMenu={menu.at} items={[{ label: tr('chat-details.stop2', { app: String(a.app) }), icon: 'stop', run: () => stopApp(a.id) }]}
          end={<span className="panel-end">{elapsed(a.startedAt, now)} <button type="button" className="row-tool details-stop" aria-label={tr('chat-details.stop2', { app: String(a.app) })} title={tr('chat-details.stopOnlyThisPart', { app: String(a.app) })} onClick={() => stopApp(a.id)}><UiIcon name="stop" size={10}/></button></span>}/>)}
        {/* CHAT-ORCH-01 (LW4 §5): this chat's sub-sessions, live; select one to open it. */}
        {subs.length > 0 && <p className="fine-print details-subs">{trn('chat-details.sessions', { length: subs.length })}</p>}
        {subs.slice(0, 8).map(c => <Row key={c.id} face={nameOf(c.agentId ?? '')} name={c.title || tr('chat-details.session')} indent sub={`${nameOf(c.agentId ?? '')} · ${c.waiting ? tr('chat-details.needsYou2') : c.running ? tr('chat-details.working') : tr('chat-details.done')}`} tone={c.waiting ? 'needs' : undefined} onClick={() => void controller.open(c.id)}
          end={c.running ? <button type="button" className="row-tool details-stop" aria-label={tr('chat-details.stop3', { value: String(c.title || 'the session') })} title={tr('chat-details.stopThisSessionWhatIt')} onClick={e => { e.stopPropagation(); void controller.stopChat(c.id); }}><UiIcon name="stop" size={10}/></button> : undefined}/>)}
      </>, more: live.team.length > 3 && !more.has('team') ? <ShowMore n={live.team.length - 3} onClick={() => setMore(new Set([...more, 'team']))}/> : undefined },
    results: { has: changed > 0 || outputs.length > 0 || !!resultsExtra, summary: changed ? `+${s.git?.added ?? 0} −${s.git?.removed ?? 0}` : `${outputs.length} ${outputs.length === 1 ? 'file' : 'files'}`,
      side: changed ? <button type="button" className="link-button" onClick={() => onOpenPane('changes')}>{tr('chat-details.review')}</button> : undefined,
      body: <>
        {changed > 0 && <Row icon="diff" name={tr('chat-details.filesChanged', { count: changed })} sub={tr('chat-details.notCommitted', { branch: s.git?.branch ?? tr('chat-details.workingFolder') })} end={<span className="panel-end"><span className="plus">+{s.git?.added ?? 0}</span> <span className="minus">−{s.git?.removed ?? 0}</span></span>} onClick={() => onOpenPane('changes')}
          onMenu={menu.at} items={[{ label: tr('chat-details.reviewChanges'), icon: 'diff', run: () => onOpenPane('changes') }, ...(undoId ? [{ label: tr('chat-details.undoTheseChanges'), icon: 'undo' as const, run: () => void undo() }] : [])]}/>}
        {changed > 0 && undoId && <button type="button" className="link-button panel-add" title={tr('chat-details.putsBackTheFilesAs')} onClick={() => void undo()}><UiIcon name="undo" size={12}/>{tr('chat-details.undoTheseChanges')}</button>}
        {outputs.slice(-(more.has('results') ? 50 : 3)).reverse().map(o => <Row key={o.path} icon={o.kind === 'edit' ? 'pencil' : 'file'} name={o.path.split('/').at(-1) ?? o.path} sub={o.kind === 'edit' ? tr('chat-details.changedHere') : tr('chat-details.madeInThisChat')} onClick={() => onOpenPane('files', o.path)}
          onMenu={menu.at} items={[{ label: tr('chat-details.openInFiles'), icon: 'folder', run: () => onOpenPane('files', o.path) }, { label: tr('chat-details.copyPath'), icon: 'copy', run: () => copy(o.path) }]}/>)}
        {resultsExtra}
      </>, more: outputs.length > 3 && !more.has('results') ? <ShowMore n={outputs.length - 3} onClick={() => setMore(new Set([...more, 'results']))}/> : undefined },
    memory: { has: !!memoryCard || !!trace || !!readBy, summary: trace?.items?.length ? tr('chat-details.countUsed', { n: String(trace.items.length) }) : '',
      side: onOpenMemory ? <button type="button" className="link-button" onClick={onOpenMemory}>{tr('chat-details.openMemory')}</button> : undefined,
      body: <>{trace && recall ? <ContextCard trace={trace} c={recall}/> : null}{readBy}{memoryCard}</> },
    mcp: { has: conns.length > 0, summary: conns.some(c => c.needsYou) ? tr('chat-details.needsYou', { length: String(conns.filter(c => c.needsYou).length) }) : tr('chat-details.countOn', { n: String(conns.length) }), tone: conns.some(c => c.needsYou) ? 'needs' : undefined,
      side: onSettings ? <button type="button" className="link-button" onClick={onSettings}><UiIcon name="plus" size={11}/>{tr('chat-details.add')}</button> : undefined,
      // CH8: each connection with its real mark (vendored, never loaded from the internet) and an amber dot when it needs you.
      body: <><p className="fine-print details-mcp-who">{trn('chat-details.theConnectionsMayUse', { lead: lead })}</p>{conns.slice(0, 3).map(c => <Row key={c.id} icon="tool" logo={serviceMark(c.name) ? <ServiceLogo id={c.name} size={13}/> : undefined} name={c.name} sub={c.needsYou ? tr('chat-details.needsYou2') : c.about || tr('chat-details.on')} tone={c.needsYou ? 'needs' : undefined}
        onMenu={onSettings ? menu.at : undefined} items={onSettings ? [{ label: tr('chat-details.openInSettings'), icon: 'gear', run: onSettings }] : undefined}
        end={c.needsYou ? <span className="details-needs-dot" aria-label={tr('chat-details.needsYou2')}/> : undefined}/>)}</>,
      more: onSettings ? <button type="button" className="link-button panel-more" onClick={onSettings}>{conns.length > 3 ? tr('chat-details.viewAllInSettings', { length: String(conns.length) }) : tr('chat-details.viewAllInSettings2')}</button> : undefined },
  };
  // The left column lists conversations. Only the active project needs counts.
  const canOpenPlaces = owner && !!onOpenRules && !!onOpenMemory;
  const counts = useProjectCounts(canOpenPlaces ? client : undefined, project ? [project] : []);
  const current = project ? counts.get(project.id) : undefined;
  const envRows = canOpenPlaces ? <nav className="details-env" aria-label={project ? tr('chat-details.projectPlaces', { name: project.name }) : tr('chat-details.partPlaces')}>
    <button type="button" className="details-row details-env-row" data-env="memory" title={project ? tr('chat-details.envMemoryTip', { name: project.name }) : tr('chat-details.envMemory')} onClick={onOpenMemory}>
      <UiIcon name="brain" size={13}/><span>{tr('chat-details.envMemory')}</span>
      {current?.memories != null && <small>{current.memories}</small>}
    </button>
    <button type="button" className="details-row details-env-row" data-env="rules" title={project ? tr('chat-details.envRulesTip', { name: project.name }) : tr('chat-details.envRules')} onClick={onOpenRules}>
      <UiIcon name="scale" size={13}/><span>{tr('chat-details.envRules')}</span>
      {current?.rules != null && <small>{current.rules}</small>}
    </button>
  </nav> : null;
  const shown = prefs.order.filter(id => !prefs.hidden.includes(id) && (id === 'places' ? !!envRows : parts[id].has));
  // CH8c: a rail icon opens the panel at its part (unfolded, in view).
  useEffect(() => {
    if (!focusPart) return;
    if (prefs.folded.includes(focusPart.id)) setPrefs({ ...prefs, folded: prefs.folded.filter(x => x !== focusPart.id) });
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`.chat-details .details-part[data-part="${focusPart.id}"]`)?.scrollIntoView({ block: 'start' }));
  }, [focusPart?.n]);
  const fold = (id: PanelPart) => setPrefs({ ...prefs, folded: prefs.folded.includes(id) ? prefs.folded.filter(x => x !== id) : [...prefs.folded, id] });
  const headerItems = (id?: PanelPart): MenuItem[] => [
    ...(id ? [{ label: tr('chat-details.hidePart'), icon: 'eye' as const, run: () => setPrefs({ ...prefs, hidden: [...prefs.hidden, id] }) }] : []),
    { label: tr('chat-details.arrangePanelEllipsis'), icon: 'sliders' as const, run: () => openArrange() }, 'sep',
    { label: tr('chat-details.foldAll'), icon: 'chevron', run: () => setPrefs({ ...prefs, folded: [...PANEL_PARTS.map(p => p.id)] }) },
    { label: tr('chat-details.openAll'), icon: 'chevron', run: () => setPrefs({ ...prefs, folded: [] }) },
    { label: tr('chat-details.resetOrder'), icon: 'undo', run: () => setPrefs({ ...prefs, order: [...DEFAULT_PANEL.order], hidden: [] }) },
  ];
  const headerKey = (e: ReactKeyboardEvent, id: PanelPart) => {
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); setPrefs({ ...prefs, order: movePart(prefs.order, id, e.key === 'ArrowUp' ? -1 : 1) }); }
    else if (e.key === ' ') { e.preventDefault(); fold(id); }
    else if ((e.key === 'F10' && e.shiftKey) || e.key === 'ContextMenu') menu.at(e, headerItems(id));
  };
  return <aside className="chat-panel chat-details" aria-label={tr('chat-details.conversationDetails')} onKeyDown={e => { if (e.key === 'Escape') onClose(); }}>
    {switcher}
    {face}
    <div className="details-status" role="status">
      <button type="button" className="details-context" aria-expanded={byModel} title={tr('chat-details.tokensByModel')} onClick={() => setByModel(v => !v)}>
        <span className="details-context-line">{tr('chat-details.context')}<b>{ctx === null ? '—' : `${ctx}%`}</b></span>
        {tokens > 0 && <small>{trn('chat-details.tokensByModel2', { kTokens: (live.usage.every(counted) ? '' : '~') + kTokens(tokens) })}</small>}
        <meter min={0} max={100} value={ctx ?? 0} aria-label={tr('chat-details.howFullThisChatIs')}/></button>
      <span className="details-divider" aria-hidden="true"/>
      <span className="details-who">{working.length ? <><Faces names={working}/>{tr('chat-details.workingCount', { count: working.length })}</> : waits ? <span className="details-waits">{tr('chat-details.waitForYouCount', { count: waits })}</span> : <>{tr('chat-details.ready')}</>}</span>
      <button type="button" ref={arrangeButton} className="row-tool details-arrange" aria-haspopup="menu" aria-expanded={!!arrange} aria-label={tr('chat-details.arrangePanel')} title={tr('chat-details.arrangePanel')} onClick={() => arrange ? setArrange(null) : openArrange()}><UiIcon name="sliders" size={14}/></button>
    </div>
    {used.length > 0 && <div className="details-models" aria-label={tr('chat-details.modelsInThisChat')}>
      <span className="details-models-name">{tr('chat-details.models')}</span>
      {used.map(u => <span key={u.app.id} className="details-model-anchor" onMouseEnter={() => setCard(u.app.id)} onMouseLeave={() => setCard(c => c === u.app.id ? null : c)}>
        <button type="button" className="details-model" aria-describedby={card === u.app.id ? 'details-model-card' : undefined} aria-label={tr('chat-details.appAgentsCount', { app: u.app.name, count: u.agents.length })}
          onFocus={() => setCard(u.app.id)} onBlur={() => setCard(c => c === u.app.id ? null : c)} onKeyDown={e => { if (e.key === 'Escape' && card) { e.stopPropagation(); setCard(null); } }} onClick={() => { setCard(null); setByModel(true); }}>
          <AppMark app={u.app} size={12}/>{u.agents.length}</button>
        {card === u.app.id && <span className="details-model-card" id="details-model-card" role="tooltip">
          <b><AppMark app={u.app} size={12}/>{[...new Set(u.agents.map(a => a.label))].join(', ')}</b>
          <span>{tr('chat-details.usedBy')} {u.agents.map(a => a.name).join(', ')}</span>
          {u.tokens > 0 && <span>{kTokens(u.tokens)} tokens{u.app.id === 'local' ? tr('chat-details.free') : ''}</span>}
          <small>{tr('chat-details.clickToSeeItIn')}</small></span>}
      </span>)}
    </div>}
    {byModel && <div className="details-usage">{live.usage.length ? live.usage.map(u => <Fragment key={u.model}><div><span>{answers(u.model)}</span><span title={tr(counted(u) ? 'chat-details.countedByTheApp' : 'chat-details.estimatedByGirru')}>{counted(u) ? '' : '~'}{kTokens(u.tokensIn + u.tokensOut)}{localModel(u.model) ? tr('chat-details.free') : ''}</span></div>{!!u.tokensCached && <div className="details-cached"><span>{tr('chat-details.reusedFromCache')}</span><span>{kTokens(u.tokensCached)}</span></div>}</Fragment>) : <p className="panel-quiet">{tr('chat-details.tokensShowHereAfterThe')}</p>}</div>}
    {shown.length === 1 && !s.turns.length && <p className="panel-quiet">{tr('chat-details.workFilesAndHelpersShow')}</p>}
    {shown.map(id => {
      if (id === 'places') return <Fragment key={id}>{envRows}</Fragment>;
      const p = parts[id], meta = PANEL_PARTS.find(x => x.id === id)!, folded = prefs.folded.includes(id);
      return <Fragment key={id}><section className="details-part" data-part={id} aria-label={meta.name} data-drag={drag === id || undefined}
        onDragOver={e => { e.preventDefault(); if (drag && drag !== id) setPrefsState(pr => { const order = pr.order.filter(x => x !== drag); order.splice(order.indexOf(id) + (pr.order.indexOf(drag) < pr.order.indexOf(id) ? 1 : 0), 0, drag); return { ...pr, order }; }); }}
        onDrop={() => { setDrag(null); setPrefs(prefs); }}>
        <header className="details-head" draggable onDragStart={() => setDrag(id)} onDragEnd={() => { setDrag(null); setPrefs(prefs); }}
          onContextMenu={(e: ReactMouseEvent) => menu.at(e, headerItems(id))}>
          <button type="button" className="details-fold" aria-expanded={!folded} onClick={() => fold(id)} onKeyDown={e => headerKey(e, id)} title={tr('chat-details.foldOrOpenSpaceMove')}>
            <span className="chat-project-chevron" data-open={!folded || undefined}><UiIcon name="chevron" size={11}/></span>{meta.name}</button>
          {folded ? <small className="details-sum" data-tone={p.tone}>{p.summary}</small> : p.side}
          <span className="details-grip" aria-hidden="true" title={tr('chat-details.dragToMove')}><UiIcon name="grip" size={12}/></span>
        </header>
        {!folded && <div className="details-body">{p.body}{p.more}</div>}
      </section></Fragment>;
    })}
    {!shown.length && prefs.hidden.length > 0 && <p className="panel-quiet details-all-hidden">{tr('chat-details.allPartsHidden')} <button type="button" className="link-button" onClick={() => setPrefs({ ...prefs, hidden: [] })}>{tr('chat-details.showAll')}</button></p>}
    {arrange && <ArrangeMenu at={arrange} prefs={prefs} onChange={setPrefs} onClose={() => setArrange(null)}/>}
    {notice && <p className="panel-quiet" role="alert">{notice}</p>}
    <ContextMenu menu={menu.menu} onClose={menu.close}/>
  </aside>;
}

/** CH8c: the hidden panel as a thin rail: one icon per part that has something, with a dot. */
export function DetailsRail({ controller, client, onOpen }: { controller: ConversationsController; client?: SessionClient; onOpen: (part: PanelPart) => void }) {
  const s = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const conv = s.conversations.find(c => c.id === s.activeId);
  const project = controller.activeProject();
  const running = s.turns.some(t => t.role === 'assistant' && t.status === 'running');
  // The MCP icon needs the owner's connection list (the same read the open panel makes).
  const owner = client?.getSnapshot().user?.role === 'owner';
  const [conns, setConns] = useState<{ on: number; needs: number }>({ on: 0, needs: 0 });
  useEffect(() => {
    if (!client || !owner) return;
    let on = true;
    void client.request({ method: 'GET', path: '/api/mcp/servers' } as never).then(r => {
      const list = r.status === 200 && Array.isArray((r.body as any)?.servers) ? ((r.body as any).servers as Record<string, unknown>[]).filter(x => x.enabled === true) : [];
      if (on) setConns({ on: list.length, needs: list.filter(x => !!x.lastError || x.active === false).length });
    }).catch(() => undefined);
    return () => { on = false; };
  }, [client, owner, s.activeId]);
  // CHAT-PANEL-ARRANGE: a part hidden with Arrange the panel has no icon here either.
  const [hidden, setHidden] = useState<PanelPart[]>([]);
  useEffect(() => { let on = true; void client?.request({ method: 'GET', path: PANEL_PATH } as never).then(r => { if (on && r.status === 200) setHidden(readPanel((r.body as any)?.panel).hidden); }).catch(() => undefined); return () => { on = false; }; }, [client]);
  const items: { id: PanelPart; dot?: 'work' | 'needs'; label: string }[] = ([
    { id: 'place', label: tr('chat-details.place', { value: String(project?.folder ? ` · ${project.name}` : '') }) },
    ...(s.turns.length ? [{ id: 'team' as const, label: running ? tr('chat-details.teamWorking') : tr('chat-details.team'), dot: running ? 'work' as const : conv?.waiting ? 'needs' as const : undefined }] : []),
    ...((s.git?.files ?? 0) > 0 || turnOutputs(s.turns).length ? [{ id: 'results' as const, label: tr('chat-details.results') }] : []),
    ...(s.turns.some(t => t.role === 'assistant') ? [{ id: 'memory' as const, label: tr('chat-details.fromMemory') }] : []),
    ...(conns.on ? [{ id: 'mcp' as const, label: conns.needs ? tr('chat-details.mcpConnectionsNeedsYou') : tr('chat-details.mcpConnections'), dot: conns.needs ? 'needs' as const : undefined }] : []),
  ] as { id: PanelPart; dot?: 'work' | 'needs'; label: string }[]).filter(i => !hidden.includes(i.id));
  return <nav className="details-rail" aria-label={tr('chat-details.sidePanelHidden')}>
    {items.map(i => <button key={i.id} type="button" className="row-tool" aria-label={i.label} title={`${i.label} (⌥⌘I)`} onClick={() => onOpen(i.id)}>
      <UiIcon name={PANEL_PARTS.find(p => p.id === i.id)!.icon} size={14}/>{i.dot && <span className="details-rail-dot" data-tone={i.dot}/>}</button>)}
  </nav>;
}

function Row({ icon, logo, face, badge, name, sub, end, onClick, indent, ltr, tone, items, onMenu }: { icon?: UiIconName; logo?: ReactNode; face?: string; badge?: ModelApp | null; name: string; sub?: ReactNode; end?: ReactNode; onClick?: () => void; indent?: boolean; ltr?: boolean; tone?: 'needs';
  /** CH8: right-click (or the menu key) on a row: open, copy, show in Finder, stop, remove from this chat. */
  items?: MenuItem[]; onMenu?: (e: ReactMouseEvent | ReactKeyboardEvent, items: MenuItem[]) => void }) {
  const context = items?.length && onMenu ? (e: ReactMouseEvent) => onMenu(e, items) : undefined;
  const inner = <>{face ? <span className="details-face"><AgentFace className="composer-face" name={face} size={32}/>{badge && <span className="details-face-app" data-app={badge.id} role="img" title={badge.name} aria-label={tr('chat-details.answersWith', { name: badge.name })}><AppMark app={badge} size={8}/></span>}</span> : logo ? <span className="details-icon">{logo}</span> : icon ? <span className="details-icon"><UiIcon name={icon} size={13}/></span> : null}
    <span className="pop-text"><b dir={ltr ? 'ltr' : 'auto'} title={name}>{name}</b>{sub && <small data-tone={tone}>{sub}</small>}</span>{end}</>;
  return onClick ? <button type="button" className="details-row" data-indent={indent || undefined} onClick={onClick} onContextMenu={context}
      onKeyDown={context && onMenu && items ? e => { if ((e.key === 'F10' && e.shiftKey) || e.key === 'ContextMenu') onMenu(e, items); } : undefined}>{inner}</button>
    : <div className="details-row" data-indent={indent || undefined} onContextMenu={context}>{inner}</div>;
}
function StopButton({ onStop }: { onStop: () => void }) { return <button type="button" className="row-tool details-stop" aria-label={tr('chat-details.stop')} title={tr('chat-details.stopAlsoStopsTheHelpers')} onClick={onStop}><UiIcon name="stop" size={10}/></button>; }
function ShowMore({ n, onClick }: { n: number; onClick: () => void }) { return <button type="button" className="link-button panel-more" onClick={onClick}>{trn('chat-details.showMore', { n: n })}</button>; }
function Faces({ names }: { names: readonly string[] }) { return <span className="details-faces" aria-hidden="true">{names.slice(0, 3).map((n, i) => <AgentFace key={i} className="composer-face" name={n} size={24}/>)}</span>; }

/** CHAT-PANEL-ARRANGE (board P2): which parts the panel shows (check) and their order (drag, or Alt+Up/Down);
 *  Original order brings back the usual order with every part shown. Saved once for every chat. */
export function ArrangeMenu({ at, prefs, onChange, onClose }: { at: { x: number; y: number; invoker: HTMLElement | null }; prefs: PanelPrefs; onChange: (p: PanelPrefs) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<PanelPart | null>(null);
  const [order, setOrder] = useState<PanelPart[]>(prefs.order);
  useEffect(() => setOrder(prefs.order), [prefs.order]);
  useEffect(() => {
    const out = (e: Event) => { if (!ref.current?.contains(e.target as Node) && e.target !== at.invoker && !at.invoker?.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); at.invoker?.focus(); } };
    window.addEventListener('mousedown', out, true); window.addEventListener('keydown', key, true);
    ref.current?.querySelector<HTMLButtonElement>('button')?.focus();
    return () => { window.removeEventListener('mousedown', out, true); window.removeEventListener('keydown', key, true); };
  }, [at, onClose]);
  const toggle = (id: PanelPart) => onChange({ ...prefs, order, hidden: prefs.hidden.includes(id) ? prefs.hidden.filter(x => x !== id) : [...prefs.hidden, id] });
  const keys = (e: ReactKeyboardEvent, id: PanelPart) => {
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); onChange({ ...prefs, order: movePart(order, id, e.key === 'ArrowUp' ? -1 : 1) }); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const all = [...(ref.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])], i = all.indexOf(document.activeElement as HTMLButtonElement);
    all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus();
  };
  const width = 260;
  const left = typeof window === 'undefined' ? at.x : Math.max(8, Math.min(at.x, window.innerWidth - width - 8));
  const host = at.invoker?.closest<HTMLElement>('.app-shell') ?? null;
  const list = <div ref={ref} className="dk-menu details-arrange-menu" role="menu" aria-label={tr('chat-details.arrangeTitle')} style={{ left, top: at.y, inlineSize: width }}>
    <p className="details-arrange-title">{tr('chat-details.arrangeTitle')}</p>
    {order.map(id => { const on = !prefs.hidden.includes(id), name = PANEL_PARTS.find(p => p.id === id)!.name;
      return <button key={id} type="button" role="menuitemcheckbox" aria-checked={on} data-part={id} data-drag={drag === id || undefined} draggable title={tr('chat-details.dragToMoveOrAlt')}
        onClick={() => toggle(id)} onKeyDown={e => keys(e, id)}
        onDragStart={() => setDrag(id)} onDragOver={e => { e.preventDefault(); if (drag && drag !== id) setOrder(o => { const n = o.filter(x => x !== drag); n.splice(n.indexOf(id) + (o.indexOf(drag) < o.indexOf(id) ? 1 : 0), 0, drag); return n; }); }}
        onDrop={() => { setDrag(null); onChange({ ...prefs, order }); }} onDragEnd={() => { if (drag) onChange({ ...prefs, order }); setDrag(null); }}>
        <span className="dk-menu-check">{on && <UiIcon name="check" size={13}/>}</span><span className="dk-menu-label">{name}</span><span className="details-arrange-grip" aria-hidden="true"><UiIcon name="grip" size={12}/></span></button>; })}
    <hr/>
    <button type="button" role="menuitem" onClick={() => onChange({ ...prefs, order: [...DEFAULT_PANEL.order], hidden: [] })} onKeyDown={e => keys(e, order[0])}><UiIcon name="undo" size={14}/><span className="dk-menu-label">{tr('chat-details.originalOrder')}</span></button>
  </div>;
  return host ? createPortal(list, host) : list;
}
