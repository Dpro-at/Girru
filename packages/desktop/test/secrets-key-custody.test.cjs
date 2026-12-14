'use strict';
// QSL-01 Q3: the keychain key for the backend's root secrets. safeStorage is a mock (no real keychain writes).
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const { createSecretsKeyCustody } = require('../src/secrets-key-custody.cjs');

function mockSafeStorage({ backend = 'keychain', available = true } = {}) {
  const k = crypto.randomBytes(32);
  return {
    getSelectedStorageBackend: () => backend,
    isEncryptionAvailable: () => available,
    encryptString(text) { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', k, iv); const out = Buffer.concat([c.update(text, 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), out]); },
    decryptString(b) { const d = crypto.createDecipheriv('aes-256-gcm', k, b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'); },
  };
}
const dir = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'girru-secrets-custody-')), 'secrets-custody');

test('makes one key, stores only OS ciphertext (0600 in 0700), and returns the same key later', async () => {
  const root = dir(), safeStorage = mockSafeStorage();
  const c = createSecretsKeyCustody({ root, safeStorage, platform: 'darwin' });
  assert.equal(await c.getKey(), null, 'no key is made unless asked');
  assert.equal(c.exists(), false);
  const key = await c.getKey({ create: true });
  assert.equal(key.length, 32);
  const file = path.join(root, 'secrets-key.bin'), bytes = fs.readFileSync(file);
  assert.ok(!bytes.includes(Buffer.from(key.toString('hex'))) && !bytes.includes(key), 'no plain key on disk');
  if (process.platform !== 'win32') { // Windows has no POSIX modes; its user profile folder guards the file.
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.equal(fs.statSync(root).mode & 0o777, 0o700);
  }
  assert.deepEqual(fs.readdirSync(root), ['secrets-key.bin'], 'no temp file left');
  const again = await createSecretsKeyCustody({ root, safeStorage, platform: 'darwin' }).getKey({ create: true });
  assert.ok(again.equals(key), 'never replaced');
});

test('another keychain cannot open it; Linux without a keyring and an unavailable keychain are refused', async () => {
  const root = dir();
  await createSecretsKeyCustody({ root, safeStorage: mockSafeStorage(), platform: 'darwin' }).getKey({ create: true });
  await assert.rejects(createSecretsKeyCustody({ root, safeStorage: mockSafeStorage(), platform: 'darwin' }).getKey());
  await assert.rejects(createSecretsKeyCustody({ root: dir(), safeStorage: mockSafeStorage({ backend: 'basic_text' }), platform: 'linux' }).getKey({ create: true }), /secrets_os_encryption_unavailable/);
  await assert.rejects(createSecretsKeyCustody({ root: dir(), safeStorage: mockSafeStorage({ available: false }), platform: 'darwin' }).getKey({ create: true }), /secrets_os_encryption_unavailable/);
});

test('a loosened folder or a linked key file is refused', async () => {
  const root = dir(), safeStorage = mockSafeStorage();
  const c = createSecretsKeyCustody({ root, safeStorage, platform: 'darwin' });
  await c.getKey({ create: true });
  if (process.platform !== 'win32') {
    fs.chmodSync(root, 0o755);
    await assert.rejects(c.getKey(), /secrets_custody_directory_refused/);
    fs.chmodSync(root, 0o700);
  }
  fs.linkSync(path.join(root, 'secrets-key.bin'), path.join(path.dirname(root), 'extra-link'));
  await assert.rejects(c.getKey(), /secrets_custody_file_refused/);
});

test('every profile uses the keychain; no switch is left (Mohamed, 2026-12-10)', () => {
  const custody = require('../src/secrets-key-custody.cjs');
  assert.equal(custody.keychainForProfile, undefined);
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.cjs'), 'utf8');
  assert.match(main, /const secretsInKeychain=true;/);
  assert.doesNotMatch(main, /GIRRU_SECRETS_KEYCHAIN/);
});
