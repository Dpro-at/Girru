// QSL-01 Q0: encryption keys fail closed. No temporary random key, no deleted
// master config, no plaintext saved because it looks encrypted, no erased API
// key when it cannot be decrypted, no new CBC data, no cut GCM tags.
//
// Run: node --import tsx --test test/qsl-key-fallbacks.test.mjs
// SQLite only, in a throwaway directory (cwd + HOME); random test-only keys.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const dir = mkdtempSync(join(tmpdir(), 'ap-qsl-q0-'));
mkdirSync(join(dir, '.data', 'audit'), { recursive: true });
process.chdir(dir);
process.env.HOME = dir;
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.NODE_ENV = 'test';
const KEY_A = randomBytes(32).toString('hex'); // throwaway, test only
const KEY_B = randomBytes(32).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = KEY_A;

const silent = async (fn) => {
  const s = { ...console };
  console.log = () => {}; console.info = () => {}; console.warn = () => {}; console.error = () => {};
  try { return await fn(); } finally { Object.assign(console, s); }
};
const withEnv = async (name, value, fn) => {
  const before = process.env[name];
  if (value === undefined) delete process.env[name]; else process.env[name] = value;
  try { return await fn(); } finally { if (before === undefined) delete process.env[name]; else process.env[name] = before; }
};

const { getDatabase, closeDatabase } = await import('../src/db/database.ts');
const settingsCrypto = await import('../src/settings/encryption.ts');
const { SettingsManager } = await import('../src/settings/settings-manager.ts');
const { EncryptionService } = await import('../src/credentials/encryption.ts');
const { KeyManager } = await import('../src/encryption/key-manager.ts');
const cryptoUtils = await import('../src/encryption/crypto-utils.ts');
const { EncryptionKeyMissingError, EncryptionKeyInvalidError } = await import('../src/encryption/key-errors.ts');

const db = getDatabase();
await silent(() => db.initialize());
const settings = await silent(() => new SettingsManager());
const storedRow = () => JSON.parse(db.getDb().prepare("SELECT value FROM app_settings WHERE key = 'agent_settings'").get().value);

test.after(() => {
  closeDatabase();
  process.chdir(tmpdir());
  rmSync(dir, { recursive: true, force: true });
});

test('settings encryption: no key or a malformed key throws, never a temporary key', async () => {
  await withEnv('ENCRYPTION_KEY', undefined, () => {
    assert.throws(() => settingsCrypto.encrypt('sk-test'), EncryptionKeyMissingError);
  });
  await withEnv('ENCRYPTION_KEY', 'not-hex', () => {
    assert.throws(() => settingsCrypto.encrypt('sk-test'), (e) => e instanceof EncryptionKeyInvalidError && !e.message.includes('not-hex'));
  });
  const sealed = settingsCrypto.encrypt('sk-test-value');
  assert.equal(settingsCrypto.decrypt(sealed), 'sk-test-value');
  const sealedEarlier = settingsCrypto.encrypt('sk-earlier');
  await withEnv('ENCRYPTION_KEY', undefined, () => {
    assert.throws(() => settingsCrypto.decrypt(sealedEarlier), EncryptionKeyMissingError);
  });
});

test('settings encryption: isEncrypted needs the exact stored shape; cut tags are refused', () => {
  const sealed = settingsCrypto.encrypt('x');
  assert.equal(settingsCrypto.isEncrypted(sealed), true);
  for (const lookalike of ['abcd:ef:12', 'aa:bb:cc', `${'a'.repeat(32)}:${'b'.repeat(32)}:`, `${'a'.repeat(32)}:${'b'.repeat(32)}:abc`]) {
    assert.equal(settingsCrypto.isEncrypted(lookalike), false, lookalike);
  }
  const [iv, tag, body] = sealed.split(':');
  assert.throws(() => settingsCrypto.decrypt(`${iv}:${tag.slice(0, 8)}:${body}`));
  const flipped = (parseInt(body[0], 16) ^ 1).toString(16) + body.slice(1);
  assert.throws(() => settingsCrypto.decrypt(`${iv}:${tag}:${flipped}`));
});

test('settings: a new API key is always encrypted, even when it looks like our stored shape', async () => {
  const lookalike = `${'1'.repeat(32)}:${'2'.repeat(32)}:${'3'.repeat(40)}`;
  await silent(() => settings.updateSettings({ claude: { apiKey: lookalike } }));
  const raw = storedRow().claude.apiKey;
  assert.notEqual(raw, lookalike);
  assert.equal(settingsCrypto.decrypt(raw, settingsCrypto.settingsKeyPlace('claude')), lookalike);
  assert.equal((await silent(() => settings.getSettings())).claude.apiKey, lookalike);
});

test('settings: an API key that cannot be decrypted is kept when other settings are saved', async () => {
  await silent(() => settings.updateSettings({ claude: { apiKey: 'sk-keep-me' } }));
  const before = storedRow().claude.apiKey;
  await withEnv('ENCRYPTION_KEY', KEY_B, async () => {
    const read = await silent(() => settings.getSettings());
    assert.equal(read.claude.apiKey, '');
    await silent(() => settings.updateSettings({ provider: 'local', claude: { apiKey: '••••' } }));
    assert.equal(storedRow().claude.apiKey, before);
    await silent(() => settings.updateSettings({ provider: 'local' }));
    assert.equal(storedRow().claude.apiKey, before);
  });
  assert.equal((await silent(() => settings.getSettings())).claude.apiKey, 'sk-keep-me');
  // A new key from the owner replaces it.
  await withEnv('ENCRYPTION_KEY', KEY_B, async () => {
    await silent(() => settings.updateSettings({ claude: { apiKey: 'sk-new' } }));
    assert.equal((await silent(() => settings.getSettings())).claude.apiKey, 'sk-new');
  });
});

test('settings: without ENCRYPTION_KEY a new API key is refused and nothing is written', async () => {
  const before = storedRow();
  await withEnv('ENCRYPTION_KEY', undefined, async () => {
    await assert.rejects(silent(() => settings.updateSettings({ openai: { apiKey: 'sk-plain' } })), EncryptionKeyMissingError);
  });
  assert.deepEqual(storedRow(), before);
  assert.equal(JSON.stringify(storedRow()).includes('sk-plain'), false);
});

test('credentials service: a key is required; the key is not exported; cut tags are refused', async () => {
  assert.throws(() => new EncryptionService(undefined), EncryptionKeyMissingError);
  assert.throws(() => new EncryptionService('abc'), EncryptionKeyInvalidError);
  const svc = new EncryptionService(KEY_A);
  assert.equal('getMasterKeyHex' in svc, false);
  const { encrypted, iv, authTag } = await svc.encrypt('secret-value');
  assert.equal(await svc.decrypt(encrypted, iv, authTag), 'secret-value');
  await assert.rejects(silent(() => svc.decrypt(encrypted, iv, authTag.slice(0, 8))));
  await assert.rejects(silent(() => new EncryptionService(KEY_B).decrypt(encrypted, iv, authTag)));
});

test('key manager: a missing master key fails closed and the stored master config stays', async () => {
  const keysDb = join(dir, '.data', 'encryption', 'keys-q0.db');
  const master = randomBytes(32).toString('base64'); // throwaway, test only
  await withEnv('MASTER_ENCRYPTION_KEY', master, async () => {
    const km = new KeyManager({}, 'sqlite');
    await silent(() => km.initialize(keysDb));
    km.close();
  });
  await withEnv('MASTER_ENCRYPTION_KEY', undefined, async () => {
    const km = new KeyManager({}, 'sqlite');
    await assert.rejects(silent(() => km.initialize(keysDb)), EncryptionKeyMissingError);
    assert.equal(km.rows.all("SELECT id FROM keys WHERE type = 'master'").length, 1);
    km.close();
    const fresh = new KeyManager({}, 'sqlite');
    await assert.rejects(silent(() => fresh.initialize(join(dir, '.data', 'encryption', 'keys-fresh.db'))), EncryptionKeyMissingError);
    fresh.close();
    const file = new KeyManager({ masterKeySource: 'file', masterKeyPath: join(dir, 'missing.key') }, 'sqlite');
    await assert.rejects(silent(() => file.initialize(join(dir, '.data', 'encryption', 'keys-file.db'))), EncryptionKeyMissingError);
    file.close();
  });
  await withEnv('MASTER_ENCRYPTION_KEY', master, async () => {
    const vault = new KeyManager({ masterKeySource: 'vault' }, 'sqlite');
    await assert.rejects(silent(() => vault.initialize(join(dir, '.data', 'encryption', 'keys-vault.db'))), /not implemented/);
    vault.close();
    // The same master key still opens the stored keys.
    const again = new KeyManager({}, 'sqlite');
    await silent(() => again.initialize(keysDb));
    again.close();
  });
});

test('crypto utils: nothing new is encrypted with CBC; GCM refuses a cut tag', () => {
  const key = randomBytes(32);
  assert.equal('encryptAES256CBC' in cryptoUtils, false);
  assert.equal('decryptAES256CBC' in cryptoUtils, false);
  assert.throws(() => cryptoUtils.encrypt('x', key, 'k', 'aes-256-cbc'), /Unsupported algorithm/);
  const sealed = cryptoUtils.encryptAES256GCM('hello', key, 'k');
  assert.equal(cryptoUtils.decrypt(sealed, key).toString(), 'hello');
  const cut = { ...sealed, authTag: Buffer.from(sealed.authTag, 'base64').subarray(0, 4).toString('base64') };
  assert.throws(() => cryptoUtils.decryptAES256GCM(cut, key));
});
