/**
 * Live Wallpapers: which ones are on this computer, which one runs on the desktop and its own settings.
 * Owner only: it changes the desktop of this computer. The page and the MCP tool use the same route.
 * Wallpapers made in GenVR are works of the owner (services/wallpaper-worlds.ts); Use it puts a copy in the same folder.
 * A wallpaper is a folder <data folder>/wallpapers/<id>/ with a wallpaper.json; its files are served by the window.
 * Wire contract of the page: packages/core-ui/src/wallpapers-contract.js.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { actorOf } from '../../auth/auth-gate.js';
import { dataPath } from '../../config/data-root.js';
import { actorOrReply, requireAccount } from '../../repositories/scope.js';
import { getPref, setPref } from '../../repositories/user-prefs.js';
import { markWallpapers, wallpapersHere } from '../../services/wallpaper-switch.js';
import { WorldWallpaperError, createWallpaperWorld, isWallpaperStep, makeWallpaperOf, publishWorldToDesktop, setWallpaperStep, wallpaperWorlds, worldView } from '../../services/wallpaper-worlds.js';

const FEATURE_GROUPS = ['person', 'pet', 'agents', 'window', 'room'], MAX_FEATURES = 40;
const GROUPS = ['weather', 'cat', 'agents', 'papers', 'feel', 'me', 'view', 'depth'];
/** The cities of the page's list (a test keeps both lists the same). */
export const WALLPAPER_CITY_NAMES = ['Amman', 'Amsterdam', 'Athens', 'Baghdad', 'Bangkok', 'Barcelona', 'Basra', 'Beirut', 'Berlin', 'Brussels', 'Budapest', 'Cairo', 'Casablanca', 'Chicago', 'Copenhagen', 'Damascus', 'Delhi', 'Dubai', 'Dublin', 'Erbil', 'Frankfurt', 'Graz', 'Hamburg', 'Istanbul', 'Johannesburg', 'Lisbon', 'London', 'Los Angeles', 'Madrid', 'Mexico City', 'Milan', 'Mosul', 'Munich', 'New York', 'Oslo', 'Paris', 'Prague', 'Riyadh', 'Rome', 'Salzburg', 'São Paulo', 'Seoul', 'Singapore', 'Stockholm', 'Sydney', 'Tokyo', 'Toronto', 'Vienna', 'Warsaw', 'Zurich'];
const VALUES: Record<string, readonly unknown[]> = { real: [true, false], cat: [true, false], agents: [true, false], papers: [true, false], city: [null, ...WALLPAPER_CITY_NAMES], /* built = the light and weather the world was built with; only for worlds from GenVR */ time: ['day', 'sunset', 'night', 'built'], weather: ['clear', 'rain', 'snow'], feel: ['calm', 'normal', 'lively'], me: [true, false], view: ['still', 'turns', 'follows'], /* both only show while the picture stands still */ depth: ['off', 'pointer'], frame: [true, false] };
const ID = /^(?=[a-z0-9-]{1,64}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
type Rec = Record<string, unknown>;
interface State { /** A preview: shown until the owner switches it off. Nothing runs before a wallpaper is chosen. */ enabled: boolean; /** GenVR was just added for a new wallpaper: Girru opens New live wallpaper after its restart. */ resume?: boolean; on: string | null; settings: Record<string, Rec> }
const record = (x: unknown): x is Rec => typeof x === 'object' && x !== null && !Array.isArray(x);
const name = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= 80 && !/[\u0000-\u001f\u007f]/.test(v);
const settingsOk = (x: unknown): x is Rec => record(x) && Object.keys(x).length > 0 && Object.entries(x).every(([k, v]) => Object.hasOwn(VALUES, k) && VALUES[k].includes(v));

interface Feature { id: string; group: string; name: string; text: string; shot: string; alt: string; setting?: string }
/** What a wallpaper can do, in the order of the page; a feature without its own picture is left out. */
function features(x: unknown, settings: string[]): Feature[] {
  const out: Feature[] = [];
  for (const f of Array.isArray(x) ? x.slice(0, MAX_FEATURES) : []) {
    if (!record(f) || typeof f.id !== 'string' || !ID.test(f.id) || out.some(o => o.id === f.id) || !FEATURE_GROUPS.includes(f.group as string) || !name(f.name) || typeof f.shot !== 'string' || !/^shots\/[a-z0-9-]{1,64}\.(?:jpg|png|webp)$/.test(f.shot)) continue;
    const line = (v: unknown) => typeof v === 'string' && v.length <= 200 && !/[\u0000-\u001f\u007f]/.test(v) ? v : '';
    out.push({ id: f.id, group: f.group as string, name: f.name, text: line(f.text), shot: f.shot, alt: line(f.alt), ...(settings.includes(f.setting as string) ? { setting: f.setting as string } : {}) });
  }
  return out.sort((a, b) => FEATURE_GROUPS.indexOf(a.group) - FEATURE_GROUPS.indexOf(b.group));
}

/** The text of a small file, its size checked on the same open file; null when it is too big. */
async function small(file: string): Promise<string | null> {
  const open = await fs.open(file, 'r');
  try { return (await open.stat()).size > 64 * 1024 ? null : await open.readFile('utf8'); } finally { await open.close(); }
}

/** The wallpapers in the data folder; a folder without a good wallpaper.json is left out. */
export async function installedWallpapers(root = dataPath('wallpapers')) {
  const found: { id: string; name: string; by: string; settings: string[]; features: Feature[]; /** Made in GenVR. */ world?: true; /** Changes with every new copy, so a running one loads again. */ version?: string; cover: boolean }[] = [];
  const folders = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
  for (const f of folders.filter(f => f.isDirectory() && ID.test(f.name)).slice(0, 200)) {
    try {
      const file = path.join(root, f.name, 'wallpaper.json');
      const text = await small(file); if (text === null) continue;
      const w = JSON.parse(text) as unknown;
      if (!record(w) || w.format !== 1 || w.id !== f.name || !name(w.name)) continue;
      const settings = GROUPS.filter(g => Array.isArray(w.settings) && w.settings.includes(g));
      found.push({ id: f.name, name: w.name, by: name(w.by) ? w.by : '', settings, features: features(w.features, settings), ...(w.world === true ? { world: true as const, version: typeof w.version === 'string' && /^[a-z0-9]{1,16}$/.test(w.version) ? w.version : '0' } : {}), cover: await fs.stat(path.join(root, f.name, 'cover.jpg')).then(s => s.isFile(), () => false) });
    } catch { /* not a wallpaper */ }
  }
  return found.sort((a, b) => a.name.localeCompare(b.name));
}

function saved(x: unknown): State {
  const v = record(x) ? x : {}, all = record(v.settings) ? v.settings : {};
  const enabled = v.enabled !== false;
  return { enabled, ...(v.resume === true ? { resume: true } : {}), on: enabled && typeof v.on === 'string' && ID.test(v.on) ? v.on : null, settings: Object.fromEntries(Object.entries(all).filter((e): e is [string, Rec] => ID.test(e[0]) && settingsOk(e[1]))) };
}

/** Adds to the settings of one wallpaper; the id is only ever data, never a name written on an object. */
function withSettings(all: State['settings'], id: string, change: Rec, keep = true): State['settings'] {
  const entries = new Map(Object.entries(all));
  entries.set(id, { ...(keep ? entries.get(id) : {}), ...change });
  return Object.fromEntries(entries);
}

export async function wallpapersRoutes(fastify: FastifyInstance) {
  const owner = (request: FastifyRequest, reply: FastifyReply): string | null => {
    const actor = actorOrReply(reply, actorOf(request), requireAccount);
    if (!actor) return null;
    if (!actor.userId || actor.role !== 'owner') { reply.code(403).send({ code: 'forbidden' }); return null; }
    return actor.userId;
  };
  /** Only on a Mac, and only while the owner has not switched the preview off. */
  const closed = async (user: string, reply: FastifyReply): Promise<boolean> => {
    if (!wallpapersHere()) { reply.code(404).send({ code: 'not_here' }); return true; }
    if (saved(await getPref(user, 'wallpapers')).enabled) return false;
    reply.code(409).send({ code: 'preview_off' }); return true;
  };
  const answer = async (user: string, state: State) => {
    await markWallpapers(wallpapersHere() && state.enabled === true);
    if (!wallpapersHere()) return { wallpapers: [], worlds: [], state: { available: false, enabled: false, on: null, settings: {} } };
    if (!state.enabled) return { wallpapers: [], worlds: [], state: { available: true, enabled: false, on: null, settings: {} } };
    const [installed, worlds] = await Promise.all([installedWallpapers(), wallpaperWorlds(user)]);
    // A GenVR one shows only to the owner who made it, with the name the work has now.
    const wallpapers = installed.flatMap(w => { const mine = w.world ? worlds.find(p => p.id === w.id) : null; return w.world && !mine ? [] : [mine ? { ...w, name: mine.title.trim().slice(0, 80) || w.name } : w]; });
    return { wallpapers, worlds, state: { available: true, ...state, on: wallpapers.some(w => w.id === state.on) ? state.on : null } };
  };
  fastify.get('/api/wallpapers', async (request, reply) => {
    const id = owner(request, reply); if (!id) return reply;
    return answer(id, saved(await getPref(id, 'wallpapers')));
  });
  fastify.put<{ Body: unknown }>('/api/wallpapers', async (request, reply) => {
    const user = owner(request, reply); if (!user) return reply;
    const body = request.body, invalid = () => reply.code(400).send({ code: 'invalid' });
    if (!record(body) || !Object.keys(body).length || !Object.keys(body).every(k => ['on', 'id', 'settings', 'resume', 'enabled'].includes(k)) || ('enabled' in body && (typeof body.enabled !== 'boolean' || Object.keys(body).length > 1)) || ('resume' in body && typeof body.resume !== 'boolean') || ('id' in body) !== ('settings' in body)) return invalid();
    if (('on' in body && body.on !== null && !(typeof body.on === 'string' && ID.test(body.on))) || ('id' in body && !(typeof body.id === 'string' && ID.test(body.id) && settingsOk(body.settings)))) return invalid();
    if (typeof body.enabled === 'boolean') {
      if (!wallpapersHere()) return reply.code(404).send({ code: 'not_here' });
      // Switching on is the owner's own step in the app; the MCP server marks its calls, and an agent may only switch off.
      if (body.enabled && request.headers['x-girru-memory-reader'] !== undefined) return reply.code(403).send({ code: 'owner_only' });
      // Off also takes the running one from the desktop; worlds and settings stay.
      const was = saved(await getPref(user, 'wallpapers')), next: State = body.enabled ? { ...was, enabled: true } : { ...was, enabled: false, on: null };
      await setPref(user, 'wallpapers', next);
      return answer(user, next);
    }
    if (await closed(user, reply)) return reply;
    const here = await installedWallpapers(), mine = typeof body.id === 'string' && !here.some(w => w.id === body.id) && (await wallpaperWorlds(user)).some(w => w.id === body.id);
    // A world that was not used yet has no copy to run, but its settings can be chosen before.
    if ((typeof body.on === 'string' && !here.some(w => w.id === body.on)) || (typeof body.id === 'string' && !mine && !here.some(w => w.id === body.id))) return reply.code(404).send({ code: 'not_found' });
    if (record(body.settings) && body.settings.time === 'built' && !mine && !here.some(w => w.id === body.id && w.world)) return invalid();
    const state = saved(await getPref(user, 'wallpapers'));
    if ('on' in body) state.on = body.on as string | null;
    if (body.resume === true) state.resume = true; else if (body.resume === false) delete state.resume;
    if (typeof body.id === 'string') state.settings = withSettings(state.settings, body.id, body.settings as Rec);
    await setPref(user, 'wallpapers', state);
    return answer(user, state);
  });
  const failed = (reply: FastifyReply, error: unknown) => { if (error instanceof WorldWallpaperError) return reply.code(error.status).send({ error: error.message, code: error.code }); throw error; };
  // New live wallpaper: an empty world in GenVR, one with an empty white room or a copy of an own one, seen only by its owner. Its settings wait until it is used.
  fastify.post<{ Body: unknown }>('/api/wallpapers/worlds', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (request, reply) => {
    const user = owner(request, reply); if (!user) return reply;
    if (await closed(user, reply)) return reply;
    const b = request.body;
    // An own world itself, without a copy.
    if (record(b) && Object.keys(b).join() === 'world') {
      if (typeof b.world !== 'string' || !ID.test(b.world)) return reply.code(400).send({ code: 'invalid' });
      try { return reply.code(201).send({ world: await makeWallpaperOf(user, b.world) }); } catch (error) { return failed(reply, error); }
    }
    const word = (v: unknown): v is string => typeof v === 'string' && /^[a-z-]{1,40}$/.test(v), keys = record(b) ? Object.keys(b).filter(k => k !== 'settings').sort().join() : '';
    if (!record(b) || !name(b.title) || ('settings' in b && !settingsOk(b.settings)) || !(keys === 'from,title' ? typeof b.from === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(b.from) : keys === 'room,style,title' ? word(b.style) && Number.isInteger(b.room) && (b.room as number) >= 3 && (b.room as number) <= 20 : keys === 'sizeTier,style,title' && word(b.style) && word(b.sizeTier))) return reply.code(400).send({ code: 'invalid' });
    try {
      const world = await createWallpaperWorld(user, { title: b.title.trim(), ...(keys === 'from,title' ? { from: b.from as string } : keys === 'room,style,title' ? { style: b.style as string, room: b.room as number } : { style: b.style as string, sizeTier: b.sizeTier as string }) });
      if (record(b.settings)) { const state = saved(await getPref(user, 'wallpapers')); state.settings = withSettings(state.settings, world.id, b.settings, false); await setPref(user, 'wallpapers', state); }
      return reply.code(201).send({ world });
    } catch (error) { return failed(reply, error); }
  });
  // The row of steps under the open world: only a mark, nothing is built or shown by it.
  fastify.put<{ Params: { id: string }; Body: unknown }>('/api/wallpapers/worlds/:id/step', async (request, reply) => {
    const user = owner(request, reply); if (!user) return reply;
    if (await closed(user, reply)) return reply;
    const b = request.body;
    if (!record(b) || Object.keys(b).join() !== 'step' || !isWallpaperStep(b.step)) return reply.code(400).send({ code: 'invalid' });
    try { await setWallpaperStep(user, request.params.id, b.step); } catch (error) { return failed(reply, error); }
    return answer(user, saved(await getPref(user, 'wallpapers')));
  });
  // Use it: the saved world with the chosen view runs on the desktop. Without a view the last one stays.
  fastify.put<{ Params: { id: string }; Body: unknown }>('/api/wallpapers/worlds/:id', { bodyLimit: 3 * 1024 * 1024 }, async (request, reply) => {
    const user = owner(request, reply); if (!user) return reply;
    if (await closed(user, reply)) return reply;
    const b = request.body;
    if (!record(b) || b.use !== true || !Object.keys(b).every(k => ['use', 'view', 'picture', 'settings'].includes(k)) || ('view' in b && !worldView(b.view)) || ('picture' in b && typeof b.picture !== 'string') || ('settings' in b && !settingsOk(b.settings))) return reply.code(400).send({ code: 'invalid' });
    try { await publishWorldToDesktop(user, request.params.id, { ...('view' in b ? { view: b.view as never } : {}), ...('picture' in b ? { picture: b.picture as string } : {}) }); } catch (error) { return failed(reply, error); }
    const state = saved(await getPref(user, 'wallpapers'));
    state.on = request.params.id; if (record(b.settings)) state.settings = withSettings(state.settings, request.params.id, b.settings);
    await setPref(user, 'wallpapers', state);
    return answer(user, state);
  });
}
