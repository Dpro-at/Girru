// TEAM-ACCESS-01: the calls Settings › Team may make, and what it may read back. Owner only (see session.ts).
const root = '/api/team';
const fields = {
  '': null,
  '/memberships': null,
  '/invite': ['name', 'access'],
  '/link': ['inviteId'],
  '/cancel': ['inviteId'],
  '/choices': ['inviteId'],
  '/let-in': ['inviteId', 'number', 'password'],
  '/access': ['fingerprint', 'access', 'password'],
  '/remove': ['fingerprint', 'password'],
  '/lock': [],
  '/join/open': ['link', 'password'],
  '/join/state': ['inviteId', 'password'],
  '/join/seed': ['inviteId', 'password'],
  '/company': null,
  '/leave': ['inviteId', 'confirmed'],
  '/company/start': ['password'],
};
const sub = (path) => (path === root ? '' : path.startsWith(root + '/') ? path.slice(root.length) : null);
const record = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const level = (l) => l === 'read' || l === 'write';
function access(a) {
  if (!record(a) || !(a.all === null || level(a.all)) || !record(a.projects)) return false;
  const p = Object.entries(a.projects);
  return p.length <= 500 && p.every(([k, l]) => /^[A-Za-z0-9_-]{1,80}$/.test(k) && level(l));
}
export function teamRoute(path) { const s = sub(path); return s !== null && Object.hasOwn(fields, s); }
export function allowedTeam(method, path, body) {
  const s = sub(path), want = s === null ? undefined : fields[s];
  if (want === undefined) return false;
  if (want === null) return method === 'GET' && body === undefined;
  if (method !== 'POST' || !record(body) || Object.keys(body).some((k) => !want.includes(k))) return false;
  if ('access' in body && !access(body.access)) return false;
  if ('password' in body && body.password !== null && (typeof body.password !== 'string' || body.password.length > 1024)) return false;
  if ('link' in body && (typeof body.link !== 'string' || body.link.length > 300)) return false;
  if ('name' in body && (typeof body.name !== 'string' || body.name.length > 60)) return false;
  if ('number' in body && !Number.isInteger(body.number)) return false;
  return true;
}
/** Errors come back only as reviewed codes; answers as they are (they hold no secret: the server sign-in stays in the vault). */
export function teamResponse(path, status, body) {
  if (status !== 200) return { code: record(body) && typeof body.code === 'string' && /^(team|account)_[a-z_]{1,100}$/.test(body.code) ? body.code : 'team_operation_refused' };
  return body;
}
