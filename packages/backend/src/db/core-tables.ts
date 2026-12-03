/**
 * SEC-EXT-DEL-01: names of the tables Girru's own schema, migrations and code create.
 * Removing an extension never drops one of these, whatever its id.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const CREATE_TABLE = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?["`\[]?([A-Za-z0-9_]+)/gi;
let cached: ReadonlySet<string> | null = null;

/** Program source files (.ts/.js) under `root`, for tables some services create themselves. */
function sourceFiles(root: string, out: string[] = []): string[] {
  let entries;
  try { entries = readdirSync(root, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const full = join(root, e.name);
    if (e.isDirectory()) sourceFiles(full, out);
    else if (e.isFile() && /\.(ts|js)$/.test(e.name) && !e.name.endsWith('.d.ts')) out.push(full);
  }
  return out;
}

/** Lower-case table names from schema.sql, migrations/*.sql and the program's own source next to this folder. */
export function coreTableNames(dir: string = here): ReadonlySet<string> {
  if (dir === here && cached) return cached;
  const names = new Set<string>();
  const files: string[] = [];
  if (existsSync(join(dir, 'schema.sql'))) files.push(join(dir, 'schema.sql'));
  const migrations = join(dir, 'migrations');
  if (existsSync(migrations)) {
    for (const f of readdirSync(migrations)) if (f.endsWith('.sql')) files.push(join(migrations, f));
  }
  files.push(...sourceFiles(join(dir, '..')));
  for (const file of files) {
    for (const m of readFileSync(file, 'utf8').matchAll(CREATE_TABLE)) names.add(m[1].toLowerCase());
  }
  if (dir === here) cached = names;
  return names;
}
