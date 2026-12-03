// SEC-EXT-DEL-01: removing an extension drops only that extension's own tables.
// An unknown id is refused, and `_` in a name is never a LIKE wildcard, so a short
// id such as "a" can no longer drop core tables (agents, audit_logs, ...).
// Run: node --import tsx --test test/extension-delete-tables.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const dir = mkdtempSync(join(tmpdir(), 'ap-extension-delete-'));
const backendDir = process.cwd();
process.chdir(dir); // extensions dir resolves to <cwd>/extensions
mkdirSync(join(dir, 'extensions', 'canary'), { recursive: true });
process.env.GIRRU_EXTENSIONS_DIR = join(dir, 'extensions'); // never the program's own folder
process.env.AGENT_PLAYER_DATA_DIR = join(dir, '.data');
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only

const { getDatabase, closeDatabase } = await import(join(backendDir, 'src/db/database.ts'));
const { generateToken } = await import(join(backendDir, 'src/auth/jwt.ts'));
const { default: Fastify } = await import('fastify');
const { extensionsRoutes, extensionOwnedTables } = await import(join(backendDir, 'src/api/routes/extensions.ts'));

const db = getDatabase();
await db.initialize();
db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status) VALUES ('u-admin', 'a@example.test', 'u-admin', 'x', 'admin', 'active')`).run();
const admin = `Bearer ${generateToken('u-admin', 1)}`;

for (const t of ['canary_items', 'app_canary__notes', 'canaryx_other', 'zz_core_like']) {
  db.exec(`CREATE TABLE IF NOT EXISTS ${t} (id TEXT)`);
}

const app = Fastify();
await app.register(extensionsRoutes);
await app.ready();

test.after(async () => {
  await app.close();
  closeDatabase();
  rmSync(dir, { recursive: true, force: true });
});

const tables = () => new Set(db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all().map((r) => r.name));

test('owned tables match a literal prefix only', () => {
  const all = ['agents', 'audit_logs', 'app_settings', 'a_b', 'canary_items', 'app_canary__notes', 'canaryx_other', 'CANARY_UP'];
  assert.deepEqual(extensionOwnedTables('canary', all), ['canary_items', 'app_canary__notes', 'CANARY_UP']);
  assert.deepEqual(extensionOwnedTables('a', all), ['a_b']); // not agents / audit_logs / app_settings
  assert.deepEqual(extensionOwnedTables('my-app', ['app_my_app__x', 'my-app_y', 'my_app_z']), ['app_my_app__x', 'my-app_y']);
  assert.deepEqual(extensionOwnedTables('../x', all), []);
  // Girru's own tables are never an extension's, whatever its id.
  assert.deepEqual(extensionOwnedTables('user', ['user_prefs', 'user_custom'], new Set(['user_prefs'])), ['user_custom']);
  assert.ok(!extensionOwnedTables('user', ['user_prefs']).includes('user_prefs'));
  assert.ok(!extensionOwnedTables('app', ['app_settings']).includes('app_settings'));
});

test('a leftover config row alone does not make an id removable', async () => {
  db.prepare(`INSERT OR REPLACE INTO extension_configs (extension_id, enabled, config_json) VALUES ('user', 0, '{}')`).run();
  const res = await app.inject({ method: 'DELETE', url: '/api/extensions/user', headers: { authorization: admin } });
  assert.equal(res.statusCode, 404, res.body);
  assert.ok(tables().has('user_prefs'));
});

test('an unknown id is refused and drops nothing', async () => {
  const before = tables();
  for (const id of ['a', 'z', 'user', 'agents']) {
    const res = await app.inject({ method: 'DELETE', url: `/api/extensions/${id}`, headers: { authorization: admin } });
    assert.equal(res.statusCode, 404, `${id}: ${res.body}`);
  }
  assert.deepEqual(tables(), before);
  assert.ok(tables().has('users'));
  assert.ok(tables().has('zz_core_like'));
});

test('a real extension drops only its own tables', async () => {
  const res = await app.inject({ method: 'DELETE', url: '/api/extensions/canary', headers: { authorization: admin } });
  assert.equal(res.statusCode, 200, res.body);
  const now = tables();
  assert.ok(!now.has('canary_items'));
  assert.ok(!now.has('app_canary__notes'));
  assert.ok(now.has('canaryx_other'));
  assert.ok(now.has('users'));
});
