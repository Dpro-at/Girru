/**
 * SYNC-BACKUP-01 board SB2: a new computer joins and brings the owner's data.
 *
 * The owner signs in on the new computer and their first computer says Allow (the
 * existing computer pairing, with the same code on both screens). On Allow the first
 * computer sends its newest data to the sync place; then, asked by the new computer
 * over the sealed computer link (end to end, only between the two pinned computers),
 * it hands over three things once: where the sync place is, its sign-in, and the
 * keys that open the data. The sync place and Girru's servers never see a key.
 * The new computer brings the newest backup from the place (checked against the key),
 * puts it in place with the existing restore, and only after that restore succeeded
 * are the carried keys written into its secrets.env (see backups.ts settleJoin).
 */
import fs from 'node:fs';
import path from 'node:path';
import { dataRoot } from '../config/data-root.js';
import { getKeyManager } from '../encryption/key-manager.js';
import { BackupError, CARRIED_OPTIONAL, CARRIED_SECRETS, JOIN_FILE, requestRestore } from './backups.js';
import { bringFromPlace, listSyncBackups, placeKeyId, placeSignIn, syncDestination, withPlaceSignIn, writeActive, type BackupOrigin, type Destination } from './backup-destinations.js';
import { noteJoined, syncRunning } from './backup-sync.js';
import { readOwnLink } from '../accounts/joined-principal.js';

export interface Handover {
  version: 1;
  place: { id: string; type: string; label: string; config: Record<string, string> };
  signIn: Record<string, string>;
  backup: { id: string; createdAt: string; origin: BackupOrigin | null };
  dataKey: { id: string; key: string };
  secrets: Record<string, string>;
}
export type HandoverAnswer = Handover | { wait: true };

/** The first computer: what the owner's new computer needs, or wait while the newest data is still being sent. */
export async function handoverPackage(): Promise<HandoverAnswer> {
  const dest = await syncDestination();
  if (!dest) throw new BackupError(409, 'sync_off', 'No place syncs on that computer');
  if (syncRunning()) return { wait: true };
  const newest = (await listSyncBackups(dest))[0];
  if (!newest) throw new BackupError(409, 'nothing_to_bring', 'The sync place has no data yet');
  const keyId = await placeKeyId(dest, newest.id);
  const key = await getKeyManager().getKey(keyId);
  const secrets: Record<string, string> = {};
  for (const name of CARRIED_SECRETS) {
    const v = process.env[name];
    if (!v) throw new BackupError(409, 'no_keys', 'This computer’s keys could not be read');
    secrets[name] = v;
  }
  for (const name of CARRIED_OPTIONAL) { const v = process.env[name]; if (v) secrets[name] = v; }
  return {
    version: 1,
    place: { id: dest.id, type: dest.type, label: dest.label, config: { ...dest.config } },
    signIn: await placeSignIn(dest),
    backup: { id: newest.id, createdAt: newest.createdAt, origin: newest.origin },
    dataKey: { id: keyId, key: Buffer.from(key).toString('base64') },
    secrets,
  };
}

const text = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;
const strings = (v: unknown, maxKeys: number, maxLen: number): v is Record<string, string> =>
  !!v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length <= maxKeys
  && Object.entries(v as Record<string, unknown>).every(([k, x]) => /^[A-Za-z0-9_.-]{1,64}$/.test(k) && typeof x === 'string' && x.length <= maxLen);

function checked(raw: unknown): Handover {
  const h = raw as Partial<Handover> | null;
  const bad = () => new BackupError(502, 'handover_invalid', 'Your other computer sent something Girru does not understand');
  if (!h || typeof h !== 'object' || h.version !== 1) throw bad();
  const { place, signIn, backup, dataKey, secrets } = h;
  if (!place || !text(place.id, 64) || !text(place.type, 32) || !text(place.label, 120) || !strings(place.config, 40, 4096)) throw bad();
  if (!strings(signIn, 20, 16_384)) throw bad();
  if (!backup || !text(backup.id, 80) || !text(backup.createdAt, 40)) throw bad();
  const origin = backup.origin && typeof backup.origin === 'object' && text(backup.origin.computer, 80) && text(backup.origin.instance, 64) ? { computer: backup.origin.computer, instance: backup.origin.instance } : null;
  if (!dataKey || !text(dataKey.id, 128) || !text(dataKey.key, 64) || Buffer.from(dataKey.key, 'base64').length !== 32) throw bad();
  if (!secrets || typeof secrets !== 'object') throw bad();
  for (const name of CARRIED_SECRETS) { const v = (secrets as Record<string, unknown>)[name]; if (typeof v !== 'string' || v.length < 32 || v.length > 512 || !/^[\x21-\x7e]+$/.test(v)) throw bad(); }
  const optional = CARRIED_OPTIONAL.filter((n) => (secrets as Record<string, unknown>)[n] !== undefined);
  for (const name of optional) { const v = (secrets as Record<string, unknown>)[name]; if (typeof v !== 'string' || !/^[0-9a-fA-F]{64}$/.test(v)) throw bad(); }
  return { version: 1, place, signIn, backup: { id: backup.id, createdAt: backup.createdAt, origin }, dataKey, secrets: Object.fromEntries([...CARRIED_SECRETS, ...optional].map((n) => [n, (secrets as Record<string, string>)[n]])) };
}

/**
 * The new computer: bring the newest backup with what the first computer handed over,
 * then ask for the restore (this computer is backed up first). Girru restarts into it.
 */
export async function joinFromHandover(raw: unknown, ownerId: string): Promise<{ backupId: string; from: BackupOrigin | null; undoId: string }> {
  const h = checked(raw);
  const key = Buffer.from(h.dataKey.key, 'base64');
  const joinFile = path.join(dataRoot(), JOIN_FILE);
  try {
    const dest = { id: h.place.id, type: h.place.type, label: h.place.label, config: h.place.config, credentialId: null, enabled: true, createdAt: new Date().toISOString(), sync: true } as Destination;
    await withPlaceSignIn(ownerId, dest, h.signIn, (d) => bringFromPlace(d, h.backup.id, {
      async getKey(id: string) { if (id !== h.dataKey.id) throw new Error('Key not found'); return Buffer.from(key); },
    }));
    // The keys wait beside the restore marker; they are written only if this exact backup goes in place.
    // This computer's own account link: the restored one names the other computer until it is given back.
    const link = await readOwnLink(ownerId).catch(() => null);
    fs.writeFileSync(joinFile, JSON.stringify({ backupId: h.backup.id, secrets: h.secrets, ...(link ? { link } : {}) }), { mode: 0o600 });
    let undoId: string;
    try { ({ undoId } = await requestRestore(h.backup.id, { backupKeyHex: h.secrets.BACKUP_ENCRYPTION_KEY })); }
    catch (err) { fs.rmSync(joinFile, { force: true }); throw err; }
    noteJoined(h.backup.id, h.backup.origin);
    // SB2d/SB3a: this computer works now; the first computer waits until work moves back.
    await withPlaceSignIn(ownerId, dest, h.signIn, (d) => writeActive(d, false, new Date().toISOString())).catch(() => undefined);
    return { backupId: h.backup.id, from: h.backup.origin, undoId };
  } finally { key.fill(0); }
}
