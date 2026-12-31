// Wire contract for model providers from the Store, shared by the browser client (session.ts) and the
// local bridge (application-server.cjs). Owner only on the server. A key goes in and never comes back:
// every answer is copied field by field, so a key could not pass even by mistake.

const record = x => typeof x === 'object' && x !== null && !Array.isArray(x);
const onlyKeys = (x, keys) => Object.keys(x).length === keys.length && keys.every(k => k in x);
const ID = '[a-z][a-z0-9-]{1,31}';
const LIST = /^\/api\/providers(?:\?fresh=1)?$/;
const ONE = new RegExp(`^/api/providers/${ID}$`);
const LOGO = new RegExp(`^/api/providers/${ID}/logo/(?:large|small)$`);
const SIGN_IN = new RegExp(`^/api/providers/${ID}/sign-in$`);
const FAVOURITE = new RegExp(`^/api/providers/${ID}/favourite$`);
const MODEL = /^[A-Za-z0-9][A-Za-z0-9_.:@/-]{0,79}$/;
const VERSION = x => typeof x === 'string' && x.length > 0 && x.length <= 40;
const KEY = x => typeof x === 'string' && x.length > 0 && x.length <= 4000;

/** Why a reply through one of these companies ended (chat-runs.ts sends the same words). */
export const PROVIDER_CODES = Object.freeze(['provider_key_refused', 'provider_no_credit', 'provider_busy', 'provider_unavailable', 'provider_unreachable', 'provider_timeout', 'provider_rejected', 'provider_bad_answer', 'provider_cut', 'provider_gone', 'provider_off', 'provider_changed', 'provider_vault_locked', 'provider_needs_key', 'provider_signin_ended', 'provider_no_images']);
export const PROVIDER_STATES = Object.freeze(['available', 'ready', 'off', 'locked', 'needs_key', 'changed', 'gone']);
const ERRORS = [...PROVIDER_CODES, 'no_vault', 'version_changed', 'not_found', 'bad_input', 'invalid_model', 'unauthenticated', 'forbidden', 'rate_limited'];
const CHANGES = ['address', 'training', 'retention', 'forwarding', 'regions', 'pricing'];
const TRAINS = ['no', 'opt-in', 'opt-out', 'yes'];
const PRICING = ['free', 'free_plan', 'usage', 'paid'];

export const providersRoute = path => typeof path === 'string' && (path === '/api/providers' || path.startsWith('/api/providers/') || path.startsWith('/api/providers?'));
export function allowedProviders(method, path, body) {
  if (method === 'GET') return body === undefined && (LIST.test(path) || LOGO.test(path) || SIGN_IN.test(path));
  if (method === 'DELETE') return (ONE.test(path) || SIGN_IN.test(path)) && (body === undefined || (record(body) && !Object.keys(body).length));
  if (method !== 'PUT' || !record(body)) return false;
  if (FAVOURITE.test(path)) return onlyKeys(body, ['model', 'on']) && typeof body.model === 'string' && MODEL.test(body.model) && typeof body.on === 'boolean';
  if (!ONE.test(path)) return false;
  switch (body.action) {
    case 'turn_on': return onlyKeys(body, ['action', 'version', 'key']) && VERSION(body.version) && KEY(body.key);
    case 'change_key': return onlyKeys(body, ['action', 'key']) && KEY(body.key);
    case 'agree': case 'sign_in': return onlyKeys(body, ['action', 'version']) && VERSION(body.version);
    case 'on': case 'off': case 'undo_remove': case 'sign_in_page': case 'sign_in_finish': return onlyKeys(body, ['action']);
    default: return false;
  }
}

const str = (x, max) => (typeof x === 'string' ? x.slice(0, max) : '');
/** A web page of the company, or empty: only https addresses become links. */
const link = x => (typeof x === 'string' && x.length <= 300 && /^https:\/\/[^\s@]+$/.test(x) ? x : '');
const list = (x, max) => (Array.isArray(x) ? x.slice(0, max) : []);
const days = x => (Number.isSafeInteger(x) && x >= 0 ? x : null);
const oneOf = (x, all, other) => (all.includes(x) ? x : other);
const rules = p => ({ regions: list(p.regions, 20).map(r => str(r, 12)).filter(Boolean), retentionDays: days(p.retentionDays) });

/** The bridge and the screen both project the answer, so reading a projected company again must change nothing. */
function provider(x) {
  if (!record(x) || typeof x.id !== 'string' || !new RegExp(`^${ID}$`).test(x.id) || !PROVIDER_STATES.includes(x.state)) return null;
  const i = record(x.info) ? x.info : null, p = i && record(i.privacy) ? i.privacy : {}, b = record(x.before) ? x.before : null;
  return {
    id: x.id, name: str(x.name, 80) || x.id, state: x.state, way: oneOf(x.way, ['key', 'signin'], null), problem: oneOf(x.problem, ['provider_key_refused', 'provider_no_credit', 'provider_signin_ended'], null),
    changes: list(x.changes, 6).filter(c => CHANGES.includes(c)),
    before: b ? { ...rules(b), trains: oneOf(b.trains, TRAINS, 'yes'), forwards: b.forwards !== false, pricing: oneOf(b.pricing, PRICING, 'paid') } : null,
    logo: record(x.logos) ? str(x.logos.v, 20) : str(x.logo, 20),
    info: i ? {
      summary: str(i.summary, 200), maker: record(i.maker) ? str(i.maker.name, 80) : str(i.maker, 80), version: str(i.version, 40), website: link(i.website), supportUrl: link(i.supportUrl), statusUrl: link(i.statusUrl), keyPageUrl: link(i.keyPageUrl), signIn: oneOf(i.signIn, ['browser', 'code'], null),
      privacy: { ...rules(p), trains: oneOf(p.trainsOnUserData ?? p.trains, TRAINS, 'yes'), forwards: (p.forwardsToOthers ?? p.forwards) !== false, policyUrl: link(p.policyUrl), termsUrl: link(p.termsUrl) },
      pricing: { model: oneOf(i.pricing?.model, PRICING, 'paid'), url: link(i.pricing?.url) },
    } : null,
    models: list(x.models, 3).filter(m => record(m) && typeof m.id === 'string' && MODEL.test(m.id)).map(m => ({ id: m.id, name: str(m.name, 80) || m.id })),
    modelCount: days(x.modelCount) ?? 0, vaultItem: typeof x.vaultItem === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(x.vaultItem) ? x.vaultItem : null,
  };
}
export function providersResponse(path, status, body) {
  const b = record(body) ? body : {};
  if (status !== 200) return { code: oneOf(b.code, ERRORS, 'unavailable') };
  if (LIST.test(path)) return { providers: list(b.providers, 200).map(provider).filter(Boolean), asOf: str(b.asOf, 40) || null, fresh: b.fresh === true, vault: { exists: b.vault?.exists === true, unlocked: b.vault?.unlocked === true } };
  if (LOGO.test(path)) {
    const png = x => (typeof x === 'string' && x.length <= 180_000 && /^[A-Za-z0-9+/]+=*$/.test(x) ? x : '');
    return png(b.data) ? { type: 'image/png', data: png(b.data), ...(png(b.dark) ? { dark: png(b.dark) } : {}) } : { code: 'not_found' };
  }
  if (FAVOURITE.test(path)) return { favourites: list(b.favourites, 50).filter(m => typeof m === 'string' && MODEL.test(m)) };
  if (b.cancelled === true) return { cancelled: true };
  if (record(b.signIn)) return { signIn: { state: oneOf(b.signIn.state, ['waiting', 'ready', 'failed'], 'failed'), code: typeof b.signIn.code === 'string' && /^[A-Za-z0-9 -]{4,20}$/.test(b.signIn.code) ? b.signIn.code : null } };
  if (b.removed === true) return { removed: true };
  const one = provider(b.provider);
  return one ? { provider: one } : { code: 'unavailable' };
}
