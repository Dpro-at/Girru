import {createUnprotectedReadStream,assertNoRawProtectedMemoryCopy,assertMemoryFilesystemAccess} from '../memory/encryption/protected-filesystem.js';
/**
 * Automatic backup (BACKUP-01, board Backup1). Like a cron job: every day at 03:00
 * (or as soon as the computer is awake after that) and before every update, Girru
 * copies the whole data folder to a folder outside it that only the owner can open.
 *
 *  - SQLite stores are copied with SQLite's own online backup (Girru keeps running),
 *    checked with `PRAGMA integrity_check`, then gzip'd. Other files are copied; a
 *    file that did not change since the last backup is a hard link to it.
 *  - The memory and uploads folders that live outside the data root (legacy layout)
 *    are part of it; `.env` and `secrets.env` are kept for a new computer but a
 *    restore never puts them back (they are configuration, not data).
 *  - Keeps the last 14 days and the last 4 Sundays; before-update and before-restore
 *    backups 30 days; the newest always.
 *  - Restore is a restart: a marker in the data folder, read on the next start
 *    (config/load-env.ts) before any store opens. Girru backs up first, so a restore
 *    can be undone by restoring that backup.
 *
 * SQLite only: on PostgreSQL the database is backed up with pg_dump outside the app.
 *
 * STORE-MAP-01 P9 (D10, S8, PRIV4; GIRRU_STORE_P9):
 *  - every new backup is restored for real into a scratch folder before it is
 *    signed: the copy of the main database is unpacked, opened, checked
 *    (integrity_check) and its tables and memories counted against the
 *    numbers read at backup time (`restoreTest` in the manifest);
 *  - the forget ledger (memory/forget-ledger.ts) is carried by every backup,
 *    but a restore keeps the current ledger and adds the backup's lines, then
 *    the next start forgets every ledger line again; its key, like the
 *    backups' signing key, is never in a backup;
 *  - on PostgreSQL the status says whether a recent pg_dump file is in the
 *    backups folder (pgDumpStatus).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createGzip, createGunzip } from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import Database from 'better-sqlite3';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { CARRIED_FILE_NAME, SEALED_FILE_NAME, openSecrets } from '../config/secrets-sealed.js';
import { parseSecretsFile } from '../config/secrets-bootstrap.js';
import { sealFile, openFile, isSealedFile, type FileSealKey } from '../security/qsl/file-seal.js';
import { seal as sealText, open as openText, SealingKey } from '../security/qsl/envelope.js';
import { canonicalJson } from '../security/qsl/algorithms.js';
import { currentBackupKey, kidOf, noteRecoveryTry, normalizeRecoveryCode, openWithRecoveryCode, parseRecoveryWrap, readRecoveryWrap, recoveryWaitUntil, RecoveryError, RECOVERY_FILE, TRIES_FILE, type RecoveryWrap } from './backup-recovery.js';
import { thisComputerLabel } from '../accounts/this-computer.js';
import { dataRoot, dataPathOr, mainDatabasePath, realish, defaultBackupsFolder, backupsFolder, setSavedBackupsFolder } from '../config/data-root.js';
import { storeP9Enabled } from './store-p9.js';
import { LEDGER_FILE, LEDGER_KEY_FILE, REPLAY_MARKER, mergeLedgerAfterRestore, readLedger } from '../memory/forget-ledger.js';

export type BackupKind = 'daily' | 'manual' | 'before-update' | 'before-restore';
export const BACKUP_KINDS: readonly BackupKind[] = ['daily', 'manual', 'before-update', 'before-restore'];
export const DAILY_AT = '03:00';
export const KEEP_DAYS = 14;
export const KEEP_SUNDAYS = 4;
export const KEEP_UPDATE_DAYS = 30;
/** "Keep for" (board D4): the owner's choice of day window; presets 3/7/14 or a custom number. */
export const KEEP_DAYS_PRESETS: readonly number[] = [3, 7, 14];
/** Never fewer than this many days, and never fewer than this many of the newest backups (never "last only"). */
export const KEEP_DAYS_MIN = 3;
export const KEEP_DAYS_MAX = 3650;
export const KEEP_MIN_COUNT = 3;

const ID = /^\d{8}-\d{6}-(daily|manual|before-update|before-restore)$/;
const MANIFEST = 'manifest.json';
const STATE_FILE = 'backups-state.json';
export const RESTORE_MARKER = 'restore-pending.json';
/** QSL-01 Q5: a version 2 backup is opened here when the restore is asked for; the next start moves it in. */
export const RESTORE_STAGING = 'restore-staging';
/** Top-level names in the data root that are never part of a backup. */
const KEY_FILE = 'backups.key';
/** SYNC-BACKUP-01: each computer's own sync state; never saved, so a sync never brings another computer's. */
export const SYNC_STATE_FILE = 'backup-sync-state.json';
/** SB2: keys carried from the owner's first computer, waiting for the restore that brings its data (never in a backup). */
export const JOIN_FILE = 'sync-join-pending.json';
/** SB2: this computer's own Dpro account link, noted at a join and given back to the restored link after the restart (accounts/joined-principal.ts). */
export const JOINED_PRINCIPAL_FILE = 'sync-join-principal.json';
/** The data keys a computer hands to the owner's new computer; the sign-in secret (JWT_SECRET) stays per computer. */
export const CARRIED_SECRETS = ['MASTER_ENCRYPTION_KEY', 'ENCRYPTION_KEY', 'WORKFLOW_SECRET'] as const;
/** QSL-01 Q5: carried when present (an older computer has none), so both computers open the same backups. */
export const CARRIED_OPTIONAL = ['BACKUP_ENCRYPTION_KEY'] as const;
const carriedValue = (v: unknown): v is string => typeof v === 'string' && v.length >= 32 && v.length <= 512 && /^[\x21-\x7e]+$/.test(v);
const SKIP_TOP = new Set([TRIES_FILE, JOINED_PRINCIPAL_FILE, 'backups', 'logs', 'tmp', 'run', 'home', 'browser', 'python', 'node_modules', STATE_FILE, RESTORE_MARKER, KEY_FILE, SYNC_STATE_FILE, JOIN_FILE, 'secrets.before-join.env', CARRIED_FILE_NAME, 'secrets.before-join.sealed', RESTORE_STAGING, SEALED_FILE_NAME, 'secrets.env', LEDGER_KEY_FILE, REPLAY_MARKER]);
/** The SQLite stores Girru itself writes (relative to the data root). Every other file, uploads included, is copied byte for byte. */
const STORES = ['audit/audit.db', 'encryption/keys.db', 'encryption/credentials.db', 'multi-agent/orchestrator.db', 'webhooks/webhooks.db', 'memory/memory.db'];
/** Saved, but a restore leaves the current ones (configuration and identity). */
const KEEP_ON_RESTORE = new Set([RECOVERY_FILE, TRIES_FILE, 'secrets.env', SEALED_FILE_NAME, CARRIED_FILE_NAME, 'secrets.before-join.sealed', 'instance.json', '.env', LEDGER_FILE]);
const CLOUD = /(Library\/Mobile Documents|iCloud|Dropbox|Google Drive|OneDrive|CloudStorage|Box Sync)/i;

type Root = 'data' | 'database' | 'memory' | 'uploads' | 'config';
interface Entry { root: Root; path: string; type: 'sqlite' | 'file'; size: number; mtimeMs: number; stored: number; sha256?: string; check?: 'ok' | 'failed' }
/** P9 (D10): the result of the real restore of the main database into a scratch folder. */
export interface RestoreTest { ok: boolean; at: string; tables: number; memories: number; error?: string }
/** QSL-01 Q5: version 2 backups store every file encrypted with the backup key (security/qsl/file-seal.ts). */
export interface BackupCrypto { kid: string; recovery: RecoveryWrap | null; keys: string }
export interface Manifest { version: 1 | 2; id: string; kind: BackupKind; at: string; checked: boolean; entries: Entry[]; restoreTest?: RestoreTest; mac?: string; crypto?: BackupCrypto; origin?: { computer: string } }
export interface BackupInfo { id: string; kind: BackupKind; at: string; checked: boolean; size: number; parts: { data: boolean; audit: boolean; keys: boolean }; keepUntil: string | null; restoreTested?: boolean | null; madeOn?: string | null; needsCode?: boolean; sealed?: boolean }

export class BackupError extends Error { constructor(readonly status: number, readonly code: string, message: string) { super(message); } }

// --- where -------------------------------------------------------------------

const inside = (child: string, parent: string) => { const r = path.relative(parent, child); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };
function readJson<T>(file: string): T | null { try { return JSON.parse(fs.readFileSync(file, 'utf8')) as T; } catch { return null; } }
function writePrivate(file: string, data: unknown) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, file);
}

export { defaultBackupsFolder, backupsFolder };
/** One sub-folder per workspace, so a test copy and the real data never mix. */
export function workspaceName(): string {
  const id = readJson<{ id?: unknown }>(path.join(dataRoot(), 'instance.json'))?.id;
  // The data folder's own path is part of the name: a copy of the same workspace (a test copy) never shares its backups.
  const where = createHash('sha256').update(realish(dataRoot())).digest('hex').slice(0, 6);
  return `workspace-${typeof id === 'string' && /^[0-9a-f-]{8,}$/i.test(id) ? id.slice(0, 8) : 'local'}-${where}`;
}
export function workspaceBackupsDir(folder = backupsFolder()): string { return path.join(folder, workspaceName()); }
export const isCloudFolder = (folder: string) => CLOUD.test(folder);

/** Where the backups go: absolute, outside every data folder, created owner-only. */
const FOLDER_KEY = 'backups.folder';
const APP_SETTINGS_SQL = 'CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL)';
/** On start: the owner's folder from the database. Before the database opens (a restore), read it read-only. */
export async function loadBackupsFolder(): Promise<void> {
  const { q } = await import('../repositories/sql-steps.js');
  const row = await q.one<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', FOLDER_KEY).catch(() => null);
  setSavedBackupsFolder(row?.value ?? null);
}
function loadBackupsFolderOffline(): void {
  try {
    const db = new Database(mainDatabasePath(), { readonly: true, fileMustExist: true });
    try { setSavedBackupsFolder((db.prepare('SELECT value FROM app_settings WHERE key = ?').get(FOLDER_KEY) as { value?: string } | undefined)?.value ?? null); } finally { db.close(); }
  } catch { setSavedBackupsFolder(null); }
}

export async function setBackupsFolder(input: unknown): Promise<{ folder: string; cloud: boolean }> {
  if (typeof input !== 'string' || !input.trim() || input.length > 1024) throw new BackupError(400, 'invalid_folder', 'Choose a folder');
  const raw = input.trim().replace(/^~(?=$|\/)/, os.homedir());
  if (!path.isAbsolute(raw)) throw new BackupError(400, 'invalid_folder', 'The folder must be a full path');
  // Only in your home folder or on an external drive, on the canonical path (a link cannot point elsewhere).
  const folder = path.resolve(realish(path.resolve(raw)));
  const home = path.resolve(realish(os.homedir())) + path.sep;
  const drives = process.platform === 'darwin' ? '/Volumes/' : process.platform === 'linux' ? '/media/' : home;
  if (!folder.startsWith(home) && !folder.startsWith(drives) && !(process.platform === 'linux' && folder.startsWith('/mnt/'))) throw new BackupError(400, 'invalid_folder', 'Choose a folder in your home folder or on an external drive');
  for (const d of dataFolders()) if (inside(folder, realish(d)) || inside(realish(d), folder)) throw new BackupError(400, 'invalid_folder', 'Backups must be kept outside the data folder');
  const { q } = await import('../repositories/sql-steps.js');
  await q.run(APP_SETTINGS_SQL);
  await q.run('INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at', FOLDER_KEY, folder, Date.now());
  // Read back from the database: every path the backups use comes from the saved setting, not the request.
  await loadBackupsFolder();
  const saved = backupsFolder();
  try { fs.mkdirSync(saved, { recursive: true, mode: 0o700 }); } catch {
    await q.run('DELETE FROM app_settings WHERE key = ?', FOLDER_KEY);
    await loadBackupsFolder();
    throw new BackupError(400, 'invalid_folder', 'That folder cannot be made');
  }
  return { folder: saved, cloud: isCloudFolder(saved) };
}

/** "Keep for" (board D4): the day window the owner chose, cached like the folder so retention can read it synchronously. */
const KEEP_DAYS_KEY = 'backups.keep_days';
let keepDaysCache: number | null = null;
/** A whole number of days within the allowed range, or null for "not a valid choice". */
export function cleanKeepDays(input: unknown): number | null {
  const n = typeof input === 'number' ? input : typeof input === 'string' ? Number(input) : NaN;
  if (!Number.isInteger(n) || n < KEEP_DAYS_MIN || n > KEEP_DAYS_MAX) return null;
  return n;
}
/** The active day window: the owner's choice, else the 14-day default. */
export function backupKeepDays(): number { return keepDaysCache ?? KEEP_DAYS; }
/** On start: the owner's "keep for" choice from the database (same app_settings table as the folder). */
export async function loadBackupKeepDays(): Promise<void> {
  const { q } = await import('../repositories/sql-steps.js');
  const row = await q.one<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', KEEP_DAYS_KEY).catch(() => null);
  keepDaysCache = row ? cleanKeepDays(row.value) : null;
}
export async function setBackupKeepDays(input: unknown): Promise<{ keepDays: number }> {
  const days = cleanKeepDays(input);
  if (days === null) throw new BackupError(400, 'invalid_keep_days', `Keep backups for between ${KEEP_DAYS_MIN} and ${KEEP_DAYS_MAX} days`);
  const { q } = await import('../repositories/sql-steps.js');
  await q.run(APP_SETTINGS_SQL);
  await q.run('INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at', KEEP_DAYS_KEY, String(days), Date.now());
  await loadBackupKeepDays();
  // Apply the new window right away so the owner sees the effect without waiting for 03:00.
  prune();
  return { keepDays: backupKeepDays() };
}

function auditPath() { return path.resolve(process.env.AUDIT_DB_PATH || dataPathOr('./.data/audit/audit.db', 'audit', 'audit.db')); }
function memoryDir() { return path.resolve(dataPathOr('../../.data/memory', 'memory')); }
function uploadsDir() { return path.resolve(process.env.UPLOADS_DIR || dataPathOr('../../.data/uploads', 'uploads')); }
function dataFolders(): string[] { return [path.resolve(dataRoot()), memoryDir(), uploadsDir()]; }
/** Each root's folder; memory and uploads only when they sit outside the data root. */
function roots(): Partial<Record<Root, string>> {
  const data = path.resolve(dataRoot());
  const out: Partial<Record<Root, string>> = { data, config: process.cwd() };
  const main = path.resolve(mainDatabasePath());
  if (!inside(main, data)) out.database = path.dirname(main);
  if (!inside(memoryDir(), data)) out.memory = memoryDir();
  if (!inside(uploadsDir(), data)) out.uploads = uploadsDir();
  return out;
}

// --- list and retention --------------------------------------------------------

const pad = (n: number) => String(n).padStart(2, '0');
export const backupId = (at: Date, kind: BackupKind) => `${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}-${pad(at.getHours())}${pad(at.getMinutes())}${pad(at.getSeconds())}-${kind}`;
const localDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/**
 * Ids that retention removes (newest first input or not). Pure, for the tests.
 * `keepDays` is the owner's "keep for" window (board D4); whatever it is, at
 * least the newest KEEP_MIN_COUNT backups always stay (never "last only").
 */
export function expiredBackups(list: Array<{ id: string; at: string; kind: BackupKind }>, now: Date, keepDays: number = KEEP_DAYS): string[] {
  const sorted = [...list].sort((a, b) => b.at.localeCompare(a.at));
  const keep = new Set<string>(sorted.slice(0, KEEP_MIN_COUNT).map((b) => b.id));
  const day = 86_400_000;
  const sundays: string[] = [];
  for (const b of sorted) {
    const age = now.getTime() - new Date(b.at).getTime();
    if (b.kind === 'before-update' || b.kind === 'before-restore') { if (age <= KEEP_UPDATE_DAYS * day) keep.add(b.id); continue; }
    if (age <= keepDays * day) { keep.add(b.id); continue; }
    const d = new Date(b.at);
    if (d.getDay() === 0 && !sundays.includes(localDay(d)) && sundays.length < KEEP_SUNDAYS) { sundays.push(localDay(d)); keep.add(b.id); }
  }
  return sorted.filter((b) => !keep.has(b.id)).map((b) => b.id);
}
function keepUntil(b: { id: string; at: string; kind: BackupKind }, all: Array<{ id: string; at: string; kind: BackupKind }>, keepDays: number = KEEP_DAYS): string | null {
  const isDaily = b.kind !== 'before-update' && b.kind !== 'before-restore';
  const days = isDaily ? keepDays : KEEP_UPDATE_DAYS;
  const plain = new Date(new Date(b.at).getTime() + days * 86_400_000);
  // A kept Sunday stays longer than its day window: until four newer Sundays exist.
  if (isDaily && new Date(b.at).getDay() === 0) {
    const later = new Set(all.filter((x) => x.at > b.at && new Date(x.at).getDay() === 0 && x.kind !== 'before-update' && x.kind !== 'before-restore').map((x) => localDay(new Date(x.at))));
    if (later.size < KEEP_SUNDAYS) return null;
  }
  return plain.toISOString();
}

function readManifest(dir: string): Manifest | null {
  const m = readJson<Manifest>(path.join(dir, MANIFEST));
  return m && (m.version === 1 || (m.version === 2 && !!m.crypto && typeof m.crypto.kid === 'string' && typeof m.crypto.keys === 'string')) && typeof m.id === 'string' && ID.test(m.id) && Array.isArray(m.entries) ? m : null;
}
function manifests(): Manifest[] {
  const dir = workspaceBackupsDir();
  let names: string[] = [];
  try { names = fs.readdirSync(dir); } catch { return []; }
  return names.filter((n) => ID.test(n)).map((n) => readManifest(path.join(dir, n))).filter((m): m is Manifest => !!m && ID.test(m.id)).sort((a, b) => b.at.localeCompare(a.at));
}
/** RC1/RC3: the name of the computer that made a backup (newer backups carry it). */
const madeOn = (m: Manifest): string | null => typeof m.origin?.computer === 'string' && /^[^\u0000-\u001f]{1,80}$/.test(m.origin.computer) ? m.origin.computer : null;
/** RC3: a backup sealed with another backup key opens here only with the recovery code. */
function needsCode(m: Manifest): boolean {
  if (m.version !== 2) return false;
  try { return currentBackupKey().kid !== m.crypto!.kid; } catch { return true; }
}
const isAudit = (e: Entry) => e.root === 'data' && path.join(path.resolve(dataRoot()), e.path) === auditPath();
const isMain = (e: Entry) => (e.root === 'data' && path.join(path.resolve(dataRoot()), e.path) === path.resolve(mainDatabasePath())) || (e.root === 'database' && e.path === path.basename(mainDatabasePath()));
const info = (m: Manifest, all: Manifest[], keepDays: number = backupKeepDays()): BackupInfo => ({
  id: m.id, kind: m.kind, at: m.at, checked: m.checked, size: m.entries.reduce((s, e) => s + (e.stored || 0), 0),
  parts: { data: m.entries.some((e) => isMain(e) && e.check === 'ok'), audit: m.entries.some((e) => isAudit(e) && e.check === 'ok'), keys: m.entries.some((e) => e.root === 'data' && e.path.startsWith('encryption' + path.sep) && (e.type === 'file' || e.check === 'ok')) },
  keepUntil: keepUntil(m, all, keepDays),
  madeOn: madeOn(m), needsCode: needsCode(m), sealed: m.version === 2,
  ...(m.restoreTest ? { restoreTested: m.restoreTest.ok } : storeP9Enabled() ? { restoreTested: null } : {}),
});

interface State { lastAttemptAt?: string; lastOkAt?: string; lastError?: string | null; lastErrorAt?: string | null; lastRestore?: { id: string; at: string; ok: boolean; error?: string } }
const stateFile = () => path.join(dataRoot(), STATE_FILE);
const readState = (): State => readJson<State>(stateFile()) ?? {};
function patchState(p: Partial<State>) { try { writePrivate(stateFile(), { ...readState(), ...p }); } catch { /* the backup itself matters more */ } }

/** When the next daily backup runs: today 03:00 if not done since, else tomorrow 03:00. */
export function nextDaily(now: Date, lastOkAt: string | null): Date {
  const [h, m] = DAILY_AT.split(':').map(Number);
  const slot = new Date(now); slot.setHours(h, m, 0, 0);
  if (now < slot) slot.setDate(slot.getDate() - 1);
  if (!lastOkAt || new Date(lastOkAt) < slot) return now;
  const next = new Date(slot); next.setDate(next.getDate() + 1);
  return next;
}

export function backupStatus(now: Date = new Date()) {
  const all = manifests();
  const state = readState();
  const folder = backupsFolder();
  return {
    available: true,
    folder, cloud: isCloudFolder(folder), defaultFolder: defaultBackupsFolder(),
    runsAt: DAILY_AT, keeps: { days: backupKeepDays(), sundays: KEEP_SUNDAYS, beforeUpdateDays: KEEP_UPDATE_DAYS, min: KEEP_DAYS_MIN, max: KEEP_DAYS_MAX, presets: KEEP_DAYS_PRESETS },
    running: !!running,
    last: all[0] ? info(all[0], all) : null,
    next: nextDaily(now, all[0]?.at ?? null).toISOString(),
    lastError: state.lastError && (!state.lastOkAt || (state.lastErrorAt ?? '') > state.lastOkAt) ? { message: state.lastError, at: state.lastErrorAt } : null,
    lastRestore: state.lastRestore ?? null,
    backups: all.map((m) => info(m, all)),
  };
}
export function getBackup(id: string): BackupInfo & { dir: string } {
  if (!ID.test(id)) throw new BackupError(404, 'not_found', 'Backup not found');
  const all = manifests();
  const m = all.find((x) => x.id === id);
  if (!m) throw new BackupError(404, 'not_found', 'Backup not found');
  // The folder name comes from the backup found on disk, never from the request.
  return { ...info(m, all), dir: path.join(workspaceBackupsDir(), m.id) };
}

// --- making one --------------------------------------------------------------------

/** A store of Girru's own: the main database or one on the fixed list, and a real SQLite file. */
function isStore(rootKind: Root, rel: string, src: string): boolean {
  if (rootKind === 'database') return isSqlite(src);
  if (rootKind !== 'data') return false;
  const p = rel.split(path.sep).join('/');
  const known = path.join(path.resolve(dataRoot()), rel) === path.resolve(mainDatabasePath()) || path.join(path.resolve(dataRoot()), rel) === auditPath() || STORES.includes(p);
  return known && isSqlite(src);
}

// --- manifest signature: an HMAC with a key that stays in the data folder, and each stored file's SHA-256 ---
/** Signs a list with this workspace's backup signing key (a brought backup, an opened one, tests). */
export function signManifest(m: Manifest): void { m.mac = macOf(m, backupKey(true)!); }
function backupKey(create: boolean): Buffer | null {
  const file = path.join(dataRoot(), KEY_FILE);
  try { const k = fs.readFileSync(file); if (k.length === 32) return k; } catch { /* none yet */ }
  if (!create) return null;
  const k = randomBytes(32);
  fs.writeFileSync(file, k, { mode: 0o600, flag: 'wx' });
  return k;
}
const macOf = (m: Manifest, key: Buffer) => { const { mac: _mac, ...rest } = m; return createHmac('sha256', key).update(JSON.stringify(rest)).digest('hex'); };
function signed(m: Manifest): boolean {
  const key = backupKey(false);
  if (!key || typeof m.mac !== 'string' || !/^[0-9a-f]{64}$/.test(m.mac)) return false;
  return timingSafeEqual(Buffer.from(m.mac, 'hex'), Buffer.from(macOf(m, key), 'hex'));
}
async function sha256(file: string): Promise<string> {
  const h = createHash('sha256');
  assertMemoryFilesystemAccess(file);
  await pipeline(createUnprotectedReadStream(file), h);
  return h.digest('hex');
}
/** Before a restore: the signature, and every stored file a plain file with its recorded hash. */
async function verified(dir: string, m: Manifest): Promise<string | null> {
  if (!signed(m)) return 'The backup is not signed by this workspace';
  return partsBad(dir, m);
}
async function partsBad(dir: string, m: Manifest): Promise<string | null> {
  for (const e of m.entries) {
    if (typeof e.sha256 !== 'string') return 'A part of the backup has no checksum';
    const f = path.join(dir, e.root, e.path);
    const st = fs.lstatSync(f, { throwIfNoEntry: false });
    // No links, not even in a parent folder: the real path must stay inside the backup.
    if (!st || !st.isFile() || !inside(f, dir) || !inside(realish(f), realish(dir))) return 'A part of the backup is missing';
    if ((await sha256(f)) !== e.sha256) return 'A part of the backup was changed';
  }
  return null;
}
/** Copy one stored file into the data folder and check exactly those bytes; the restore uses only that copy. */
async function checkedCopy(stored: string, e: Entry, near: string): Promise<string> {
  const st = fs.lstatSync(stored);
  if (!st.isFile()) throw new Error('A part of the backup is not a file');
  const copy = near + '.restoring-src';
  fs.copyFileSync(stored, copy);
  fs.chmodSync(copy, 0o600);
  if ((await sha256(copy)) !== e.sha256) { fs.rmSync(copy, { force: true }); throw new Error('A part of the backup was changed'); }
  return copy;
}

const isSqlite = (file: string) => {
  try { const fd = fs.openSync(file, 'r'); const b = Buffer.alloc(16); fs.readSync(fd, b, 0, 16, 0); fs.closeSync(fd); return b.toString('latin1') === 'SQLite format 3\0'; } catch { return false; }
};
const SIDE = /-(wal|shm|journal)$|\.tmp$|\.restoring(-src)?$/;
/** Every file to save in a root: regular files only, no symlinks, no SQLite side files. */
function walk(root: string, rootKind: Root): Array<{ rel: string; st: fs.Stats }> {
  if (rootKind === 'config' || rootKind === 'database') return (rootKind === 'config' ? ['.env'] : [path.basename(mainDatabasePath())]).map((rel) => ({ rel, st: fs.lstatSync(path.join(root, rel), { throwIfNoEntry: false }) })).filter((x): x is { rel: string; st: fs.Stats } => !!x.st && x.st.isFile());
  const out: Array<{ rel: string; st: fs.Stats }> = [];
  const visit = (rel: string) => {
    let names: string[] = [];
    try { names = fs.readdirSync(path.join(root, rel)); } catch { return; }
    for (const name of names) {
      const r = rel ? path.join(rel, name) : name;
      if (!rel && rootKind === 'data' && SKIP_TOP.has(name)) continue;
      if (name === 'node_modules' || SIDE.test(name)) continue;
      const st = fs.lstatSync(path.join(root, r));
      if (st.isDirectory()) visit(r);
      else if (st.isFile()) out.push({ rel: r, st });
    }
  };
  visit('');
  return out;
}

/** Tables and memories in an open SQLite copy (what the restore test compares). */
function countsOf(db: Database.Database): { tables: number; memories: number } {
  const tables = (db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table'").get() as { n: number }).n;
  let memories = 0;
  try { memories = (db.prepare('SELECT COUNT(*) AS n FROM memories').get() as { n: number }).n; } catch { /* no memories table */ }
  return { tables, memories };
}

async function sqliteCopy(src: string, dest: string, counts?: { tables: number; memories: number }): Promise<'ok' | 'failed'> {
  const tmp = dest + '.tmp';
  if (src === path.resolve(mainDatabasePath())) {
    const { getDatabase } = await import('../db/index.js');
    await getDatabase().backup(tmp);
  } else {
    const db = new Database(src, { readonly: true, fileMustExist: true });
    try { await db.backup(tmp); } finally { db.close(); }
  }
  let check: 'ok' | 'failed' = 'failed';
  // The copy keeps the source's journal mode; a plain file needs no -wal/-shm to open later.
  const copy = new Database(tmp, { fileMustExist: true });
  try {
    copy.pragma('journal_mode = DELETE');
    check = (copy.pragma('integrity_check', { simple: true }) as string) === 'ok' ? 'ok' : 'failed';
    if (counts) Object.assign(counts, countsOf(copy));
  } finally { copy.close(); }
  await pipeline(fs.createReadStream(tmp), createGzip({ level: 6 }), fs.createWriteStream(dest, { mode: 0o600 }));
  fs.rmSync(tmp, { force: true });
  return check;
}

/**
 * P9 (D10): restore the stored main database for real into a scratch folder
 * (owner-only, removed after): unpack, check its hash, open it, run
 * integrity_check and compare its tables and memories with the numbers read
 * when the backup was made. Nothing in the data folder is touched.
 */
export async function restoreTest(dir: string, main: Entry, expected: { tables: number; memories: number } | null, key?: FileSealKey): Promise<RestoreTest> {
  assertNoRawProtectedMemoryCopy();
  const at = new Date().toISOString();
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'girru-restore-test-'));
  try {
    fs.chmodSync(scratch, 0o700);
    const stored = path.join(dir, main.root, main.path);
    if (typeof main.sha256 !== 'string' || (await sha256(stored)) !== main.sha256) return { ok: false, at, tables: 0, memories: 0, error: 'The stored copy does not match its checksum' };
    const file = path.join(scratch, 'restored.db');
    let source = stored;
    if (!key && isSealedFile(stored)) key = currentBackupKey();
    if (key) { source = path.join(scratch, 'opened'); openFile(() => key, stored, source, entryLabel(main.root, main.path)); }
    if (main.type === 'sqlite') await gunzipTo(source, file);
    else fs.copyFileSync(source, file);
    const db = new Database(file, { readonly: true, fileMustExist: true });
    try {
      if ((db.pragma('integrity_check', { simple: true }) as string) !== 'ok') return { ok: false, at, tables: 0, memories: 0, error: 'The restored copy did not pass its integrity check' };
      const got = countsOf(db);
      if (expected && (got.tables !== expected.tables || got.memories !== expected.memories)) {
        return { ok: false, at, ...got, error: 'The restored copy does not hold what was saved' };
      }
      return { ok: true, at, ...got };
    } finally { db.close(); }
  } catch (err) {
    return { ok: false, at, tables: 0, memories: 0, error: err instanceof Error ? err.message.slice(0, 200) : 'The restore test failed' };
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

/**
 * P9 (OPS5): on PostgreSQL the app does not back up the database; this says
 * whether a pg_dump file (.dump, .sql, .sql.gz, .backup) newer than
 * `maxHours` is in the backups folder.
 */
export function pgDumpStatus(now: Date = new Date(), maxHours = 26): { folder: string; newestAt: string | null; ageHours: number | null; fresh: boolean } {
  const folder = backupsFolder();
  let newest = 0;
  const visit = (d: string, depth: number) => {
    let names: string[] = [];
    try { names = fs.readdirSync(d); } catch { return; }
    for (const n of names) {
      const f = path.join(d, n);
      const st = fs.lstatSync(f, { throwIfNoEntry: false });
      if (!st) continue;
      if (st.isDirectory() && depth < 2) visit(f, depth + 1);
      else if (st.isFile() && /\.(dump|sql|sql\.gz|backup)$/i.test(n) && st.size > 0) newest = Math.max(newest, st.mtimeMs);
    }
  };
  visit(folder, 0);
  const ageHours = newest ? +((now.getTime() - newest) / 3_600_000).toFixed(1) : null;
  return { folder, newestAt: newest ? new Date(newest).toISOString() : null, ageHours, fresh: ageHours !== null && ageHours <= maxHours };
}

let running: Promise<BackupInfo> | null = null;

/** Make one backup now. One at a time: a second call waits for the running one. */
export function backUpNow(kind: BackupKind = 'manual', now: Date = new Date()): Promise<BackupInfo> {
  assertNoRawProtectedMemoryCopy();
  if (!BACKUP_KINDS.includes(kind)) return Promise.reject(new BackupError(400, 'invalid_kind', 'Unknown backup kind'));
  if (running) return running;
  running = make(kind, now).finally(() => { running = null; });
  return running;
}

async function make(kind: BackupKind, now: Date): Promise<BackupInfo> {
  const { dbDriver } = await import('../db/pg/config.js');
  if (dbDriver() === 'postgres') throw new BackupError(501, 'not_supported_on_postgres', 'On PostgreSQL, back up the database with pg_dump outside the app');
  patchState({ lastAttemptAt: new Date().toISOString() });
  const base = workspaceBackupsDir();
  // Two backups in the same second: the second takes the next free second.
  let id = backupId(now, kind);
  for (let i = 1; i < 60 && fs.existsSync(path.join(base, id)); i++) id = backupId(new Date(now.getTime() + i * 1000), kind);
  const dir = path.join(base, id);
  try {
    fs.mkdirSync(path.dirname(base), { recursive: true, mode: 0o700 });
    fs.mkdirSync(base, { recursive: true, mode: 0o700 });
    fs.chmodSync(base, 0o700);
    if (fs.existsSync(dir)) throw new BackupError(409, 'exists', 'A backup was just made');
    fs.mkdirSync(dir, { mode: 0o700 });
    // Unchanged files link to the last backup only when that backup is signed by this workspace.
    const previous = manifests().find((m) => signed(m) && m.version === 2 && m.crypto?.kid === currentBackupKey().kid);
    const prevDir = previous ? path.join(base, previous.id) : null;
    const prev = new Map(previous?.entries.map((e) => [`${e.root}:${e.path}`, e]) ?? []);
    const entries: Entry[] = [];
    const bek = currentBackupKey();
    // Plain intermediate copies (a database snapshot before it is sealed) stay in a private scratch
    // folder inside the data folder, never in the backups folder (which may be a synced cloud folder).
    const tmpRoot = path.join(dataRoot(), 'tmp');
    fs.mkdirSync(tmpRoot, { recursive: true, mode: 0o700 });
    const scratch = fs.mkdtempSync(path.join(tmpRoot, 'backup-'));
    fs.chmodSync(scratch, 0o700);
    let n = 0;
    let mainCounts: { tables: number; memories: number } | null = null;
    try {
    for (const [rootKind, root] of Object.entries(roots()) as Array<[Root, string]>) {
      for (const { rel, st } of walk(root, rootKind)) {
        const src = path.join(root, rel);
        const dest = path.join(dir, rootKind, rel);
        fs.mkdirSync(path.dirname(dest), { recursive: true, mode: 0o700 });
        if (isStore(rootKind, rel, src)) {
          let check: 'ok' | 'failed' = 'failed';
          const counts = isMain({ root: rootKind, path: rel } as Entry) ? (mainCounts = { tables: 0, memories: 0 }) : undefined;
          const plain = path.join(scratch, `s${++n}`);
          try {
            try { check = await sqliteCopy(src, plain, counts); } catch (err) {
              // The main database must be in every backup; another store that cannot be read is noted, not fatal.
              if (isMain({ root: rootKind, path: rel } as Entry)) throw err;
              fs.rmSync(plain, { force: true }); fs.rmSync(plain + '.tmp', { force: true });
              fs.copyFileSync(src, plain); fs.chmodSync(plain, 0o600);
            }
            sealFile(bek, plain, dest, entryLabel(rootKind, rel));
          } finally { fs.rmSync(plain, { force: true }); fs.rmSync(plain + '.tmp', { force: true }); }
          entries.push({ root: rootKind, path: rel, type: 'sqlite', size: st.size, mtimeMs: st.mtimeMs, stored: fs.statSync(dest).size, sha256: await sha256(dest), check });
          continue;
        }
        const old = prev.get(`${rootKind}:${rel}`);
        let linked = false;
        if (old && prevDir && old.type === 'file' && old.size === st.size && old.mtimeMs === st.mtimeMs) {
          try {
            fs.linkSync(path.join(prevDir, rootKind, rel), dest);
            // The linked bytes must still be the ones the signed backup recorded; otherwise copy from the source.
            linked = !!old.sha256 && fs.lstatSync(dest).isFile() && (await sha256(dest)) === old.sha256;
            if (!linked) fs.rmSync(dest, { force: true });
          } catch { fs.rmSync(dest, { force: true }); }
        }
        if (!linked) sealFile(bek, src, dest, entryLabel(rootKind, rel)); // read once from the source, sealed straight into the backup
        entries.push({ root: rootKind, path: rel, type: 'file', size: st.size, mtimeMs: st.mtimeMs, stored: linked ? 0 : st.size, sha256: await sha256(dest) });
      }
    }
    } finally { fs.rmSync(scratch, { recursive: true, force: true }); }
    if (!entries.some((e) => isMain(e))) throw new BackupError(500, 'no_database', 'The database was not found');
    const wrap = readRecoveryWrap();
    const manifest: Manifest = {
      version: 2, id, kind, at: now.toISOString(), checked: entries.every((e) => e.type === 'file' || e.check === 'ok'), entries,
      crypto: { kid: bek.kid, recovery: wrap && wrap.bekKid === bek.kid ? wrap : null, keys: sealBackupKeys(bek, id, entries) },
      origin: { computer: thisComputerLabel().slice(0, 80) },
    };
    if (storeP9Enabled()) {
      // P9 (D10): a backup counts as checked only when it really restores.
      manifest.restoreTest = await restoreTest(dir, entries.find((e) => isMain(e))!, mainCounts, bek);
      if (!manifest.restoreTest.ok) manifest.checked = false;
    }
    manifest.mac = macOf(manifest, backupKey(true)!);
    writePrivate(path.join(dir, MANIFEST), manifest);
    patchState({ lastOkAt: new Date().toISOString(), ...(manifest.checked ? { lastError: null, lastErrorAt: null } : { lastError: 'A part of the backup did not pass its check', lastErrorAt: new Date().toISOString() }) });
    prune(now);
    const all = manifests();
    return info(all.find((m) => m.id === id) ?? manifest, all);
  } catch (err) {
    if (!(err instanceof BackupError && err.code === 'exists')) fs.rmSync(dir, { recursive: true, force: true });
    patchState({ lastError: err instanceof BackupError ? err.message : 'The backup could not be made', lastErrorAt: new Date().toISOString() });
    throw err;
  }
}

// --- sync (SYNC-BACKUP-01) -------------------------------------------------------------

/**
 * A backup brought from the sync place was made and signed on another of the
 * owner's computers. Its encrypted copy already proved it was sealed with the
 * owner's key; here every part is checked against its recorded hash and the list
 * is signed for this workspace, so the normal restore can use it.
 */
export async function adoptBroughtBackup(id: string): Promise<BackupInfo> {
  if (!ID.test(id)) throw new BackupError(404, 'not_found', 'Backup not found');
  const dir = path.join(workspaceBackupsDir(), id);
  const m = readManifest(dir);
  if (!m || m.id !== id || !BACKUP_KINDS.includes(m.kind) || typeof m.at !== 'string') throw new BackupError(409, 'not_verified', 'The brought backup has no valid list');
  const bad = await partsBad(dir, m);
  if (bad) throw new BackupError(409, 'not_verified', bad);
  signManifest(m);
  writePrivate(path.join(dir, MANIFEST), m);
  const all = manifests();
  return info(all.find((x) => x.id === id) ?? m, all);
}

/** Files a sync never counts as a change: Girru's own backup bookkeeping. */
const NOT_A_CHANGE = /^backup-[a-z-]+\.json$/;
/**
 * A quick fingerprint of what a backup would save (each file's name, size and
 * change time), so sync sends only when something changed. Reads no contents.
 */
export function dataFingerprint(): string {
  const h = createHash('sha256');
  for (const [rootKind, root] of Object.entries(roots()) as Array<[Root, string]>) {
    if (rootKind === 'config') continue;
    const files = walk(root, rootKind).filter((f) => !(rootKind === 'data' && NOT_A_CHANGE.test(f.rel))).sort((a, b) => a.rel.localeCompare(b.rel));
    for (const { rel, st } of files) h.update(`${rootKind}\0${rel.split(path.sep).join('/')}\0${st.size}\0${Math.floor(st.mtimeMs)}\n`);
  }
  return h.digest('hex');
}

/** Retention, plus folders a crashed backup left without a manifest (older than an hour). */
export function prune(now: Date = new Date()): string[] {
  const base = workspaceBackupsDir();
  // A backup brought from another computer is not rotated: it waits for the owner's code (RC4).
  const all = manifests().filter((m) => !needsCode(m));
  const gone = expiredBackups(all, now, backupKeepDays());
  for (const id of gone) fs.rmSync(path.join(base, id), { recursive: true, force: true });
  try {
    for (const n of fs.readdirSync(base)) {
      if (!ID.test(n) || readManifest(path.join(base, n))) continue;
      if (now.getTime() - fs.statSync(path.join(base, n)).mtimeMs > 3_600_000) fs.rmSync(path.join(base, n), { recursive: true, force: true });
    }
  } catch { /* no folder yet */ }
  return gone;
}

/** Delete one backup (the owner, in the app). */
export function deleteBackup(id: string): void {
  const b = getBackup(id);
  fs.rmSync(b.dir, { recursive: true, force: true });
}

// --- the daily job ---------------------------------------------------------------

/** One check (every minute while the background is on): makes the daily backup when it is due. */
export async function runDueBackup(now: Date = new Date()): Promise<boolean> {
  const { dbDriver } = await import('../db/pg/config.js');
  if (dbDriver() === 'postgres' || running) return false;
  const last = manifests()[0]?.at ?? null;
  if (nextDaily(now, last) > now) return false;
  // After a failure, try again once an hour, not every minute.
  const tried = readState().lastAttemptAt;
  if (tried && now.getTime() - new Date(tried).getTime() < 3_600_000 && (!last || tried > last)) return false;
  await backUpNow('daily', now).catch(() => undefined);
  return true;
}

let timer: NodeJS.Timeout | null = null;
export function startDailyBackups(): void {
  if (timer) return;
  timer = setInterval(() => { void runDueBackup().catch(() => false); }, 60_000);
  timer.unref();
  setTimeout(() => { void runDueBackup().catch(() => false); }, 30_000).unref();
}

// --- restore -------------------------------------------------------------------------

/**
 * STORE-MAP-01 P4 (D8): true when backup `id` passed its check, its signed
 * list still verifies, and it holds the data file `rel` (e.g. memory/memory.db)
 * with a passed integrity check. Used before a step deletes that file.
 */
export async function backupHolds(id: string, rel: string): Promise<boolean> {
  const b = getBackup(id);
  if (!b.checked) return false;
  const m = readManifest(b.dir);
  if (!m || m.id !== id || !m.checked || (await verified(b.dir, m))) return false;
  return m.entries.some((e) => e.root === 'data' && e.path.split(/[\\/]/).join('/') === rel && e.check !== 'failed');
}

/** Ask for a restore: back up now, then leave the marker for the next start. The caller restarts. */
/**
 * `backupKeyHex`: a computer that just joined opens the backup with the key its other computer
 * handed over (it becomes this computer's backup key once Girru starts again), not with its own new one.
 */
export async function requestRestore(id: string, opts: { backupKeyHex?: string } = {}): Promise<{ undoId: string }> {
  assertNoRawProtectedMemoryCopy();
  const b = getBackup(id);
  if (!b.checked) throw new BackupError(409, 'not_checked', 'This backup did not pass its check, so it cannot be restored');
  const m = readManifest(b.dir);
  let bek: FileSealKey | null = null;
  if (m?.version === 2) {
    // Asked first (only a hint, nothing is trusted yet): a backup from another computer needs the recovery code.
    try { bek = opts.backupKeyHex ? currentBackupKey({ BACKUP_ENCRYPTION_KEY: opts.backupKeyHex }) : currentBackupKey(); } catch { throw new BackupError(409, 'no_backup_key', 'This computer has no backup key; restore with the recovery code'); }
    if (m.crypto!.kid !== bek.kid) throw new BackupError(409, 'other_backup_key', 'This backup was made with another backup key; restore it with the recovery code');
  }
  const bad = m ? await verified(b.dir, m) : 'The backup is missing';
  if (bad) throw new BackupError(409, 'not_verified', `${bad}, so it cannot be restored`);
  if (bek) {
    openBackupKeys(bek, m!);
    await stageBackup(b.dir, m!, bek);
  }
  const undo = await backUpNow('before-restore');
  writePrivate(path.join(dataRoot(), RESTORE_MARKER), { id: b.id, folder: workspaceBackupsDir(), staged: m!.version === 2, at: new Date().toISOString() });
  return { undoId: undo.id };
}

/**
 * QSL-01 Q5: restore a backup with the owner's recovery code, on this computer or a new one
 * (the backup was copied into this workspace's backups folder, or brought by sync). The code
 * opens the backup key; the sealed key list proves which files belong to the backup; its data
 * keys are applied after the restore, as for a join (settleJoin).
 */
export async function requestRestoreWithRecoveryCode(id: string, code: unknown): Promise<{ undoId: string }> {
  assertNoRawProtectedMemoryCopy();
  if (!ID.test(id)) throw new BackupError(404, 'not_found', 'Backup not found');
  const dir = path.join(workspaceBackupsDir(), id);
  const m = readManifest(dir);
  if (!m || m.id !== id || m.version !== 2 || !m.checked) throw new BackupError(409, 'not_verified', 'This backup cannot be restored with a recovery code');
  const wrap = parseRecoveryWrap(m.crypto!.recovery);
  if (!wrap || wrap.bekKid !== m.crypto!.kid) throw new BackupError(409, 'no_recovery', 'This backup was made before a recovery code existed');
  // RC3 (D2): five wrong codes, then a wait that doubles; kept across restarts.
  if (recoveryWaitUntil() !== null) throw new BackupError(429, 'too_many_tries', 'Too many tries. Try again later.');
  if (!normalizeRecoveryCode(code)) throw new BackupError(400, 'bad_code_format', 'That is not a recovery code. It has 6 groups of 4 letters and numbers.');
  let bek: FileSealKey;
  try { bek = await openWithRecoveryCode(wrap, code); }
  catch (err) {
    noteRecoveryTry(false);
    if (recoveryWaitUntil() !== null) throw new BackupError(429, 'too_many_tries', 'Too many tries. Try again later.');
    throw new BackupError(403, 'bad_code', err instanceof RecoveryError ? err.message : 'The recovery code does not open this backup');
  }
  noteRecoveryTry(true);
  const keys = openBackupKeys(bek, m);
  const bad = await partsBad(dir, m);
  if (bad) throw new BackupError(409, 'not_verified', `${bad}, so it cannot be restored`);
  await stageBackup(dir, m, bek);
  const undo = await backUpNow('before-restore');
  writePrivate(path.join(dataRoot(), JOIN_FILE), { backupId: id, secrets: { ...keys.secrets, BACKUP_ENCRYPTION_KEY: bek.key.toString('hex') } });
  writePrivate(path.join(dataRoot(), RESTORE_MARKER), { id, folder: workspaceBackupsDir(), staged: true, at: new Date().toISOString() });
  return { undoId: undo.id };
}

// --- RC4: bring a backup copied by hand from another computer -----------------------------

export interface FoundBackup { id: string; kind: BackupKind; at: string; madeOn: string | null; usable: boolean }
const FIND_LIMIT = 400;

/** The backup folders inside what the owner picked: that folder itself, its children, or its workspace folders. */
function candidateDirs(folder: string): string[] {
  const out: string[] = [];
  const isDir = (p: string) => fs.lstatSync(p, { throwIfNoEntry: false })?.isDirectory() === true;
  const kids = (p: string) => { try { return fs.readdirSync(p).slice(0, FIND_LIMIT); } catch { return []; } };
  if (fs.lstatSync(path.join(folder, MANIFEST), { throwIfNoEntry: false })?.isFile()) return [folder];
  // The owner picked the drive itself: look in its "Girru Backups" folder too.
  const named = path.join(folder, 'Girru Backups');
  if (isDir(named)) out.push(...candidateDirs(named));
  for (const a of kids(folder)) {
    const pa = path.join(folder, a);
    if (!isDir(pa)) continue;
    if (ID.test(a)) { out.push(pa); continue; }
    for (const b of kids(pa)) if (ID.test(b) && isDir(path.join(pa, b))) out.push(path.join(pa, b));
    if (out.length >= FIND_LIMIT) break;
  }
  return out;
}
/** Where a backup may be brought from: the owner's home, external drives, the temp folder, and drives on Windows
 *  (each as written and as its real path, so /var and /private/var both match on macOS). */
function pickRoots(): string[] {
  const roots = [os.homedir(), os.tmpdir(), '/Volumes', '/media', '/mnt', '/run/media'];
  if (process.platform === 'win32') for (let c = 65; c <= 90; c++) roots.push(`${String.fromCharCode(c)}:\\`);
  const out = new Set<string>();
  for (const r of roots) { out.add(path.resolve(r)); try { out.add(path.resolve(fs.realpathSync(r))); } catch { /* not on this computer */ } }
  return [...out];
}
function cleanFolder(folder: unknown): string {
  if (typeof folder !== 'string' || !folder || folder.length > 4096 || !path.isAbsolute(folder)) throw new BackupError(400, 'invalid_folder', 'Choose a folder');
  const roots = pickRoots();
  // Checked as written first, then again as its real path after links are followed; both must sit under one place.
  const asked = path.resolve(folder);
  for (const r of roots) {
    const base = r.endsWith(path.sep) ? r : r + path.sep;
    if (asked !== r && !asked.startsWith(base)) continue;
    let resolved: string;
    try { resolved = fs.realpathSync(asked); } catch { throw new BackupError(404, 'folder_not_found', 'That folder was not found'); }
    // With a trailing separator, one prefix check covers the place itself and everything under it.
    const real = path.resolve(resolved) + path.sep;
    for (const q of roots) {
      const qb = q.endsWith(path.sep) ? q : q + path.sep;
      if (real.startsWith(qb)) {
        const st = fs.lstatSync(real, { throwIfNoEntry: false });
        if (!st?.isDirectory()) throw new BackupError(404, 'folder_not_found', 'That folder was not found');
        return real.length > 1 && real.endsWith(path.sep) ? real.slice(0, -1) : real;
      }
    }
    break;
  }
  throw new BackupError(400, 'invalid_folder', 'Choose a folder in your home folder or on a drive');
}


/** RC4: the Girru backups in a folder (newest first). Reads only each backup's list. */
export function findBackupsIn(folder: unknown): { folder: string; backups: FoundBackup[] } {
  const root = cleanFolder(folder);
  const found = new Map<string, FoundBackup>();
  for (const dir of candidateDirs(root)) {
    const m = readManifest(dir);
    if (!m || path.basename(dir) !== m.id && dir !== root || found.has(m.id) || !BACKUP_KINDS.includes(m.kind) || typeof m.at !== 'string') continue;
    const usable = m.version === 2 && m.checked && !!parseRecoveryWrap(m.crypto!.recovery);
    found.set(m.id, { id: m.id, kind: m.kind, at: m.at, madeOn: madeOn(m), usable });
  }
  return { folder: root, backups: [...found.values()].sort((a, b) => b.at.localeCompare(a.at)) };
}

/**
 * RC4 (D4): copies one backup from the picked folder into this workspace's backups folder and
 * checks every part against its list before it shows. Nothing in the picked folder changes; the
 * restore then needs the recovery code (RC3).
 */
export async function bringBackup(folder: unknown, id: unknown): Promise<BackupInfo> {
  if (typeof id !== 'string' || !ID.test(id)) throw new BackupError(404, 'not_found', 'Backup not found');
  const root = cleanFolder(folder);
  const src = candidateDirs(root).find((d) => readManifest(d)?.id === id);
  const m = src ? readManifest(src) : null;
  if (!src || !m) throw new BackupError(404, 'not_found', 'That backup is not in the folder');
  if (m.version !== 2 || !m.checked || !parseRecoveryWrap(m.crypto!.recovery)) throw new BackupError(409, 'not_usable', 'This backup cannot be brought: it is damaged or was made before recovery codes');
  const base = workspaceBackupsDir();
  const dest = path.join(base, id);
  if (fs.existsSync(dest)) { const all = manifests(); const here = all.find((x) => x.id === id); if (here) return info(here, all); throw new BackupError(409, 'exists', 'A backup with that name is already here'); }
  fs.mkdirSync(base, { recursive: true, mode: 0o700 });
  const tmp = path.join(base, `.bringing-${randomBytes(6).toString('hex')}`);
  try {
    fs.mkdirSync(tmp, { mode: 0o700 });
    for (const e of m.entries) {
      if (typeof e.path !== 'string' || typeof e.root !== 'string' || path.isAbsolute(e.path) || e.path.split(/[\\/]/).includes('..') || !/^[a-z]+$/.test(e.root)) throw new BackupError(409, 'not_usable', 'The backup list is not valid');
      const from = path.resolve(src, e.root, e.path);
      if (!from.startsWith(src + path.sep)) throw new BackupError(409, 'not_usable', 'A part of the backup is missing');
      const st = fs.lstatSync(from, { throwIfNoEntry: false });
      if (!st?.isFile()) throw new BackupError(409, 'not_usable', 'A part of the backup is missing');
      const to = path.join(tmp, e.root, e.path);
      fs.mkdirSync(path.dirname(to), { recursive: true, mode: 0o700 });
      fs.copyFileSync(from, to);
    }
    writePrivate(path.join(tmp, MANIFEST), m);
    const bad = await partsBad(tmp, m);
    if (bad) throw new BackupError(409, 'not_usable', bad);
    fs.renameSync(tmp, dest);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  const all = manifests();
  return info(all.find((x) => x.id === id)!, all);
}

// --- QSL-01 Q5: encrypted backups ---------------------------------------------------------

/** Opens one stored file of a backup made here into `dest` (a plain copy for version 1). */
export function openStoredBackupFile(id: string, root: string, rel: string, dest: string): void {
  if (!ID.test(id)) throw new BackupError(404, 'not_found', 'Backup not found');
  openBackupFile(path.join(workspaceBackupsDir(), id), root, rel, dest);
}
/** The same for a backup folder anywhere (e.g. one rebuilt from an off-site archive). */
export function openBackupFile(dir: string, root: string, rel: string, dest: string): void {
  const m = readManifest(dir);
  const e = m?.entries.find((x) => x.root === root && x.path === rel);
  if (!m || !e) throw new BackupError(404, 'not_found', 'Not in this backup');
  const src = path.join(dir, e.root, e.path);
  if (m.version === 1) { fs.copyFileSync(src, dest); return; }
  openFile(() => currentBackupKey(), src, dest, entryLabel(e.root, e.path));
}

/** What each stored file is bound to (moving a file to another place in the backup fails to open). */
const entryLabel = (root: Root, rel: string) => `backup/${createHash('sha256').update(`${root}\0${rel.split(path.sep).join('/')}`).digest('hex').slice(0, 40)}`;
const entriesDigest = (entries: Entry[]) => createHash('sha256').update(canonicalJson(entries.map((e) => [e.root, e.path, e.type, e.sha256 ?? null]))).digest('hex');
const keysScope = (id: string) => ({ purpose: 'backup.keys', context: ['girru-backup', id] });

/** The data keys (for a restore on a new computer) and the list of stored files, sealed with the backup key. */
function sealBackupKeys(bek: FileSealKey, id: string, entries: Entry[]): string {
  const k = new SealingKey(bek.kid, Buffer.from(bek.key));
  try {
    const secrets = Object.fromEntries(CARRIED_SECRETS.filter((n) => typeof process.env[n] === 'string').map((n) => [n, process.env[n]!]));
    return sealText(k, JSON.stringify({ secrets, entries: entriesDigest(entries) }), keysScope(id));
  } finally { k.destroy(); }
}
function openBackupKeys(bek: FileSealKey, m: Manifest): { secrets: Record<string, string> } {
  const k = new SealingKey(bek.kid, Buffer.from(bek.key));
  let v: { secrets?: Record<string, string>; entries?: string };
  try { v = JSON.parse(openText(() => k, m.crypto!.keys, keysScope(m.id)).toString('utf8')); }
  catch { throw new BackupError(409, 'not_verified', 'The backup key does not open this backup'); }
  finally { k.destroy(); }
  if (v.entries !== entriesDigest(m.entries)) throw new BackupError(409, 'not_verified', 'The list of files in the backup was changed');
  return { secrets: v.secrets ?? {} };
}
const stagingDir = (id: string) => path.join(dataRoot(), RESTORE_STAGING, id);

/** At start, before the secrets are loaded: the backup key from the environment, secrets.env, or the sealed secrets. */
function backupKeyAtStart(irk: Buffer | null): FileSealKey | null {
  try { return currentBackupKey(); } catch { /* not loaded yet */ }
  const read = (values: Map<string, string>) => { try { return currentBackupKey({ BACKUP_ENCRYPTION_KEY: values.get('BACKUP_ENCRYPTION_KEY') }); } catch { return null; } };
  try { const k = read(parseSecretsFile(fs.readFileSync(path.join(dataRoot(), 'secrets.env'), 'utf8'))); if (k) return k; } catch { /* none */ }
  if (irk) { try { return read(openSecrets(irk, fs.readFileSync(path.join(dataRoot(), SEALED_FILE_NAME), 'utf8'))); } catch { /* none */ } }
  return null;
}

/** Opens every stored file into the private staging folder, with a list signed for this workspace. */
async function stageBackup(dir: string, m: Manifest, bek: FileSealKey): Promise<void> {
  const out = stagingDir(m.id);
  fs.rmSync(path.join(dataRoot(), RESTORE_STAGING), { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true, mode: 0o700 });
  fs.chmodSync(path.dirname(out), 0o700);
  try {
    const entries: Entry[] = [];
    for (const e of m.entries) {
      const src = path.join(dir, e.root, e.path), dest = path.join(out, e.root, e.path);
      if (path.isAbsolute(e.path) || e.path.split(/[\\/]/).includes('..') || !inside(dest, out)) throw new BackupError(409, 'not_verified', 'A part of the backup has a bad name');
      if (typeof e.sha256 !== 'string' || (await sha256(src)) !== e.sha256) throw new BackupError(409, 'not_verified', 'A part of the backup was changed');
      fs.mkdirSync(path.dirname(dest), { recursive: true, mode: 0o700 });
      try { openFile(() => bek, src, dest, entryLabel(e.root, e.path)); }
      catch { throw new BackupError(409, 'not_verified', 'A part of the backup cannot be opened with its key'); }
      entries.push({ ...e, sha256: await sha256(dest) });
    }
    const staged: Manifest = { version: 1, id: m.id, kind: m.kind, at: m.at, checked: m.checked, entries };
    signManifest(staged);
    writePrivate(path.join(out, MANIFEST), staged);
  } catch (err) {
    fs.rmSync(path.join(dataRoot(), RESTORE_STAGING), { recursive: true, force: true });
    throw err;
  }
}

async function gunzipTo(src: string, dest: string) {
  await pipeline(fs.createReadStream(src), createGunzip(), fs.createWriteStream(dest, { mode: 0o600 }));
}

/**
 * On start, before any store opens: put a requested backup in place. The marker is
 * removed first, so a restore that fails never repeats. Returns what happened.
 */
export async function applyPendingRestore(options: { irk?: Buffer | null } = {}): Promise<{ id: string; ok: boolean; error?: string } | null> {
  const done = await applyPendingRestoreOnce(options.irk ?? null);
  settleJoin(done);
  return done;
}

/**
 * SB2: a new computer that brought the owner's data also got the keys that open it
 * (they sealed keys.db and credentials.db on the first computer). They go into
 * secrets.env only after that exact backup was put in place; otherwise they are dropped.
 * The values it replaces are kept beside it (secrets.before-join.env), private.
 */
function settleJoin(done: { id: string; ok: boolean } | null): void {
  const file = path.join(dataRoot(), JOIN_FILE);
  if (!fs.existsSync(file)) return;
  try {
    const carried = readJson<{ backupId?: unknown; secrets?: Record<string, unknown>; link?: unknown }>(file);
    if (!done || !done.ok || !carried || carried.backupId !== done.id || !carried.secrets) return;
    // This computer's own account link waits for the next account start, which gives it back to the restored link.
    if (carried.link && typeof carried.link === 'object') writePrivate(path.join(dataRoot(), JOINED_PRINCIPAL_FILE), carried.link);
    const values = new Map<string, string>();
    for (const name of CARRIED_SECRETS) {
      const v = carried.secrets[name];
      if (typeof v !== 'string' || v.length < 32 || v.length > 512 || !/^[\x21-\x7e]+$/.test(v)) return;
      values.set(name, v);
    }
    for (const name of CARRIED_OPTIONAL) { const v = carried.secrets[name]; if (carriedValue(v)) values.set(name, v); }
    // QSL-01 Q5: the recovery code that opens the carried backup key comes with the backup it was in.
    const bekHex = values.get('BACKUP_ENCRYPTION_KEY');
    if (bekHex && /^[0-9a-f]{64}$/i.test(bekHex)) {
      const wrap = parseRecoveryWrap(readManifest(path.join(workspaceBackupsDir(), done.id))?.crypto?.recovery);
      if (wrap && wrap.bekKid === kidOf(Buffer.from(bekHex, 'hex'))) writePrivate(path.join(dataRoot(), RECOVERY_FILE), wrap);
    }
    // QSL-01 Q3: with keychain-sealed secrets the keys wait in their own private file; the next
    // start (config/secrets-bootstrap.ts) seals them in and wipes that file.
    if (fs.existsSync(path.join(dataRoot(), SEALED_FILE_NAME))) {
      fs.writeFileSync(path.join(dataRoot(), CARRIED_FILE_NAME), JSON.stringify({ secrets: Object.fromEntries(values) }), { mode: 0o600 });
      return;
    }
    const target = path.join(dataRoot(), 'secrets.env');
    let text = '';
    try { text = fs.readFileSync(target, 'utf8'); } catch { /* a new computer may have none yet */ }
    if (text) { fs.writeFileSync(path.join(dataRoot(), 'secrets.before-join.env'), text, { mode: 0o600 }); }
    const lines = text ? text.split(/\r?\n/) : ['# Girru secrets: created automatically, private to this user (0600).'];
    const seen = new Set<string>();
    const next = lines.map((line) => {
      const m = /^\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=/.exec(line);
      if (!m || !values.has(m[1])) return line;
      seen.add(m[1]);
      return `${m[1]}=${values.get(m[1])}`;
    });
    while (next.length && next[next.length - 1] === '') next.pop();
    for (const [k, v] of values) if (!seen.has(k)) next.push(`${k}=${v}`);
    const tmp = `${target}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, next.join('\n') + '\n', { mode: 0o600 });
    fs.renameSync(tmp, target);
  } finally { fs.rmSync(file, { force: true }); }
}

async function applyPendingRestoreOnce(irk: Buffer | null): Promise<{ id: string; ok: boolean; error?: string } | null> {
  assertNoRawProtectedMemoryCopy();
  const marker = path.join(dataRoot(), RESTORE_MARKER);
  const ask = readJson<{ id?: unknown; folder?: unknown }>(marker);
  if (!ask) return null;
  loadBackupsFolderOffline();
  fs.rmSync(marker, { force: true });
  const id = typeof ask.id === 'string' ? ask.id : '';
  const result = (ok: boolean, error?: string) => { patchState({ lastRestore: { id, at: new Date().toISOString(), ok, ...(error ? { error } : {}) } }); return { id, ok, ...(error ? { error } : {}) }; };
  if (!ID.test(id) || typeof ask.folder !== 'string' || path.resolve(ask.folder) !== workspaceBackupsDir()) return result(false, 'The restore request was not valid');
  let staged = (ask as { staged?: unknown }).staged === true;
  let dir = staged ? stagingDir(id) : path.join(workspaceBackupsDir(), id);
  let m = readManifest(dir);
  if (!m || m.id !== id || !m.checked) return result(false, 'The backup is missing or did not pass its check');
  const bad = await verified(dir, m);
  if (bad) return result(false, bad);
  if (!staged && m.version === 2) {
    // An encrypted backup asked for without being opened first (the app's update rollback):
    // open it now with the backup key from the secrets, before any store opens.
    const bek = backupKeyAtStart(irk);
    if (!bek || bek.kid !== m.crypto!.kid) return result(false, 'This backup was made with another backup key; restore it with the recovery code');
    try { openBackupKeys(bek, m); await stageBackup(dir, m, bek); } catch (err) { return result(false, err instanceof Error ? err.message.slice(0, 200) : 'The backup cannot be opened'); }
    staged = true; dir = stagingDir(id); m = readManifest(dir);
    if (!m) return result(false, 'The backup cannot be opened');
  } else if (staged && m.version !== 1) return result(false, 'The backup is missing or did not pass its check');
  const where = roots();
  try {
    for (const e of m.entries) {
      const root = where[e.root];
      if (!root || e.root === 'config' || KEEP_ON_RESTORE.has(e.path) || (e.root === 'data' && SKIP_TOP.has(e.path.split(/[\\/]/)[0])) || path.isAbsolute(e.path) || e.path.split(/[\\/]/).includes('..')) continue;
      const target = path.join(root, e.path);
      if (!inside(target, root)) continue;
      fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
      const tmp = target + '.restoring';
      const copy = await checkedCopy(path.join(dir, e.root, e.path), e, target);
      if (e.type === 'sqlite') { await gunzipTo(copy, tmp); fs.rmSync(copy, { force: true }); }
      else fs.renameSync(copy, tmp);
      for (const side of ['-wal', '-shm', '-journal']) fs.rmSync(target + side, { force: true });
      fs.renameSync(tmp, target);
    }
    // P9 (PRIV4): the current forget ledger stays; the backup's lines are added; the next start replays it.
    const savedLedger = m.entries.find((e) => e.root === 'data' && e.path === LEDGER_FILE);
    if (savedLedger || readLedger().length > 0) mergeLedgerAfterRestore(savedLedger ? path.join(dir, 'data', LEDGER_FILE) : null);
    // Files made after the backup leave (they are in the before-restore backup).
    for (const [rootKind, root] of Object.entries(where) as Array<[Root, string]>) {
      if (rootKind === 'config') continue;
      const saved = new Set(m.entries.filter((e) => e.root === rootKind).map((e) => e.path));
      for (const { rel } of walk(root, rootKind)) if (!saved.has(rel) && !KEEP_ON_RESTORE.has(rel)) fs.rmSync(path.join(root, rel), { force: true });
    }
    return result(true);
  } catch (err) {
    return result(false, err instanceof Error ? err.message.slice(0, 200) : 'The restore failed');
  } finally {
    if (staged) fs.rmSync(path.join(dataRoot(), RESTORE_STAGING), { recursive: true, force: true });
  }
}
