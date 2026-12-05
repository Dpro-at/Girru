/**
 * REMOTE-DB-01: the locked full copy on the owner's server. A new computer opens the
 * work from it, then applies the change files that came after it.
 *
 *   full/<id>.<n>.piece   pieces of the gzipped SQLite copy, each locked
 *   full/latest.lock     locked note: which copy, how many pieces, its checksum, and
 *                        for every computer the last change already inside the copy
 *
 * Tables that stay on each computer (sessions, keys, device tables, per-install
 * settings…) are emptied in the copy, so they never reach the server. The copy keeps
 * the edit times (row clock), so the later edit still wins after a new computer joins.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import Database from 'better-sqlite3';
import { installCapture, isLocalTable, schemaMark } from './changes.js';
import type { OnlineFolder } from './folder.js';
import { open, openBytes, seal, sealBytes } from './seal.js';

const LATEST = 'full/latest.lock';
const PIECE = 32 * 1024 * 1024;
const ID_RE = /^[0-9]{13}-[0-9a-f]{8}$/;
const COMPUTER_RE = /^[A-Za-z0-9_-]{1,64}$/;
/** Kept in the copy although they are "local": the new computer needs them as they are. */
const KEEP = new Set(['migrations', 'schema_layout', '_girru_row_clock']);

export interface FullCopyNote { v: 1; id: string; pieces: number; sha256: string; at: number; from: string; schema: string; seen: Record<string, number> }

const q = (name: string) => '"' + name.replace(/"/g, '""') + '"';

/** Make the copy file: this database without anything that stays on this computer. */
export function makeCopyFile(db: Database.Database, file: string): { from: string; seen: Record<string, number> } {
  const state = db.prepare('SELECT me, sent_seq FROM _girru_online_state WHERE id = 1').get() as { me: string; sent_seq: number } | undefined;
  if (!state) throw new Error('online_not_on');
  const seen: Record<string, number> = { [state.me]: state.sent_seq };
  try { for (const r of db.prepare('SELECT computer, last FROM _girru_online_seen').all() as { computer: string; last: number }[]) seen[r.computer] = r.last; } catch { /* nothing received yet */ }
  db.prepare('VACUUM INTO ?').run(file);
  const copy = new Database(file);
  try {
    copy.pragma('foreign_keys = OFF');
    for (const t of copy.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE '\\_girru\\_t\\_%' ESCAPE '\\'").all() as { name: string }[]) copy.exec(`DROP TRIGGER IF EXISTS ${q(t.name)}`);
    const tables = copy.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\'").all() as { name: string; sql: string | null }[];
    copy.transaction(() => {
      for (const t of tables) {
        if (KEEP.has(t.name) || !isLocalTable(t.name)) continue;
        if (t.name.startsWith('_girru_')) copy.exec(`DROP TABLE IF EXISTS ${q(t.name)}`);
        else if (!/^CREATE VIRTUAL/i.test(t.sql ?? '')) copy.exec(`DELETE FROM ${q(t.name)}`);
      }
    })();
    copy.exec('VACUUM');
  } finally { copy.close(); }
  return { from: state.me, seen };
}

/** Put a new full copy on the server, then remove the older one. */
export async function sendFullCopy(db: Database.Database, folder: OnlineFolder, key: Buffer): Promise<FullCopyNote> {
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'girru-online-full-'));
  try {
    const file = path.join(staging, 'copy.db');
    const { from, seen } = makeCopyFile(db, file);
    const gz = gzipSync(fs.readFileSync(file));
    const id = `${Date.now()}-${randomBytes(4).toString('hex')}`;
    const pieces = Math.max(1, Math.ceil(gz.length / PIECE));
    for (let i = 0; i < pieces; i++) {
      const name = `full/${id}.${i}.piece`;
      await folder.put(name, sealBytes(key, name, gz.subarray(i * PIECE, (i + 1) * PIECE)));
    }
    const note: FullCopyNote = { v: 1, id, pieces, sha256: createHash('sha256').update(gz).digest('hex'), at: Date.now(), from, schema: schemaMark(db), seen };
    await folder.put(LATEST, seal(key, LATEST, note));
    for (const n of await folder.list('full')) if (n.endsWith(".piece") && !n.startsWith(id + '.')) await folder.remove(`full/${n}`);
    return note;
  } finally { fs.rmSync(staging, { recursive: true, force: true }); }
}

/** Is there a full copy on the server? (The note only; nothing is downloaded.) */
export async function readFullCopyNote(folder: OnlineFolder, key: Buffer): Promise<FullCopyNote | null> {
  const data = await folder.get(LATEST);
  if (!data) return null;
  const n = open<FullCopyNote>(key, LATEST, data);
  if (n?.v !== 1 || !ID_RE.test(n.id) || !Number.isSafeInteger(n.pieces) || n.pieces < 1 || n.pieces > 64 || !/^[0-9a-f]{64}$/.test(n.sha256)
    || !COMPUTER_RE.test(n.from) || typeof n.seen !== 'object' || !n.seen || Object.entries(n.seen).some(([c, v]) => !COMPUTER_RE.test(c) || !Number.isSafeInteger(v) || v < 0)) throw new Error('online_full_copy_damaged');
  return n;
}

/**
 * A new computer: write the full copy to `destFile` (which must not exist yet), start
 * recording changes as `computerId`, and remember which changes are already inside.
 */
export async function bringFullCopy(folder: OnlineFolder, key: Buffer, destFile: string, computerId: string): Promise<FullCopyNote> {
  if (!COMPUTER_RE.test(computerId)) throw new Error('online_bad_computer');
  if (fs.existsSync(destFile)) throw new Error('online_destination_exists');
  const note = await readFullCopyNote(folder, key);
  if (!note) throw new Error('online_no_full_copy');
  if (computerId in note.seen) throw new Error('online_computer_id_taken');
  const parts: Buffer[] = [];
  for (let i = 0; i < note.pieces; i++) {
    const name = `full/${note.id}.${i}.piece`;
    const data = await folder.get(name);
    if (!data) throw new Error('online_full_copy_incomplete');
    parts.push(openBytes(key, name, data));
  }
  const gz = Buffer.concat(parts);
  if (createHash('sha256').update(gz).digest('hex') !== note.sha256) throw new Error('online_full_copy_damaged');
  const tmp = destFile + '.bringing';
  fs.writeFileSync(tmp, gunzipSync(gz, { maxOutputLength: 8 * 1024 * 1024 * 1024 }), { mode: 0o600 });
  const db = new Database(tmp);
  try {
    if (db.pragma('integrity_check', { simple: true }) !== 'ok') throw new Error('online_full_copy_damaged');
    installCapture(db, computerId);
    db.exec('CREATE TABLE IF NOT EXISTS _girru_online_seen (computer TEXT PRIMARY KEY, last INTEGER NOT NULL, at INTEGER NOT NULL)');
    const put = db.prepare('INSERT INTO _girru_online_seen (computer, last, at) VALUES (?, ?, ?) ON CONFLICT(computer) DO UPDATE SET last = excluded.last');
    for (const [c, last] of Object.entries(note.seen)) put.run(c, last, Date.now());
  } catch (e) { db.close(); fs.rmSync(tmp, { force: true }); throw e; }
  db.close();
  fs.renameSync(tmp, destFile);
  return note;
}
