// Wire contract for the one notification system (NOTIFY-01), shared by the browser client
// (session.ts) and the local bridge (application-server.cjs). The page reads cards through a
// long poll (each wait under the bridge's 10 s limit), answers them, marks them read, and keeps
// the person's card settings. Senders other than Girru's own pages use MCP or the app SDK.

export const NOTICE_BASE = '/api/notifications';
export const NOTICE_KINDS = ['info', 'needs-you', 'question', 'progress', 'rich', 'pointer'];
export const NOTICE_PRIORITIES = ['normal', 'high', 'security'];
export const NOTICE_STATES = ['open', 'answered', 'expired', 'withdrawn'];
export const CARD_POSITIONS = ['top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right'];

const record = x => typeof x === 'object' && x !== null && !Array.isArray(x);
const ID = /^[A-Za-z0-9_.:-]{1,64}$/;
const NOTICE_ID = /^[A-Za-z0-9-]{1,64}$/;
const str = (v, max) => typeof v === 'string' && v.length <= max;
const text = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const only = (x, keys) => record(x) && Object.keys(x).every(k => keys.includes(k));

export function noticeFeedPath(after, wait) { return `${NOTICE_BASE}/feed?after=${Math.max(0, Math.floor(Number(after) || 0))}${wait ? '&wait=1' : ''}`; }
export const NOTICE_LIST_PATH = `${NOTICE_BASE}?limit=100`;
export const NOTICE_SETTINGS_PATH = `${NOTICE_BASE}/settings`;
export const NOTICE_CARDS_PATH = `${NOTICE_BASE}/cards`;
export const NOTICE_READ_ALL_PATH = `${NOTICE_BASE}/read-all`;

const FEED = /^\/api\/notifications\/feed\?after=\d{1,16}(&wait=1)?$/;
const ONE = /^\/api\/notifications\/([A-Za-z0-9-]{1,64})$/;
const ANSWER = /^\/api\/notifications\/([A-Za-z0-9-]{1,64})\/answer$/;

export function noticeRoute(path) {
  return typeof path === 'string' && (FEED.test(path) || path === NOTICE_LIST_PATH || path === NOTICE_SETTINGS_PATH || path === NOTICE_CARDS_PATH || path === NOTICE_READ_ALL_PATH || ANSWER.test(path) || (ONE.test(path) && !['feed', 'settings', 'cards', 'read-all', 'schedules'].includes(path.split('/').pop())));
}

/** A settings change the server accepts: card place, do not disturb, sound, muted senders, Touch ID step. */
export function noticeSettingsChangeOk(x) {
  if (!only(x, ['cardPosition', 'dndUntil', 'dndEnabled', 'dndStart', 'dndEnd', 'channelSound', 'mutedSources', 'touchIdJoin']) || !Object.keys(x).length) return false;
  if ('cardPosition' in x && !CARD_POSITIONS.includes(x.cardPosition)) return false;
  if ('dndUntil' in x && !(x.dndUntil === null || (str(x.dndUntil, 40) && !Number.isNaN(Date.parse(x.dndUntil))))) return false;
  for (const k of ['dndEnabled', 'channelSound', 'touchIdJoin']) if (k in x && typeof x[k] !== 'boolean') return false;
  for (const k of ['dndStart', 'dndEnd']) if (k in x && !(typeof x[k] === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(x[k]))) return false;
  if ('mutedSources' in x && !(Array.isArray(x.mutedSources) && x.mutedSources.length <= 200 && x.mutedSources.every(s => typeof s === 'string' && /^[A-Za-z0-9_.:-]{1,140}$/.test(s)))) return false;
  return true;
}

function answerOk(x) {
  if (!record(x) || Object.keys(x).length !== 1) return false;
  if ('actionId' in x || 'choiceId' in x) return ID.test(String(x.actionId ?? x.choiceId)) && typeof (x.actionId ?? x.choiceId) === 'string';
  return 'text' in x && text(x.text, 500);
}

/** A card one of Girru's own pages sends (source system:<place>). */
function pageCardOk(x) {
  if (!only(x, ['source', 'kind', 'priority', 'title', 'body', 'groupKey', 'payload'])) return false;
  if (x.source !== undefined && !/^system(:[a-z][a-z0-9-]{0,40})?$/.test(String(x.source))) return false;
  if (x.kind !== undefined && !NOTICE_KINDS.includes(x.kind)) return false;
  if (x.priority !== undefined && !NOTICE_PRIORITIES.includes(x.priority)) return false;
  if (!text(x.title, 120) || (x.body !== undefined && !str(x.body, 300))) return false;
  if (x.groupKey !== undefined && !ID.test(String(x.groupKey))) return false;
  if (x.payload !== undefined && !record(x.payload)) return false;
  try { if (JSON.stringify(x).length > 40000) return false; } catch { return false; }
  return true;
}

export function allowedNotice(method, path, body) {
  if (!noticeRoute(path)) return false;
  if (FEED.test(path) || path === NOTICE_LIST_PATH) return method === 'GET' && body === undefined;
  if (path === NOTICE_SETTINGS_PATH) return (method === 'GET' && body === undefined) || (method === 'PUT' && noticeSettingsChangeOk(body));
  if (path === NOTICE_CARDS_PATH) return method === 'POST' && pageCardOk(body);
  if (path === NOTICE_READ_ALL_PATH) return method === 'PATCH' && body === undefined;
  if (ANSWER.test(path)) return method === 'POST' && answerOk(body);
  if (ONE.test(path)) return (method === 'PATCH' && only(body, ['read']) && typeof body.read === 'boolean') || (method === 'DELETE' && body === undefined);
  return false;
}

function cleanAction(a) { return record(a) && ID.test(String(a.id)) && text(a.label, 24) ? { id: a.id, label: a.label, style: ['primary', 'danger'].includes(a.style) ? a.style : 'normal' } : null; }

/** Only the card fields the page draws pass back; anything odd makes the card an info card. */
export function cleanNoticeRow(n) {
  if (!record(n) || !NOTICE_ID.test(String(n.id)) || typeof n.title !== 'string') return null;
  const p = record(n.payload) ? n.payload : {};
  const payload = {};
  if (Array.isArray(p.actions)) { const list = p.actions.slice(0, 3).map(cleanAction).filter(Boolean); if (list.length) payload.actions = list; }
  if (record(p.question)) {
    const q = {};
    if (Array.isArray(p.question.choices)) q.choices = p.question.choices.slice(0, 6).filter(c => record(c) && ID.test(String(c.id)) && text(c.label, 40)).map(c => ({ id: c.id, label: c.label }));
    if (record(p.question.text)) q.text = { max: Math.min(500, Math.max(1, Number(p.question.text.max) || 500)), ...(str(p.question.text.placeholder, 80) ? { placeholder: p.question.text.placeholder } : {}) };
    if (q.choices?.length || q.text) payload.question = q;
  }
  if (record(p.progress) && (p.progress.value === null || (typeof p.progress.value === 'number' && p.progress.value >= 0 && p.progress.value <= 1))) payload.progress = { value: p.progress.value, ...(str(p.progress.label, 80) ? { label: p.progress.label } : {}) };
  if (record(p.display)) payload.display = p.display;
  if (typeof p.pointTo === 'string' && /^(footer|sidebar|toolbar):[a-z][a-z0-9-]{0,40}$/.test(p.pointTo)) payload.pointTo = p.pointTo;
  if (record(p.open) && /^[a-z][a-z0-9-]{0,40}$/.test(String(p.open.place))) payload.open = { place: p.open.place, ...(typeof p.open.id === 'string' && p.open.id.length <= 128 ? { id: p.open.id } : {}) };
  if (str(p.expiresAt, 40)) payload.expiresAt = p.expiresAt;
  const own = record(n.meta) && record(n.meta.account) && ['removed', 'silent', 'silent-signed-out'].includes(n.meta.account.kind) ? { account: { kind: n.meta.account.kind, label: String(n.meta.account.label ?? '').slice(0, 64) } } : null;
  const meta = own ?? (record(n.meta) && record(n.meta.join) ? { join: { deviceId: String(n.meta.join.deviceId ?? '').slice(0, 64), kind: n.meta.join.kind === 'joined' || n.meta.join.kind === 'added' ? n.meta.join.kind : 'add', label: String(n.meta.join.label ?? '').slice(0, 64), osFamily: typeof n.meta.join.osFamily === 'string' ? n.meta.join.osFamily.slice(0, 24) : null } } : null);
  const a = record(n.answer) ? n.answer : null;
  return {
    id: n.id,
    title: n.title.slice(0, 120),
    body: typeof n.body === 'string' ? n.body.slice(0, 300) : '',
    source: typeof n.source === 'string' ? n.source.slice(0, 140) : 'system',
    kind: NOTICE_KINDS.includes(n.kind) ? n.kind : 'info',
    priority: NOTICE_PRIORITIES.includes(n.priority) ? n.priority : 'normal',
    state: NOTICE_STATES.includes(n.state) ? n.state : 'open',
    type: typeof n.type === 'string' ? n.type.slice(0, 20) : 'info',
    isRead: n.isRead === true,
    groupKey: typeof n.groupKey === 'string' ? n.groupKey.slice(0, 64) : null,
    payload,
    meta,
    answer: a ? { ...(typeof a.actionId === 'string' ? { actionId: a.actionId } : {}), ...(typeof a.choiceId === 'string' ? { choiceId: a.choiceId } : {}), ...(typeof a.text === 'string' ? { text: a.text.slice(0, 500) } : {}), at: String(a.at ?? '') } : null,
    createdAt: typeof n.createdAt === 'string' ? n.createdAt : '',
    changedAt: Number.isFinite(Number(n.changedAt)) ? Number(n.changedAt) : 0,
  };
}

function cleanSettings(s) {
  const v = record(s) ? s : {};
  return {
    cardPosition: CARD_POSITIONS.includes(v.cardPosition) ? v.cardPosition : 'top-right',
    dndUntil: typeof v.dndUntil === 'string' ? v.dndUntil : null,
    dndEnabled: v.dndEnabled === true,
    dndStart: typeof v.dndStart === 'string' ? v.dndStart : '22:00',
    dndEnd: typeof v.dndEnd === 'string' ? v.dndEnd : '07:00',
    channelSound: v.channelSound !== false,
    mutedSources: Array.isArray(v.mutedSources) ? v.mutedSources.filter(x => typeof x === 'string').slice(0, 200) : [],
    touchIdJoin: v.touchIdJoin !== false,
  };
}

const list = x => (Array.isArray(x) ? x : []).slice(0, 200).map(cleanNoticeRow).filter(Boolean);

export function noticeResponse(status, body, path) {
  if (status < 200 || status >= 300) return { code: record(body) && typeof body.code === 'string' && /^[a-z_]{1,60}$/.test(body.code) ? body.code : 'unavailable' };
  const b = record(body) ? body : {};
  if (FEED.test(path)) return { notices: list(b.notices), cursor: Number.isFinite(Number(b.cursor)) ? Number(b.cursor) : 0 };
  if (path === NOTICE_LIST_PATH) return { notices: list(b.notifications), unreadCount: Number.isInteger(b.unreadCount) ? b.unreadCount : 0 };
  if (path === NOTICE_SETTINGS_PATH) return { settings: cleanSettings(b.settings) };
  if (path === NOTICE_READ_ALL_PATH) return { done: true };
  if (path === NOTICE_CARDS_PATH || ANSWER.test(path) || (ONE.test(path) && record(b.notice))) return { notice: cleanNoticeRow(b.notice) };
  return { done: true };
}
