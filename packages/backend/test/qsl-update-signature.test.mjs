// QSL-01 Q8: the owner's update signer (scripts/update-signing.ts, backend composite
// signatures) and the app's checker (desktop/src/update-signature.cjs) agree byte for byte.
// Test keys only. Run: node --import tsx --import ../../scripts/test-temp-root.mjs --test test/qsl-update-signature.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const backendDir = process.cwd();
const require = createRequire(join(backendDir, 'package.json'));
const U = require('../desktop/src/update-signature.cjs');
const { buildSignedStatement } = await import(join(backendDir, 'scripts/update-signing.ts'));
const { generateCompositeKeyPair, encodeCompositePublicKey } = await import(join(backendDir, 'src/security/qsl/signatures.ts'));
const { STORE_INDEX_KEYS } = await import(join(backendDir, 'src/security/qsl/trust-roots.ts'));

const pair = generateCompositeKeyPair();
const keys = [{ keyId: 'update-test', publicKey: encodeCompositePublicKey(pair.publicKey) }];
const sums = { 'SHA256SUMS-mac-arm64.txt': 'aa  Girru-1.4.0-mac-arm64.zip\n', 'SHA256SUMS-win-x64.txt': 'bb  Girru-1.4.0-win-x64.exe\n' };
const files = Object.fromEntries(Object.entries(sums).map(([n, t]) => [n, U.sha256Hex(t)]));

test('a statement signed by the owner script is accepted by the app for each platform', () => {
  const sigText = buildSignedStatement(pair.privateKey, 'update-test', '1.4.0', files);
  for (const [name, text] of Object.entries(sums)) {
    const r = U.checkUpdateSignature({ sigText, sumsText: text, sumsName: name, version: '1.4.0', keys, state: null, now: Date.now() });
    assert.equal(r.mode, 'signed');
  }
  assert.throws(() => U.checkUpdateSignature({ sigText, sumsText: 'changed', sumsName: 'SHA256SUMS-mac-arm64.txt', version: '1.4.0', keys, now: Date.now() }), (e) => e.reason === 'file_mismatch');
  assert.throws(() => U.checkUpdateSignature({ sigText, sumsText: sums['SHA256SUMS-mac-arm64.txt'], sumsName: 'SHA256SUMS-mac-arm64.txt', version: '1.4.0', keys: [{ keyId: 'update-test', publicKey: STORE_INDEX_KEYS[0].publicKey }], now: Date.now() }), (e) => e.reason === 'bad_signature', 'the Store key does not stand in for the update key');
});

test('the signer takes only update key ids and x.y.z versions', () => {
  assert.throws(() => buildSignedStatement(pair.privateKey, 'store-2026-12', '1.4.0', files), /must start with "update-"/);
  assert.throws(() => buildSignedStatement(pair.privateKey, 'update-test', '1.4', files), /x\.y\.z/);
});
