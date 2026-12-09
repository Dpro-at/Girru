/**
 * Hybrid key encapsulation X25519 + ML-KEM-768 ("X25519+MLKEM768").
 *
 * The shared secret stays safe while either part holds: X25519 against
 * today's attackers, ML-KEM-768 (FIPS 203) against a future quantum computer.
 *
 *   public key  = X25519 public (32) || ML-KEM-768 encapsulation key (1184)   = 1216 bytes
 *   ciphertext  = X25519 ephemeral public (32) || ML-KEM-768 ciphertext (1088) = 1120 bytes
 *   secret      = HKDF-SHA256(ikm  = ss_mlkem || ss_x25519,
 *                             salt = SHA-256(public key),
 *                             info = "girru-qsl/v1/kem/X25519+MLKEM768" || SHA-256(ciphertext))   32 bytes
 *
 * The combiner binds both secrets, the recipient's whole public key and the
 * whole ciphertext (the same inputs as the X-Wing and TLS hybrid designs).
 * It is a KDF composition of standard parts, not a new primitive.
 * ML-KEM decapsulation of a changed ciphertext returns an unrelated secret
 * (implicit rejection, FIPS 203); the AEAD that uses it then fails.
 */
import { createHash, createPrivateKey, diffieHellman, hkdfSync, type KeyObject } from 'node:crypto';
import { ALG, QslError } from './algorithms.js';
import { generatePqKeyPair, mlKemDecapsulate, mlKemEncapsulate, publicKeyFromRaw, rawPublicKey } from './node-pq.js';

const X_PUB = 32;
const M_PUB = 1184;
const M_CT = 1088;
export const HYBRID_PUBLIC_KEY_BYTES = X_PUB + M_PUB;
export const HYBRID_CIPHERTEXT_BYTES = X_PUB + M_CT;
const LABEL = Buffer.from(`girru-qsl/v1/kem/${ALG.X25519_MLKEM768}`, 'utf8');

export interface HybridKemPrivateKey { readonly x25519: KeyObject; readonly mlkem: KeyObject }
export interface HybridKemKeyPair { readonly alg: typeof ALG.X25519_MLKEM768; readonly publicKey: Buffer; readonly privateKey: HybridKemPrivateKey }

const sha256 = (b: Buffer) => createHash('sha256').update(b).digest();

function combine(ssM: Buffer, ssX: Buffer, publicKey: Buffer, ciphertext: Buffer): Buffer {
  const ikm = Buffer.concat([ssM, ssX]);
  try {
    return Buffer.from(hkdfSync('sha256', ikm, sha256(publicKey), Buffer.concat([LABEL, sha256(ciphertext)]), 32));
  } finally {
    ikm.fill(0); ssM.fill(0); ssX.fill(0);
  }
}

function splitPublicKey(publicKey: Buffer): { x: KeyObject; m: KeyObject } {
  if (!Buffer.isBuffer(publicKey) || publicKey.length !== HYBRID_PUBLIC_KEY_BYTES) throw new QslError('bad_key', 'hybrid public key must be 1216 bytes');
  try {
    return { x: publicKeyFromRaw('x25519', publicKey.subarray(0, X_PUB)), m: publicKeyFromRaw('ml-kem-768', publicKey.subarray(X_PUB)) };
  } catch {
    throw new QslError('bad_key');
  }
}

export function generateHybridKemKeyPair(): HybridKemKeyPair {
  const x = generatePqKeyPair('x25519');
  const m = generatePqKeyPair('ml-kem-768');
  return {
    alg: ALG.X25519_MLKEM768,
    publicKey: Buffer.concat([rawPublicKey(x.publicKey), rawPublicKey(m.publicKey)]),
    privateKey: { x25519: x.privateKey, mlkem: m.privateKey },
  };
}

/** Sender side: a fresh shared secret for the recipient's public key, and the ciphertext to send. */
export function hybridEncapsulate(publicKey: Buffer): { ciphertext: Buffer; sharedSecret: Buffer } {
  const { x, m } = splitPublicKey(publicKey);
  const { sharedKey: ssM, ciphertext: ctM } = mlKemEncapsulate(m);
  const eph = generatePqKeyPair('x25519');
  let ssX: Buffer;
  try { ssX = diffieHellman({ privateKey: eph.privateKey, publicKey: x }); } catch { throw new QslError('bad_key'); }
  const ciphertext = Buffer.concat([rawPublicKey(eph.publicKey), Buffer.from(ctM)]);
  return { ciphertext, sharedSecret: combine(Buffer.from(ssM), ssX, publicKey, ciphertext) };
}

/** Recipient side. `publicKey` is the recipient's own hybrid public key (bound into the secret). */
export function hybridDecapsulate(privateKey: HybridKemPrivateKey, publicKey: Buffer, ciphertext: Buffer): Buffer {
  splitPublicKey(publicKey);
  if (!Buffer.isBuffer(ciphertext) || ciphertext.length !== HYBRID_CIPHERTEXT_BYTES) throw new QslError('bad_format', 'hybrid ciphertext must be 1120 bytes');
  if (privateKey?.x25519?.asymmetricKeyType !== 'x25519' || (privateKey.mlkem?.asymmetricKeyType as string) !== 'ml-kem-768') throw new QslError('bad_key');
  let ssX: Buffer;
  try { ssX = diffieHellman({ privateKey: privateKey.x25519, publicKey: publicKeyFromRaw('x25519', ciphertext.subarray(0, X_PUB)) }); }
  catch { throw new QslError('bad_format'); }
  let ssM: Buffer;
  try { ssM = Buffer.from(mlKemDecapsulate(privateKey.mlkem, ciphertext.subarray(X_PUB))); }
  catch { throw new QslError('bad_format'); }
  return combine(ssM, ssX, publicKey, ciphertext);
}

/** Private key as PKCS#8 DER parts (for sealing into custody later). */
export function exportHybridPrivateKey(privateKey: HybridKemPrivateKey): { x25519: Buffer; mlkem: Buffer } {
  return {
    x25519: privateKey.x25519.export({ format: 'der', type: 'pkcs8' }) as Buffer,
    mlkem: privateKey.mlkem.export({ format: 'der', type: 'pkcs8' }) as Buffer,
  };
}

export function importHybridPrivateKey(parts: { x25519: Buffer; mlkem: Buffer }): HybridKemPrivateKey {
  let x: KeyObject, m: KeyObject;
  try {
    x = createPrivateKey({ key: parts.x25519, format: 'der', type: 'pkcs8' });
    m = createPrivateKey({ key: parts.mlkem, format: 'der', type: 'pkcs8' });
  } catch { throw new QslError('bad_key'); }
  if (x.asymmetricKeyType !== 'x25519' || (m.asymmetricKeyType as string) !== 'ml-kem-768') throw new QslError('bad_key');
  return { x25519: x, mlkem: m };
}
