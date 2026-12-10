// Wire contract for Settings › Security › Status (QSL-01 Q11), shared by the browser client
// (session.ts) and the local bridge (application-server.cjs). Owner only on the server; read only.
// Only the page's own two requests pass, and only the keys the page shows come back.

const record = x => typeof x === 'object' && x !== null && !Array.isArray(x);
const GET = /^\/api\/security\/status(\?details=1)?$/;
const CHECK = /^\/api\/security\/status\/check(\?details=1)?$/;
export function securityStatusRoute(path) { return typeof path === 'string' && (path === '/api/security/status' || path.startsWith('/api/security/status?') || path.startsWith('/api/security/status/')); }
export function allowedSecurityStatus(method, path, body) {
  const empty = body === undefined || (record(body) && !Object.keys(body).length);
  if (method === 'GET') return GET.test(path) && empty;
  if (method === 'POST') return CHECK.test(path) && empty;
  return false;
}
const STATES = new Set(['protected', 'needs_you', 'off', 'weaker', 'not_yet', 'failed']);
const text = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
/** Only the summary, the time of the last check and plain rows pass back; errors keep a short message. */
export function securityStatusResponse(path, status, body) {
  const b = record(body) ? body : {};
  if (status !== 200) return { error: text(b.error, 300) || 'unavailable', code: typeof b.code === 'string' ? b.code : 'unavailable' };
  const items = (Array.isArray(b.items) ? b.items : []).slice(0, 20).filter(i => record(i) && typeof i.id === 'string' && STATES.has(i.state)).map(i => ({
    id: text(i.id, 20), state: i.state, words: text(i.words, 300),
    ...(typeof i.open === 'string' ? { open: text(i.open, 30) } : {}),
    ...(Array.isArray(i.details) ? { details: i.details.slice(0, 8).filter(d => Array.isArray(d) && d.length === 2).map(([a, c]) => [text(a, 60), text(c, 200)]) } : {}),
  }));
  return { summary: ['protected', 'needs_you', 'failed'].includes(b.summary) ? b.summary : 'protected', checkedAt: typeof b.checkedAt === 'string' ? b.checkedAt : null, items };
}
