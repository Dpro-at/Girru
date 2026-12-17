// Wire contract for small per-person program choices, shared by the browser client
// (session.ts) and the local bridge (application-server.cjs):
// the theme (CP13) and the owner's switch "Agents can run commands on this computer" (CP15).

export const THEME_PREF_PATH = '/api/me/theme';
export const AGENT_COMMANDS_PATH = '/api/me/agent-commands';
/** R40: What Mind can reach (any signed-in person reads it; the backend lets only the owner change it). */
export const MIND_REACH_PATH = '/api/me/mind-reach';
const LEVELS = ['projects', 'read', 'change'], MAC = ['given', 'missing', 'not-mac', 'not-needed'];
const THEMES = ['system', 'light', 'dark'];
const record = x => typeof x === 'object' && x !== null && !Array.isArray(x);

export function mePrefsRoute(path) { return path === THEME_PREF_PATH || path === AGENT_COMMANDS_PATH || path === MIND_REACH_PATH; }
export function allowedMePrefs(method, path, body) {
  if (!mePrefsRoute(path)) return false;
  if (method === 'GET') return body === undefined;
  if (method !== 'PUT' || !record(body)) return false;
  if (path === THEME_PREF_PATH) return Object.keys(body).join() === 'theme' && THEMES.includes(body.theme);
  if (path === MIND_REACH_PATH) return Object.keys(body).join() === 'level' && LEVELS.includes(body.level);
  return Object.keys(body).join() === 'on' && typeof body.on === 'boolean';
}
/** Only the known value passes back to the page. */
export function mePrefsResponse(path, status, body) {
  if (status !== 200) return { code: record(body) && typeof body.code === 'string' ? body.code : 'unavailable' };
  if (path === THEME_PREF_PATH) return record(body) && [...THEMES, null].includes(body.theme) ? { theme: body.theme } : {};
  if (path === MIND_REACH_PATH) return mindReachView(body);
  return record(body) && typeof body.on === 'boolean' ? { on: body.on } : {};
}
/** R40: only the fields the page shows (level, whether this person may change it, project names, macOS access). */
export function mindReachView(b) {
  if (!record(b) || !LEVELS.includes(b.level)) return {};
  const out = { level: b.level };
  if (typeof b.canChange === 'boolean') out.canChange = b.canChange;
  if (Array.isArray(b.projects)) out.projects = b.projects.filter(x => typeof x === 'string').slice(0, 50).map(x => x.slice(0, 200));
  if (MAC.includes(b.mac)) out.mac = b.mac;
  return out;
}
