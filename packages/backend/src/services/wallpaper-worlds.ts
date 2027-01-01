/**
 * Live wallpapers made in GenVR (GenVR › My work › Wallpapers). The world itself is a normal GenVR work of the owner;
 * one row here says that it is a wallpaper. "Use it" writes a copy of the saved world with the chosen view to
 * <data folder>/wallpapers/<id>/, because the desktop window has no sign-in and reads only that folder.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { dataPath } from '../config/data-root.js';
import { getPref } from '../repositories/user-prefs.js';
import { q, sql, sqliteSync, one, type Step } from '../repositories/sql-steps.js';
import type { ToolExecutionContext } from '../tools/types.js';
import { bundledSkillFolder } from './avatar-design.js';
import { avatarStatus } from './agent-avatar.js';
import { listLibrary } from './avatar-library.js';
import { insertWork, workMaker } from './genvr-work.js';
import { wallpapersHere } from './wallpaper-switch.js';

export const MAKER_SKILL = 'live-wallpaper-maker';
export type WorldWhat = 'world' | 'room';
/** The way to a finished wallpaper, shown under the open world. Every step can be opened at any time. */
export const WALLPAPER_STEPS = ['plan', 'build', 'movement', 'agents', 'ready'] as const;
export type WallpaperStep = typeof WALLPAPER_STEPS[number];
export interface WallpaperSteps { now: WallpaperStep; done: WallpaperStep[] }
export const isWallpaperStep = (v: unknown): v is WallpaperStep => WALLPAPER_STEPS.includes(v as WallpaperStep);
/** Where the small people of a painted room live: a point of the room picture and how deep in the room it lies. */
export const PLACE_KINDS = ['sit', 'look', 'home', 'throw', 'bin'] as const;
export const MAX_PLACES = 12;
export interface WallpaperPlace { kind: typeof PLACE_KINDS[number]; at: [number, number]; depth: number; high?: number }
export type Spot = [number, number, number];
/** `fov` is the height of the picture in degrees; without it the usual one of GenVR. */
export interface WorldView { position: Spot; target: Spot; fov?: number }
export interface WallpaperWorld { id: string; title: string; what: WorldWhat; style: string | null; updatedAt: string | null; ready: boolean; steps: WallpaperSteps; /** The kinds of its places for agents. */ places: WallpaperPlace['kind'][] }
export class WorldWallpaperError extends Error { constructor(readonly status: number, readonly code: string, message: string) { super(message); } }

/** The folder name of a wallpaper: small letters, so it is the same on every system. */
const ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const record = (x: unknown): x is Record<string, any> => typeof x === 'object' && x !== null && !Array.isArray(x);
const spot = (v: unknown): v is Spot => Array.isArray(v) && v.length === 3 && v.every(n => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 100000);
export const worldView = (v: unknown): v is WorldView => record(v) && Object.keys(v).every(k => k === 'position' || k === 'target' || k === 'fov') && (v.fov === undefined || (typeof v.fov === 'number' && v.fov >= 5 && v.fov <= 120)) && spot(v.position) && spot(v.target) && v.position.some((n, i) => Math.abs(n - v.target[i]) > 0.001);
const JPEG = 'data:image/jpeg;base64,', MAX_PICTURE = 2 * 1024 * 1024;

let ready: Promise<void> | null = null;
async function table() {
  if (q.dialect !== 'sqlite') throw new WorldWallpaperError(409, 'unsupported_store', 'Wallpapers from GenVR need the local database.');
  ready ??= q.run('CREATE TABLE IF NOT EXISTS genvr_wallpapers (user_id TEXT NOT NULL, project_id TEXT NOT NULL, what TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(user_id,project_id))')
    .then(() => q.all<{ name: string }>('PRAGMA table_info(genvr_wallpapers)')).then(async columns => { for (const name of ['steps', 'places']) if (!columns.some(c => c.name === name)) await q.run(`ALTER TABLE genvr_wallpapers ADD COLUMN ${name} TEXT`); });
  try { await ready; } catch (error) { ready = null; throw error; }
}
const hasProjects = async () => !!await q.one("SELECT 1 AS found FROM sqlite_master WHERE type='table' AND name='genvr_projects'");
/** Where the work stands; a wallpaper without a saved step starts with the plan. */
function readSteps(saved: string | null | undefined): WallpaperSteps {
  try { const v = JSON.parse(saved ?? '') as unknown; if (record(v) && isWallpaperStep(v.now)) return { now: v.now, done: WALLPAPER_STEPS.filter(s => Array.isArray(v.done) && v.done.includes(s)) }; } catch { /* starts new */ }
  return { now: 'plan', done: [] };
}
const folder = (id: string) => path.join(dataPath('wallpapers'), id);

/** Every GenVR work of the owner that is a wallpaper; ready = it was used once, so it can run on the desktop. */
export async function wallpaperWorlds(userId: string): Promise<WallpaperWorld[]> {
  if (q.dialect !== 'sqlite') return [];
  await table(); if (!await hasProjects()) return [];
  const rows = await q.all<{ id: string; title: string; what: string; style: string | null; updatedAt: string | null; steps: string | null; places: string | null }>("SELECT p.id,p.title,w.what,w.steps,w.places,json_extract(p.document,'$.world.style.base') AS style,p.updated_at AS updatedAt FROM genvr_wallpapers w JOIN genvr_projects p ON p.user_id=w.user_id AND p.id=w.project_id WHERE w.user_id=? ORDER BY COALESCE(p.updated_at,'') DESC, p.id LIMIT 200", userId);
  return Promise.all(rows.map(async r => ({ id: r.id, title: r.title.slice(0, 200), what: r.what === 'room' ? 'room' as const : 'world' as const, style: r.style, updatedAt: r.updatedAt, ready: ID.test(r.id) && await fs.stat(path.join(folder(r.id), 'world.json')).then(s => s.isFile(), () => false), steps: readSteps(r.steps), places: savedPlaces(r.places).map(p => p.kind) })));
}

export type NewWorld = { title: string } & ({ /** A new world; it always starts empty. */ style: string; sizeTier: string } | { /** The same with an empty white room in the middle; metres from wall to wall. */ style: string; room: number } | { /** A copy of one of the owner's worlds; that one stays as it is. */ from: string });
/** New live wallpaper: makes the world in GenVR and marks it. */
export async function createWallpaperWorld(userId: string, input: NewWorld, maker = workMaker): Promise<WallpaperWorld> {
  await table();
  const sdk = await maker(); if (!sdk || !await hasProjects()) throw new WorldWallpaperError(409, 'genvr_unavailable', 'GenVR is not on this computer yet.');
  let source: Record<string, any> | null = null;
  if ('from' in input) {
    const row = await q.one<{ document: string }>('SELECT document FROM genvr_projects WHERE user_id=? AND id=?', userId, input.from);
    source = row ? JSON.parse(row.document) as Record<string, any> : null;
    if (!source || source.lab || (source.kind ?? 'game') !== 'game') throw new WorldWallpaperError(404, 'not_found', 'There is no GenVR world with this id.');
  }
  let project: Record<string, any>;
  try {
    project = sdk.createWork({ kind: 'game', title: input.title, style: source ? source.world.style.base : (input as { style: string }).style, starter: 'empty', sizeTier: source ? source.world.sizeTier : 'sizeTier' in input ? input.sizeTier : 'compact', ...('room' in input ? { room: { size: input.room } } : {}), play: { view: 'free', moves: [], devices: ['computer'], orientation: 'landscape' } });
    if (source) project = { ...project, world: { ...source.world, experienceId: project.world.experienceId }, terrainChunks: source.terrainChunks ?? [], assets: source.assets ?? [], ...(source.avatarBodies ? { avatarBodies: source.avatarBodies } : {}), ...(source.madeMoves ? { madeMoves: source.madeMoves } : {}) };
  } catch { throw new WorldWallpaperError(400, 'invalid_input', 'This look or this size does not exist.'); }
  const what: WorldWhat = 'room' in input ? 'room' : 'world';
  await sql().tx(() => insertWork(userId, project));
  // A copy of a world is built already.
  const steps: WallpaperSteps = source ? { now: 'build', done: ['plan'] } : { now: 'plan', done: [] };
  await q.run('INSERT INTO genvr_wallpapers(user_id,project_id,what,steps) VALUES(?,?,?,?)', userId, project.id, what, JSON.stringify(steps));
  return { id: project.id, title: project.title, what, style: project.world.style.base, updatedAt: new Date().toISOString(), ready: false, steps, places: [] };
}
/** An own world itself becomes a live wallpaper: nothing is copied, nothing in it changes. Doing it twice is fine. */
export async function makeWallpaperOf(userId: string, projectId: string): Promise<WallpaperWorld> {
  await table();
  const row = await hasProjects() ? await q.one<{ kind: string | null; lab: number }>("SELECT json_extract(document,'$.kind') AS kind, json_type(document,'$.lab') IS NOT NULL AS lab FROM genvr_projects WHERE user_id=? AND id=?", userId, projectId) : null;
  if (!row || row.lab || (row.kind ?? 'game') !== 'game' || !ID.test(projectId)) throw new WorldWallpaperError(404, 'not_found', 'There is no GenVR world with this id.');
  // The world is built already, like a copy of one.
  await q.run('INSERT OR IGNORE INTO genvr_wallpapers(user_id,project_id,what,steps) VALUES(?,?,?,?)', userId, projectId, 'world', JSON.stringify({ now: 'build', done: ['plan'] }));
  return (await wallpaperWorlds(userId)).find(w => w.id === projectId)!;
}
export async function isWallpaperWorld(userId: string, projectId: string): Promise<boolean> {
  if (q.dialect !== 'sqlite') return false;
  await table(); return !!await q.one('SELECT 1 AS found FROM genvr_wallpapers WHERE user_id=? AND project_id=?', userId, projectId);
}
export async function wallpaperSteps(userId: string, projectId: string): Promise<WallpaperSteps> {
  if (!await isWallpaperWorld(userId, projectId)) throw new WorldWallpaperError(404, 'not_found', 'There is no GenVR wallpaper with this id.');
  return readSteps((await q.one<{ steps: string | null }>('SELECT steps FROM genvr_wallpapers WHERE user_id=? AND project_id=?', userId, projectId))?.steps);
}
/** Opens a step. Going forward, the step left behind is done; a step that was jumped over is not. */
export async function setWallpaperStep(userId: string, projectId: string, step: WallpaperStep): Promise<WallpaperSteps> {
  const at = await wallpaperSteps(userId, projectId), order = (s: WallpaperStep) => WALLPAPER_STEPS.indexOf(s);
  const next: WallpaperSteps = { now: step, done: WALLPAPER_STEPS.filter(s => at.done.includes(s) || (s === at.now && order(step) > order(s))) };
  await q.run('UPDATE genvr_wallpapers SET steps=? WHERE user_id=? AND project_id=?', JSON.stringify(next), userId, projectId);
  return next;
}
const share = (v: unknown, max = 1): v is number => typeof v === 'number' && v >= 0 && v <= max;
function readPlaces(v: unknown): WallpaperPlace[] | null {
  if (!Array.isArray(v) || v.length > MAX_PLACES) return null;
  const list = v.map(p => record(p) && PLACE_KINDS.includes(p.kind) && Array.isArray(p.at) && p.at.length === 2 && p.at.every(n => share(n)) && share(p.depth, 3.8) && (p.high === undefined || (p.kind === 'home' && share(p.high) && p.high > 0))
    ? { kind: p.kind as WallpaperPlace['kind'], at: [p.at[0], p.at[1]] as [number, number], depth: p.depth, ...(p.high === undefined ? {} : { high: p.high as number }) } : null);
  return list.every(p => p !== null) && ['throw', 'bin'].every(kind => list.filter(p => p!.kind === kind).length < 2) ? list as WallpaperPlace[] : null;
}
function savedPlaces(saved: string | null | undefined): WallpaperPlace[] { try { return readPlaces(JSON.parse(saved ?? '[]')) ?? []; } catch { return []; } }
export async function wallpaperPlaces(userId: string, projectId: string): Promise<WallpaperPlace[]> {
  if (!await isWallpaperWorld(userId, projectId)) throw new WorldWallpaperError(404, 'not_found', 'There is no GenVR wallpaper with this id.');
  const row = await q.one<{ places: string | null }>('SELECT places FROM genvr_wallpapers WHERE user_id=? AND project_id=?', userId, projectId);
  return savedPlaces(row?.places);
}
export async function setWallpaperPlaces(userId: string, projectId: string, value: unknown): Promise<WallpaperPlace[]> {
  const places = readPlaces(value);
  if (!places) throw new WorldWallpaperError(400, 'invalid_places', `At most ${MAX_PLACES} places, each with kind, at (two shares from 0 to 1) and depth (0 to 3.8); high only for a home; one throw and one bin.`);
  await wallpaperPlaces(userId, projectId);
  await q.run('UPDATE genvr_wallpapers SET places=? WHERE user_id=? AND project_id=?', JSON.stringify(places), userId, projectId);
  return places;
}
/** The wallpaper whose own chat this run is: only the chat's agent, in the owner's own chat. */
function* wallpaperOfChatStep(c: ToolExecutionContext): Step<string | null> {
  if (!wallpapersHere() || !c.userId || !c.agentId || !c.sessionId || c.chatPlan !== true || c.toolPolicy || c.taskId || c.taskRun || c.delegation || c.delegatedFrom?.length) return null;
  const row = yield* one<{ id: string }>("SELECT w.project_id AS id FROM genvr_worlds g JOIN genvr_wallpapers w ON w.user_id=g.user_id AND w.project_id=g.project_id JOIN chat_sessions s ON s.id=g.chat_conversation_id AND s.user_id=g.user_id JOIN users u ON u.id=g.user_id JOIN user_prefs f ON f.user_id=g.user_id AND f.key='wallpapers' AND json_extract(f.value,'$.enabled')=1 WHERE g.chat_conversation_id=? AND g.user_id=? AND u.role='owner' AND s.archived_at IS NULL AND s.agent_id=?", c.sessionId, c.userId, c.agentId);
  return row?.id ?? null;
}
export async function wallpaperOfChat(c: ToolExecutionContext) { try { return await sql().read(wallpaperOfChatStep(c)); } catch { return null; } }
export const wallpaperMaker = async (c: ToolExecutionContext) => !!await wallpaperOfChat(c);
export function wallpaperMakerSync(c: ToolExecutionContext) { try { return !!sqliteSync(wallpaperOfChatStep(c)); } catch { return false; } }
/** The chat beside a wallpaper works with the wallpaper skill; other places keep their chat as it is. */
export async function wallpaperChat(userId: string, projectId: string, conversationId: string | null): Promise<void> {
  if (!conversationId || !wallpapersHere() || (await getPref(userId, 'wallpapers') as { enabled?: unknown } | undefined)?.enabled !== true || !await isWallpaperWorld(userId, projectId)) return;
  const row = await q.one<{ skill: string | null }>('SELECT skill FROM chat_sessions WHERE id=? AND user_id=?', conversationId, userId); if (!row || row.skill) return;
  if (!await bundledSkillFolder(MAKER_SKILL)) return; // the agent loads it with guide_read: this chat works in the world's folder
  await q.run('UPDATE chat_sessions SET skill=? WHERE id=? AND user_id=? AND skill IS NULL', MAKER_SKILL, conversationId, userId);
}

/** The dark characters Girru brings along (the avatar set "Dark wardrobe"). Light heads move in first: an all-black one is lost in front of a night window. */
const DARK = [90, 86, 80, 85, 87, 89, 84, 82, 79, 83, 77, 81, 78, 88].map(n => `dark-wardrobe/c${n}`);
/** Who each one is in the small room: the 3D character the agent already wears, else a dark one nobody else has. */
export function castCharacters(worn: readonly (string | null)[]): { agents: string[]; me: string } {
  const free = DARK.filter(c => !worn.includes(c)), next = () => free.shift() ?? DARK[0];
  return { agents: worn.map(c => c ?? next()), me: next() };
}
async function characters(agentIds: string[]) {
  const sets = new Map((await listLibrary().catch(() => [])).flatMap(a => a.fromSet && /^(?:dark-wardrobe|midnight)$/.test(a.fromSet.id) && /^c\d{1,2}$/.test(a.fromSet.option) ? [[a.id, `${a.fromSet.id}/${a.fromSet.option}`] as const] : []));
  return castCharacters(await Promise.all(agentIds.map(async id => sets.get((await avatarStatus(id).catch(() => null))?.current?.info?.source ?? '') ?? null)));
}

/** Use it: the saved world, its view, its picture and who lives in it become a wallpaper folder. Without a view it keeps the old one. */
export async function publishWorldToDesktop(userId: string, id: string, change: { view?: WorldView; picture?: string }): Promise<void> {
  if (!ID.test(id) || !await isWallpaperWorld(userId, id)) throw new WorldWallpaperError(404, 'not_found', 'There is no GenVR wallpaper with this id.');
  const row = await q.one<{ id: string; title: string; document: string; revision: number }>('SELECT id,title,document,revision FROM genvr_projects WHERE user_id=? AND id=?', userId, id);
  if (!row || !ID.test(row.id)) throw new WorldWallpaperError(404, 'not_found', 'There is no GenVR wallpaper with this id.');
  let picture: Buffer | null = null;
  if (change.picture !== undefined) {
    picture = change.picture.startsWith(JPEG) && change.picture.length <= MAX_PICTURE ? Buffer.from(change.picture.slice(JPEG.length), 'base64') : null;
    if (!picture || picture.length < 4 || picture[0] !== 0xff || picture[1] !== 0xd8 || picture[2] !== 0xff) throw new WorldWallpaperError(415, 'invalid_picture', 'The picture must be a JPEG.');
  }
  const project = JSON.parse(row.document) as Record<string, any>, dir = folder(row.id); // the folder is named after the saved world, not after the request
  const old = await fs.readFile(path.join(dir, 'wallpaper.json'), 'utf8').then(t => JSON.parse(t) as unknown, () => null).catch(() => null);
  const view = change.view ?? (record(old) && worldView(old.view) ? old.view : null);
  const members = await q.all<{ id: string; name: string; avatar: number }>('SELECT a.id,a.name,l.avatar FROM genvr_members m JOIN agents_config a ON a.id=m.agent_id JOIN genvr_agent_looks l ON l.user_id=m.user_id AND l.agent_id=m.agent_id WHERE m.user_id=? AND m.project_id=? ORDER BY a.id LIMIT 24', userId, id).catch(() => []);
  // Nobody was put in it yet: the first agents of the team, so "My agents" shows somebody.
  const team = members.length ? members : await q.all<{ id: string; name: string; avatar: number }>("SELECT id,name,0 AS avatar FROM agents_config WHERE id<>'small-local-agent' ORDER BY is_primary DESC,id LIMIT 6").catch(() => []);
  const cast = await characters(team.map(a => a.id));
  const people = team.map((a, i) => ({ id: a.id, name: a.name.slice(0, 60), avatar: members.length ? a.avatar : i % 8, character: cast.agents[i] }));
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const write = async (name: string, data: string | Buffer) => { const temp = path.join(dir, `${randomUUID()}.tmp`); await fs.writeFile(temp, data, { mode: 0o600, flag: 'wx' }); await fs.rename(temp, path.join(dir, name)); };
  await write('world.json', JSON.stringify({ world: project.world, terrainChunks: project.terrainChunks ?? [], assets: project.assets ?? [], madeMoves: project.madeMoves ?? [], people, me: { character: cast.me }, places: await wallpaperPlaces(userId, id), view }));
  if (picture) await write('cover.jpg', picture);
  await write('wallpaper.json', JSON.stringify({ format: 1, id: row.id, name: row.title.trim().slice(0, 80), by: '', world: true, version: randomUUID().slice(0, 8), revision: row.revision, settings: ['weather', 'agents', 'me', 'view'], ...(view ? { view } : {}) }));
}
