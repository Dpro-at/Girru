// Wire contract for Live Wallpapers, shared by the page, session.ts and the local bridge
// (application-server.cjs). Owner only. The backend copy of the rules is api/routes/wallpapers.ts.
//   GET /api/wallpapers → { wallpapers: Wallpaper[], worlds: WallpaperWorld[], ready: ReadyWallpaper[], state: WallpaperState }
//   GET /api/wallpapers/pictures/<sha256> → { type, data }: a picture of a ready room from the Store list
//   Getting a ready room is an ordinary download with the id readyDownload(id): downloads-contract.js
//   PUT /api/wallpapers { on?, id? + settings?, resume? } → the same answer; { enabled } alone switches the preview on or off
//   state.available: this computer can run them (a Mac); state.enabled: the owner has not switched the preview off
//   POST /api/wallpapers/worlds { title, style, sizeTier }, { title, style, room } (an empty white room, metres inside) or { title, from }, settings? → { world }: New live wallpaper,
//     an empty world in GenVR or a copy of an own world (from = its id)
//   POST /api/wallpapers/worlds { world } → { world }: an own world itself becomes a live wallpaper (no copy)
//   PUT /api/wallpapers/worlds/<id> { use: true, view?, picture?, settings? } → the first answer: the saved world runs on the desktop
//   PUT /api/wallpapers/worlds/<id>/step { step } → the first answer: the open step under the world in the Studio
// The files of a wallpaper are served to this window at /live-wallpapers/<id>/… (scripts/live-wallpapers.cjs).

/** The page of the weather service, opened by the owner from its credit line. */
export const WEATHER_CREDIT = 'https://www.met.no/en';
export const WALLPAPERS_PATH = '/api/wallpapers';
export const WALLPAPER_WORLDS_PATH = '/api/wallpapers/worlds';
/** The way to a finished wallpaper; the Studio shows it under the open world. */
export const WALLPAPER_STEPS = ['plan', 'build', 'movement', 'agents', 'ready'];
/** The order of the features on the page. */
export const WALLPAPER_FEATURE_GROUPS = ['person', 'pet', 'agents', 'window', 'room'];
/** The groups of settings a wallpaper can have; its own list says which ones the page shows. */
export const WALLPAPER_SETTINGS = ['weather', 'cat', 'agents', 'papers', 'feel', 'me', 'view', 'depth'];
export const DEFAULT_WALLPAPER_SETTINGS = Object.freeze({ real: true, city: null, time: 'night', weather: 'clear', cat: true, agents: true, papers: true, feel: 'normal', me: false, view: 'still', depth: 'off', frame: false });
/** built = the light and weather a world was built with. */
const TIMES = ['day', 'sunset', 'night', 'built'], SKIES = ['clear', 'rain', 'snow'], FEELS = ['calm', 'normal', 'lively'], SWITCHES = ['real', 'cat', 'agents', 'papers', 'me', 'frame'], VIEWS = ['still', 'turns', 'follows'], DEPTHS = ['off', 'pointer'];
/** Depth and Frame need a picture that stands still. They belong to the group `view`. */
export const wallpaperDepth = v => DEPTHS.includes(v);
/** City: time zone, latitude, longitude. Two decimals: the city, never the place of a person. */
export const WALLPAPER_CITIES = {
  Amman: ['Asia/Amman', 31.95, 35.93], Amsterdam: ['Europe/Amsterdam', 52.37, 4.9], Athens: ['Europe/Athens', 37.98, 23.73], Baghdad: ['Asia/Baghdad', 33.31, 44.37], Bangkok: ['Asia/Bangkok', 13.76, 100.5],
  Barcelona: ['Europe/Madrid', 41.39, 2.17], Basra: ['Asia/Baghdad', 30.51, 47.78], Beirut: ['Asia/Beirut', 33.89, 35.5], Berlin: ['Europe/Berlin', 52.52, 13.4], Brussels: ['Europe/Brussels', 50.85, 4.35],
  Budapest: ['Europe/Budapest', 47.5, 19.04], Cairo: ['Africa/Cairo', 30.04, 31.24], Casablanca: ['Africa/Casablanca', 33.57, -7.59], Chicago: ['America/Chicago', 41.88, -87.63], Copenhagen: ['Europe/Copenhagen', 55.68, 12.57],
  Damascus: ['Asia/Damascus', 33.51, 36.28], Delhi: ['Asia/Kolkata', 28.61, 77.21], Dubai: ['Asia/Dubai', 25.2, 55.27], Dublin: ['Europe/Dublin', 53.35, -6.26], Erbil: ['Asia/Baghdad', 36.19, 44.01],
  Frankfurt: ['Europe/Berlin', 50.11, 8.68], Graz: ['Europe/Vienna', 47.07, 15.44], Hamburg: ['Europe/Berlin', 53.55, 9.99], Istanbul: ['Europe/Istanbul', 41.01, 28.98], Johannesburg: ['Africa/Johannesburg', -26.2, 28.05],
  Lisbon: ['Europe/Lisbon', 38.72, -9.14], London: ['Europe/London', 51.51, -0.13], 'Los Angeles': ['America/Los_Angeles', 34.05, -118.24], Madrid: ['Europe/Madrid', 40.42, -3.7], 'Mexico City': ['America/Mexico_City', 19.43, -99.13],
  Milan: ['Europe/Rome', 45.46, 9.19], Mosul: ['Asia/Baghdad', 36.34, 43.13], Munich: ['Europe/Berlin', 48.14, 11.58], 'New York': ['America/New_York', 40.71, -74.01], Oslo: ['Europe/Oslo', 59.91, 10.75],
  Paris: ['Europe/Paris', 48.86, 2.35], Prague: ['Europe/Prague', 50.08, 14.44], Riyadh: ['Asia/Riyadh', 24.71, 46.68], Rome: ['Europe/Rome', 41.9, 12.5], Salzburg: ['Europe/Vienna', 47.81, 13.05],
  'São Paulo': ['America/Sao_Paulo', -23.55, -46.63], Seoul: ['Asia/Seoul', 37.57, 126.98], Singapore: ['Asia/Singapore', 1.35, 103.82], Stockholm: ['Europe/Stockholm', 59.33, 18.07], Sydney: ['Australia/Sydney', -33.87, 151.21],
  Tokyo: ['Asia/Tokyo', 35.68, 139.69], Toronto: ['America/Toronto', 43.65, -79.38], Vienna: ['Europe/Vienna', 48.21, 16.37], Warsaw: ['Europe/Warsaw', 52.23, 21.01], Zurich: ['Europe/Zurich', 47.38, 8.54],
};
/** Where the agents may be: sit, look out, a small home; throw and bin belong to the paper notes. */
const PLACES = ['sit', 'look', 'home', 'throw', 'bin'];
/** A change of settings from the Studio's Live wallpaper tab; null when anything in it is unknown. */
export const wallpaperChange = v => settingsOk(v) ? v : null;
const ID = /^(?=[a-z0-9-]{1,64}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
const record = x => typeof x === 'object' && x !== null && !Array.isArray(x);
const text = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v);
export const wallpaperId = v => typeof v === 'string' && ID.test(v);
const okSetting = (k, v) => SWITCHES.includes(k) ? typeof v === 'boolean' : k === 'city' ? v === null || (typeof v === 'string' && Object.hasOwn(WALLPAPER_CITIES, v)) : k === 'time' ? TIMES.includes(v) : k === 'weather' ? SKIES.includes(v) : k === 'feel' ? FEELS.includes(v) : k === 'depth' ? DEPTHS.includes(v) : k === 'view' && VIEWS.includes(v);

/** Any saved settings made whole; unknown values fall back to the usual ones. */
export function wallpaperSettings(x) {
  const out = { ...DEFAULT_WALLPAPER_SETTINGS };
  if (record(x)) for (const k of Object.keys(out)) if (Object.hasOwn(x, k) && okSetting(k, x[k])) out[k] = x[k];
  return out;
}
const WORLD = /^\/api\/wallpapers\/worlds\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
const worldId = v => typeof v === 'string' && WORLD.test(`${WALLPAPER_WORLDS_PATH}/${v}`);
export const wallpaperWorldPath = id => `${WALLPAPER_WORLDS_PATH}/${id}`;
export const wallpaperStepPath = id => `${wallpaperWorldPath(id)}/step`;
const STEP = v => typeof v === 'string' && v.endsWith('/step') && WORLD.test(v.slice(0, -5));
/** Any saved steps made whole. */
export function wallpaperSteps(x) { return record(x) && WALLPAPER_STEPS.includes(x.now) ? { now: x.now, done: WALLPAPER_STEPS.filter(s => Array.isArray(x.done) && x.done.includes(s)) } : { now: 'plan', done: [] }; }
const spot = v => Array.isArray(v) && v.length === 3 && v.every(n => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 100000);
/** Where the desktop looks from and to, in metres of the world. */
export const wallpaperView = v => record(v) && Object.keys(v).every(k => ['position', 'target', 'fov'].includes(k)) && (v.fov === undefined || (typeof v.fov === 'number' && v.fov >= 5 && v.fov <= 120)) && spot(v.position) && spot(v.target);
const picture = v => typeof v === 'string' && v.length <= 2 * 1024 * 1024 && v.startsWith('data:image/jpeg;base64,');
const settingsOk = v => record(v) && Object.keys(v).length > 0 && Object.entries(v).every(([k, x]) => okSetting(k, x));
const PICTURE = /^\/api\/wallpapers\/pictures\/[a-f0-9]{64}$/, SHA = /^[a-f0-9]{64}$/, READY = ['added', 'downloading', 'waiting', 'paused', 'failed', 'available', 'checking', 'not-here'];
export const readyPicturePath = sha => `${WALLPAPERS_PATH}/pictures/${sha}`;
export const readyDownload = id => `wallpaper-${id}`;
export function wallpapersRoute(path) { return PICTURE.test(path) || path === WALLPAPERS_PATH || path === WALLPAPER_WORLDS_PATH || WORLD.test(path) || STEP(path); }
export function allowedWallpapers(method, path, body) {
  if (!wallpapersRoute(path)) return false;
  if (PICTURE.test(path)) return method === 'GET' && body === undefined;
  if (path === WALLPAPER_WORLDS_PATH) {
    if (method === 'POST' && record(body) && Object.keys(body).join() === 'world') return worldId(body.world);
    if (method !== 'POST' || !record(body) || !text(body.title, 80) || ('settings' in body && !settingsOk(body.settings))) return false;
    const keys = Object.keys(body).filter(k => k !== 'settings').sort().join();
    return keys === 'from,title' ? typeof body.from === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(body.from) : [body.style, ...(keys === 'sizeTier,style,title' ? [body.sizeTier] : [])].every(v => typeof v === 'string' && /^[a-z-]{1,40}$/.test(v)) && (keys === 'sizeTier,style,title' || (keys === 'room,style,title' && Number.isInteger(body.room) && body.room >= 3 && body.room <= 20));
  }
  if (STEP(path)) return method === 'PUT' && record(body) && Object.keys(body).join() === 'step' && WALLPAPER_STEPS.includes(body.step);
  if (path !== WALLPAPERS_PATH) return method === 'PUT' && record(body) && body.use === true && Object.keys(body).every(k => ['use', 'view', 'picture', 'settings'].includes(k))
    && (!('view' in body) || wallpaperView(body.view)) && (!('picture' in body) || picture(body.picture)) && (!('settings' in body) || settingsOk(body.settings));
  if (method === 'GET') return body === undefined;
  if (method !== 'PUT' || !record(body) || !Object.keys(body).length || !Object.keys(body).every(k => ['on', 'id', 'settings', 'resume', 'enabled'].includes(k)) || ('enabled' in body && (typeof body.enabled !== 'boolean' || Object.keys(body).length > 1)) || ('resume' in body && typeof body.resume !== 'boolean')) return false;
  if ('on' in body && body.on !== null && !wallpaperId(body.on)) return false;
  if (('id' in body) !== ('settings' in body)) return false;
  return !('id' in body) || (wallpaperId(body.id) && settingsOk(body.settings));
}
/** What a wallpaper can do. Its small picture is a file in the wallpaper's own shots folder. */
function features(x, settings) {
  const out = [];
  for (const f of Array.isArray(x) ? x.slice(0, 40) : []) {
    if (!record(f) || !wallpaperId(f.id) || out.some(o => o.id === f.id) || !WALLPAPER_FEATURE_GROUPS.includes(f.group) || !text(f.name, 80) || typeof f.shot !== 'string' || !/^shots\/[a-z0-9-]{1,64}\.(?:jpg|png|webp)$/.test(f.shot)) continue;
    out.push({ id: f.id, group: f.group, name: f.name, text: text(f.text, 200) ? f.text : '', shot: f.shot, alt: text(f.alt, 200) ? f.alt : '', setting: settings.includes(f.setting) ? f.setting : null });
  }
  return out;
}
/** A room of the Store with its state on this computer. */
function ready(x) {
  if (!record(x) || !wallpaperId(x.id) || !text(x.name, 80) || !READY.includes(x.state) || !SHA.test(x.cover)) return null;
  const settings = WALLPAPER_SETTINGS.filter(s => Array.isArray(x.settings) && x.settings.includes(s)), count = v => Number.isSafeInteger(v) && v >= 0 ? v : 0, pictures = new Map((Array.isArray(x.features) ? x.features : []).filter(record).map(f => [f.id, f.picture]));
  return { id: x.id, name: x.name, by: text(x.by, 80) ? x.by : '', settings, size: count(x.size), state: x.state, received: count(x.received), cover: x.cover, features: features(x.features, settings).filter(f => SHA.test(pictures.get(f.id))).map(f => ({ ...f, picture: pictures.get(f.id) })) };
}
/** A wallpaper made in GenVR: a work of the owner. `ready` = it was used once, so it is in the list of wallpapers too. */
export function wallpaperWorld(x) {
  if (!record(x) || !worldId(x.id) || !text(x.title, 200)) return null;
  return { id: x.id, title: x.title, what: x.what === 'room' ? 'room' : 'world', style: typeof x.style === 'string' && /^[a-z0-9-]{1,40}$/.test(x.style) ? x.style : null, updatedAt: typeof x.updatedAt === 'string' && x.updatedAt.length <= 40 && Number.isFinite(Date.parse(x.updatedAt)) ? x.updatedAt : null, ready: x.ready === true, steps: wallpaperSteps(x.steps), places: (Array.isArray(x.places) ? x.places : []).filter(p => PLACES.includes(p)).slice(0, 12) };
}
/** Only the fields the page shows; never a folder or a file path. */
export function wallpapersResponse(status, body) {
  if (status === 201 && record(body) && 'world' in body) { const world = wallpaperWorld(body.world); return world ? { world } : { code: 'unavailable' }; }
  if (status !== 200) return { code: record(body) && typeof body.code === 'string' ? body.code : 'unavailable' };
  body = record(body) ? body : {};
  if ('data' in body) return ['image/jpeg', 'image/png', 'image/webp'].includes(body.type) && typeof body.data === 'string' && body.data.length <= 2 * 1024 * 1024 && /^[A-Za-z0-9+/]+={0,2}$/.test(body.data) ? { type: body.type, data: body.data } : { code: 'unavailable' };
  const list = Array.isArray(body.wallpapers) ? body.wallpapers : [], state = record(body.state) ? body.state : {};
  const wallpapers = list.filter(w => record(w) && wallpaperId(w.id) && text(w.name, 80)).slice(0, 200)
    .map(w => { const settings = WALLPAPER_SETTINGS.filter(s => Array.isArray(w.settings) && w.settings.includes(s)); return { id: w.id, name: w.name, by: text(w.by, 80) ? w.by : '', settings, features: features(w.features, settings), world: w.world === true, version: typeof w.version === 'string' && /^[a-z0-9]{1,16}$/.test(w.version) ? w.version : '', cover: w.cover !== false, store: w.store === true, takenBack: w.store === true && w.takenBack === true }; });
  const worlds = (Array.isArray(body.worlds) ? body.worlds : []).map(wallpaperWorld).filter(Boolean).slice(0, 200);
  const saved = record(state.settings) ? state.settings : {};
  return { wallpapers, worlds, ready: (Array.isArray(body.ready) ? body.ready : []).map(ready).filter(Boolean).slice(0, 200), state: { available: state.available === true, enabled: state.available === true && state.enabled === true, resume: state.resume === true, on: wallpapers.some(w => w.id === state.on) ? state.on : null, settings: Object.fromEntries([...worlds, ...wallpapers].map(w => [w.id, wallpaperSettings(saved[w.id])])) } };
}
/** The city of a room: the chosen one, else one in the time zone of this computer, else Vienna. */
export function wallpaperCity(settings, zone = Intl.DateTimeFormat().resolvedOptions().timeZone) {
  if (settings.city && Object.hasOwn(WALLPAPER_CITIES, settings.city)) return settings.city;
  const here = Object.keys(WALLPAPER_CITIES).filter(c => WALLPAPER_CITIES[c][0] === zone);
  return here.find(c => zone.endsWith('/' + c.replace(/ /g, '_'))) ?? here[0] ?? 'Vienna';
}
/** What the running room reads after the # of its address. */
export function wallpaperOptions(settings) {
  const city = wallpaperCity(settings);
  return { ...settings, city: [city, ...WALLPAPER_CITIES[city]] };
}
export const wallpaperFile = (id, file) => `/live-wallpapers/${id}/${file}`;
/** `play` = [feature, a number that changes with every press]: only the page asks for it, never the desktop. */
export const wallpaperPage = (id, settings, play) => `${wallpaperFile(id, 'index.html')}?in#${encodeURIComponent(JSON.stringify({ ...wallpaperOptions(settings), ...(play ? { play } : {}) }))}`;
