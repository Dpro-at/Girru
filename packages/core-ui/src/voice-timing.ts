// AVATAR-LIPSYNC-02: the mouth keeps time with the voice itself, not with an even spread of the text.
// The voice clip is read once: where it speaks, where it pauses and where each syllable peaks.
// The text's vowels are pinned to those syllable peaks, its consonants fall between them, and pauses
// in the voice stay pauses. Arabic text without vowel marks gets an assumed vowel between consonants;
// how round or wide that vowel looks is decided while playing, from the sound.
// Pure functions (tested); the player decodes the clip and calls voiceTimeline.

import type { Viseme, VisemeStep } from './visemes';

/** Loudness of the speech band (about 150–1500 Hz) every `frame` seconds, 0..1 relative to the clip's loud parts. */
export type Envelope = { frame: number; level: Float32Array };
export type Span = { start: number; end: number };
export type TextUnit = { viseme: Viseme; weight: number; implied?: boolean };

const FRAME_SECONDS = 0.01;
const VOWELS = new Set<Viseme>(['a', 'e', 'i', 'o', 'u']);

/** The speech-band loudness of a mono clip. Simple one-pole filters, then RMS per frame in dB. */
export function speechEnvelope(samples: Float32Array, sampleRate: number): Envelope {
  const size = Math.max(1, Math.round(sampleRate * FRAME_SECONDS));
  const frames = Math.floor(samples.length / size);
  const db = new Float32Array(frames);
  const hp = Math.exp(-2 * Math.PI * 150 / sampleRate), lp = 1 - Math.exp(-2 * Math.PI * 1500 / sampleRate);
  let prevIn = 0, high = 0, low = 0;
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    for (let i = f * size, end = i + size; i < end; i++) {
      const x = samples[i] ?? 0;
      high = hp * (high + x - prevIn); prevIn = x; // drop the rumble under 150 Hz
      low += lp * (high - low); // and the hiss over 1500 Hz
      sum += low * low;
    }
    db[f] = 10 * Math.log10(sum / size + 1e-12);
  }
  const sorted = Array.from(db).sort((a, b) => a - b);
  const peak = sorted.length ? sorted[Math.floor((sorted.length - 1) * 0.95)]! : 0;
  const floor = peak - 35;
  const level = new Float32Array(frames);
  if (peak < -70) return { frame: FRAME_SECONDS, level }; // no voice in the clip
  for (let f = 0; f < frames; f++) level[f] = Math.max(0, Math.min(1, (db[f]! - floor) / (peak - floor)));
  return { frame: FRAME_SECONDS, level };
}

/** Where the voice speaks: loud enough, short dips bridged, clicks dropped. */
export function voicedSpans(env: Envelope, threshold = 0.3, bridge = 0.12, shortest = 0.06): Span[] {
  const spans: Span[] = [];
  let from = -1;
  for (let f = 0; f <= env.level.length; f++) {
    const on = f < env.level.length && env.level[f]! >= threshold;
    if (on && from < 0) from = f;
    if (!on && from >= 0) { spans.push({ start: from * env.frame, end: f * env.frame }); from = -1; }
  }
  const joined: Span[] = [];
  for (const s of spans) {
    const last = joined[joined.length - 1];
    if (last && s.start - last.end < bridge) last.end = s.end; else joined.push({ ...s });
  }
  return joined.filter(s => s.end - s.start >= shortest);
}

/** Syllable peaks inside the spoken spans: local loudness maxima that stand out, at least 90 ms apart. */
export function syllablePeaks(env: Envelope, spans: Span[], gap = 0.09, rise = 0.1): number[] {
  const n = env.level.length, smooth = new Float32Array(n);
  for (let f = 0; f < n; f++) { let s = 0, c = 0; for (let k = f - 2; k <= f + 2; k++) if (k >= 0 && k < n) { s += env.level[k]!; c++; } smooth[f] = s / c; }
  const peaks: number[] = [];
  const reach = Math.round(gap / env.frame);
  for (const span of spans) {
    const a = Math.round(span.start / env.frame), b = Math.min(n - 1, Math.round(span.end / env.frame));
    let lastPeak = -Infinity;
    for (let f = a; f <= b; f++) {
      const v = smooth[f]!;
      let top = true, low = v;
      for (let k = Math.max(a, f - reach); k <= Math.min(b, f + reach); k++) { if (smooth[k]! > v) { top = false; break; } low = Math.min(low, smooth[k]!); }
      if (!top || v - low < rise && f - lastPeak < reach * 2 && peaks.length) continue;
      if (f - lastPeak < reach) continue;
      peaks.push(f * env.frame); lastPeak = f;
    }
    if (!peaks.some(p => p >= span.start && p <= span.end)) peaks.push((span.start + span.end) / 2);
  }
  return peaks.sort((x, y) => x - y);
}

/**
 * The text's sounds timed to the voice. Returns null when the clip has no clear speech, so the player
 * keeps the even spread. Pauses (spaces, punctuation) take no voiced time: the voice's own pauses are kept.
 */
export function voiceTimeline(units: TextUnit[], env: Envelope): (VisemeStep & { implied?: boolean })[] | null {
  const spans = voicedSpans(env);
  const voiced = spans.reduce((n, s) => n + s.end - s.start, 0);
  const sounds = units.filter(u => u.viseme !== 'rest');
  if (!spans.length || voiced < 0.1 || !sounds.length) return null;
  // Voiced time: the clip with its pauses cut out.
  const starts: number[] = []; let acc = 0;
  for (const s of spans) { starts.push(acc); acc += s.end - s.start; }
  const toVoiced = (t: number) => { for (let i = spans.length - 1; i >= 0; i--) if (t >= spans[i]!.start) return starts[i]! + Math.min(t, spans[i]!.end) - spans[i]!.start; return 0; };
  const peaks = syllablePeaks(env, spans).map(toVoiced);
  const vowelAt = sounds.map((u, i) => VOWELS.has(u.viseme) ? i : -1).filter(i => i >= 0);
  // Each vowel's anchor: the matching syllable peak (spread evenly when the counts differ).
  const anchors = new Map<number, number>();
  if (peaks.length && vowelAt.length) vowelAt.forEach((ui, k) => {
    const at = vowelAt.length === 1 ? (peaks.length - 1) / 2 : k * (peaks.length - 1) / (vowelAt.length - 1);
    const lo = Math.floor(at), hi = Math.min(peaks.length - 1, lo + 1);
    anchors.set(ui, peaks[lo]! + (peaks[hi]! - peaks[lo]!) * (at - lo));
  });
  // Boundaries: the text's running weight mapped onto voiced time through knots, one per vowel at its peak.
  const total = sounds.reduce((n, u) => n + u.weight, 0);
  const knots: [number, number][] = [[0, 0]];
  let run = 0;
  sounds.forEach((u, i) => {
    const at = anchors.get(i);
    if (at !== undefined && at > knots[knots.length - 1]![1]) knots.push([run + u.weight / 2, at]);
    run += u.weight;
  });
  knots.push([total, voiced]);
  const place = (w: number) => {
    for (let k = 1; k < knots.length; k++) {
      const [w0, t0] = knots[k - 1]!, [w1, t1] = knots[k]!;
      if (w <= w1) return w1 > w0 ? t0 + (t1 - t0) * (w - w0) / (w1 - w0) : t1;
    }
    return voiced;
  };
  const edges: number[] = [];
  run = 0;
  for (const u of sounds) { edges.push(place(run)); run += u.weight; }
  edges.push(voiced);
  const out: (VisemeStep & { implied?: boolean })[] = [];
  for (let i = 0; i < sounds.length; i++) {
    const a = Math.min(voiced, Math.max(0, edges[i] ?? 0)), b = Math.min(voiced, Math.max(a, edges[i + 1] ?? a));
    if (b - a < 1e-4) continue;
    // A sound that crosses a pause is cut there: the voice is silent in between.
    spans.forEach((span, k) => {
      const lo = Math.max(a, starts[k]!), hi = Math.min(b, starts[k]! + span.end - span.start);
      if (hi - lo < 1e-4) return;
      out.push({ viseme: sounds[i]!.viseme, start: span.start + lo - starts[k]!, end: span.start + hi - starts[k]!, ...(sounds[i]!.implied ? { implied: true } : {}) });
    });
  }
  return out.length ? out : null;
}
