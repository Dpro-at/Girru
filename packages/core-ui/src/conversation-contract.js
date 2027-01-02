import { PROVIDER_CODES } from './providers-contract.js';
import { approvalPath, allowedApproval, approvalResponse } from './recovery-approvals-contract.js';
// CHAT-REBUILD-01 wire contract: saved conversations and resumable chat runs.
// Shared by the browser boundary and the local bridge: a strict allow-list of
// requests, a projection of every response to the reviewed fields (never error
// text), and the parser for a run's numbered event stream.

export const CONVERSATIONS_PATH = '/api/chat/conversations';
export const PROJECTS_PATH = '/api/chat/projects';
export const PROJECT_PROPOSE_PATH = '/api/chat/projects/propose';
export const PROJECT_OPTIONS_PATH = '/api/chat/project-options';
/** PROJECT-CHAT-01: department and agent ids of a project's profile. */
const idList = x => Array.isArray(x) && x.length <= 200 && x.every(v => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(v));
const nameList = x => Array.isArray(x) && x.length <= 100 && x.every(v => typeof v === 'string' && v.length > 0 && v.length <= 128 && !/[\u0000-\u001F]/.test(v));
const descriptionOk = x => typeof x === 'string' && x.length <= 500 && !/[\u0000-\u0008\u000B-\u001F\u007F]/.test(x);
const folderOk = x => typeof x === 'string' && x.length <= 1024 && !/[\u0000-\u001F]/.test(x);
/** CHAT-BUILD-01 stage 3 (CH5): a project's added folders, read only unless write. */
const foldersOk = x => Array.isArray(x) && x.length <= 8 && x.every(f => record(f) && onlyKeys(f, ['path', 'write']) && folderOk(f.path) && f.path.length > 0 && (f.write === undefined || typeof f.write === 'boolean'));
export const CHAT_MODES = ['auto', 'ask', 'accept_edits', 'plan'];
export const CHAT_THINKING = ['quick', 'normal', 'deep'];
const queueOk = x => Array.isArray(x) && x.length <= 20 && x.every(q => record(q) && onlyKeys(q, ['key', 'text']) && typeof q.key === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(q.key) && text(q.text, MAX_MESSAGE) && q.text.trim().length > 0);
const repoOk = x => typeof x === 'string' && x.length <= 300 && (x === '' || /^(https:\/\/|git@)[A-Za-z0-9.@:/_~%+-]{3,300}$/.test(x));
export const MAX_MESSAGE = 100000;
/** CHAT-BUILD-01: request bytes for one message (100,000 Arabic characters are about 200 KB of UTF-8). */
export const MAX_MESSAGE_BYTES = 480 * 1024;
export const MAX_TITLE = 120;
/** One reader connection lasts at most this long; the client re-attaches with after=<seq>. */
export const RUN_STREAM_MS = 5 * 60 * 1000;
/** No byte (event or heartbeat) for this long ends a reader connection. */
export const RUN_IDLE_MS = 45 * 1000;
/** One SSE frame of a run (tool output is cut to 6,000 characters by the server). */
export const RUN_FRAME_BYTES = 128 * 1024;

const record = x => !!x && typeof x === 'object' && !Array.isArray(x);
const onlyKeys = (x, keys) => Object.keys(x).every(k => keys.includes(k));
const uuid = x => typeof x === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{7,63}$/.test(x);
export const validRunId = x => typeof x === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{7,127}$/.test(x);
const agentId = x => typeof x === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(x) && !x.includes('..');
// eslint-disable-next-line no-control-regex
const badChars = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u;
const text = (x, max) => typeof x === 'string' && x.length <= max && !badChars.test(x);
const title = x => typeof x === 'string' && x.length <= MAX_TITLE && !/[\u0000-\u001F\u007F]/.test(x);
const str = (x, max) => (typeof x === 'string' ? x.slice(0, max) : '');
const num = x => (Number.isFinite(x) && x >= 0 ? Math.round(x) : undefined);

/** The conversation path this request names, or null. */
/** The chat microphone: a recorded clip (base64) → text, transcribed on this computer. */
export const TRANSCRIBE_PATH = '/api/chat/transcribe';
/** Base64 characters for the largest clip the backend takes (6 MB of audio). */
export const MAX_AUDIO_CHARS = Math.ceil((6 * 1024 * 1024) / 3) * 4;
/** CHAT-GAPS-01: one image (base64) up to 5 MB, up to 4 per message. */
export const MAX_IMAGE_CHARS = Math.ceil((5 * 1024 * 1024) / 3) * 4;
export const MAX_IMAGES = 4;
/** AVATAR-MAKE-01: a reply may show up to 8 pictures at a time (the owner sends up to MAX_IMAGES). */
const REPLY_IMAGES = 8;
const IMAGE_ID = /^[a-f0-9]{32}$/;
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
// CHAT-VOICE-01: voice messages (WebM, Ogg, MP4 or WAV, up to 6 MB / 3 minutes).
const VOICE_ID = /^[a-f0-9]{32}$/;
const VOICE_TYPES = ['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/wav'];
export const MAX_VOICE_CHARS = Math.ceil((6 * 1024 * 1024) / 3) * 4;
/** VOICE-PARTS-01: a long recording goes in parts under the phone link's 256 KiB request cap (about 130 KiB of sound each). */
export const VOICE_PART_CHARS = 180_000;
export const MAX_VOICE_PARTS = Math.ceil(MAX_VOICE_CHARS / VOICE_PART_CHARS);
const UPLOAD_ID = /^[a-f0-9]{32}$/;
// VOICE-LANG-01: every language Girru speaks (Whisper understands all of them).
export const STT_LANGUAGES = ['auto', 'ar', 'bg', 'cs', 'da', 'de', 'el', 'en', 'es', 'et', 'fi', 'fr', 'he', 'hi', 'hr', 'hu', 'id', 'it', 'ja', 'ko', 'lt', 'lv', 'ms', 'nl', 'no', 'pl', 'pt', 'ro', 'ru', 'sk', 'sl', 'sv', 'sw', 'tr', 'uk', 'vi', 'zh'];

/** CHAT-BUILD-01 stage 2 (CH9): the chat sidebar's sections, order and folded projects, per person. */
export const SIDEBAR_PATH = '/api/chat/sidebar';
const PANEL_PARTS = ['places', 'place', 'team', 'results', 'mcp', 'memory', 'rules'];
const DIFF_VIEWS = ['unified', 'split'];
const partList = x => Array.isArray(x) && x.length <= PANEL_PARTS.length && x.every(p => PANEL_PARTS.includes(p)) && new Set(x).size === x.length;
const scheduleOk = x => record(x) && onlyKeys(x, ['every', 'at', 'weekday', 'message', 'paused']) && ['hourly', 'daily', 'weekly'].includes(x.every) && typeof x.at === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(x.at)
  && (x.weekday === undefined || x.weekday === null || (Number.isInteger(x.weekday) && x.weekday >= 0 && x.weekday <= 6)) && text(x.message, 4000) && x.message.trim().length > 0 && (x.paused === undefined || typeof x.paused === 'boolean');
const scheduleView = x => (record(x) && ['hourly', 'daily', 'weekly'].includes(x.every) ? { every: x.every, at: str(x.at, 5), weekday: Number.isInteger(x.weekday) ? x.weekday : null, message: str(x.message, 4000), paused: x.paused === true, nextRun: str(x.nextRun, 40), lastRun: typeof x.lastRun === 'string' ? x.lastRun.slice(0, 40) : null } : null);
const SIDEBAR_SECTIONS = ['scheduled', 'running', 'pinned', 'projects', 'other', 'meetings', 'archived'];
const sectionList = x => Array.isArray(x) && x.length <= SIDEBAR_SECTIONS.length && x.every(s => SIDEBAR_SECTIONS.includes(s)) && new Set(x).size === x.length;
const folderList = x => Array.isArray(x) && x.length <= 200 && x.every(f => typeof f === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(f));

export function conversationPath(path) {
  if (approvalPath(path)) return { kind: 'approval' };
  if (path === CONVERSATIONS_PATH) return { kind: 'list' };
  if (path === TRANSCRIBE_PATH) return { kind: 'transcribe' };
  if (path === '/api/chat/project-folders') return { kind: 'folder-picker' };
  if (path === SIDEBAR_PATH) return { kind: 'sidebar' };
  if (path === '/api/chat/panel') return { kind: 'panel' };
  if (/^\/api\/chat\/usage\/(?:1|7|30|90)$/.test(path)) return { kind: 'usage-all' };
  if (path === '/api/chat/last') return { kind: 'last' };
  if (path === '/api/chat/settings') return { kind: 'chat-settings' };
  if (path === PROJECTS_PATH) return { kind: 'projects' };
  // PROJECT-CHAT-01: what a folder would become (read only), and the lists a project picks from.
  if (path === PROJECT_PROPOSE_PATH) return { kind: 'project-propose' };
  if (path === PROJECT_OPTIONS_PATH) return { kind: 'project-options' };
  let pm = /^\/api\/chat\/projects\/([^/?#]+)$/.exec(path);
  if (pm) return uuid(pm[1]) ? { kind: 'project', id: pm[1] } : null;
  pm = /^\/api\/chat\/projects\/([^/?#]+)\/variables$/.exec(path);
  if (pm) return uuid(pm[1]) ? { kind: 'variables', id: pm[1] } : null;
  pm = /^\/api\/chat\/projects\/([^/?#]+)\/variables\/([A-Z_][A-Z0-9_]{0,63})$/.exec(path);
  if (pm) return uuid(pm[1]) ? { kind: 'variable', id: pm[1], name: pm[2] } : null;
  pm = /^\/api\/chat\/projects\/([^/?#]+)\/pr$/.exec(path);
  if (pm) return uuid(pm[1]) ? { kind: 'project-pr', id: pm[1] } : null;
  pm = /^\/api\/chat\/projects\/([^/?#]+)\/git$/.exec(path);
  if (pm) return uuid(pm[1]) ? { kind: 'project-git', id: pm[1] } : null;
  pm = /^\/api\/chat\/projects\/([^/?#]+)\/changes$/.exec(path);
  if (pm) return uuid(pm[1]) ? { kind: 'project-changes', id: pm[1] } : null;
  pm = /^\/api\/chat\/projects\/([^/?#]+)\/(diff|tree|file|pdf|media|office)(?:\?path=([A-Za-z0-9%._~!*'()-]{0,3000}))?$/.exec(path);
  if (pm) { const rel = paneRel(pm[3]); return uuid(pm[1]) && rel !== null && (rel !== '' || pm[2] === 'tree') ? { kind: `project-${pm[2]}`, id: pm[1], rel } : null; }
  // TEAM-AUTO-CARDS: one chat's Results and panes read the folder its agents work in (same answers as the project's).
  pm = /^\/api\/chat\/conversations\/([^/?#]+)\/(git|pr|changes)$/.exec(path);
  if (pm) return uuid(pm[1]) ? { kind: `project-${pm[2]}`, id: pm[1], chat: true } : null;
  pm = /^\/api\/chat\/conversations\/([^/?#]+)\/(diff|tree|file|pdf|media|office)(?:\?path=([A-Za-z0-9%._~!*'()-]{0,3000}))?$/.exec(path);
  if (pm) { const rel = paneRel(pm[3]); return uuid(pm[1]) && rel !== null && (rel !== '' || pm[2] === 'tree') ? { kind: `project-${pm[2]}`, id: pm[1], rel, chat: true } : null; }
  const saved=/^\/api\/chat\/conversations\/([^/?#]+)\/messages\/([^/?#]+)\/(changes|diff)(?:\?path=([A-Za-z0-9%._~!*'()-]{0,3000}))?$/.exec(path);
  if(saved){const rel=paneRel(saved[4]);return uuid(saved[1])&&uuid(saved[2])&&(saved[3]==='changes'?saved[4]===undefined:rel!==null&&rel!=='')?{kind:saved[3]==='changes'?'reply-changes':'reply-diff',id:saved[1],messageId:saved[2],rel}:null;}
  let m = /^\/api\/chat\/conversations\/([^/?#]+)$/.exec(path);
  if (m) return uuid(m[1]) ? { kind: 'one', id: m[1] } : null;
  // CHAT-BUILD-01: one page of a long conversation (?limit=N[&before=<message id>]).
  m = /^\/api\/chat\/conversations\/([^/?#]+)\/messages(?:\?limit=([1-9]\d{0,2})(?:&before=([^&#]+))?)?$/.exec(path);
  if (m) return uuid(m[1]) && (m[2] === undefined || Number(m[2]) <= 500) && (m[3] === undefined || uuid(m[3])) ? { kind: 'messages', id: m[1] } : null;
  // CHAT-BUILD-01 stage 4 (CH8): the side panel's data for one chat.
  m = /^\/api\/chat\/conversations\/([^/?#]+)\/(usage|team|schedule|stop|editor-directory|tasks|branches)$/.exec(path);
  if (m) return uuid(m[1]) ? { kind: `chat-${m[2]}`, id: m[1] } : null;
  m = /^\/api\/chat\/conversations\/([^/?#]+)\/apps\/([a-f0-9]{32})\/stop$/.exec(path);
  if (m) return uuid(m[1]) ? { kind: 'app-stop', id: m[1], run: m[2] } : null;
  m = /^\/api\/chat\/conversations\/([^/?#]+)\/images$/.exec(path);
  if (m) return uuid(m[1]) ? { kind: 'images', id: m[1] } : null;
  m = /^\/api\/chat\/conversations\/([^/?#]+)\/images\/([a-f0-9]{32})$/.exec(path);
  if (m) return uuid(m[1]) ? { kind: 'image', id: m[1], image: m[2] } : null;
  // CHAT-VOICE-01: voice messages of a chat.
  m = /^\/api\/chat\/conversations\/([^/?#]+)\/voice$/.exec(path);
  if (m) return uuid(m[1]) ? { kind: 'voices', id: m[1] } : null;
  m = /^\/api\/chat\/conversations\/([^/?#]+)\/voice\/parts$/.exec(path);
  if (m) return uuid(m[1]) ? { kind: 'voice-parts', id: m[1] } : null;
  m = /^\/api\/chat\/conversations\/([^/?#]+)\/voice\/([a-f0-9]{32})$/.exec(path);
  if (m) return uuid(m[1]) ? { kind: 'voice', id: m[1], voice: m[2] } : null;
  m = /^\/api\/chat\/conversations\/([^/?#]+)\/runs$/.exec(path);
  if (m) return uuid(m[1]) ? { kind: 'runs', id: m[1] } : null;
  m = /^\/api\/chat\/runs\/([^/?#]+)\/events(?:\?after=(0|[1-9]\d{0,8}))?$/.exec(path);
  if (m) return validRunId(m[1]) ? { kind: 'events', run: m[1], after: Number(m[2] ?? 0) } : null;
  m = /^\/api\/chat\/runs\/([^/?#]+)\/stop$/.exec(path);
  if (m) return validRunId(m[1]) ? { kind: 'stop', run: m[1] } : null;
  // CHAT-BUILD-01 stage 5 (CH10 Steer now): text for the running reply, read at its next step.
  m = /^\/api\/chat\/runs\/([^/?#]+)\/steer$/.exec(path);
  if (m) return validRunId(m[1]) ? { kind: 'steer', run: m[1] } : null;
  return null;
}

/** A project-relative path from ?path= (decoded): no "..", no leading "/", no NUL. null when invalid. */
function paneRel(raw) {
  if (raw === undefined || raw === '') return '';
  let s; try { s = decodeURIComponent(raw); } catch { return null; }
  if (s.length > 1024 || s.includes('\0') || s.startsWith('/') || s.includes('\\') || s.split('/').some(p => p === '..')) return null;
  return s;
}
/** The path for a pane request: GET /api/chat/projects/:id/{diff|tree|file}?path=… */
export function panePath(id, kind, rel = '') { return `/api/chat/projects/${id}/${kind}${rel ? `?path=${encodeURIComponent(rel)}` : ''}`; }
/** The same pane request for one chat: GET /api/chat/conversations/:id/{changes|diff|tree|file|…}?path=… (the chat's work folder). */
export function chatPanePath(id, kind, rel = '') { return `/api/chat/conversations/${id}/${kind}${rel ? `?path=${encodeURIComponent(rel)}` : ''}`; }

export function conversationRoute(path) { return conversationPath(path) !== null; }

/** A pull request as the panel shows it, or null when it is not a real GitHub pull request. */
function prView(pr) {
  const ok = record(pr) && Number.isSafeInteger(pr.number) && pr.number > 0 && typeof pr.url === 'string' && /^https:\/\/github\.com\/[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}\/pull\/\d{1,9}$/.test(pr.url)
    && ['open', 'merged', 'closed', 'draft'].includes(pr.state);
  return ok ? { number: pr.number, title: str(pr.title, 200), state: pr.state, url: pr.url, checks: ['passing', 'pending', 'failing'].includes(pr.checks) ? pr.checks : null } : null;
}
/** A folder's git state (branch, changes, GitHub links), only the reviewed fields. */
function gitView(raw) {
    const g = record(raw) ? raw : {}; const count = x => (Number.isSafeInteger(x) && x >= 0 ? x : null);
    const s = (x, max) => (typeof x === 'string' && x ? x.slice(0, max) : null);
    const lc = record(g.lastCommit) && typeof g.lastCommit.hash === 'string' && /^[0-9a-f]{4,40}$/.test(g.lastCommit.hash) ? g.lastCommit : null;
    const gh = record(g.github) && githubUrl(g.github.repoUrl) ? g.github : null;
    return { branch: s(g.branch, 200), remote: s(g.remote, 300), dirty: typeof g.dirty === 'boolean' ? g.dirty : null, added: count(g.added), removed: count(g.removed), files: count(g.files),
      upstream: s(g.upstream, 200), ahead: count(g.ahead), behind: count(g.behind), defaultBranch: s(g.defaultBranch, 200),
      lastCommit: lc ? { hash: lc.hash, subject: str(lc.subject, 200), author: str(lc.author, 100), date: str(lc.date, 40) } : null,
      github: gh ? { owner: str(gh.owner, 39), repo: str(gh.repo, 100), repoUrl: gh.repoUrl, branchUrl: githubUrl(gh.branchUrl) ? gh.branchUrl : null, compareUrl: githubUrl(gh.compareUrl) ? gh.compareUrl : null } : null };
}
const TASK_STATES = ['working', 'waits', 'done', 'stopped'], STEP_STATUS = ['pending', 'active', 'done', 'skipped'];
const RUN_KINDS = ['chat', 'task', 'helper', 'code', 'job', 'handoff'];
const idOr = (x, re) => (typeof x === 'string' && re.test(x) ? x : null);
const RUN_ID = /^[a-z]{2,10}:[A-Za-z0-9_.:-]{1,120}$/, AGENT = /^[A-Za-z0-9_.:-]{1,128}$/;
/** CHAT-TASKS-01 / CHAT-BG-01: a chat's tasks, what it has running now and how many runs ended. */
function chatTasksView(body) {
  if (!Array.isArray(body.tasks)) throw Error('protocol');
  const nat = x => (Number.isSafeInteger(x) && x >= 0 ? x : 0);
  const tasks = body.tasks.slice(0, 40).filter(t => record(t) && uuid(t.id) && uuid(t.chatId) && Array.isArray(t.steps)).map(t => ({
    id: t.id, chatId: t.chatId, chatTitle: typeof t.chatTitle === 'string' ? t.chatTitle.slice(0, 200) : null, title: str(t.title, 200), agentId: idOr(t.agentId, AGENT),
    state: TASK_STATES.includes(t.state) ? t.state : 'stopped', done: nat(t.done), total: nat(t.total), at: str(t.at, 40),
    steps: t.steps.slice(0, 20).filter(x => record(x) && typeof x.title === 'string').map(x => ({ title: x.title.slice(0, 200), status: STEP_STATUS.includes(x.status) ? x.status : 'pending', ...(Number.isSafeInteger(x.parent) && x.parent >= 0 && x.parent < 20 ? { parent: x.parent } : {}) })) }));
  const running = (Array.isArray(body.running) ? body.running : []).slice(0, 30).filter(r => record(r) && RUN_ID.test(String(r.id))).map(r => ({
    id: r.id, kind: RUN_KINDS.includes(r.kind) ? r.kind : 'chat', title: str(r.title, 160), agentId: idOr(r.agentId, AGENT), agentName: typeof r.agentName === 'string' ? r.agentName.slice(0, 80) : null,
    app: typeof r.app === 'string' ? r.app.slice(0, 60) : null, startedAt: str(r.startedAt, 40), sessionId: uuid(r.sessionId) ? r.sessionId : null, card: r.card === true }));
  const e = record(body.ended) ? body.ended : {};
  return { tasks, waits: nat(body.waits), running, ended: { finished: nat(e.finished), failed: nat(e.failed) } };
}
/** CHAT-BRANCHES-01: the branches this chat's folders are on, each with its pull request. */
function chatBranchesView(body) {
  if (!Array.isArray(body.branches)) throw Error('protocol');
  return { branches: body.branches.slice(0, 9).filter(b => record(b) && record(b.git)).map(b => ({ name: str(b.name, 120), main: b.main === true, git: gitView(b.git), pr: prView(b.pr) })) };
}

export function allowedConversation(method, path, body) {
  if (approvalPath(path)) return allowedApproval(method, path, body);
  const p = conversationPath(path);
  if (!p) return false;
  if (p.kind === 'chat-editor-directory') return method === 'POST' && body === undefined;
  // CHAT-TASKS-01 / CHAT-BG-01 (Tasks tab) and CHAT-BRANCHES-01 (branches in the side panel): read only.
  if (p.kind === 'usage-all' || p.kind === 'chat-usage' || p.kind === 'chat-team' || p.kind === 'chat-tasks' || p.kind === 'chat-branches') return method === 'GET' && body === undefined;
  if (p.kind === 'chat-stop' || p.kind === 'app-stop') return method === 'POST' && body === undefined;
  if (p.kind === 'chat-schedule') return method === 'GET' || method === 'DELETE' ? body === undefined : method === 'PUT' && scheduleOk(body);
  if (p.kind === 'panel') return method === 'GET' ? body === undefined : method === 'PUT' && record(body) && onlyKeys(body, ['order', 'folded', 'hidden', 'diff']) && (body.order === undefined || partList(body.order)) && (body.folded === undefined || partList(body.folded)) && (body.hidden === undefined || partList(body.hidden)) && (body.diff === undefined || DIFF_VIEWS.includes(body.diff));
  if (p.kind === 'chat-settings') return method === 'GET' ? body === undefined : method === 'PUT' && record(body) && onlyKeys(body, ['notifyDone']) && typeof body.notifyDone === 'boolean';
  if (p.kind === 'last') return method === 'GET' ? body === undefined : method === 'PUT' && record(body) && onlyKeys(body, ['last']) && (body.last === null || uuid(body.last));
  if (p.kind === 'sidebar') return method === 'GET' ? body === undefined : method === 'PUT' && record(body) && Object.keys(body).length > 0 && onlyKeys(body, ['order', 'hidden', 'folded'])
    && (body.order === undefined || sectionList(body.order)) && (body.hidden === undefined || sectionList(body.hidden)) && (body.folded === undefined || folderList(body.folded));
  if (p.kind === 'project-options') return method === 'GET' && body === undefined;
  if (p.kind === 'project-propose') return method === 'POST' && record(body) && onlyKeys(body, ['folder', 'name', 'description', 'departments', 'readers']) && folderOk(body.folder) && body.folder.trim().length > 0
    && (body.name === undefined || title(body.name)) && (body.description === undefined || descriptionOk(body.description)) && (body.departments === undefined || nameList(body.departments)) && (body.readers === undefined || nameList(body.readers));
  if (method === 'GET') return body === undefined && ['list', 'messages', 'events', 'projects', 'project-git', 'project-pr', 'project-changes', 'project-diff', 'reply-changes', 'reply-diff', 'project-tree', 'project-file', 'project-pdf', 'project-media', 'project-office', 'transcribe', 'variables', 'image', 'voice'].includes(p.kind);
  if (method === 'POST' && p.kind === 'transcribe') return record(body) && onlyKeys(body, ['audio', 'language']) && typeof body.audio === 'string' && body.audio.length > 0 && body.audio.length <= MAX_AUDIO_CHARS && /^[A-Za-z0-9+/]+={0,2}$/.test(body.audio)
    && (body.language === undefined || STT_LANGUAGES.includes(body.language));
  if (method === 'DELETE') return body === undefined && (p.kind === 'one' || p.kind === 'project' || p.kind === 'variable');
  if(method==='POST'&&p.kind==='folder-picker')return record(body)&&onlyKeys(body,['path'])&&(body.path===undefined||(typeof body.path==='string'&&body.path.length>0&&body.path.length<=4096&&!/[\x00-\x1f]/.test(body.path)));
  if (p.kind === 'variables') return method === 'GET' && body === undefined;
  if (p.kind === 'variable') return method === 'DELETE' ? body === undefined : method === 'PUT' && record(body) && onlyKeys(body, ['value']) && typeof body.value === 'string' && body.value.length > 0 && body.value.length <= 8000 && !body.value.includes('\u0000');
  if ((method === 'POST' && p.kind === 'projects') || (method === 'PUT' && p.kind === 'project')) { if (body?.folders !== undefined && !foldersOk(body.folders)) return false; }
  if (((method === 'POST' && p.kind === 'projects') || (method === 'PUT' && p.kind === 'project')) && record(body) && ((body.description !== undefined && body.description !== null && !descriptionOk(body.description)) || (body.departments !== undefined && !idList(body.departments)) || (body.readers !== undefined && !idList(body.readers)))) return false;
  // PROJECT-CHAT-01: New project needs only the folder (the name is filled from it).
  if (method === 'POST' && p.kind === 'projects') return record(body) && onlyKeys(body, ['name', 'folder', 'repoUrl', 'folders', 'description', 'departments', 'readers']) && (body.name === undefined || (title(body.name) && body.name.trim().length > 0))
    && (body.folder === undefined || folderOk(body.folder)) && (body.repoUrl === undefined || repoOk(body.repoUrl));
  if (method === 'PUT' && p.kind === 'project') return record(body) && Object.keys(body).length > 0 && onlyKeys(body, ['name', 'folder', 'repoUrl', 'folders', 'description', 'departments', 'readers'])
    && (body.name === undefined || (title(body.name) && body.name.trim().length > 0)) && (body.folder === undefined || body.folder === null || folderOk(body.folder)) && (body.repoUrl === undefined || body.repoUrl === null || repoOk(body.repoUrl));
  if (method === 'POST' && p.kind === 'list') return record(body) && (body.targetMessage === undefined || text(body.targetMessage, MAX_MESSAGE)) && onlyKeys(body, ['title', 'agentId', 'projectId', 'model', 'mode', 'thinking', 'targetMessage', 'origin']) && (body.origin === undefined || browserOrigin(body.origin) !== null) && (body.title === undefined || title(body.title)) && (body.agentId === undefined || agentId(body.agentId)) && (body.projectId === undefined || uuid(body.projectId)) && savedModel(body.model)
    && (body.mode === undefined || CHAT_MODES.includes(body.mode)) && (body.thinking === undefined || CHAT_THINKING.includes(body.thinking));
  if (method === 'POST' && p.kind === 'images') return record(body) && onlyKeys(body, ['data', 'name']) && typeof body.data === 'string' && body.data.length > 0 && body.data.length <= MAX_IMAGE_CHARS && /^[A-Za-z0-9+/]+={0,2}$/.test(body.data) && (body.name === undefined || (typeof body.name === 'string' && body.name.length <= 200));
  if (method === 'GET' && p.kind === 'image') return body === undefined;
  if (method === 'POST' && p.kind === 'voice-parts') return record(body) && onlyKeys(body, ['upload', 'index', 'total', 'data']) && typeof body.upload === 'string' && UPLOAD_ID.test(body.upload) && Number.isInteger(body.total) && body.total >= 2 && body.total <= MAX_VOICE_PARTS && Number.isInteger(body.index) && body.index >= 0 && body.index < body.total && typeof body.data === 'string' && body.data.length > 0 && body.data.length <= VOICE_PART_CHARS && body.data.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(body.data);
  if (method === 'POST' && p.kind === 'voices') return record(body) && onlyKeys(body, ['data', 'upload', 'seconds', 'messageId', 'runId', 'language']) && ((typeof body.data === 'string' && body.upload === undefined && body.data.length > 0 && body.data.length <= MAX_VOICE_CHARS && /^[A-Za-z0-9+/]+={0,2}$/.test(body.data)) || (body.data === undefined && typeof body.upload === 'string' && UPLOAD_ID.test(body.upload)))
    && typeof body.seconds === 'number' && Number.isFinite(body.seconds) && body.seconds > 0 && body.seconds <= 180 && (body.messageId === undefined || uuid(body.messageId)) && (body.runId === undefined || (validRunId(body.runId) && body.messageId === undefined)) && (body.language === undefined || STT_LANGUAGES.includes(body.language));
  if (method === 'GET' && p.kind === 'voice') return body === undefined;
  if (method === 'POST' && p.kind === 'runs') return record(body) && onlyKeys(body, ['runId', 'message', 'model', 'agentId', 'images', 'voice', 'queuedKey']) && (body.voice === undefined || (typeof body.voice === 'string' && VOICE_ID.test(body.voice))) && (body.queuedKey === undefined || (validRunId(body.queuedKey) && body.queuedKey === body.runId)) && (body.images === undefined || (Array.isArray(body.images) && body.images.length <= MAX_IMAGES && body.images.every(x => typeof x === 'string' && IMAGE_ID.test(x)))) && (body.agentId === undefined || agentId(body.agentId)) && validRunId(body.runId) && text(body.message, MAX_MESSAGE) && body.message.trim().length > 0
    && (body.model === undefined || (typeof body.model === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:@\/-]{0,127}$/.test(body.model)));
  if (method === 'POST' && p.kind === 'stop') return body === undefined;
  if (method === 'POST' && p.kind === 'steer') return record(body) && onlyKeys(body, ['message']) && Object.keys(body).length === 1 && text(body.message, 4000) && body.message.trim().length > 0;
  if (method === 'PUT' && p.kind === 'one') return record(body) && Object.keys(body).length > 0 && onlyKeys(body, ['title', 'pinned', 'projectId', 'model', 'archived', 'mode', 'thinking', 'queued']) && (body.projectId === undefined || body.projectId === null || uuid(body.projectId)) && (body.title === undefined || body.title === null || title(body.title)) && (body.pinned === undefined || typeof body.pinned === 'boolean') && (body.archived === undefined || typeof body.archived === 'boolean') && savedModel(body.model)
    && (body.mode === undefined || CHAT_MODES.includes(body.mode)) && (body.thinking === undefined || CHAT_THINKING.includes(body.thinking)) && (body.queued === undefined || queueOk(body.queued));
  return false;
}

const savedModel=x=>x===undefined||x===''||(typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:@\/-]{0,127}$/.test(x));
export function browserOrigin(o) {
  if (!record(o) || o.kind !== 'browser' || typeof o.title !== 'string' || typeof o.url !== 'string' || o.title.length > 200 || o.url.length > 2048) return null;
  try { const u = new URL(o.url); if (u.protocol !== 'https:' && u.protocol !== 'http:') return null; } catch { return null; }
  return { kind: 'browser', title: o.title, url: o.url };
}
function conversation(x) {
  if (!record(x) || !uuid(x.id)) throw Error('protocol');
  return { ...(x.model!==undefined&&x.model!==''&&savedModel(x.model)?{model:x.model}:{}), id: x.id, title: typeof x.title === 'string' ? x.title.slice(0, MAX_TITLE) : null, agentId: agentId(x.agentId) ? x.agentId : null, projectId: uuid(x.projectId) ? x.projectId : null,
    pinned: x.pinned === true, preview: str(x.preview, 200), createdAt: str(x.createdAt, 40), updatedAt: str(x.updatedAt, 40),
    // CHAT-BUILD-01 stage 2: sidebar state (archived, opened from another chat, working now, approvals waiting).
    ...(x.archived === true ? { archived: true } : {}), ...(uuid(x.parentId) ? { parentId: x.parentId } : {}),
    ...(x.running === true ? { running: true } : {}), ...(Number.isSafeInteger(x.waiting) && x.waiting > 0 ? { waiting: Math.min(x.waiting, 999) } : {}),
    ...(CHAT_MODES.includes(x.mode) && x.mode !== 'auto' ? { mode: x.mode } : {}), ...(CHAT_THINKING.includes(x.thinking) && x.thinking !== 'normal' ? { thinking: x.thinking } : {}),
    ...(Array.isArray(x.queued) && queueOk(x.queued) && x.queued.length ? { queued: x.queued.map(q => ({ key: q.key, text: q.text })) } : {}),
    // BROWSER-IN-01 (BR11): a chat started beside a Browser page shows "From Browser · title".
    ...(browserOrigin(x.origin) ? { origin: browserOrigin(x.origin) } : {}),
    ...(record(x.meeting) && typeof x.meeting.id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(x.meeting.id) && ['active','paused','review','completed'].includes(x.meeting.state) ? { meeting: { id: x.meeting.id, state: x.meeting.state, ...(x.meeting.inChat === true ? { inChat: true } : {}) } } : {}),
    ...(record(x.schedule) && typeof x.schedule.next === 'string' ? { schedule: { next: x.schedule.next.slice(0, 40), paused: x.schedule.paused === true } } : {}) };
}

function call(x) {
  if (!record(x)) throw Error('protocol');
  return { id: str(x.id, 128), name: str(x.name, 128), input: str(x.input, 8000),
    ...(typeof x.output === 'string' ? { output: x.output.slice(0, 12000) } : {}),
    ...(typeof x.isError === 'boolean' ? { isError: x.isError } : {}), ...(num(x.ms) !== undefined ? { ms: num(x.ms) } : {}), ...(typeof x.approvalId === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(x.approvalId) ? { approvalId: x.approvalId } : {}) };
}
/** CHAT-BUILD-01 stage 5: notices kept with a reply, and their codes. */
const KEPT_NOTICES = ['injection', 'summarized', 'plan_limit', 'images_not_seen', 'choices', 'not_signed_in', 'run_stopped'];

/** AGENT-SCHEDULE-01: news Girru wrote itself (a repeating task, a reminder, an app). */
const NEWS_WORD = /^[a-z][a-z0-9_-]{0,63}$/;
function part(x) {
  if (!record(x)) throw Error('protocol');
  if (x.kind === 'text') return { kind: 'text', text: str(x.text, 1000000) };
  if (x.kind === 'reasoning') return { kind: 'reasoning', text: str(x.text, 1000000), ...(num(x.ms) !== undefined ? { ms: num(x.ms) } : {}) };
  if (x.kind === 'tools' && Array.isArray(x.calls) && x.calls.length <= 200) return { kind: 'tools', step: num(x.step) ?? 0, calls: x.calls.map(call) };
  if (x.kind === 'steer') return { kind: 'steer', text: str(x.text, 4000), step: num(x.step) ?? 0 };
  if (x.kind === 'images' && Array.isArray(x.images) && x.images.length <= REPLY_IMAGES) return { kind: 'images', images: x.images.filter(i => record(i) && typeof i.id === 'string' && IMAGE_ID.test(i.id) && IMAGE_TYPES.includes(i.type)).map(i => ({ id: i.id, type: i.type, name: str(i.name, 120) })) };
  if (x.kind === 'voice' && typeof x.id === 'string' && VOICE_ID.test(x.id) && (x.from === 'owner' || x.from === 'agent')) return { kind: 'voice', id: x.id, seconds: Math.min(180, num(x.seconds) ?? 0), from: x.from };
  if (x.kind === 'notice' && KEPT_NOTICES.includes(x.code)) return { kind: 'notice', code: x.code, ...(typeof x.text === 'string' ? { text: x.text.slice(0, x.code === 'summarized' ? 2400 : 300) } : {}) };
  if (x.kind === 'news' && NEWS_WORD.test(x.from) && NEWS_WORD.test(x.code)) return { kind: 'news', from: x.from, code: x.code, ...(typeof x.title === 'string' ? { title: x.title.slice(0, 200) } : {}), ...(uuid(x.chatId) ? { chatId: x.chatId } : {}),
    ...(Array.isArray(x.posts) ? { posts: x.posts.slice(0, 60).filter(id => typeof id === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(id)) } : {}), ...(num(x.count) !== undefined ? { count: num(x.count) } : {}), ...(num(x.total) !== undefined ? { total: num(x.total) } : {}) };
  return null;
}

function message(x) {
  if (!record(x) || !['user', 'assistant', 'system'].includes(x.role) || typeof x.content !== 'string') throw Error('protocol');
  const parts = Array.isArray(x.parts) && x.parts.length <= 5000 ? x.parts.map(part).filter(Boolean) : null;
  return { id: str(x.id, 64), role: x.role, content: x.content.slice(0, 1000000), parts,
    status: ['complete', 'stopped', 'error'].includes(x.status) ? x.status : 'complete',
    runId: validRunId(x.runId) ? x.runId : null, durationMs: num(x.durationMs) ?? null, createdAt: str(x.createdAt, 40),
    ...(['run_interrupted', 'model_unavailable', 'local_model_missing', 'lmstudio_not_running', 'subscription_org_blocked', 'usage_limit', ...PROVIDER_CODES].includes(x.code) ? { code: x.code } : {}),
    ...(agentId(x.agentId) ? { agentId: x.agentId } : {}),
    ...(typeof x.model === 'string' && x.model.startsWith('provider:') && x.model.length <= 160 && savedModel(x.model) ? { model: x.model } : {}),
    ...(record(x.changes) && num(x.changes.files) ? { changes: { files: num(x.changes.files), undone: x.changes.undone === true, ...(Number.isSafeInteger(x.changes.added) && x.changes.added >= 0 && Number.isSafeInteger(x.changes.removed) && x.changes.removed >= 0 ? { added: x.changes.added, removed: x.changes.removed } : {}) } } : record(x.changes) && x.changes.unavailable === true ? { changes: { files: 0, undone: false, unavailable: true } } : {}) };
}

function project(x) {
  if (!record(x) || !uuid(x.id) || typeof x.name !== 'string') throw Error('protocol');
  return { id: x.id, name: x.name.slice(0, 80), slug: str(x.slug, 64), folder: typeof x.folder === 'string' ? x.folder.slice(0, 1024) : null, repoUrl: typeof x.repoUrl === 'string' ? x.repoUrl.slice(0, 300) : null,
    folders: Array.isArray(x.folders) ? x.folders.slice(0, 8).filter(f => record(f) && typeof f.path === 'string').map(f => ({ path: f.path.slice(0, 1024), write: f.write === true })) : [],
    description: typeof x.description === 'string' ? x.description.slice(0, 500) : '', departments: idList(x.departments) ? x.departments : [], readers: idList(x.readers) ? x.readers : [] };
}
const named = x => Array.isArray(x) ? x.slice(0, 500).filter(n => record(n) && typeof n.id === 'string' && n.id.length > 0 && n.id.length <= 128 && typeof n.name === 'string').map(n => ({ id: n.id, name: n.name.slice(0, 120) })) : [];
/** PROJECT-CHAT-01: a proposal for a folder (reviewed fields only). */
function proposal(x) {
  if (!record(x) || typeof x.folder !== 'string' || typeof x.name !== 'string') throw Error('protocol');
  const facts = record(x.facts) ? x.facts : {};
  return { folder: x.folder.slice(0, 1024), name: x.name.slice(0, 80), description: typeof x.description === 'string' ? x.description.slice(0, 500) : '',
    departments: named(x.departments), readers: named(x.readers), everyone: x.everyone === true,
    existing: record(x.existing) && uuid(x.existing.id) && typeof x.existing.name === 'string' ? { id: x.existing.id, name: x.existing.name.slice(0, 80) } : null,
    unknown: Array.isArray(x.unknown) ? x.unknown.filter(u => typeof u === 'string').slice(0, 20).map(u => u.slice(0, 80)) : [],
    kinds: Array.isArray(facts.kinds) ? facts.kinds.filter(k => typeof k === 'string').slice(0, 12).map(k => k.slice(0, 24)) : [] };
}

function replyRound(x) {
  if (!record(x) || !validRunId(x.id) || !validRunId(x.activeRunId) || !['active', 'paused', 'complete'].includes(x.state) || !Number.isInteger(x.total) || x.total < 1 || x.total > 20 || !Number.isInteger(x.remaining) || x.remaining < 0 || x.remaining > x.total) return {};
  const a = x.speaker;
  const speaker = record(a) && typeof a.id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(a.id) && typeof a.name === 'string' && a.name.length <= 200 && (a.department === null || typeof a.department === 'string' && a.department.length <= 200) ? { id: a.id, name: a.name, department: a.department } : undefined;
  return { replyRound: { id: x.id, state: x.state, activeRunId: x.activeRunId, total: x.total, remaining: x.remaining, ...(speaker ? { speaker } : {}) } };
}
const ERROR_CODES = { 503: ['stt_unavailable', 'checkpoint_unavailable'], 500: ['stt_failed'], 400: ['invalid_request', 'attendance_needs_scope', 'invalid_meeting', 'ambiguous_group_mentions', 'group_too_large', 'invalid_project', 'bad_path', 'no_folder', 'stt_invalid', 'invalid_variable', 'invalid_image'], 404: ['not_found'], 409: ['queued_turn_changed', 'conversation_busy', 'meeting_conflict', 'group_paused', 'run_id_reused', 'folder_fixed', 'run_ended'], 429: ['rate_limited', 'stt_busy'] };

/** A link on github.com only (repository, branch or compare page). */
const githubUrl = x => typeof x === 'string' && x.length <= 600 && /^https:\/\/github\.com\/[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}(\/[A-Za-z0-9._~%\/-]*(\.\.\.[A-Za-z0-9._~%\/-]+)?(\?expand=1)?)?$/.test(x);

/** Reviewed fields only. Throws on a malformed success body. */
export function conversationResponse(path, status, body) {
  if (approvalPath(path)) return approvalResponse(path, status, body);
  const p = conversationPath(path);
  if (!p) throw Error('protocol');
  if (status !== 200 && status !== 201 && status !== 202) {
    const code = record(body) ? body.code : undefined;
    if (!(ERROR_CODES[status] ?? []).includes(code)) return null;
    return { code, ...(code === 'conversation_busy' && validRunId(body.runId) ? { runId: body.runId } : {}) };
  }
  if (!record(body)) throw Error('protocol');
  if(p.kind==='folder-picker'){
    const valid=x=>typeof x==='string'&&x.length>0&&x.length<=4096&&!/[\x00-\x1f]/.test(x);
    if(!valid(body.path)||(body.parent!==null&&!valid(body.parent))||typeof body.selectable!=='boolean'||!Array.isArray(body.entries)||body.entries.length>500||typeof body.truncated!=='boolean')throw Error('protocol');
    return {path:body.path,parent:body.parent,selectable:body.selectable,truncated:body.truncated,entries:body.entries.map(e=>{if(!record(e)||!valid(e.name)||/[\\/]/.test(e.name)||!valid(e.path)||![body.path.replace(/[\\/]$/,'')+'/'+e.name,body.path.replace(/[\\/]$/,'')+'\\'+e.name].includes(e.path))throw Error('protocol');return {name:e.name,path:e.path};})};
  }
  if (p.kind === 'variables' || p.kind === 'variable') { if (!Array.isArray(body.variables)) throw Error('protocol'); return { variables: body.variables.filter(n => typeof n === 'string' && /^[A-Z_][A-Z0-9_]{0,63}$/.test(n)).slice(0, 32) }; }
  if (p.kind === 'project-propose') return { proposal: proposal(body.proposal) };
  if (p.kind === 'project-options') {
    const o = record(body.options) ? body.options : null;
    if (!o) throw Error('protocol');
    return { options: { departments: named(o.departments), agents: Array.isArray(o.agents) ? named(o.agents).map((a, i) => ({ ...a, departmentId: typeof o.agents[i]?.departmentId === 'string' ? o.agents[i].departmentId.slice(0, 128) : null, primary: o.agents[i]?.primary === true })) : [] } };
  }
  if (p.kind === 'projects' && status === 200) { if (!Array.isArray(body.projects)) throw Error('protocol'); return { projects: body.projects.slice(0, 500).map(project) }; }
  if (p.kind === 'projects' || (p.kind === 'project' && record(body.project))) return { project: project(body.project), ...(body.readersApplied === false ? { readersApplied: false } : {}) };
  if (p.kind === 'project') { if (body.ok !== true) throw Error('protocol'); return { ok: true }; }
  if (p.kind === 'project-pr') {
    return { pr: prView(body.pr), ...(body.unavailable === true ? { unavailable: true } : {}) };
  }
  if (p.kind === 'project-git') return { git: gitView(body.git) };
  const n = x => (Number.isSafeInteger(x) && x >= 0 ? x : null);
  if (p.kind === 'transcribe') return typeof body.text === 'string' ? { text: body.text.slice(0, 20_000), ms: n(body.ms) ?? 0 }
    : { available: body.available === true, missing: Array.isArray(body.missing) ? body.missing.filter(m => typeof m === 'string').slice(0, 5).map(m => m.slice(0, 40)) : [] };
  if (p.kind === 'project-changes'||p.kind === 'reply-changes') {
    if (!Array.isArray(body.changes)) throw Error('protocol');
    const statuses = ['modified', 'added', 'deleted', 'renamed', 'untracked'];
    return { branch: typeof body.branch === 'string' ? body.branch.slice(0, 200) : null, truncated: body.truncated === true, notGit: body.notGit === true,
      changes: body.changes.slice(0, 1000).filter(c => record(c) && typeof c.path === 'string' && statuses.includes(c.status))
        .map(c => ({ path: c.path.slice(0, 1024), status: c.status, added: n(c.added), removed: n(c.removed), ...(typeof c.from === 'string' ? { from: c.from.slice(0, 1024) } : {}) })) };
  }
  if (p.kind === 'project-diff'||p.kind === 'reply-diff') return { path: str(body.path, 1024), diff: typeof body.diff === 'string' ? body.diff.slice(0, 400_000) : '', truncated: body.truncated === true, binary: body.binary === true, hidden: body.hidden === true };
  if (p.kind === 'project-tree') {
    if (!Array.isArray(body.entries)) throw Error('protocol');
    return { path: str(body.path, 1024), truncated: body.truncated === true,
      entries: body.entries.slice(0, 1000).filter(e => record(e) && typeof e.name === 'string' && e.name && !e.name.includes('/') && (e.kind === 'dir' || e.kind === 'file')).map(e => ({ name: e.name.slice(0, 255), kind: e.kind, size: n(e.size) })) };
  }
  // CHAT-CONTENT-01: a PDF's pages as text for the viewer (bounded), or why it cannot be shown.
  if (p.kind === 'project-pdf') return typeof body.reason === 'string' ? { path: str(body.path, 1024), reason: str(body.reason, 40) }
    : { path: str(body.path, 1024), pageCount: n(body.pageCount) ?? 0, pages: (Array.isArray(body.pages) ? body.pages : []).slice(0, 200).filter(x => record(x) && Number.isInteger(x.page) && typeof x.text === 'string').map(x => ({ page: x.page, text: x.text.slice(0, 20_000) })) };
  if (p.kind === 'project-office') {
    if (typeof body.reason === 'string') return { path: str(body.path, 1024), reason: str(body.reason, 40) };
    const safeName = x => typeof x === 'string' && x.length <= 1024 && !/[\\\x00-\x1f:#?%]/.test(x) && !x.startsWith('/') && x.split('/').every(p => p && p !== '..' && p !== '.');
    if (!['docx', 'xlsx', 'pptx'].includes(body.kind) || !Array.isArray(body.parts) || body.parts.length > 128 || !Array.isArray(body.images) || body.images.length > 32) throw Error('protocol');
    let bytes = 0;
    const parts = body.parts.map(x => {
      if (!record(x) || !safeName(x.name) || typeof x.text !== 'string' || x.text.length > 2 * 1024 * 1024 || /<!\s*(?:DOCTYPE|ENTITY)/i.test(x.text)) throw Error('protocol');
      bytes += new TextEncoder().encode(x.text).length; return { name: x.name, text: x.text };
    });
    if (bytes > 2 * 1024 * 1024) throw Error('protocol');
    let imageChars = 0;
    const images = body.images.map(x => {
      if (!record(x) || !safeName(x.name) || !['image/png','image/jpeg','image/gif','image/webp'].includes(x.mime) || typeof x.base64 !== 'string' || x.base64.length > 699052 || !/^[A-Za-z0-9+/]*={0,2}$/.test(x.base64)) throw Error('protocol');
      imageChars += x.base64.length; return { name: x.name, mime: x.mime, base64: x.base64 };
    });
    if (imageChars > 1398200) throw Error('protocol');
    return { path: str(body.path, 1024), kind: body.kind, parts, images, truncated: body.truncated === true };
  }
  if (p.kind === 'project-media') {
    if (typeof body.reason === 'string') return { path: str(body.path, 1024), size: 0, reason: str(body.reason, 40) };
    const types = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/svg+xml', 'video/mp4', 'video/webm', 'audio/mpeg', 'audio/wav', 'audio/mp4'];
    if (!types.includes(body.mime) || typeof body.base64 !== 'string' || body.base64.length > 44_739_244 || !/^[A-Za-z0-9+/]*={0,2}$/.test(body.base64)) throw Error('protocol');
    return { path: str(body.path, 1024), size: n(body.size) ?? 0, mime: body.mime, base64: body.base64 };
  }
  if (p.kind === 'project-file') return { path: str(body.path, 1024), text: typeof body.text === 'string' ? body.text.slice(0, 524_288) : null, size: n(body.size) ?? 0, binary: body.binary === true, hidden: body.hidden === true, truncated: body.truncated === true };
  if (p.kind === 'list' && status === 200) {
    if (!Array.isArray(body.conversations) || body.conversations.length > 1000) throw Error('protocol');
    return { conversations: body.conversations.map(conversation) };
  }
  if (p.kind === 'list' || (p.kind === 'one' && record(body.conversation))) return { conversation: conversation(body.conversation) };
  if (p.kind === 'one') { if (body.ok !== true) throw Error('protocol'); return { ok: true }; }
  if (p.kind === 'messages') {
    if (!Array.isArray(body.messages) || body.messages.length > 20000) throw Error('protocol');
    return { ...replyRound(body.replyRound), conversation: conversation(body.conversation), messages: body.messages.map(message), activeRunId: validRunId(body.activeRunId) ? body.activeRunId : null, ...(body.hasMore === true ? { hasMore: true } : {}) };
  }
  if (p.kind === 'runs') {
    if (!validRunId(body.runId)) throw Error('protocol');
    return { ...(body.completed === true && record(body.assistantMessage) && body.assistantMessage.role === 'assistant' && body.assistantMessage.runId === body.runId ? { completed: true, assistantMessage: message(body.assistantMessage) } : {}), ...replyRound(body.replyRound), runId: body.runId, ...(body.replayed === true ? { replayed: true } : {}), ...(record(body.userMessage) ? { userMessage: message(body.userMessage) } : {}) };
  }
  if (p.kind === 'chat-editor-directory') { if (!folderOk(body.folder) || !/^(?:\/|[A-Za-z]:[\/\\]|\\\\)/.test(body.folder)) throw Error('protocol'); return { folder: body.folder }; }
  if (p.kind === 'usage-all') {
    const row = u => ({ tokensIn: num(u.tokensIn) ?? 0, tokensOut: num(u.tokensOut) ?? 0, tokensCached: num(u.tokensCached) ?? null, exactReplies: num(u.exactReplies) ?? 0, replies: num(u.replies) ?? 0, ...(num(u.others) ? { others: num(u.others) } : {}) });
    const list = x => (Array.isArray(x) ? x : []).slice(0, 200).filter(record);
    return { days: num(body.days) ?? 0, models: list(body.models).map(u => ({ model: str(u.model, 120), ...row(u) })), projects: list(body.projects).map(u => ({ id: typeof u.id === 'string' ? u.id.slice(0, 120) : null, name: typeof u.name === 'string' ? u.name.slice(0, 200) : null, ...row(u) })) };
  }
  if (p.kind === 'chat-usage') return { usage: (Array.isArray(body.usage) ? body.usage : []).slice(0, 50).filter(record).map(u => ({ model: str(u.model, 120), tokensIn: num(u.tokensIn) ?? 0, tokensOut: num(u.tokensOut) ?? 0, tokensCached: num(u.tokensCached) ?? null, exactReplies: num(u.exactReplies) ?? 0, replies: num(u.replies) ?? 0 })) };
  if (p.kind === 'chat-tasks') return chatTasksView(body);
  if (p.kind === 'chat-branches') return chatBranchesView(body);
  if (p.kind === 'chat-team') return { team: (Array.isArray(body.team) ? body.team : []).slice(0, 20).filter(record).map(t => ({ agentId: str(t.agentId, 128), agentName: str(t.agentName, 80), model: str(t.model, 120), status: ['started', 'answered', 'waiting_approval', 'failed'].includes(t.status) ? t.status : 'failed', at: str(t.at, 40) })),
    steps: (Array.isArray(body.steps) ? body.steps : []).slice(0, 20).filter(x => record(x) && typeof x.agentId === 'string' && typeof x.tool === 'string' && /^[A-Za-z0-9_.:-]{1,80}$/.test(x.tool)).map(x => ({ agentId: str(x.agentId, 128), tool: x.tool, at: str(x.at, 40) })),
    apps: (Array.isArray(body.apps) ? body.apps : []).slice(0, 20).filter(a => record(a) && typeof a.id === 'string' && /^[a-f0-9]{32}$/.test(a.id)).map(a => ({ id: a.id, app: str(a.app, 60), agentName: typeof a.agentName === 'string' ? str(a.agentName, 80) : null, about: str(a.about, 120), startedAt: str(a.startedAt, 40) })) };
  if (p.kind === 'app-stop') { if (body.ok !== true) throw Error('protocol'); return { ok: true }; }
  if (p.kind === 'chat-stop') return { ok: body.ok === true, stopped: num(body.stopped) ?? 0 };
  if (p.kind === 'chat-schedule') return body.ok === true ? { ok: true } : { schedule: scheduleView(body.schedule) };
  if (p.kind === 'panel') { const v = record(body.panel) ? body.panel : {}; return { panel: { order: partList(v.order) ? v.order : PANEL_PARTS, folded: partList(v.folded) ? v.folded : [], hidden: partList(v.hidden) ? v.hidden : [], diff: v.diff === 'split' ? 'split' : 'unified' } }; }
  if (p.kind === 'voice-parts') { if (!Number.isInteger(body.received)) throw Error('protocol'); return { received: body.received }; }
  if (p.kind === 'voices') { const v = record(body.voice) ? body.voice : {}; if (typeof v.id !== 'string' || !VOICE_ID.test(v.id) || !VOICE_TYPES.includes(v.type)) throw Error('protocol'); return { voice: { id: v.id, type: v.type, seconds: num(v.seconds) ?? 0, from: v.from === 'agent' ? 'agent' : 'owner' }, text: typeof body.text === 'string' ? body.text.slice(0, MAX_MESSAGE) : null, ...(typeof body.messageId === 'string' && uuid(body.messageId) ? { messageId: body.messageId } : {}), ...(typeof body.sttError === 'string' && /^stt_[a-z_]{1,30}$/.test(body.sttError) ? { sttError: body.sttError } : {}) }; }
  if (p.kind === 'voice') { const v = record(body.voice) ? body.voice : {}; if (typeof v.id !== 'string' || !VOICE_ID.test(v.id) || !VOICE_TYPES.includes(v.type) || typeof v.data !== 'string' || v.data.length > MAX_VOICE_CHARS || !/^[A-Za-z0-9+/]+={0,2}$/.test(v.data)) throw Error('protocol'); return { voice: { id: v.id, type: v.type, seconds: num(v.seconds) ?? 0, from: v.from === 'agent' ? 'agent' : 'owner', data: v.data } }; }
  if (p.kind === 'images') { const v = record(body.image) ? body.image : {}; if (typeof v.id !== 'string' || !IMAGE_ID.test(v.id) || !IMAGE_TYPES.includes(v.type)) throw Error('protocol'); return { image: { id: v.id, type: v.type, name: str(v.name, 120), size: num(v.size) ?? 0 } }; }
  if (p.kind === 'image') { const v = record(body.image) ? body.image : {}; if (typeof v.id !== 'string' || !IMAGE_ID.test(v.id) || !IMAGE_TYPES.includes(v.type) || typeof v.data !== 'string' || v.data.length > MAX_IMAGE_CHARS || !/^[A-Za-z0-9+/]+={0,2}$/.test(v.data)) throw Error('protocol'); return { image: { id: v.id, type: v.type, name: str(v.name, 120), data: v.data } }; }
  if (p.kind === 'chat-settings') return { settings: { notifyDone: !(record(body.settings) && body.settings.notifyDone === false) } };
  if (p.kind === 'last') return { last: uuid(body.last) ? body.last : null };
  if (p.kind === 'sidebar') {
    const v = record(body.sidebar) ? body.sidebar : {};
    return { sidebar: { order: sectionList(v.order) ? v.order : SIDEBAR_SECTIONS, hidden: sectionList(v.hidden) ? v.hidden : ['running', 'archived'], folded: folderList(v.folded) ? v.folded : [] } };
  }
  if (p.kind === 'steer') { if (body.ok !== true) throw Error('protocol'); return { ok: true }; }
  if (p.kind === 'stop') return { ok: body.ok === true, status: ['stopping', 'complete', 'stopped', 'error'].includes(body.status) ? body.status : 'stopping' };
  throw Error('protocol');
}

/** One run event, reduced to the reviewed fields; undefined for kinds the UI does not show. */
export function projectRunEvent(x) {
  const e = projectEvent(x);
  return e && num(x.at) !== undefined ? { ...e, at: num(x.at) } : e;
}
/** Typed reasons a run may end with (CHAT-PRO-02 G: LM Studio not running). */
const END_CODES = ['model_unavailable', 'local_model_missing', 'lmstudio_not_running', 'subscription_org_blocked', 'usage_limit', ...PROVIDER_CODES];
/** Notices a running turn may show (CHAT-BUILD-01); never part of the answer. */
const NOTICE_CODES = ['rate_limited', 'claude_key_missing', 'local_model_slow', 'injection', 'summarized', 'plan_limit', 'images_not_seen', 'not_signed_in', 'run_stopped'];
function projectEvent(x) {
  if (!record(x) || !Number.isSafeInteger(x.seq) || x.seq < 1) throw Error('protocol');
  const seq = x.seq;
  if (x.type === 'text' || x.type === 'reasoning') return { seq, type: x.type, content: str(x.content, RUN_FRAME_BYTES) };
  if (x.type === 'tool_start' && Array.isArray(x.tools) && x.tools.length <= 64) {
    return { seq, type: 'tool_start', step: num(x.step) ?? 0, tools: x.tools.map(t => ({ id: str(t?.id, 128), name: str(t?.name, 128), input: str(t?.input, 8000) })) };
  }
  if (x.type === 'tool_result' && Array.isArray(x.results) && x.results.length <= 64) {
    return { seq, type: 'tool_result', step: num(x.step) ?? 0, results: x.results.map(r => ({ id: str(r?.id, 128), name: str(r?.name, 128), output: str(r?.output, 12000), isError: r?.isError === true, ...(num(r?.ms) !== undefined ? { ms: num(r.ms) } : {}), ...(typeof r?.approvalId === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(r.approvalId) ? { approvalId: r.approvalId } : {}) })) };
  }
  if (x.type === 'notice' && NOTICE_CODES.includes(x.code)) {
    return { seq, type: 'notice', code: x.code, ...(num(x.waitSec) !== undefined ? { waitSec: num(x.waitSec) } : {}), ...(typeof x.model === 'string' ? { model: str(x.model, 100) } : {}), ...(typeof x.text === 'string' ? { text: str(x.text, x.code === 'summarized' ? 2400 : 300) } : {}) };
  }
  if (x.type === 'steer') return { seq, type: 'steer', content: str(x.content, 4000), step: num(x.step) ?? 0 };
  // AVATAR-MAKE-01: pictures the agent shows in its reply (saved with the chat, read from the chat).
  if (x.type === 'images' && Array.isArray(x.images) && x.images.length <= REPLY_IMAGES) return { seq, type: 'images', images: x.images.filter(i => record(i) && typeof i.id === 'string' && IMAGE_ID.test(i.id) && IMAGE_TYPES.includes(i.type)).map(i => ({ id: i.id, type: i.type, name: str(i.name, 120) })) };
  if (x.type === 'end' && ['complete', 'stopped', 'error'].includes(x.status)) {
    // Steer now: up to 5 messages the run never took (they wait as the next message).
    const unused = Array.isArray(x.unusedSteers) ? x.unusedSteers.filter(t => typeof t === 'string' && t.trim()).slice(0, 5).map(t => t.slice(0, 4000)) : [];
    return { seq, type: 'end', status: x.status, ms: num(x.ms) ?? 0, ...(END_CODES.includes(x.code) ? { code: x.code } : {}), ...(unused.length ? { unusedSteers: unused } : {}) };
  }
  return undefined;
}

/** CHAT-LIVE-01: the live steps and plan a preview may carry (shape-checked, short; never stored). */
export function previewWork(raw) {
  const out = {};
  if (Array.isArray(raw.steps)) {
    const steps = raw.steps.slice(-12).filter(x => x && typeof x === 'object' && typeof x.name === 'string' && x.name)
      .map(x => ({ name: x.name.slice(0, 64), input: str(x.input, 300), done: x.done === true, failed: x.failed === true, ...(num(x.ms) !== undefined ? { ms: num(x.ms) } : {}) }));
    if (steps.length) out.steps = steps;
  }
  if (Array.isArray(raw.plan)) {
    const plan = raw.plan.slice(0, 20).filter(x => x && typeof x === 'object' && typeof x.title === 'string' && x.title.trim())
      .map(x => ({ title: x.title.trim().slice(0, 120), status: ['pending', 'active', 'done', 'skipped'].includes(x.status) ? x.status : 'pending', ...(Number.isInteger(x.parent) && x.parent > 0 && x.parent <= 20 ? { parent: x.parent } : {}) }));
    if (plan.length) out.plan = plan;
  }
  return out;
}

/** Incremental parser for a run's SSE stream: numbered frames in order, comments ignored. */
export class RunEventParser {
  constructor(after = 0) { this.last = after; this.decoder = new TextDecoder('utf-8', { fatal: true }); this.line = ''; this.data = []; this.size = 0; this.cr = false; this.ended = false; }
  push(bytes) { return this.consume(this.decoder.decode(bytes, { stream: true })); }
  consume(chunk) {
    const out = [];
    for (const ch of chunk) {
      if (this.cr) { this.cr = false; if (ch === '\n') continue; }
      if (ch === '\r' || ch === '\n') {
        if (this.line === '') {
          if (this.data.length) {
            const raw = JSON.parse(this.data.join('\n'));
            this.data = []; this.size = 0;
            // CHAT-BUILD-01 stage 5: the live preview has no number; it never moves the resume point.
            if (raw && raw.type === 'preview' && (raw.seq === undefined || raw.seq === 0)) { if (!this.ended) out.push({ seq: 0, type: 'preview', content: str(raw.content, RUN_FRAME_BYTES), ...(typeof raw.tool === 'string' ? { tool: raw.tool.slice(0, 128) } : {}), ...(Number.isSafeInteger(raw.waitSec) && raw.waitSec >= 0 && raw.waitSec <= 600 ? { waitSec: raw.waitSec } : {}), ...previewWork(raw) }); }
            const frame = raw && raw.type === 'preview' && (raw.seq === undefined || raw.seq === 0) ? undefined : projectRunEvent(raw);
            if (frame && frame.seq > this.last) {
              if (this.ended) throw Error('protocol');
              this.last = frame.seq; if (frame.type === 'end') this.ended = true; out.push(frame);
            }
          }
        } else if (this.line.startsWith('data:')) this.data.push(this.line.slice(5).replace(/^ /, ''));
        this.line = ''; this.cr = ch === '\r';
      } else {
        this.line += ch;
        if (++this.size > RUN_FRAME_BYTES) throw Error('limit');
      }
    }
    return out;
  }
  finish() { this.consume(this.decoder.decode()); }
}
