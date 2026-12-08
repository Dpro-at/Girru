/**
 * The avatar library (AV12, STORE-LAYOUT approved by Mohamed 2026-12-06).
 *
 * Avatars that came from the Girru Store sit on this computer, one folder each:
 *   <data>/avatar-library/avatars/<id>/
 *     avatar.json        the Store manifest (name, type, gender, framing, style, expressions…)
 *     cover.webp|png     the card picture
 *     layers/            the layer kit, transparent PNG/WebP, same canvas
 *     layers/expressions/ the expressions and their talking versions
 * The gallery lists them; "use" copies one into an agent as a new avatar version (so Undo and
 * Versions work as for a file). Only 2D layer sets are usable now; 3D comes later with the same manifest.
 * Nothing here reads a path given by a caller: ids are checked, links are never followed.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { dataPath } from '../config/data-root.js';
import { readRegularFile } from './read-regular-file.js';
import { MAX_TALK_BYTES } from './avatar-talk.js';
import { AvatarError, AVATAR_VIEWS, EXPRESSIONS, MAX_LAYERS, MAX_LAYER_BYTES, MAX_LAYER_SET_BYTES, addAvatar, avatarPicture, avatarStatus, layerPart, sniffAvatarImage, type AvatarInfo } from './agent-avatar.js';

const ID = /^(?=[a-z0-9-]{1,64}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
const GENDERS = ['girl', 'boy', 'none'];
const FRAMINGS = ['full-body', 'half-body', 'head'];
const STYLES = ['painted-3d', 'anime', 'flat-2d', 'realistic', 'pixel'];
const TYPES = ['2d-layers', '2d-picture', '3d'];
const MANIFEST_BYTES = 64 * 1024;
const COVER_BYTES = 1024 * 1024;

export interface LibraryAvatar {
  id: string; name: string; summary: string; version: string; updated: string | null; maker: string;
  type: string; gender: string; framing: string; style: string; madeWithAI: boolean;
  expressions: { id: string; label: string; talk: boolean }[];
  /** Where head, half and full sit on the kit canvas (fractions), from the manifest's `canvas` and `crops`. */
  views?: AvatarInfo['views'];
  /** True when Girru can use it now (2D layer sets). */
  usable: boolean;
  /** AVATAR-STORE-01: in the Girru Store, not on this computer yet; using it gets it first. */
  store?: boolean;
}

export const libraryRoot = () => dataPath('avatar-library', 'avatars');

const text = (x: unknown, max: number) => typeof x === 'string' ? x.replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '';
/** A label in the reader's language, else English, else the first one. */
const words = (x: unknown, lang: string, max = 80): string => {
  if (typeof x === 'string') return text(x, max);
  if (!x || typeof x !== 'object' || Array.isArray(x)) return '';
  const m = x as Record<string, unknown>;
  return text(m[lang], max) || text(m.en, max) || text(Object.values(m).find(v => typeof v === 'string'), max);
};

/**
 * The manifest's crop boxes: `canvas: [width, height]` and `crops: { head|half|full: [x, y, w, h] or {x, y, w, h} }`
 * in canvas pixels, kept as fractions; boxes outside the canvas are left out.
 */
export function manifestViews(m: Record<string, unknown>): AvatarInfo['views'] | undefined {
  const c = m.canvas, crops = m.crops as Record<string, unknown> | undefined;
  if (!Array.isArray(c) || c.length !== 2 || !c.every(n => Number.isFinite(n) && n > 0 && n <= 8192) || !crops || typeof crops !== 'object' || Array.isArray(crops)) return undefined;
  const [W, H] = c as number[];
  const out: NonNullable<AvatarInfo['views']> = {};
  for (const view of AVATAR_VIEWS) {
    const b = crops[view] as any;
    const [x, y, w, h] = Array.isArray(b) ? b : b && typeof b === 'object' ? [b.x, b.y, b.w ?? b.width, b.h ?? b.height] : [];
    if (![x, y, w, h].every(n => Number.isFinite(n)) || x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > W || y + h > H) continue;
    const r = (n: number) => Math.round(n * 10000) / 10000;
    out[view] = { x: r(x / W), y: r(y / H), w: r(w / W), h: r(h / H) };
  }
  return Object.keys(out).length ? out : undefined;
}

/** The manifest as Girru shows it; null when it breaks the rules (the folder is then left out). */
export function parseAvatarManifest(raw: unknown, folderId: string, lang = 'en'): LibraryAvatar | null {
  const m = raw as Record<string, unknown>;
  if (!m || typeof m !== 'object' || Array.isArray(m) || m.schema !== 1 || m.kind !== 'avatar' || m.id !== folderId || !ID.test(folderId)) return null;
  const type = String(m.type ?? '');
  if (!TYPES.includes(type)) return null;
  const name = words(m.name, lang);
  if (!name) return null;
  const pick = (v: unknown, list: string[], fallback: string) => typeof v === 'string' && list.includes(v) ? v : fallback;
  const std = new Set<string>(EXPRESSIONS);
  const expressions = (Array.isArray(m.expressions) ? m.expressions : []).slice(0, 40).flatMap((e: any) => {
    if (!e || typeof e !== 'object' || typeof e.id !== 'string' || !std.has(e.id)) return [];
    return [{ id: e.id, label: words(e.label, lang, 40) || e.id, talk: e.talk === true }];
  }).filter((e, i, all) => all.findIndex(x => x.id === e.id) === i);
  return {
    id: folderId, name, summary: words(m.summary, lang, 200), version: text(m.version, 40) || '1.0.0',
    updated: typeof m.updated === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(m.updated) ? m.updated : null,
    maker: text(m.maker, 80), type, gender: pick(m.gender, GENDERS, 'none'), framing: pick(m.framing, FRAMINGS, 'head'),
    style: pick(m.style, STYLES, 'painted-3d'), madeWithAI: m.madeWithAI === true, expressions, usable: type === '2d-layers',
    ...(manifestViews(m) ? { views: manifestViews(m) } : {}),
  };
}

async function realDir(dir: string): Promise<boolean> {
  const st = await fs.lstat(dir).catch(() => null);
  return !!st && st.isDirectory() && !st.isSymbolicLink();
}
async function readFile(dir: string, name: string, limit: number): Promise<Buffer | null> {
  try { return Buffer.from((await readRegularFile(path.join(dir, name), limit, { root: dir })).data); }
  catch { return null; }
}

/** Every avatar in the library (broken folders are left out), sorted by name. */
export async function listLibrary(lang = 'en'): Promise<LibraryAvatar[]> {
  const root = libraryRoot();
  if (!await realDir(root)) return [];
  const out: LibraryAvatar[] = [];
  for (const id of (await fs.readdir(root)).sort().slice(0, 500)) {
    if (!ID.test(id)) continue;
    const dir = path.join(root, id);
    if (!await realDir(dir)) continue;
    const raw = await readFile(dir, 'avatar.json', MANIFEST_BYTES);
    if (!raw) continue;
    try { const a = parseAvatarManifest(JSON.parse(raw.toString('utf8')), id, lang); if (a) out.push(a); } catch { /* not a manifest */ }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

async function entry(id: unknown, lang = 'en'): Promise<{ dir: string; avatar: LibraryAvatar }> {
  if (typeof id !== 'string' || !ID.test(id)) throw new AvatarError(400, 'invalid_avatar');
  const avatar = (await listLibrary(lang)).find(a => a.id === id);
  if (!avatar) throw new AvatarError(404, 'no_avatar');
  return { dir: inLibrary(avatar.id), avatar };
}
/** An avatar's folder: always one level inside the library (the name comes from the folder listing). */
export function inLibrary(name: string): string {
  const root = path.resolve(libraryRoot()), dir = path.resolve(root, name);
  if (!dir.startsWith(root + path.sep) || path.dirname(dir) !== root) throw new AvatarError(400, 'invalid_avatar');
  return dir;
}
const store = () => import('./store-avatars.js');

/**
 * The gallery: the avatars on this computer, then the Girru Store's avatars that are not here yet
 * (`store: true`). A Store avatar with a newer version than the one here is got again when it is used.
 */
export async function listGallery(lang = 'en'): Promise<LibraryAvatar[]> {
  const local = await listLibrary(lang);
  const { readStoreAvatars } = await store();
  const fromStore = (await readStoreAvatars().catch(() => [])).filter(a => !local.some(x => x.id === a.id));
  return [...local, ...fromStore.map(({ package: _p, ...a }) => ({ ...a, store: true }))].sort((a, b) => a.name.localeCompare(b.name));
}

/** The card picture of a library avatar (or of a Store avatar not on this computer yet). */
export async function libraryCover(id: unknown): Promise<{ type: string; data: string }> {
  if (typeof id === 'string' && ID.test(id) && !(await listLibrary()).some(a => a.id === id)) return (await store()).storeAvatarCover(id);
  const { dir } = await entry(id);
  for (const name of ['cover.webp', 'cover.png']) {
    const bytes = await readFile(dir, name, COVER_BYTES);
    const type = bytes && sniffAvatarImage(bytes);
    if (bytes && (type === 'image/webp' || type === 'image/png')) return { type, data: bytes.toString('base64') };
  }
  throw new AvatarError(404, 'no_picture');
}

/**
 * The agent's face for small round pictures everywhere (AV18): the head crop of the avatar in use.
 * A picture or layer set with its own preview/face picture gives that; an avatar from the library gives
 * the library cover (already a head crop); else the cover the version keeps. 3D models have none yet.
 */
export async function agentFace(agentId: string): Promise<{ version: string; type: string; data: string; crop: 'head' | 'body'; box?: { x: number; y: number; w: number; h: number } }> {
  const { current: v } = await avatarStatus(agentId);
  if (!v) throw new AvatarError(404, 'no_avatar');
  if (v.kind === 'model') throw new AvatarError(404, 'no_picture');
  // A kit's face.* is a full-canvas layer, not a head crop: only a picture or a preview.* is shown as it is.
  const own = v.kind === 'picture' || /^preview\./.test(v.file ?? '');
  if (!own && v.info?.source) {
    try { return { version: v.id, ...(await libraryCover(v.info.source)), crop: 'head' }; } catch { /* the library avatar is gone: use the version's own cover */ }
  }
  const p = await avatarPicture(agentId, v.id);
  const head = v.info?.views?.head;
  return own ? { ...p, crop: 'head' } : { ...p, crop: 'body', ...(head ? { box: { x: head.x, y: head.y, w: head.w, h: head.h } } : {}) };
}

/** The layer pictures of a library avatar: layers/ and layers/expressions/, only names of the kit. */
export async function layersOf(dir: string): Promise<{ name: string; data: string }[]> {
  const out: { name: string; data: string }[] = [];
  let total = 0;
  for (const sub of ['layers', path.join('layers', 'expressions')]) {
    const folder = path.join(dir, sub);
    if (!await realDir(folder)) continue;
    for (const name of (await fs.readdir(folder)).sort()) {
      if (!/\.(png|webp|json)$/i.test(name) || !layerPart(name)) continue;
      const bytes = await readFile(folder, name, name.endsWith('.json') ? MAX_TALK_BYTES : MAX_LAYER_BYTES);
      if (!bytes) continue;
      total += bytes.length;
      if (out.length >= MAX_LAYERS || total > MAX_LAYER_SET_BYTES) throw new AvatarError(413, 'too_large');
      out.push({ name, data: bytes.toString('base64') });
    }
  }
  return out;
}

/** Puts a library avatar in use for an agent (a new avatar version; the old one stays for Undo). */
export async function useLibraryAvatar(agentId: string, id: unknown, lang = 'en') {
  if (typeof id === 'string' && ID.test(id)) {
    // From the Store: get it first when it is not here, or when the Store has a newer version of it.
    const { readStoreAvatars, installedFromStore, installStoreAvatar } = await store();
    const here = (await listLibrary(lang)).some(a => a.id === id);
    const listed = here ? (await readStoreAvatars().catch(() => [])).find(a => a.id === id) : null;
    if (!here || (listed && installedFromStore(id) && installedFromStore(id)!.version !== listed.version)) await installStoreAvatar(id);
  }
  const { dir, avatar } = await entry(id, lang);
  if (!avatar.usable) throw new AvatarError(409, 'not_usable_yet', 'Only 2D layer avatars can be used now.');
  const layers = await layersOf(dir);
  if (!layers.length) throw new AvatarError(404, 'no_layers');
  const info: AvatarInfo = { source: avatar.id, name: avatar.name, type: avatar.type, gender: avatar.gender, framing: avatar.framing, style: avatar.style, expressions: avatar.expressions, ...(avatar.views ? { views: avatar.views } : {}) };
  return addAvatar(agentId, { kind: 'layers', label: avatar.name, layers }, { info });
}

/** A random usable library avatar for an agent that has none yet (AV12: new agents get one). */
export async function giveRandomAvatar(agentId: string, gender?: unknown, random = Math.random) {
  const status = await avatarStatus(agentId);
  if (status.current || status.versions.length) return { given: false as const, status };
  const all = (await listLibrary()).filter(a => a.usable && (typeof gender !== 'string' || !GENDERS.includes(gender) || a.gender === gender));
  if (!all.length) return { given: false as const, status };
  const pick = all[Math.floor(random() * all.length) % all.length];
  const r = await useLibraryAvatar(agentId, pick.id);
  return { given: true as const, avatar: pick.id, ...r };
}
