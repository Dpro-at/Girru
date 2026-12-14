/**
 * REMOTE-DB-01: send this computer's waiting changes to the owner's server folder and
 * apply the files other computers left there. Every file is locked with the owner's
 * online key; the server never sees a row.
 *
 * Each computer writes only changes/<its id>/NNNNNNNNNNNN.chg (the number is the last
 * change in the file, so names sort in order). Readers remember, per computer, the
 * last file they applied.
 */
import type Database from 'better-sqlite3';
import { applyBatch, collectBatch, markSent, waitingCount, type Batch } from './changes.js';
import type { OnlineFolder } from './folder.js';
import { open, seal, SealError } from './seal.js';

const SEEN = '_girru_online_seen';
const STATUS = '_girru_online_status';
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const FILE_RE = /^(\d{12})\.chg$/;

export const changeFile = (computer: string, last: number) => `changes/${computer}/${String(last).padStart(12, '0')}.chg`;

function ensure(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ${SEEN} (computer TEXT PRIMARY KEY, last INTEGER NOT NULL, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS ${STATUS} (id INTEGER PRIMARY KEY CHECK (id = 1), sent_at INTEGER, received_at INTEGER, error TEXT, error_at INTEGER, held INTEGER NOT NULL DEFAULT 0);
    INSERT OR IGNORE INTO ${STATUS} (id) VALUES (1);
  `);
}
function me(db: Database.Database): string {
  const r = db.prepare('SELECT me FROM _girru_online_state WHERE id = 1').get() as { me: string } | undefined;
  if (!r) throw new Error('online_not_on');
  return r.me;
}

export interface SendResult { files: number; rows: number }
/** Send everything waiting, in batches. Each batch is forgotten here only after the server has it. */
/** TEAM-ACCESS-01: also writes each batch's shared projects to their own streams, before the batch counts as sent. */
export type BatchHook = (batch: Batch) => Promise<unknown>;
export async function sendWaiting(db: Database.Database, folder: OnlineFolder, key: Buffer, onBatch?: BatchHook): Promise<SendResult> {
  ensure(db);
  let files = 0, rows = 0;
  for (let batch = collectBatch(db); batch; batch = collectBatch(db)) {
    const name = changeFile(batch.from, batch.last);
    await folder.put(name, seal(key, name, batch));
    if (onBatch) await onBatch(batch);
    markSent(db, batch.last);
    files++; rows += batch.changes.length;
    db.prepare(`UPDATE ${STATUS} SET sent_at = ? WHERE id = 1`).run(Date.now());
  }
  return { files, rows };
}

export interface ReceiveResult { files: number; applied: number; failed: number; held: boolean; missing: boolean }
/** Apply, in order, every file other computers left since the last one applied here. */
export async function receiveChanges(db: Database.Database, folder: OnlineFolder, key: Buffer): Promise<ReceiveResult> {
  ensure(db);
  const self = me(db);
  const out: ReceiveResult = { files: 0, applied: 0, failed: 0, held: false, missing: false };
  const seenOf = db.prepare(`SELECT last FROM ${SEEN} WHERE computer = ?`);
  const setSeen = db.prepare(`INSERT INTO ${SEEN} (computer, last, at) VALUES (?, ?, ?) ON CONFLICT(computer) DO UPDATE SET last = excluded.last, at = excluded.at`);
  for (const other of (await folder.list('changes')).filter(n => ID_RE.test(n) && n !== self).sort()) {
    let since = (seenOf.get(other) as { last: number } | undefined)?.last ?? 0;
    const names = (await folder.list(`changes/${other}`))
      .map(n => FILE_RE.exec(n)).filter((m): m is RegExpExecArray => !!m)
      .map(m => ({ name: m[0], last: Number(m[1]) })).filter(f => f.last > since)
      .sort((a, b) => a.last - b.last);
    for (const f of names) {
      const rel = `changes/${other}/${f.name}`;
      const data = await folder.get(rel);
      // Not there or still being written: try again next time, keep the order.
      if (!data) break;
      let batch: Batch;
      try { batch = open<Batch>(key, rel, data); }
      catch (e) { if (e instanceof SealError && e.code === 'wrong_key') throw e; break; }
      if (batch.from !== other || batch.last !== f.last) break;
      // Files follow each other with no hole: a missing file is a problem to show, never skipped.
      if (batch.first !== since + 1) { out.missing = true; break; }
      const r = applyBatch(db, batch);
      if (r.held) { out.held = true; break; }
      setSeen.run(other, f.last, Date.now());
      since = f.last;
      out.files++; out.applied += r.applied; out.failed += r.failed;
    }
  }
  db.prepare(`UPDATE ${STATUS} SET received_at = ?, held = ? WHERE id = 1`).run(Date.now(), out.held ? 1 : 0);
  return out;
}

export interface OnlineStatus {
  waiting: number;
  lastSentAt: number | null;
  lastReceivedAt: number | null;
  /** Set when the last try failed (server not answering, wrong key…); cleared by the next good one. */
  problem: string | null;
  problemAt: number | null;
  /** Another computer runs a newer Girru: its changes wait until this one updates. */
  needsUpdate: boolean;
}
export function onlineStatus(db: Database.Database): OnlineStatus {
  ensure(db);
  const s = db.prepare(`SELECT sent_at, received_at, error, error_at, held FROM ${STATUS} WHERE id = 1`).get() as { sent_at: number | null; received_at: number | null; error: string | null; error_at: number | null; held: number };
  return { waiting: waitingCount(db), lastSentAt: s.sent_at, lastReceivedAt: s.received_at, problem: s.error, problemAt: s.error_at, needsUpdate: s.held === 1 };
}

/** One round: send, then receive. A failure is kept for the status and thrown again. */
export async function exchangeOnce(db: Database.Database, folder: OnlineFolder, key: Buffer, onBatch?: BatchHook): Promise<{ sent: SendResult; received: ReceiveResult }> {
  ensure(db);
  try {
    const sent = await sendWaiting(db, folder, key, onBatch);
    const received = await receiveChanges(db, folder, key);
    if (received.missing) db.prepare(`UPDATE ${STATUS} SET error = 'online_missing_changes', error_at = ? WHERE id = 1`).run(Date.now());
    else db.prepare(`UPDATE ${STATUS} SET error = NULL, error_at = NULL WHERE id = 1`).run();
    return { sent, received };
  } catch (e) {
    const code = e instanceof SealError || (e instanceof Error && e.message === 'online_file_too_large') ? e.message : 'online_server_not_answering';
    db.prepare(`UPDATE ${STATUS} SET error = ?, error_at = ? WHERE id = 1`).run(code, Date.now());
    throw e;
  }
}
