/**
 * Start-up self-test for QSL (not wired yet). Round trips every primitive
 * on this machine's Node. When it fails, callers must not offer the
 * post-quantum suites and must say so; they never fall back silently.
 *
 * Known-answer tests against NIST ACVP vectors are still pending (QSL-01 Q1:
 * fetching the vector files needs the owner's approval).
 */
import { randomBytes } from 'node:crypto';
import { ALG } from './algorithms.js';
import { SealingKey, open, seal } from './envelope.js';
import { deriveKey } from './hkdf.js';
import { generateHybridKemKeyPair, hybridDecapsulate, hybridEncapsulate } from './kem.js';
import { hasPostQuantumSupport } from './node-pq.js';
import { generateCompositeKeyPair, signComposite, verifyComposite } from './signatures.js';

export interface QslSelfTest { ok: boolean; failed: string[] }

export function runQslSelfTest(): QslSelfTest {
  const failed: string[] = [];
  const check = (name: string, fn: () => boolean) => { try { if (!fn()) failed.push(name); } catch { failed.push(name); } };
  check('node-pq', hasPostQuantumSupport);
  check(ALG.A256GCM, () => {
    const key = SealingKey.generate('selftest');
    const text = seal(key, 'ok', { purpose: 'qsl.selftest' });
    return open(() => key, text, { purpose: 'qsl.selftest' }).toString() === 'ok';
  });
  check(ALG.HKDF_SHA256, () => {
    const ikm = randomBytes(32);
    return deriveKey(ikm, 'qsl.a').equals(deriveKey(ikm, 'qsl.a')) && !deriveKey(ikm, 'qsl.a').equals(deriveKey(ikm, 'qsl.b'));
  });
  check(ALG.X25519_MLKEM768, () => {
    const kp = generateHybridKemKeyPair();
    const { ciphertext, sharedSecret } = hybridEncapsulate(kp.publicKey);
    return hybridDecapsulate(kp.privateKey, kp.publicKey, ciphertext).equals(sharedSecret);
  });
  for (const alg of [ALG.ED25519_MLDSA65, ALG.P256_MLDSA65] as const) {
    check(alg, () => {
      const kp = generateCompositeKeyPair(alg);
      verifyComposite(kp.publicKey, 'qsl.selftest', 'ok', signComposite(kp.privateKey, 'qsl.selftest', 'ok'));
      return true;
    });
  }
  return { ok: failed.length === 0, failed };
}
