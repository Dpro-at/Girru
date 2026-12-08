/**
 * The language files in the repository's `locales/` folder (one folder per language,
 * one JSON file per area). English is built into the main bundle; every other
 * language is its own small chunk, loaded only when it is chosen (see scripts/build.cjs).
 * Files for other parts of Girru (server.json, server-<section>.json, desktop.json, cli.json, phone.json)
 * are loaded by those parts, never bundled into the interface.
 *
 * The bundler rewrites each `import.meta.glob(...)` call below. When this source runs without a
 * bundler (the backend tests load window controllers through tsx), there is no `import.meta.glob`,
 * so the same files are read from disk instead.
 */
type Table = Record<string, string>;

/** Files other parts of Girru load themselves; never part of the interface. */
const NOT_INTERFACE = /\/(?:meta|server|server-[^/]*|desktop|phone|cli)\.json$/;

type Fs = { readdirSync(path: string): string[]; readFileSync(path: string, encoding: 'utf8'): string; existsSync(path: string): boolean };

/** The repository's locale files read from disk, keyed like the bundler's keys (`../../../locales/<code>/<area>.json`). */
function fromDisk(): { english: Record<string, Table>; metas: Record<string, unknown>; others: Record<string, () => Promise<Table>> } {
  const empty = { english: {}, metas: {}, others: {} };
  const proc = (globalThis as { process?: { getBuiltinModule?: (id: string) => unknown; cwd?: () => string } }).process;
  if (!proc?.getBuiltinModule || !proc.cwd) return empty;
  const fs = proc.getBuiltinModule('node:fs') as Fs;
  // The repository's locales/ folder: the nearest one above the working folder.
  let dir = proc.cwd();
  const up = (path: string) => Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  while (!fs.existsSync(`${dir}/locales/en`) && up(dir) > 0) dir = dir.slice(0, up(dir));
  const root = `${dir}/locales/`;
  if (!fs.existsSync(`${root}en`)) return empty;
  const read = (file: string): unknown => JSON.parse(fs.readFileSync(root + file, 'utf8'));
  const out: { english: Record<string, Table>; metas: Record<string, unknown>; others: Record<string, () => Promise<Table>> } = { english: {}, metas: {}, others: {} };
  for (const code of fs.readdirSync(root)) {
    if (!fs.existsSync(`${root}${code}/meta.json`) && code !== 'en') continue;
    for (const name of fs.readdirSync(root + code)) {
      if (!name.endsWith('.json')) continue;
      const key = `../../../locales/${code}/${name}`;
      if (name === 'meta.json') { out.metas[key] = read(`${code}/${name}`); continue; }
      if (NOT_INTERFACE.test(key)) continue;
      if (code === 'en') out.english[key] = read(`${code}/${name}`) as Table;
      else out.others[key] = async () => read(`${code}/${name}`) as Table;
    }
  }
  return out;
}

/** The bundler's result, or null when the call does not exist (no bundler). */
function bundled<T>(call: () => T): T | null {
  try { return call(); } catch { return null; }
}

let disk: ReturnType<typeof fromDisk> | null = null;
const onDisk = () => (disk ??= fromDisk());

export const englishFiles: Record<string, Table> = bundled(() => import.meta.glob<Table>(['../../../locales/en/*.json', '!**/meta.json', '!**/server.json', '!**/server-*.json', '!**/desktop.json', '!**/phone.json', '!**/cli.json'], { eager: true, import: 'default' })) ?? onDisk().english;
export const languageMetas: Record<string, unknown> = bundled(() => import.meta.glob<unknown>('../../../locales/*/meta.json', { eager: true, import: 'default' })) ?? onDisk().metas;
export const languageFiles: Record<string, () => Promise<Table>> = bundled(() => import.meta.glob<Table>(['../../../locales/*/*.json', '!../../../locales/en/*.json', '!**/meta.json', '!**/server.json', '!**/server-*.json', '!**/desktop.json', '!**/phone.json', '!**/cli.json'], { import: 'default' })) ?? onDisk().others;
