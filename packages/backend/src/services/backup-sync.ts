/**
 * SYNC-BACKUP-01 (boards SB1–SB3, approved 2026-12-03): sync the whole workspace
 * between the owner's computers through one of their own backup places.
 *
 * Only Girru's own data travels (the same files a backup saves), sealed with the
 * owner's key; project folders never do. One place syncs at a time. This computer:
 *   - sends a backup there when something changed, at most every hour, and when Girru closes;
 *   - on start, brings a newer one if this computer changed nothing since its last sync;
 *   - on Sync now: brings the newest if it is another computer's, else sends its own.
 * After a Sync now that sent or brought, every other computer of the owner that is on
 * gets a "sync now" signal through the computer link (reason 'signal'): it sends what
 * changed there and notes newer data (the footer dot), but never restarts under
 * whoever works on it; it brings on its next start or Sync now.
 * An agent may send (reason 'agent') but never brings: bringing replaces the owner's
 * data, so only the owner does it (the footer button or Settings › Backups).
 * When both this computer and the place changed, nothing is overwritten: the owner
 * chooses which to keep (keep 'here' sends this one; keep 'there' brings the other,
 * and the restore first backs this computer up, so nothing is lost).
 */
import fs from 'node:fs';
import path from 'node:path';
import { dataRoot } from '../config/data-root.js';
import { BackupError, backUpNow, backupStatus, dataFingerprint, getBackup, requestRestore, SYNC_STATE_FILE } from './backups.js';
import { bringFromPlace, listSyncBackups, pushToDestination, readActive, syncDestination, thisOrigin, writeActive, type ActiveMarker, type BackupOrigin, type PlaceBackup } from './backup-destinations.js';

/** At most one automatic send per hour. */
export const SYNC_EVERY_MS = 3_600_000;
/** How often the timer looks (cheap: a fingerprint of names, sizes and times). */
const TICK_MS = 5 * 60_000;
/** How often the place itself is asked whether another computer sent something. */
const LOOK_EVERY_MS = 15 * 60_000;
/** SB3a: the active computer refreshes its marker this often; one not seen for longer is off or unreachable. */
const ACTIVE_REFRESH_MS = 10 * 60_000;
export const ACTIVE_STALE_MS = 45 * 60_000;
/** SB3a: how long Move work here waits for the other computer to send its newest data and step back. */
let MOVE_WAIT_MS = 60_000;
let MOVE_STEP_MS = 3000;
/** Tests only: shorter waits for Move work here. */
export function __setMoveWait(totalMs: number, stepMs: number): void { MOVE_WAIT_MS = totalMs; MOVE_STEP_MS = stepMs; }

interface SyncState {
  /** The backup on the place this computer last sent or brought. */
  lastSyncedId?: string | null;
  /** That backup's own time, read from its signed manifest (never from the label beside it on the place). */
  lastSyncedBackupAt?: string | null;
  /** The data fingerprint right after that sync. */
  fingerprint?: string | null;
  lastSyncAt?: string | null;
  lastSyncFrom?: BackupOrigin | null;
  lastDirection?: 'sent' | 'brought' | null;
  lastLookAt?: string | null;
  lastError?: string | null;
  lastErrorAt?: string | null;
  /** A backup brought and waiting for the restart that puts it in place. */
  bringing?: string | null;
  /** SB3a: another computer works on the owner's Girru (seen on the place). */
  otherActive?: ActiveMarker | null;
  /** SB3a: the owner said Not now: this computer works on its own and does not sync until work moves here. */
  standby?: boolean;
  /** What the place had that this computer does not, at the last look. */
  newer?: (PlaceBackup & { bothChanged: boolean }) | null;
}

const stateFile = () => path.join(dataRoot(), SYNC_STATE_FILE);
function readState(): SyncState {
  try { const v = JSON.parse(fs.readFileSync(stateFile(), 'utf8')) as unknown; return v && typeof v === 'object' ? v as SyncState : {}; } catch { return {}; }
}
function patchState(p: Partial<SyncState>): SyncState {
  const next = { ...readState(), ...p };
  const tmp = `${stateFile()}.${process.pid}.tmp`;
  try { fs.writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n', { mode: 0o600 }); fs.renameSync(tmp, stateFile()); } catch { /* the sync itself matters more */ }
  return next;
}

/** After the restart that put a brought backup in place: that is now the synced state. */
function settleBrought(): void {
  const st = readState();
  if (!st.bringing) return;
  const s = backupStatus();
  const done = 'lastRestore' in s ? s.lastRestore : null;
  if (done && done.id === st.bringing) {
    patchState(done.ok
      ? { lastSyncedId: st.bringing, lastSyncedBackupAt: checkedAt(st.bringing) ?? st.lastSyncedBackupAt ?? null, fingerprint: dataFingerprint(), bringing: null, newer: null, lastError: null, lastErrorAt: null }
      : { bringing: null, lastError: done.error ?? 'The synced data could not be put in place', lastErrorAt: new Date().toISOString() });
  }
}

/** A backup's time from its checked manifest on this computer, or null. */
function checkedAt(id: string | null | undefined): string | null {
  if (!id) return null;
  try { const b = getBackup(id); return b.checked ? b.at : null; } catch { return null; }
}

const changedHere = (st: SyncState) => !st.lastSyncedId || st.fingerprint !== dataFingerprint();

export interface SyncStatus {
  /** The place that syncs, or null (sync is off). */
  place: { id: string; label: string; type: string } | null;
  lastSyncAt: string | null;
  lastSyncFrom: BackupOrigin | null;
  lastDirection: 'sent' | 'brought' | null;
  /** Something changed on this computer since its last sync. */
  changed: boolean;
  /** The place has newer data from another computer (seen at the last look). */
  newer: (PlaceBackup & { bothChanged: boolean }) | null;
  /** The last try failed: the footer shows the yellow dot. */
  error: { message: string; at: string } | null;
  thisComputer: string;
  running: boolean;
  /** SB3a: another computer is working now (stale: not seen for a while, likely off). */
  otherActive: { computer: string; at: string; lastSyncAt: string | null; stale: boolean } | null;
  /** SB3a: Not now was chosen; nothing syncs until work moves here. */
  standby: boolean;
}

const stale = (m: ActiveMarker) => Date.now() - Date.parse(m.at) > ACTIVE_STALE_MS;
const otherView = (m: ActiveMarker | null | undefined) => m ? { computer: m.computer, at: m.at, lastSyncAt: m.lastSyncAt, stale: stale(m) } : null;

export async function syncStatus(): Promise<SyncStatus> {
  settleBrought();
  const dest = await syncDestination();
  const st = readState();
  const error = st.lastError && st.lastErrorAt && (!st.lastSyncAt || st.lastErrorAt > st.lastSyncAt) ? { message: st.lastError, at: st.lastErrorAt } : null;
  return {
    place: dest ? { id: dest.id, label: dest.label, type: dest.type } : null,
    lastSyncAt: st.lastSyncAt ?? null,
    lastSyncFrom: st.lastSyncFrom ?? null,
    lastDirection: st.lastDirection ?? null,
    changed: dest ? changedHere(st) : false,
    newer: dest ? st.newer ?? null : null,
    error: dest ? error : null,
    thisComputer: thisOrigin().computer,
    running: !!running,
    otherActive: dest ? otherView(st.otherActive) : null,
    standby: dest ? st.standby === true : false,
  };
}

export type SyncReason = 'button' | 'auto' | 'start' | 'quit' | 'agent' | 'signal' | 'release' | 'move';

/** Set at start-up: tells the owner's other computers that are on to sync (returns how many were told). */
let signalOthers: (() => Promise<number>) | null = null;
export function setSyncSignal(fn: (() => Promise<number>) | null): void { signalOthers = fn; }
/** SB3a: asks the owner's other computers that are on to send their newest data and step back. */
let askRelease: (() => Promise<number>) | null = null;
export function setReleaseSignal(fn: (() => Promise<number>) | null): void { askRelease = fn; }
export type SyncResult =
  | { result: 'off' }
  | { result: 'up-to-date' }
  | { result: 'sent'; backupId: string }
  | { result: 'brought'; backupId: string; from: BackupOrigin | null; undoId: string; restart: true }
  | { result: 'both-changed'; there: PlaceBackup; here: { computer: string } }
  | { result: 'other-active'; computer: string; at: string; lastSyncAt: string | null; stale: boolean }
  | { result: 'other-unreachable'; computer: string; lastSyncAt: string | null }
  | { result: 'standby' };

let running: Promise<SyncResult> | null = null;

/** SB2: a sync is running right now (the first computer is still sending its newest data). */
export function syncRunning(): boolean { return !!running; }

/** SB2: this new computer brought the owner's data; the restart puts it in place and settles it. */
export function noteJoined(backupId: string, from: BackupOrigin | null): void {
  patchState({ bringing: backupId, lastSyncAt: new Date().toISOString(), lastSyncFrom: from, lastDirection: 'brought', newer: null, lastError: null, lastErrorAt: null });
}

/**
 * Sync once. `keep` answers the both-changed question: 'here' sends this
 * computer's data (the other stays on the place as a backup), 'there' brings the
 * place's newest (this computer is backed up first by the restore).
 */
export function syncNow(reason: SyncReason = 'button', keep?: 'here' | 'there'): Promise<SyncResult> {
  if (running) return running;
  running = once(reason, keep).then((r) => {
    if ((reason === 'button' || reason === 'move') && (r.result === 'sent' || r.result === 'brought') && signalOthers) void signalOthers().catch(() => 0);
    return r;
  }).finally(() => { running = null; });
  return running;
}

async function once(reason: SyncReason, keep?: 'here' | 'there'): Promise<SyncResult> {
  settleBrought();
  const dest = await syncDestination();
  if (!dest) return { result: 'off' };
  const now = () => new Date().toISOString();
  try {
    const st = readState();
    if (st.bringing) return { result: 'up-to-date' }; // a restart is already on its way
    const mine = thisOrigin().instance;
    const marker = await readActive(dest);
    const other = marker && !marker.released && marker.instance !== mine ? marker : null;
    // SB3a: another computer asked this one to step back: send what changed here, then say so on the place.
    if (reason === 'release') {
      if (!marker || marker.instance !== mine || marker.released) return { result: 'up-to-date' };
      let sentAt = st.lastSyncAt ?? null;
      if (!st.lastSyncedId || st.fingerprint !== dataFingerprint()) {
        const fp = dataFingerprint();
        const backup = await backUpNow('manual');
        if (!backup.checked) throw new BackupError(409, 'not_checked', 'The new backup did not pass its check, so it was not sent');
        await pushToDestination(dest.id, backup.id);
        sentAt = now();
        patchState({ lastSyncedId: backup.id, lastSyncedBackupAt: backup.at, fingerprint: fp, lastSyncAt: sentAt, lastSyncFrom: thisOrigin(), lastDirection: 'sent', lastError: null, lastErrorAt: null });
      }
      await writeActive(dest, true, sentAt);
      return { result: 'sent', backupId: readState().lastSyncedId ?? '' };
    }
    // SB3a: one computer works at a time. Another one is working: say so, and do not sync until work moves here.
    if (other && reason !== 'move') {
      patchState({ otherActive: other, newer: null });
      return { result: 'other-active', ...otherView(other)! };
    }
    if (st.standby && reason !== 'move') { patchState({ otherActive: other }); return { result: 'standby' }; }
    if (reason === 'move' || !other) patchState({ otherActive: null, standby: false });
    // This computer is the one working now (it is open and syncing): keep the marker fresh; on close it steps back.
    const claim = async () => {
      if (reason === 'quit') { await writeActive(dest, true, readState().lastSyncAt ?? null).catch(() => undefined); return; }
      const m = marker;
      if (!m || m.instance !== mine || m.released || Date.now() - Date.parse(m.at) > ACTIVE_REFRESH_MS || reason !== 'auto') await writeActive(dest, false, readState().lastSyncAt ?? null).catch(() => undefined);
    };
    const fingerprint = dataFingerprint();
    const changed = !st.lastSyncedId || st.fingerprint !== fingerprint;
    const list = await listSyncBackups(dest);
    patchState({ lastLookAt: now() });
    const newest = list[0];
    const theirs = !!newest && newest.id !== st.lastSyncedId && newest.origin?.instance !== thisOrigin().instance;

    if (theirs && keep !== 'here') {
      // Never overwrite work silently: both changed, or a computer joining a place that has data, asks.
      if (changed && keep !== 'there') {
        patchState({ newer: { ...newest, bothChanged: true } });
        return { result: 'both-changed', there: newest, here: { computer: thisOrigin().computer } };
      }
      // On close and on the hourly timer Girru does not restart under the owner: it only notes it.
      if (reason === 'quit' || reason === 'auto' || reason === 'agent' || reason === 'signal') { patchState({ newer: { ...newest, bothChanged: false } }); await claim(); return { result: 'up-to-date' }; }
      await bringFromPlace(dest, newest.id);
      // The label beside a backup on the place (its time and computer) is not sealed, so
      // anyone who can write there could dress an old backup up as the newest. Decide by
      // the time inside the backup itself, which the owner's key sealed: never go back.
      const broughtAt = checkedAt(newest.id), syncedAt = checkedAt(st.lastSyncedId) ?? st.lastSyncedBackupAt ?? null;
      if (!broughtAt || (syncedAt && broughtAt <= syncedAt)) {
        patchState({ newer: null });
        throw new BackupError(409, 'not_newer', 'The backup on the place is not newer than this computer\'s last sync, so it was not brought');
      }
      const { undoId } = await requestRestore(newest.id);
      patchState({ bringing: newest.id, lastSyncAt: now(), lastSyncFrom: newest.origin, lastDirection: 'brought', lastError: null, lastErrorAt: null });
      await claim();
      return { result: 'brought', backupId: newest.id, from: newest.origin, undoId, restart: true };
    }

    if (!changed && newest) { patchState({ newer: null }); await claim(); return { result: 'up-to-date' }; }
    if (reason === 'auto' && st.lastSyncAt && Date.now() - new Date(st.lastSyncAt).getTime() < SYNC_EVERY_MS) { await claim(); return { result: 'up-to-date' }; }
    const backup = await backUpNow('manual');
    if (!backup.checked) throw new BackupError(409, 'not_checked', 'The new backup did not pass its check, so it was not sent');
    await pushToDestination(dest.id, backup.id);
    patchState({ lastSyncedId: backup.id, lastSyncedBackupAt: backup.at, fingerprint, lastSyncAt: now(), lastSyncFrom: thisOrigin(), lastDirection: 'sent', newer: null, lastError: null, lastErrorAt: null });
    await claim();
    return { result: 'sent', backupId: backup.id };
  } catch (err) {
    patchState({ lastError: err instanceof Error ? err.message.slice(0, 200) : 'The sync failed', lastErrorAt: now() });
    throw err instanceof BackupError ? err : new BackupError(502, 'sync_failed', err instanceof Error ? err.message.slice(0, 200) : 'The sync failed');
  }
}

/** The timer's step: send when something changed (at most hourly); look at the place every 15 minutes. */
export async function syncTick(nowMs: number = Date.now()): Promise<void> {
  settleBrought();
  if (!(await syncDestination())) return;
  const st = readState();
  const due = !st.lastSyncAt || nowMs - new Date(st.lastSyncAt).getTime() >= SYNC_EVERY_MS;
  const look = !st.lastLookAt || nowMs - new Date(st.lastLookAt).getTime() >= LOOK_EVERY_MS;
  if ((due && changedHere(st)) || look) await syncNow('auto').catch(() => undefined);
}

let timer: NodeJS.Timeout | null = null;
/** On start: bring newer data if nothing changed here (one restart), then keep the timer. */
export function startBackupSync(): void {
  if (timer) return;
  patchState({ standby: false }); // SB3a: each time Girru opens it asks once
  timer = setInterval(() => { void syncTick().catch(() => undefined); }, TICK_MS);
  timer.unref();
  setTimeout(async () => {
    try {
      const r = await syncNow('start');
      if (r.result === 'brought') { const { requestRestart } = await import('../api/restart-request.js'); requestRestart(); }
    } catch { /* noted in the state; the footer shows it */ }
  }, 45_000).unref();
}
export function stopBackupSync(): void { if (timer) { clearInterval(timer); timer = null; } }

/** When Girru closes: send what changed, bounded so closing never hangs. */
export async function syncOnQuit(limitMs = 12_000): Promise<void> {
  stopBackupSync();
  if (!(await syncDestination().catch(() => null))) return;
  await Promise.race([syncNow('quit').catch(() => undefined), new Promise((r) => setTimeout(r, limitMs).unref())]);
}

/** SB3a Not now: this computer works on its own and does not sync until work moves here. */
export function standBy(): { standby: true } { patchState({ standby: true }); return { standby: true }; }

/**
 * SB3a Move work here: the computer that is working sends its newest data and steps back
 * (asked through the computer link), then this computer brings it and works. When that
 * computer does not answer in time, the owner may use the last sync instead (force).
 */
export async function moveHere(force = false): Promise<SyncResult> {
  const dest = await syncDestination();
  if (!dest) return { result: 'off' };
  const mine = thisOrigin().instance;
  const first = await readActive(dest);
  if (!force && first && !first.released && first.instance !== mine) {
    if (askRelease) await askRelease().catch(() => 0);
    const until = Date.now() + MOVE_WAIT_MS;
    let m: ActiveMarker | null = first;
    while (Date.now() < until) {
      await new Promise((r) => setTimeout(r, MOVE_STEP_MS));
      m = await readActive(dest);
      if (!m || m.released || m.instance === mine) break;
    }
    if (m && !m.released && m.instance !== mine) return { result: 'other-unreachable', computer: m.computer, lastSyncAt: m.lastSyncAt };
  }
  return syncNow('move');
}
