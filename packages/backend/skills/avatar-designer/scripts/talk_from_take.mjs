#!/usr/bin/env node
// Talking from one approved talking take: every picture is a frame of that same take.
// It picks one take frame per output frame so the mouth follows the wanted sound shapes, keeps playing
// consecutive frames where it can and caps how far the jaw opens. The whole picture stays the take's own
// pause frame except the mouth, lower cheeks and jaw, so the head, eyes, neck and body never move. Needs Node 20+ and ffmpeg.
//
//   node talk_from_take.mjs --take take.mp4 --config talk.json --shapes shapes.txt --out out-folder [--audio voice.wav]
//
// shapes.txt: one shape name per output frame at config.fps (closed, mbp, fv, l, half, wide, round, open);
//   lines may also be CSV rows whose last field is the shape, with or without a "mouth_" prefix.
// talk.json (pixel values in the cropped picture):
//   { "crop": "878:1756:64:62", "size": [640, 1280], "fps": 24,
//     "rest": 181,                       // a frame of the take's own pause, mouth closed (1-based)
//     "skipBefore": 24,                  // frames before this are not used (face still settling)
//     "examples": { "closed": 181, "mbp": 151, "fv": 84, "l": 123, "half": 203, "wide": 113, "round": 59, "open": 33 },
//                                        // open/half: a moderate opening under the cap, never the widest frame
//     "registerBox": [250, 60, 140, 80], // eyes and nose, never the mouth
//     "mouthBox": [260, 140, 120, 72],   // mouth, jaw and chin
//     "gapStrip": [308, 332, 148, 200],  // centre line of the mouth: x0, x1, y0, y1
//     "cap": 20,                         // largest jaw opening (rows) before it costs extra; round o is free
//     "face": { "x0": 250, "x1": 390, "top": 136, "noseBox": [292, 112, 56, 34] }, // mouth patch columns, top under the nose, nose box for its register
//     "jaw": { "cx": 320, "cy": 195, "half": 52, "rise": 36, "margin": 5 }, // the pause frame's jaw line (a person checks it)
//     "blink": { "frames": [99, 100, 101, 102], "eyeBox": [270, 90, 100, 32], "firstSeconds": 1.2, "everySeconds": [2.5, 5] },
//                                        // optional: one clean blink of the take (closing, closed, opening), eyes only
//     "weights": { "shape": 12, "jump": 4, "hold": 14, "capCost": 6, "open": 30, "pressed": 8, "wideExtra": 12 } }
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
const w = { shape: 12, jump: 4, hold: 14, capCost: 6, open: 30, pressed: 8, wideExtra: 12, ...(C.weights ?? {}) };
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
const lines = fs.readFileSync(args.shapes, 'utf8').trim().split('\n').map((l) => l.split(','));
const want = lines.map((r) => r.at(-1).trim().replace(/^mouth_/, ''));
// how far the voice opens the mouth (0..1), when the rows carry it (Girru lip rows: time,viseme,shape,open,part)
const openRow = lines.map((r, t) => (r.length >= 5 ? Number(r[3]) : want[t] === 'closed' || want[t] === 'mbp' ? 0 : 0.5));
const openMax = Math.max(...openRow) || 1;
for (const s of want) if (!SHAPES.includes(s)) { console.error(`unknown shape "${s}"`); process.exit(2); }
const LIB = F.filter((f) => f.i >= (C.skipBefore ?? 1) && f.i <= N - 2);
const byI = new Map(F.map((f) => [f.i, f]));
const dist = (a, b) => Math.sqrt(a.v.reduce((s, x, k) => s + (x - b.v[k]) ** 2, 0) / a.v.length);
const raw = Object.fromEntries(SHAPES.map((s) => [s, LIB.map((f) => dist(f, byI.get(C.examples[s])))]));
const near = LIB.map((_, k) => Math.min(...SHAPES.map((s) => raw[s][k])));
// shape look + a wide-open jaw costs (round o is free, spread e/i may show teeth: a higher cap)
// + pressed lips must really be pressed (no gap) + the jaw opens as far as the voice does
const shapeCost = Object.fromEntries(SHAPES.map((s) => [s, raw[s].map((v, k) => w.shape * (v - near[k])
  + (s === 'round' ? 0 : w.capCost * Math.max(0, LIB[k].gap - (s === 'wide' ? C.cap + w.wideExtra : C.cap)))
  + (s === 'mbp' || s === 'closed' ? w.pressed * Math.max(0, LIB[k].gap - 5) : 0))]));
const openOf = LIB.map((f) => Math.min(1, f.gap / C.cap));
const costAt = (t, j) => shapeCost[want[t]][j] + w.open * Math.abs(openOf[j] - openRow[t] / openMax);
const n = LIB.length;
const trans = LIB.map((_, i) => {
  const nx = LIB[Math.min(n - 1, i + 1)];
  return Float32Array.from(LIB, (f, j) => (j === i + 1 ? 0 : j === i ? w.hold : w.jump + 1.5 * dist(f, nx) + 3 * Math.hypot(f.dx - nx.dx, f.dy - nx.dy)));
});
let acc = Float32Array.from(LIB, (_, j) => costAt(0, j)); const back = [];
for (let t = 1; t < want.length; t++) {
  const next = new Float32Array(n), bk = new Int32Array(n);
  for (let j = 0; j < n; j++) { let b = Infinity, bi = 0; for (let i = 0; i < n; i++) { const c = acc[i] + trans[i][j]; if (c < b) { b = c; bi = i; } } next[j] = b + costAt(t, j); bk[j] = bi; }
  acc = next; back.push(bk);
}
let j = acc.indexOf(Math.min(...acc)); const pick = [j];
for (let t = want.length - 2; t >= 0; t--) { j = back[t][j]; pick.unshift(j); }
const seq = pick.map((k) => LIB[k].i);

// 4. Head, body and neck still: every output frame is the pause frame, except the mouth, lower cheeks and
//    jaw of the picked frame. That patch is registered on the nose (nostrils and top of the moustache), runs
//    from under the nose (lower at the sides, below the earlobes) down to the pause frame's jaw line, and
//    stays inside the pause frame's face outline. Eyes, brows, forehead, hair, ears, neck and collar never
//    move: a talking take nods and tilts, and a moving head or neck looks restless.
const rgb = (i) => execFileSync('ffmpeg', ['-loglevel', 'error', '-i', name(i), '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 28 });
const base = rgb(C.rest), FC = C.face, JAW = C.jaw;
const [nx, ny, nw, nh] = FC.noseBox;
const edgeAt = (x) => (Math.abs(x - JAW.cx) <= JAW.half + 30 ? Math.max(150, JAW.cy - JAW.rise * ((x - JAW.cx) / JAW.half) ** 2) : 150) + (JAW.margin ?? 5);
const topAt = (x) => (Math.abs(x - JAW.cx) < 44 ? FC.top : FC.top + Math.min(18, (Math.abs(x - JAW.cx) - 44) * 1.2));
const lum = (B, q) => Math.min(B[q], B[q + 1], B[q + 2]);
const span = {};
for (let y = FC.top; y < 260; y++) {
  let l = FC.x0, r = FC.x1;
  while (l < JAW.cx && lum(base, (y * Wd + l) * 3) > 190) l++;
  while (r > JAW.cx && lum(base, (y * Wd + r) * 3) > 190) r--;
  span[y] = [l, r];
}
const register = (G, [bx, by, bw, bh]) => {
  let best = [Infinity, 0, 0];
  for (let dy = -14; dy <= 14; dy++) for (let dx = -14; dx <= 14; dx++) {
    let s = 0; for (let y = by; y < by + bh; y++) for (let x = bx; x < bx + bw; x++) { const d = G[(y + dy) * Wd + x + dx] - R[y * Wd + x]; s += d * d; }
    if (s < best[0]) best = [s, dx, dy];
  }
  return [best[1], best[2]];
};
const mouthFrame = (i) => {
  const P = rgb(i), G = gray(i); let best = [Infinity, 0, 0];
  for (let dy = -14; dy <= 14; dy++) for (let dx = -14; dx <= 14; dx++) {
    let s = 0; for (let y = ny; y < ny + nh; y++) for (let x = nx; x < nx + nw; x++) { const d = G[(y + dy) * Wd + x + dx] - R[y * Wd + x]; s += d * d; }
    if (s < best[0]) best = [s, dx, dy];
  }
  const [, sx, sy] = best, o = Buffer.from(base);
  for (let x = FC.x0; x < FC.x1; x++) {
    const side = Math.min(1, (x - FC.x0) / 16, (FC.x1 - x) / 16), edge = edgeAt(x), T = topAt(x);
    for (let y = Math.floor(T); y < edge + 4; y++) {
      const [l, r] = span[y] ?? [FC.x0, FC.x1];
      const a = Math.max(0, Math.min(1, (y - T) / 12, (edge + 4 - y) / 6, (x - l - 5) / 9, (r - 5 - x) / 9)) * side; if (a <= 0) continue;
      const k = (y * Wd + x) * 3, kk = ((y + sy) * Wd + x + sx) * 3;
      for (let c = 0; c < 3; c++) o[k + c] = Math.round(P[kk + c] * a + base[k + c] * (1 - a));
    }
  }
  return o;
};

// 5. Blinks from the take's own blink: only the eyes of its frames (registered on brows, eyes and nose), laid on
//    the still face every few seconds (deterministic, so a rerun gives the same video).
const BL = C.blink, eyeLayers = [];
if (BL) {
  const [ex, ey, ew, eh] = BL.eyeBox;
  for (const bi of BL.frames) {
    const P = rgb(bi), [sx, sy] = register(gray(bi), C.registerBox);
    eyeLayers.push((o) => {
      for (let y = ey; y < ey + eh; y++) for (let x = ex; x < ex + ew; x++) {
        const a = Math.max(0, Math.min(1, (x - ex) / 8, (ex + ew - x) / 8, (y - ey) / 6, (ey + eh - y) / 6)); if (a <= 0) continue;
        const k = (y * Wd + x) * 3, kk = ((y + sy) * Wd + x + sx) * 3;
        for (let c = 0; c < 3; c++) o[k + c] = Math.round(P[kk + c] * a + o[k + c] * (1 - a));
      }
    });
  }
}
const blinkAt = new Array(seq.length).fill(-1);
if (BL) {
  let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const [lo, hi] = BL.everySeconds ?? [2.5, 5];
  for (let t = Math.round((BL.firstSeconds ?? 1.2) * fps); t + BL.frames.length <= seq.length; t += Math.round((lo + (hi - lo) * rnd()) * fps)) {
    for (let k = 0; k < BL.frames.length; k++) blinkAt[t + k] = k;
  }
}
const keys = seq.map((i, t) => `${String(i).padStart(3, '0')}${blinkAt[t] >= 0 ? `-b${blinkAt[t]}` : ''}`);
const cache = new Map();
seq.forEach((i, t) => {
  const key = keys[t]; if (cache.has(key)) return;
  const o = Buffer.from(mouthFrame(i));
  if (blinkAt[t] >= 0) eyeLayers[blinkAt[t]](o);
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${Wd}x${Ht}`, '-i', '-', path.join(stillDir, `${key}.png`)], { input: o });
  cache.set(key, true);
});
const list = keys.map((key) => `file '${path.resolve(stillDir, `${key}.png`)}'\nduration ${(1 / fps).toFixed(6)}`).join('\n') + `\nfile '${path.resolve(stillDir, `${keys.at(-1)}.png`)}'\n`;
fs.writeFileSync(path.join(out, 'frames.txt'), list);
const audio = args.audio ? ['-i', args.audio] : [];
ff('-f', 'concat', '-safe', '0', '-i', path.join(out, 'frames.txt'), ...audio, '-filter_complex',
  `[0]fps=${fps},split[a][b];[a]crop=${Wd}:${Wd}:0:0,scale=540:540[h];[b]scale=270:540[f];[h][f]hstack,format=yuv420p[v]`,
  '-map', '[v]', ...(args.audio ? ['-map', '1:a', '-c:a', 'aac', '-shortest'] : []), '-c:v', 'libx264', path.join(out, 'half-and-full.mp4'));

// 5. Report: closures, openings, jumps, widest jaw outside round o.
const label = (f) => SHAPES.reduce((b, s) => (dist(f, byI.get(C.examples[s])) < dist(f, byI.get(C.examples[b])) ? s : b), 'closed');
let cw = 0, cn = 0, ow = 0, on = 0, jumps = 0, wide = 0, pn = 0, pw = 0;
seq.forEach((i, t) => {
  const f = byI.get(i), L = label(f), shut = L === 'closed' || L === 'mbp';
  if (want[t] === 'closed' || want[t] === 'mbp') { cn++; if (shut) cw++; } else { on++; if (!shut) ow++; }
  if (want[t] === 'mbp') { pn++; if (f.gap <= 5) pw++; }
  if (t && seq[t] !== seq[t - 1] + 1 && seq[t] !== seq[t - 1]) jumps++;
  if (want[t] !== 'round' && want[t] !== 'wide') wide = Math.max(wide, f.gap);
});
const report = { frames: seq.length, closedWhenWanted: `${cw}/${cn}`, openWhenWanted: `${ow}/${on}`, pressedLipsShown: `${pw}/${pn}`, jumps, widestJawOutsideRoundAndWide: wide, cap: C.cap, blinks: blinkAt.filter((k) => k === 0).length, sequence: seq };
fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
fs.rmSync(framesDir, { recursive: true });
console.log(JSON.stringify({ ...report, sequence: undefined }));
