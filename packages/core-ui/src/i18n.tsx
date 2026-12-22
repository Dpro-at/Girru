/**
 * Girru's interface text in more than one language (I18N-01).
 *
 * Text lives in `locales/<code>/<area>.json` at the repository root; English is
 * the only source. A key is `<area>.<name>`, e.g. `chat.send` for the key
 * `send` in `locales/en/chat.json`. A missing translation falls back to
 * English, and a missing English key shows the key itself (the check script
 * keeps that from shipping). Placeholders are `{name}`; plural forms are
 * `<name>_one`, `<name>_other` (and the other CLDR forms a language needs),
 * chosen by the number in `{count}`.
 */
import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Fragment } from 'react';
import type { ReactNode } from 'react';
import { englishFiles, languageFiles, languageMetas } from './locale-files';
import { PSEUDO_LANGUAGES, pseudoMessages } from './pseudo-locales';

export type Messages = Readonly<Record<string, string>>;
export type Vars = Readonly<Record<string, string | number>>;
export type Direction = 'ltr' | 'rtl';
export type LanguageMeta = { code: string; name: string; nativeName: string; dir: Direction; status: 'draft' | 'reviewed' };
export type Translate = (key: string, vars?: Vars) => string;
/** Like Translate, but `{name}` may be a React node (a link, `<code>`…) given in `nodes`. */
export type TranslateNodes = (key: string, nodes: Readonly<Record<string, ReactNode>>, vars?: Vars) => ReactNode;
export type I18n = { lang: string; dir: Direction; t: Translate; tn: TranslateNodes };

const CODE = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;

/** `../../../locales/ar/chat.json` → `{ code: 'ar', area: 'chat' }`. */
export function fileParts(file: string): { code: string; area: string } | null {
  const m = /\/locales\/([^/]+)\/([a-z][a-z0-9-]*)\.json$/.exec(file);
  return m && CODE.test(m[1]) ? { code: m[1], area: m[2] } : null;
}

/** One flat table `<area>.<key>` → text from a language's area files; anything that is not a string is dropped. */
export function flatten(files: Readonly<Record<string, unknown>>): Messages {
  const out: Record<string, string> = {};
  for (const [file, content] of Object.entries(files)) {
    const parts = fileParts(file);
    if (!parts || parts.area === 'meta' || !content || typeof content !== 'object') continue;
    for (const [key, value] of Object.entries(content as Record<string, unknown>)) if (typeof value === 'string') out[`${parts.area}.${key}`] = value;
  }
  return out;
}

export const ENGLISH: Messages = flatten(englishFiles);

/** The languages that have a valid meta.json, English first. */
export function availableLanguages(metas: Readonly<Record<string, unknown>> = languageMetas): LanguageMeta[] {
  const list: LanguageMeta[] = [];
  for (const [file, raw] of Object.entries(metas)) {
    const code = /\/locales\/([^/]+)\/meta\.json$/.exec(file)?.[1];
    const m = raw as Partial<LanguageMeta> | null;
    if (!code || !CODE.test(code) || !m || typeof m.name !== 'string' || typeof m.nativeName !== 'string') continue;
    if ((m.dir !== 'ltr' && m.dir !== 'rtl') || (m.status !== 'draft' && m.status !== 'reviewed')) continue;
    list.push({ code, name: m.name, nativeName: m.nativeName, dir: m.dir, status: m.status });
  }
  list.sort((a, b) => a.code === 'en' ? -1 : b.code === 'en' ? 1 : a.name.localeCompare(b.name));
  // The test languages (accents, +40% long) are always there to choose, never picked automatically.
  return metas === languageMetas ? [...list, ...PSEUDO_LANGUAGES] : list;
}

function pluralForm(lang: string, count: number): string {
  try { return new Intl.PluralRules(lang).select(count); } catch { return count === 1 ? 'one' : 'other'; }
}

/** The text for `key` in `messages`, else in English, else the key; `{name}` is filled from `vars`. */
export function translate(messages: Messages, lang: string, key: string, vars?: Vars): string {
  let text: string | undefined;
  const count = vars?.count;
  if (typeof count === 'number') {
    const form = pluralForm(lang, count);
    text = messages[`${key}_${form}`] ?? messages[`${key}_other`] ?? ENGLISH[`${key}_${pluralForm('en', count)}`] ?? ENGLISH[`${key}_other`];
  }
  text ??= messages[key] ?? ENGLISH[key] ?? key;
  if (!vars) return text;
  return text.replace(/\{([A-Za-z][A-Za-z0-9_]*)\}/g, (whole, name: string) => {
    const value = vars[name];
    if (value === undefined) return whole;
    return typeof value === 'number' ? value.toLocaleString(lang) : value;
  });
}

/** Splits translated text at `{name}` and puts the given nodes there. */
export function withNodes(text: string, nodes: Readonly<Record<string, ReactNode>>): ReactNode {
  const out: ReactNode[] = [];
  let last = 0, i = 0;
  for (const m of text.matchAll(/\{([A-Za-z][A-Za-z0-9_]*)\}/g)) {
    if (!(m[1] in nodes)) continue;
    out.push(text.slice(last, m.index), <Fragment key={i++}>{nodes[m[1]]}</Fragment>);
    last = m.index + m[0].length;
  }
  out.push(text.slice(last));
  return out.filter(part => part !== '');
}
function i18nFor(messages: Messages, lang: string, dir: Direction): I18n {
  const t: Translate = (key, vars) => translate(messages, lang, key, vars);
  return { lang, dir, t, tn: (key, nodes, vars) => withNodes(t(key, vars), nodes) };
}

/* ---------- the owner's choice: "system" or a language code, kept on this computer ---------- */

export const LANGUAGE_KEY = 'girru.language';
export type LanguagePreference = 'system' | string;
const listeners = new Set<() => void>();
export function readLanguagePreference(): LanguagePreference {
  let value: string | null = null;
  // P58: inside the phone app the phone's own Language choice wins (window.girruShell.language).
  const phone = typeof window === 'undefined' ? undefined : (window as { girruShell?: { language?: unknown } }).girruShell;
  if (phone && typeof phone.language === 'string') return phone.language === 'system' || CODE.test(phone.language) ? phone.language : 'system';
  try { value = localStorage.getItem('girru.language'); } catch { /* optional preference store */ }
  return value && (value === 'system' || CODE.test(value)) ? value : 'system';
}
export function writeLanguagePreference(value: LanguagePreference): void {
  if (value !== 'system' && !CODE.test(value)) return;
  try { localStorage.setItem('girru.language', value); } catch { /* this window only if storage is unavailable */ }
  for (const listener of listeners) listener();
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => { if (e.key === LANGUAGE_KEY) listener(); };
  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage);
  return () => { listeners.delete(listener); if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage); };
}
export function useLanguagePreference(): LanguagePreference {
  return useSyncExternalStore(subscribe, readLanguagePreference, () => 'system');
}

const CHINESE: Record<string, string> = { 'zh-cn': 'zh-Hans', 'zh-sg': 'zh-Hans', 'zh-hans': 'zh-Hans', 'zh-tw': 'zh-Hant', 'zh-hk': 'zh-Hant', 'zh-mo': 'zh-Hant', 'zh-hant': 'zh-Hant' };
/**
 * The language to show. A chosen language is used if Girru has it (draft or not).
 * "System" follows the computer's languages, but only to a reviewed translation;
 * otherwise English.
 */
export function pickLanguage(preference: LanguagePreference, system: readonly string[], languages: readonly LanguageMeta[]): LanguageMeta {
  const english = languages.find(l => l.code === 'en') ?? { code: 'en', name: 'English', nativeName: 'English', dir: 'ltr', status: 'reviewed' };
  if (preference !== 'system') return languages.find(l => l.code === preference) ?? english;
  const reviewed = languages.filter(l => l.status === 'reviewed');
  for (const raw of system) {
    const tag = raw.toLowerCase();
    const base = tag.split('-')[0];
    const wanted = CHINESE[tag] ?? (base === 'zh' ? 'zh-Hans' : undefined);
    const hit = reviewed.find(l => l.code.toLowerCase() === tag)
      ?? (wanted ? reviewed.find(l => l.code === wanted) : undefined)
      ?? (base === 'zh' ? undefined : reviewed.find(l => l.code.toLowerCase() === base) ?? reviewed.find(l => l.code.toLowerCase().split('-')[0] === base));
    if (hit) return hit;
  }
  return english;
}

/** Loads one language's area files (its own chunk in the build). */
export async function loadLanguage(code: string, files: Readonly<Record<string, () => Promise<unknown>>> = languageFiles): Promise<Messages> {
  if (code === 'en') return ENGLISH;
  if (PSEUDO_LANGUAGES.some(l => l.code === code)) return pseudoMessages(code, ENGLISH);
  const entries = Object.entries(files).filter(([file]) => fileParts(file)?.code === code);
  const loaded = await Promise.all(entries.map(async ([file, load]) => [file, await load()] as const));
  return flatten(Object.fromEntries(loaded));
}

/* ---------- React ---------- */

const englishI18n: I18n = i18nFor(ENGLISH, 'en', 'ltr');
const I18nContext = createContext<I18n>(englishI18n);
/** The language on screen now, for `tr`/`trn` (set by I18nProvider before its children render). */
let current: I18n = englishI18n;

/**
 * The text helper for any code: `tr('<area>.<key>', { name })`. It reads the language on screen,
 * so it works in components, in callbacks and in object fields read while rendering. Do not call
 * it at the top level of a module (that runs once, before the language is known); use a getter:
 * `{ get label() { return tr('chat.send'); } }`. Changing the language redraws the window.
 */
export const tr: Translate = (key, vars) => current.t(key, vars);
/** Like `tr`, with React nodes (a link, `<b>`, a component) for `{name}` placeholders. */
export const trn: TranslateNodes = (key, nodes, vars) => current.tn(key, nodes, vars);

/** Names in one sentence, joined the way the language on screen does it: "Leo and Sam", "Leo und Sam". */
export function joinNames(names: readonly string[]): string {
  try { return new Intl.ListFormat(current.lang, { type: 'conjunction' }).format(names); } catch { return names.join(', '); }
}
/**
 * The locale for dates and times on screen: the app's language, so an Arabic window shows
 * Arabic month names and AM/PM words. With English on screen it stays the computer's own
 * format (undefined). Arabic keeps Western digits, like the rest of Girru's text.
 */
export function dateLocale(): string | undefined {
  const lang = current.lang;
  if (!lang || lang === 'en' || lang.startsWith('en-')) return undefined;
  return lang === 'ar' ? 'ar-u-nu-latn' : lang;
}

/** The text helper for a component: `const { t } = useI18n(); t('<area>.<key>')`. Without a provider it is English. */
export function useI18n(): I18n { return useContext(I18nContext); }

function systemLanguages(): readonly string[] {
  if (typeof navigator === 'undefined') return [];
  return navigator.languages?.length ? navigator.languages : navigator.language ? [navigator.language] : [];
}

/**
 * Picks and loads the language, sets `lang` and `dir` on the page, and gives every
 * component below it the text helper. English shows at once; another language
 * replaces it as soon as its file has loaded.
 */
export function I18nProvider({ children, languages = availableLanguages(), system = systemLanguages() }: { children: ReactNode; languages?: readonly LanguageMeta[]; system?: readonly string[] }) {
  const preference = useLanguagePreference();
  const meta = pickLanguage(preference, system, languages);
  const [loaded, setLoaded] = useState<{ code: string; messages: Messages; failed?: string }>({ code: 'en', messages: ENGLISH });
  useEffect(() => {
    if (meta.code === loaded.code || meta.code === loaded.failed) return;
    let live = true;
    loadLanguage(meta.code).then(messages => { if (live) setLoaded({ code: meta.code, messages }); }, () => { if (live) setLoaded({ code: 'en', messages: ENGLISH, failed: meta.code }); });
    return () => { live = false; };
  }, [meta.code, loaded.code, loaded.failed]);
  const shown = loaded.code === meta.code ? meta : languages.find(l => l.code === loaded.code) ?? englishI18n;
  const value = useMemo<I18n>(() => i18nFor(loaded.messages, loaded.code, shown.dir), [loaded, shown.dir]);
  // The first language waits for its file (a few milliseconds) instead of flashing English.
  const [started, setStarted] = useState(meta.code === 'en');
  const ready = started || loaded.code === meta.code || loaded.failed === meta.code;
  useEffect(() => { if (ready && !started) setStarted(true); }, [ready, started]);
  current = value;
  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.lang = value.lang;
    document.documentElement.dir = value.dir;
  }, [value.lang, value.dir]);
  return <I18nContext.Provider value={value}>{ready ? children : null}</I18nContext.Provider>;
}

/**
 * Text from `tr` is read while rendering, so a new language draws what is inside this scope again
 * (its children mount anew). Put it below anything that must survive a language change, such as
 * the session and the open page: the component that renders the scope keeps its own state.
 */
export function LanguageScope({ children }: { children: ReactNode }) {
  const { lang } = useI18n();
  return <Fragment key={lang}>{children}</Fragment>;
}
