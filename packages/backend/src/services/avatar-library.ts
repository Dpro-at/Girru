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
 * Versions work as for a file).
 * AV17 (AVATAR-ONE-01): one library for 2D and 3D. Files people upload land here too (folders own-<hex>, `own: true`),
 * a 3D item is a GLB/VRM model, and GenVR's own bodies (robot, classic, … warrior) are built-in 3D items GenVR draws.
 * Nothing here reads a path given by a caller: ids are checked, links are never followed.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { CHARACTER_PACK, CHARACTER_SETS, CHARACTER_ZIP, CHARACTER_ZIPS_BEFORE } from './downloads/characters.js';
import { dataPath } from '../config/data-root.js';
import { readRegularFile } from './read-regular-file.js';
import { MAX_TALK_BYTES } from './avatar-talk.js';
import { randomBytes } from 'node:crypto';
import { RIG_PARTS, collectionOf, motionSpec, type MotionSpec } from './agent-avatar.js';
import { AvatarError, AVATAR_VIEWS, EXPRESSIONS, MAX_LAYERS, MAX_LAYER_BYTES, MAX_LAYER_SET_BYTES, MAX_MODEL_BYTES, MAX_PICTURE_BYTES, addAvatar, avatarPicture, avatarStatus, expressionsOf, isBinaryGltf, layerPart, prepareAvatar, sniffAvatarImage, type AddInput, type AvatarInfo } from './agent-avatar.js';

const ID = /^(?=[a-z0-9-]{1,64}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
const GENDERS = ['girl', 'boy', 'none'];
const FRAMINGS = ['full-body', 'half-body', 'head'];
const STYLES = ['painted-3d', 'anime', 'flat-2d', 'realistic', 'pixel'];
const TYPES = ['2d-layers', '2d-picture', '3d'];
const FIGURES = ['person', 'animal', 'robot', 'creature', 'other'];
const MANIFEST_BYTES = 64 * 1024;
const MAX_OWN = 300;
/** GenVR's own bodies as built-in 3D library items (board AV17: Pixel 3D and Smooth 3D). */
export const GENVR_LIBRARY: LibraryAvatar[] = ([
  ['robot', 'Standard robot', 'pixel', 'none'], ['classic', 'Classic', 'pixel', 'none'], ['simple', 'Simple', 'pixel', 'none'], ['starter', 'Starter', 'pixel', 'none'],
  ['warrior', 'Warrior', 'anime', 'boy'],
] as const).map(([body, name, style, gender]) => ({
  id: `genvr-${body}`, name, summary: 'A GenVR body', version: '1.0.0', updated: null, maker: 'GenVR', type: '3d', gender, framing: 'full-body', style,
  madeWithAI: false, expressions: [], usable: true, body, format: 'GenVR',
}));
const COVER_BYTES = 1024 * 1024;

interface FromSet { id: string; name: string; option: string; character: string; style: string | null }

function avatarSetOrigin(raw: unknown): FromSet | undefined {
  const x = raw as FromSet | null;
  if (!x || typeof x !== 'object' || !ID.test(x.id ?? '') || !ID.test(x.option ?? '') ||
      !ID.test(x.character ?? '') || (x.style !== null && !ID.test(x.style ?? '')) ||
      typeof x.name !== 'string' || !x.name.trim() || x.name.length > 80) return;
  return {id:x.id,name:x.name,option:x.option,character:x.character,style:x.style};
}

export interface LibraryAvatar {
  id: string; name: string; summary: string; version: string; updated: string | null; maker: string;
  type: string; gender: string; framing: string; style: string; madeWithAI: boolean;
  expressions: { id: string; label: string; talk: boolean }[];
  /** Where head, half and full sit on the kit canvas (fractions), from the manifest's `canvas` and `crops`. */
  views?: AvatarInfo['views'];
  /** True when Girru can use it now. */
  usable: boolean;
  /** AV17: uploaded by the owner (the gallery's Yours group). */
  own?: boolean;
  /** AV17: one of GenVR's own bodies, built in (no folder); GenVR draws it. */
  body?: string;
  /** Store layout by owner: what the character is, and whether it shows a real person or animal. */
  figure?: string;
  portrays?: 'fictional' | 'real';
  /** Store layout by owner: who added it to the Store. */
  owner?: { id: string; name: string };
  /** AV17: a 3D model's file kind (GLB or VRM); AV19: GenVR for a character saved in GenVR's avatar editor. */
  format?: string;
  /** AV19: a 3D model with a skeleton moves in worlds; without one it stands still. */
  moves?: boolean;
  /** AV19: made in GenVR (its character importer or editor). */
  from?: 'genvr';
  /** AVATAR-STORE-01: in the Girru Store, not on this computer yet; using it gets it first. */
  store?: boolean;
  /** AVATAR-2D-MOTION-01: played by Girru's 2D motion engine (data only: an engine and a character it knows). */
  motion?: MotionSpec;
  /** AVATAR-2D-MOTION-01: one choice of a collection (Shapes, Stick Figures, ASCII Souls): the gallery shows one card for it. */
  collection?: { id: string; name: string };
  fromSet?: FromSet;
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
function storeOwner(v: unknown): { id: string; name: string } | null {
  const o = v as { id?: unknown; name?: unknown } | null;
  if (!o || typeof o !== 'object' || typeof o.id !== 'string' || !ID.test(o.id)) return null;
  const name = text(o.name, 80);
  return name ? { id: o.id, name } : null;
}

export function parseAvatarManifest(raw: unknown, folderId: string, lang = 'en'): LibraryAvatar | null {
  const m = raw as Record<string, unknown>;
  if (!m || typeof m !== 'object' || Array.isArray(m) || m.schema !== 1 || m.kind !== 'avatar' || m.id !== folderId || !ID.test(folderId)) return null;
  const type = String(m.type ?? '');
  if (!TYPES.includes(type)) return null;
  const name = words(m.name, lang);
  if (!name) return null;
  // Only folders Girru made from an upload count as the owner's own (a Store manifest cannot claim it).
  const own = m.own === true && /^own-[a-f0-9]{10}$/.test(folderId);
  // AV19: a character saved in GenVR's avatar editor is a recipe GenVR draws, not a file; an agent can't use it here yet.
  const recipe = own && type === '3d' && m.format === 'GenVR' && m.from === 'genvr';
  const pick = (v: unknown, list: string[], fallback: string) => typeof v === 'string' && list.includes(v) ? v : fallback;
  const std = new Set<string>(EXPRESSIONS);
  const expressions = (Array.isArray(m.expressions) ? m.expressions : []).slice(0, 40).flatMap((e: any) => {
    if (!e || typeof e !== 'object' || typeof e.id !== 'string' || !std.has(e.id)) return [];
    return [{ id: e.id, label: words(e.label, lang, 40) || e.id, talk: e.talk === true }];
  }).filter((e, i, all) => all.findIndex(x => x.id === e.id) === i);
  const fromSet = type === '3d' && own && storeOwner(m.owner)?.id === 'girru' ? avatarSetOrigin(m.fromSet) : undefined;
  return {
    ...(fromSet ? { fromSet } : {}),
    id: folderId, name, summary: words(m.summary, lang, 200), version: text(m.version, 40) || '1.0.0',
    updated: typeof m.updated === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(m.updated) ? m.updated : null,
    maker: text(m.maker, 80), type, gender: pick(m.gender, GENDERS, 'none'), framing: pick(m.framing, FRAMINGS, 'head'),
    style: pick(m.style, STYLES, own ? '' : 'painted-3d'), madeWithAI: m.madeWithAI === true, expressions, usable: !recipe,
    ...(own ? { own: true } : {}), ...(type === '3d' && (m.format === 'GLB' || m.format === 'VRM' || recipe) ? { format: m.format as string } : {}),
    ...(manifestViews(m) ? { views: manifestViews(m) } : {}),
    ...(typeof m.figure === 'string' && FIGURES.includes(m.figure) ? { figure: m.figure } : {}),
    ...(m.portrays === 'real' || m.portrays === 'fictional' ? { portrays: m.portrays } : {}),
    ...(storeOwner(m.owner) ? { owner: storeOwner(m.owner)! } : {}),
    ...(type === '3d' && typeof m.moves === 'boolean' ? { moves: m.moves } : {}),
    ...(own && m.from === 'genvr' ? { from: 'genvr' as const } : {}),
    ...(type === '2d-layers' && !own && motionSpec(m.motion) ? { motion: motionSpec(m.motion)! } : {}),
    ...(type === '2d-layers' && !own && collectionOf(m.collection) ? { collection: collectionOf(m.collection)! } : {}),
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

// Downloads installs a verified ZIP by renaming the whole folder. Forget/Restore
// moves the same folder, so the gallery never needs to copy the pack.
let checkedReceipt: string | undefined;
export async function packRoot(): Promise<string | null> {
  const parent = dataPath('downloads');
  const dir = path.join(parent, CHARACTER_PACK);
  if (!await realDir(parent) || !await realDir(dir)) return null;
  // The receipt contains thousands of file records. Read it once per install,
  // not once for every thumbnail. A replacement or removal invalidates the cache.
  const stat = await fs.lstat(path.join(dir, 'item.json')).catch(() => null);
  if (!stat?.isFile()) return null;
  const stamp = [dir, stat.dev, stat.ino, stat.ctimeMs, stat.mtimeMs, stat.size].join(':');
  if (checkedReceipt !== stamp) {
    const receipt = await readFile(dir, 'item.json', 4 * 1024 * 1024);
    if (!receipt) return null;
    try {
      const record = JSON.parse(receipt.toString('utf8'));
      if (record.id !== CHARACTER_PACK || ![CHARACTER_ZIP, ...CHARACTER_ZIPS_BEFORE].some(zip => zip.sha256 === record.sha256 && zip.bytes === record.bytes)) return null;
      checkedReceipt = stamp;
    } catch { return null; }
  }
  const files = path.join(dir, 'files');
  return await realDir(files) ? files : null;
}

/** The 3D avatar sets that came with the characters, or null when they are not on this computer. */
export async function packSetsRoot(): Promise<string | null> {
  const files = await packRoot();
  if (!files) return null;
  const dir = path.join(files, CHARACTER_SETS);
  return await realDir(dir) ? dir : null;
}

async function readEntry(root: string, id: string, lang: string, packed: boolean) {
  if (!ID.test(id)) return null;
  const dir = path.join(root, id);
  if (!await realDir(dir)) return null;
  const raw = await readFile(dir, 'avatar.json', MANIFEST_BYTES);
  if (!raw) return null;
  try {
    const avatar = parseAvatarManifest(JSON.parse(raw.toString('utf8')), id, lang);
    if (!avatar || (packed && (avatar.own || avatar.motion?.character !== id))) return null;
    return { dir, avatar };
  } catch { return null; }
}

/** Local installs win over downloaded characters with the same id. */
export async function listLibrary(lang = 'en'): Promise<LibraryAvatar[]> {
  const out = new Map<string, LibraryAvatar>();
  const local = libraryRoot();
  for (const root of [local, await packRoot()]) {
    if (!root || !await realDir(root)) continue;
    const ids = (await fs.readdir(root).catch(() => [] as string[])).sort().slice(0, 1000);
    for (let i = 0; i < ids.length; i += 16) {
      const entries = await Promise.all(ids.slice(i, i + 16).map(id => readEntry(root, id, lang, root !== local)));
      for (const item of entries) if (item && !out.has(item.avatar.id)) out.set(item.avatar.id, item.avatar);
    }
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

// A request selects an existing directory by exact name. Only a name returned
// by the filesystem can become a path, even on case-insensitive filesystems.
async function lookupIn(root: string, id: string, lang: string, packed: boolean) {
  if (!ID.test(id) || !await realDir(root)) return null;
  const entries = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
  const match = entries.find(item => item.name === id && item.isDirectory());
  return match ? readEntry(root, match.name, lang, packed) : null;
}

async function lookup(id: string, lang = 'en') {
  const found = await lookupIn(libraryRoot(), id, lang, false);
  if (found) return found;
  const pack = await packRoot();
  return pack ? lookupIn(pack, id, lang, true) : null;
}

async function entry(id: unknown, lang = 'en'): Promise<{ dir: string; avatar: LibraryAvatar }> {
  if (typeof id !== 'string' || !ID.test(id)) throw new AvatarError(400, 'invalid_avatar');
  const found = await lookup(id, lang);
  if (!found) throw new AvatarError(404, 'no_avatar');
  return found;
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
  return [...local, ...fromStore.map(({ package: _p, ...a }) => ({ ...a, store: true })), ...GENVR_LIBRARY].sort((a, b) => a.name.localeCompare(b.name));
}

// A preview never creates an agent version. Only read fixed WebP parts from the verified pack.
export async function previewRig(id: string) {
  if (id !== 'rin' && id !== 'maple') throw new AvatarError(404, 'no_picture');
  const root = await packRoot();
  const entry = root && await readEntry(root, id, 'en', true);
  if (!entry || entry.avatar.motion?.engine !== 'painted') throw new AvatarError(404, 'no_picture');
  const dir = path.join(entry.dir, 'layers');
  if (!await realDir(dir)) throw new AvatarError(404, 'no_picture');
  const images: Record<string, string> = {};
  let total = 0;
  for (const part of RIG_PARTS) {
    const bytes = await readFile(dir, part + '.webp', MAX_LAYER_BYTES);
    if (!bytes || sniffAvatarImage(bytes) !== 'image/webp') throw new AvatarError(404, 'no_picture');
    if ((total += bytes.length) > MAX_LAYER_SET_BYTES) throw new AvatarError(413, 'too_large');
    images[part] = bytes.toString('base64');
  }
  return { images };
}

/** The card picture of a library avatar (or of a Store avatar not on this computer yet). */
/** A library card's picture. */
type Cover = { type: string; data: string; /** Where the head is in a 3D character's full-body picture. */ box?: NonNullable<NonNullable<AvatarInfo['views']>['head']> };
export async function libraryCover(id: unknown): Promise<Cover> {
  if (typeof id !== 'string' || !ID.test(id)) throw new AvatarError(400, 'invalid_avatar');
  const found = await lookup(id);
  if (!found) return (await store()).storeAvatarCover(id);
  const { dir } = found;
  for (const name of ['cover.webp', 'cover.png', 'cover.jpg']) {
    const bytes = await readFile(dir, name, COVER_BYTES);
    const type = bytes && sniffAvatarImage(bytes);
    if (bytes && type) return { type, data: bytes.toString('base64'), ...await headIn(dir, found.avatar) };
  }
  const set = found.avatar.fromSet;
  if (set) return { ...await setCover(dir, set.id), ...await headIn(dir, found.avatar) };
  throw new AvatarError(404, 'no_picture');
}

/** Where a full figure starts and how much of the picture it fills: the pictures of the avatar sets, and GenVR's portraits. */
const SET_FIGURE = [.087, .828] as const, GENVR_FIGURE = [.071, .893] as const;
const modelHeads = new Map<string, number | null>();
/** The head of a 3D character in its full-body picture: the box its set gives, else worked out from its head joint. */
async function headIn(dir: string, avatar: LibraryAvatar): Promise<{ box?: NonNullable<NonNullable<AvatarInfo['views']>['head']> }> {
  if (avatar.type !== '3d' || avatar.framing === 'head') return {};
  if (avatar.views?.head) return { box: avatar.views.head };
  const file = path.join(dir, 'model.glb');
  if (!modelHeads.has(file)) {
    if (modelHeads.size > 200) modelHeads.clear();
    modelHeads.set(file, headJointHeight(await readFile(dir, 'model.glb', MAX_MODEL_BYTES)));
  }
  const joint = modelHeads.get(file);
  if (!joint) return {};
  const [top, tall] = avatar.fromSet ? SET_FIGURE : GENVR_FIGURE;
  const side = Math.min(.5, ((1 - joint) * tall + .042) * 1.18), r = (n: number) => Math.round(n * 1000) / 1000;
  return { box: { x: r(.5 - side / 2), y: r(Math.max(0, top - .012 - side * .03)), w: r(side), h: r(side) } };
}

/** How high the head joint of a GLB sits, as a part of the figure's height; null when the file does not say it clearly. */
export function headJointHeight(bytes: Buffer | null): number | null {
  try {
    if (!bytes || bytes.readUInt32LE(0) !== 0x46546c67 || bytes.readUInt32LE(16) !== 0x4e4f534a) return null;
    const g = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12))) as { nodes?: any[]; meshes?: any[]; accessors?: any[] };
    const nodes = g.nodes ?? [], head = nodes.findIndex(n => /(^|[:_])Head$/.test(String(n?.name ?? '')));
    if (head < 0) return null;
    let point = [0, 0, 0], at = head;
    for (let step = 0; at >= 0; step++) {
      if (step > 64 || nodes[at].matrix) return null;
      const n = nodes[at], s = n.scale ?? [1, 1, 1], [x, y, z, w] = n.rotation ?? [0, 0, 0, 1], t = n.translation ?? [0, 0, 0];
      const [a, b, c] = point.map((v, i) => v * s[i]) as [number, number, number];
      const u = 2 * (y * c - z * b), v = 2 * (z * a - x * c), q = 2 * (x * b - y * a);
      point = [a + w * u + y * q - z * v + t[0], b + w * v + z * u - x * q + t[1], c + w * q + x * v - y * u + t[2]];
      const child = at; at = nodes.findIndex(p => p?.children?.includes(child));
    }
    let low = Infinity, high = -Infinity;
    for (const p of (g.meshes ?? []).flatMap(m => m.primitives ?? [])) {
      const box = g.accessors?.[p.attributes?.POSITION];
      if (box?.min && box?.max) { low = Math.min(low, box.min[1]); high = Math.max(high, box.max[1]); }
    }
    const part = (point[1]! - low) / (high - low);
    return part > .4 && part < .95 ? part : null;
  } catch { return null; }
}

/** A character of an avatar set has no picture of its own: the set's picture of it, checked like every set file, kept beside the model. */
async function setCover(dir: string, setId: string): Promise<{ type: string; data: string }> {
  try {
    const manifest = JSON.parse((await readFile(dir, 'avatar.json', 64 * 1024))!.toString('utf8')) as { fromSet?: { option?: unknown } };
    const { avatarSetOptionPicture } = await import('./store-avatar-sets.js');
    const picture = await avatarSetOptionPicture(setId, String(manifest.fromSet?.option));
    await fs.writeFile(path.join(dir, 'cover.png'), Buffer.from(picture.data, 'base64'), { flag: 'wx', mode: 0o600 }).catch(() => {});
    return picture;
  } catch { throw new AvatarError(404, 'no_picture'); }
}

/**
 * The agent's face for small round pictures everywhere (AV18): the head crop of the avatar in use.
 * A picture or layer set with its own preview/face picture gives that; an avatar from the library gives
 * the library cover (already a head crop); else the cover the version keeps. A 3D model gives its library cover
 * (GenVR's full-body portrait) once GenVR made one.
 */
export async function agentFace(agentId: string): Promise<{ version: string; type: string; data: string; crop: 'head' | 'body'; box?: { x: number; y: number; w: number; h: number } }> {
  const { current: v } = await avatarStatus(agentId);
  if (!v) throw new AvatarError(404, 'no_avatar');
  // A 3D model has no picture of its own: its library card's cover (GenVR's portrait, full body) stands in.
  if (v.kind === 'model') {
    if (v.info?.source) {
      try {
        return { version: v.id, ...await libraryCover(v.info.source), crop: 'body' };
      } catch { /* no portrait yet */ }
    }
    throw new AvatarError(404, 'no_picture');
  }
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
  const built = GENVR_LIBRARY.find(a => a.id === id);
  if (!built && typeof id === 'string' && ID.test(id)) {
    // From the Store: get it first when it is not here, or when the Store has a newer version of it.
    const { readStoreAvatars, installedFromStore, installStoreAvatar } = await store();
    const here = await lookup(id, lang);
    const installed = here && installedFromStore(id);
    const listed = installed && !here.avatar.fromSet ? (await readStoreAvatars().catch(() => [])).find(a => a.id === id) : null;
    if (!here || (listed && installed && installed.version !== listed.version)) await installStoreAvatar(id);
  }
  const { dir, avatar } = built ? { dir: '', avatar: built } : await entry(id, lang);
  if (!avatar.usable) throw new AvatarError(409, 'not_usable_yet', 'This avatar can’t be used yet.');
  const info: AvatarInfo = { source: avatar.id, name: avatar.name, type: avatar.type, gender: avatar.gender, framing: avatar.framing, style: avatar.style, expressions: avatar.expressions, ...(avatar.views ? { views: avatar.views } : {}), ...(avatar.motion ? { motion: avatar.motion } : {}), ...(avatar.collection ? { collection: avatar.collection } : {}) };
  if (built) return addAvatar(agentId, { label: avatar.name }, { info, body: built.body });
  if (avatar.type === '3d') {
    for (const name of ['model.glb', 'model.vrm']) {
      const bytes = await readFile(dir, name, MAX_MODEL_BYTES);
      if (bytes && isBinaryGltf(bytes)) return addAvatar(agentId, { kind: 'model', label: avatar.name, name, data: bytes.toString('base64') }, { info });
    }
    throw new AvatarError(404, 'no_model');
  }
  if (avatar.type === '2d-picture') {
    for (const name of ['picture.png', 'picture.webp', 'picture.jpg']) {
      const bytes = await readFile(dir, name, MAX_PICTURE_BYTES);
      if (bytes) return addAvatar(agentId, { kind: 'picture', label: avatar.name, data: bytes.toString('base64') }, { info });
    }
    throw new AvatarError(404, 'no_picture');
  }
  const layers = await layersOf(dir);
  if (!layers.length) throw new AvatarError(404, 'no_layers');
  return addAvatar(agentId, { kind: 'layers', label: avatar.name, layers }, { info });
}

/** A random usable library avatar for an agent that has none yet (AV12: new agents get one). */
export async function giveRandomAvatar(agentId: string, gender?: unknown, random = Math.random) {
  const status = await avatarStatus(agentId);
  if (status.current || status.versions.length) return { given: false as const, status };
  const all = (await listLibrary()).filter(a => a.usable && a.type === '2d-layers' && !a.own && (typeof gender !== 'string' || !GENDERS.includes(gender) || a.gender === gender));
  if (!all.length) return { given: false as const, status };
  const pick = all[Math.floor(random() * all.length) % all.length];
  const r = await useLibraryAvatar(agentId, pick.id);
  return { given: true as const, avatar: pick.id, ...r };
}

/**
 * Puts an uploaded file in the library (AV17 Upload…): a picture, a layer folder or a 3D model (GLB/VRM), checked
 * like an agent upload. It lands in the Yours group of its side (2D or 3D); using it is a separate step.
 */
/** AV19: a binary glTF (GLB or VRM) with a skin, i.e. a skeleton the body can move with. */
export function gltfHasSkin(data: Buffer): boolean {
  try {
    if (data.length < 20 || data.readUInt32LE(0) !== 0x46546c67) return false;
    const len = data.readUInt32LE(12);
    if (data.readUInt32LE(16) !== 0x4e4f534a || 20 + len > data.length) return false;
    const gltf = JSON.parse(data.subarray(20, 20 + len).toString('utf8'));
    return Array.isArray(gltf.skins) && gltf.skins.some((s: any) => Array.isArray(s?.joints) && s.joints.length > 0);
  } catch { return false; }
}

/** The licences a set's maker may choose, the same three as for the Store's other avatars. */
export const SET_LICENSES = ['own-art','CC0-1.0','CC-BY-4.0'] as const;
export type SetLicense = typeof SET_LICENSES[number] | 'private-preview';
const LICENSE_WORDS: Record<SetLicense,string> = {
  'own-art': "The designer's own art. You may use it for your own agents in Girru and GenVR. You may not sell it or publish it on its own.",
  'CC0-1.0': 'https://creativecommons.org/publicdomain/zero/1.0/',
  'CC-BY-4.0': 'https://creativecommons.org/licenses/by/4.0/ (name the designer)',
  'private-preview': 'Private local preview. Redistribution is pending rights verification.',
};

/** Install a checked Store option through the same library layout that the GLB player uses. */
export async function importStoreSetModel(id: string, bytes: Buffer, metadata: {
  name: string; maker: string; version: string; updated: string; fromSet: FromSet;
  source: {designer: string; url: string; license: SetLicense};
  portrait?: boolean; madeWithAI?: boolean;
  /** Where the head is in the card picture: left, top and side, in parts of a square picture. */
  head?: readonly [number, number, number];
}) {
  if (!OWN_ID.test(id) || !avatarSetOrigin(metadata.fromSet) ||
      bytes.length > MAX_MODEL_BYTES || !isBinaryGltf(bytes)) throw new AvatarError(400,'invalid_avatar');
  const root = libraryRoot();
  await fs.mkdir(root,{recursive:true});
  if (!await realDir(root)) throw new AvatarError(503,'avatar_unavailable');
  const temporary = await fs.mkdtemp(path.join(root,'.incoming-set-'));
  const manifest = {schema:1,kind:'avatar',id,type:'3d',name:metadata.name,maker:metadata.maker,own:true,
    version:metadata.version,updated:metadata.updated,fromSet:metadata.fromSet,source:metadata.source,
    owner:{id:'girru',name:'Girru'},figure:'person',portrays:'fictional',license:metadata.source.license,
    madeWithAI:metadata.madeWithAI === true,style:'painted-3d',framing:metadata.portrait ? 'head' : 'full-body',format:'GLB',moves:!metadata.portrait,expressions:[],
    ...(metadata.head ? {canvas:[1000,1000],crops:{head:[metadata.head[0],metadata.head[1],metadata.head[2],metadata.head[2]].map(v => Math.round(v*1000))}} : {})};
  const credit = `# Attribution and license\n\nOriginal designer: ${metadata.source.designer}\n\nSource: ${metadata.source.url}\n\nLicense: ${LICENSE_WORDS[metadata.source.license]}\n\nPublisher: Girru.\n`;
  try {
    await fs.writeFile(path.join(temporary,'model.glb'),bytes,{flag:'wx',mode:0o600});
    await fs.writeFile(path.join(temporary,'avatar.json'),JSON.stringify(manifest,null,2),{flag:'wx',mode:0o600});
    await fs.writeFile(path.join(temporary,'LICENSE.md'),credit,{flag:'wx',mode:0o600});
    await fs.rename(temporary,path.join(root,id));
  } catch (error) {
    await fs.rm(temporary,{recursive:true,force:true}).catch(() => {});
    throw error;
  }
}

export async function importToLibrary(input: AddInput): Promise<LibraryAvatar> {
  const { files, version } = prepareAvatar(input);
  const root = libraryRoot();
  await fs.mkdir(root, { recursive: true });
  if (!await realDir(root)) throw new AvatarError(503, 'avatar_unavailable');
  if ((await fs.readdir(root)).filter(n => /^own-[a-f0-9]{10}$/.test(n)).length >= MAX_OWN) throw new AvatarError(409, 'too_many_avatars', `The library can keep up to ${MAX_OWN} of your own avatars.`);
  const id = `own-${randomBytes(5).toString('hex')}`;
  const type = version.kind === 'model' ? '3d' : version.kind === 'picture' ? '2d-picture' : '2d-layers';
  const name = version.label.replace(/\.(png|jpe?g|webp|glb|vrm)$/i, '') || version.label;
  const manifest: Record<string, unknown> = {
    schema: 1, kind: 'avatar', id, type, name, own: true, maker: 'you', updated: new Date().toISOString().slice(0, 10),
    framing: version.kind === 'model' ? 'full-body' : version.kind === 'picture' ? 'head' : 'half-body',
    ...(version.kind === 'model' ? { format: version.format, moves: files.some(f => gltfHasSkin(f.bytes)) } : {}),
    ...(version.kind === 'layers' ? { expressions: expressionsOf(version.parts).map(e => ({ id: e.id, label: e.id, talk: e.talk })) } : {}),
  };
  const temp = path.join(root, `.${id}`);
  await fs.mkdir(temp);
  try {
    const sub = version.kind === 'layers' ? path.join(temp, 'layers') : temp;
    if (sub !== temp) await fs.mkdir(sub);
    for (const f of files) await fs.writeFile(path.join(sub, f.name), f.bytes, { flag: 'wx' });
    // The card picture: the picture itself, or a layer set's own preview (a full-canvas face layer is not a card).
    const cover = version.kind === 'picture' ? files[0] : files.find(f => /^preview\.(png|webp)$/.test(f.name));
    if (cover) await fs.writeFile(path.join(temp, `cover.${cover.name.split('.').pop()}`), cover.bytes, { flag: 'wx' });
    await fs.writeFile(path.join(temp, 'avatar.json'), JSON.stringify(manifest, null, 1), { flag: 'wx' });
    await fs.rename(temp, path.join(root, id));
  } catch (e) { await fs.rm(temp, { recursive: true, force: true }).catch(() => {}); throw e; }
  const added = (await listLibrary()).find(a => a.id === id);
  if (!added) throw new AvatarError(503, 'avatar_unavailable');
  return added;
}

/**
 * AV19 item menu for the owner's own avatars (folders own-<hex>): Rename, Forget and Undo.
 * Forget moves the folder to <data>/avatar-library/forgotten/ (nothing is deleted); Undo brings the newest one back.
 */
const forgottenRoot = () => dataPath('avatar-library', 'forgotten');
const OWN_ID = /^own-[a-f0-9]{10}$/;

async function ownEntry(id: unknown) {
  if (typeof id !== 'string' || !OWN_ID.test(id)) throw new AvatarError(400, 'invalid_avatar');
  const dir = inLibrary(id);
  if (!await realDir(dir)) throw new AvatarError(404, 'no_avatar');
  const raw = await readFile(dir, 'avatar.json', MANIFEST_BYTES);
  let manifest: Record<string, unknown>; try { manifest = JSON.parse(String(raw)); } catch { throw new AvatarError(404, 'no_avatar'); }
  if (!raw || manifest.own !== true || manifest.id !== id) throw new AvatarError(404, 'no_avatar');
  return { dir, manifest };
}

export async function renameLibraryAvatar(id: unknown, name: unknown): Promise<LibraryAvatar> {
  const clean = typeof name === 'string' ? name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 80) : '';
  if (!clean) throw new AvatarError(400, 'invalid_name');
  const { dir, manifest } = await ownEntry(id);
  const temp = path.join(dir, `.avatar.json.${randomBytes(4).toString('hex')}`);
  await fs.writeFile(temp, JSON.stringify({ ...manifest, name: clean }, null, 1), { flag: 'wx' });
  await fs.rename(temp, path.join(dir, 'avatar.json'));
  const out = (await listLibrary()).find(a => a.id === id);
  if (!out) throw new AvatarError(404, 'no_avatar');
  return out;
}

export async function forgetLibraryAvatar(id: unknown): Promise<{ forgotten: string }> {
  const { dir } = await ownEntry(id);
  const root = path.resolve(forgottenRoot()), dest = path.resolve(root, `${path.basename(dir)}-${Date.now()}`);
  if (!dest.startsWith(root + path.sep) || path.dirname(dest) !== root) throw new AvatarError(400, 'invalid_avatar');
  await fs.mkdir(root, { recursive: true });
  await fs.rename(dir, dest);
  return { forgotten: id as string };
}

/** Undo of Forget: the newest forgotten copy of this avatar comes back, if its name is still free. */
export async function restoreLibraryAvatar(id: unknown): Promise<LibraryAvatar> {
  if (typeof id !== 'string' || !OWN_ID.test(id)) throw new AvatarError(400, 'invalid_avatar');
  const root = forgottenRoot();
  if (!await realDir(root)) throw new AvatarError(404, 'no_avatar');
  const kept = (await fs.readdir(root)).filter(n => n.startsWith(`${id}-`) && /^\d{13}$/.test(n.slice(id.length + 1))).sort().pop();
  if (!kept || !await realDir(path.join(root, kept))) throw new AvatarError(404, 'no_avatar');
  const dest = inLibrary(id);
  if (await fs.lstat(dest).catch(() => null)) throw new AvatarError(409, 'avatar_taken');
  await fs.rename(path.join(root, kept), dest);
  const out = (await listLibrary()).find(a => a.id === id);
  if (!out) throw new AvatarError(404, 'no_avatar');
  return out;
}

/** AV19 first-start notice: how many GenVR characters were copied in, shown once. */
export async function genvrMovedNotice(): Promise<{ count: number } | null> {
  const file = dataPath('avatar-library', 'genvr-moved.json');
  try {
    const v = JSON.parse(await fs.readFile(file, 'utf8'));
    if (v?.shown !== false || !Number.isInteger(v.count) || v.count < 1) return null;
    await fs.writeFile(file, JSON.stringify({ ...v, shown: true }));
    return { count: Math.min(v.count, 10000) };
  } catch { return null; }
}
