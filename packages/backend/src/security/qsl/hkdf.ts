/**
 * Sub-keys with HKDF-SHA256 (RFC 5869). The info string is always
 * "girru-qsl/v1/<purpose>", so keys for different purposes never collide.
 */
import { hkdfSync } from 'node:crypto';
import { QslError, requireLabel } from './algorithms.js';

export const HKDF_INFO_PREFIX = 'girru-qsl/v1/';

export function deriveKey(ikm: Buffer, purpose: string, options: { salt?: Buffer; length?: number } = {}): Buffer {
  requireLabel(purpose, 'purpose');
  const length = options.length ?? 32;
  if (!Buffer.isBuffer(ikm) || ikm.length < 16) throw new QslError('bad_key', 'input key material must be at least 16 bytes');
  if (!Number.isInteger(length) || length < 16 || length > 64) throw new QslError('bad_input', 'length must be 16..64');
  return Buffer.from(hkdfSync('sha256', ikm, options.salt ?? Buffer.alloc(0), Buffer.from(HKDF_INFO_PREFIX + purpose, 'utf8'), length));
}
