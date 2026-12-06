// REPORT-01 wire contract: report a problem (boards RP1–RP3). Shared by the browser
// client (session.ts) and the local bridge (application-server.cjs). Requests are
// shape-checked here; answers are projected to the fields the window uses.
//
//   GET  /api/problem-reports/status | /mine | /draft
//   POST /api/problem-reports/link/start | /link/poll | /unlink   (no body)
//   POST /api/problem-reports/preview { what, page, version, system, errors[], log[], includeErrors, includeLog }
//   POST /api/problem-reports/send    { previewId, confirmed: true }
//   POST /api/problem-reports/draft   { what, page? }   DELETE /api/problem-reports/draft

const record = x => !!x && typeof x === 'object' && !Array.isArray(x);
const text = (x, max) => typeof x === 'string' && x.length <= max;
const texts = (x, n, max) => Array.isArray(x) && x.length <= n && x.every(v => text(v, max));
const only = (b, keys) => Object.keys(b).every(k => keys.includes(k));
const cut = (x, max) => (typeof x === 'string' ? x.slice(0, max) : '');
const login = x => (typeof x === 'string' && /^[A-Za-z0-9-]{1,39}$/.test(x) ? x : null);
const ghUrl = x => (typeof x === 'string' && /^https:\/\/github\.com\/[A-Za-z0-9._/-]{1,300}$/.test(x) ? x : null);
const rid = x => (typeof x === 'string' && /^R-\d{1,9}$/.test(x) ? x : null);

export const PROBLEM_REPORTS_PATH = '/api/problem-reports';
const BARE = ['/link/start', '/link/poll', '/unlink'];
export function problemReportRoute(path) { return typeof path === 'string' && path.startsWith(PROBLEM_REPORTS_PATH + '/'); }
export function allowedProblemReport(method, path, body) {
  if (!problemReportRoute(path)) return false;
  const p = path.slice(PROBLEM_REPORTS_PATH.length);
  if (method === 'GET') return ['/status', '/mine', '/draft'].includes(p) && body === undefined;
  if (method === 'DELETE') return p === '/draft' && body === undefined;
  if (method !== 'POST') return false;
  if (BARE.includes(p)) return body === undefined || (record(body) && !Object.keys(body).length);
  if (!record(body)) return false;
  if (p === '/preview') return only(body, ['what', 'page', 'version', 'system', 'errors', 'log', 'includeErrors', 'includeLog']) && text(body.what, 4000)
    && ['page', 'version', 'system'].every(k => body[k] === undefined || text(body[k], 200)) && (body.errors === undefined || texts(body.errors, 20, 1000))
    && (body.log === undefined || texts(body.log, 400, 400)) && ['includeErrors', 'includeLog'].every(k => body[k] === undefined || typeof body[k] === 'boolean');
  if (p === '/send') return only(body, ['previewId', 'confirmed']) && text(body.previewId, 64) && body.confirmed === true;
  if (p === '/draft') return only(body, ['what', 'page']) && text(body.what, 4000) && (body.page === undefined || text(body.page, 40));
  return false;
}
export function problemReportResponse(path, status, body) {
  const b = record(body) ? body : {};
  if (status >= 400) return { code: typeof b.code === 'string' && /^[a-z_]{1,40}$/.test(b.code) ? b.code : 'failed' };
  const linked = record(b.linked) && login(b.linked.login) ? { login: b.linked.login } : null;
  const p = path.slice(PROBLEM_REPORTS_PATH.length);
  if (p === '/status') return { ready: b.ready === true, repo: cut(b.repo, 141), linked };
  if (p === '/link/start') return { code: cut(b.code, 20), url: ghUrl(b.url) ?? '', expiresIn: Number(b.expiresIn) || 900, interval: Math.max(5, Number(b.interval) || 5) };
  if (p === '/link/poll') return ['waiting', 'stopped', 'linked'].includes(b.state) ? { state: b.state, ...(b.state === 'linked' ? { login: login(b.login) } : {}) } : { state: 'stopped' };
  if (p === '/unlink') return { linked: null };
  if (p === '/preview') return { previewId: cut(b.previewId, 64), repo: cut(b.repo, 141), title: cut(b.title, 200), body: cut(b.body, 400_000), removed: Number(b.removed) || 0 };
  if (p === '/send') return { id: rid(b.id) ?? '', url: ghUrl(b.url) ?? '' };
  if (p === '/mine') return { linked, items: (Array.isArray(b.items) ? b.items : []).filter(record).slice(0, 50).filter(x => rid(x.id) && ghUrl(x.url)).map(x => ({ id: x.id, title: cut(x.title, 200), open: x.open === true, url: x.url, createdAt: cut(x.createdAt, 40) })) };
  if (p === '/draft') return { ...(record(b.draft) ? { draft: { what: cut(b.draft.what, 4000), page: cut(b.draft.page, 40) } } : { draft: null }), ...(b.saved === true ? { saved: true } : {}) };
  return {};
}
