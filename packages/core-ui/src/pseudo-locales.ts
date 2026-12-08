/**
 * Two test languages made from English while Girru runs, for checking screens without a translator:
 *
 * - `en-XA` "Pseudo (accents)": `[!! Šéttîñgš !!]`. Text still in English was not moved to the
 *   language files; a cut-off `[!!` or `!!]` shows a label that is too narrow.
 * - `en-XL` "Pseudo (+40% long)": every text about 40% longer, like German or Finnish, to find
 *   labels and buttons that break with longer words.
 *
 * Placeholders (`{name}`) are kept as they are. Choose one in Settings › Language.
 */
type Meta = { code: string; name: string; nativeName: string; dir: 'ltr'; status: 'draft'; pseudo: true };

export const PSEUDO_LANGUAGES: readonly Meta[] = [
  { code: 'en-XA', name: 'Pseudo (accents)', nativeName: '[!! Ƥšéûðö !!]', dir: 'ltr', status: 'draft', pseudo: true },
  { code: 'en-XL', name: 'Pseudo (+40% long)', nativeName: 'Pseudo long', dir: 'ltr', status: 'draft', pseudo: true },
];

const ACCENTS: Record<string, string> = {
  a: 'á', b: 'ƀ', c: 'ç', d: 'ð', e: 'é', f: 'ƒ', g: 'ĝ', h: 'ĥ', i: 'î', j: 'ĵ', k: 'ķ', l: 'ļ', m: 'ɱ', n: 'ñ', o: 'ö', p: 'þ', q: 'ǫ', r: 'ŕ', s: 'š', t: 'ţ', u: 'û', v: 'ṽ', w: 'ŵ', x: 'ẋ', y: 'ý', z: 'ž',
  A: 'Å', B: 'Ɓ', C: 'Ç', D: 'Ð', E: 'É', F: 'Ƒ', G: 'Ĝ', H: 'Ĥ', I: 'Î', J: 'Ĵ', K: 'Ķ', L: 'Ļ', M: 'Ṁ', N: 'Ñ', O: 'Ö', P: 'Þ', Q: 'Ǫ', R: 'Ŕ', S: 'Š', T: 'Ţ', U: 'Û', V: 'Ṽ', W: 'Ŵ', X: 'Ẋ', Y: 'Ý', Z: 'Ž',
};

/** Applies `change` to the text outside `{placeholders}`. */
function outsidePlaceholders(text: string, change: (part: string) => string): string {
  return text.split(/(\{[A-Za-z][A-Za-z0-9_]*\})/).map(part => /^\{[A-Za-z][A-Za-z0-9_]*\}$/.test(part) ? part : change(part)).join('');
}

export function accented(text: string): string {
  return `[!! ${outsidePlaceholders(text, part => part.replace(/[A-Za-z]/g, c => ACCENTS[c] ?? c))} !!]`;
}

/** About 40% longer: vowels doubled from the start until the text has grown enough. */
export function lengthened(text: string): string {
  let extra = Math.ceil(text.replace(/\{[A-Za-z][A-Za-z0-9_]*\}/g, '').length * 0.4);
  const out = outsidePlaceholders(text, part => part.replace(/[aeiouAEIOU]/g, v => (extra-- > 0 ? v + v.toLowerCase() : v)));
  return extra > 0 ? `${out}${' ~'.repeat(Math.ceil(extra / 2))}` : out;
}

export function pseudoMessages(code: string, english: Readonly<Record<string, string>>): Record<string, string> {
  const change = code === 'en-XL' ? lengthened : accented;
  return Object.fromEntries(Object.entries(english).map(([key, value]) => [key, change(value)]));
}
