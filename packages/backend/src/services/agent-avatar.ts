/**
 * Agent avatars (AVATAR-01, boards AV8–AV9, Mohamed 2026-12-05).
 *
 * Each agent can have an avatar of one of three kinds:
 *   - picture: one 2D picture (PNG, JPEG or WebP), used as it is;
 *   - layers:  a 2D layer set (see-through PNG/WebP parts named after the layer kit, AV7),
 *              which the player later moves (blink, mouth with the voice);
 *   - model:   a 3D model (GLB or VRM, both binary glTF 2.0).
 * Every upload is a new version. One version is in use; the others stay until the owner
 * forgets them. Forgotten versions are kept 30 days so Undo works, then cleared.
 *
 * Files live in the agent's own folder: <data>/agents/<id>/avatar/
 *   avatar.json            { current, versions[], forgotten[] }
 *   v/<version>/...        the files of one version
 *   forgotten/<version>/   a forgotten version, until it expires
 * Nothing here reads a path given by a caller; every name is checked and kept inside the folder.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { constants } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { checkedAgentDirectory, validAgentFileId } from './agent-files.js';
import { readRegularFile } from './read-regular-file.js';
import { MAX_TALK_BYTES, cleanTalkIndex } from './avatar-talk.js';

export const MAX_PICTURE_BYTES = Math.floor(2.5 * 1024 * 1024);
export const MAX_LAYER_BYTES = Math.floor(2.5 * 1024 * 1024);
export const MAX_LAYERS = 128;
export const MAX_LAYER_SET_BYTES = 24 * 1024 * 1024;
export const MAX_MODEL_BYTES = 250 * 1024 * 1024;
const FORGOTTEN_DAYS = 30;
const MAX_VERSIONS = 200;

/** The parts of the layer kit (AV7). The first seven are needed to blink and talk. */
export const NEEDED_PARTS = ['body', 'face', 'eyes_open', 'eyes_closed', 'mouth_closed', 'mouth_half', 'mouth_open'] as const;
/**
 * Standard expression ids (AV11, STORE-LAYOUT): the same id means the same feeling on every avatar, 2D or 3D,
 * so an agent can ask any face to "smile". Each can have a talking version `<id>_talk`.
 */
export const EXPRESSIONS = ['smile', 'happy', 'laugh', 'thinking', 'surprised', 'shy', 'sad', 'worried', 'angry', 'wink'] as const;
/**
 * Hand poses (AV13): each replaces the rest arms with `<pose>_arm_left` / `<pose>_arm_right` (either may be
 * missing: that arm stays at rest). `rest` is the kit's own `arm_left` / `arm_right`.
 */
export const GESTURES = ['think', 'point', 'wave', 'explain', 'clap', 'ok'] as const;
/**
 * Optional parts. Full-body kits (a tall canvas, AV14) add `legs`, `arm_left` and `arm_right` (viewer's left/right;
 * the body is painted whole under them). `<id>_mouth` is an expression's own mouth at rest; while talking the
 * shared mouth frames are used.
 */
/** In-between arm frames of a hand pose, rest (1) to final (n), played forward and back: `<pose>_arm_<side>_<n>`. */
export const MAX_GESTURE_FRAMES = 24;
/** A gesture may instead come as one motion clip, `<pose>_clip`: an animated WebP of the whole figure on the kit canvas, rest to the pose and back to rest, played once frame by frame. `clip_rest` is the clips' own first/last frame: the still shown at rest, so a clip starts and ends with no jump. */
const GESTURE_FRAMES = GESTURES.flatMap(g => (['left', 'right'] as const).flatMap(side => Array.from({ length: MAX_GESTURE_FRAMES }, (_, i) => `${g}_arm_${side}_${i + 1}` as const)));
/**
 * A talking take (AVATAR-TALK-RUNTIME-01): the take's pause frame (`talk_rest`), one cell per take frame
 * (`talk_mouths`: mouth, lower cheeks and jaw), the blink cells (`talk_eyes`) and `talk` (talk.json, the numbers
 * the face picks cells with). The face then talks with frames of its own talking video.
 */
export const TALK_PARTS = ['talk_rest', 'talk_mouths', 'talk_eyes', 'talk'] as const;
/**
 * A painted rig (AVATAR-2D-MOTION-01): the pieces Girru's 2D motion engine moves for a painted character (Rin, Maple):
 * face, coat, hands, arms, legs, eye and laugh patches, eight mouth frames and four eyelid frames. Pictures only.
 */
export const RIG_PARTS = ['face', 'coat', 'hand_peace', 'hand_open', 'arm_left', 'arm_right', 'leg_left', 'leg_right', 'eye_left', 'eye_right', 'laugh', 'speak',
  ...[1, 2, 3, 4, 5, 6, 7, 8].map(i => `mouth_${i}`), ...[1, 2, 3, 4].map(i => `lid_${i}`)].map(p => `rig_${p}`);
/** The engines of Girru's 2D motion engine (trusted app code); a Store avatar only names one (manifest `motion`). */
export const MOTION_ENGINES = ['shapes', 'stick-figures', 'ascii-souls', 'painted'] as const;
export interface MotionSpec { engine: typeof MOTION_ENGINES[number]; character: string; speech: 'mouth' | 'voice-only' }
const MOTION_ID = /^(?=[a-z0-9-]{1,64}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** A manifest's `motion` block, checked: { engine, character, speech? }; anything else gives null (the avatar then plays as a plain layer set). */
export function motionSpec(v: unknown): MotionSpec | null {
  const m = v as Record<string, unknown> | null;
  if (!m || typeof m !== 'object' || Array.isArray(m) || !Object.keys(m).every(k => ['engine', 'character', 'speech'].includes(k))) return null;
  if (typeof m.engine !== 'string' || !(MOTION_ENGINES as readonly string[]).includes(m.engine) || typeof m.character !== 'string' || !MOTION_ID.test(m.character)) return null;
  if (m.speech !== undefined && m.speech !== 'mouth' && m.speech !== 'voice-only') return null;
  return { engine: m.engine as MotionSpec['engine'], character: m.character, speech: m.speech === 'voice-only' || m.engine === 'ascii-souls' ? 'voice-only' : 'mouth' };
}
/** A manifest's `collection` block (one card for a whole set of choices): { id, name }. */
export function collectionOf(v: unknown): { id: string; name: string } | null {
  const c = v as Record<string, unknown> | null;
  if (!c || typeof c !== 'object' || Array.isArray(c) || typeof c.id !== 'string' || !MOTION_ID.test(c.id) || typeof c.name !== 'string') return null;
  const name = c.name.replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  return name ? { id: c.id, name } : null;
}
export const EXTRA_PARTS = ['back_hair', 'legs', 'arm_left', 'arm_right', 'front_hair', 'brows', 'iris', 'mouth_round', 'mouth_wide', 'mouth_mbp', 'mouth_fv', 'mouth_l', 'glasses', ...EXPRESSIONS, ...EXPRESSIONS.map(e => `${e}_talk` as const), ...EXPRESSIONS.map(e => `${e}_mouth` as const), ...GESTURES.flatMap(g => [`${g}_arm_left`, `${g}_arm_right`] as const), ...GESTURE_FRAMES, ...GESTURES.map(g => `${g}_clip` as const), 'clip_rest', 'ready_arm_left', 'ready_arm_right', 'preview', ...TALK_PARTS, ...RIG_PARTS] as const;
const PARTS = new Set<string>([...NEEDED_PARTS, ...EXTRA_PARTS]);
const EXPRESSION_SET = new Set<string>(EXPRESSIONS);
/** The expressions a layer set can show (its parts named like a standard expression). */
/** The hand poses a layer set can show (at least one arm for the pose). */
export const gesturesOf = (parts: readonly string[] = []) => GESTURES.filter(g => parts.includes(`${g}_arm_left`) || parts.includes(`${g}_arm_right`) || parts.includes(`${g}_clip`));
export const expressionsOf = (parts: readonly string[] = []) => EXPRESSIONS.filter(e => parts.includes(e)).map(id => ({ id, talk: parts.includes(`${id}_talk`) }));
const ALIASES: Record<string, string> = {
  eye_open: 'eyes_open', eyes: 'eyes_open', eye: 'eyes_open', open_eyes: 'eyes_open',
  eye_closed: 'eyes_closed', closed_eyes: 'eyes_closed', blink: 'eyes_closed', lids: 'eyes_closed',
  hair_back: 'back_hair', hair_front: 'front_hair', bangs: 'front_hair', brow: 'brows', eyebrows: 'brows',
  pupils: 'iris', irises: 'iris', mouth: 'mouth_closed', mouth_o: 'mouth_round', mouth_u: 'mouth_round',
  mouth_i: 'mouth_wide', mouth_e: 'mouth_wide', mouth_rest: 'mouth_closed', mouth_a: 'mouth_open', clothes: 'body', head: 'face', cover: 'preview',
  trousers: 'legs', left_arm: 'arm_left', right_arm: 'arm_right',
};

export type AvatarKind = 'picture' | 'layers' | 'model';
type ImageType = 'image/png' | 'image/jpeg' | 'image/webp';
export interface AvatarVersion {
  id: string;
  kind: AvatarKind;
  label: string;
  createdAt: string;
  bytes: number;
  /** picture: its file; model: the model file; layers: the part shown as its picture */
  file: string;
  format: string;
  parts?: string[];
  missing?: string[];
  /** AV17: a GenVR body (format 'GenVR'), drawn by GenVR, e.g. 'robot'. */
  body?: string;
  /** Avatars from the avatar library (the Store): what its manifest says, for the screens and the filters. */
  info?: AvatarInfo;
}
/** A crop of the kit canvas in fractions (0–1) of its width and height. */
export interface ViewBox { x: number; y: number; w: number; h: number }
export interface AvatarInfo { source: string; name: string; type: string; gender: string; framing: string; style: string; expressions: { id: string; label: string; talk: boolean }[]; views?: Partial<Record<'head' | 'half' | 'full', ViewBox>>; /** AVATAR-2D-MOTION-01: played by Girru's 2D motion engine. */ motion?: MotionSpec; /** AVATAR-2D-MOTION-01: one choice of this collection. */ collection?: { id: string; name: string } }
interface Forgotten { id: string; forgottenAt: number; version: AvatarVersion }
/** How much of the avatar shows: the face, half the body, or the whole body (only when the avatar has a full-body view). */
export const AVATAR_VIEWS = ['head', 'half', 'full'] as const;
export type AvatarView = typeof AVATAR_VIEWS[number];
interface State { current: string | null; versions: AvatarVersion[]; forgotten: Forgotten[]; view?: AvatarView; voice?: string; voiceLanguage?: string }
/** AV17 (D4): a saved voice id from the local voice service (never a file or a path). */
export const VOICE_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/;
/** AV7 (D1): the language an agent speaks in (a BCP 47 tag such as ar or en-GB); none = automatic (follows the voice and the words). */
export const VOICE_LANGUAGE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/;
export interface AvatarStatus {
  current: AvatarVersion | null;
  /** The owner's choice for this agent; the player falls back to the nearest view the avatar has. Default half. */
  view: AvatarView;
  /** AV17 (D4): the voice this agent speaks with (an id from the local voice service), or null. */
  voice: string | null;
  /** AV7 (D1): the language it speaks in, or null for automatic. */
  voiceLanguage: string | null;
  versions: AvatarVersion[];
  forgotten: { id: string; label: string; kind: AvatarKind; forgottenAt: string }[];
}

export class AvatarError extends Error {
  constructor(readonly status: number, readonly code: string, message?: string) { super(message ?? code); }
}

const VERSION = /^\d{13}-[a-f0-9]{8}$/;
const FILE = /^[a-z_]{1,24}\.(png|jpg|webp|glb|vrm|json)$/;
const EXT: Record<ImageType, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const TYPE_OF: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', glb: 'model/gltf-binary', vrm: 'model/gltf-binary', json: 'application/json' };

/** The image type from its first bytes (never the name), or null. */
export function sniffAvatarImage(b: Buffer): ImageType | null {
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}
/** True for binary glTF 2.0 (GLB; a VRM file is a GLB too): magic, version 2, and the length it says it has. */
export function isBinaryGltf(b: Buffer): boolean {
  return b.length >= 20 && b.subarray(0, 4).toString('latin1') === 'glTF' && b.readUInt32LE(4) === 2 && b.readUInt32LE(8) === b.length;
}
/** The layer-kit part a file name stands for, or null ("Eye-Open.png" → eyes_open). */
export function layerPart(name: unknown): string | null {
  if (typeof name !== 'string') return null;
  const file = path.basename(name.replace(/\\/g, '/')), json = /\.json$/i.test(file);
  const base = file.replace(/\.(png|webp|json)$/i, '').toLowerCase().replace(/[\s.-]+/g, '_').replace(/^_+|_+$/g, '');
  const part = ALIASES[base] ?? base;
  // talk.json is the one part that is not a picture.
  return PARTS.has(part) && json === (part === 'talk') ? part : null;
}

const cleanLabel = (x: unknown, fallback: string) => (typeof x === 'string' ? x.replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) : '') || fallback;
const decode = (x: unknown, max: number, tooBig: string): Buffer => {
  if (typeof x !== 'string') throw new AvatarError(400, 'invalid_data');
  if (x.length > Math.ceil(max / 3) * 4) throw new AvatarError(413, 'too_large', tooBig);
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(x)) throw new AvatarError(400, 'invalid_data');
  const bytes = Buffer.from(x, 'base64');
  if (!bytes.length) throw new AvatarError(400, 'invalid_data');
  if (bytes.length > max) throw new AvatarError(413, 'too_large', tooBig);
  return bytes;
};

// ---- the folder ----
function agent(agentId: string): string {
  if (!validAgentFileId(agentId)) throw new AvatarError(400, 'invalid_agent');
  return agentId;
}
function within(dir: string, name: string): string {
  if (!name || name !== path.basename(name) || name === '.' || name === '..') throw new AvatarError(400, 'invalid_name');
  const base = path.resolve(dir), full = path.resolve(base, name);
  if (path.dirname(full) !== base) throw new AvatarError(400, 'invalid_name');
  return full;
}
async function safeDir(dir: string): Promise<string> {
  try { await fs.mkdir(dir, { mode: 0o700 }); } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e; }
  const st = await fs.lstat(dir);
  if (!st.isDirectory() || st.isSymbolicLink()) throw new AvatarError(503, 'avatar_unavailable');
  return dir;
}
async function writeAtomic(dir: string, name: string, data: string | Buffer): Promise<void> {
  const temp = path.join(dir, `.${randomUUID()}.tmp`);
  const handle = await fs.open(temp, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | (constants.O_NOFOLLOW ?? 0), 0o600);
  try { await handle.writeFile(data); await handle.sync(); await handle.close(); await fs.rename(temp, within(dir, name)); }
  finally { await handle.close().catch(() => {}); await fs.unlink(temp).catch(() => {}); }
}
async function readBytes(dir: string, name: string, limit: number): Promise<Buffer | null> {
  try {
    const r = await readRegularFile(within(dir, name), limit, { root: dir });
    if (r.stat.nlink !== 1) throw new AvatarError(503, 'avatar_unavailable');
    return Buffer.from(r.data);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    if (e instanceof AvatarError) throw e;
    throw new AvatarError(503, 'avatar_unavailable');
  }
}
async function folders(agentId: string) {
  const root = await safeDir(path.join(await checkedAgentDirectory(agent(agentId)), 'avatar'));
  return { root, versions: await safeDir(path.join(root, 'v')), forgotten: await safeDir(path.join(root, 'forgotten')) };
}
async function removeTree(dir: string, name: string): Promise<void> {
  const full = within(dir, name);
  const st = await fs.lstat(full).catch(() => null);
  if (!st) return;
  if (!st.isDirectory() || st.isSymbolicLink()) throw new AvatarError(503, 'avatar_unavailable');
  await fs.rm(full, { recursive: true, force: true });
}

const validVersion = (v: any): v is AvatarVersion => v && typeof v === 'object' && VERSION.test(v.id) && ['picture', 'layers', 'model'].includes(v.kind) && typeof v.label === 'string' && typeof v.createdAt === 'string' && typeof v.bytes === 'number' && typeof v.file === 'string' && FILE.test(v.file) && typeof v.format === 'string';
async function readState(root: string): Promise<State> {
  const raw = await readBytes(root, 'avatar.json', 512 * 1024);
  try {
    const v = raw ? JSON.parse(raw.toString('utf8')) : {};
    const versions = Array.isArray(v.versions) ? v.versions.filter(validVersion) : [];
    const forgotten = Array.isArray(v.forgotten) ? v.forgotten.filter((f: any) => f && VERSION.test(f.id) && typeof f.forgottenAt === 'number' && validVersion(f.version)) : [];
    const current = typeof v.current === 'string' && versions.some((x: AvatarVersion) => x.id === v.current) ? v.current : null;
    const view = AVATAR_VIEWS.includes(v.view) ? v.view as AvatarView : undefined;
    const voice = typeof v.voice === 'string' && VOICE_ID.test(v.voice) ? v.voice : undefined;
    const voiceLanguage = typeof v.voiceLanguage === 'string' && VOICE_LANGUAGE.test(v.voiceLanguage) ? v.voiceLanguage : undefined;
    return { current, versions, forgotten, ...(view ? { view } : {}), ...(voice ? { voice } : {}), ...(voiceLanguage ? { voiceLanguage } : {}) };
  } catch { return { current: null, versions: [], forgotten: [] }; }
}
/** What the owner chose under Show; until then a 3D character shows its whole body and a drawn avatar half of it. */
const shownView = (s: State): AvatarView => s.view ?? (s.versions.find(v => v.id === s.current)?.kind === 'model' ? 'full' : 'half');
const writeState = (root: string, s: State) => writeAtomic(root, 'avatar.json', JSON.stringify(s));

/** One change at a time per agent. */
const locks = new Map<string, Promise<unknown>>();
async function locked<T>(agentId: string, work: () => Promise<T>): Promise<T> {
  const before = locks.get(agentId) ?? Promise.resolve();
  const run = before.catch(() => {}).then(work);
  locks.set(agentId, run);
  try { return await run; } finally { if (locks.get(agentId) === run) locks.delete(agentId); }
}

async function clearExpired(f: { root: string; forgotten: string }, s: State): Promise<boolean> {
  const cutoff = Date.now() - FORGOTTEN_DAYS * 86400000;
  const old = s.forgotten.filter(x => x.forgottenAt < cutoff);
  if (!old.length) return false;
  for (const x of old) await removeTree(f.forgotten, x.id).catch(() => {});
  s.forgotten = s.forgotten.filter(x => x.forgottenAt >= cutoff);
  return true;
}
const view = (s: State): AvatarStatus => ({
  current: s.versions.find(v => v.id === s.current) ?? null,
  view: shownView(s),
  voice: s.voice ?? null,
  voiceLanguage: s.voiceLanguage ?? null,
  versions: [...s.versions].sort((a, b) => b.id.localeCompare(a.id)),
  forgotten: [...s.forgotten].sort((a, b) => b.forgottenAt - a.forgottenAt).map(x => ({ id: x.id, label: x.version.label, kind: x.version.kind, forgottenAt: new Date(x.forgottenAt).toISOString() })),
});

/** The agent's avatar: the one in use, every version (newest first) and the forgotten ones that can still come back. */
export async function avatarStatus(agentId: string): Promise<AvatarStatus> {
  return locked(agentId, async () => {
    const f = await folders(agentId);
    const s = await readState(f.root);
    if (await clearExpired(f, s)) await writeState(f.root, s);
    return view(s);
  });
}

export interface AddInput { kind?: unknown; label?: unknown; name?: unknown; data?: unknown; layers?: unknown }
/** Only for avatars added from the avatar library (never from a request body). */
export interface AddExtra { info?: AvatarInfo; /** AV17: a GenVR body (no file; GenVR draws it), e.g. 'robot'. */ body?: string }
/** The checked files and version of an upload (also used when a file is put in the avatar library, AV17). */
export type PreparedAvatar = { files: { name: string; bytes: Buffer }[]; version: Omit<AvatarVersion, 'id' | 'createdAt'> };
/** GenVR's own bodies (recipe `body`), drawn by GenVR; an agent keeps only the body's name. */
export const GENVR_BODIES = ['robot', 'classic', 'simple', 'starter', 'warrior'] as const;
/** Checks an upload and turns it into files, without storing anything. */
export function prepareAvatar(input: AddInput): PreparedAvatar {
  const kind = input.kind;
  if (kind !== 'picture' && kind !== 'layers' && kind !== 'model') throw new AvatarError(400, 'invalid_kind');
  const files: { name: string; bytes: Buffer }[] = [];
  let version: Omit<AvatarVersion, 'id' | 'createdAt'>;
  if (kind === 'picture') {
    const bytes = decode(input.data, MAX_PICTURE_BYTES, 'A picture can be up to 2.5 MB.');
    const type = sniffAvatarImage(bytes);
    if (!type) throw new AvatarError(415, 'not_a_picture', 'Only PNG, JPEG and WebP pictures can be used.');
    const file = `picture.${EXT[type]}`;
    files.push({ name: file, bytes });
    version = { kind, label: cleanLabel(input.label ?? input.name, 'Picture'), bytes: bytes.length, file, format: type };
  } else if (kind === 'model') {
    const bytes = decode(input.data, MAX_MODEL_BYTES, 'A 3D model can be up to 250 MB.');
    if (!isBinaryGltf(bytes)) throw new AvatarError(415, 'not_a_model', 'Only GLB and VRM files (binary glTF 2.0) can be used.');
    const vrm = typeof input.name === 'string' && /\.vrm$/i.test(input.name);
    const file = vrm ? 'model.vrm' : 'model.glb';
    files.push({ name: file, bytes });
    version = { kind, label: cleanLabel(input.label ?? input.name, '3D model'), bytes: bytes.length, file, format: vrm ? 'VRM' : 'GLB' };
  } else {
    if (!Array.isArray(input.layers) || input.layers.length === 0) throw new AvatarError(400, 'no_layers');
    if (input.layers.length > MAX_LAYERS) throw new AvatarError(413, 'too_many_layers', `A layer set can have up to ${MAX_LAYERS} pictures.`);
    const seen = new Set<string>();
    let total = 0;
    for (const layer of input.layers) {
      if (!layer || typeof layer !== 'object' || Array.isArray(layer) || !Object.keys(layer).every(k => k === 'name' || k === 'data')) throw new AvatarError(400, 'invalid_layer');
      const part = layerPart((layer as any).name);
      if (!part) continue; // not part of the kit: left out, and the check says nothing is missing for it
      if (seen.has(part)) throw new AvatarError(400, 'duplicate_part', `Two pictures are both “${part.replace(/_/g, ' ')}”.`);
      if (part === 'talk') {
        const talk = cleanTalkIndex(decode((layer as any).data, MAX_TALK_BYTES, 'talk.json can be up to 256 KB.'));
        if (!talk) throw new AvatarError(400, 'invalid_talk', 'talk.json does not fit the talking-take rules.');
        seen.add(part); files.push({ name: 'talk.json', bytes: talk });
        continue;
      }
      const bytes = decode((layer as any).data, MAX_LAYER_BYTES, 'Each layer can be up to 2.5 MB.');
      const type = sniffAvatarImage(bytes);
      if (type !== 'image/png' && type !== 'image/webp') throw new AvatarError(415, 'layer_not_transparent', 'Layers must be PNG or WebP pictures.');
      total += bytes.length;
      if (total > MAX_LAYER_SET_BYTES) throw new AvatarError(413, 'too_large', `A layer set can be up to ${MAX_LAYER_SET_BYTES / 1024 / 1024} MB.`);
      seen.add(part);
      files.push({ name: `${part}.${EXT[type]}`, bytes });
    }
    if (!files.some(x => !x.name.endsWith('.json'))) throw new AvatarError(400, 'no_known_layers', 'None of the pictures is named like a part (face, body, eyes_open, mouth_open …).');
    const parts = [...NEEDED_PARTS, ...EXTRA_PARTS].filter(p => seen.has(p));
    const missing = NEEDED_PARTS.filter(p => !seen.has(p));
    const cover = files.find(x => x.name.startsWith('preview.')) ?? files.find(x => x.name.startsWith('face.')) ?? files.find(x => x.name.startsWith('body.')) ?? files.find(x => x.name.startsWith('talk_rest.')) ?? files.find(x => !x.name.endsWith('.json'))!;
    version = { kind, label: cleanLabel(input.label, 'Layer set'), bytes: total, file: cover.name, format: 'Layers', parts, missing };
  }
  return { files, version };
}
/** The body file of a GenVR body version. */
export function genvrBody(body: unknown, label: unknown): PreparedAvatar {
  if (typeof body !== 'string' || !(GENVR_BODIES as readonly string[]).includes(body)) throw new AvatarError(400, 'invalid_body');
  const bytes = Buffer.from(JSON.stringify({ body }));
  return { files: [{ name: 'body.json', bytes }], version: { kind: 'model', label: cleanLabel(label, 'GenVR body'), bytes: bytes.length, file: 'body.json', format: 'GenVR', body } };
}
/** Adds an uploaded avatar as a new version and puts it in use. Returns the new version and the one it replaced (for Undo). */
export async function addAvatar(agentId: string, input: AddInput, extra: AddExtra = {}): Promise<{ version: AvatarVersion; previous: string | null; status: AvatarStatus }> {
  const { files, version } = extra.body !== undefined ? genvrBody(extra.body, input.label) : prepareAvatar(input);
  return locked(agentId, async () => {
    const f = await folders(agentId);
    const s = await readState(f.root);
    if (s.versions.length >= MAX_VERSIONS) throw new AvatarError(409, 'too_many_versions', 'Forget some older versions first.');
    const id = `${Date.now()}-${createHash('sha256').update(randomUUID()).digest('hex').slice(0, 8)}`;
    const temp = await safeDir(path.join(f.versions, `.${randomUUID()}`));
    try {
      for (const x of files) await writeAtomic(temp, x.name, x.bytes);
      await fs.rename(temp, within(f.versions, id));
    } catch (e) { await fs.rm(temp, { recursive: true, force: true }).catch(() => {}); throw e; }
    const full: AvatarVersion = { id, createdAt: new Date().toISOString(), ...version, ...(extra.info ? { info: extra.info } : {}) };
    // A drawing with no speaking mouth answers with the voice only (owner decision 2026-12-15): no face part is missing.
    if (extra.info?.motion?.speech === 'voice-only' && full.missing) full.missing = [];
    const previous = s.current;
    s.versions.push(full);
    s.current = id;
    await writeState(f.root, s);
    return { version: full, previous, status: view(s) };
  });
}

/** Puts a kept version in use (also how Undo of a change works). Returns the one it replaced. */
export async function useAvatarVersion(agentId: string, versionId: unknown): Promise<{ previous: string | null; status: AvatarStatus }> {
  if (typeof versionId !== 'string' || !VERSION.test(versionId)) throw new AvatarError(400, 'invalid_version');
  return locked(agentId, async () => {
    const f = await folders(agentId);
    const s = await readState(f.root);
    if (!s.versions.some(v => v.id === versionId)) throw new AvatarError(404, 'no_version');
    const previous = s.current;
    s.current = versionId;
    await writeState(f.root, s);
    return { previous, status: view(s) };
  });
}

/** Sets how much of the avatar shows for this agent (head, half or full). Returns the previous view (for Undo). */
export async function setAvatarView(agentId: string, value: unknown): Promise<{ previousView: AvatarView; status: AvatarStatus }> {
  if (typeof value !== 'string' || !(AVATAR_VIEWS as readonly string[]).includes(value)) throw new AvatarError(400, 'invalid_view');
  return locked(agentId, async () => {
    const f = await folders(agentId);
    const s = await readState(f.root);
    const previousView = shownView(s);
    s.view = value as AvatarView;
    await writeState(f.root, s);
    return { previousView, status: view(s) };
  });
}

/** AV17 (D4) + AV7: saves the voice this agent speaks with ('' clears it) and, when given, the language it
 *  speaks in ('' = automatic). Returns the previous ones (for Undo). */
export async function setAvatarVoice(agentId: string, value: unknown, language?: unknown): Promise<{ previousVoice: string | null; previousLanguage: string | null; status: AvatarStatus }> {
  if (typeof value !== 'string' || (value !== '' && !VOICE_ID.test(value))) throw new AvatarError(400, 'invalid_voice');
  if (language !== undefined && (typeof language !== 'string' || (language !== '' && !VOICE_LANGUAGE.test(language)))) throw new AvatarError(400, 'invalid_language');
  return locked(agentId, async () => {
    const f = await folders(agentId);
    const s = await readState(f.root);
    const previousVoice = s.voice ?? null, previousLanguage = s.voiceLanguage ?? null;
    if (value) s.voice = value; else delete s.voice;
    if (typeof language === 'string') { if (language) s.voiceLanguage = language; else delete s.voiceLanguage; }
    await writeState(f.root, s);
    return { previousVoice, previousLanguage, status: view(s) };
  });
}

/** No avatar in use any more (the agent shows its letter); every version stays. */
export async function removeAvatar(agentId: string): Promise<{ previous: string | null; status: AvatarStatus }> {
  return locked(agentId, async () => {
    const f = await folders(agentId);
    const s = await readState(f.root);
    const previous = s.current;
    s.current = null;
    await writeState(f.root, s);
    return { previous, status: view(s) };
  });
}

/** Forgets a version: it leaves the list and is kept 30 days so it can come back. */
export async function forgetAvatarVersion(agentId: string, versionId: unknown): Promise<{ wasInUse: boolean; status: AvatarStatus }> {
  if (typeof versionId !== 'string' || !VERSION.test(versionId)) throw new AvatarError(400, 'invalid_version');
  return locked(agentId, async () => {
    const f = await folders(agentId);
    const s = await readState(f.root);
    const v = s.versions.find(x => x.id === versionId);
    if (!v) throw new AvatarError(404, 'no_version');
    await removeTree(f.forgotten, versionId);
    await fs.rename(within(f.versions, versionId), within(f.forgotten, versionId));
    s.versions = s.versions.filter(x => x.id !== versionId);
    s.forgotten.push({ id: versionId, forgottenAt: Date.now(), version: v });
    const wasInUse = s.current === versionId;
    if (wasInUse) s.current = null;
    await writeState(f.root, s);
    return { wasInUse, status: view(s) };
  });
}

/** Brings a forgotten version back into the list (not into use). */
export async function bringBackAvatarVersion(agentId: string, versionId: unknown): Promise<{ status: AvatarStatus }> {
  if (typeof versionId !== 'string' || !VERSION.test(versionId)) throw new AvatarError(400, 'invalid_version');
  return locked(agentId, async () => {
    const f = await folders(agentId);
    const s = await readState(f.root);
    const x = s.forgotten.find(y => y.id === versionId);
    if (!x) throw new AvatarError(404, 'no_version');
    await fs.rename(within(f.forgotten, versionId), within(f.versions, versionId));
    s.forgotten = s.forgotten.filter(y => y.id !== versionId);
    s.versions.push(x.version);
    await writeState(f.root, s);
    return { status: view(s) };
  });
}

/** The 3D model file of the version in use (GLB or VRM), for GenVR to draw (AV17). */
export async function avatarModel(agentId: string): Promise<{ version: string; format: string; data: string }> {
  return locked(agentId, async () => {
    const f = await folders(agentId);
    const s = await readState(f.root);
    const v = s.versions.find(x => x.id === s.current);
    if (!v) throw new AvatarError(404, 'no_avatar');
    if (v.kind !== 'model' || !/^model\.(glb|vrm)$/.test(v.file)) throw new AvatarError(404, 'no_model');
    const bytes = await readBytes(within(f.versions, v.id), v.file, MAX_MODEL_BYTES);
    if (!bytes || !isBinaryGltf(bytes)) throw new AvatarError(404, 'no_model');
    return { version: v.id, format: v.format, data: bytes.toString('base64') };
  });
}

/** A picture of a version (the one in use when no version is given): the picture itself, a layer (`part`), or a layer set's cover. 3D models have none. */
export async function avatarPicture(agentId: string, versionId?: unknown, part?: unknown): Promise<{ version: string; type: string; data: string }> {
  if (versionId !== undefined && (typeof versionId !== 'string' || !VERSION.test(versionId))) throw new AvatarError(400, 'invalid_version');
  if (part !== undefined && (typeof part !== 'string' || !PARTS.has(part))) throw new AvatarError(400, 'invalid_part');
  return locked(agentId, async () => {
    const f = await folders(agentId);
    const s = await readState(f.root);
    const id = (versionId as string | undefined) ?? s.current;
    const v = s.versions.find(x => x.id === id);
    if (!v) throw new AvatarError(404, 'no_avatar');
    if (v.kind === 'model') throw new AvatarError(404, 'no_picture');
    let file = v.file;
    if (part !== undefined) {
      if (v.kind !== 'layers' || !v.parts?.includes(part as string)) throw new AvatarError(404, 'no_part');
      const dir = within(f.versions, v.id);
      const names = await fs.readdir(dir);
      const hit = names.find(n => n === `${part}.png` || n === `${part}.webp` || (part === 'talk' && n === 'talk.json'));
      if (!hit) throw new AvatarError(404, 'no_part');
      file = hit;
    }
    const bytes = await readBytes(within(f.versions, v.id), file, MAX_PICTURE_BYTES);
    if (!bytes) throw new AvatarError(404, 'no_picture');
    const ext = file.split('.').pop() ?? '';
    return { version: v.id, type: TYPE_OF[ext] ?? 'application/octet-stream', data: bytes.toString('base64') };
  });
}

// ---- The expression an agent shows now (AV11): set by the agent (MCP show_expression) or the owner. In memory only. ----
const showing = new Map<string, { expression: string; until: number }>();
/** Shows an expression for a few seconds (1–60), or goes back to normal with null. */
export function showExpression(agentId: string, expression: unknown, seconds: unknown = 6): { expression: string | null; until: string | null } {
  agent(agentId);
  if (expression === null || expression === 'normal') { showing.delete(agentId); return { expression: null, until: null }; }
  if (typeof expression !== 'string' || !EXPRESSION_SET.has(expression)) throw new AvatarError(400, 'invalid_expression');
  const s = seconds === undefined ? 6 : seconds;
  if (typeof s !== 'number' || !Number.isFinite(s) || s < 1 || s > 60) throw new AvatarError(400, 'invalid_input');
  const until = Date.now() + Math.round(s * 1000);
  showing.set(agentId, { expression, until });
  if (showing.size > 500) showing.delete(showing.keys().next().value as string);
  return { expression, until: new Date(until).toISOString() };
}
export function expressionNow(agentId: string): { expression: string | null; until: string | null } {
  agent(agentId);
  const x = showing.get(agentId);
  if (!x || x.until <= Date.now()) { showing.delete(agentId); return { expression: null, until: null }; }
  return { expression: x.expression, until: new Date(x.until).toISOString() };
}

// ---- The move an agent's 2D motion avatar plays now (AVATAR-2D-MOTION-01): set by the agent (MCP show_motion) or the owner. In memory only. ----
const moving = new Map<string, { motion: string; until: number }>();
/** Plays a move of the avatar's own list (its id, e.g. dance, rain-walk) for a few seconds (1–60), or back to automatic with null. */
export function showMotion(agentId: string, motion: unknown, seconds: unknown = 8): { motion: string | null; motionUntil: string | null } {
  agent(agentId);
  if (motion === null || motion === 'auto') { moving.delete(agentId); return { motion: null, motionUntil: null }; }
  if (typeof motion !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(motion) || motion.length > 40) throw new AvatarError(400, 'invalid_motion');
  const s = seconds === undefined ? 8 : seconds;
  if (typeof s !== 'number' || !Number.isFinite(s) || s < 1 || s > 60) throw new AvatarError(400, 'invalid_input');
  const until = Date.now() + Math.round(s * 1000);
  moving.set(agentId, { motion, until });
  if (moving.size > 500) moving.delete(moving.keys().next().value as string);
  return { motion, motionUntil: new Date(until).toISOString() };
}
export function motionNow(agentId: string): { motion: string | null; motionUntil: string | null } {
  agent(agentId);
  const x = moving.get(agentId);
  if (!x || x.until <= Date.now()) { moving.delete(agentId); return { motion: null, motionUntil: null }; }
  return { motion: x.motion, motionUntil: new Date(x.until).toISOString() };
}

// ---- The hand pose an agent shows now (AV13): set by the agent (MCP show_gesture) or the owner. In memory only. ----
const gesturing = new Map<string, { gesture: string; until: number }>();
/** Shows a hand pose for a few seconds (1–60), or back to rest with null or 'rest'. */
export function showGesture(agentId: string, gesture: unknown, seconds: unknown = 6): { gesture: string | null; gestureUntil: string | null } {
  agent(agentId);
  if (gesture === null || gesture === 'rest') { gesturing.delete(agentId); return { gesture: null, gestureUntil: null }; }
  if (typeof gesture !== 'string' || !(GESTURES as readonly string[]).includes(gesture)) throw new AvatarError(400, 'invalid_gesture');
  const s = seconds === undefined ? 6 : seconds;
  if (typeof s !== 'number' || !Number.isFinite(s) || s < 1 || s > 60) throw new AvatarError(400, 'invalid_input');
  const until = Date.now() + Math.round(s * 1000);
  gesturing.set(agentId, { gesture, until });
  if (gesturing.size > 500) gesturing.delete(gesturing.keys().next().value as string);
  return { gesture, gestureUntil: new Date(until).toISOString() };
}
export function gestureNow(agentId: string): { gesture: string | null; gestureUntil: string | null } {
  agent(agentId);
  const x = gesturing.get(agentId);
  if (!x || x.until <= Date.now()) { gesturing.delete(agentId); return { gesture: null, gestureUntil: null }; }
  return { gesture: x.gesture, gestureUntil: new Date(x.until).toISOString() };
}
