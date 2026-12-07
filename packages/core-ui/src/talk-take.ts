// AVATAR-TALK-RUNTIME-01: the face talks with real frames of its own talking take (Avatar Designer skill §4d).
// The kit brings the take's pause frame (talk_rest), one cell per usable take frame (talk_mouths: the mouth,
// lower cheeks and jaw, already registered and cut at the jaw line), the blink cells (talk_eyes) and talk.json:
// the numbers to pick cells with. The face shows the pause frame and lays one cell over it, so the head, neck
// and body never move. The pick is the same Viterbi as the skill's talk_from_take.mjs: keep both the same.
// Pure functions (tested); AvatarFace draws.

import type { MouthShape } from './lip-sync';

import { TALK_FPS } from './lip-sync';
export { TALK_FPS };
export const TALK_SHAPES: readonly MouthShape[] = ['closed', 'mbp', 'fv', 'l', 'half', 'wide', 'round', 'open'];
const MAX_FRAMES = 600;

export type TalkEyes = { at: [number, number]; cell: [number, number]; frames: number; firstSeconds: number; everySeconds: [number, number] };
export type TalkIndex = {
  version: 1; fps: number; size: [number, number]; frames: number; rest: number; scale: number; hold: number; open: number;
  costs: Record<MouthShape, number[]>; openOf: number[]; jumpScale: number; jump: string;
  at: [number, number]; cell: [number, number]; cols: number; eyes?: TalkEyes;
};
export type { Wanted } from './lip-sync';
import type { Wanted } from './lip-sync';

const num = (x: unknown, lo: number, hi: number): x is number => typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi;
const ints = (x: unknown, n: number, lo: number, hi: number): x is number[] => Array.isArray(x) && x.length === n && x.every(v => Number.isInteger(v) && v >= lo && v <= hi);
const pair = (x: unknown, lo: number, hi: number): x is [number, number] => Array.isArray(x) && x.length === 2 && x.every(v => num(v, lo, hi));

/** talk.json checked field by field; anything else is dropped. Null when it does not fit the rules. */
export function parseTalkIndex(x: unknown): TalkIndex | null {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
  const o = x as Record<string, unknown>;
  if (o.version !== 1 || o.fps !== TALK_FPS || !pair(o.size, 16, 8192) || !Number.isInteger(o.frames) || !num(o.frames, 2, MAX_FRAMES)) return null;
  const n = o.frames as number;
  if (!Number.isInteger(o.rest) || !num(o.rest, 0, n - 1) || !num(o.scale, 1, 1000) || !num(o.hold, 0, 1e5) || !num(o.open, 0, 1e5) || !num(o.jumpScale, 0.1, 100)) return null;
  if (!o.costs || typeof o.costs !== 'object' || !TALK_SHAPES.every(s => ints((o.costs as Record<string, unknown>)[s], n, 0, 1e7))) return null;
  if (!ints(o.openOf, n, 0, 100) || typeof o.jump !== 'string' || o.jump.length !== Math.ceil(n * n / 3) * 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(o.jump)) return null;
  const [w, h] = o.size as [number, number];
  if (!pair(o.at, 0, 8192) || !pair(o.cell, 1, 1024) || !Number.isInteger(o.cols) || !num(o.cols, 1, 64)) return null;
  const [ax, ay] = o.at as [number, number], [cw, ch] = o.cell as [number, number];
  if (ax + cw > w || ay + ch > h) return null;
  const costs = Object.fromEntries(TALK_SHAPES.map(s => [s, [...(o.costs as Record<string, number[]>)[s]!]])) as Record<MouthShape, number[]>;
  const out: TalkIndex = { version: 1, fps: TALK_FPS, size: [w, h], frames: n, rest: o.rest as number, scale: o.scale as number, hold: o.hold as number, open: o.open as number,
    costs, openOf: [...o.openOf as number[]], jumpScale: o.jumpScale as number, jump: o.jump, at: [ax, ay], cell: [cw, ch], cols: o.cols as number };
  const e = o.eyes as Record<string, unknown> | undefined;
  if (e && typeof e === 'object' && pair(e.at, 0, 8192) && pair(e.cell, 1, 1024) && Number.isInteger(e.frames) && num(e.frames, 1, 12) && num(e.firstSeconds, 0, 60) && pair(e.everySeconds, 0.5, 60)
    && (e.at as number[])[0]! + (e.cell as number[])[0]! <= w && (e.at as number[])[1]! + (e.cell as number[])[1]! <= h && (e.everySeconds as number[])[0]! <= (e.everySeconds as number[])[1]!) {
    out.eyes = { at: [...e.at as [number, number]], cell: [...e.cell as [number, number]], frames: e.frames as number, firstSeconds: e.firstSeconds as number, everySeconds: [...e.everySeconds as [number, number]] };
  }
  return out;
}

/** The jump costs as bytes: jump[i * frames + j] in 1/jumpScale steps, 255 = never. */
export function talkJumps(ix: TalkIndex): Uint8Array {
  const bin = atob(ix.jump), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const step = (ix: TalkIndex, jumps: Uint8Array, i: number, j: number) => j === i + 1 ? 0 : j === i ? ix.hold / ix.scale : jumps[i * ix.frames + j] === 255 ? Infinity : jumps[i * ix.frames + j]! / ix.jumpScale;

/** One cell per wanted frame: playing on to the next take frame is free, a hold or a jump costs, a frame costs by how well it shows the shape and opening. */
export function planTalk(ix: TalkIndex, wanted: Wanted[], jumps = talkJumps(ix)): number[] {
  if (!wanted.length) return [];
  const m = ix.frames, S = ix.scale, openMax = Math.max(...wanted.map(r => r.open)) || 1;
  const cost = (t: number, j: number) => ix.costs[wanted[t]!.shape][j]! / S + (ix.open / S) * Math.abs(ix.openOf[j]! / 100 - wanted[t]!.open / openMax);
  let acc = new Float64Array(m);
  for (let j = 0; j < m; j++) acc[j] = cost(0, j);
  const back: Int32Array[] = [];
  for (let t = 1; t < wanted.length; t++) {
    const next = new Float64Array(m), bk = new Int32Array(m);
    for (let j = 0; j < m; j++) {
      let b = Infinity, bi = 0;
      for (let i = 0; i < m; i++) { const c = acc[i]! + step(ix, jumps, i, j); if (c < b) { b = c; bi = i; } }
      next[j] = b + cost(t, j); bk[j] = bi;
    }
    acc = next; back.push(bk);
  }
  let j = 0;
  for (let k = 1; k < m; k++) if (acc[k]! < acc[j]!) j = k;
  const cells = [j];
  for (let t = wanted.length - 2; t >= 0; t--) { j = back[t]![j]!; cells.unshift(j); }
  return cells;
}

/** One frame at a time, for the moment before the voice is read or a voice with no text: the best next cell from here. */
export function nextTalkCell(ix: TalkIndex, jumps: Uint8Array, prev: number, want: Wanted): number {
  let best = prev, b = Infinity;
  for (let j = 0; j < ix.frames; j++) {
    const c = step(ix, jumps, prev, j) + ix.costs[want.shape][j]! / ix.scale + (ix.open / ix.scale) * Math.abs(ix.openOf[j]! / 100 - want.open);
    if (c < b) { b = c; best = j; }
  }
  return best;
}

/** Where a cell sits in its atlas (pixels). */
export function cellOrigin(cols: number, cell: [number, number], k: number): [number, number] { return [(k % cols) * cell[0], Math.floor(k / cols) * cell[1]]; }

/** Seconds until the next blink: the take's own pace, between everySeconds[0] and [1]. */
export function nextTalkBlink(eyes: TalkEyes, random = Math.random): number { return eyes.everySeconds[0] + (eyes.everySeconds[1] - eyes.everySeconds[0]) * random(); }

/** A kit plays its talking take when it has the three parts and a usable talk.json. */
export function hasTalkTake(images: Record<string, string>): boolean { return !!(images.talk_rest && images.talk_mouths && images.talk); }

/** talk.json from the kit's `talk` part (a data: URL), or null. */
export function talkIndexOf(src: string | undefined): TalkIndex | null {
  if (!src) return null;
  const m = /^data:application\/json;base64,([A-Za-z0-9+/]+={0,2})$/.exec(src);
  if (!m) return null;
  try {
    const bin = atob(m[1]!), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return parseTalkIndex(JSON.parse(new TextDecoder().decode(bytes)));
  } catch { return null; }
}
