/**
 * Pictures for a live wallpaper, made by the owner's own Codex (its picture tool, the owner's sign-in) from the chat
 * beside the wallpaper. The person first sees pictures of the character and of the whole scene and says yes; only then
 * the same scene is made again in layers: the room with an empty window, the view behind it, the things in front, the
 * person and the pet in whole drawings. Every picture has the frame of the scene, so each layer keeps its spot.
 * Files stay in the world's own folder: <world>/pictures/<name>.png and pictures/index.json.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { bundledSkillFolder } from './avatar-design.js';
import { MAX_IMAGE_BYTES, readChatImage, saveChatImage } from './chat-images.js';
import { readRegularFile } from './read-regular-file.js';
import { runCodexPicture } from './subscription-chat.js';
import { MAKER_SKILL } from './wallpaper-worlds.js';
import { q } from '../repositories/sql-steps.js';
import { KEY_HEX, PictureError, around, cut, extent, keyFor, readPng, removeKey, clearRim, clearPatches, resized, clearShine, shaped, sheet, smaller, writePng, together, type Box, type KeyColour, type Pixels } from './picture-cut.js';

export const PICTURE_KINDS = ['character', 'scene', 'room', 'view', 'piece', 'drawing'] as const;
export type PictureKind = typeof PICTURE_KINDS[number];
export const MAX_WORDS = 4000, MAX_PICTURES = 120, MAX_LIKE = 3;
const NAME = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/, PLACE_BYTES = 1.5 * 1024 * 1024, SHEET_BYTES = 4 * 1024 * 1024;
interface Entry { name: string; kind: PictureKind | 'sheet'; words: string; /** Part of the scene this file covers. */ box?: Box; /** Where the window of a room is. */ window?: Box; key?: KeyColour; image?: string; columns?: number; rows?: number; drawings?: number }
export interface MadePicture extends Entry { file: string; note?: string }
export class WallpaperPictureError extends Error {}
const fail = (message: string): never => { throw new WallpaperPictureError(message); };

/** The folder of the pictures of this world, made when it is missing; never outside the world's folder. */
export async function picturesFolder(userId: string, projectId: string): Promise<string> {
  const row = await q.one<{ folder: string }>('SELECT folder FROM genvr_worlds WHERE user_id=? AND project_id=?', userId, projectId);
  const world = row?.folder ? await fs.realpath(row.folder).catch(() => null) : null; if (!world) return fail('This world has no folder yet. Open it in the Studio first.');
  const dir = path.join(world, 'pictures'); await fs.mkdir(dir, { recursive: true });
  if (await fs.realpath(dir) !== dir) return fail('The folder of the pictures leads out of this world.');
  return dir;
}
async function readIndex(dir: string): Promise<Entry[]> {
  try { const v = JSON.parse(Buffer.from((await readRegularFile(path.join(dir, 'index.json'), 1024 * 1024, { root: dir })).data).toString('utf8')) as unknown; return Array.isArray(v) ? v.filter((e): e is Entry => !!e && typeof e === 'object' && typeof e.name === 'string' && NAME.test(e.name)) : []; } catch { return []; }
}
const writing = new Map<string, Promise<unknown>>();
/** Two pictures may be made at the same time; the list is written by one after the other. */
async function keep(dir: string, entry: Entry) {
  const run = (writing.get(dir) ?? Promise.resolve()).catch(() => undefined).then(async () => { const list = [...(await readIndex(dir)).filter(e => e.name !== entry.name), entry]; const file = path.join(dir, `.index-${process.pid}.tmp`); await fs.writeFile(file, JSON.stringify(list, null, 1)); await fs.rename(file, path.join(dir, 'index.json')); });
  writing.set(dir, run); try { await run; } finally { if (writing.get(dir) === run) writing.delete(dir); }
}
const read = async (dir: string, name: string) => Buffer.from((await readRegularFile(path.join(dir, `${name}.png`), 40 * 1024 * 1024, { root: dir })).data);
async function find(dir: string, name: unknown): Promise<Entry> {
  const list = await readIndex(dir), found = typeof name === 'string' ? list.find(e => e.name === name) : undefined;
  return found ?? fail(`There is no picture “${String(name).slice(0, 40)}” in this world. There are: ${list.map(e => e.name).join(', ') || 'none yet'}.`);
}
/** The picture as a chat image: shown in the chat, and the only way a coding app may see a file. */
async function chatImage(dir: string, entry: Entry, sessionId: string): Promise<{ id: string; type: string; name: string; file: string }> {
  const known = readChatImage(sessionId, entry.image); if (known) return known;
  let bytes: Buffer = await read(dir, entry.name); for (let p = readPng(bytes); bytes.length > MAX_IMAGE_BYTES;) { p = smaller(p, 0.8); bytes = writePng(p); }
  const saved = saveChatImage(sessionId, bytes.toString('base64'), `${entry.name}.png`); await keep(dir, { ...entry, image: saved.id }); return readChatImage(sessionId, saved.id)!;
}

const SAME = 'Use the first attached picture as the exact base: same size, same frame, same camera, same perspective, same place, size, line, colours and light of everything that stays. Do not move, crop, zoom or redraw what is not named.';
const ORIGINAL = 'Original art only: no known characters, no brands, no copied place, no real person, no text, letters, logos, watermark or border.';
/** The order for one picture. The agent only describes what to see; frame, layers and colours for cutting are fixed here. */
export function pictureOrder(kind: PictureKind, words: string, key: KeyColour, guide: boolean, likes: number): string {
  const flat = `one completely flat ${key === 'magenta' ? 'magenta' : 'green'} (${KEY_HEX[key]}), without shadow, light, gradient or glow on it, and this colour nowhere else: it does not tint, light or reflect on any edge, leaf, hair, glass or leg; where one sees through glasses or between leaves it shows too`;
  const ways: Record<PictureKind, string> = {
    character: 'Show THREE different looks for one invented character side by side on a plain light ground, full figure, same drawing style, clearly different face, hair and clothes. No numbers or labels.',
    scene: `One whole room, 16:9, seen straight from the front into the open side, eye at half the height of the room. ${guide ? 'The first attached picture is only the guide for the camera: corners, floor line and the place of the window stay there, nothing of its grey look.' : ''} One large window in the back wall with a view behind it. The person sits or works at a side, big enough to be seen well; a pet lies somewhere calm. Keep the middle of the floor free: small figures walk there. Give those small figures places too: a free sill, a shelf with empty compartments, a clear corner of the table. Calm edges. Finished film background quality with much detail, soft light with one lamp, clear depth. Thin walls, never a thick wall or a cut edge.`,
    room: `${SAME} Remove the person, the pet and the things named below, each with all that stands on it, and paint what was hidden behind them: wall, floor, furniture. Everything not named stays exactly as it is: what hangs on the walls or stands at them, rugs, lamps, plants. The glass of the window becomes ${flat}; window frame, bars, sill and everything in front of the glass stay as they are.`,
    view: 'Only what is outside the window of the first attached picture, as one whole picture of its own that fills the frame: same style, hour, weather and colours, as seen through the window and continued to all sides. No window frame, no room, no thing from the room, no rain or snow that falls (that comes by itself).',
    piece: `${SAME} Show ONLY what is named below, whole, exactly where it is in the base picture. Everything else becomes ${flat}. No shadow on the ground.`,
    drawing: `${SAME} This is one drawing of an animated film. Show ONLY the figure named below, whole, exactly where it is; change only what is described. Everything else becomes ${flat}. Two arms, two hands, nothing cut off, no hand through a thing. No shadow on the ground.`,
  };
  return `Make exactly one picture with your picture tool, landscape 16:9, then answer with one short word. Use no other tool.\n\n${ways[kind]}\n${likes > (guide ? 1 : 0) ? 'Follow the other attached pictures for the style and the looks of the person.\n' : ''}${ORIGINAL}\n\nWhat to show:\n${words}`;
}

export async function makeWallpaperPicture(at: { userId: string; projectId: string; sessionId: string }, input: { kind: PictureKind; name: string; words: string; like?: string[] }, signal: AbortSignal, make = runCodexPicture): Promise<MadePicture> {
  const { kind, name, words, like = [] } = input;
  if (!PICTURE_KINDS.includes(kind)) return fail(`kind must be one of ${PICTURE_KINDS.join(', ')}.`);
  if (typeof name !== 'string' || !NAME.test(name)) return fail('name: small letters, digits and hyphens, at most 40, for example rain-attic.');
  if (typeof words !== 'string' || !words.trim() || words.length > MAX_WORDS) return fail(`Describe what to see, at most ${MAX_WORDS} characters.`);
  if (!Array.isArray(like) || like.length > MAX_LIKE) return fail(`like: at most ${MAX_LIKE} names.`);
  const dir = await picturesFolder(at.userId, at.projectId), list = await readIndex(dir), old = list.find(e => e.name === name);
  if (!old && list.length >= MAX_PICTURES) return fail(`This world has ${MAX_PICTURES} pictures already.`);
  const layer = kind !== 'character' && kind !== 'scene'; if (layer && !like.length) return fail(`A ${kind} follows a picture the person said yes to: name it in like, the scene first.`);
  const refs = await Promise.all(like.map(one => find(dir, one)));
  if (layer && refs[0]!.kind !== 'scene' && refs[0]!.kind !== 'drawing') return fail(`The first name in like must be the scene (or, for a drawing, the drawing before it).`);
  const base = layer ? readPng(await read(dir, refs[0]!.name)) : null, key = refs[0]?.key ?? (base ? keyFor(base) : 'magenta'), files: string[] = [];
  for (const ref of refs) files.push((await chatImage(dir, ref, at.sessionId)).file);
  const guide = kind === 'scene'; if (guide) {
    const skill = await bundledSkillFolder(MAKER_SKILL), bytes = skill && await fs.readFile(path.join(skill, 'assets', 'room-guide.png')).catch(() => null);
    if (bytes) { const saved = saveChatImage(at.sessionId, bytes.toString('base64'), 'guide.png'); files.unshift(readChatImage(at.sessionId, saved.id)!.file); }
  }
  const order = pictureOrder(kind, words.trim(), key, guide && files.length > refs.length, files.length);
  // Now and then Codex answers with words instead of a picture: ask once more, never oftener.
  const painted = await make(order, files, signal).catch((error: unknown) => { if (signal.aborted || (error as Error)?.message !== 'no_picture') throw error; return make(order, files, signal); });
  let picture: Pixels = readPng(painted);
  if (kind !== 'character' && Math.abs(picture.width / picture.height - 16 / 9) > 0.2) return fail(`The picture came back ${picture.width} x ${picture.height}, not 16:9. Order it again.`);
  if (kind !== 'character') picture = shaped(picture, 16 / 9);
  const entry: Entry = { name, kind, words: words.trim().slice(0, 300) }; let note: string | undefined;
  if (kind === 'room' || kind === 'piece' || kind === 'drawing') {
    entry.key = key; const gone = removeKey(picture, key);
    if (gone < (kind === 'room' ? 0.01 : 0.3)) return fail(kind === 'room' ? 'The window did not come back empty. Order the room again.' : 'The ground around it did not come back empty. Order it again.');
    if (key === 'magenta') { if (kind === 'room') clearShine(picture); else { clearRim(picture); clearPatches(picture); if (kind === 'piece') clearShine(picture); } }
    const seen = extent(picture, kind === 'room'); if (!seen) return fail('There is nothing in this picture. Order it again.');
    if (kind === 'room') entry.window = seen; else if (kind === 'piece') { const part = cut(picture, around(seen, 0.02)); picture = part.picture; entry.box = part.box; } else entry.box = seen;
  }
  if (kind === 'view') {
    const room = list.filter(e => e.window).at(-1);
    if (room) { const box = around(room.window!, 0.25); entry.box = box; picture = shaped(picture, box[2] * 16 / (box[3] * 9)); } else note = 'Make the room first, then the view again: its size comes from the window of the room.';
  }
  let bytes = writePng(picture); const most = kind === 'room' ? SHEET_BYTES : kind === 'view' || kind === 'piece' ? PLACE_BYTES : Infinity;
  while (bytes.length > most) { picture = smaller(picture, 0.85); bytes = writePng(picture); }
  await fs.writeFile(path.join(dir, `${name}.png`), bytes); await keep(dir, entry);
  return { ...entry, file: path.join(dir, `${name}.png`), ...(note ? { note } : {}) };
}

/** The drawings of one movement on one sheet, cut at the same place, ready for place_picture. */
export async function drawingsSheet(at: { userId: string; projectId: string }, name: unknown, names: unknown): Promise<MadePicture> {
  if (typeof name !== 'string' || !NAME.test(name)) return fail('name: small letters, digits and hyphens.');
  if (!Array.isArray(names) || !names.length || names.length > 64) return fail('pictures: 1 to 64 names of drawings, in order.');
  const dir = await picturesFolder(at.userId, at.projectId), entries = []; for (const one of names) entries.push(await find(dir, one));
  const wrong = entries.find(e => e.kind !== 'drawing' || !e.box); if (wrong) return fail(`“${wrong.name}” is not a drawing.`);
  let drawings = []; for (const e of entries) drawings.push(readPng(await read(dir, e.name)));
  // The picture maker sometimes gives back one point less: the same drawing, so it is brought to the size of the first one.
  const first = drawings[0]!; drawings = drawings.map(d => (d.width !== first.width || d.height !== first.height) && Math.abs(d.width / first.width - 1) < 0.01 && Math.abs(d.height / first.height - 1) < 0.01 ? resized(d, first.width, first.height) : d);
  const box = around(together(entries.map(e => e.box!)), 0.02);
  for (;;) {
    const made = sheet(drawings, box), bytes = writePng(made.picture);
    if (bytes.length > SHEET_BYTES) { drawings = drawings.map(d => smaller(d, 0.85)); continue; }
    const entry: Entry = { name, kind: 'sheet', words: names.join(', ').slice(0, 300), box: made.box, columns: made.columns, rows: made.rows, drawings: names.length };
    await fs.writeFile(path.join(dir, `${name}.png`), bytes); await keep(dir, entry); return { ...entry, file: path.join(dir, `${name}.png`) };
  }
}
export async function wallpaperPictures(at: { userId: string; projectId: string }): Promise<MadePicture[]> { const dir = await picturesFolder(at.userId, at.projectId); return (await readIndex(dir)).map(e => ({ ...e, file: path.join(dir, `${e.name}.png`) })); }
export async function picturesForChat(at: { userId: string; projectId: string; sessionId: string }, names: unknown): Promise<{ id: string; type: string; name: string }[]> {
  if (!Array.isArray(names) || !names.length || names.length > 8) return fail('pictures: 1 to 8 names.');
  const dir = await picturesFolder(at.userId, at.projectId), out = []; for (const one of names) { const { id, type, name } = await chatImage(dir, await find(dir, one), at.sessionId); out.push({ id, type, name }); } return out;
}
const numbers = (box: Box) => `[${box.map(n => Math.round(n * 10000) / 10000).join(', ')}]`;
/** What the agent needs to go on: the file and how place_picture takes it. */
export function pictureLine(p: MadePicture): string {
  const place = p.kind === 'room' ? 'place_picture as "room"' : p.kind === 'view' && p.box ? `place_picture as "piece", inRoom {box: ${numbers(p.box)}, depth: 7}` : p.kind === 'piece' && p.box ? `place_picture as "piece", inRoom {box: ${numbers(p.box)}}` : p.kind === 'sheet' && p.box ? `place_picture as "piece", inRoom {box: ${numbers(p.box)}}, drawings {columns: ${p.columns}, rows: ${p.rows}}, drawings 0 to ${p.drawings! - 1}` : '';
  return `${p.name} (${p.kind}): ${p.file}${place ? `. ${place}` : ''}`;
}
export { PictureError };
