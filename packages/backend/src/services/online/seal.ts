/**
 * REMOTE-DB-01: every file that leaves the computer for the owner's server is locked
 * with the owner's online key (AES-256-GCM). The server only ever holds locked bytes.
 *
 * File layout: "GRO1" | key id (8 bytes) | iv (12) | tag (16) | gzip(JSON) encrypted.
 * The file's own name on the server is bound in as additional data, so a file
 * renamed or moved to another computer's folder does not open.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';

const MAGIC = Buffer.from('GRO1');
const IV = 12, TAG = 16, KID = 8;
/** A locked file is never larger than this (a batch is at most 2000 rows). */
export const MAX_SEALED = 64 * 1024 * 1024;

export class SealError extends Error {
  constructor(public code: 'wrong_key' | 'damaged') { super(code === 'wrong_key' ? 'online_wrong_key' : 'online_file_damaged'); }
}

/** A short, public id of the key, so a computer can tell "not my key" from "damaged". */
export function keyIdOf(key: Buffer): Buffer {
  return createHash('sha256').update('girru-online-key-id').update(key).digest().subarray(0, KID);
}

export function newOnlineKey(): Buffer { return randomBytes(32); }

export function seal(key: Buffer, name: string, value: unknown): Buffer {
  return sealBytes(key, name, gzipSync(Buffer.from(JSON.stringify(value), 'utf8')));
}

/** Lock raw bytes (a piece of the full copy, already compressed or not). */
export function sealBytes(key: Buffer, name: string, bytes: Buffer): Buffer {
  if (key.length !== 32) throw new Error('online_key_invalid');
  const iv = randomBytes(IV);
  const c = createCipheriv('aes-256-gcm', key, iv, { authTagLength: TAG });
  c.setAAD(Buffer.from(name, 'utf8'));
  const body = Buffer.concat([c.update(bytes), c.final()]);
  return Buffer.concat([MAGIC, keyIdOf(key), iv, c.getAuthTag(), body]);
}

export function open<T = unknown>(key: Buffer, name: string, data: Buffer): T {
  const plain = openBytes(key, name, data);
  try { return JSON.parse(gunzipSync(plain, { maxOutputLength: 512 * 1024 * 1024 }).toString('utf8')) as T; }
  catch { throw new SealError('damaged'); }
}

export function openBytes(key: Buffer, name: string, data: Buffer): Buffer {
  if (data.length < MAGIC.length + KID + IV + TAG || data.length > MAX_SEALED || !data.subarray(0, 4).equals(MAGIC)) throw new SealError('damaged');
  let o = 4;
  const kid = data.subarray(o, o += KID);
  if (!kid.equals(keyIdOf(key))) throw new SealError('wrong_key');
  const iv = data.subarray(o, o += IV);
  const tag = data.subarray(o, o += TAG);
  try {
    const d = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: TAG });
    d.setAAD(Buffer.from(name, 'utf8'));
    d.setAuthTag(tag);
    return Buffer.concat([d.update(data.subarray(o)), d.final()]);
  } catch { throw new SealError('damaged'); }
}
