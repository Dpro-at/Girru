// Wire contract for Chat › Bot (BOT-CHAT-01), shared by the browser client (session.ts) and the
// local bridge (application-server.cjs). Owner only on the server. Only the list and one pin/hide
// change pass, and only the fields the list shows come back.

const record = x => typeof x === 'object' && x !== null && !Array.isArray(x);
const LIST = '/api/chat/agents';
const PREFS = '/api/chat/agents/prefs';
const ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,119}$/;
const MARKS = new Set(['main', 'head', 'member']);
export function botChatRoute(path) { return path === LIST || path === PREFS; }
export function allowedBotChat(method, path, body) {
  if (method === 'GET') return path === LIST && (body === undefined || (record(body) && !Object.keys(body).length));
  if (method !== 'PUT' || path !== PREFS || !record(body)) return false;
  const keys = Object.keys(body);
  return keys.every(k => ['agentId', 'pinned', 'hidden'].includes(k)) && typeof body.agentId === 'string' && ID.test(body.agentId)
    && ('pinned' in body || 'hidden' in body) && (!('pinned' in body) || typeof body.pinned === 'boolean') && (!('hidden' in body) || typeof body.hidden === 'boolean');
}
const text = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
const ids = l => (Array.isArray(l) ? l.filter(i => typeof i === 'string' && ID.test(i)).slice(0, 500) : []);
function agent(a) {
  if (!record(a) || typeof a.id !== 'string' || !ID.test(a.id)) return null;
  const c = record(a.chat) && typeof a.chat.id === 'string' ? a.chat : null;
  return {
    id: a.id, name: text(a.name, 120) || a.id, department: typeof a.department === 'string' ? text(a.department, 80) : null,
    departmentId: typeof a.departmentId === 'string' ? text(a.departmentId, 120) : null, mark: MARKS.has(a.mark) ? a.mark : 'member',
    pinned: a.pinned === true, hidden: a.hidden === true,
    chat: c ? { id: text(c.id, 80), preview: text(c.preview, 300), updatedAt: text(c.updatedAt, 40), ...(c.running === true ? { running: true } : {}),
      ...(Number.isSafeInteger(c.waiting) && c.waiting > 0 ? { waiting: Math.min(c.waiting, 999) } : {}) } : null,
  };
}
export function botChatResponse(path, status, body) {
  const b = record(body) ? body : {};
  if (status !== 200) return { error: text(b.error, 300) || 'unavailable', code: typeof b.code === 'string' ? text(b.code, 60) : 'unavailable' };
  if (path === PREFS) return { prefs: { pinned: ids(b.prefs?.pinned), hidden: ids(b.prefs?.hidden) } };
  return {
    agents: (Array.isArray(b.agents) ? b.agents : []).slice(0, 1000).map(agent).filter(Boolean),
    departments: (Array.isArray(b.departments) ? b.departments : []).slice(0, 200).filter(d => record(d) && typeof d.id === 'string').map(d => ({ id: text(d.id, 120), name: text(d.name, 80), headId: typeof d.headId === 'string' ? text(d.headId, 120) : null })),
  };
}
