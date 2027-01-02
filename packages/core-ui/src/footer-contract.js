// Wire contract for the footer choices (SH3), shared by the browser client
// (session.ts) and the local bridge (application-server.cjs). Saved per
// person on the server so an agent can tidy the footer through MCP too.
// Settings is not a section here: its gear always stays.

export const FOOTER_PATH = '/api/me/footer';
export const FOOTER_SECTIONS = ['chat', 'agents', 'library', 'board', 'runs', 'reports', 'memory', 'vault', 'approvals', 'store', 'content-planner', 'inbox', 'orbit', 'computers', 'marketing', 'trading', 'security', 'genvr', 'terminal', 'code', 'browser', 'skills', 'personalities', 'specialties'];
/** FOOTER-FULL-01: sections that moved to their places (Runs and Reports in Board, Vault and Security in Settings ›
 *  Security, Computers in Settings, Marketing in App Store › My apps) and Approvals, which comes back only while
 *  something waits. They stay in ⋯ More and ⌘K and can be pinned back. */
export const MOVED_SECTIONS = ['runs', 'reports', 'vault', 'approvals', 'computers', 'marketing', 'security'];
/** The usual footer: Chat, Agents, Library, Board, Memory, App Store; MCP connections live in Settings. */
export const FOOTER_LAYOUT = 2;
export const DEFAULT_FOOTER = Object.freeze({ order: FOOTER_SECTIONS, hidden: [...MOVED_SECTIONS, 'trading', 'genvr', 'terminal', 'code', 'browser', 'skills', 'personalities', 'specialties'], iconsOnly: false, approvalsWhenWaiting: true, layout: FOOTER_LAYOUT });
const ADDED_AFTER = { library: 'agents', runs: 'board', reports:'runs', 'content-planner':'store', orbit:'store', computers:'store', marketing:'store', vault:'memory', trading:'marketing' };
const HIDDEN_WHEN_NEW = ['trading'];
/** SA6: Apps became Store › My apps; an older saved order keeps the Store where Apps was. */
const renamed = id => id === 'apps' ? 'store' : id;
const KEYS = ['order', 'hidden', 'iconsOnly', 'approvalsWhenWaiting', 'layout'];
const record = x => typeof x === 'object' && x !== null && !Array.isArray(x);
const ids = x => Array.isArray(x) && x.length <= FOOTER_SECTIONS.length && x.every(v => FOOTER_SECTIONS.includes(v)) && new Set(x).size === x.length;

/** A change the server accepts: known keys only, known sections, no repeats. */
export function footerChangeOk(x) {
  if (!record(x) || !Object.keys(x).length || !Object.keys(x).every(k => KEYS.includes(k))) return false;
  if ('order' in x && !ids(x.order)) return false;
  if ('hidden' in x && !ids(x.hidden)) return false;
  for (const k of ['iconsOnly', 'approvalsWhenWaiting']) if (k in x && typeof x[k] !== 'boolean') return false;
  return !('layout' in x) || x.layout === FOOTER_LAYOUT;
}

/** Any saved value made whole: unknown ids dropped, a new section shows in its usual place. */
export function footerPrefs(x) {
  const v = record(x) ? x : {};
  const known = Array.isArray(v.order) ? v.order.map(renamed).filter((id, i, all) => FOOTER_SECTIONS.includes(id) && all.indexOf(id) === i) : [];
  const order = [...known, ...FOOTER_SECTIONS.filter(id => !known.includes(id))];
  // A section added later lands next to its neighbour in an older saved order (Library after Agents, Runs after Board).
  for (const [id, after] of Object.entries(ADDED_AFTER)) if (!known.includes(id) && known.includes(after)) { order.splice(order.indexOf(id), 1); order.splice(order.indexOf(after) + 1, 0, id); }
  // INBOX-BUILD-01: Inbox always comes in right before Orbit, wherever an older saved order has it.
  if (!known.includes('inbox')) { order.splice(order.indexOf('inbox'), 1); order.splice(order.indexOf('orbit'), 0, 'inbox'); }
  // FOOTER-FULL-01: a footer saved before the six-section layout moves the moved sections into ⋯ More once.
  const saved = Array.isArray(v.hidden) ? v.hidden : null, moved = saved && v.layout !== FOOTER_LAYOUT ? [...saved, ...MOVED_SECTIONS] : saved;
  // A section Girru learned later stays out of a footer that was arranged before it (Trading); Content Planner shows once it is added.
  const hidden = moved ? FOOTER_SECTIONS.filter(id => moved.includes(id) || (known.length > 0 && HIDDEN_WHEN_NEW.includes(id) && !known.includes(id))) : [...DEFAULT_FOOTER.hidden];
  return { order, hidden, iconsOnly: typeof v.iconsOnly === 'boolean' ? v.iconsOnly : false, approvalsWhenWaiting: typeof v.approvalsWhenWaiting === 'boolean' ? v.approvalsWhenWaiting : true, layout: FOOTER_LAYOUT };
}

export function footerRoute(path) { return path === FOOTER_PATH; }
export function allowedFooter(method, path, body) {
  if (!footerRoute(path)) return false;
  if (method === 'GET') return body === undefined;
  return method === 'PUT' && footerChangeOk(body);
}
/** Only the footer value passes back to the page. */
export function footerResponse(status, body) {
  if (status !== 200) return { code: record(body) && typeof body.code === 'string' ? body.code : 'unavailable' };
  return { footer: footerPrefs(record(body) ? body.footer : undefined) };
}
