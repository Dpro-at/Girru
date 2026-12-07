// AVATAR-01 (board AV7): the mouth follows the agent's voice from the sound itself, in any language.
// The speech band (150–1500 Hz) gives how open the mouth is; where the sound sits in that band picks
// the vowel shape (low = o/u, high = i/e). The sound is played 30 ms late so the mouth leads it.
// When the spoken text is known, the shape follows its sounds instead (visemes.ts), timed to the voice's own
// syllables and pauses (voice-timing.ts), and loudness opens it.
// Pure functions first (tested), then one small store every face reads.

import { VISEME_OPEN, textVisemes, visemeAt, visemeShape, visemeTimeline } from './visemes';
import type { Viseme, VisemeStep } from './visemes';
import { speechEnvelope, voiceTimeline } from './voice-timing';

export type MouthShape = 'closed' | 'half' | 'open' | 'round' | 'wide' | 'mbp' | 'fv' | 'l';
export type Mouth = { open: number; shape: MouthShape };
export const SPEECH_BAND: readonly [number, number] = [150, 1500];
export const MOUTH_LEAD_SECONDS = 0.03;

/** Loudness of the speech band, 0..1, from an analyser's dB spectrum. Also where in the band it sits (0 low … 1 high). */
export function bandLevel(db: ArrayLike<number>, sampleRate: number, fftSize: number, floorDb = -85, ceilingDb = -25): { level: number; tilt: number } {
  const hz = sampleRate / fftSize;
  const from = Math.max(1, Math.floor(SPEECH_BAND[0] / hz)), to = Math.min(db.length - 1, Math.ceil(SPEECH_BAND[1] / hz));
  let power = 0, weighted = 0, n = 0;
  for (let i = from; i <= to; i++) {
    const v = Number(db[i]); if (!Number.isFinite(v)) continue;
    const p = Math.pow(10, v / 10); power += p; weighted += p * (i - from); n++;
  }
  if (!n || power <= 0) return { level: 0, tilt: 0.5 };
  const mean = 10 * Math.log10(power / n);
  const level = Math.max(0, Math.min(1, (mean - floorDb) / (ceilingDb - floorDb)));
  const tilt = to > from ? Math.max(0, Math.min(1, weighted / power / (to - from))) : 0.5;
  return { level, tilt };
}

/**
 * Next mouth from the band level: opens fast, closes a little slower (so syllables close in between),
 * a small gate keeps it shut on breath and room noise. dt is in seconds.
 */
export function nextMouth(prev: Mouth, level: number, tilt: number, dt: number): Mouth {
  const target = level < 0.12 ? 0 : Math.min(1, (level - 0.12) / 0.6);
  const rate = target > prev.open ? 28 : 14; // per second
  const k = 1 - Math.exp(-rate * Math.max(0, Math.min(0.1, dt)));
  const open = Math.max(0, Math.min(1, prev.open + (target - prev.open) * k));
  return { open, shape: mouthShape(open, tilt) };
}

/** Each mouth picture stays at least this long, so quick sounds do not flicker. */
export const MIN_SHAPE_SECONDS = 0.055;
/**
 * Next mouth from the sound being spoken and the voice's loudness: silence shuts it, lips-together sounds
 * (m, b, p) shut it, otherwise the sound picks the picture and loudness scales how far it opens.
 * `held` is how long the current picture has shown (seconds).
 */
export function nextVisemeMouth(prev: Mouth, viseme: Viseme, level: number, dt: number, held: number): Mouth {
  // Loudness opens the mouth gradually (syllables rise and fall), not all or nothing.
  const loud = level < 0.1 ? 0 : 0.35 + 0.65 * Math.min(1, (level - 0.1) / 0.5);
  const target = VISEME_OPEN[viseme] * loud;
  const rate = target > prev.open ? 30 : 18;
  const k = 1 - Math.exp(-rate * Math.max(0, Math.min(0.1, dt)));
  const open = Math.max(0, Math.min(1, prev.open + (target - prev.open) * k));
  // Silence shuts the mouth; while talking, every sound shows its own picture (m/b/p pressed lips included).
  const want: MouthShape = viseme === 'rest' || (loud === 0 && open < 0.15) ? 'closed' : visemeShape(viseme);
  // Pressed lips (m, b, p) never wait: a missed closure is the most visible lip-sync fault (Mohamed 2026-12-07).
  return { open, shape: want !== prev.shape && want !== 'mbp' && held < MIN_SHAPE_SECONDS ? prev.shape : want };
}

/** A vowel the text does not write: its look comes from where the sound sits (low = round, high = e/i). */
export function impliedVowel(tilt: number): Viseme { return tilt < 0.25 ? 'o' : tilt > 0.72 ? 'e' : 'a'; }

/** The step playing at time t, or null between steps. */
export function stepAt(steps: VisemeStep[], t: number): VisemeStep | null {
  let lo = 0, hi = steps.length - 1;
  while (lo <= hi) { const mid = (lo + hi) >> 1, s = steps[mid]!; if (t < s.start) hi = mid - 1; else if (t >= s.end) lo = mid + 1; else return s; }
  return null;
}

/** A sample sentence the preview says without sound, so its mouth shows real speech shapes. */
export const PREVIEW_TEXT = 'Hello, I am your agent. I can explain the plan, point to the next step, and help you every day.';
const PREVIEW_SECONDS = 7;
const previewSteps = visemeTimeline(PREVIEW_TEXT, PREVIEW_SECONDS);
/** The preview's sound at time t (seconds), looping with a short pause. */
export function previewViseme(t: number): Viseme { return visemeAt(previewSteps, t % (PREVIEW_SECONDS + 1.2)); }
/** The preview's whole mouth, one loop at TALK_FPS (a talking-take face plays it on repeat). Made when first asked for. */
export function previewTrack(): Wanted[] { return talkTrack(previewSteps, previewLevel, PREVIEW_SECONDS + 1.2 - 0.3); }

/** The picture the open amount and vowel ask for. */
export function mouthShape(open: number, tilt = 0.5): MouthShape {
  if (open < 0.12) return 'closed';
  if (open < 0.4) return 'half';
  if (tilt < 0.22) return 'round';
  if (tilt > 0.62) return 'wide';
  return 'open';
}

/** Which layer to draw for a shape, falling back to the parts a set has. */
export function mouthPart(shape: MouthShape, has: (part: string) => boolean): string | null {
  const order: Record<MouthShape, string[]> = {
    closed: ['mouth_closed'],
    half: ['mouth_half', 'mouth_open', 'mouth_closed'],
    open: ['mouth_open', 'mouth_half', 'mouth_closed'],
    round: ['mouth_round', 'mouth_open', 'mouth_half', 'mouth_closed'],
    wide: ['mouth_wide', 'mouth_open', 'mouth_half', 'mouth_closed'],
    mbp: ['mouth_mbp', 'mouth_closed'],
    fv: ['mouth_fv', 'mouth_half', 'mouth_closed'],
    l: ['mouth_l', 'mouth_half', 'mouth_open', 'mouth_closed'],
  };
  return order[shape].find(has) ?? null;
}

/** A made-up talking envelope for the preview (no sound): syllables about 5 per second. */
export function previewLevel(t: number): { level: number; tilt: number } {
  const syllable = Math.max(0, Math.sin(t * Math.PI * 5));
  const phrase = Math.sin(t * 0.9) > -0.6 ? 1 : 0; // short pauses between phrases
  return { level: phrase * (0.15 + 0.75 * syllable), tilt: 0.5 + 0.4 * Math.sin(t * 2.3) };
}

/** Next blink time: every 2–6 s, sometimes twice. */
export function nextBlinkDelay(random = Math.random): number { return 2000 + random() * 4000; }

/** Frames per second a talking-take face talks at (the take's own rate). */
export const TALK_FPS = 24;
/** What the voice asks for in one output frame: the mouth shape and how far it opens (0..1). */
export type Wanted = { shape: MouthShape; open: number };

/**
 * The mouth the voice asks for, frame by frame at TALK_FPS: Girru's own lip path (lip-sync follow()) run ahead of
 * time over the timed sounds and the voice's loudness, so the whole reply can be planned at once.
 */
export function talkTrack(steps: VisemeStep[], levelAt: (t: number) => { level: number; tilt: number }, seconds: number): Wanted[] {
  const dt = 1 / TALK_FPS, out: Wanted[] = [];
  let mouth = { open: 0, shape: 'closed' as MouthShape }, held = 0;
  for (let k = 0; k * dt < seconds + 0.3 && k < 20 * 60 * TALK_FPS; k++) {
    const t = k * dt, b = levelAt(t + MOUTH_LEAD_SECONDS), before = mouth.shape;
    const s = stepAt(steps, t + MOUTH_LEAD_SECONDS);
    const v: Viseme = s ? ((s as VisemeStep & { implied?: boolean }).implied ? impliedVowel(b.tilt) : s.viseme) : 'rest';
    mouth = nextVisemeMouth(mouth, v, b.level, dt, held); held = mouth.shape === before ? held + dt : 0;
    out.push({ shape: mouth.open > 0.05 ? mouth.shape : 'closed', open: Number(mouth.open.toFixed(2)) });
  }
  return out;
}

/** The voice's loudness in the speech band at time t, read from the decoded clip like the live analyser (fft 1024, Blackman). */
export function clipLevels(samples: Float32Array, rate: number): (t: number) => { level: number; tilt: number } {
  const FFT = 1024, win = new Float64Array(FFT).map((_, i) => 0.42 - 0.5 * Math.cos(2 * Math.PI * i / FFT) + 0.08 * Math.cos(4 * Math.PI * i / FFT));
  const lo = Math.max(1, Math.floor(150 / (rate / FFT))), hi = Math.min(FFT / 2 - 1, Math.ceil(1500 / (rate / FFT)));
  const cos = new Float64Array(FFT * (hi - lo + 1)), sin = new Float64Array(FFT * (hi - lo + 1));
  for (let k = lo; k <= hi; k++) for (let i = 0; i < FFT; i++) { cos[(k - lo) * FFT + i] = Math.cos(2 * Math.PI * k * i / FFT); sin[(k - lo) * FFT + i] = Math.sin(2 * Math.PI * k * i / FFT); }
  return (t: number) => {
    const end = Math.floor(t * rate), db = new Float32Array(FFT / 2).fill(-Infinity);
    for (let k = lo; k <= hi; k++) {
      let re = 0, im = 0;
      for (let i = 0; i < FFT; i++) { const x = (samples[end - FFT + i] ?? 0) * win[i]!; re += x * cos[(k - lo) * FFT + i]!; im -= x * sin[(k - lo) * FFT + i]!; }
      db[k] = 20 * Math.log10(Math.hypot(re, im) / FFT + 1e-12);
    }
    return bandLevel(db, rate, FFT);
  };
}

// ── The store: which agent is speaking and its mouth, for every face on screen ──────────────────

/**
 * `at`: the voice's own time (seconds), so a face can follow its clock. `track`: the mouth for the whole reply,
 * track[k] at voice time k / TALK_FPS (the mouth lead already in it), once the clip is read; else null.
 */
export type SpeechState = { speaking: boolean; agentId: string | null; mouth: Mouth; at?: number; track?: Wanted[] | null };
const IDLE: SpeechState = { speaking: false, agentId: null, mouth: { open: 0, shape: 'closed' } };
let state: SpeechState = IDLE;
const listeners = new Set<() => void>();
const emit = (next: SpeechState) => { state = next; for (const l of listeners) l(); };
export const speech = {
  subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  getSnapshot(): SpeechState { return state; },
  /**
   * Agent voice played through `audio`: the mouth follows it while it plays. With the spoken `text` the mouth
   * makes the shapes of its sounds; with the clip's bytes too, they keep time with its syllables (the page
   * may not fetch its own blob: URLs). Owner recordings are never attached.
   */
  attach(audio: HTMLAudioElement, agentId: string | null = null, text?: string, clip?: Uint8Array) {
    const start = () => { void follow(audio, agentId, text, clip); };
    audio.addEventListener('play', start);
    if (!audio.paused) start();
  },
};

let context: AudioContext | null = null;
type Timed = { steps: VisemeStep[]; track: Wanted[] } | null;
const timed = new WeakMap<HTMLAudioElement, Promise<Timed>>();
const MAX_CLIP_BYTES = 25 * 1024 * 1024;

/** Reads the clip once, times the text's sounds to its syllables and runs the mouth over the whole reply; null when it cannot be read. */
function timeToVoice(audio: HTMLAudioElement, text: string, bytes: Uint8Array): Promise<Timed> {
  const known = timed.get(audio); if (known) return known;
  const job = (async (): Promise<Timed> => {
    try {
      if (!context || !bytes.byteLength || bytes.byteLength > MAX_CLIP_BYTES) return null;
      const clip = await context.decodeAudioData(bytes.slice().buffer); // a copy: decoding takes the buffer
      const samples = clip.getChannelData(0);
      const steps = voiceTimeline(textVisemes(text), speechEnvelope(samples, clip.sampleRate));
      return steps?.length ? { steps, track: talkTrack(steps, clipLevels(samples, clip.sampleRate), clip.duration) } : null;
    } catch { return null; }
  })();
  timed.set(audio, job);
  return job;
}
const wired = new WeakMap<HTMLAudioElement, AnalyserNode>();
let current: HTMLAudioElement | null = null;

function analyserFor(audio: HTMLAudioElement): AnalyserNode | null {
  const known = wired.get(audio); if (known) return known;
  try {
    const Ctx = (globalThis as { AudioContext?: typeof AudioContext }).AudioContext; if (!Ctx) return null;
    context ??= new Ctx();
    const source = context.createMediaElementSource(audio);
    const analyser = context.createAnalyser(); analyser.fftSize = 1024; analyser.smoothingTimeConstant = 0.2;
    const delay = context.createDelay(0.2); delay.delayTime.value = MOUTH_LEAD_SECONDS;
    source.connect(analyser); source.connect(delay); delay.connect(context.destination);
    wired.set(audio, analyser); return analyser;
  } catch { return null; }
}

async function follow(audio: HTMLAudioElement, agentId: string | null, text?: string, clip?: Uint8Array) {
  const analyser = analyserFor(audio);
  current = audio;
  if (context?.state === 'suspended') await context.resume().catch(() => {});
  const bins = analyser ? new Float32Array(analyser.frequencyBinCount) : null;
  let mouth: Mouth = { open: 0, shape: 'closed' }, last = performance.now(), held = 0;
  let steps: VisemeStep[] | null = null, track: Wanted[] | null = null;
  // Until the clip is read (a moment), the sounds are spread evenly; then they follow the voice.
  if (text && clip) void timeToVoice(audio, text, clip).then(v => { if (v) { steps = v.steps; track = v.track; } });
  const tick = (now: number) => {
    if (current !== audio || audio.paused || audio.ended) { if (current === audio) { current = null; emit(IDLE); } return; }
    const dt = (now - last) / 1000; last = now;
    let band = previewLevel(now / 1000); // no analyser (sound cannot be read): a calm made-up mouth
    if (analyser && bins && context) { analyser.getFloatFrequencyData(bins); band = bandLevel(bins, context.sampleRate, analyser.fftSize); }
    if (text && !steps && Number.isFinite(audio.duration) && audio.duration > 0) steps = visemeTimeline(text, audio.duration);
    const before = mouth.shape;
    const step = steps?.length ? stepAt(steps, audio.currentTime + MOUTH_LEAD_SECONDS) : null;
    const viseme: Viseme = step ? (step.implied ? impliedVowel(band.tilt) : step.viseme) : 'rest';
    mouth = steps?.length ? nextVisemeMouth(mouth, viseme, band.level, dt, held) : nextMouth(mouth, band.level, band.tilt, dt);
    held = mouth.shape === before ? held + dt : 0;
    emit({ speaking: true, agentId, mouth, at: audio.currentTime, track });
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
