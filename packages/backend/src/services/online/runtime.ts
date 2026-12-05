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
import { bringFullCopy, sendFullCopy } from './full-copy.js';
import { checkedHandover, newComputerId, writeJoinNote, ONLINE_JOIN_FILE, PENDING_SUFFIX, type OnlineHandover } from './join.js';
import { OnlineWorkspace } from './service.js';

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
  try { return key.toString('base64url').match(/.{1,4}/g)!.join('-'); } finally { key.fill(0); }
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
    return { version: 1, place: { id: dest.id, type: dest.type, label: dest.label, config: { ...dest.config } }, signIn: await placeSignIn(dest), key: key.toString('base64'), owner: ownerId };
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

async function joinOnce(raw: unknown, ownerId: string): Promise<{ computerId: string; undoId: string }> {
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
    writeJoinNote(dataRoot(), { ownerFrom: h.owner, ownerTo: ownerId, config: { placeId: dest.id, computerId, keyCredentialId, since: new Date().toISOString() } });
    return { computerId, undoId: undo.id };
  } catch (e) {
    fs.rmSync(pending, { force: true });
    if (keyCredentialId) await forgetOnlineKey(keyCredentialId).catch(() => undefined);
    throw e;
  } finally { key.fill(0); }
}
