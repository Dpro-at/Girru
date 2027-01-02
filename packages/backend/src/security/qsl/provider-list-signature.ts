/**
 * The signed list of model providers (provider kit, step 1).
 *
 * `providers.json` decides where people's keys are sent, so it is used only with a valid
 * `providers.sig.json` next to it, signed with the Store's pinned key under its own label
 * ("store.providers"). Unlike the Store index there is no unsigned mode at all.
 *
 * The list of ready live wallpapers (wallpapers.json) is signed the same way with the label "store.wallpapers".
 *
 *   { v: 1, keyId, seq, issued, expires, file: <sha256 hex of providers.json>, sig: "gqs1:…" }
 */
import { ALG, canonicalJson, parseExactObject, QslError, type Json } from './algorithms.js';
import { decodeCompositePublicKey, signComposite, verifyComposite, type CompositePrivateKey } from './signatures.js';
import { sha256Hex, STORE_SIG_MAX_DAYS, StoreSignatureError, type StoreSignatureState } from './store-signature.js';
import type { TrustedKey } from './trust-roots.js';
import { hasPostQuantumSupport } from './node-pq.js';

export const PROVIDER_LIST_FILE = 'providers.json';
export const PROVIDER_SIG_FILE = 'providers.sig.json';
export const PROVIDER_SIG_LABEL = 'store.providers';
const DAY = 86_400_000;
const KEY_ID = /^[a-z0-9][a-z0-9.-]{0,47}$/;
const HEX64 = /^[a-f0-9]{64}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;

interface Statement { v: 1; keyId: string; seq: number; issued: string; expires: string; file: string }
const textOf = (s: Statement) => canonicalJson(s as unknown as Json);

/** The text of providers.sig.json (signer side). */
export function signProviderList(key: CompositePrivateKey, input: { keyId: string; seq: number; issued: Date; validDays: number; listText: string; /** Another list with its own label (wallpapers.json). */ label?: string }): string {
  if (!KEY_ID.test(input.keyId) || !Number.isSafeInteger(input.seq) || input.seq < 1) throw new QslError('bad_input', 'invalid key id or seq');
  if (!Number.isInteger(input.validDays) || input.validDays < 1 || input.validDays > STORE_SIG_MAX_DAYS) throw new QslError('bad_input', `validDays must be 1..${STORE_SIG_MAX_DAYS}`);
  const s: Statement = { v: 1, keyId: input.keyId, seq: input.seq, issued: input.issued.toISOString(), expires: new Date(input.issued.getTime() + input.validDays * DAY).toISOString(), file: sha256Hex(input.listText) };
  return `${JSON.stringify({ ...s, sig: signComposite(key, input.label ?? PROVIDER_SIG_LABEL, textOf(s)) }, null, 2)}\n`;
}

/**
 * Checks the list against its statement; throws StoreSignatureError when it must not be used.
 * `kept` = the last good copy on this computer: the signature and the key are checked again, but
 * an old date does not refuse it (a computer without internet keeps working).
 */
export function checkProviderList(input: { listText: string; sigText: string | null; keys: readonly TrustedKey[]; state: StoreSignatureState | null; now: Date; kept?: boolean; label?: string }): StoreSignatureState {
  if (input.sigText === null) throw new StoreSignatureError('unsigned_after_signed');
  let r: Record<string, unknown>;
  try { r = parseExactObject(input.sigText, ['v', 'keyId', 'seq', 'issued', 'expires', 'file', 'sig']); } catch { throw new StoreSignatureError('bad_statement'); }
  if (r.v !== 1 || typeof r.keyId !== 'string' || !KEY_ID.test(r.keyId) || !Number.isSafeInteger(r.seq) || (r.seq as number) < 1 || typeof r.issued !== 'string' || !ISO.test(r.issued)
    || typeof r.expires !== 'string' || !ISO.test(r.expires) || typeof r.file !== 'string' || !HEX64.test(r.file) || typeof r.sig !== 'string') throw new StoreSignatureError('bad_statement');
  const s: Statement = { v: 1, keyId: r.keyId, seq: r.seq as number, issued: r.issued, expires: r.expires, file: r.file };
  const key = input.keys.find((k) => k.keyId === s.keyId);
  if (!key) throw new StoreSignatureError('unknown_key');
  if (key.revoked) throw new StoreSignatureError('revoked_key');
  try { verifyComposite(decodeCompositePublicKey(key.publicKey, [ALG.ED25519_MLDSA65]), input.label ?? PROVIDER_SIG_LABEL, textOf(s), r.sig, [ALG.ED25519_MLDSA65]); }
  catch { throw new StoreSignatureError(hasPostQuantumSupport() ? 'bad_signature' : 'no_post_quantum'); }
  if (s.file !== sha256Hex(input.listText)) throw new StoreSignatureError('file_mismatch');
  const now = input.now.getTime(), issued = Date.parse(s.issued), expires = Date.parse(s.expires);
  if (!(expires > issued) || expires - issued > STORE_SIG_MAX_DAYS * DAY) throw new StoreSignatureError('bad_statement');
  const digest = sha256Hex(input.sigText);
  if (!input.kept) {
    if (issued > now + DAY) throw new StoreSignatureError('not_yet_valid');
    if (expires <= now) throw new StoreSignatureError('expired');
    if (input.state && s.seq < input.state.seq) throw new StoreSignatureError('rollback');
    if (input.state && s.seq === input.state.seq && digest !== input.state.digest) throw new StoreSignatureError('replaced');
  }
  return { seq: s.seq, digest };
}
