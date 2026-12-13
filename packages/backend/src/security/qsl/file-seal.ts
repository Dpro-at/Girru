/**
 * Encrypted files of any size (QSL-01 Q5): AES-256-GCM in 1 MiB chunks.
 *
 * File layout:
 *   "GQF1" | u32 header length | header JSON {v,alg,kid,label,salt}
 *   then per chunk: u32 ciphertext length | ciphertext | 16-byte tag
 *
 * Each file has its own key: HKDF(backup key, 32-byte random salt in the header),
 * so the nonce can simply count chunks (zero bytes + 8-byte index) without ever
 * repeating under a key. Each chunk's additional data binds the header, the chunk
 * index and whether it is the last one. So chunks cannot be reordered, dropped, cut off at the end or moved into
 * another file (the label, e.g. "backup/<id>/data/x.db", is in the header).
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import { ALG, canonicalJson, QslError, requireLabel } from './algorithms.js';
import { deriveKey } from './hkdf.js';

const MAGIC = Buffer.from('GQF1', 'latin1');
export const FILE_CHUNK = 1024 * 1024;
const TAG = 16;
const MAX_HEADER = 4096;

export interface FileSealKey { readonly kid: string; readonly key: Buffer }

function aad(headerBytes: Buffer, index: number, last: boolean): Buffer {
  const idx = Buffer.alloc(9);
  idx.writeBigUInt64BE(BigInt(index), 0);
  idx[8] = last ? 1 : 0;
  return Buffer.concat([headerBytes, idx]);
}
function nonce(index: number): Buffer {
  const n = Buffer.alloc(12);
  n.writeBigUInt64BE(BigInt(index), 4);
  return n;
}
const fileKey = (key: Buffer, salt: Buffer) => deriveKey(key, 'file-seal.chunk', { salt });
function checkKey(k: FileSealKey) {
  if (!Buffer.isBuffer(k?.key) || k.key.length !== 32 || typeof k.kid !== 'string' || !/^[A-Za-z0-9._-]{1,64}$/.test(k.kid)) throw new QslError('bad_key');
}

/** Encrypts `src` into `dest` (created 0600, never overwritten). */
export function sealFile(key: FileSealKey, src: string, dest: string, label: string): void {
  checkKey(key); requireLabel(label);
  const salt = randomBytes(32);
  const fk = fileKey(key.key, salt);
  const headerBytes = Buffer.from(canonicalJson({ v: 1, alg: ALG.A256GCM, kid: key.kid, label, salt: salt.toString('hex') }), 'utf8');
  const input = fs.openSync(src, 'r');
  const output = fs.openSync(dest, 'wx', 0o600);
  try {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(headerBytes.length);
    fs.writeSync(output, Buffer.concat([MAGIC, len, headerBytes]));
    const size = fs.fstatSync(input).size;
    const buf = Buffer.alloc(FILE_CHUNK);
    let index = 0, pos = 0;
    do {
      const n = fs.readSync(input, buf, 0, FILE_CHUNK, pos);
      pos += n;
      // A short read (the file shrank while it was read) also ends the file: never loop on empty reads.
      const last = pos >= size || n < FILE_CHUNK;
      const c = createCipheriv('aes-256-gcm', fk, nonce(index), { authTagLength: TAG });
      c.setAAD(aad(headerBytes, index, last));
      const ct = Buffer.concat([c.update(buf.subarray(0, n)), c.final(), c.getAuthTag()]);
      const l = Buffer.alloc(4); l.writeUInt32BE(ct.length - TAG);
      fs.writeSync(output, Buffer.concat([l, ct]));
      index++;
      if (last) break;
    } while (true);
    buf.fill(0); fk.fill(0);
    fs.fsyncSync(output);
  } catch (err) {
    fk.fill(0);
    fs.closeSync(output); fs.closeSync(input);
    fs.rmSync(dest, { force: true });
    throw err;
  }
  fs.closeSync(output); fs.closeSync(input);
}

/** Reads the header without decrypting (kid and label). */
export function fileSealHeader(file: string): { kid: string; label: string } {
  const fd = fs.openSync(file, 'r');
  try { const { header } = readHeader(fd); return { kid: header.kid as string, label: header.label as string }; } finally { fs.closeSync(fd); }
}
function readHeader(fd: number): { header: Record<string, unknown>; headerBytes: Buffer; offset: number } {
  const head = Buffer.alloc(8);
  if (fs.readSync(fd, head, 0, 8, 0) !== 8 || !head.subarray(0, 4).equals(MAGIC)) throw new QslError('bad_format', 'not an encrypted file');
  const hl = head.readUInt32BE(4);
  if (hl < 2 || hl > MAX_HEADER) throw new QslError('bad_format');
  const headerBytes = Buffer.alloc(hl);
  if (fs.readSync(fd, headerBytes, 0, hl, 8) !== hl) throw new QslError('bad_format');
  let header: Record<string, unknown>;
  try { header = JSON.parse(headerBytes.toString('utf8')); } catch { throw new QslError('bad_format'); }
  if (canonicalJson(header as never) !== headerBytes.toString('utf8') || header.v !== 1 || header.alg !== ALG.A256GCM || typeof header.salt !== 'string' || !/^[0-9a-f]{64}$/.test(header.salt)) throw new QslError('bad_format');
  return { header, headerBytes, offset: 8 + hl };
}

/** True when the file starts like an encrypted file (no check of its contents). */
export function isSealedFile(file: string): boolean {
  try { const fd = fs.openSync(file, 'r'); try { const b = Buffer.alloc(4); return fs.readSync(fd, b, 0, 4, 0) === 4 && b.equals(MAGIC); } finally { fs.closeSync(fd); } } catch { return false; }
}

/** Decrypts `src` into `dest` (0600, never overwritten). Throws QslError and removes `dest` on any failure. */
export function openFile(keys: (kid: string) => FileSealKey | undefined, src: string, dest: string, label: string): void {
  requireLabel(label);
  const input = fs.openSync(src, 'r');
  let output: number | null = null;
  try {
    const { header, headerBytes, offset } = readHeader(input);
    if (header.label !== label) throw new QslError('bad_tag', 'file belongs elsewhere');
    const key = typeof header.kid === 'string' ? keys(header.kid) : undefined;
    if (!key) throw new QslError('unknown_key');
    checkKey(key);
    const fk = fileKey(key.key, Buffer.from(header.salt as string, 'hex'));
    const size = fs.fstatSync(input).size;
    output = fs.openSync(dest, 'wx', 0o600);
    let pos = offset, index = 0;
    const lenBuf = Buffer.alloc(4);
    for (;;) {
      if (fs.readSync(input, lenBuf, 0, 4, pos) !== 4) throw new QslError('bad_format', 'cut off');
      const n = lenBuf.readUInt32BE(0);
      if (n > FILE_CHUNK) throw new QslError('bad_format');
      const body = Buffer.alloc(n + TAG);
      if (fs.readSync(input, body, 0, n + TAG, pos + 4) !== n + TAG) throw new QslError('bad_format', 'cut off');
      pos += 4 + n + TAG;
      const last = pos === size;
      const d = createDecipheriv('aes-256-gcm', fk, nonce(index), { authTagLength: TAG });
      d.setAAD(aad(headerBytes, index, last));
      d.setAuthTag(body.subarray(n));
      let plain: Buffer;
      try { plain = Buffer.concat([d.update(body.subarray(0, n)), d.final()]); } catch { throw new QslError('bad_tag'); }
      fs.writeSync(output, plain);
      index++;
      if (last) break;
    }
    fs.fsyncSync(output);
  } catch (err) {
    if (output !== null) fs.closeSync(output);
    output = null;
    fs.rmSync(dest, { force: true });
    throw err instanceof QslError ? err : new QslError('bad_format');
  } finally {
    if (output !== null) fs.closeSync(output);
    fs.closeSync(input);
  }
}
