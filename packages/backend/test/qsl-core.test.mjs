// QSL-01 Q1: the QSL core module (security/qsl). Round trips, and every
// tamper / swap / unknown-algorithm / downgrade case fails closed.
// No stored data, no network, no files: everything is in memory.
// Known answers: NIST ACVP vectors in fixtures/qsl (ML-KEM-768, ML-DSA-65).
//
// Run: node --import tsx --test test/qsl-core.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

const q = await import('../src/security/qsl/index.ts');
const { QslError, ALG } = q;

const code = (c) => (e) => e instanceof QslError && e.code === c;
const b64 = (b) => Buffer.from(b).toString('base64url');
/** Decode a gq-style text, change its JSON, encode it again. */
const edit = (text, prefix, fn) => {
  const obj = JSON.parse(Buffer.from(text.slice(prefix.length), 'base64url').toString('utf8'));
  fn(obj);
  return prefix + b64(Buffer.from(JSON.stringify(obj), 'utf8'));
};
const flip = (s) => { const b = Buffer.from(s, 'base64url'); b[0] ^= 1; return b64(b); };

// ---------- envelope ----------

const scope = { purpose: 'settings.api-key', context: ['owner-1', 'app_settings', 'claude.apiKey'] };

test('envelope: round trip; record names version, algorithm and key id only', () => {
  const key = q.SealingKey.generate('k1');
  const text = q.seal(key, 'sk-secret', scope);
  assert.ok(text.startsWith('gq1:'));
  assert.equal(text.includes('sk-secret'), false);
  assert.deepEqual(q.inspect(text), { v: 1, alg: 'A256GCM', kid: 'k1' });
  assert.equal(q.open(() => key, text, scope).toString(), 'sk-secret');
  assert.equal(q.open(() => key, q.seal(key, Buffer.alloc(0), scope), scope).length, 0);
});

test('envelope: tampering with any field fails closed', () => {
  const key = q.SealingKey.generate('k1');
  const text = q.seal(key, 'sk-secret', scope);
  for (const field of ['c', 't', 'n']) {
    assert.throws(() => q.open(() => key, edit(text, 'gq1:', (o) => { o[field] = flip(o[field]); }), scope), code('bad_tag'), field);
  }
  assert.throws(() => q.open(() => key, edit(text, 'gq1:', (o) => { o.t = o.t.slice(0, 10); }), scope), code('bad_format'));
  assert.throws(() => q.open(() => key, edit(text, 'gq1:', (o) => { o.extra = 1; }), scope), code('bad_format'));
  assert.throws(() => q.open(() => key, edit(text, 'gq1:', (o) => { delete o.kid; }), scope), code('bad_format'));
  assert.throws(() => q.open(() => key, text.slice(0, -4), scope), (e) => e instanceof QslError);
  assert.throws(() => q.open(() => key, 'plain-text-value', scope), code('bad_format'));
  assert.throws(() => q.open(() => key, `${'a'.repeat(32)}:${'b'.repeat(32)}:${'c'.repeat(8)}`, scope), code('bad_format'));
});

test('envelope: swapping purpose, context, key id or key fails closed', () => {
  const k1 = q.SealingKey.generate('k1');
  const k2 = q.SealingKey.generate('k2');
  const text = q.seal(k1, 'sk-secret', scope);
  assert.throws(() => q.open(() => k1, text, { ...scope, purpose: 'settings.other' }), code('bad_tag'));
  assert.throws(() => q.open(() => k1, text, { ...scope, context: ['owner-2', 'app_settings', 'claude.apiKey'] }), code('bad_tag'));
  assert.throws(() => q.open(() => k1, text, { purpose: scope.purpose }), code('bad_tag'));
  // Another record's key id: the AAD binds the kid.
  const renamed = edit(text, 'gq1:', (o) => { o.kid = 'k2'; });
  assert.throws(() => q.open((kid) => (kid === 'k2' ? k2 : k1), renamed, scope), code('bad_tag'));
  const sameKeyOtherId = new q.SealingKey('k2', Buffer.alloc(32, 7));
  const sealed = q.seal(new q.SealingKey('k1', Buffer.alloc(32, 7)), 'x', scope);
  assert.throws(() => q.open(() => sameKeyOtherId, edit(sealed, 'gq1:', (o) => { o.kid = 'k2'; }), scope), code('bad_tag'));
  assert.throws(() => q.open(() => undefined, text, scope), code('unknown_key'));
  assert.throws(() => q.open(() => k2, text, scope), code('unknown_key'));
});

test('envelope: unknown algorithm, other kind, refused algorithm or version fail closed', () => {
  const key = q.SealingKey.generate('k1');
  const text = q.seal(key, 'x', scope);
  assert.throws(() => q.open(() => key, edit(text, 'gq1:', (o) => { o.alg = 'AES-256-CBC'; }), scope), code('unknown_alg'));
  assert.throws(() => q.open(() => key, edit(text, 'gq1:', (o) => { o.alg = ALG.HKDF_SHA256; }), scope), code('unknown_alg'));
  assert.throws(() => q.open(() => key, edit(text, 'gq1:', (o) => { o.v = 2; }), scope), code('unknown_alg'));
  assert.throws(() => q.open(() => key, text, { ...scope, allow: [] }), code('downgrade'));
  assert.throws(() => q.open(() => key, edit(text, 'gq1:', (o) => { o.alg = ALG.HKDF_SHA256; }), { ...scope, allow: [ALG.HKDF_SHA256] }), code('unknown_alg'));
});

test('envelope: nonces never repeat for one key; the seal limit forces rotation', () => {
  const key = q.SealingKey.generate('k1');
  const nonces = new Set();
  const N = 50_000;
  for (let i = 0; i < N; i++) nonces.add(JSON.parse(Buffer.from(q.seal(key, 'x', scope).slice(4), 'base64url')).n);
  assert.equal(nonces.size, N);
  assert.equal(key.seals, N);
  const small = q.SealingKey.generate('k2', { maxSeals: 2 });
  q.seal(small, 'a', scope); q.seal(small, 'b', scope);
  assert.throws(() => q.seal(small, 'c', scope), code('key_exhausted'));
  const earlier = q.seal(q.SealingKey.generate('k3'), 'x', scope);
  assert.ok(earlier); // other keys unaffected
});

test('envelope: bad keys, ids and labels are refused; destroyed keys stop working', () => {
  assert.throws(() => new q.SealingKey('k1', Buffer.alloc(16)), code('bad_key'));
  assert.throws(() => new q.SealingKey('bad id!', Buffer.alloc(32)), code('bad_input'));
  const key = q.SealingKey.generate('k1');
  assert.throws(() => q.seal(key, 'x', { purpose: 'Has Spaces' }), code('bad_input'));
  assert.throws(() => q.seal(key, 'x', { purpose: 'p', context: { a: undefined } }), code('bad_input'));
  assert.throws(() => q.seal(key, 'x', { purpose: 'p', context: [Infinity] }), code('bad_input'));
  const text = q.seal(key, 'x', scope);
  key.destroy();
  assert.throws(() => q.seal(key, 'x', scope), code('bad_key'));
  assert.throws(() => q.open(() => key, text, scope), code('bad_key'));
});

test('canonical JSON: key order does not matter, so both sides build the same AAD', () => {
  assert.equal(q.canonicalJson({ b: 1, a: [true, null, 'x', { d: 2, c: 3 }] }), '{"a":[true,null,"x",{"c":3,"d":2}],"b":1}');
  const key = q.SealingKey.generate('k1');
  const text = q.seal(key, 'x', { purpose: 'p', context: { owner: 'o', row: 1 } });
  assert.equal(q.open(() => key, text, { purpose: 'p', context: { row: 1, owner: 'o' } }).toString(), 'x');
});

// ---------- HKDF ----------

test('hkdf: deterministic, separated by purpose and salt, length checked', () => {
  const ikm = randomBytes(32);
  assert.ok(q.deriveKey(ikm, 'secrets/v1').equals(q.deriveKey(ikm, 'secrets/v1')));
  assert.ok(!q.deriveKey(ikm, 'secrets/v1').equals(q.deriveKey(ikm, 'devices/v1')));
  assert.ok(!q.deriveKey(ikm, 'secrets/v1').equals(q.deriveKey(ikm, 'secrets/v1', { salt: Buffer.from('s') })));
  assert.equal(q.deriveKey(ikm, 'secrets/v1', { length: 64 }).length, 64);
  assert.throws(() => q.deriveKey(Buffer.alloc(8), 'p'), code('bad_key'));
  assert.throws(() => q.deriveKey(ikm, 'p', { length: 8 }), code('bad_input'));
  assert.throws(() => q.deriveKey(ikm, ''), code('bad_input'));
});

test('hkdf: matches RFC 5869 test case 1 (same primitive, own label prefix checked separately)', async () => {
  const { hkdfSync } = await import('node:crypto');
  const ikm = Buffer.alloc(22, 0x0b);
  const salt = Buffer.from('000102030405060708090a0b0c', 'hex');
  const info = Buffer.from('f0f1f2f3f4f5f6f7f8f9', 'hex');
  assert.equal(Buffer.from(hkdfSync('sha256', ikm, salt, info, 42)).toString('hex'),
    '3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865');
  assert.ok(q.deriveKey(ikm, 'x').equals(Buffer.from(hkdfSync('sha256', ikm, Buffer.alloc(0), Buffer.from('girru-qsl/v1/x'), 32))));
});

// ---------- hybrid KEM ----------

test('kem: X25519+ML-KEM-768 round trip; sizes; fresh secret each time', () => {
  const kp = q.generateHybridKemKeyPair();
  assert.equal(kp.publicKey.length, 1216);
  const a = q.hybridEncapsulate(kp.publicKey);
  const b = q.hybridEncapsulate(kp.publicKey);
  assert.equal(a.ciphertext.length, 1120);
  assert.equal(a.sharedSecret.length, 32);
  assert.ok(q.hybridDecapsulate(kp.privateKey, kp.publicKey, a.ciphertext).equals(a.sharedSecret));
  assert.ok(!a.sharedSecret.equals(b.sharedSecret));
  assert.ok(!a.ciphertext.equals(b.ciphertext));
});

test('kem: a changed ciphertext, another key pair or another public key gives a different secret', () => {
  const kp = q.generateHybridKemKeyPair();
  const other = q.generateHybridKemKeyPair();
  const { ciphertext, sharedSecret } = q.hybridEncapsulate(kp.publicKey);
  const mlkemPart = Buffer.from(ciphertext); mlkemPart[100] ^= 1;
  assert.ok(!q.hybridDecapsulate(kp.privateKey, kp.publicKey, mlkemPart).equals(sharedSecret));
  const xPart = Buffer.from(ciphertext); xPart[5] ^= 1;
  let changed;
  try { changed = q.hybridDecapsulate(kp.privateKey, kp.publicKey, xPart); } catch (e) { assert.ok(e instanceof QslError); }
  if (changed) assert.ok(!changed.equals(sharedSecret));
  assert.ok(!q.hybridDecapsulate(other.privateKey, other.publicKey, ciphertext).equals(sharedSecret));
  // The recipient public key is bound into the secret.
  assert.ok(!q.hybridDecapsulate(kp.privateKey, other.publicKey, ciphertext).equals(sharedSecret));
});

test('kem: both halves matter (secret differs if either part of the public key is replaced)', () => {
  const kp = q.generateHybridKemKeyPair();
  const other = q.generateHybridKemKeyPair();
  const mixedX = Buffer.concat([other.publicKey.subarray(0, 32), kp.publicKey.subarray(32)]);
  const mixedM = Buffer.concat([kp.publicKey.subarray(0, 32), other.publicKey.subarray(32)]);
  for (const pk of [mixedX, mixedM]) {
    const { ciphertext, sharedSecret } = q.hybridEncapsulate(pk);
    assert.ok(!q.hybridDecapsulate(kp.privateKey, kp.publicKey, ciphertext).equals(sharedSecret));
  }
});

test('kem: wrong sizes and wrong key types are refused; private keys export and import', () => {
  const kp = q.generateHybridKemKeyPair();
  assert.throws(() => q.hybridEncapsulate(kp.publicKey.subarray(1)), code('bad_key'));
  assert.throws(() => q.hybridDecapsulate(kp.privateKey, kp.publicKey, Buffer.alloc(100)), code('bad_format'));
  assert.throws(() => q.hybridDecapsulate({ x25519: kp.privateKey.mlkem, mlkem: kp.privateKey.x25519 }, kp.publicKey, Buffer.alloc(1120)), code('bad_key'));
  const parts = q.exportHybridPrivateKey(kp.privateKey);
  const back = q.importHybridPrivateKey(parts);
  const { ciphertext, sharedSecret } = q.hybridEncapsulate(kp.publicKey);
  assert.ok(q.hybridDecapsulate(back, kp.publicKey, ciphertext).equals(sharedSecret));
  assert.throws(() => q.importHybridPrivateKey({ x25519: parts.mlkem, mlkem: parts.x25519 }), code('bad_key'));
});

// ---------- composite signatures ----------

for (const alg of [ALG.ED25519_MLDSA65, ALG.P256_MLDSA65]) {
  test(`signatures ${alg}: round trip; public key text round trip`, () => {
    const kp = q.generateCompositeKeyPair(alg);
    const sig = q.signComposite(kp.privateKey, 'store.index', 'index-bytes');
    assert.ok(sig.startsWith('gqs1:'));
    q.verifyComposite(kp.publicKey, 'store.index', 'index-bytes', sig);
    const pk = q.decodeCompositePublicKey(q.encodeCompositePublicKey(kp.publicKey));
    q.verifyComposite(pk, 'store.index', Buffer.from('index-bytes'), sig);
  });

  test(`signatures ${alg}: changed message, label, key or either part fails`, () => {
    const kp = q.generateCompositeKeyPair(alg);
    const other = q.generateCompositeKeyPair(alg);
    const sig = q.signComposite(kp.privateKey, 'store.index', 'index-bytes');
    assert.throws(() => q.verifyComposite(kp.publicKey, 'store.index', 'index-bytez', sig), code('bad_signature'));
    assert.throws(() => q.verifyComposite(kp.publicKey, 'update.sums', 'index-bytes', sig), code('bad_signature'));
    assert.throws(() => q.verifyComposite(other.publicKey, 'store.index', 'index-bytes', sig), code('bad_signature'));
    assert.throws(() => q.verifyComposite(kp.publicKey, 'store.index', 'index-bytes', edit(sig, 'gqs1:', (o) => { o.c = flip(o.c); })), code('bad_signature'));
    assert.throws(() => q.verifyComposite(kp.publicKey, 'store.index', 'index-bytes', edit(sig, 'gqs1:', (o) => { o.q = flip(o.q); })), code('bad_signature'));
    // Mixing parts of two valid signatures of the same text does not verify.
    const sig2 = q.signComposite(other.privateKey, 'store.index', 'index-bytes');
    const mixed = edit(sig, 'gqs1:', (o) => { o.q = JSON.parse(Buffer.from(sig2.slice(5), 'base64url')).q; });
    assert.throws(() => q.verifyComposite(kp.publicKey, 'store.index', 'index-bytes', mixed), code('bad_signature'));
  });

  test(`signatures ${alg}: stripping a part, unknown or other algorithm fails closed`, () => {
    const kp = q.generateCompositeKeyPair(alg);
    const sig = q.signComposite(kp.privateKey, 'store.index', 'm');
    assert.throws(() => q.verifyComposite(kp.publicKey, 'store.index', 'm', edit(sig, 'gqs1:', (o) => { delete o.q; })), code('bad_format'));
    assert.throws(() => q.verifyComposite(kp.publicKey, 'store.index', 'm', edit(sig, 'gqs1:', (o) => { o.q = ''; })), code('bad_format'));
    assert.throws(() => q.verifyComposite(kp.publicKey, 'store.index', 'm', edit(sig, 'gqs1:', (o) => { o.alg = 'ED25519'; })), code('unknown_alg'));
    const otherAlg = alg === ALG.ED25519_MLDSA65 ? ALG.P256_MLDSA65 : ALG.ED25519_MLDSA65;
    assert.throws(() => q.verifyComposite(kp.publicKey, 'store.index', 'm', edit(sig, 'gqs1:', (o) => { o.alg = otherAlg; })), code('downgrade'));
    assert.throws(() => q.verifyComposite(kp.publicKey, 'store.index', 'm', edit(sig, 'gqs1:', (o) => { o.alg = otherAlg; }), [ALG.ED25519_MLDSA65, ALG.P256_MLDSA65]), code('downgrade'));
    assert.throws(() => q.verifyComposite(kp.publicKey, 'store.index', 'm', sig, [otherAlg]), code('downgrade'));
    assert.throws(() => q.verifyComposite(kp.publicKey, 'store.index', 'm', edit(sig, 'gqs1:', (o) => { o.v = 2; })), code('unknown_alg'));
    assert.throws(() => q.verifyComposite(kp.publicKey, 'store.index', 'm', 'not-a-signature'), code('bad_format'));
  });
}

test('signatures: a key with the wrong curve or type is refused; a public key text is checked', () => {
  const ed = q.generateCompositeKeyPair(ALG.ED25519_MLDSA65);
  const p256 = q.generateCompositeKeyPair(ALG.P256_MLDSA65);
  assert.throws(() => q.signComposite({ ...ed.privateKey, alg: ALG.P256_MLDSA65 }, 'l', 'm'), code('bad_key'));
  const pkText = q.encodeCompositePublicKey(p256.publicKey);
  assert.throws(() => q.decodeCompositePublicKey(pkText, [ALG.ED25519_MLDSA65]), code('downgrade'));
  assert.throws(() => q.decodeCompositePublicKey(edit(pkText, 'gqp1:', (o) => { o.alg = ALG.ED25519_MLDSA65; })), code('bad_key'));
  assert.throws(() => q.decodeCompositePublicKey(edit(pkText, 'gqp1:', (o) => { o.q = o.c; })), code('bad_key'));
});

// ---------- Argon2id ----------

test('password: Argon2id is deterministic for the same salt and different for another', async () => {
  const params = q.newPasswordKeyParams({ memoryKiB: 19456, passes: 2, parallelism: 1 });
  const k1 = await q.derivePasswordKey('correct horse', params);
  assert.equal(k1.length, 32);
  assert.ok(k1.equals(await q.derivePasswordKey('correct horse', q.decodePasswordKeyParams(q.encodePasswordKeyParams(params)))));
  assert.ok(!k1.equals(await q.derivePasswordKey('correct horsf', params)));
  assert.ok(!k1.equals(await q.derivePasswordKey('correct horse', { ...params, salt: randomBytes(16) })));
  await assert.rejects(q.derivePasswordKey('', params), code('bad_input'));
});

test('password: weaker stored parameters and unknown algorithms are refused', () => {
  const text = q.encodePasswordKeyParams(q.newPasswordKeyParams());
  assert.throws(() => q.decodePasswordKeyParams(edit(text, 'gqa1:', (o) => { o.m = 1024; })), code('downgrade'));
  assert.throws(() => q.decodePasswordKeyParams(edit(text, 'gqa1:', (o) => { o.t = 1; })), code('downgrade'));
  assert.throws(() => q.decodePasswordKeyParams(edit(text, 'gqa1:', (o) => { o.alg = 'PBKDF2'; })), code('unknown_alg'));
  assert.throws(() => q.decodePasswordKeyParams(edit(text, 'gqa1:', (o) => { o.s = b64(Buffer.alloc(4)); })), code('bad_format'));
  assert.throws(() => q.newPasswordKeyParams({ memoryKiB: 1024 }), code('downgrade'));
});

// ---------- self-test, module rules ----------

test('self-test passes on this Node (OpenSSL 3.5+)', () => {
  assert.ok(process.versions.openssl.localeCompare('3.5', undefined, { numeric: true }) >= 0);
  assert.deepEqual(q.runQslSelfTest(), { ok: true, failed: [] });
});

test('module uses Node crypto only (no third-party imports)', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const dir = new URL('../src/security/qsl/', import.meta.url);
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.ts'))) {
    const src = readFileSync(new URL(f, dir), 'utf8');
    // One first-party exception: the shared key errors (fail closed on a missing key), which import nothing.
    for (const m of src.matchAll(/from '([^']+)'/g)) assert.ok(m[1].startsWith('node:') || m[1].startsWith('./') || m[1] === '../../encryption/key-errors.js', `${f} imports ${m[1]}`);
  }
  const keyErrors = readFileSync(new URL('../src/encryption/key-errors.ts', import.meta.url), 'utf8');
  assert.deepEqual([...keyErrors.matchAll(/from '([^']+)'/g)], [], 'key-errors.ts imports nothing');
});

// ---------- NIST ACVP known-answer tests (fixtures/qsl, see its README) ----------

const { gunzipSync } = await import('node:zlib');
const { readFileSync } = await import('node:fs');
const nodeCrypto = await import('node:crypto');
const KAT = JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/qsl/nist-acvp-mlkem768-mldsa65.json.gz', import.meta.url))).toString('utf8'));
const H = (hex) => Buffer.from(hex, 'hex');
// PKCS#8 with the expanded private key (CHOICE expandedKey), to load NIST's dk / sk.
const derLen = (n) => (n < 128 ? Buffer.from([n]) : n < 256 ? Buffer.from([0x81, n]) : Buffer.from([0x82, n >> 8, n & 255]));
const tlv = (tag, body) => Buffer.concat([Buffer.from([tag]), derLen(body.length), body]);
const OID = { mlkem768: H('0609608648016503040402'), mldsa65: H('0609608648016503040312') };
const expandedPrivateKey = (oid, expanded) => nodeCrypto.createPrivateKey({
  key: tlv(0x30, Buffer.concat([H('020100'), tlv(0x30, oid), tlv(0x04, tlv(0x04, expanded))])), format: 'der', type: 'pkcs8',
});
const rawPublic = (k) => nodeCrypto.createPublicKey(k).export({ format: 'raw-public' });
const succeeds = (fn) => { try { fn(); return true; } catch { return false; } };

test('KAT: fixture comes from the NIST ACVP-Server and covers the expected groups', () => {
  assert.equal(KAT.source.repository, 'https://github.com/usnistgov/ACVP-Server');
  assert.match(KAT.source.commit, /^[0-9a-f]{40}$/);
  assert.equal(KAT.mlkem768.keyGen.length, 10);
  assert.equal(KAT.mlkem768.decapsulation.length, 10);
  assert.equal(KAT.mldsa65.sigVerPureExternal.length, 15);
});

test('KAT ML-KEM-768 keyGen (FIPS 203): seed d||z gives NIST ek and dk', () => {
  for (const t of KAT.mlkem768.keyGen) {
    const key = nodeCrypto.createPrivateKey({ key: Buffer.concat([H(t.d), H(t.z)]), format: 'raw-seed', asymmetricKeyType: 'ml-kem-768' });
    assert.ok(rawPublic(key).equals(H(t.ek)), `tcId ${t.tcId} ek`);
    assert.ok(key.export({ format: 'der', type: 'pkcs8' }).includes(H(t.dk)), `tcId ${t.tcId} dk`);
  }
});

test('KAT ML-KEM-768 decapsulation: NIST dk and c give NIST k (valid and modified ciphertexts)', () => {
  for (const t of [...KAT.mlkem768.encapsulation, ...KAT.mlkem768.decapsulation]) {
    const dk = expandedPrivateKey(OID.mlkem768, H(t.dk));
    assert.ok(nodeCrypto.decapsulate(dk, H(t.c)).equals(H(t.k)), `tcId ${t.tcId} ${t.reason ?? ''}`);
    if (t.ek) assert.ok(rawPublic(dk).equals(H(t.ek)), `tcId ${t.tcId} ek`);
  }
  // A modified ciphertext gives the implicit-rejection key, never an error (FIPS 203).
  assert.ok(KAT.mlkem768.decapsulation.some((t) => t.testPassed === false));
});

test('KAT ML-KEM-768 key checks: invalid dk (hash) and ek (coefficients) are refused', () => {
  for (const t of KAT.mlkem768.decapsulationKeyCheck) {
    assert.equal(succeeds(() => expandedPrivateKey(OID.mlkem768, H(t.dk))), t.testPassed, `tcId ${t.tcId} ${t.reason}`);
  }
  for (const t of KAT.mlkem768.encapsulationKeyCheck) {
    assert.equal(succeeds(() => q.hybridEncapsulate(Buffer.concat([Buffer.alloc(32, 9), H(t.ek)]))), t.testPassed, `tcId ${t.tcId} ${t.reason}`);
  }
});

test('KAT ML-DSA-65 keyGen (FIPS 204): seed gives NIST pk and sk', () => {
  for (const t of KAT.mldsa65.keyGen) {
    const key = nodeCrypto.createPrivateKey({ key: H(t.seed), format: 'raw-seed', asymmetricKeyType: 'ml-dsa-65' });
    assert.ok(rawPublic(key).equals(H(t.pk)), `tcId ${t.tcId} pk`);
    assert.ok(key.export({ format: 'der', type: 'pkcs8' }).includes(H(t.sk)), `tcId ${t.tcId} sk`);
  }
});

test('KAT ML-DSA-65 sigVer (pure, with context): NIST verdicts match, incl. modified signatures and messages', () => {
  for (const t of KAT.mldsa65.sigVerPureExternal) {
    const pk = nodeCrypto.createPublicKey({ key: H(t.pk), format: 'raw-public', asymmetricKeyType: 'ml-dsa-65' });
    let ok = false;
    try { ok = nodeCrypto.verify(null, H(t.message), { key: pk, context: H(t.context) }, H(t.signature)); } catch { ok = false; }
    assert.equal(ok, t.testPassed, `tcId ${t.tcId} ${t.reason}`);
  }
});
