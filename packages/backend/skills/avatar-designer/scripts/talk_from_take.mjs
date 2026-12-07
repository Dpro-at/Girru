#!/usr/bin/env node
// Talking from one approved talking take: every picture is a frame of that same take.
// It picks one take frame per output frame so the mouth follows the wanted sound shapes, keeps playing
// consecutive frames where it can, caps how far the jaw opens, keeps the body still (the body is always the
// take's own pause frame) and holds the head in place (eyes and nose registered). Needs Node 20+ and ffmpeg.
//
//   node talk_from_take.mjs --take take.mp4 --config talk.json --shapes shapes.txt --out out-folder [--audio voice.wav]
//
// shapes.txt: one shape name per output frame at config.fps (closed, mbp, fv, l, half, wide, round, open);
//   lines may also be CSV rows whose last field is the shape, with or without a "mouth_" prefix.
// talk.json (pixel values in the cropped picture):
//   { "crop": "878:1756:64:62", "size": [640, 1280], "fps": 24,
//     "rest": 181,                       // a frame of the take's own pause, mouth closed (1-based)
//     "skipBefore": 24,                  // frames before this are not used (face still settling)
//     "examples": { "closed": 181, "mbp": 151, "fv": 84, "l": 123, "half": 243, "wide": 113, "round": 59, "open": 27 },
//     "registerBox": [250, 60, 140, 80], // eyes and nose, never the mouth
//     "mouthBox": [260, 140, 120, 72],   // mouth, jaw and chin
//     "gapStrip": [308, 332, 148, 200],  // centre line of the mouth: x0, x1, y0, y1
//     "cap": 20,                         // largest jaw opening (rows) before it costs extra; round o is free
//     "head": { "x0": 196, "x1": 444, "cheeks": 158 },   // head columns; beside the jaw the head stops at the cheeks
//     "jaw": { "cx": 320, "cy": 195, "half": 52, "rise": 36, "margin": 5 }, // the pause frame's jaw line (a person checks it)
//     "weights": { "shape": 8, "jump": 12, "hold": 14, "capCost": 6 } }
// It never overwrites an existing out folder.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, all) => (v.startsWith('--') ? a.concat([[v.slice(2), all[i + 1]]]) : a), []));
if (!args.take || !args.config || !args.shapes || !args.out) {
  console.error('usage: node talk_from_take.mjs --take take.mp4 --config talk.json --shapes shapes.txt --out out-folder [--audio voice.wav]');
  process.exit(2);
}
if (fs.existsSync(args.out)) { console.error(`refusing to overwrite ${args.out}`); process.exit(2); }
const C = JSON.parse(fs.readFileSync(args.config, 'utf8'));
const [Wd, Ht] = C.size ?? [640, 1280];
const fps = C.fps ?? 24;
const w = { shape: 8, jump: 12, hold: 14, capCost: 6, ...(C.weights ?? {}) };
const SHAPES = ['closed', 'mbp', 'fv', 'l', 'half', 'wide', 'round', 'open'];
const out = args.out, framesDir = path.join(out, 'take'), stillDir = path.join(out, 'still');
fs.mkdirSync(framesDir, { recursive: true }); fs.mkdirSync(stillDir);
const ff = (...a) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...a], { maxBuffer: 1 << 28 });
const name = (i) => path.join(framesDir, `${String(i).padStart(3, '0')}.png`);

// 1. Every take frame, cropped and scaled to the kit size.
ff('-i', args.take, '-vf', `crop=${C.crop},scale=${Wd}:${Ht}`, path.join(framesDir, '%03d.png'));
const N = fs.readdirSync(framesDir).length;
const gray = (i) => execFileSync('ffmpeg', ['-loglevel', 'error', '-i', name(i), '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { maxBuffer: 1 << 28 });

// 2. Head position (eyes + nose) and mouth look of each frame, against the pause frame; jaw opening.
const R = gray(C.rest);
const [rx, ry, rw, rh] = C.registerBox, [mx, my, mw, mh] = C.mouthBox, [gx0, gx1, gy0, gy1] = C.gapStrip;
const F = [];
for (let i = 1; i <= N; i++) {
  const G = gray(i);
  let best = [Infinity, 0, 0];
  for (let dy = -12; dy <= 12; dy++) for (let dx = -12; dx <= 12; dx++) {
    let s = 0;
    for (let y = ry; y < ry + rh; y += 2) for (let x = rx; x < rx + rw; x += 2) { const d = G[(y + dy) * Wd + x + dx] - R[y * Wd + x]; s += d * d; }
    if (s < best[0]) best = [s, dx, dy];
  }
  const [, dx, dy] = best;
  const v = [];
  for (let y = my; y < my + mh; y += 4) for (let x = mx; x < mx + mw; x += 4) {
    let s = 0; for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) s += G[(y + a + dy) * Wd + x + b + dx]; v.push(s / 16);
  }
  F.push({ i, dx, dy, v });
}
const rest = F[C.rest - 1];
for (const f of F) {
  const G = gray(f.i); let rows = 0;
  for (let y = gy0; y < gy1; y++) { let s = 0; for (let x = gx0; x < gx1; x++) s += Math.abs(G[(y + f.dy) * Wd + x + f.dx] - R[(y + rest.dy) * Wd + x + rest.dx]); if (s / (gx1 - gx0) > 28) rows++; }
  f.gap = rows;
}

// 3. One take frame per output frame (Viterbi): playing on is free, a hold or a jump costs,
//    a jump may land only on a frame that looks like the next one, a wide-open jaw costs extra.
const want = fs.readFileSync(args.shapes, 'utf8').trim().split('\n').map((l) => l.split(',').pop().trim().replace(/^mouth_/, ''));
for (const s of want) if (!SHAPES.includes(s)) { console.error(`unknown shape "${s}"`); process.exit(2); }
const LIB = F.filter((f) => f.i >= (C.skipBefore ?? 1) && f.i <= N - 2);
const byI = new Map(F.map((f) => [f.i, f]));
const dist = (a, b) => Math.sqrt(a.v.reduce((s, x, k) => s + (x - b.v[k]) ** 2, 0) / a.v.length);
const raw = Object.fromEntries(SHAPES.map((s) => [s, LIB.map((f) => dist(f, byI.get(C.examples[s])))]));
const near = LIB.map((_, k) => Math.min(...SHAPES.map((s) => raw[s][k])));
const cost = Object.fromEntries(SHAPES.map((s) => [s, raw[s].map((v, k) => w.shape * (v - near[k]) + (s === 'round' ? 0 : w.capCost * Math.max(0, LIB[k].gap - C.cap)))]));
const n = LIB.length;
const trans = LIB.map((_, i) => {
  const nx = LIB[Math.min(n - 1, i + 1)];
  return Float32Array.from(LIB, (f, j) => (j === i + 1 ? 0 : j === i ? w.hold : w.jump + 1.5 * dist(f, nx) + 3 * Math.hypot(f.dx - nx.dx, f.dy - nx.dy)));
});
let acc = Float32Array.from(cost[want[0]]); const back = [];
for (let t = 1; t < want.length; t++) {
  const next = new Float32Array(n), bk = new Int32Array(n);
  for (let j = 0; j < n; j++) { let b = Infinity, bi = 0; for (let i = 0; i < n; i++) { const c = acc[i] + trans[i][j]; if (c < b) { b = c; bi = i; } } next[j] = b + cost[want[t]][j]; bk[j] = bi; }
  acc = next; back.push(bk);
}
let j = acc.indexOf(Math.min(...acc)); const pick = [j];
for (let t = want.length - 2; t >= 0; t--) { j = back[t][j]; pick.unshift(j); }
const seq = pick.map((k) => LIB[k].i);

// 4. Body and neck still, head held in place: the pause frame, with only the picked frame's head on top,
//    down to the pause frame's jaw line (plus a small margin). The neck and collar never come from another frame:
//    a talking jaw changes the neck's shape, and a pasted neck looks like it dances.
const rgb = (i) => execFileSync('ffmpeg', ['-loglevel', 'error', '-i', name(i), '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 28 });
const base = rgb(C.rest), H = C.head, JAW = C.jaw;
const bg = (C.background ?? [226, 226, 226]);
const edgeAt = (x) => (Math.abs(x - JAW.cx) <= JAW.half + 30 ? Math.max(H.cheeks, JAW.cy - JAW.rise * ((x - JAW.cx) / JAW.half) ** 2) : H.cheeks) + (JAW.margin ?? 5);
for (const i of new Set(seq)) {
  const f = byI.get(i), P = rgb(i), o = Buffer.from(base), sx = f.dx - rest.dx, sy = f.dy - rest.dy;
  for (let x = H.x0; x < H.x1; x++) {
    const side = Math.min(1, (x - H.x0) / 20, (H.x1 - x) / 20), edge = edgeAt(x);
    for (let y = 0; y < edge + 4; y++) {
      const a = Math.max(0, Math.min(1, (edge + 4 - y) / 6)) * side; if (a <= 0) continue;
      const xx = x + sx, yy = y + sy, k = (y * Wd + x) * 3, kk = (yy * Wd + xx) * 3, inside = xx >= 0 && xx < Wd && yy >= 0 && yy < Ht;
      for (let c = 0; c < 3; c++) o[k + c] = Math.round((inside ? P[kk + c] : bg[c]) * a + base[k + c] * (1 - a));
    }
  }
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${Wd}x${Ht}`, '-i', '-', path.join(stillDir, `${String(i).padStart(3, '0')}.png`)], { input: o });
}
const list = seq.map((i) => `file '${path.resolve(stillDir, `${String(i).padStart(3, '0')}.png`)}'\nduration ${(1 / fps).toFixed(6)}`).join('\n') + `\nfile '${path.resolve(stillDir, `${String(seq.at(-1)).padStart(3, '0')}.png`)}'\n`;
fs.writeFileSync(path.join(out, 'frames.txt'), list);
const audio = args.audio ? ['-i', args.audio] : [];
ff('-f', 'concat', '-safe', '0', '-i', path.join(out, 'frames.txt'), ...audio, '-filter_complex',
  `[0]fps=${fps},split[a][b];[a]crop=${Wd}:${Wd}:0:0,scale=540:540[h];[b]scale=270:540[f];[h][f]hstack,format=yuv420p[v]`,
  '-map', '[v]', ...(args.audio ? ['-map', '1:a', '-c:a', 'aac', '-shortest'] : []), '-c:v', 'libx264', path.join(out, 'half-and-full.mp4'));

// 5. Report: closures, openings, jumps, widest jaw outside round o.
const label = (f) => SHAPES.reduce((b, s) => (dist(f, byI.get(C.examples[s])) < dist(f, byI.get(C.examples[b])) ? s : b), 'closed');
let cw = 0, cn = 0, ow = 0, on = 0, jumps = 0, wide = 0;
seq.forEach((i, t) => {
  const f = byI.get(i), L = label(f), shut = L === 'closed' || L === 'mbp';
  if (want[t] === 'closed' || want[t] === 'mbp') { cn++; if (shut) cw++; } else { on++; if (!shut) ow++; }
  if (t && seq[t] !== seq[t - 1] + 1 && seq[t] !== seq[t - 1]) jumps++;
  if (want[t] !== 'round') wide = Math.max(wide, f.gap);
});
const report = { frames: seq.length, closedWhenWanted: `${cw}/${cn}`, openWhenWanted: `${ow}/${on}`, jumps, widestJawOutsideRound: wide, cap: C.cap, sequence: seq };
fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
fs.rmSync(framesDir, { recursive: true });
console.log(JSON.stringify({ ...report, sequence: undefined }));
