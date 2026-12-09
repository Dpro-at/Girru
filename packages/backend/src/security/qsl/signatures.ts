/**
 * Composite signatures: a classical signature and ML-DSA-65 (FIPS 204) over
 * the same text; a signature is valid only when BOTH verify.
 *
 *   ED25519+MLDSA65 — software keys (computers, Store and update signing).
 *   P256+MLDSA65    — when the classical key must stay P-256 (phone hardware).
 *
 *   signed text = "girru-qsl/v1/sig\n" + alg + "\n" + label + "\n" + message
 *   ML-DSA context = "girru-qsl/v1/" + alg
 *   signature text = "gqs1:" + base64url(JSON {v, alg, c, q})
 *
 * The algorithm id and the label are inside the signed text, so a signature
 * cannot be moved to another label (e.g. from "store.index" to
 * "update.sums") or presented as a different composite. Stripping one part
 * is impossible: the verifier always needs both. The verifier names the
 * algorithms it accepts and the key carries its own algorithm, so anything
 * else is refused (unknown_alg / downgrade).
 */
import { createPublicKey, generateKeyPairSync, sign as nodeSign, verify as nodeVerify, type KeyObject } from 'node:crypto';
import { ALG, QSL_VERSION, QslError, b64url, fromB64url, parseExactObject, requireAlg, requireLabel } from './algorithms.js';
import { generatePqKeyPair } from './node-pq.js';

export type CompositeAlg = typeof ALG.ED25519_MLDSA65 | typeof ALG.P256_MLDSA65;
export const SIG_PREFIX = 'gqs1:';
const PK_PREFIX = 'gqp1:';
const ML_DSA_65_SIG_BYTES = 3309;
const CLASSIC_SIG_BYTES: Record<CompositeAlg, number> = { [ALG.ED25519_MLDSA65]: 64, [ALG.P256_MLDSA65]: 64 };

export interface CompositePublicKey { readonly alg: CompositeAlg; readonly classic: KeyObject; readonly pq: KeyObject }
export interface CompositePrivateKey { readonly alg: CompositeAlg; readonly classic: KeyObject; readonly pq: KeyObject }

function classicType(alg: CompositeAlg): 'ed25519' | 'ec' { return alg === ALG.ED25519_MLDSA65 ? 'ed25519' : 'ec'; }

function checkKeyPair(alg: CompositeAlg, classic: KeyObject, pq: KeyObject): void {
  if (classic.asymmetricKeyType !== classicType(alg)) throw new QslError('bad_key');
  if (alg === ALG.P256_MLDSA65 && classic.asymmetricKeyDetails?.namedCurve !== 'prime256v1') throw new QslError('bad_key', 'P-256 required');
  if ((pq.asymmetricKeyType as string) !== 'ml-dsa-65') throw new QslError('bad_key');
}

export function generateCompositeKeyPair(alg: CompositeAlg = ALG.ED25519_MLDSA65): { publicKey: CompositePublicKey; privateKey: CompositePrivateKey } {
  requireAlg(alg, 'sig', [ALG.ED25519_MLDSA65, ALG.P256_MLDSA65]);
  const classic = alg === ALG.ED25519_MLDSA65 ? generatePqKeyPair('ed25519') : generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pq = generatePqKeyPair('ml-dsa-65');
  return {
    publicKey: { alg, classic: classic.publicKey, pq: pq.publicKey },
    privateKey: { alg, classic: classic.privateKey, pq: pq.privateKey },
  };
}

const signedText = (alg: string, label: string, message: Buffer): Buffer =>
  Buffer.concat([Buffer.from(`girru-qsl/v1/sig\n${alg}\n${label}\n`, 'utf8'), message]);
const pqContext = (alg: string) => Buffer.from(`girru-qsl/v1/${alg}`, 'utf8');
const asBuffer = (m: Buffer | string) => (Buffer.isBuffer(m) ? m : Buffer.from(m, 'utf8'));

function classicSign(alg: CompositeAlg, key: KeyObject, data: Buffer): Buffer {
  return alg === ALG.ED25519_MLDSA65 ? nodeSign(null, data, key) : nodeSign('sha256', data, { key, dsaEncoding: 'ieee-p1363' });
}
function classicVerify(alg: CompositeAlg, key: KeyObject, data: Buffer, sig: Buffer): boolean {
  return alg === ALG.ED25519_MLDSA65 ? nodeVerify(null, data, key, sig) : nodeVerify('sha256', data, { key, dsaEncoding: 'ieee-p1363' }, sig);
}

export function signComposite(privateKey: CompositePrivateKey, label: string, message: Buffer | string): string {
  requireLabel(label);
  const alg = requireAlg(privateKey?.alg, 'sig', [ALG.ED25519_MLDSA65, ALG.P256_MLDSA65]) as CompositeAlg;
  checkKeyPair(alg, privateKey.classic, privateKey.pq);
  const data = signedText(alg, label, asBuffer(message));
  const c = classicSign(alg, privateKey.classic, data);
  const q = nodeSign(null, data, { key: privateKey.pq, context: pqContext(alg) } as unknown as KeyObject);
  return SIG_PREFIX + b64url(Buffer.from(JSON.stringify({ v: QSL_VERSION, alg, c: b64url(c), q: b64url(q) }), 'utf8'));
}

/**
 * Throws unless both parts verify for this key, label and message, and the
 * algorithm is in `allow` (default: the key's own algorithm only).
 */
export function verifyComposite(publicKey: CompositePublicKey, label: string, message: Buffer | string, signature: string, allow?: readonly string[]): void {
  requireLabel(label);
  if (typeof signature !== 'string' || !signature.startsWith(SIG_PREFIX)) throw new QslError('bad_format');
  const r = parseExactObject(fromB64url(signature.slice(SIG_PREFIX.length)).toString('utf8'), ['v', 'alg', 'c', 'q']);
  if (r.v !== QSL_VERSION) throw new QslError('unknown_alg', 'unknown signature version');
  const alg = requireAlg(r.alg, 'sig', allow ?? [publicKey.alg]) as CompositeAlg;
  if (alg !== publicKey.alg) throw new QslError('downgrade', 'signature algorithm does not match the key');
  checkKeyPair(alg, publicKey.classic, publicKey.pq);
  const c = fromB64url(r.c, CLASSIC_SIG_BYTES[alg]);
  const q = fromB64url(r.q, ML_DSA_65_SIG_BYTES);
  const data = signedText(alg, label, asBuffer(message));
  let ok = false;
  try {
    ok = classicVerify(alg, publicKey.classic, data, c)
      && nodeVerify(null, data, { key: publicKey.pq, context: pqContext(alg) } as unknown as KeyObject, q);
  } catch { ok = false; }
  if (!ok) throw new QslError('bad_signature');
}

/** Public key as text (pinned in the app, published next to signed files). */
export function encodeCompositePublicKey(publicKey: CompositePublicKey): string {
  checkKeyPair(publicKey.alg, publicKey.classic, publicKey.pq);
  const der = (k: KeyObject) => b64url(k.export({ format: 'der', type: 'spki' }) as Buffer);
  return PK_PREFIX + b64url(Buffer.from(JSON.stringify({ v: QSL_VERSION, alg: publicKey.alg, c: der(publicKey.classic), q: der(publicKey.pq) }), 'utf8'));
}

export function decodeCompositePublicKey(text: string, allow: readonly string[] = [ALG.ED25519_MLDSA65, ALG.P256_MLDSA65]): CompositePublicKey {
  if (typeof text !== 'string' || !text.startsWith(PK_PREFIX)) throw new QslError('bad_format');
  const r = parseExactObject(fromB64url(text.slice(PK_PREFIX.length)).toString('utf8'), ['v', 'alg', 'c', 'q']);
  if (r.v !== QSL_VERSION) throw new QslError('unknown_alg');
  const alg = requireAlg(r.alg, 'sig', allow) as CompositeAlg;
  let classic: KeyObject, pq: KeyObject;
  try {
    classic = createPublicKey({ key: fromB64url(r.c), format: 'der', type: 'spki' });
    pq = createPublicKey({ key: fromB64url(r.q), format: 'der', type: 'spki' });
  } catch { throw new QslError('bad_key'); }
  checkKeyPair(alg, classic, pq);
  return { alg, classic, pq };
}
