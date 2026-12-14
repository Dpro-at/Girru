/**
 * QSL algorithm list and shared helpers.
 *
 * A closed list: an id that is not here is refused everywhere (fail closed).
 * Each id names standard primitives only (NIST FIPS 197/203/204, RFC 5869,
 * RFC 7748/8032, RFC 9106); QSL adds no new primitive, only how they are
 * combined and labelled.
 */

export const QSL_VERSION = 1 as const;

export const ALG = Object.freeze({
  /** AES-256-GCM, 96-bit nonce, 128-bit tag (data at rest). */
  A256GCM: 'A256GCM',
  /** HKDF with SHA-256 (RFC 5869): sub-keys. */
  HKDF_SHA256: 'HKDF-SHA256',
  /** Hybrid key encapsulation: X25519 (RFC 7748) + ML-KEM-768 (FIPS 203). */
  X25519_MLKEM768: 'X25519+MLKEM768',
  /** Hybrid key encapsulation: X25519 + ML-KEM-1024 (FIPS 203, category 5); team keys. */
  X25519_MLKEM1024: 'X25519+MLKEM1024',
  /** Composite signature: Ed25519 (RFC 8032) + ML-DSA-65 (FIPS 204); both must verify. */
  ED25519_MLDSA65: 'ED25519+MLDSA65',
  /** Composite signature: Ed25519 + ML-DSA-87 (FIPS 204, category 5); team keys. */
  ED25519_MLDSA87: 'ED25519+MLDSA87',
  /** Composite signature: ECDSA P-256/SHA-256 + ML-DSA-65; for keys held by phone hardware. */
  P256_MLDSA65: 'P256+MLDSA65',
  /** Argon2id password hashing (RFC 9106). */
  ARGON2ID: 'ARGON2ID',
} as const);

export type AlgId = (typeof ALG)[keyof typeof ALG];
export type AlgKind = 'aead' | 'kdf' | 'kem' | 'sig' | 'pwhash';

export const REGISTRY: Readonly<Record<AlgId, { kind: AlgKind; postQuantum: boolean }>> = Object.freeze({
  [ALG.A256GCM]: { kind: 'aead', postQuantum: true },
  [ALG.HKDF_SHA256]: { kind: 'kdf', postQuantum: true },
  [ALG.X25519_MLKEM768]: { kind: 'kem', postQuantum: true },
  [ALG.X25519_MLKEM1024]: { kind: 'kem', postQuantum: true },
  [ALG.ED25519_MLDSA65]: { kind: 'sig', postQuantum: true },
  [ALG.ED25519_MLDSA87]: { kind: 'sig', postQuantum: true },
  [ALG.P256_MLDSA65]: { kind: 'sig', postQuantum: true },
  [ALG.ARGON2ID]: { kind: 'pwhash', postQuantum: true },
});

export type QslErrorCode =
  | 'unknown_alg' // not in the list
  | 'downgrade' // known, but not allowed here (weaker or other suite)
  | 'bad_format' // malformed text, wrong lengths, extra fields
  | 'bad_tag' // AEAD authentication failed (tampered, swapped, wrong key or context)
  | 'bad_signature' // a signature part did not verify
  | 'unknown_key' // no key for this key id
  | 'bad_key' // key of the wrong size or type
  | 'key_exhausted' // too many seals with one key: rotate
  | 'bad_input'; // caller error (empty label, invalid context)

/** Every QSL failure. Messages never contain key material or plaintext. */
export class QslError extends Error {
  constructor(readonly code: QslErrorCode, message?: string) {
    super(message ? `${code}: ${message}` : code);
    this.name = 'QslError';
  }
}

/** Checks that `alg` is a known id of the expected kind and allowed by the caller's policy. */
export function requireAlg(alg: unknown, kind: AlgKind, allow: readonly string[]): AlgId {
  if (typeof alg !== 'string' || !Object.prototype.hasOwnProperty.call(REGISTRY, alg)) throw new QslError('unknown_alg');
  if (REGISTRY[alg as AlgId].kind !== kind) throw new QslError('unknown_alg', `not a ${kind} algorithm`);
  if (!allow.includes(alg)) throw new QslError('downgrade', `${alg} is not allowed here`);
  return alg as AlgId;
}

// ---------- encoding ----------

export const b64url = (b: Buffer | Uint8Array): string => Buffer.from(b).toString('base64url');

/** Strict base64url decoding: only the alphabet, no padding, exact round trip, optional exact length. */
export function fromB64url(text: unknown, length?: number): Buffer {
  if (typeof text !== 'string' || !/^[A-Za-z0-9_-]*$/.test(text)) throw new QslError('bad_format');
  const out = Buffer.from(text, 'base64url');
  if (out.toString('base64url') !== text) throw new QslError('bad_format');
  if (length !== undefined && out.length !== length) throw new QslError('bad_format');
  return out;
}

export type Json = string | number | boolean | null | readonly Json[] | { readonly [k: string]: Json };

/**
 * Canonical JSON: object keys sorted, no whitespace, only finite numbers.
 * Used for additional data and signed text so both sides build the same bytes.
 */
export function canonicalJson(value: Json): string {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new QslError('bad_input', 'non-finite number');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v)).join(',')}]`;
  if (typeof value === 'object') {
    const obj = value as { readonly [k: string]: Json };
    return `{${Object.keys(obj).sort().map((k) => {
      if (obj[k] === undefined) throw new QslError('bad_input', 'undefined value');
      return `${JSON.stringify(k)}:${canonicalJson(obj[k])}`;
    }).join(',')}}`;
  }
  throw new QslError('bad_input', 'unsupported value');
}

/** Purpose and label text: short, lowercase, dotted or slashed words (e.g. "settings.api-key"). */
export function requireLabel(label: unknown, what = 'label'): string {
  if (typeof label !== 'string' || !/^[a-z0-9][a-z0-9._/-]{0,95}$/.test(label)) throw new QslError('bad_input', `invalid ${what}`);
  return label;
}

/** Parses JSON that must be a plain object with exactly these keys. */
export function parseExactObject(text: string, keys: readonly string[]): Record<string, unknown> {
  let value: unknown;
  try { value = JSON.parse(text); } catch { throw new QslError('bad_format'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new QslError('bad_format');
  const got = Object.keys(value as object).sort();
  const want = [...keys].sort();
  if (got.length !== want.length || got.some((k, i) => k !== want[i])) throw new QslError('bad_format');
  return value as Record<string, unknown>;
}
