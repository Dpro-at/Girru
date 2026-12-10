// QSL-01 (Mohamed, 2026-12-10): the keychain and g2 are on from the start for new profiles only.
// New profile: the desktop custody makes a keychain key (mock safeStorage, no real keychain), the
// secrets are sealed with it, no plain key or secret is on disk, and a restart reads them back.
// Existing profile: keeps secrets.env and g1 opening, even when the same user already has a key.
// Run: node --import tsx --test test/qsl-new-profile-defaults.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const backendDir = process.cwd();
const require = createRequire(import.meta.url);
const { createSecretsKeyCustody, keychainForProfile } = require(path.join(backendDir, '../desktop/src/secrets-key-custody.cjs'));
const { bootstrapSecrets, REQUIRED_SECRETS } = await import(path.join(backendDir, 'src/config/secrets-bootstrap.ts'));
const { isNewProfile, recordNewProfileDefaults, readProfileDefaults, PROFILE_DEFAULTS_FILE } = await import(path.join(backendDir, 'src/config/profile-defaults.ts'));
const { linkG2On } = await import(path.join(backendDir, 'src/devices/transport.ts'));

const quiet = () => {};
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ap-new-profile-'));
function mockSafeStorage() {
  const k = crypto.randomBytes(32);
  return {
    getSelectedStorageBackend: () => 'keychain',
    isEncryptionAvailable: () => true,
    encryptString(t) { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', k, iv); const o = Buffer.concat([c.update(t, 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), o]); },
    decryptString(b) { const d = crypto.createDecipheriv('aes-256-gcm', k, b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'); },
  };
}
const files = (dir) => fs.readdirSync(dir, { recursive: true }).map((f) => path.join(dir, f)).filter((f) => fs.statSync(f).isFile());
/** One start the way the app does it: decide, get the key over "IPC", bootstrap, record defaults. */
async function start(dataDir, settings, safeStorage, env = {}) {
  const fresh = isNewProfile(dataDir, path.join(dataDir, 'agent-player.db'));
  const custody = createSecretsKeyCustody({ root: path.join(settings, 'secrets-custody'), safeStorage, platform: 'darwin' });
  const keychain = keychainForProfile({ env, dataDir });
  const irk = keychain ? await custody.getKey({ create: true }) : null;
  const values = {};
  const report = bootstrapSecrets({ dataDir, irk, env: values, log: quiet });
  if (fresh) recordNewProfileDefaults(dataDir);
  return { report, values, irk };
}

test('new profile: keychain on, no plain key or secret on disk, a restart reads the same secrets; g2 on', async () => {
  const root = tmp(), dataDir = path.join(root, 'data'), settings = path.join(root, 'settings'), safeStorage = mockSafeStorage();
  assert.equal(keychainForProfile({ env: {}, dataDir }), true);
  const first = await start(dataDir, settings, safeStorage);
  assert.equal(first.report.custody, 'keychain');
  assert.ok(!fs.existsSync(path.join(dataDir, 'secrets.env')), 'no secrets.env');
  for (const f of [...files(dataDir), ...files(settings)]) {
    const bytes = fs.readFileSync(f);
    assert.ok(!bytes.includes(first.irk) && !bytes.includes(Buffer.from(first.irk.toString('hex'))), `keychain key in ${path.basename(f)}`);
    for (const { name } of REQUIRED_SECRETS) assert.ok(!bytes.includes(Buffer.from(first.values[name])), `${name} in ${path.basename(f)}`);
  }
  // Restart: a new custody object (new process) opens the same key and the same secrets.
  const again = await start(dataDir, settings, safeStorage);
  assert.ok(again.irk.equals(first.irk));
  for (const { name } of REQUIRED_SECRETS) assert.equal(again.values[name], first.values[name]);
  assert.deepEqual(again.report.generated, []);
  // Without the keychain the sealed secrets are refused, never regenerated.
  assert.throws(() => bootstrapSecrets({ dataDir, env: {}, log: quiet }), /keychain/);
  // g2 is on for this profile, and stays so; GIRRU_LINK_G2=off still wins.
  assert.deepEqual(readProfileDefaults(dataDir), { linkG2: true });
  const prev = process.env.AGENT_PLAYER_DATA_DIR;
  process.env.AGENT_PLAYER_DATA_DIR = dataDir;
  try { assert.equal(linkG2On({}), true); assert.equal(linkG2On({ GIRRU_LINK_G2: 'off' }), false); } finally { if (prev === undefined) delete process.env.AGENT_PLAYER_DATA_DIR; else process.env.AGENT_PLAYER_DATA_DIR = prev; }
  // A sealed profile keeps the keychain even when the switch says off.
  assert.equal(keychainForProfile({ env: { GIRRU_SECRETS_KEYCHAIN: 'off' }, dataDir }), true);
});

test('existing profile: keeps secrets.env and g1 opening, even when the user already has a keychain key', async () => {
  const root = tmp(), settings = path.join(root, 'settings'), safeStorage = mockSafeStorage();
  // An older profile, started before this version: plain secrets, a database, no defaults file.
  const old = path.join(root, 'old');
  bootstrapSecrets({ dataDir: old, env: {}, log: quiet });
  fs.writeFileSync(path.join(old, 'agent-player.db'), '');
  const before = fs.readFileSync(path.join(old, 'secrets.env'));
  // The same user makes a new profile (keychain key now exists).
  await start(path.join(root, 'new'), settings, safeStorage);
  assert.ok(createSecretsKeyCustody({ root: path.join(settings, 'secrets-custody'), safeStorage }).exists());
  assert.equal(isNewProfile(old, path.join(old, 'agent-player.db')), false);
  assert.equal(keychainForProfile({ env: {}, dataDir: old }), false, 'not moved automatically');
  const r = await start(old, settings, safeStorage);
  assert.equal(r.report.custody, 'file');
  assert.ok(fs.readFileSync(path.join(old, 'secrets.env')).equals(before), 'secrets.env unchanged');
  assert.ok(!fs.existsSync(path.join(old, 'secrets.sealed')));
  assert.ok(!fs.existsSync(path.join(old, PROFILE_DEFAULTS_FILE)));
  assert.deepEqual(readProfileDefaults(old), { linkG2: false });
  // A profile with only a database (secrets from .env) is not new either.
  const dbOnly = path.join(root, 'db-only'); fs.mkdirSync(dbOnly); fs.writeFileSync(path.join(dbOnly, 'agent-player.db'), '');
  assert.equal(keychainForProfile({ env: {}, dataDir: dbOnly }), false);
  // The owner can still choose: =on moves it, =off keeps a new profile on the file.
  assert.equal(keychainForProfile({ env: { GIRRU_SECRETS_KEYCHAIN: 'on' }, dataDir: old }), true);
  assert.equal(keychainForProfile({ env: { GIRRU_SECRETS_KEYCHAIN: 'off' }, dataDir: path.join(root, 'none') }), false);
  // A defaults file that is not ours is ignored.
  fs.writeFileSync(path.join(old, PROFILE_DEFAULTS_FILE), '{"linkG2":"yes"}');
  assert.deepEqual(readProfileDefaults(old), { linkG2: false });
});

test('no keychain on this computer (Linux basic_text): a new profile keeps secrets.env and starts', async () => {
  const root = tmp(), dataDir = path.join(root, 'data');
  const safeStorage = { ...mockSafeStorage(), getSelectedStorageBackend: () => 'basic_text' };
  const custody = createSecretsKeyCustody({ root: path.join(root, 'settings', 'secrets-custody'), safeStorage, platform: 'linux' });
  assert.equal(keychainForProfile({ env: {}, dataDir }), true);
  await assert.rejects(custody.getKey({ create: true }), /secrets_os_encryption_unavailable/);
  // The app hands the backend no key (backend-process logs the refusal); the backend keeps the file.
  const r = bootstrapSecrets({ dataDir, irk: null, env: {}, log: quiet });
  assert.equal(r.custody, 'file');
  assert.ok(!fs.existsSync(path.join(dataDir, 'secrets.sealed')));
});
