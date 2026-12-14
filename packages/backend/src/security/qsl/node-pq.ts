/**
 * Typed access to the post-quantum and Argon2 functions of Node's own
 * `crypto` (Node 24 with OpenSSL 3.5+). The project's @types/node is older
 * and does not declare them yet, so they are typed here by hand. No other
 * library is used: every primitive below is OpenSSL's.
 */
import * as nodeCrypto from 'node:crypto';
import type { KeyObject } from 'node:crypto';

export type PqKeyType = 'ml-kem-768' | 'ml-kem-1024' | 'ml-dsa-65' | 'ml-dsa-87' | 'x25519' | 'ed25519';

export interface Argon2Parameters {
  message: string | Buffer;
  nonce: Buffer;
  parallelism: number;
  tagLength: number;
  /** Memory in KiB. */
  memory: number;
  passes: number;
}

interface PqCrypto {
  generateKeyPairSync(type: PqKeyType): { publicKey: KeyObject; privateKey: KeyObject };
  encapsulate(publicKey: KeyObject): { sharedKey: Buffer; ciphertext: Buffer };
  decapsulate(privateKey: KeyObject, ciphertext: Buffer): Buffer;
  argon2(algorithm: 'argon2id', parameters: Argon2Parameters, callback: (err: Error | null, derivedKey: Buffer) => void): void;
}

const pq = nodeCrypto as unknown as PqCrypto;

export const generatePqKeyPair = (type: PqKeyType) => pq.generateKeyPairSync(type);
export const mlKemEncapsulate = (publicKey: KeyObject) => pq.encapsulate(publicKey);
export const mlKemDecapsulate = (privateKey: KeyObject, ciphertext: Buffer) => pq.decapsulate(privateKey, ciphertext);

export function argon2id(parameters: Argon2Parameters): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    pq.argon2('argon2id', parameters, (err, key) => (err ? reject(err) : resolve(Buffer.from(key))));
  });
}

/** Raw public key bytes (x25519: 32, ML-KEM-768: 1184). */
export function rawPublicKey(key: KeyObject): Buffer {
  const exportRaw = key.export.bind(key) as unknown as (o: { format: 'raw-public' }) => Buffer;
  return Buffer.from(exportRaw({ format: 'raw-public' }));
}

/** Public key from raw bytes of the given type. */
export function publicKeyFromRaw(type: 'x25519' | 'ml-kem-768' | 'ml-kem-1024', raw: Buffer): KeyObject {
  return nodeCrypto.createPublicKey({ key: raw, format: 'raw-public', asymmetricKeyType: type } as unknown as nodeCrypto.PublicKeyInput);
}

/** True when this Node exposes ML-KEM-768, ML-DSA-65 and Argon2 (OpenSSL 3.5+). */
export function hasPostQuantumSupport(): boolean {
  try {
    pq.generateKeyPairSync('ml-kem-768');
    pq.generateKeyPairSync('ml-dsa-65');
    return typeof pq.encapsulate === 'function' && typeof pq.argon2 === 'function';
  } catch {
    return false;
  }
}
