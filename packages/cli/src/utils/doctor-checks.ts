/**
 * `agent-player doctor` checks (INST-09).
 *
 * Every check is local and read-only. The only network call is to Ollama on
 * a loopback address. `--fix` applies safe local repairs only: chmod, create
 * missing folders, generate missing secrets into secrets.env. Nothing is ever
 * deleted, no .env content is changed, and no secret value or password is
 * printed (results carry names, counts and modes only).
 */

import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { execFileSync } from 'child_process';
import type { InstallPaths } from './install-root.js';
import { BACKEND_PORT, FRONTEND_PORT } from './runtime.js';
import { addMissingSecrets, inspectSecrets, readInstallDotenv, SECRETS_FILE_NAME } from './secrets-file.js';
import { cliText } from './text.js';

export type CheckStatus = 'ok' | 'warn' | 'fail' | 'skip';

export interface CheckResult {
  id: string;
  title: string;
  status: CheckStatus;
  detail: string;
  /** Present when --fix can repair it. */
  fixable?: boolean;
  fixed?: string;
}

export const MIN_NODE_MAJOR = 20;
export const DEFAULT_OLLAMA_URL = 'http://127.0.0.1:11434';
export const DEFAULT_MODEL = 'qwen3.5:9b';

/** Passwords published in this repository (same list as backend auth/default-accounts.ts). */
export const PUBLISHED_DEFAULT_PASSWORDS: readonly string[] = ['admin123', 'user123', 'system-user-not-for-login', 'demo-user-password', 'mock-only', 'fictional-password', 'new-fictional-password', 'another-fictional-password'];

export interface Listener {
  pid?: number;
  command?: string;
  address: string;
}

export interface MiniDb {
  pragma(source: string): unknown;
  prepare(sql: string): { all(...params: unknown[]): unknown[]; get(...params: unknown[]): unknown };
  close(): void;
}

export interface DoctorContext {
  paths: InstallPaths;
  env: NodeJS.ProcessEnv;
  fix: boolean;
  nodeVersion: string;
  platform: NodeJS.Platform;
  fetchFn: typeof fetch;
  /** TCP listeners on a port (never binds the port). null = cannot tell. */
  listListeners(port: number): Listener[] | null;
  /** Open a SQLite file read-only, or throw. */
  openDbReadOnly(file: string): MiniDb;
  bcryptCompare(password: string, hash: string): boolean;
  freeBytes(dir: string): number | null;
}

// ---------------------------------------------------------------------------
// Real OS hooks
// ---------------------------------------------------------------------------

function backendRequire(paths: InstallPaths): NodeRequire {
  return createRequire(path.join(paths.backendDir, 'package.json'));
}

export function parseLsof(output: string): Listener[] {
  const out: Listener[] = [];
  for (const line of output.split('\n').slice(1)) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 9) continue;
    const name = cols.slice(8).join(' ').replace(/\s*\(LISTEN\)$/, '');
    out.push({ command: cols[0], pid: Number(cols[1]) || undefined, address: name });
  }
  return out;
}

export function realContext(paths: InstallPaths, fix: boolean): DoctorContext {
  return {
    paths,
    env: process.env,
    fix,
    nodeVersion: process.version,
    platform: process.platform,
    fetchFn: fetch,
    listListeners(port) {
      if (process.platform === 'win32') return null;
      try {
        const outText = execFileSync('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN'], { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] });
        return parseLsof(outText);
      } catch (err: any) {
        // lsof exits 1 when nothing matches
        if (err?.status === 1) return [];
        return null;
      }
    },
    openDbReadOnly(file) {
      const Database = backendRequire(paths)('better-sqlite3');
      return new Database(file, { readonly: true, fileMustExist: true }) as MiniDb;
    },
    bcryptCompare(password, hash) {
      const bcrypt = backendRequire(paths)('bcryptjs');
      return bcrypt.compareSync(password, hash);
    },
    freeBytes(dir) {
      try {
        const s = fs.statfsSync(dir);
        return Number(s.bavail) * Number(s.bsize);
      } catch {
        return null;
      }
    },
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const modeOf = (p: string): number | null => {
  try { return fs.statSync(p).mode & 0o777; } catch { return null; }
};
const octal = (m: number) => `0${m.toString(8)}`;

/** True when an address string (lsof NAME, URL host) is loopback. */
export function isLoopbackAddress(addr: string): boolean {
  const a = addr.trim().toLowerCase();
  let host: string;
  if (a.startsWith('[')) host = a.slice(1, a.indexOf(']'));
  else if ((a.match(/:/g) ?? []).length > 1) host = a; // bare IPv6
  else host = a.replace(/:(\d+|\*)$/, '');
  return host === 'localhost' || host === '::1' || /^127\.\d+\.\d+\.\d+$/.test(host);
}

function dotenvFor(ctx: DoctorContext): Map<string, string> {
  return readInstallDotenv(ctx.paths.backendDir, ctx.paths.root);
}

function setting(ctx: DoctorContext, name: string): string | undefined {
  return ctx.env[name] || dotenvFor(ctx).get(name) || undefined;
}

function dbPath(ctx: DoctorContext): string {
  const configured = setting(ctx, 'DATABASE_PATH') || './.data/agent-player.db';
  return path.resolve(ctx.paths.backendDir, configured);
}

function migrationsDir(ctx: DoctorContext): string | null {
  for (const d of [path.join(ctx.paths.backendDir, 'src', 'db', 'migrations'), path.join(ctx.paths.backendDir, 'dist', 'db', 'migrations')]) {
    if (fs.existsSync(d)) return d;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------

type Check = (ctx: DoctorContext) => Promise<CheckResult> | CheckResult;

const checkNode: Check = (ctx) => {
  const major = Number(/^v?(\d+)/.exec(ctx.nodeVersion)?.[1] ?? 0);
  return major >= MIN_NODE_MAJOR
    ? { id: 'node', title: cliText('cli.nodeJsVersion'), status: 'ok', detail: cliText('cli.need', { nodeVersion: String(ctx.nodeVersion), MIN_NODE_MAJOR: String(MIN_NODE_MAJOR) }) }
    : { id: 'node', title: cliText('cli.nodeJsVersion'), status: 'fail', detail: cliText('cli.nodeOrNewerIsRequired', { nodeVersion: String(ctx.nodeVersion), MIN_NODE_MAJOR: String(MIN_NODE_MAJOR) }) };
};

const checkDeps: Check = (ctx) => {
  const need: Array<[string, string]> = [
    [ctx.paths.root, 'next'],
    [ctx.paths.backendDir, 'fastify'],
    [ctx.paths.backendDir, 'better-sqlite3'],
    [ctx.paths.backendDir, 'bcryptjs'],
  ];
  const missing = need.filter(([dir, pkg]) => {
    try { createRequire(path.join(dir, 'package.json')).resolve(`${pkg}/package.json`); return false; } catch { return true; }
  }).map(([dir, pkg]) => `${pkg} (${path.relative(ctx.paths.root, dir) || '.'})`);
  return missing.length === 0
    ? { id: 'deps', title: cliText('cli.dependenciesInstalled'), status: 'ok', detail: cliText('cli.rootAndBackendPackagesResolve') }
    : { id: 'deps', title: cliText('cli.dependenciesInstalled'), status: 'fail', detail: cliText('cli.missingInstallDependenciesFirst', { join: String(missing.join(', ')) }) };
};

const checkDataDir: Check = (ctx) => {
  const title = 'Data folder private (0700)';
  const dirs = [ctx.paths.dataDir, ctx.paths.logsDir, ctx.paths.runDir];
  const missing = dirs.filter((d) => !fs.existsSync(d));
  const loose = ctx.platform === 'win32' ? [] : dirs.filter((d) => { const m = modeOf(d); return m !== null && (m & 0o077) !== 0; });
  if (missing.length === 0 && loose.length === 0) return { id: 'data-dir', title, status: 'ok', detail: ctx.paths.dataDir };
  if (ctx.fix) {
    for (const d of missing) fs.mkdirSync(d, { recursive: true, mode: 0o700 });
    for (const d of loose) fs.chmodSync(d, 0o700);
    return { id: 'data-dir', title, status: 'ok', detail: ctx.paths.dataDir, fixable: true, fixed: [...missing.map((d) => `created ${d}`), ...loose.map((d) => `chmod 0700 ${d}`)].join('; ') };
  }
  const parts = [...missing.map((d) => `missing ${d}`), ...loose.map((d) => `${d} is ${octal(modeOf(d)!)}`)];
  return { id: 'data-dir', title, status: missing.includes(ctx.paths.dataDir) ? 'warn' : 'fail', detail: parts.join('; '), fixable: true };
};

const checkSecretsFile: Check = (ctx) => {
  const title = 'Secrets file private (0600)';
  const file = path.join(ctx.paths.dataDir, SECRETS_FILE_NAME);
  const m = modeOf(file);
  if (m === null) return { id: 'secrets-file', title, status: 'warn', detail: cliText('cli.notCreatedYetCreatedOn', { file: String(file) }), fixable: true };
  if (ctx.platform === 'win32' || (m & 0o077) === 0) return { id: 'secrets-file', title, status: 'ok', detail: `${file} ${octal(m)}` };
  if (ctx.fix) {
    fs.chmodSync(file, 0o600);
    return { id: 'secrets-file', title, status: 'ok', detail: file, fixable: true, fixed: `chmod 0600 ${file}` };
  }
  return { id: 'secrets-file', title, status: 'fail', detail: cliText('cli.isOtherUsersCanRead', { file: String(file), octal: String(octal(m)) }), fixable: true };
};

const checkSecretsComplete: Check = (ctx) => {
  const title = 'Required secrets set';
  let statuses = inspectSecrets(ctx.paths.dataDir, dotenvFor(ctx), ctx.env);
  const bad = statuses.filter((s) => s.state === 'placeholder' || s.state === 'bad-format');
  let fixed: string | undefined;
  if (ctx.fix && bad.length === 0) {
    const added = addMissingSecrets(ctx.paths.dataDir, statuses.filter((s) => s.state === 'missing').map((s) => s.name));
    if (added.length) {
      fixed = `generated ${added.join(', ')} in ${SECRETS_FILE_NAME}`;
      statuses = inspectSecrets(ctx.paths.dataDir, dotenvFor(ctx), ctx.env);
    }
  }
  const missing = statuses.filter((s) => s.state === 'missing');
  const weak = statuses.filter((s) => s.state === 'weak');
  const describe = (list: typeof statuses, what: string) => list.map((s) => `${s.name} ${what}${s.source !== 'none' ? ` (${s.source})` : ''}`);
  if (bad.length) {
    return {
      id: 'secrets', title, status: 'fail', fixed,
      detail: [...describe(bad.filter((s) => s.state === 'placeholder'), 'is a known placeholder'),
        ...describe(bad.filter((s) => s.state === 'bad-format'), 'has the wrong format'),
        'remove it from .env/secrets.env so a new one is generated (not done by --fix: encrypted data may depend on it)'].join('; '),
    };
  }
  if (missing.length) {
    return { id: 'secrets', title, status: 'warn', detail: cliText('cli.missingGeneratedOnNextStart', { join: String(missing.map((s) => s.name).join(', ')) }), fixable: true, fixed };
  }
  if (weak.length) return { id: 'secrets', title, status: 'warn', detail: describe(weak, 'is shorter than 32 characters').join('; '), fixed };
  return { id: 'secrets', title, status: 'ok', detail: statuses.map((s) => `${s.name} (${s.source})`).join(', '), fixed };
};

const checkEnvFiles: Check = (ctx) => {
  const title = '.env files not readable by others';
  const files = [path.join(ctx.paths.root, '.env'), path.join(ctx.paths.backendDir, '.env')].filter((f) => fs.existsSync(f));
  if (files.length === 0) return { id: 'env-files', title, status: 'ok', detail: cliText('cli.noEnvFileSecretsCome') };
  if (ctx.platform === 'win32') return { id: 'env-files', title, status: 'skip', detail: cliText('cli.notCheckedOnWindows') };
  const loose = files.filter((f) => ((modeOf(f) ?? 0) & 0o077) !== 0);
  if (loose.length === 0) return { id: 'env-files', title, status: 'ok', detail: files.map((f) => `${path.relative(ctx.paths.root, f)} ${octal(modeOf(f)!)}`).join(', ') };
  if (ctx.fix) {
    for (const f of loose) fs.chmodSync(f, 0o600);
    return { id: 'env-files', title, status: 'ok', detail: files.map((f) => path.relative(ctx.paths.root, f)).join(', '), fixable: true, fixed: loose.map((f) => `chmod 0600 ${f}`).join('; ') };
  }
  const worldReadable = loose.some((f) => ((modeOf(f) ?? 0) & 0o004) !== 0);
  return { id: 'env-files', title, status: worldReadable ? 'fail' : 'warn', detail: loose.map((f) => `${f} is ${octal(modeOf(f)!)}`).join('; '), fixable: true };
};

const checkInstanceJson: Check = (ctx) => {
  const title = 'instance.json present and private';
  const file = path.join(ctx.paths.dataDir, 'instance.json');
  const m = modeOf(file);
  if (m === null) return { id: 'instance', title, status: 'warn', detail: cliText('cli.notCreatedYetTheBackend') };
  if (ctx.platform === 'win32' || (m & 0o077) === 0) return { id: 'instance', title, status: 'ok', detail: `${file} ${octal(m)}` };
  if (ctx.fix) {
    fs.chmodSync(file, 0o600);
    return { id: 'instance', title, status: 'ok', detail: file, fixable: true, fixed: `chmod 0600 ${file}` };
  }
  return { id: 'instance', title, status: 'fail', detail: cliText('cli.fileModeIs', { file: String(file), mode: String(octal(m)) }), fixable: true };
};

/** Opens the DB once for the three DB checks. */
function withDb<T>(ctx: DoctorContext, fn: (db: MiniDb) => T): { value?: T; error?: string; missing?: boolean } {
  const file = dbPath(ctx);
  if (!fs.existsSync(file)) return { missing: true };
  let db: MiniDb | null = null;
  try {
    db = ctx.openDbReadOnly(file);
    return { value: fn(db) };
  } catch (err: any) {
    return { error: err?.message ? String(err.message).split('\n')[0] : 'cannot open' };
  } finally {
    try { db?.close(); } catch { /* ignore */ }
  }
}

const checkDbIntegrity: Check = (ctx) => {
  const title = 'Database integrity';
  const r = withDb(ctx, (db) => db.pragma('integrity_check') as Array<{ integrity_check: string }> | string);
  if (r.missing) return { id: 'db', title, status: 'warn', detail: cliText('cli.noDatabaseYetCreatedOn') };
  if (r.error) return { id: 'db', title, status: 'fail', detail: cliText('cli.cannotOpenReadOnly', { error: String(r.error) }) };
  const rows = Array.isArray(r.value) ? r.value.map((x: any) => x?.integrity_check ?? String(x)) : [String(r.value)];
  return rows.length === 1 && rows[0] === 'ok'
    ? { id: 'db', title, status: 'ok', detail: cliText('cli.dbOkReadOnly', { path: String(dbPath(ctx)) }) }
    : { id: 'db', title, status: 'fail', detail: cliText('cli.integrityCheckReportedProblemS', { length: String(rows.length) }) };
};

const checkMigrations: Check = (ctx) => {
  const title = 'Database migrations';
  const dir = migrationsDir(ctx);
  if (!dir) return { id: 'migrations', title, status: 'skip', detail: cliText('cli.noMigrationsFolderFound') };
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql'));
  const ids = new Set(files.map((f) => f.split('_')[0]));
  const r = withDb(ctx, (db) => {
    const hasTable = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'migrations'").get();
    return hasTable ? (db.prepare('SELECT id FROM migrations').all() as Array<{ id: string }>).map((x) => String(x.id)) : [];
  });
  if (r.missing) return { id: 'migrations', title, status: 'warn', detail: cliText('cli.migrationSWillRunOn', { size: String(ids.size) }) };
  if (r.error) return { id: 'migrations', title, status: 'fail', detail: cliText('cli.cannotRead', { error: String(r.error) }) };
  const applied = new Set(r.value);
  const pending = [...ids].filter((id) => !applied.has(id)).sort();
  return pending.length === 0
    ? { id: 'migrations', title, status: 'ok', detail: cliText('cli.applied0Pending', { size: String(applied.size) }) }
    : { id: 'migrations', title, status: 'warn', detail: cliText('cli.pendingAppliedOnNextStart', { length: String(pending.length), join: String(pending.slice(0, 5).join(', ')), value: String(pending.length > 5 ? ', ...' : '') }) };
};

const checkPasswords: Check = (ctx) => {
  const title = 'No published default passwords in use';
  const r = withDb(ctx, (db) => {
    const hasUsers = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'users'").get();
    if (!hasUsers) return [] as string[];
    const rows = db.prepare('SELECT id, password_hash FROM users WHERE password_hash IS NOT NULL').all() as Array<{ id: string; password_hash: string }>;
    const hits: string[] = [];
    for (const row of rows) {
      if (typeof row.password_hash !== 'string' || !/^\$2[aby]\$/.test(row.password_hash)) continue;
      if (PUBLISHED_DEFAULT_PASSWORDS.some((p) => ctx.bcryptCompare(p, row.password_hash))) hits.push(String(row.id));
    }
    return hits;
  });
  if (r.missing) return { id: 'passwords', title, status: 'skip', detail: cliText('cli.noDatabaseYet') };
  if (r.error) return { id: 'passwords', title, status: 'warn', detail: cliText('cli.cannotCheck', { error: String(r.error) }) };
  const hits = r.value ?? [];
  return hits.length === 0
    ? { id: 'passwords', title, status: 'ok', detail: cliText('cli.noAccountUsesAPublished') }
    : { id: 'passwords', title, status: 'fail', detail: cliText('cli.accountSUseAPassword', { length: String(hits.length), join: String(hits.join(', ')) }) };
};

const checkHost: Check = (ctx) => {
  const title = 'HOST is loopback';
  const host = setting(ctx, 'HOST');
  if (!host) return { id: 'host', title, status: 'ok', detail: cliText('cli.notSetBackendDefault127') };
  return isLoopbackAddress(host)
    ? { id: 'host', title, status: 'ok', detail: host }
    : { id: 'host', title, status: 'fail', detail: cliText('cli.hostInTheEnvironmentEnv', { host: String(host) }) };
};

const checkPorts: Check = (ctx) => {
  const title = 'Ports free or bound to 127.0.0.1 only';
  const parts: string[] = [];
  let status: CheckStatus = 'ok';
  for (const port of [BACKEND_PORT, FRONTEND_PORT]) {
    const listeners = ctx.listListeners(port);
    if (listeners === null) return { id: 'ports', title, status: 'skip', detail: cliText('cli.cannotListListenersHereLsof') };
    if (listeners.length === 0) { parts.push(`${port} free`); continue; }
    const exposed = listeners.filter((l) => !isLoopbackAddress(l.address));
    if (exposed.length) {
      status = 'fail';
      parts.push(`${port} listens on ${exposed.map((l) => l.address).join(', ')} (reachable from the network)`);
    } else {
      parts.push(`${port} in use on loopback (${[...new Set(listeners.map((l) => l.command).filter(Boolean))].join(', ') || 'unknown'})`);
    }
  }
  return { id: 'ports', title, status, detail: parts.join('; ') };
};

const checkOllama: Check = async (ctx) => {
  const title = 'Ollama (local) reachable + model present';
  const url = (setting(ctx, 'OLLAMA_URL') || DEFAULT_OLLAMA_URL).replace(/\/+$/, '');
  let host = '';
  try { host = new URL(url).hostname; } catch { /* invalid */ }
  if (!host || !isLoopbackAddress(host)) {
    return { id: 'ollama', title, status: 'skip', detail: cliText('cli.ollamaUrlIsNotA') };
  }
  const model = setting(ctx, 'DEFAULT_MODEL') || setting(ctx, 'LOCAL_MODEL_NAME') || DEFAULT_MODEL;
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 2000);
  try {
    const res = await ctx.fetchFn(`${url}/api/tags`, { signal: ac.signal });
    if (!res.ok) return { id: 'ollama', title, status: 'warn', detail: cliText('cli.ollamaAnsweredHttp', { status: String(res.status) }) };
    const body = await res.json() as { models?: Array<{ name?: string; model?: string }> };
    const names = (body.models ?? []).map((m) => m.name || m.model || '').filter(Boolean);
    const has = names.some((n) => n === model || n === `${model}:latest` || (!model.includes(':') && n.startsWith(`${model}:`)) || (model.includes(':') && n.startsWith(`${model}-`)));
    return has
      ? { id: 'ollama', title, status: 'ok', detail: cliText('cli.modelSPresent', { url: String(url), length: String(names.length), model: String(model) }) }
      : { id: 'ollama', title, status: 'warn', detail: cliText('cli.modelNotPulledModelS', { url: String(url), model: String(model), length: String(names.length) }) };
  } catch {
    return { id: 'ollama', title, status: 'warn', detail: cliText('cli.notReachableAtOptionalLocal', { url: String(url) }) };
  } finally {
    clearTimeout(t);
  }
};

const checkTelemetry: Check = (ctx) => {
  const title = 'Next.js telemetry disabled';
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(ctx.paths.root, 'package.json'), 'utf-8'));
    const scripts: Record<string, string> = pkg.scripts ?? {};
    const nextScripts = Object.entries(scripts).filter(([, cmd]) => /\bnext\b/.test(cmd));
    const direct = nextScripts.filter(([, cmd]) => !cmd.includes('next-local.mjs') && !/NEXT_TELEMETRY_DISABLED=1/.test(cmd));
    const wrapper = path.join(ctx.paths.root, 'scripts', 'next-local.mjs');
    const wrapperOk = fs.existsSync(wrapper) && /NEXT_TELEMETRY_DISABLED:\s*'1'/.test(fs.readFileSync(wrapper, 'utf-8'));
    if (direct.length === 0 && wrapperOk) return { id: 'telemetry', title, status: 'ok', detail: cliText('cli.allNextScriptsRunThrough') };
    if (ctx.env.NEXT_TELEMETRY_DISABLED === '1') return { id: 'telemetry', title, status: 'ok', detail: cliText('cli.nextTelemetryDisabled1In') };
    return { id: 'telemetry', title, status: 'fail', detail: direct.length ? cliText('cli.scriptsCallNextWithoutThe', { join: String(direct.map(([k]) => k).join(', ')) }) : cliText('cli.scriptsNextLocalMjsMissing') };
  } catch {
    return { id: 'telemetry', title, status: 'warn', detail: cliText('cli.cannotReadPackageJson') };
  }
};

const checkDisk: Check = (ctx) => {
  const title = 'Free disk space';
  const target = fs.existsSync(ctx.paths.dataDir) ? ctx.paths.dataDir : ctx.paths.root;
  const free = ctx.freeBytes(target);
  if (free === null) return { id: 'disk', title, status: 'skip', detail: cliText('cli.cannotReadFreeSpace') };
  const gib = free / 1024 ** 3;
  const detail = `${gib.toFixed(1)} GiB free`;
  if (gib < 1) return { id: 'disk', title, status: 'fail', detail: cliText('cli.theDatabaseAndLogsNeed', { detail: String(detail) }) };
  if (gib < 5) return { id: 'disk', title, status: 'warn', detail: cliText('cli.localModelsNeedSeveralGib', { detail: String(detail) }) };
  return { id: 'disk', title, status: 'ok', detail };
};

export const CHECKS: ReadonlyArray<Check> = [
  checkNode, checkDeps, checkDataDir, checkSecretsComplete, checkSecretsFile, checkEnvFiles, checkInstanceJson,
  checkDbIntegrity, checkMigrations, checkPasswords, checkHost, checkPorts, checkOllama, checkTelemetry, checkDisk,
];

export async function runDoctor(ctx: DoctorContext): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  for (const check of CHECKS) {
    try {
      results.push(await check(ctx));
    } catch (err: any) {
      results.push({ id: check.name || 'check', title: check.name || 'check', status: 'fail', detail: cliText('cli.checkCrashed', { error: String(err?.message ?? err) }) });
    }
  }
  return results;
}
