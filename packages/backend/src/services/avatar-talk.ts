// AVATAR-TALK-RUNTIME-01: talk.json, the numbers a talking-take kit's face picks its frames with (made by the
// Avatar Designer skill's talk_from_take.mjs --kit). Checked field by field and saved again in a clean form;
// anything else is dropped. The same rules as core-ui talk-take.ts parseTalkIndex.

export const MAX_TALK_BYTES = 256 * 1024;
const FPS = 24, MAX_FRAMES = 600;
const SHAPES = ['closed', 'mbp', 'fv', 'l', 'half', 'wide', 'round', 'open'] as const;

const num = (x: unknown, lo: number, hi: number): x is number => typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi;
const ints = (x: unknown, n: number, lo: number, hi: number): x is number[] => Array.isArray(x) && x.length === n && x.every(v => Number.isInteger(v) && v >= lo && v <= hi);
const pair = (x: unknown, lo: number, hi: number): x is [number, number] => Array.isArray(x) && x.length === 2 && x.every(v => num(v, lo, hi));

/** The clean talk.json, or null when it does not fit the rules. */
export function cleanTalkIndex(bytes: Buffer): Buffer | null {
  if (bytes.length > MAX_TALK_BYTES) return null;
  let o: Record<string, unknown>;
  try { o = JSON.parse(bytes.toString('utf8')); } catch { return null; }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  if (o.version !== 1 || o.fps !== FPS || !pair(o.size, 16, 8192) || !Number.isInteger(o.frames) || !num(o.frames, 2, MAX_FRAMES)) return null;
  const n = o.frames as number;
  if (!Number.isInteger(o.rest) || !num(o.rest, 0, n - 1) || !num(o.scale, 1, 1000) || !num(o.hold, 0, 1e5) || !num(o.open, 0, 1e5) || !num(o.jumpScale, 0.1, 100)) return null;
  const costs = o.costs as Record<string, unknown> | undefined;
  if (!costs || typeof costs !== 'object' || !SHAPES.every(s => ints(costs[s], n, 0, 1e7))) return null;
  if (!ints(o.openOf, n, 0, 100) || typeof o.jump !== 'string' || o.jump.length !== Math.ceil(n * n / 3) * 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(o.jump)) return null;
  const [w, h] = o.size as [number, number];
  if (!pair(o.at, 0, 8192) || !pair(o.cell, 1, 1024) || !Number.isInteger(o.cols) || !num(o.cols, 1, 64)) return null;
  const [ax, ay] = o.at as [number, number], [cw, ch] = o.cell as [number, number];
  if (ax + cw > w || ay + ch > h) return null;
  const out: Record<string, unknown> = { version: 1, fps: FPS, size: [w, h], frames: n, rest: o.rest, scale: o.scale, hold: o.hold, open: o.open,
    costs: Object.fromEntries(SHAPES.map(s => [s, costs[s]])), openOf: o.openOf, jumpScale: o.jumpScale, jump: o.jump, at: [ax, ay], cell: [cw, ch], cols: o.cols };
  const e = o.eyes as Record<string, unknown> | undefined;
  if (e !== undefined) {
    if (!e || typeof e !== 'object' || !pair(e.at, 0, 8192) || !pair(e.cell, 1, 1024) || !Number.isInteger(e.frames) || !num(e.frames, 1, 12) || !num(e.firstSeconds, 0, 60) || !pair(e.everySeconds, 0.5, 60)) return null;
    const [ex, ey] = e.at as [number, number], [ew, eh] = e.cell as [number, number], [lo, hi] = e.everySeconds as [number, number];
    if (ex + ew > w || ey + eh > h || lo > hi) return null;
    out.eyes = { at: [ex, ey], cell: [ew, eh], frames: e.frames, firstSeconds: e.firstSeconds, everySeconds: [lo, hi] };
  }
  return Buffer.from(JSON.stringify(out));
}
