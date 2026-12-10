/**
 * Security status (QSL-01 Q11): one plain row per protection for Settings › Security › Status
 * and the read-only MCP tool security_status. Built only from what Girru already knows; it
 * stores nothing new except the time and result of the last self-check (in memory).
 *
 * Rules: the answer never holds a key, a secret, an item or device id, a folder path or an
 * account name. Algorithm names appear only in `details`, asked for on purpose.
 */
import { legacyAtRestRefused } from '../config/at-rest-state.js';
import { secretsCustody } from '../config/secrets-custody-state.js';
import { recoveryStatus } from '../services/backup-recovery.js';
import { readG2Peers } from '../devices/transport.js';
import { readG2Phones } from '../phone/suite-lock.js';
import { STORE_INDEX_KEYS, UPDATE_SIGNING_PINNED } from './qsl/trust-roots.js';
import { runQslSelfTest } from './qsl/self-test.js';
import { vaultStatus } from '../vault/store.js';

export type SecurityState = 'protected' | 'needs_you' | 'off' | 'weaker' | 'not_yet' | 'failed';
export type SecurityRowId = 'check' | 'keys' | 'data' | 'backups' | 'computers' | 'phones' | 'store' | 'vault' | 'memory';
export interface SecurityRow {
  id: SecurityRowId;
  state: SecurityState;
  /** One plain sentence, shown under the row's name. */
  words: string;
  /** The Settings place that changes it (never a path on disk). */
  open?: string;
  /** Only when asked for: label → value, standards by name. */
  details?: Array<[string, string]>;
}
export interface SecurityStatus {
  summary: 'protected' | 'needs_you' | 'failed';
  checkedAt: string | null;
  items: SecurityRow[];
}
/** What the caller knows about linked computers and phones (names are shown to the owner only). */
export interface LinkFacts { computers: Array<{ id: string; name: string }>; phones: Array<{ id: string; name: string }> }

const DAY = 24 * 60 * 60 * 1000;
let last: { at: number; ok: boolean } | null = null;

/** Runs the local self-check (a round trip of each lock with test data). Nothing leaves the computer. */
export function checkNow(now: number = Date.now()): { at: string; ok: boolean } {
  const r = runQslSelfTest();
  last = { at: now, ok: r.ok };
  return { at: new Date(now).toISOString(), ok: r.ok };
}
/** The last check, run first when there is none or it is older than a day. */
function lastCheck(now: number): { at: number; ok: boolean } {
  if (!last || now - last.at > DAY) checkNow(now);
  return last!;
}
/** Tests only. */
export function resetSecurityCheck(): void { last = null; }

const KEEPER: Record<string, string> = { darwin: 'macOS Keychain', win32: 'Windows data protection', linux: 'the system keyring' };
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

export function securityStatus(facts: LinkFacts, opts: { details?: boolean; now?: number; platform?: string } = {}): SecurityStatus {
  const now = opts.now ?? Date.now();
  const platform = opts.platform ?? process.platform;
  const items: SecurityRow[] = [];
  const add = (row: SecurityRow, details: Array<[string, string]>) => items.push(opts.details ? { ...row, details } : row);
  const AES = 'AES-256-GCM, a key per purpose (HKDF-SHA256)';

  const check = lastCheck(now);
  if (!check.ok) add({ id: 'check', state: 'failed', words: 'A lock test failed on this computer. Nothing was changed or deleted.' },
    [['Self-check', 'Failed'], ['What to do', 'Quit and open Girru again; if it stays, restore the last backup']]);

  const custody = secretsCustody();
  add(custody === 'keychain'
    ? { id: 'keys', state: 'protected', words: 'Locked with this computer’s keychain', open: 'keys' }
    : { id: 'keys', state: 'weaker', words: 'Kept in a file on this computer (keychain not available here)', open: 'keys' },
  [['Encryption', AES], ['Key kept in', custody === 'keychain' ? (KEEPER[platform] ?? 'the system keychain') : 'A file only your account can read']]);

  const moved = legacyAtRestRefused();
  add(moved
    ? { id: 'data', state: 'protected', words: 'Approvals, phones and tasks are encrypted on this computer' }
    : { id: 'data', state: 'weaker', words: 'Encrypted · some older values are still in the older format' },
  [['Encryption', AES], ['Older format', moved ? 'Refused' : 'Still read until moved']]);

  const rc = recoveryStatus(now);
  add(rc.current
    ? { id: 'backups', state: 'protected', words: `Encrypted · recovery code made ${day(rc.createdAt!)}`, open: 'backups' }
    : rc.hasCode
      ? { id: 'backups', state: 'needs_you', words: 'Encrypted · the recovery code is for an older key — make a new one', open: 'backups' }
      : { id: 'backups', state: 'needs_you', words: 'Encrypted · no recovery code yet', open: 'backups' },
  [['Encryption', 'AES-256-GCM in 1 MiB chunks, each bound to its place'], ['Recovery code', rc.current ? 'Made' : 'Not made'], ['Code unlock', 'Argon2id']]);

  const g2 = readG2Peers();
  const older = facts.computers.filter((c) => !g2.has(c.id));
  add(!facts.computers.length
    ? { id: 'computers', state: 'off', words: 'No other computers linked', open: 'computers' }
    : older.length
      ? { id: 'computers', state: 'needs_you', words: `${names(older)} ${older.length === 1 ? 'uses' : 'use'} the older link — update Girru there`, open: 'computers' }
      : { id: 'computers', state: 'protected', words: 'Protected end to end', open: 'computers' },
  [['Key exchange', 'X25519 + ML-KEM-768 (NIST FIPS 203), together'], ['Signatures', 'P-256 + ML-DSA-65 (NIST FIPS 204), both must match'],
    ['Older computers', older.length ? `${names(older)}: P-256 only until it updates` : 'None']]);

  const g2p = readG2Phones();
  const olderPhones = facts.phones.filter((p) => !g2p.has(p.id));
  add(!facts.phones.length
    ? { id: 'phones', state: 'off', words: 'No phone paired', open: 'phone' }
    : olderPhones.length
      ? { id: 'phones', state: 'weaker', words: `Protected end to end · ${names(olderPhones)} uses the older method until its app updates`, open: 'phone' }
      : { id: 'phones', state: 'protected', words: 'Protected end to end', open: 'phone' },
  [['Key exchange', 'ECDH P-256 + ML-KEM-768 (NIST FIPS 203)'], ['Phone identity', 'P-256 in the phone’s secure chip']]);

  const storeSigned = STORE_INDEX_KEYS.some((k) => !k.revoked);
  add(storeSigned && UPDATE_SIGNING_PINNED
    ? { id: 'store', state: 'protected', words: 'Store apps and updates are checked before they install' }
    : storeSigned
      ? { id: 'store', state: 'not_yet', words: 'Store apps are checked · updates are not signed yet' }
      : { id: 'store', state: 'not_yet', words: 'Store and update signatures are not checked yet' },
  [['Signatures', 'Ed25519 + ML-DSA-65 (NIST FIPS 204), both must match'], ['Store', storeSigned ? 'Checked' : 'Not yet'], ['Updates', UPDATE_SIGNING_PINNED ? 'Checked' : 'Not yet']]);

  const v = vaultStatus();
  add(v.exists
    ? { id: 'vault', state: 'protected', words: `Set up · locks after ${v.lockMinutes} minute${v.lockMinutes === 1 ? '' : 's'}`, open: 'vault' }
    : { id: 'vault', state: 'off', words: 'Not set up', open: 'vault' },
  [['Unlock', 'Argon2id passphrase'], ['Items', 'AES-256-GCM, a key per item'], ['Sharing', 'X25519 + ML-KEM-768, signed with Ed25519 + ML-DSA-65']]);

  // Memory encryption is not offered in this build yet (QSL-01 Q9 seals it once it is turned on).
  add({ id: 'memory', state: 'off', words: 'Not encrypted on disk', open: 'memory' },
    [['When turned on', 'AES-256-GCM per value (gq1)'], ['Now', 'Off']]);

  const states = new Set(items.map((i) => i.state));
  return {
    summary: states.has('failed') ? 'failed' : states.has('needs_you') ? 'needs_you' : 'protected',
    checkedAt: new Date(check.at).toISOString(),
    items,
  };
}

function names(list: Array<{ name: string }>): string {
  const n = list.map((x) => (x.name || 'A computer').replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(0, 60));
  return n.length <= 2 ? n.join(' and ') : `${n[0]} and ${n.length - 1} more`;
}
