// AVATAR-MOTION-02: the mouth follows the sounds of the spoken text (visemes), timed across the voice clip.
// No phoneme model: letters (Latin and Arabic) map to mouth classes. With the clip's sound they are timed
// to its syllables (voice-timing.ts); without it they are spread over the clip by weight.
// The loudness of the voice still decides when the mouth is shut (silence) and how far it opens.

import type { MouthShape } from './lip-sync';

/** Mouth classes from the avatar-designer skill. */
export type Viseme = 'rest' | 'mbp' | 'fv' | 'o' | 'u' | 'a' | 'e' | 'i' | 'l';
/** `implied`: a vowel the text does not write (Arabic without vowel marks); its look comes from the voice. */
export type VisemeStep = { viseme: Viseme; start: number; end: number; implied?: boolean };

// Two-letter sounds first.
const PAIRS: Record<string, Viseme> = { th: 'l', sh: 'u', ch: 'u', oo: 'u', ee: 'i', ou: 'o', ow: 'o', ph: 'fv', wh: 'u', ng: 'l' };
const LETTERS: Record<string, Viseme> = {
  a: 'a', e: 'e', i: 'i', y: 'i', o: 'o', u: 'u', w: 'u', q: 'u',
  m: 'mbp', b: 'mbp', p: 'mbp', f: 'fv', v: 'fv',
  // Other consonants show a small, neutral mouth: teeth or a wide smile shape only on real e/i vowels.
  l: 'l', t: 'l', d: 'l', n: 'l', r: 'l', s: 'l', z: 'l', c: 'l', j: 'l', g: 'l', k: 'l', h: 'l', x: 'l',
  // Arabic: long vowels and hamza seats carry the vowel; every other consonant is neutral.
  'ا': 'a', 'أ': 'a', 'إ': 'i', 'آ': 'a', 'ى': 'a', 'ة': 'a',
  'و': 'u', 'ؤ': 'u', 'ي': 'i', 'ئ': 'i',
  'م': 'mbp', 'ب': 'mbp', 'ف': 'fv',
  'ل': 'l', 'ت': 'l', 'د': 'l', 'ن': 'l', 'ط': 'l', 'ض': 'l', 'ث': 'l', 'ذ': 'l', 'ظ': 'l',
  'س': 'l', 'ص': 'l', 'ز': 'l', 'ش': 'u', 'ج': 'l', 'ر': 'l',
  'ع': 'l', 'ح': 'l', 'ه': 'l', 'ء': 'l', 'غ': 'l', 'خ': 'l', 'ق': 'l', 'ك': 'l', 'گ': 'l', 'چ': 'u', 'پ': 'mbp', 'ڤ': 'fv',
};
// Arabic consonants (not vowel letters): between two of them in one word the text hides a short vowel.
const ARABIC_CONSONANT = /[بتثجحخدذرزسشصضطظعغفقكلمنهگچپڤء]/;
const ARABIC_FOLLOWS_VOWEL = /[اأإآىوؤيئةًٌٍَُِّْ]/;
// Arabic short-vowel marks, when the text has them.
const MARKS: Record<string, Viseme> = { 'َ': 'a', 'ُ': 'u', 'ِ': 'i' };
const VOWELS = new Set<Viseme>(['a', 'e', 'i', 'o', 'u']);

/** Sounds of a text in order, each with a relative length (vowels longer, pauses at spaces and punctuation). */
export function textVisemes(text: string): { viseme: Viseme; weight: number; implied?: boolean }[] {
  const out: { viseme: Viseme; weight: number; implied?: boolean }[] = [];
  const push = (viseme: Viseme, weight: number, implied = false) => {
    const last = out[out.length - 1];
    if (last && last.viseme === viseme && !!last.implied === implied) last.weight += weight * 0.6; else out.push(implied ? { viseme, weight, implied } : { viseme, weight });
  };
  const s = text.toLowerCase().normalize('NFC');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!, pair = s.slice(i, i + 2);
    if (PAIRS[pair]) { push(PAIRS[pair], 1.2); i++; continue; }
    if (MARKS[ch]) { push(MARKS[ch], 0.8); continue; }
    const v = LETTERS[ch];
    if (v) {
      push(v, VOWELS.has(v) ? 1.3 : 0.8);
      // Unmarked Arabic: a consonant followed by another consonant in the same word gets an assumed vowel.
      const next = s[i + 1] ?? '';
      if (ARABIC_CONSONANT.test(ch) && ARABIC_CONSONANT.test(next) && !ARABIC_FOLLOWS_VOWEL.test(next)) push('a', 0.9, true);
      continue;
    }
    if (/[.!?؟،,;:\n]/.test(ch)) { push('rest', 3); continue; }
    if (/\s/.test(ch)) { push('rest', 0.5); continue; }
    if (/\d/.test(ch)) { push('a', 2); continue; }
  }
  while (out[0]?.viseme === 'rest') out.shift();
  while (out[out.length - 1]?.viseme === 'rest') out.pop();
  return out;
}

/** Spread the sounds over the clip (seconds), leaving a short quiet start and end. */
export function visemeTimeline(text: string, duration: number, lead = 0.08, tail = 0.15): VisemeStep[] {
  const units = textVisemes(text);
  const span = Math.max(0, duration - lead - tail);
  const total = units.reduce((n, u) => n + u.weight, 0);
  if (!units.length || !(span > 0) || !(total > 0)) return [];
  let t = lead;
  return units.map(u => { const start = t; t += (u.weight / total) * span; return { viseme: u.viseme, start, end: t }; });
}

/** The sound at time `t` (binary search); rest outside the clip. */
export function visemeAt(steps: VisemeStep[], t: number): Viseme {
  let lo = 0, hi = steps.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1, s = steps[mid]!;
    if (t < s.start) hi = mid - 1; else if (t >= s.end) lo = mid + 1; else return s.viseme;
  }
  return 'rest';
}

/** The mouth picture for a sound (a kit without mbp, fv or l falls back to closed or half). Small openings; never a smile. */
export function visemeShape(v: Viseme): MouthShape {
  switch (v) {
    case 'rest': return 'closed';
    case 'mbp': return 'mbp';
    case 'fv': return 'fv';
    case 'l': return 'l';
    case 'o': case 'u': return 'round';
    case 'e': case 'i': return 'wide';
    case 'a': return 'open';
  }
}

/** How far each sound opens the jaw (0..1), before the voice's loudness scales it. */
export const VISEME_OPEN: Record<Viseme, number> = { rest: 0, mbp: 0, fv: 0.25, l: 0.3, i: 0.4, e: 0.45, u: 0.4, o: 0.6, a: 0.75 };
