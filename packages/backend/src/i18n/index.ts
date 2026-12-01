/**
 * The server's own words in more than one language (I18N-01).
 *
 * Text lives with the rest of Girru's text in `locales/<code>/server.json` (and
 * `server-<app>.json` for an app's own server words) at the repository root,
 * staged as `payload/locales` in the desktop app. A key is `<file>.<name>`, e.g.
 * `server.notFound`. English is the only source: a missing translation falls
 * back to English, a missing English key shows the key. Placeholders are `{name}`.
 *
 * Extensions keep their own `i18n/<locale>.json` files and i18next's `{{name}}`
 * placeholders; their keys are `ext-<id>:<key>`.
 */

import i18next, { type i18n } from 'i18next';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

type Messages = Readonly<Record<string, string>>;
type Vars = Readonly<Record<string, unknown>>;

const CODE = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;
const CHINESE: Record<string, string> = { 'zh-cn': 'zh-Hans', 'zh-sg': 'zh-Hans', 'zh-hans': 'zh-Hans', 'zh-tw': 'zh-Hant', 'zh-hk': 'zh-Hant', 'zh-mo': 'zh-Hant', 'zh-hant': 'zh-Hant' };

/** The nearest `locales` folder above this file that holds English. */
export function findLocalesDir(from: string = dirname(fileURLToPath(import.meta.url))): string | null {
  let dir = from;
  for (let i = 0; i < 6; i++) {
    const candidate = join(dir, 'locales');
    if (existsSync(join(candidate, 'en', 'meta.json'))) return candidate;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

function readStrings(file: string): Record<string, string> {
  try {
    const data: unknown = JSON.parse(readFileSync(file, 'utf8'));
    if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
    return Object.fromEntries(Object.entries(data).filter((e): e is [string, string] => typeof e[1] === 'string'));
  } catch { return {}; }
}

const SERVER_FILE = /^(server(?:-[a-z0-9-]+)?)\.json$/;

/** Every language folder's `server*.json` as `<file>.<key>`; English always present (possibly empty). */
export function loadServerMessages(dir: string | null = findLocalesDir()): Map<string, Messages> {
  const out = new Map<string, Messages>([['en', {}]]);
  if (!dir) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || !CODE.test(entry.name)) continue;
    if (!existsSync(join(dir, entry.name, 'meta.json'))) continue;
    const messages: Record<string, string> = {};
    for (const file of readdirSync(join(dir, entry.name))) {
      const area = SERVER_FILE.exec(file)?.[1];
      if (!area) continue;
      for (const [key, value] of Object.entries(readStrings(join(dir, entry.name, file)))) messages[`${area}.${key}`] = value;
    }
    out.set(entry.name, messages);
  }
  return out;
}

const SERVER = loadServerMessages();

/** The text for `key` in `lang`, else English, else the key; `{name}` is filled from `vars`. */
export function translateServer(messages: ReadonlyMap<string, Messages>, lang: string, key: string, vars?: Vars): string {
  const text = messages.get(lang)?.[key] ?? messages.get('en')?.[key] ?? key;
  if (!vars) return text;
  return text.replace(/\{([A-Za-z][A-Za-z0-9_]*)\}/g, (whole, name: string) => {
    const value = vars[name];
    return typeof value === 'string' || typeof value === 'number' ? String(value) : whole;
  });
}

/**
 * The language for an `Accept-Language` header among the server's languages:
 * the exact tag, then Chinese script (zh-TW → zh-Hant), then the base language
 * (never across Chinese scripts); otherwise English. Weights (`;q=`) are honoured.
 */
export function pickServerLanguage(header: unknown, available: Iterable<string> = SERVER.keys()): string {
  if (typeof header !== 'string' || header.length > 500) return 'en';
  const codes = [...available];
  const tags = header.split(',').map((part, index) => {
    const [tag = '', ...params] = part.trim().split(';');
    const q = params.map(p => /^\s*q=([0-9.]+)\s*$/.exec(p)?.[1]).find(Boolean);
    return { tag: tag.trim().toLowerCase(), q: q === undefined ? 1 : Number(q), index };
  }).filter(t => t.tag && t.tag !== '*' && t.q > 0).sort((a, b) => b.q - a.q || a.index - b.index);
  for (const { tag } of tags) {
    const base = tag.split('-')[0];
    const wanted = CHINESE[tag] ?? (base === 'zh' ? 'zh-Hans' : undefined);
    const hit = codes.find(c => c.toLowerCase() === tag)
      ?? (wanted ? codes.find(c => c === wanted) : undefined)
      ?? (base === 'zh' ? undefined : codes.find(c => c.toLowerCase() === base) ?? codes.find(c => c.toLowerCase().split('-')[0] === base));
    if (hit) return hit;
  }
  return 'en';
}

// Extensions' own translations (i18next, `{{name}}` placeholders).
const extensionI18n: i18n = i18next.createInstance();
void extensionI18n.init({ lng: 'en', fallbackLng: 'en', resources: {}, interpolation: { escapeValue: false }, showSupportNotice: false });

export type ServerTranslate = (key: string, vars?: Record<string, unknown>) => string;

/** A translator for one request's language. `ext-<id>:<key>` goes to the extension's files. */
export function getTranslator(locale: string = 'en'): ServerTranslate {
  const extension = extensionI18n.getFixedT(locale);
  return (key, vars) => key.startsWith('ext-')
    ? String(extension(key, vars ?? {}))
    : translateServer(SERVER, locale, key, vars);
}

/** Called by the extension SDK when an extension loads its i18n files. */
export function registerExtensionBackendTranslations(extensionId: string, locale: string, translations: Record<string, string>) {
  extensionI18n.addResourceBundle(locale, `ext-${extensionId}`, translations, true, true);
}

export default extensionI18n;
