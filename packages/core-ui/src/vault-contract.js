// Wire contract for the Vault (VAULT-01), shared by the browser client (session.ts) and the
// local bridge (application-server.cjs). Owner only on the server. Only the page's own requests
// pass, and only the keys the page shows come back. Secrets travel only on the copy, show,
// setup, Touch ID and recovery-code answers, which the server sends only on this computer.

const record = x => typeof x === 'object' && x !== null && !Array.isArray(x);
const ITEM = '[A-Za-z0-9_-]{22}';
const ROUTES = [
  ['GET', /^\/api\/vault$/, 'status'],
  ['POST', /^\/api\/vault\/setup$/, 'setup', { passphrase: 's', touchId: 'b' }],
  ['POST', /^\/api\/vault\/unlock$/, 'ok', { passphrase: 's', quickKey: 's' }],
  ['POST', /^\/api\/vault\/recover$/, 'ok', { code: 's', passphrase: 's' }],
  ['POST', /^\/api\/vault\/lock$/, 'ok', { reason: 's' }],
  ['POST', /^\/api\/vault\/delete$/, 'ok', { confirmation: 's' }],
  ['GET', /^\/api\/vault\/items$/, 'items'],
  ['POST', /^\/api\/vault\/items$/, 'item', { name: 's', kind: 's', fields: 'o', secret: 'o', note: 's' }],
  ['PUT', new RegExp(`^/api/vault/items/${ITEM}$`), 'item', { name: 's', fields: 'o', secret: 'o', note: 's' }],
  ['DELETE', new RegExp(`^/api/vault/items/${ITEM}$`), 'ok'],
  ['POST', new RegExp(`^/api/vault/items/${ITEM}/trash$`), 'item', { trashed: 'b' }],
  ['POST', new RegExp(`^/api/vault/items/${ITEM}/copy$`), 'value', { field: 's' }],
  ['POST', new RegExp(`^/api/vault/items/${ITEM}/show$`), 'secret', { passphrase: 's', quickKey: 's' }],
  ['PUT', new RegExp(`^/api/vault/items/${ITEM}/agents$`), 'item', { agentId: 's', mode: 'sn' }],
  ['GET', new RegExp(`^/api/vault/items/${ITEM}/uses$`), 'uses'],
  ['POST', new RegExp(`^/api/vault/items/${ITEM}/check$`), 'check', {}],
  ['POST', new RegExp(`^/api/vault/items/${ITEM}/share$`), 'files', { people: 'a', canSee: 'b' }],
  ['POST', new RegExp(`^/api/vault/items/${ITEM}/share/updates$`), 'files', {}],
  ['POST', new RegExp(`^/api/vault/items/${ITEM}/share/stop$`), 'file', { person: 's' }],
  ['POST', new RegExp(`^/api/vault/items/${ITEM}/keep$`), 'ok', { keep: 'b' }],
  ['GET', /^\/api\/vault\/asks$/, 'asks'],
  ['POST', /^\/api\/vault\/asks\/[A-Za-z0-9_-]{16}$/, 'ok', { answer: 's', passphrase: 's', quickKey: 's' }],
  ['PUT', /^\/api\/vault\/settings$/, 'status', { lockMinutes: 'n', lockOnSleep: 'b' }],
  ['POST', /^\/api\/vault\/touch-id$/, 'quick', { on: 'b' }],
  ['POST', /^\/api\/vault\/passphrase$/, 'ok', { old: 's', new: 's' }],
  ['POST', /^\/api\/vault\/recovery-code$/, 'code', {}],
  ['GET', /^\/api\/vault\/address$/, 'address'],
  ['GET', /^\/api\/vault\/people$/, 'people'],
  ['POST', /^\/api\/vault\/people$/, 'person', { address: 's', name: 's', kind: 's' }],
  ['DELETE', /^\/api\/vault\/people\/[A-Za-z0-9_-]{12}$/, 'ok'],
  ['POST', /^\/api\/vault\/receive$/, 'receive', { file: 's' }],
  ['GET', /^\/api\/vault\/import$/, 'found'],
  ['POST', /^\/api\/vault\/import$/, 'brought', { sources: 'a', keepAgents: 'b' }],
  ['GET', /^\/api\/vault\/agents$/, 'agents'],
  ['GET', /^\/api\/vault\/kept-keys$/, 'kept'],
];
const KEEP = {
  status: ['exists', 'unlocked', 'lockMinutes', 'lockOnSleep', 'touchId', 'touchIdNeedsPassphrase', 'recoveryCreatedAt', 'waitUntil', 'damaged', 'asks', 'lockedNotice'],
  setup: ['code', 'quickKey'], ok: ['unlocked', 'deleted', 'done', 'changed'], items: ['items'], item: ['item'], value: ['value'], secret: ['secret'],
  uses: ['uses'], check: ['works', 'status'], files: ['files'], file: ['file'], asks: ['asks'], quick: ['quickKey'], code: ['code', 'createdAt'],
  address: ['address', 'fingerprint'], people: ['people'], person: ['person'], receive: ['itemId', 'state'], found: ['found'], brought: ['brought', 'skipped'],
  agents: ['agents'], kept: ['providers'],
};
const MAX = { s: 400_000 };
function match(method, path) { return ROUTES.find(([m, re]) => m === method && re.test(path)); }
export function vaultRoute(path) { return typeof path === 'string' && (path === '/api/vault' || path.startsWith('/api/vault/')) && !path.startsWith('/api/vault/mcp'); }
export function allowedVault(method, path, body) {
  const r = match(method, path); if (!r) return false;
  const spec = r[3];
  if (method === 'GET' || method === 'DELETE' || !spec) return body === undefined || (record(body) && !Object.keys(body).length);
  if (body === undefined) return Object.keys(spec).length === 0 || path === '/api/vault/lock';
  if (!record(body)) return false;
  for (const [k, v] of Object.entries(body)) {
    const t = spec[k]; if (!t) return false;
    if (t === 's' && (typeof v !== 'string' || v.length > MAX.s)) return false;
    if (t === 'b' && typeof v !== 'boolean') return false;
    if (t === 'n' && !Number.isInteger(v)) return false;
    if (t === 'sn' && v !== null && typeof v !== 'string') return false;
    if (t === 'o' && (!record(v) || Object.keys(v).length > 12 || Object.values(v).some(x => typeof x !== 'string' || x.length > 200_000))) return false;
    if (t === 'a' && (!Array.isArray(v) || v.length > 50 || v.some(x => typeof x !== 'string' || x.length > 120))) return false;
  }
  return true;
}
/** Only the keys the page shows pass back; errors keep their message and code. */
export function vaultResponse(path, status, body) {
  const b = record(body) ? body : {};
  if (status !== 200) return { error: typeof b.error === 'string' ? b.error.slice(0, 300) : 'unavailable', code: typeof b.code === 'string' ? b.code : 'unavailable', ...(typeof b.until === 'string' ? { until: b.until } : {}) };
  const keep = new Set(ROUTES.filter(([, re]) => re.test(path)).flatMap(r => KEEP[r[2]]));
  const out = {}; for (const k of keep) if (k in b) out[k] = b[k];
  return out;
}
