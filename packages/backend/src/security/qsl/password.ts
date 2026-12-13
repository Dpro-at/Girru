/**
 * Password keys with Argon2id (RFC 9106), e.g. for a future Vault unlock.
 *
 * The parameters are stored next to the wrapped data as text
 * ("gqa1:" + base64url(JSON {v, alg, m, t, p, s})). When they are read back
 * they must meet the minimum below: weaker stored parameters are refused
 * (downgrade), so a changed record cannot make a password cheap to guess.
 * Defaults follow RFC 9106 §4 option 2 (64 MiB, 3 passes, 4 lanes).
 */
import { randomBytes } from 'node:crypto';
import { ALG, QSL_VERSION, QslError, b64url, fromB64url, parseExactObject, requireAlg } from './algorithms.js';
import { argon2id } from './node-pq.js';

const PREFIX = 'gqa1:';
export const ARGON2_DEFAULTS = Object.freeze({ memoryKiB: 65536, passes: 3, parallelism: 4 });
/** Lowest accepted: OWASP minimum for Argon2id (19 MiB, 2 passes). */
export const ARGON2_MINIMUM = Object.freeze({ memoryKiB: 19456, passes: 2, parallelism: 1 });
const MAXIMUM = Object.freeze({ memoryKiB: 4 * 1024 * 1024, passes: 64, parallelism: 64 });

export interface PasswordKeyParams { readonly memoryKiB: number; readonly passes: number; readonly parallelism: number; readonly salt: Buffer }

export function newPasswordKeyParams(overrides: Partial<Omit<PasswordKeyParams, 'salt'>> = {}): PasswordKeyParams {
  const p = { ...ARGON2_DEFAULTS, ...overrides, salt: randomBytes(16) };
  checkParams(p);
  return p;
}

function checkParams(p: PasswordKeyParams): void {
  for (const k of ['memoryKiB', 'passes', 'parallelism'] as const) {
    if (!Number.isInteger(p[k]) || p[k] > MAXIMUM[k]) throw new QslError('bad_format', `invalid ${k}`);
    if (p[k] < ARGON2_MINIMUM[k]) throw new QslError('downgrade', `${k} below the minimum`);
  }
  if (p.memoryKiB < 8 * p.parallelism) throw new QslError('bad_format', 'memory too small for lanes');
  if (!Buffer.isBuffer(p.salt) || p.salt.length < 16) throw new QslError('bad_format', 'salt must be at least 16 bytes');
}

export function encodePasswordKeyParams(p: PasswordKeyParams): string {
  checkParams(p);
  return PREFIX + b64url(Buffer.from(JSON.stringify({ v: QSL_VERSION, alg: ALG.ARGON2ID, m: p.memoryKiB, t: p.passes, p: p.parallelism, s: b64url(p.salt) }), 'utf8'));
}

export function decodePasswordKeyParams(text: string): PasswordKeyParams {
  if (typeof text !== 'string' || !text.startsWith(PREFIX)) throw new QslError('bad_format');
  const r = parseExactObject(fromB64url(text.slice(PREFIX.length)).toString('utf8'), ['v', 'alg', 'm', 't', 'p', 's']);
  if (r.v !== QSL_VERSION) throw new QslError('unknown_alg');
  requireAlg(r.alg, 'pwhash', [ALG.ARGON2ID]);
  const p = { memoryKiB: r.m as number, passes: r.t as number, parallelism: r.p as number, salt: fromB64url(r.s) };
  checkParams(p);
  return p;
}

/** A 32-byte key from a password. The password is never stored or logged. */
export async function derivePasswordKey(password: string, params: PasswordKeyParams): Promise<Buffer> {
  if (typeof password !== 'string' || password.length === 0) throw new QslError('bad_input', 'empty password');
  checkParams(params);
  return argon2id({ message: Buffer.from(password.normalize('NFC'), 'utf8'), nonce: params.salt, parallelism: params.parallelism, tagLength: 32, memory: params.memoryKiB, passes: params.passes });
}
