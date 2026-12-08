/**
 * The CLI's words in more than one language (I18N-ALL-01).
 *
 * Text lives with the rest of Girru's text in `locales/<code>/cli.json` at the repository root;
 * English is the only source and a missing translation falls back to it. The language comes
 * from GIRRU_LANG (any language Girru has, draft or not), else from the terminal's LC_ALL,
 * LC_MESSAGES or LANG, but only to a reviewed translation (the same rule as the window).
 * Usage: `cliText('cli.backendNotRunning')`, `cliText('cli.foundSkills', { count })`.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

type Vars = Readonly<Record<string, string | number>>;
type Meta = { status?: string };

function localesDir(): string | null {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    const candidate = join(dir, 'locales');
    if (existsSync(join(candidate, 'en', 'meta.json'))) return candidate;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

function readJson<T>(file: string): T | null {
  try { return JSON.parse(readFileSync(file, 'utf8')) as T; } catch { return null; }
}

/** `de_AT.UTF-8` → ['de-AT', 'de']. */
function wanted(env: NodeJS.ProcessEnv): { codes: string[]; chosen: boolean } {
  if (env.GIRRU_LANG) return { codes: [env.GIRRU_LANG], chosen: true };
  const raw = env.LC_ALL || env.LC_MESSAGES || env.LANG || '';
  const tag = raw.split('.')[0].replace('_', '-');
  if (!tag || tag === 'C' || tag === 'POSIX') return { codes: [], chosen: false };
  return { codes: [tag, tag.split('-')[0]], chosen: false };
}

let table: Record<string, string> | null = null;

function load(env: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const dir = localesDir();
  const out: Record<string, string> = {};
  if (!dir) return out;
  const add = (code: string) => { for (const [k, v] of Object.entries(readJson<Record<string, unknown>>(join(dir, code, 'cli.json')) ?? {})) if (typeof v === 'string') out[`cli.${k}`] = v; };
  add('en');
  const { codes, chosen } = wanted(env);
  for (const code of codes) {
    if (!/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(code) || code === 'en') continue;
    const meta = readJson<Meta>(join(dir, code, 'meta.json'));
    if (!meta || (!chosen && meta.status !== 'reviewed')) continue;
    add(code);
    break;
  }
  return out;
}

export function cliText(key: string, vars?: Vars): string {
  table ??= load();
  const text = table[key] ?? key;
  if (!vars) return text;
  return text.replace(/\{([A-Za-z][A-Za-z0-9_]*)\}/g, (whole, name: string) => (vars[name] === undefined ? whole : String(vars[name])));
}

/** For tests: reads the language again from the given environment. */
export function resetCliText(env?: NodeJS.ProcessEnv): void { table = env ? load(env) : null; }
