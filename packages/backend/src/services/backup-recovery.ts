/**
 * Backup key and recovery code (QSL-01 Q5).
 *
 * Every backup is encrypted with the workspace's backup key, BACKUP_ENCRYPTION_KEY,
 * one of the root secrets (secrets-bootstrap.ts; sealed with the keychain when that
 * is on). The owner's recovery code opens the same key on any computer: the code
 * goes through Argon2id and wraps the backup key; that wrap (useless without the
 * code) is kept in recovery.json and copied into every backup. The code itself is
 * shown once and never stored.
 *
 * Losing both this computer's keys and the recovery code means the backups cannot
 * be opened. Nothing here logs a key or a code.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomInt } from 'node:crypto';
import { dataRoot } from '../config/data-root.js';
import { open, seal, SealingKey } from '../security/qsl/envelope.js';
import { decodePasswordKeyParams, derivePasswordKey, encodePasswordKeyParams, newPasswordKeyParams } from '../security/qsl/password.js';
import { ALG } from '../security/qsl/algorithms.js';
import type { FileSealKey } from '../security/qsl/file-seal.js';

export const RECOVERY_FILE = 'recovery.json';
const PURPOSE = 'backup.recovery';
// Crockford base32 without I, L, O, U: easy to read aloud and write down.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const GROUPS = 6, GROUP = 4; // 24 characters = 120 bits

export interface RecoveryWrap { v: 1; createdAt: string; bekKid: string; kdf: string; wrapped: string }

export class RecoveryError extends Error {
  constructor(readonly code: 'no_backup_key' | 'bad_code' | 'no_recovery' | 'bad_recovery', message: string) { super(message); this.name = 'RecoveryError'; }
}

export const kidOf = (key: Buffer) => `bek-${createHash('sha256').update(key).digest('hex').slice(0, 16)}`;

/** The backup key from the root secrets. */
export function currentBackupKey(env: NodeJS.ProcessEnv = process.env): FileSealKey {
  const hex = env.BACKUP_ENCRYPTION_KEY ?? '';
  if (!/^[0-9a-f]{64}$/i.test(hex)) throw new RecoveryError('no_backup_key', 'The backup key is missing');
  const key = Buffer.from(hex, 'hex');
  return { kid: kidOf(key), key };
}

/** "abcd efgh-…" → canonical 24 characters, with look-alike letters mapped; null when it is not a code. */
export function normalizeRecoveryCode(input: unknown): string | null {
  if (typeof input !== 'string' || input.length > 80) return null;
  const s = input.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return s.length === GROUPS * GROUP && [...s].every((c) => ALPHABET.includes(c)) ? s : null;
}
const formatCode = (s: string) => s.match(new RegExp(`.{${GROUP}}`, 'g'))!.join('-');

async function wrapKeyFor(code: string, kdf: string) {
  return new SealingKey('recovery', await derivePasswordKey(code, decodePasswordKeyParams(kdf)));
}

/** A new recovery code for the current backup key; replaces the previous one. Returns the code (show it once). */
export async function createRecoveryCode(now: Date = new Date()): Promise<{ code: string; createdAt: string }> {
  const bek = currentBackupKey();
  const raw = Array.from({ length: GROUPS * GROUP }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
  const kdf = encodePasswordKeyParams(newPasswordKeyParams());
  const wk = await wrapKeyFor(raw, kdf);
  const wrap: RecoveryWrap = { v: 1, createdAt: now.toISOString(), bekKid: bek.kid, kdf, wrapped: seal(wk, bek.key.toString('hex'), { purpose: PURPOSE, context: [bek.kid] }) };
  wk.destroy();
  const file = path.join(dataRoot(), RECOVERY_FILE);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(wrap, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file);
  return { code: formatCode(raw), createdAt: wrap.createdAt };
}

export function readRecoveryWrap(dir: string = dataRoot()): RecoveryWrap | null {
  try {
    const w = JSON.parse(fs.readFileSync(path.join(dir, RECOVERY_FILE), 'utf8')) as RecoveryWrap;
    return parseRecoveryWrap(w);
  } catch { return null; }
}
export function parseRecoveryWrap(w: unknown): RecoveryWrap | null {
  const r = w as RecoveryWrap;
  if (!r || r.v !== 1 || typeof r.createdAt !== 'string' || typeof r.bekKid !== 'string' || !/^bek-[0-9a-f]{16}$/.test(r.bekKid) || typeof r.kdf !== 'string' || typeof r.wrapped !== 'string') return null;
  return { v: 1, createdAt: r.createdAt, bekKid: r.bekKid, kdf: r.kdf, wrapped: r.wrapped };
}

/** Whether a recovery code exists and still opens the current backup key. */
export function recoveryStatus(): { hasCode: boolean; createdAt: string | null; current: boolean } {
  const w = readRecoveryWrap();
  let kid: string | null = null;
  try { kid = currentBackupKey().kid; } catch { /* no key yet */ }
  return { hasCode: !!w, createdAt: w?.createdAt ?? null, current: !!w && w.bekKid === kid };
}

/** The backup key a wrap holds, opened with the owner's recovery code. */
export async function openWithRecoveryCode(wrap: RecoveryWrap, codeInput: unknown): Promise<FileSealKey> {
  const code = normalizeRecoveryCode(codeInput);
  if (!code) throw new RecoveryError('bad_code', 'That is not a recovery code');
  let hex: string;
  const wk = await wrapKeyFor(code, wrap.kdf);
  try { hex = open(() => wk, wrap.wrapped, { purpose: PURPOSE, context: [wrap.bekKid], allow: [ALG.A256GCM] }).toString('utf8'); }
  catch { throw new RecoveryError('bad_code', 'The recovery code does not open this backup'); }
  finally { wk.destroy(); }
  const key = Buffer.from(hex, 'hex');
  if (key.length !== 32 || kidOf(key) !== wrap.bekKid) throw new RecoveryError('bad_recovery', 'The backup key does not match');
  return { kid: wrap.bekKid, key };
}
