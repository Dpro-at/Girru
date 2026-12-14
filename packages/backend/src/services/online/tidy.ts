/**
 * KEEP-ONLINE (2026-12-14): keep the owner's server folder small.
 *
 * - Each computer leaves seen/<its id>.lock: a locked note of the last change it took
 *   from every other computer.
 * - A computer removes only its OWN change files, and only those that every other
 *   computer has taken and that the latest full copy already holds (a new computer
 *   starts from that copy). When any computer has not left its note yet, nothing is removed.
 * - Once a week a fresh full copy is put there, so the files it holds can go.
 */
import type Database from 'better-sqlite3';
import type { OnlineFolder } from './folder.js';
import { readFullCopyNote, sendFullCopy } from './full-copy.js';
import { open, seal } from './seal.js';

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const FILE_RE = /^(\d{12})\.chg$/;
export const FULL_COPY_EVERY_MS = 7 * 24 * 3600_000;

interface SeenNote { v: 1; from: string; at: number; seen: Record<string, number> }
const seenName = (computer: string) => `seen/${computer}.lock`;

function me(db: Database.Database): string {
  const r = db.prepare('SELECT me FROM _girru_online_state WHERE id = 1').get() as { me: string } | undefined;
  if (!r) throw new Error('online_not_on');
  return r.me;
}

/** Leave this computer's note of what it took from the others. */
export async function reportSeen(db: Database.Database, folder: OnlineFolder, key: Buffer, now = Date.now()): Promise<void> {
  const self = me(db);
  const seen: Record<string, number> = {};
  try { for (const r of db.prepare('SELECT computer, last FROM _girru_online_seen').all() as { computer: string; last: number }[]) if (ID_RE.test(r.computer)) seen[r.computer] = r.last; } catch { /* nothing taken yet */ }
  const name = seenName(self);
  await folder.put(name, seal(key, name, { v: 1, from: self, at: now, seen } satisfies SeenNote));
}

async function readSeen(folder: OnlineFolder, key: Buffer, computer: string): Promise<SeenNote | null> {
  const name = seenName(computer);
  const data = await folder.get(name);
  if (!data) return null;
  try {
    const n = open<SeenNote>(key, name, data);
    if (n?.v !== 1 || n.from !== computer || typeof n.seen !== 'object' || !n.seen) return null;
    return n;
  } catch { return null; }
}

/** Remove this computer's change files that nobody needs any more. Returns how many went. */
export async function tidyOwnChanges(db: Database.Database, folder: OnlineFolder, key: Buffer): Promise<number> {
  const self = me(db);
  const note = await readFullCopyNote(folder, key);
  if (!note) return 0;
  let limit = note.seen[self] ?? 0;
  const others = new Set<string>([...Object.keys(note.seen), ...(await folder.list('changes')).filter(n => ID_RE.test(n))]);
  others.delete(self);
  for (const c of others) {
    const s = await readSeen(folder, key, c);
    const took = s?.seen[self];
    if (typeof took !== 'number' || !Number.isSafeInteger(took) || took < 0) return 0; // that computer has not said what it took
    limit = Math.min(limit, took);
  }
  if (limit <= 0) return 0;
  let removed = 0;
  for (const n of await folder.list(`changes/${self}`)) {
    const m = FILE_RE.exec(n);
    if (m && Number(m[1]) <= limit) { await folder.remove(`changes/${self}/${n}`); removed++; }
  }
  return removed;
}

/** The weekly step: note what this computer took, a fresh full copy when the last is a week old, then remove what is no longer needed. */
export async function tidyOnline(db: Database.Database, folder: OnlineFolder, key: Buffer, now = Date.now()): Promise<{ removed: number; freshCopy: boolean }> {
  await reportSeen(db, folder, key, now);
  const note = await readFullCopyNote(folder, key);
  let freshCopy = false;
  if (!note || now - note.at >= FULL_COPY_EVERY_MS) { await sendFullCopy(db, folder, key); freshCopy = true; }
  return { removed: await tidyOwnChanges(db, folder, key), freshCopy };
}
