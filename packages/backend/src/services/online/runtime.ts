/**
 * REMOTE-DB-01: the one online workspace of this Girru, wired to the real database,
 * the owner's places and this computer's vault; plus the first-run handover between
 * the owner's computers (see join.ts).
 */
import fs from 'node:fs';
import path from 'node:path';
import { dataRoot, mainDatabasePath } from '../../config/data-root.js';
import { getDatabase } from '../../db/database.js';
import { adoptOnlinePlace, forgetOnlineKey, onlinePlace, openOnlineFolder, openOnlineFolderOn, placeSignIn, readOnlineKey, storeOnlineKey, withPlaceSignIn, type Destination } from '../backup-destinations.js';
import Database from 'better-sqlite3';
import { bringFullCopy, sendFullCopy } from './full-copy.js';
import { checkedHandover, BEFORE_SUFFIX, newComputerId, writeJoinNote, ONLINE_JOIN_FILE, PENDING_SUFFIX, type OnlineHandover } from './join.js';
import { OnlineWorkspace } from './service.js';
import { encryptedMemoryInUse } from '../../memory/encryption/server-mode.js';

/**
 * With memory encryption on, the memory's master key stays in this computer's keychain:
 * another computer would get memory it cannot read. Keeping the work online is refused
 * until that key can travel too.
 */
export const MEMORY_ENCRYPTED = 'online_memory_encrypted';
export function assertMemoryCanTravel(): void { if (encryptedMemoryInUse()) throw new Error(MEMORY_ENCRYPTED); }

let ws: OnlineWorkspace | null = null;

export function onlineWorkspace(): OnlineWorkspace {
  ws ??= new OnlineWorkspace({
    db: () => getDatabase().getDb(),
    open: (placeId) => openOnlineFolder(placeId),
    storeKey: (key) => storeOnlineKey('', key),
    readKey: (id) => readOnlineKey(id),
    forgetKey: (id) => forgetOnlineKey(id),
    computerId: newComputerId,
    now: Date.now,
    joined: () => fs.existsSync(mainDatabasePath() + BEFORE_SUFFIX),
    refuse: () => (fs.existsSync(path.join(dataRoot(), 'team-company.json')) ? 'online_team_company' : null),
    team: (db, folder, key, computer) => import('../../team/runtime.js').then(m => m.teamRound(db, folder, key, computer)),
  });
  return ws;
}

/** On start: when this workspace is online, look after it (also after an update added tables). */
export function startOnlineWorkspace(): boolean {
  const w = onlineWorkspace();
  const c = w.config();
  if (!c) return false;
  w.resume();
  return true;
}

/** DB2 step 3: the first (or a fresh) locked full copy, so a new computer can start from it. */
export async function sendOnlineFullCopy(): Promise<void> {
  const w = onlineWorkspace();
  const c = w.config();
  if (!c) throw new Error('online_not_on');
  await w.roundNow();
  const key = await readOnlineKey(c.keyCredentialId);
  const folder = await openOnlineFolder(c.placeId);
  try { await sendFullCopy(getDatabase().getDb(), folder, key); } finally { key.fill(0); await folder.close().catch(() => undefined); }
}

/** DB2 step 4: the key in groups the owner can write down (only needed if every computer is lost). */
export async function onlineRecoveryKey(): Promise<string> {
  const c = onlineWorkspace().config();
  if (!c) throw new Error('online_not_on');
  const key = await readOnlineKey(c.keyCredentialId);
  try { return formatRecoveryKey(key); } finally { key.fill(0); }
}

// The recovery key is written down by hand: letters and digits only, no O/I/L/U, in groups of 4.
const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
/** 32 bytes → 52 characters in 13 groups of 4, e.g. 7K3M-…; never contains '-' inside a group. */
export function formatRecoveryKey(key: Buffer): string {
  let bits = 0, value = 0, out = '';
  for (const byte of key) { value = (value << 8) | byte; bits += 8; while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; } value &= (1 << bits) - 1; }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out.match(/.{1,4}/g)!.join('-');
}

// --- the first computer: prepare, then hand over ------------------------------

const PREP_FOR_MS = 10 * 60_000;
let prep: { at: number; done: boolean; error: string | null } | null = null;

/**
 * The owner's new computer asks for the work. The first time, this computer sends what
 * is waiting and a fresh full copy (in the background) and says wait; once that is on
 * the server, it answers with the server, its sign-in and the key. Null: not online.
 */
export async function onlineHandover(ownerId: string): Promise<OnlineHandover | { wait: true } | null> {
  const w = onlineWorkspace();
  const c = w.config();
  if (!c) return null;
  assertMemoryCanTravel();
  if (!prep || Date.now() - prep.at > PREP_FOR_MS) {
    const p = { at: Date.now(), done: false, error: null as string | null };
    prep = p;
    void (async () => {
      await w.roundNow();
      const key = await readOnlineKey(c.keyCredentialId);
      const folder = await openOnlineFolder(c.placeId);
      try { await sendFullCopy(getDatabase().getDb(), folder, key); } finally { key.fill(0); await folder.close().catch(() => undefined); }
      p.done = true;
    })().catch((e: unknown) => { p.error = e instanceof Error ? e.message.slice(0, 160) : 'online_full_copy_failed'; });
    return { wait: true };
  }
  if (prep.error) { const e = prep.error; prep = null; throw new Error(e); }
  if (!prep.done) return { wait: true };
  prep = null;
  const dest = await onlinePlace(c.placeId);
  const key = await readOnlineKey(c.keyCredentialId);
  try {
    return { version: 1, place: { id: dest.id, type: dest.type, label: dest.label, config: { ...dest.config } }, signIn: await placeSignIn(dest), key: key.toString('base64'), owner: ownerId, ...(c.keyFrom ? { keyFrom: c.keyFrom } : {}) };
  } finally { key.fill(0); }
}

// --- the new computer: bring the copy, then start again -----------------------

/**
 * Bring the full copy next to this computer's database and leave the note; the caller
 * asks for the restart. The server and the key are kept in this computer's vault.
 */
let joining: Promise<{ computerId: string; undoId: string }> | null = null;
/** One join at a time: a second ask while one runs gets the same answer. */
export function joinFromOnline(raw: unknown, ownerId: string): Promise<{ computerId: string; undoId: string }> {
  joining ??= joinOnce(raw, ownerId).finally(() => { joining = null; });
  return joining;
}

/** The recovery key as Girru shows it (13 groups of 4), back to the key. Case, spaces, dashes and O/I/L mix-ups are forgiven. */
export function parseRecoveryKey(text: unknown): Buffer {
  if (typeof text !== 'string' || text.length > 200) throw new Error('online_key_invalid');
  const clean = text.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (clean.length !== 52 || [...clean].some((c) => !B32.includes(c))) throw new Error('online_key_invalid');
  let bits = 0, value = 0; const out: number[] = [];
  for (const c of clean) { value = (value << 5) | B32.indexOf(c); bits += 5; if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; } value &= (1 << bits) - 1; }
  if (out.length !== 32 || value !== 0) throw new Error('online_key_invalid');
  return Buffer.from(out);
}

/** The account's owner inside the brought copy (the oldest active owner). */
export function ownerInCopy(file: string): string {
  const db = new Database(file, { readonly: true, fileMustExist: true });
  try {
    const r = db.prepare("SELECT id FROM users WHERE role = 'owner' AND status = 'active' ORDER BY created_at, id LIMIT 1").get() as { id: string } | undefined;
    if (!r) throw new Error('online_join_failed: no owner in the copy');
    return r.id;
  } finally { db.close(); }
}

/**
 * DB4 1b: none of the owner's other computers is on. The owner added the server again
 * on this computer (Settings › Backups places) and typed the recovery key: bring the
 * full copy from there and open it on the next start, like a join.
 */
export function unlockWithRecoveryKey(placeId: unknown, recoveryKey: unknown, ownerId: string): Promise<{ computerId: string; undoId: string }> {
  joining ??= Promise.resolve().then(() => recoverOnce(placeId, parseRecoveryKey(recoveryKey), ownerId)).finally(() => { joining = null; });
  return joining;
}

/** KEEP-ONLINE: the same, with the key that comes from the Girru password (the caller derives it; it is wiped here). */
export function unlockWithWorkKey(placeId: unknown, key: Buffer, ownerId: string): Promise<{ computerId: string; undoId: string }> {
  joining ??= recoverOnce(placeId, key, ownerId, 'password').finally(() => { joining = null; });
  return joining;
}

async function recoverOnce(placeId: unknown, key: Buffer, ownerId: string, keyFrom?: 'password'): Promise<{ computerId: string; undoId: string }> {
  try {
    if (typeof placeId !== 'string') throw new Error('online_place_invalid');
    assertMemoryCanTravel();
    if (onlineWorkspace().config()) throw new Error('online_already_on');
    if (fs.existsSync(path.join(dataRoot(), ONLINE_JOIN_FILE))) throw new Error('online_join_waiting_for_restart');
    const dest = await onlinePlace(placeId);
    const pending = mainDatabasePath() + PENDING_SUFFIX;
    fs.rmSync(pending, { force: true });
    const computerId = newComputerId();
    // The key is checked against the server before anything changes here.
    const folder = await openOnlineFolder(dest.id);
    let undoId = '';
    let keyCredentialId: string | null = null;
    try {
      const { readFullCopyNote } = await import('./full-copy.js');
      if (!(await readFullCopyNote(folder, key))) throw new Error('online_no_full_copy');
      const { backUpNow } = await import('../backups.js');
      undoId = (await backUpNow('before-restore')).id;
      await bringFullCopy(folder, key, pending, computerId);
      const ownerFrom = ownerInCopy(pending);
      keyCredentialId = await storeOnlineKey('', key);
      writeJoinNote(dataRoot(), { ownerFrom, ownerTo: ownerId, config: { placeId: dest.id, computerId, keyCredentialId, since: new Date().toISOString(), joined: true, ...(keyFrom ? { keyFrom } : {}) } });
      return { computerId, undoId };
    } catch (e) {
      fs.rmSync(pending, { force: true });
      if (keyCredentialId) await forgetOnlineKey(keyCredentialId).catch(() => undefined);
      throw e;
    } finally { await folder.close().catch(() => undefined); }
  } finally { key.fill(0); }
}

async function joinOnce(raw: unknown, ownerId: string): Promise<{ computerId: string; undoId: string }> {
  assertMemoryCanTravel();
  const h = checkedHandover(raw);
  if (fs.existsSync(path.join(dataRoot(), ONLINE_JOIN_FILE))) throw new Error('online_join_waiting_for_restart');
  // This computer is backed up first, so the join can be undone from Backups.
  const { backUpNow } = await import('../backups.js');
  const undo = await backUpNow('before-restore');
  const key = Buffer.from(h.key, 'base64');
  const pending = mainDatabasePath() + PENDING_SUFFIX;
  fs.rmSync(pending, { force: true });
  const computerId = newComputerId();
  const dest: Destination = { id: h.place.id, type: h.place.type as Destination['type'], label: h.place.label, config: h.place.config, credentialId: null, enabled: true, createdAt: new Date().toISOString() };
  let keyCredentialId: string | null = null;
  try {
    await withPlaceSignIn(ownerId, dest, h.signIn, async (d) => {
      const folder = await openOnlineFolderOn(d);
      try { await bringFullCopy(folder, key, pending, computerId); } finally { await folder.close().catch(() => undefined); }
    });
    await adoptOnlinePlace(ownerId, dest, h.signIn);
    keyCredentialId = await storeOnlineKey('', key);
    writeJoinNote(dataRoot(), { ownerFrom: h.owner, ownerTo: ownerId, config: { placeId: dest.id, computerId, keyCredentialId, since: new Date().toISOString(), joined: true, ...(h.keyFrom ? { keyFrom: h.keyFrom } : {}) } });
    return { computerId, undoId: undo.id };
  } catch (e) {
    fs.rmSync(pending, { force: true });
    if (keyCredentialId) await forgetOnlineKey(keyCredentialId).catch(() => undefined);
    throw e;
  } finally { key.fill(0); }
}
