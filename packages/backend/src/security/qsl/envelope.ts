/**
 * gq1: the one encrypted-record format of QSL (data at rest).
 *
 *   text = "gq1:" + base64url(JSON {v, alg, kid, n, c, t})
 *   AAD  = canonical JSON ["girru-qsl", v, purpose, kid, alg, context]
 *
 * - The purpose (e.g. "settings.api-key") and context (e.g. owner, table,
 *   row, field) are not stored; the reader must supply the same values, so a
 *   record copied to another row, field or purpose fails (bad_tag).
 * - alg and kid are inside the AAD: editing them breaks the tag. The reader
 *   also gives the list of algorithms it accepts: anything else is refused
 *   as unknown_alg / downgrade before any decryption.
 * - Nonces: 96 random bits per seal. Each SealingKey counts its seals and
 *   refuses after maxSeals (default 2^32, NIST SP 800-38D limit for random
 *   nonces): rotate to a new key id long before that.
 * - No plaintext fallback: open() either returns the plaintext or throws.
 *
 * Generalises memory/encryption/envelope.ts (same rules); nothing uses it yet.
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import {
  ALG, QSL_VERSION, QslError, b64url, canonicalJson, fromB64url, parseExactObject, requireAlg, requireLabel, type Json,
} from './algorithms.js';

export const GQ1_PREFIX = 'gq1:';
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;
export const DEFAULT_MAX_SEALS = 2 ** 32;
const KID = /^[A-Za-z0-9._-]{1,64}$/;

/** A 32-byte data key with its id. Keeps its own copy of the key; destroy() wipes it. */
export class SealingKey {
  #key: Buffer;
  #seals = 0;
  readonly maxSeals: number;

  constructor(readonly kid: string, key: Buffer, options: { maxSeals?: number; sealsSoFar?: number } = {}) {
    if (typeof kid !== 'string' || !KID.test(kid)) throw new QslError('bad_input', 'invalid key id');
    if (!Buffer.isBuffer(key) || key.length !== KEY_BYTES) throw new QslError('bad_key', 'key must be 32 bytes');
    this.#key = Buffer.from(key);
    this.maxSeals = options.maxSeals ?? DEFAULT_MAX_SEALS;
    this.#seals = options.sealsSoFar ?? 0;
  }

  static generate(kid: string, options?: { maxSeals?: number }): SealingKey {
    const raw = randomBytes(KEY_BYTES);
    try { return new SealingKey(kid, raw, options); } finally { raw.fill(0); }
  }

  /** Seals made with this key in this process (persist it to keep the limit across restarts). */
  get seals(): number { return this.#seals; }

  /** @internal */
  useForSeal(): Buffer {
    if (this.#key.length === 0) throw new QslError('bad_key', 'key destroyed');
    if (this.#seals >= this.maxSeals) throw new QslError('key_exhausted', 'rotate to a new key id');
    this.#seals += 1;
    return this.#key;
  }

  /** @internal */
  useForOpen(): Buffer {
    if (this.#key.length === 0) throw new QslError('bad_key', 'key destroyed');
    return this.#key;
  }

  destroy(): void { this.#key.fill(0); this.#key = Buffer.alloc(0); }
}

export interface EnvelopeScope {
  /** What the record is for, e.g. "settings.api-key". */
  purpose: string;
  /** Where it belongs, e.g. ["owner-1", "app_settings", "claude.apiKey"]. Same value needed to open. */
  context?: Json;
}

export interface OpenOptions extends EnvelopeScope {
  /** Algorithms accepted for this purpose (default: A256GCM only). */
  allow?: readonly string[];
}

const aad = (purpose: string, kid: string, alg: string, context: Json): Buffer =>
  Buffer.from(canonicalJson(['girru-qsl', QSL_VERSION, purpose, kid, alg, context]), 'utf8');

export function seal(key: SealingKey, plaintext: Buffer | string, scope: EnvelopeScope): string {
  const purpose = requireLabel(scope.purpose, 'purpose');
  const context = scope.context ?? null;
  const additional = aad(purpose, key.kid, ALG.A256GCM, context);
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key.useForSeal(), nonce, { authTagLength: TAG_BYTES });
  cipher.setAAD(additional);
  const data = Buffer.isBuffer(plaintext) ? plaintext : Buffer.from(plaintext, 'utf8');
  const c = Buffer.concat([cipher.update(data), cipher.final()]);
  const record = { v: QSL_VERSION, alg: ALG.A256GCM, kid: key.kid, n: b64url(nonce), c: b64url(c), t: b64url(cipher.getAuthTag()) };
  return GQ1_PREFIX + b64url(Buffer.from(JSON.stringify(record), 'utf8'));
}

/** Reads the outer fields without decrypting (e.g. to pick the key, or for re-sealing after rotation). */
export function inspect(text: string): { v: 1; alg: string; kid: string } {
  const r = parse(text);
  return { v: QSL_VERSION, alg: r.alg as string, kid: r.kid as string };
}

export function isGq1(text: unknown): boolean {
  return typeof text === 'string' && text.startsWith(GQ1_PREFIX);
}

function parse(text: string): Record<string, unknown> {
  if (!isGq1(text)) throw new QslError('bad_format', 'not a gq1 record');
  const json = fromB64url(text.slice(GQ1_PREFIX.length)).toString('utf8');
  const r = parseExactObject(json, ['v', 'alg', 'kid', 'n', 'c', 't']);
  if (r.v !== QSL_VERSION) throw new QslError('unknown_alg', 'unknown gq version');
  if (typeof r.kid !== 'string' || !KID.test(r.kid)) throw new QslError('bad_format');
  return r;
}

export function open(keys: (kid: string) => SealingKey | undefined, text: string, options: OpenOptions): Buffer {
  const purpose = requireLabel(options.purpose, 'purpose');
  const r = parse(text);
  const alg = requireAlg(r.alg, 'aead', options.allow ?? [ALG.A256GCM]);
  const nonce = fromB64url(r.n, NONCE_BYTES);
  const tag = fromB64url(r.t, TAG_BYTES);
  const c = fromB64url(r.c);
  const key = keys(r.kid as string);
  if (!key || key.kid !== r.kid) throw new QslError('unknown_key');
  const decipher = createDecipheriv('aes-256-gcm', key.useForOpen(), nonce, { authTagLength: TAG_BYTES });
  decipher.setAAD(aad(purpose, key.kid, alg, options.context ?? null));
  decipher.setAuthTag(tag);
  try {
    return Buffer.concat([decipher.update(c), decipher.final()]);
  } catch {
    throw new QslError('bad_tag');
  }
}
