/**
 * REMOTE-DB-01 first run: the owner signs in on a new computer, their other computer
 * says Allow, and the new computer opens the same work (the same account, the same
 * owner, never a new one) from the locked full copy on the owner's server.
 *
 *   1. The other computer sends what is waiting and a fresh full copy, then hands over,
 *      once and sealed between the two computers: the server, its sign-in and the key.
 *   2. This computer brings the full copy next to its database and leaves a note.
 *   3. On the next start, before any store opens, the copy takes the database's place.
 *      What stays on each computer (its sign-ins, devices, places, settings) is kept
 *      from this computer, and this computer's first owner becomes the account's owner.
 *
 * The server, its sign-in and the key go into this computer's vault (credentials.db),
 * which the copy never replaces; the note on disk holds no secret.
 */
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import Database from 'better-sqlite3';
import { isLocalTable } from './changes.js';
import { ONLINE_KEY, type OnlineConfig } from './service.js';

export const ONLINE_JOIN_FILE = 'online-join-pending.json';
export const PENDING_SUFFIX = '.online-join';
export const BEFORE_SUFFIX = '.before-online-join';

/** Columns that name the owner in tables kept on each computer. */
const OWNER_COLUMNS = ['user_id', 'owner_id', 'owner_user_id', 'principal_user_id'];
/** Kept from the copy, not from this computer (see full-copy.ts). */
const FROM_COPY = new Set(['migrations', 'schema_layout']);
const ID = /^[A-Za-z0-9_.:@-]{1,128}$/;
const q = (name: string) => '"' + name.replace(/"/g, '""') + '"';

export interface OnlineHandover {
  version: 1;
  place: { id: string; type: string; label: string; config: Record<string, string> };
  signIn: Record<string, string>;
  key: string;
  owner: string;
  /** KEEP-ONLINE: the key comes from the Girru password. */
  keyFrom?: 'password';
}

export class OnlineJoinError extends Error {
  constructor(public code: 'handover_invalid' | 'online_needs_update' | 'online_join_failed', detail = '') { super(code + (detail ? `: ${detail.slice(0, 160)}` : '')); }
}

const text = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;
const strings = (v: unknown, maxKeys: number, maxLen: number): v is Record<string, string> =>
  !!v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length <= maxKeys
  && Object.entries(v as Record<string, unknown>).every(([k, x]) => /^[A-Za-z0-9_.-]{1,64}$/.test(k) && typeof x === 'string' && x.length <= maxLen);

/** What the other computer sent, checked field by field; anything else is refused. */
export function checkedHandover(raw: unknown): OnlineHandover {
  const h = raw as Partial<OnlineHandover> | null;
  const bad = () => new OnlineJoinError('handover_invalid');
  if (!h || typeof h !== 'object' || h.version !== 1) throw bad();
  const { place, signIn, key, owner } = h;
  if (!place || !/^[0-9a-f-]{36}$/i.test(String(place.id)) || !['sftp', 'folder'].includes(String(place.type)) || !text(place.label, 120) || !strings(place.config, 40, 4096)) throw bad();
  if (place.type === 'sftp' && !place.config.hostKeyHash) throw bad(); // the server's key was pinned on the other computer
  if (!strings(signIn, 20, 16_384)) throw bad();
  if (!text(key, 64) || Buffer.from(key, 'base64').length !== 32) throw bad();
  if (!text(owner, 128) || !ID.test(owner)) throw bad();
  return { version: 1, place: { id: place.id, type: place.type, label: place.label, config: { ...place.config } }, signIn: { ...signIn }, key, owner, ...(h.keyFrom === 'password' ? { keyFrom: 'password' as const } : {}) };
}

/** A new name for this computer in the online folder (never one another computer used). */
export function newComputerId(): string { return 'c' + randomBytes(6).toString('hex'); }

export interface JoinNote { ownerFrom: string; ownerTo: string; config: OnlineConfig }

/**
 * Put this computer's own things into the brought copy: its local tables (sign-ins,
 * devices, places, settings…), its first owner named as the account's owner, and the
 * online settings. Refused when the copy is from a newer Girru than this one.
 */
export function mergeIntoCopy(copyFile: string, mainFile: string, note: JoinNote): void {
  const copy = new Database(copyFile);
  try {
    copy.pragma('foreign_keys = OFF');
    copy.prepare('ATTACH DATABASE ? AS here').run(mainFile);
    const has = (schema: 'main' | 'here', t: string) => !!copy.prepare(`SELECT 1 FROM ${schema}.sqlite_master WHERE type = 'table' AND name = ?`).get(t);
    if (has('main', 'migrations') && has('here', 'migrations')) {
      const newer = copy.prepare('SELECT id FROM main.migrations EXCEPT SELECT id FROM here.migrations LIMIT 1').get();
      if (newer) throw new OnlineJoinError('online_needs_update');
    }
    const tables = copy.prepare("SELECT name, sql FROM main.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\'").all() as { name: string; sql: string | null }[];
    const virtual = tables.filter(t => /^CREATE\s+VIRTUAL/i.test(t.sql ?? '')).map(t => t.name);
    const cols = (schema: 'main' | 'here', t: string) => (copy.prepare(`PRAGMA ${schema}.table_info(${q(t)})`).all() as { name: string }[]).map(c => c.name);
    copy.transaction(() => {
      for (const t of tables) {
        if (!isLocalTable(t.name) || FROM_COPY.has(t.name) || t.name.startsWith('_girru_') || virtual.includes(t.name) || virtual.some(v => t.name.startsWith(v + '_'))) continue;
        copy.exec(`DELETE FROM main.${q(t.name)}`);
        if (!has('here', t.name)) continue;
        const theirs = new Set(cols('here', t.name));
        const common = cols('main', t.name).filter(c => theirs.has(c)).map(q).join(', ');
        if (common) copy.exec(`INSERT INTO main.${q(t.name)} (${common}) SELECT ${common} FROM here.${q(t.name)}`);
        if (note.ownerFrom !== note.ownerTo) {
          for (const c of cols('main', t.name).filter(c => OWNER_COLUMNS.includes(c))) {
            copy.prepare(`UPDATE main.${q(t.name)} SET ${q(c)} = ? WHERE ${q(c)} = ?`).run(note.ownerFrom, note.ownerTo);
          }
        }
      }
      copy.exec('CREATE TABLE IF NOT EXISTS main.app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL)');
      copy.prepare('INSERT INTO main.app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
        .run(ONLINE_KEY, JSON.stringify(note.config), Date.now());
    })();
    copy.exec('DETACH DATABASE here');
    if (copy.pragma('integrity_check', { simple: true }) !== 'ok') throw new OnlineJoinError('online_join_failed', 'integrity');
  } finally { copy.close(); }
}

const isNote = (v: unknown): v is JoinNote => {
  const n = v as Partial<JoinNote> | null;
  const c = n?.config as Partial<OnlineConfig> | undefined;
  return !!n && text(n.ownerFrom, 128) && ID.test(n.ownerFrom) && text(n.ownerTo, 128) && ID.test(n.ownerTo)
    && !!c && text(c.placeId, 64) && text(c.computerId, 64) && /^[A-Za-z0-9_-]{1,64}$/.test(c.computerId) && text(c.keyCredentialId, 128) && text(c.since, 40);
};

/** Step 2 (the new computer): leave the note for the next start. The copy is already at `<main>.online-join`. */
export function writeJoinNote(dataDir: string, note: JoinNote): void {
  if (!isNote(note)) throw new OnlineJoinError('online_join_failed', 'note');
  const file = path.join(dataDir, ONLINE_JOIN_FILE);
  fs.writeFileSync(file + '.tmp', JSON.stringify(note), { mode: 0o600 });
  fs.renameSync(file + '.tmp', file);
}

/**
 * Step 3, on start before any store opens: the brought copy takes the database's
 * place. The database this computer had is kept beside it (<main>.before-online-join).
 * The note goes only when the swap is done, so a stop in the middle is put right on
 * the next start; a join that failed is never tried again.
 */
export function applyPendingOnlineJoin(dataDir: string, mainFile: string): { ok: boolean; error?: string } | null {
  const noteFile = path.join(dataDir, ONLINE_JOIN_FILE);
  if (!fs.existsSync(noteFile)) return null;
  const pending = mainFile + PENDING_SUFFIX;
  const before = mainFile + BEFORE_SUFFIX;
  // Stopped between the two renames last time: the database goes back first.
  if (!fs.existsSync(mainFile) && fs.existsSync(before) && fs.existsSync(pending)) fs.renameSync(before, mainFile);
  let note: unknown = null;
  try { note = JSON.parse(fs.readFileSync(noteFile, 'utf8')); } catch { /* checked below */ }
  const fail = (error: string) => { fs.rmSync(pending, { force: true }); fs.rmSync(noteFile, { force: true }); return { ok: false, error }; };
  if (!isNote(note)) return fail('The join note was not valid');
  if (!fs.existsSync(pending)) return fail('The brought copy is missing');
  try {
    if (fs.existsSync(mainFile)) {
      const db = new Database(mainFile);
      try { db.pragma('wal_checkpoint(TRUNCATE)'); } finally { db.close(); }
      mergeIntoCopy(pending, mainFile, note);
      fs.rmSync(before, { force: true });
      fs.renameSync(mainFile, before);
    }
    for (const side of ['-wal', '-shm', '-journal']) fs.rmSync(mainFile + side, { force: true });
    fs.renameSync(pending, mainFile);
    fs.rmSync(noteFile, { force: true });
    return { ok: true };
  } catch (e) {
    if (!fs.existsSync(mainFile) && fs.existsSync(before)) fs.renameSync(before, mainFile);
    return fail(e instanceof OnlineJoinError && e.code === 'online_needs_update' ? 'online_needs_update' : (e instanceof Error ? e.message.slice(0, 200) : 'The join failed'));
  }
}
