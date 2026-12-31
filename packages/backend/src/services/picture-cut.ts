/**
 * Small picture work for own wallpaper pictures, without a picture library: read and write PNG, turn one flat colour
 * into nothing, cut to what is there, and put drawings of a figure on one sheet.
 */
import { deflateSync, inflateSync } from 'node:zlib';

export interface Pixels { width: number; height: number; /** Red, green, blue and opacity, 8 bits each. */ data: Buffer }
/** Left and top edge, width and height, as shares of a picture. */
export type Box = [number, number, number, number];
export class PictureError extends Error {}
const SIGN = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), MAX_SIDE = 4096;

export function readPng(file: Buffer): Pixels {
  if (file.length < 33 || !file.subarray(0, 8).equals(SIGN)) throw new PictureError('This is not a PNG picture.');
  const width = file.readUInt32BE(16), height = file.readUInt32BE(20), depth = file[24], colour = file[25]!, channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[colour];
  if (!width || !height || width > MAX_SIDE || height > MAX_SIDE) throw new PictureError(`A picture may be at most ${MAX_SIDE} pixels wide and high.`);
  if (depth !== 8 || !channels || file[28] !== 0) throw new PictureError('This kind of PNG is not supported.');
  const parts: Buffer[] = [];
  for (let at = 8; at + 12 <= file.length;) { const size = file.readUInt32BE(at), name = file.toString('latin1', at + 4, at + 8); if (at + 12 + size > file.length) break; if (name === 'IDAT') parts.push(file.subarray(at + 8, at + 8 + size)); if (name === 'IEND') break; at += 12 + size; }
  const line = width * channels, raw = inflateSync(Buffer.concat(parts), { maxOutputLength: (line + 1) * height }), data = Buffer.alloc(width * height * 4);
  if (raw.length < (line + 1) * height) throw new PictureError('This picture is not complete.');
  let before = Buffer.alloc(line);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (line + 1)]!, row = raw.subarray(y * (line + 1) + 1, (y + 1) * (line + 1));
    for (let i = 0; i < line; i++) {
      const a = i >= channels ? row[i - channels]! : 0, b = before[i]!, c = i >= channels ? before[i - channels]! : 0;
      if (filter === 1) row[i] = row[i]! + a; else if (filter === 2) row[i] = row[i]! + b; else if (filter === 3) row[i] = row[i]! + ((a + b) >> 1);
      else if (filter === 4) { const p = a + b - c, x = Math.abs(p - a), z = Math.abs(p - b), w = Math.abs(p - c); row[i] = row[i]! + (x <= z && x <= w ? a : z <= w ? b : c); }
    }
    for (let x = 0; x < width; x++) {
      const s = x * channels, d = (y * width + x) * 4, grey = channels < 3;
      data[d] = row[s]!; data[d + 1] = row[grey ? s : s + 1]!; data[d + 2] = row[grey ? s : s + 2]!; data[d + 3] = channels === 4 ? row[s + 3]! : channels === 2 ? row[s + 1]! : 255;
    }
    before = row;
  }
  return { width, height, data };
}

const TABLE = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; return c >>> 0; });
const chunk = (name: string, body: Buffer) => { const out = Buffer.alloc(body.length + 12); out.writeUInt32BE(body.length, 0); out.write(name, 4, 'latin1'); body.copy(out, 8); let c = ~0; for (let i = 4; i < body.length + 8; i++) c = (c >>> 8) ^ TABLE[(c ^ out[i]!) & 255]!; out.writeUInt32BE(~c >>> 0, body.length + 8); return out; };
/** Without a transparent pixel it is written without opacity, which is a good deal smaller. */
export function writePng({ width, height, data }: Pixels): Buffer {
  let clear = false; for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) { clear = true; break; }
  const channels = clear ? 4 : 3, line = width * channels, raw = Buffer.alloc((line + 1) * height); let before = Buffer.alloc(line), row = Buffer.alloc(line);
  const tries = [0, 1, 2, 4].map(filter => ({ filter, out: Buffer.alloc(line) }));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) { const s = (y * width + x) * 4, d = x * channels; for (let c = 0; c < 3; c++) row[d + c] = data[s + c]!; if (clear) row[d + 3] = data[s + 3]!; }
    let best = tries[0]!, least = Infinity;
    for (const one of tries) {
      let sum = 0;
      for (let i = 0; i < line; i++) {
        const a = i >= channels ? row[i - channels]! : 0, b = before[i]!, c = i >= channels ? before[i - channels]! : 0; let guess = 0;
        if (one.filter === 1) guess = a; else if (one.filter === 2) guess = b; else if (one.filter === 4) { const p = a + b - c, u = Math.abs(p - a), v = Math.abs(p - b), w = Math.abs(p - c); guess = u <= v && u <= w ? a : v <= w ? b : c; }
        const n = (row[i]! - guess) & 255; one.out[i] = n; sum += n < 128 ? n : 256 - n;
      }
      if (sum < least) { least = sum; best = one; }
    }
    raw[y * (line + 1)] = best.filter; best.out.copy(raw, y * (line + 1) + 1); [before, row] = [row, before];
  }
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head.set([8, clear ? 6 : 2, 0, 0, 0], 8);
  return Buffer.concat([SIGN, chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/** The flat colour behind a thing. Magenta, except for pictures that are purple or pink themselves. */
export type KeyColour = 'magenta' | 'green';
export const KEY_HEX: Record<KeyColour, string> = { magenta: '#FF00FF', green: '#00FF00' };
const keyness = (key: KeyColour, r: number, g: number, b: number) => (key === 'magenta' ? Math.min(r, b) - g : g - Math.max(r, b)) / 255;
export function keyFor({ data }: Pixels): KeyColour {
  let magenta = 0, green = 0;
  for (let i = 0; i < data.length; i += 4 * 7) { if (keyness('magenta', data[i]!, data[i + 1]!, data[i + 2]!) > 0.1) magenta++; if (keyness('green', data[i]!, data[i + 1]!, data[i + 2]!) > 0.1) green++; }
  return magenta > green ? 'green' : 'magenta';
}
/** How many points around a cut are cleaned of the flat colour, and get the colour of the thing where it ends. */
const EDGE = 5;
/** For every point: how far it is from a point that `is` asks for, up to EDGE; larger means farther. */
function near(width: number, height: number, is: (i: number) => boolean, most = EDGE): Uint8Array {
  const far = new Uint8Array(width * height).fill(most + 1); let last: number[] = []; for (let i = 0; i < far.length; i++) if (is(i)) { far[i] = 0; last.push(i); }
  for (let step = 1; step <= most; step++) { const next: number[] = []; for (const i of last) { const x = i % width; for (const j of [x ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) if (j >= 0 && j < far.length && far[j]! > most) { far[j] = step; next.push(j); } } last = next; }
  return far;
}
/** Turns the flat colour into nothing and takes its shine off the edges. Returns the share of the picture that went. */
export function removeKey({ width, height, data }: Pixels, key: KeyColour): number {
  let gone = 0; const from = 0.22, to = 0.55, all = width * height, mixed = new Uint8Array(all), k = (i: number) => keyness(key, data[i * 4]!, data[i * 4 + 1]!, data[i * 4 + 2]!), flat = near(width, height, i => k(i) > to);
  for (let i = 0; i < all; i++) {
    // At the edge even a little of the flat colour makes a point half empty.
    const much = k(i), least = flat[i]! <= EDGE ? 0.05 : from, d = i * 4;
    // Farther inside only a shine of the flat colour goes; the scene itself has none of it, else the other colour was chosen.
    if (much <= least) { if (much > 0.02) { const less = Math.round(much * 255); if (key === 'magenta') { data[d] = Math.max(0, data[d]! - less); data[d + 2] = Math.max(0, data[d + 2]! - less); } else data[d + 1] = Math.max(0, data[d + 1]! - less); } continue; }
    mixed[i] = 1;
    const left = Math.max(0.05, 1 - much), clear = (n: number, full: boolean) => Math.max(0, Math.min(255, Math.round((n - (full ? much * 255 : 0)) / left)));
    data[d + 3] = much >= to ? 0 : Math.round(data[d + 3]! * (1 - (much - least) / (to - least)));
    data[d] = clear(data[d]!, key === 'magenta'); data[d + 1] = clear(data[d + 1]!, key === 'green'); data[d + 2] = clear(data[d + 2]!, key === 'magenta');
    // Thin hair has no clean middle: no pink and no purple there either.
    if (key === 'magenta') { data[d + 2] = Math.min(data[d + 2]!, data[d + 1]! + 8); data[d] = Math.min(data[d]!, data[d + 1]! * 2.6 + 12); } else data[d + 1] = Math.min(data[d + 1]!, Math.max(data[d]!, data[d + 2]!) + 8);
  }
  // Points that were mixed with the flat colour, and the empty ones beside them, take the colour of the clean thing next to them:
  // no coloured rim, and no dark one when the picture is drawn smaller.
  const thing = near(width, height, i => !mixed[i] && data[i * 4 + 3]! >= 128);
  for (let step = 1; step <= EDGE; step++) for (let i = 0; i < all; i++) if (thing[i] === step) {
    const x = i % width; let r = 0, g = 0, b = 0, n = 0; for (const j of [x ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) if (j >= 0 && j < all && thing[j] === step - 1) { r += data[j * 4]!; g += data[j * 4 + 1]!; b += data[j * 4 + 2]!; n++; }
    if (n) { data[i * 4] = Math.round(r / n); data[i * 4 + 1] = Math.round(g / n); data[i * 4 + 2] = Math.round(b / n); }
  }
  for (let i = 0; i < all; i++) { if (data[i * 4 + 3]! < 128) gone++; if (thing[i]! > EDGE && data[i * 4 + 3]! < 128) data.fill(0, i * 4, i * 4 + 4); }
  return gone / all;
}
/** Points a frame around an opening can take a shine from. */
const SHINE = 14;
/**
 * The painter lets the magenta behind an opening shine on the wood around it. Wood has far less blue than green, so
 * `keyness` does not see it: the frame turns wine red. Here the wood a little farther away says how much red belongs
 * to its yellow; what is redder near the opening loses that much red and blue. Only warm colours, only in a room
 * or on a loose thing (thin legs of a stool), never on a figure.
 */
export function clearShine({ width, height, data }: Pixels): void {
  const all = width * height, far = near(width, height, i => data[i * 4 + 3]! < 128, SHINE * 3), wood: number[] = [];
  const warm = (d: number) => data[d]! > data[d + 1]! && data[d]! - Math.min(data[d + 1]!, data[d + 2]!) > 24;
  for (let i = 0; i < all; i++) if (far[i]! > SHINE && far[i]! <= SHINE * 3) { const d = i * 4; if (warm(d) && data[d + 1]! > data[d + 2]!) wood.push((data[d + 1]! - data[d + 2]!) / (data[d]! - data[d + 1]!)); }
  if (wood.length < 200) return;
  wood.sort((a, b) => a - b); const share = Math.min(2, wood[Math.floor(wood.length / 4)]!);
  for (let i = 0; i < all; i++) if (far[i]! > 0 && far[i]! <= SHINE) {
    const d = i * 4; if (!warm(d)) continue;
    const r = data[d]!, g = data[d + 1]!, b = data[d + 2]!, less = (share * (r - g) - (g - b)) / (1 + share);
    if (less > 1) { data[d] = Math.max(g, Math.round(r - less)); data[d + 2] = Math.max(0, Math.round(b - less)); }
  }
}
/** The same shine on the rim of a loose thing or a figure: the rim may not be pinker than the thing just behind it. */
export function clearRim({ width, height, data }: Pixels): void {
  const all = width * height, rim = 7, far = near(width, height, i => data[i * 4 + 3]! < 128, rim), pink = new Float32Array(all);
  const own = (d: number) => Math.min((data[d]! + data[d + 2]!) / 2 - data[d + 1]!, data[d]! * 2);
  for (let i = 0; i < all; i++) if (far[i]! >= rim) pink[i] = own(i * 4);
  for (let step = rim - 1; step >= 1; step--) for (let i = 0; i < all; i++) if (far[i] === step) {
    const x = i % width; let sum = 0, n = 0;
    for (const j of [x ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) if (j >= 0 && j < all && far[j] === step + 1) { sum += pink[j]!; n++; }
    const d = i * 4, mine = own(d), more = n ? mine - sum / n : 0; pink[i] = more > 0 ? sum / n : mine;
    if (more > 3) { data[d] = Math.max(0, Math.round(data[d]! - more)); data[d + 2] = Math.max(0, Math.round(data[d + 2]! - more)); }
  }
}
/**
 * Thin locks and corners can be pink all the way through, so there is nothing clean behind them. Every small pink
 * patch at the edge takes the colour of the nearest clean point and keeps its own light. A patch that lies
 * mostly inside the figure is really pink (a dress, a cushion) and stays. Runs after removeKey, which has already taken blue
 * down to green: what is left of the shine is a red with as much blue as green, and brown, skin and wood have less.
 */
export function clearPatches({ width, height, data }: Pixels): void {
  const all = width * height, deep = 18, far = near(width, height, i => data[i * 4 + 3]! < 128, deep), pinkish = (d: number) => data[d]! > data[d + 1]! * 1.35 + 6 && data[d + 2]! > data[d + 1]! * 0.72;
  const patch = new Uint8Array(all), sides = (i: number) => { const x = i % width; return [x ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width].filter(j => j >= 0 && j < all); };
  const seen = new Uint8Array(all);
  for (let i = 0; i < all; i++) if (!seen[i] && data[i * 4 + 3]! > 0 && pinkish(i * 4)) {
    const list = [i]; seen[i] = 1; let inside = 0;
    for (let n = 0; n < list.length; n++) { const at = list[n]!; if (far[at]! > deep) inside++; for (const j of sides(at)) if (!seen[j] && data[j * 4 + 3]! > 0 && pinkish(j * 4)) { seen[j] = 1; list.push(j); } }
    if (inside < list.length * 0.3) for (const at of list) if (far[at]! <= deep) patch[at] = 1;
  }
  // Around such a patch the shine goes on as a strong red: that is no clean colour to take.
  const more: number[] = []; for (let i = 0; i < all; i++) if (patch[i]) more.push(i);
  for (let n = 0; n < more.length; n++) for (const j of sides(more[n]!)) if (!patch[j] && far[j]! <= deep && data[j * 4 + 3]! > 0 && data[j * 4]! > data[j * 4 + 1]! * 2.05) { patch[j] = 1; more.push(j); }
  const light = (d: number) => data[d]! * 0.3 + data[d + 1]! * 0.59 + data[d + 2]! * 0.11;
  let last: number[] = []; for (let i = 0; i < all; i++) if (!patch[i] && data[i * 4 + 3]! >= 128) last.push(i);
  for (let step = 0; step < 40 && last.length; step++) {
    const next: number[] = [];
    for (const i of last) for (const j of sides(i)) if (patch[j]) {
      const from = i * 4, to = j * 4, share = Math.min(1.25, light(to) / Math.max(8, light(from)));
      for (let k = 0; k < 3; k++) data[to + k] = Math.min(255, Math.round(data[from + k]! * share)); patch[j] = 0; next.push(j);
    }
    last = next;
  }
}
/** Where this picture shows something (or, with `clear`, where it shows nothing). Single stray points do not count. */
export function extent({ width, height, data }: Pixels, clear = false): Box | null {
  const rows = new Uint32Array(height), columns = new Uint32Array(width);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if ((data[(y * width + x) * 4 + 3]! < 128) === clear) { rows[y]!++; columns[x]!++; }
  const ends = (list: Uint32Array) => { const least = 3; let a = 0, b = list.length - 1; while (a <= b && list[a]! < least) a++; while (b >= a && list[b]! < least) b--; return b < a ? null : [a, b + 1] as const; };
  const x = ends(columns), y = ends(rows); return x && y ? [x[0] / width, y[0] / height, (x[1] - x[0]) / width, (y[1] - y[0]) / height] : null;
}
export const around = ([l, t, w, h]: Box, share: number): Box => { const x = Math.max(0, l - w * share), y = Math.max(0, t - h * share); return [x, y, Math.min(1, l + w * (1 + share)) - x, Math.min(1, t + h * (1 + share)) - y]; };
export const together = (boxes: readonly Box[]): Box => { const l = Math.min(...boxes.map(b => b[0])), t = Math.min(...boxes.map(b => b[1])); return [l, t, Math.max(...boxes.map(b => b[0] + b[2])) - l, Math.max(...boxes.map(b => b[1] + b[3])) - t]; };
const pixelsOf = (box: Box, { width, height }: Pixels) => { const x = Math.floor(box[0] * width), y = Math.floor(box[1] * height); return { x, y, w: Math.max(1, Math.min(width - x, Math.ceil(box[2] * width))), h: Math.max(1, Math.min(height - y, Math.ceil(box[3] * height))) }; };
/** Cuts this part out; the box that comes back is the one that really was cut, on whole points. */
export function cut(picture: Pixels, box: Box): { picture: Pixels; box: Box } {
  const { x, y, w, h } = pixelsOf(box, picture), data = Buffer.alloc(w * h * 4);
  for (let j = 0; j < h; j++) picture.data.copy(data, j * w * 4, ((y + j) * picture.width + x) * 4, ((y + j) * picture.width + x + w) * 4);
  return { picture: { width: w, height: h, data }, box: [x / picture.width, y / picture.height, w / picture.width, h / picture.height] };
}
/** The middle of a picture in this shape (width through height). */
export function shaped(picture: Pixels, shape: number): Pixels {
  const now = picture.width / picture.height, wide = now > shape ? shape / now : 1, high = now > shape ? 1 : now / shape;
  return cut(picture, [(1 - wide) / 2, (1 - high) / 2, wide, high]).picture;
}
/** Drawings of one figure, all cut at the same place, in a grid of equal cells. */
export function sheet(drawings: readonly Pixels[], box: Box): { picture: Pixels; columns: number; rows: number; box: Box } {
  const cells = drawings.map(d => cut(d, box)), { width: w, height: h } = cells[0]!.picture;
  if (cells.some(c => c.picture.width !== w || c.picture.height !== h)) throw new PictureError('The drawings do not have the same size.');
  let best: { columns: number; rows: number; size: number } | null = null;
  for (let columns = 1; columns <= Math.min(16, cells.length); columns++) { const rows = Math.ceil(cells.length / columns), size = Math.max(columns * w, rows * h); if (rows <= 16 && size <= MAX_SIDE && (!best || size < best.size)) best = { columns, rows, size }; }
  if (!best) throw new PictureError('These drawings are too large for one sheet. Use fewer of them.');
  const { columns, rows } = best, width = columns * w, data = Buffer.alloc(width * rows * h * 4);
  cells.forEach(({ picture }, n) => { const left = (n % columns) * w, top = Math.floor(n / columns) * h; for (let j = 0; j < h; j++) picture.data.copy(data, ((top + j) * width + left) * 4, j * w * 4, (j + 1) * w * 4); });
  return { picture: { width, height: rows * h, data }, columns, rows, box: cells[0]!.box };
}
/** A smaller copy; every point is the mean of the points it stands for. */
export const smaller = (picture: Pixels, share: number): Pixels => resized(picture, Math.max(1, Math.round(picture.width * share)), Math.max(1, Math.round(picture.height * share)));
export function resized(picture: Pixels, width: number, height: number): Pixels {
  const data = Buffer.alloc(width * height * 4), sx = picture.width / width, sy = picture.height / height;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const x0 = x * sx, x1 = (x + 1) * sx, y0 = y * sy, y1 = (y + 1) * sy; let r = 0, g = 0, b = 0, a = 0, all = 0;
    for (let j = Math.floor(y0); j < Math.min(picture.height, Math.ceil(y1)); j++) for (let i = Math.floor(x0); i < Math.min(picture.width, Math.ceil(x1)); i++) {
      const w = (Math.min(i + 1, x1) - Math.max(i, x0)) * (Math.min(j + 1, y1) - Math.max(j, y0)), s = (j * picture.width + i) * 4, o = w * picture.data[s + 3]!;
      r += picture.data[s]! * o; g += picture.data[s + 1]! * o; b += picture.data[s + 2]! * o; a += o; all += w;
    }
    const d = (y * width + x) * 4; if (a > 0) { data[d] = Math.round(r / a); data[d + 1] = Math.round(g / a); data[d + 2] = Math.round(b / a); data[d + 3] = Math.round(a / all); }
  }
  return { width, height, data };
}
