// SESSION-TASK-LINK-01 wire contract (board 09): a conversation of a coding app outside Girru linked to a task.
// Shared by the browser client (session.ts) and the local bridge (application-server.cjs). Owner only.
//
//   GET  /api/session-links/tasks                          { tasks }   the owner's open tasks
//   GET  /api/session-links/sessions/:id                   { rev, task | null }
//   PUT  /api/session-links/sessions/:id                   { task: { boardId, cardId } | null, rev } -> { rev, task | null }
//   GET  /api/session-links/cards/:boardId/:cardId         { sessions }
//   POST /api/session-links/cards/:boardId/:cardId/unlink  { sessionId, rev } -> { rev }
const ROOT = '/api/session-links';
const SESSION = /^[0-9a-f]{32}$/, ID = /^[A-Za-z0-9_-]{1,64}$/, REV = /^[0-9a-f-]{36}$/;
const SOURCES = ['claude-code', 'codex', 'gemini-cli', 'antigravity'], STATES = ['found', 'missing', 'unknown', 'elsewhere'];
const CODES = ['invalid_input', 'not_found', 'not_loopback', 'task_closed', 'link_changed'];
const record = x => !!x && typeof x === 'object' && !Array.isArray(x);
const exactly = (x, keys) => record(x) && Object.keys(x).length === keys.length && keys.every(k => k in x);
const text = (x, max) => (typeof x === 'string' ? x.slice(0, max) : '');
const textOrNull = (x, max) => (typeof x === 'string' && x ? x.slice(0, max) : null);
const match = (x, re) => typeof x === 'string' && re.test(x);
const fail = () => { throw Error('protocol'); };

export const LINK_TASKS_PATH = `${ROOT}/tasks`;
export const sessionLinkPath = id => `${ROOT}/sessions/${id}`;
export const cardSessionsPath = (boardId, cardId) => `${ROOT}/cards/${boardId}/${cardId}`;
export const cardUnlinkPath = (boardId, cardId) => `${cardSessionsPath(boardId, cardId)}/unlink`;

function pathOf(path) {
  if (typeof path !== 'string' || !path.startsWith(`${ROOT}/`)) return null;
  const [kind, a, b, c, ...rest] = path.slice(ROOT.length + 1).split('/');
  if (rest.length) return null;
  if (kind === 'tasks' && a === undefined) return 'tasks';
  if (kind === 'sessions' && match(a, SESSION) && b === undefined) return 'session';
  if (kind === 'cards' && match(a, ID) && match(b, ID)) return c === undefined ? 'card' : c === 'unlink' ? 'unlink' : null;
  return null;
}
export const sessionLinksRoute = path => pathOf(path) !== null;
export function allowedSessionLinks(method, path, body) {
  const kind = pathOf(path);
  if (method === 'GET') return body === undefined && (kind === 'tasks' || kind === 'session' || kind === 'card');
  if (method === 'PUT') return kind === 'session' && exactly(body, ['task', 'rev']) && (body.rev === null || match(body.rev, REV)) && (body.task === null || (exactly(body.task, ['boardId', 'cardId']) && match(body.task.boardId, ID) && match(body.task.cardId, ID)));
  return method === 'POST' && kind === 'unlink' && exactly(body, ['sessionId', 'rev']) && match(body.sessionId, SESSION) && match(body.rev, REV);
}

function task(t) {
  if (!record(t) || !match(t.boardId, ID) || !match(t.cardId, ID)) return fail();
  return { boardId: t.boardId, cardId: t.cardId, no: match(t.no, /^T-\d{1,9}$/) ? t.no : null, title: text(t.title, 300), state: text(t.state, 80), projectId: textOrNull(t.projectId, 128), projectName: textOrNull(t.projectName, 200), closed: t.closed === true };
}
/** Reviewed fields only (stable when applied twice). */
export function sessionLinksResponse(path, status, body) {
  const kind = pathOf(path) ?? fail();
  if (status !== 200) return { code: record(body) && CODES.includes(body.code) ? body.code : 'unavailable' };
  if (!record(body)) return fail();
  if (kind === 'tasks') return { tasks: Array.isArray(body.tasks) ? body.tasks.slice(0, 1000).map(task) : fail() };
  if (kind === 'card') return { sessions: Array.isArray(body.sessions) ? body.sessions.slice(0, 50).map(s => (record(s) && match(s.id, SESSION) && SOURCES.includes(s.source) && STATES.includes(s.state) && match(s.rev, REV)
    ? { id: s.id, source: s.source, title: text(s.title, 200), state: s.state, updatedAt: textOrNull(s.updatedAt, 40), rev: s.rev } : fail())) : fail() };
  if (kind === 'unlink') return match(body.rev, REV) ? { rev: body.rev } : fail();
  return body.rev === null || match(body.rev, REV) ? { rev: body.rev, task: body.task === null ? null : task(body.task) } : fail();
}
