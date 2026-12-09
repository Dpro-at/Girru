/**
 * Offline signing-key file (QSL-01 Q2).
 *
 * The owner's private signing key lives only in a file on the owner's own
 * computer, encrypted with a passphrase: Argon2id turns the passphrase into
 * a key, and the two private halves (Ed25519 + ML-DSA-65, PKCS#8) are sealed
 * in a gq1 record bound to the file's key id. Without the passphrase the file
 * is useless; a wrong passphrase or any change to the file fails closed.
 */
import { createPrivateKey, createPublicKey } from 'node:crypto';
import { ALG, b64url, fromB64url, parseExactObject, QslError } from './algorithms.js';
import { open, seal, SealingKey } from './envelope.js';
import { decodePasswordKeyParams, derivePasswordKey, encodePasswordKeyParams, newPasswordKeyParams } from './password.js';
import { encodeCompositePublicKey, generateCompositeKeyPair, type CompositePrivateKey, type CompositePublicKey } from './signatures.js';

const PURPOSE = 'signing-key-file';
const KEY_ID = /^[a-z0-9][a-z0-9.-]{0,47}$/;
export const MIN_PASSPHRASE_LENGTH = 12;

export interface SigningKeyFile { v: 1; keyId: string; alg: string; publicKey: string; kdf: string; data: string }

function checkPassphrase(passphrase: string) {
  if (typeof passphrase !== 'string' || [...passphrase].length < MIN_PASSPHRASE_LENGTH) throw new QslError('bad_input', `passphrase must have at least ${MIN_PASSPHRASE_LENGTH} characters`);
}

/** A new Ed25519 + ML-DSA-65 key pair, written as an encrypted file text plus its public key text. */
export async function createSigningKeyFile(keyId: string, passphrase: string): Promise<{ fileText: string; publicKey: string }> {
  if (!KEY_ID.test(keyId)) throw new QslError('bad_input', 'invalid key id');
  checkPassphrase(passphrase);
  const pair = generateCompositeKeyPair(ALG.ED25519_MLDSA65);
  const params = newPasswordKeyParams();
  const wrap = new SealingKey(keyId, await derivePasswordKey(passphrase, params), { maxSeals: 1 });
  const secret = JSON.stringify({
    classic: b64url(pair.privateKey.classic.export({ format: 'der', type: 'pkcs8' })),
    pq: b64url(pair.privateKey.pq.export({ format: 'der', type: 'pkcs8' })),
  });
  const publicKey = encodeCompositePublicKey(pair.publicKey);
  const file: SigningKeyFile = { v: 1, keyId, alg: ALG.ED25519_MLDSA65, publicKey, kdf: encodePasswordKeyParams(params), data: seal(wrap, secret, { purpose: PURPOSE, context: [keyId, publicKey] }) };
  wrap.destroy();
  return { fileText: `${JSON.stringify(file, null, 2)}\n`, publicKey };
}

/** Opens a key file with its passphrase. Throws QslError (bad_tag for a wrong passphrase or a changed file). */
export async function openSigningKeyFile(fileText: string, passphrase: string): Promise<{ keyId: string; publicKey: string; privateKey: CompositePrivateKey }> {
  const r = parseExactObject(fileText, ['v', 'keyId', 'alg', 'publicKey', 'kdf', 'data']);
  if (r.v !== 1 || typeof r.keyId !== 'string' || !KEY_ID.test(r.keyId) || r.alg !== ALG.ED25519_MLDSA65 || typeof r.publicKey !== 'string' || typeof r.kdf !== 'string' || typeof r.data !== 'string') throw new QslError('bad_format');
  const keyId = r.keyId, publicKey = r.publicKey;
  const wrap = new SealingKey(keyId, await derivePasswordKey(passphrase, decodePasswordKeyParams(r.kdf)));
  let plain: Buffer;
  try { plain = open(() => wrap, r.data, { purpose: PURPOSE, context: [keyId, publicKey], allow: [ALG.A256GCM] }); } finally { wrap.destroy(); }
  const s = parseExactObject(plain.toString('utf8'), ['classic', 'pq']);
  plain.fill(0);
  const load = (v: unknown) => createPrivateKey({ key: fromB64url(v), format: 'der', type: 'pkcs8' });
  const privateKey: CompositePrivateKey = { alg: ALG.ED25519_MLDSA65, classic: load(s.classic), pq: load(s.pq) };
  // The stored public key must belong to the private halves.
  const derived: CompositePublicKey = { alg: ALG.ED25519_MLDSA65, classic: createPublicKey(privateKey.classic), pq: createPublicKey(privateKey.pq) };
  if (encodeCompositePublicKey(derived) !== publicKey) throw new QslError('bad_key', 'public key does not match the private key');
  return { keyId, publicKey, privateKey };
}
