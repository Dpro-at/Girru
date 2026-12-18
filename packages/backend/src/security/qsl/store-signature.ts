/**
 * Signed Store index (QSL-01 Q2).
 *
 * The Girru Store repository publishes, next to index.json and setups.json,
 * one signed statement `index.sig.json`:
 *
 *   { v: 1, keyId, seq, issued, expires,
 *     files: { "index.json": <sha256 hex>, "setups.json": <sha256 hex> | null },
 *     sig: "gqs1:…" }
 *
 * `sig` is a composite Ed25519 + ML-DSA-65 signature (signatures.ts) with the
 * label "store.index" over the canonical JSON of every other field. So the
 * signature covers the exact bytes of both files, which key signed, an
 * always-growing sequence number and an expiry date:
 *
 * - a changed file, a file from another statement, or a missing setups.json
 *   that the statement lists → refused;
 * - an older statement than the last one this computer accepted (rollback)
 *   or another statement with the same number → refused;
 * - an expired statement (a frozen, outdated copy served forever) → refused;
 * - once this computer has accepted one signed statement, an index without
 *   one is refused (no quiet downgrade to unsigned).
 *
 * Before any key is pinned (trust-roots.ts) nothing is checked, so the Store
 * keeps working exactly as before. Pure functions: callers fetch and store.
 */
import { createHash } from 'node:crypto';
import { ALG, canonicalJson, parseExactObject, QslError, type Json } from './algorithms.js';
import { decodeCompositePublicKey, signComposite, verifyComposite, type CompositePrivateKey } from './signatures.js';
import type { TrustedKey } from './trust-roots.js';
import { hasPostQuantumSupport } from './node-pq.js';

export const STORE_SIG_FILE = 'index.sig.json';
export const STORE_SIG_LABEL = 'store.index';
const DAY = 86_400_000;
/** The longest a statement may stay valid; the signer re-signs before it ends. */
export const STORE_SIG_MAX_DAYS = 400;
const KEY_ID = /^[a-z0-9][a-z0-9.-]{0,47}$/;
const HEX64 = /^[a-f0-9]{64}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;

export interface StoreFiles { 'index.json': string; 'setups.json': string | null }
export interface StoreStatement { v: 1; keyId: string; seq: number; issued: string; expires: string; files: StoreFiles }
/** What this computer remembers after accepting a signed statement. */
export interface StoreSignatureState { seq: number; digest: string }

export type StoreSignatureReason =
  | 'unsigned_after_signed' | 'bad_statement' | 'unknown_key' | 'revoked_key' | 'bad_signature'
  | 'file_mismatch' | 'expired' | 'not_yet_valid' | 'rollback' | 'replaced'
  /** This Node cannot check ML-DSA-65 (it needs OpenSSL 3.5+); the Store itself may be fine. */
  | 'no_post_quantum';

export class StoreSignatureError extends Error {
  constructor(readonly reason: StoreSignatureReason) {
    super(`store index signature refused: ${reason}`);
    this.name = 'StoreSignatureError';
  }
}

export const sha256Hex = (text: string): string => createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');
const statementText = (s: StoreStatement): string => canonicalJson(s as unknown as Json);

/** The statement for these files (signer side). */
export function buildStoreStatement(input: { keyId: string; seq: number; issued: Date; validDays: number; indexText: string; setupsText: string | null }): StoreStatement {
  if (!KEY_ID.test(input.keyId)) throw new QslError('bad_input', 'invalid key id');
  if (!Number.isSafeInteger(input.seq) || input.seq < 1) throw new QslError('bad_input', 'seq must be a positive integer');
  if (!Number.isInteger(input.validDays) || input.validDays < 1 || input.validDays > STORE_SIG_MAX_DAYS) throw new QslError('bad_input', `validDays must be 1..${STORE_SIG_MAX_DAYS}`);
  return {
    v: 1, keyId: input.keyId, seq: input.seq,
    issued: input.issued.toISOString(), expires: new Date(input.issued.getTime() + input.validDays * DAY).toISOString(),
    files: { 'index.json': sha256Hex(input.indexText), 'setups.json': input.setupsText === null ? null : sha256Hex(input.setupsText) },
  };
}

/** The text of index.sig.json (signer side). */
export function signStoreStatement(privateKey: CompositePrivateKey, statement: StoreStatement): string {
  return `${JSON.stringify({ ...statement, sig: signComposite(privateKey, STORE_SIG_LABEL, statementText(statement)) }, null, 2)}\n`;
}

function parseStatement(sigText: string): { statement: StoreStatement; sig: string } {
  let r: Record<string, unknown>;
  try { r = parseExactObject(sigText, ['v', 'keyId', 'seq', 'issued', 'expires', 'files', 'sig']); } catch { throw new StoreSignatureError('bad_statement'); }
  const f = r.files as Record<string, unknown>;
  const ok = r.v === 1 && typeof r.keyId === 'string' && KEY_ID.test(r.keyId)
    && Number.isSafeInteger(r.seq) && (r.seq as number) >= 1
    && typeof r.issued === 'string' && ISO.test(r.issued) && typeof r.expires === 'string' && ISO.test(r.expires)
    && !!f && typeof f === 'object' && !Array.isArray(f)
    && Object.keys(f).sort().join(',') === 'index.json,setups.json'
    && typeof f['index.json'] === 'string' && HEX64.test(f['index.json'])
    && (f['setups.json'] === null || (typeof f['setups.json'] === 'string' && HEX64.test(f['setups.json'])))
    && typeof r.sig === 'string';
  if (!ok) throw new StoreSignatureError('bad_statement');
  const statement: StoreStatement = {
    v: 1, keyId: r.keyId as string, seq: r.seq as number, issued: r.issued as string, expires: r.expires as string,
    files: { 'index.json': f['index.json'] as string, 'setups.json': f['setups.json'] as string | null },
  };
  return { statement, sig: r.sig as string };
}

export type StoreSignatureCheck =
  | { mode: 'not_checked' } // no key pinned yet
  | { mode: 'unsigned' } // keys pinned, but this computer has never accepted a signed index: allowed during the change-over
  | { mode: 'signed'; state: StoreSignatureState; keyId: string; expires: string };

/**
 * Checks the downloaded files against the signed statement.
 * `setupsText` null = setups.json does not exist (404). `sigText` null = no index.sig.json (404).
 * Throws StoreSignatureError when the files must not be used.
 */
export function checkStoreSignature(input: {
  indexText: string; setupsText: string | null; sigText: string | null;
  keys: readonly TrustedKey[]; state: StoreSignatureState | null; now: Date;
}): StoreSignatureCheck {
  if (input.keys.length === 0) return { mode: 'not_checked' };
  if (input.sigText === null) {
    if (input.state) throw new StoreSignatureError('unsigned_after_signed');
    return { mode: 'unsigned' };
  }
  const { statement, sig } = parseStatement(input.sigText);
  const key = input.keys.find((k) => k.keyId === statement.keyId);
  if (!key) throw new StoreSignatureError('unknown_key');
  if (key.revoked) throw new StoreSignatureError('revoked_key');
  try {
    verifyComposite(decodeCompositePublicKey(key.publicKey, [ALG.ED25519_MLDSA65]), STORE_SIG_LABEL, statementText(statement), sig, [ALG.ED25519_MLDSA65]);
  } catch {
    // An older Node (OpenSSL before 3.5) has no ML-DSA: say so instead of calling the Store tampered.
    throw new StoreSignatureError(hasPostQuantumSupport() ? 'bad_signature' : 'no_post_quantum');
  }
  if (statement.files['index.json'] !== sha256Hex(input.indexText)) throw new StoreSignatureError('file_mismatch');
  const setups = input.setupsText === null ? null : sha256Hex(input.setupsText);
  if (statement.files['setups.json'] !== setups) throw new StoreSignatureError('file_mismatch');
  const now = input.now.getTime(), issued = Date.parse(statement.issued), expires = Date.parse(statement.expires);
  if (expires <= issued || expires - issued > STORE_SIG_MAX_DAYS * DAY) throw new StoreSignatureError('bad_statement');
  if (issued > now + DAY) throw new StoreSignatureError('not_yet_valid');
  if (expires <= now) throw new StoreSignatureError('expired');
  const digest = sha256Hex(input.sigText);
  if (input.state) {
    if (statement.seq < input.state.seq) throw new StoreSignatureError('rollback');
    if (statement.seq === input.state.seq && digest !== input.state.digest) throw new StoreSignatureError('replaced');
  }
  return { mode: 'signed', state: { seq: statement.seq, digest }, keyId: statement.keyId, expires: statement.expires };
}
