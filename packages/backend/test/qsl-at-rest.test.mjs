// QSL-01 Q4: stored secrets (saved credentials, Settings API keys) move from the older
// iv:tag:ciphertext format to gq1 records bound to their place. Off by default. On a
// synthetic database in a throwaway folder: counts stay equal, every value opens, values
// swapped between rows fail, the older reader still works, and the rollback writes the
// older format back. No network.
// Run: node --import tsx --test test/qsl-at-rest.test.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const backendDir = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'ap-q4-'));
process.env.HOME = dir;
process.env.AGENT_PLAYER_DATA_DIR = join(dir, '.data');
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
process.env.NODE_ENV = 'test';
delete process.env.GIRRU_AT_REST_GQ1;
globalThis.fetch = async (url) => { throw new Error(`unexpected network call in test: ${url}`); };
const quiet = () => {}; console.log = quiet; console.info = quiet; console.warn = quiet; console.error = quiet;

const { getDatabase } = await import(join(backendDir, 'src/db/database.ts'));
const db = getDatabase();
await db.initialize();
const { getCredentialStorage } = await import(join(backendDir, 'src/credentials/storage.ts'));
await getCredentialStorage().initialize();
const { getCredentialManager } = await import(join(backendDir, 'src/credentials/manager.ts'));
const { CredentialType } = await import(join(backendDir, 'src/credentials/types.ts'));
const { SettingsManager } = await import(join(backendDir, 'src/settings/settings-manager.ts'));
const S = await import(join(backendDir, 'src/settings/encryption.ts'));
const C = await import(join(backendDir, 'src/credentials/encryption.ts'));
const { resealAtRest } = await import(join(backendDir, 'src/services/at-rest-reseal.ts'));
after(() => rmSync(dir, { recursive: true, force: true }));

const raw = () => db.getDb().prepare('SELECT id, encrypted_value, iv, auth_tag FROM credentials ORDER BY id').all();
const rawSettings = () => JSON.parse(db.getDb().prepare("SELECT value FROM app_settings WHERE key = 'agent_settings'").get().value);
const values = new Map();
const manager = getCredentialManager();
const settings = new SettingsManager();
const CLAUDE = `sk-ant-test-${randomBytes(12).toString('hex')}`, OPENAI = `sk-test-${randomBytes(12).toString('hex')}`;

test('off by default: new values keep the older format', async () => {
  for (let i = 0; i < 6; i++) {
    const value = `secret-${i}-${randomBytes(8).toString('hex')}`;
    const c = await manager.create({ name: `cred_${i}`, type: CredentialType.API_KEY, value, skillId: 'test', userId: 'q4-owner' });
    values.set(c.id, value);
  }
  await settings.updateSettings({ claude: { apiKey: CLAUDE }, openai: { apiKey: OPENAI } });
  for (const r of raw()) { assert.notEqual(r.iv, C.GQ1_MARKER); assert.match(r.encrypted_value, /^[0-9a-f]+$/); }
  assert.ok(S.isLegacyEncrypted(rawSettings().claude.apiKey));
  assert.ok(S.isLegacyEncrypted(S.encrypt('x', S.settingsKeyPlace('claude'))), 'without the switch even a placed value is written the older way');
});

test('re-seal to gq1: counts equal, every value opens, a second run changes nothing', async () => {
  const before = raw().length;
  const r = await resealAtRest('gq1');
  assert.deepEqual(r.credentials, { changed: 6, kept: 0, failed: 0 });
  assert.deepEqual(r.settings, { changed: 2, kept: 0, failed: 0 });
  const rows = raw();
  assert.equal(rows.length, before);
  for (const row of rows) { assert.equal(row.iv, C.GQ1_MARKER); assert.equal(row.auth_tag, C.GQ1_MARKER); assert.match(row.encrypted_value, /^gq1:/); }
  for (const [id, value] of values) assert.equal(await manager.getValue(id), value);
  assert.match(rawSettings().claude.apiKey, /^gq1:/);
  assert.equal(await settings.getApiKey('claude'), CLAUDE);
  assert.equal(await settings.getApiKey('openai'), OPENAI);
  const again = await resealAtRest('gq1');
  assert.equal(again.credentials.changed, 0); assert.equal(again.settings.changed, 0);
  for (const row of raw()) assert.ok(!JSON.stringify(row).includes(values.get(row.id)), 'no plaintext');
});

test('a value moved to another row does not open there', async () => {
  const [a, b] = raw();
  const swap = db.getDb().prepare('UPDATE credentials SET encrypted_value = ? WHERE id = ?');
  swap.run(b.encrypted_value, a.id); swap.run(a.encrypted_value, b.id);
  await assert.rejects(manager.getValue(a.id), /Decryption failed/);
  await assert.rejects(manager.getValue(b.id), /Decryption failed/);
  swap.run(a.encrypted_value, a.id); swap.run(b.encrypted_value, b.id);
  assert.equal(await manager.getValue(a.id), values.get(a.id));
  // The Claude key copied into the OpenAI slot does not open as the OpenAI key.
  const s = rawSettings();
  assert.throws(() => S.decrypt(s.claude.apiKey, S.settingsKeyPlace('openai')));
  assert.throws(() => S.decrypt(s.claude.apiKey), 'a gq1 value needs its place');
});

test('the older reader still works: an older-format value written next to gq1 ones opens', async () => {
  const value = `legacy-${randomBytes(6).toString('hex')}`;
  const c = await manager.create({ name: 'cred_legacy', type: CredentialType.API_KEY, value, skillId: 'test', userId: 'q4-owner' });
  values.set(c.id, value);
  assert.notEqual(raw().find((r) => r.id === c.id).iv, C.GQ1_MARKER);
  assert.equal(await manager.getValue(c.id), value);
});

test('with the switch on, new and updated values are written as gq1', async () => {
  process.env.GIRRU_AT_REST_GQ1 = 'on';
  try {
    const value = `new-${randomBytes(6).toString('hex')}`;
    const c = await manager.create({ name: 'cred_new', type: CredentialType.API_KEY, value, skillId: 'test', userId: 'q4-owner' });
    values.set(c.id, value);
    assert.equal(raw().find((r) => r.id === c.id).iv, C.GQ1_MARKER);
    assert.equal(await manager.getValue(c.id), value);
    const changed = `changed-${randomBytes(6).toString('hex')}`;
    await manager.update(c.id, { value: changed }); values.set(c.id, changed);
    assert.equal(await manager.getValue(c.id), changed);
  } finally { delete process.env.GIRRU_AT_REST_GQ1; }
});

test('a value that does not open is kept exactly as stored and counted', async () => {
  const id = [...values.keys()].find((k) => raw().find((r) => r.id === k).iv !== C.GQ1_MARKER);
  // The older shape, but bytes that do not open (a damaged value).
  db.getDb().prepare('UPDATE credentials SET encrypted_value = ?, iv = ?, auth_tag = ? WHERE id = ?').run('ef'.repeat(8), 'ab'.repeat(16), 'cd'.repeat(16), id);
  const before = raw().find((r) => r.id === id);
  const r = await resealAtRest('gq1');
  assert.equal(r.credentials.failed, 1);
  assert.deepEqual(raw().find((x) => x.id === id), before, 'untouched');
  db.getDb().prepare('DELETE FROM credentials WHERE id = ?').run(id); values.delete(id);
});

test('rollback: back to the older format, every value opens with the older reader', async () => {
  const before = raw().length;
  const r = await resealAtRest('legacy');
  assert.equal(r.credentials.failed, 0); assert.equal(r.settings.failed, 0);
  assert.equal(raw().length, before);
  const legacy = new C.EncryptionService(process.env.ENCRYPTION_KEY);
  for (const row of raw()) {
    assert.notEqual(row.iv, C.GQ1_MARKER);
    assert.equal(await legacy.decrypt(row.encrypted_value, row.iv, row.auth_tag), values.get(row.id), 'read without knowing the place');
  }
  const s = rawSettings();
  assert.equal(S.decrypt(s.claude.apiKey), CLAUDE);
  assert.equal(S.decrypt(s.openai.apiKey), OPENAI);
});
