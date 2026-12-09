/**
 * Root secrets sealed with a key from the OS keychain (QSL-01 Q3).
 *
 * The desktop app keeps one 32-byte install root key (IRK) in the OS keychain
 * (Electron safeStorage) and hands it to the backend over the private IPC
 * channel at start. The backend derives a wrap key from it (HKDF) and keeps
 * its root secrets in `<data dir>/secrets.sealed`, a gq1 record, instead of
 * the plain `secrets.env`. Without the keychain the file cannot be opened:
 * a copied data folder or a stolen disk does not carry the keys.
 *
 * Nothing here prints a value. Failures throw SecretsSealedError, which names
 * no secret.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { deriveKey } from '../security/qsl/hkdf.js';
import { open, seal, SealingKey } from '../security/qsl/envelope.js';
import { ALG } from '../security/qsl/algorithms.js';

export const SEALED_FILE_NAME = 'secrets.sealed';
/** Keys carried from the owner's first computer (backup join), applied on the next sealed start. */
export const CARRIED_FILE_NAME = 'secrets.carried.json';
const PURPOSE = 'secrets.root';
const CONTEXT = ['girru', 'secrets.sealed', '1'];
const KID = 'irk-1';

export class SecretsSealedError extends Error {
  constructor(message: string) { super(message); this.name = 'SecretsSealedError'; }
}

export const sealedFilePath = (dataDir: string) => path.join(dataDir, SEALED_FILE_NAME);

function wrapKey(irk: Buffer): SealingKey {
  if (!Buffer.isBuffer(irk) || irk.length !== 32) throw new SecretsSealedError('The keychain key has the wrong size.');
  return new SealingKey(KID, deriveKey(irk, PURPOSE));
}

/** Text in KEY=VALUE lines → sealed file text. */
export function sealSecrets(irk: Buffer, values: ReadonlyMap<string, string>): string {
  const key = wrapKey(irk);
  try {
    const text = [...values].map(([k, v]) => `${k}=${v}`).join('\n') + '\n';
    return seal(key, text, { purpose: PURPOSE, context: CONTEXT }) + '\n';
  } finally { key.destroy(); }
}

/** Sealed file text → values. Throws SecretsSealedError when the key does not open it. */
export function openSecrets(irk: Buffer, fileText: string): Map<string, string> {
  const key = wrapKey(irk);
  let plain: Buffer;
  try {
    plain = open(() => key, fileText.trim(), { purpose: PURPOSE, context: CONTEXT, allow: [ALG.A256GCM] });
  } catch {
    throw new SecretsSealedError(`${SEALED_FILE_NAME} cannot be opened with this computer's keychain key. It may come from another computer or user, or it was changed.`);
  } finally { key.destroy(); }
  const out = new Map<string, string>();
  for (const line of plain.toString('utf8').split('\n')) {
    const eq = line.indexOf('=');
    if (eq > 0) out.set(line.slice(0, eq), line.slice(eq + 1));
  }
  plain.fill(0);
  return out;
}

/** Write through a 0600 temp file and rename (no partial file). */
export function writePrivateFileAtomic(file: string, text: string): void {
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  const fd = fs.openSync(tmp, 'wx', 0o600);
  try { fs.writeSync(fd, text); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, file);
  if (process.platform !== 'win32') fs.chmodSync(file, 0o600);
}

/** Overwrite a plain secrets file with zeros, then remove it. */
export function shredFile(file: string): void {
  try {
    const size = fs.statSync(file).size;
    const fd = fs.openSync(file, 'r+');
    try { fs.writeSync(fd, Buffer.alloc(size)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  } catch { /* gone already, or not writable: removed below */ }
  fs.rmSync(file, { force: true });
}
