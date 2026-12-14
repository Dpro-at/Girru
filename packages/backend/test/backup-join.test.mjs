// What stays of a join on this computer: carried keys go into secrets.env only after
// that exact backup was put in place (a restore with the recovery code uses the same
// note), the restored account link takes this computer back, and only the owner may
// ask another computer for the work. One throwaway data dir. No network.
// Run: node --import tsx --test test/backup-join.test.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const backendDir = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'ap-sync-'));
const data = join(dir, '.data');
const outside = join(dir, 'Girru Backups');
for (const p of [join(data, 'encryption'), join(data, 'agents', 'g-lead')]) mkdirSync(p, { recursive: true });
process.chdir(dir);
process.env.HOME = dir;
process.env.AGENT_PLAYER_CONFIG_DIR = join(dir, 'cli-config');
process.env.AGENT_PLAYER_DATA_DIR = data;
process.env.DATABASE_PATH = join(data, 'agent-player.db');
process.env.GIRRU_BACKUPS_DIR = outside;
process.env.JWT_SECRET = randomBytes(64).toString('hex');
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex');
process.env.BACKUP_ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only (QSL-01 Q5)
process.env.MASTER_ENCRYPTION_KEY = randomBytes(32).toString('base64');
process.env.WORKFLOW_SECRET = randomBytes(32).toString('hex');
process.env.NODE_ENV = 'test';
globalThis.fetch = async (url) => { throw new Error(`unexpected network call in test: ${url}`); };
const quiet = () => {}; console.log = quiet; console.info = quiet; console.warn = quiet;

const { getDatabase } = await import(join(backendDir, 'src/db/database.ts'));
const db = getDatabase();
await db.initialize();
for (const [id, role] of [['s-owner', 'owner'], ['s-user', 'user']]) {
  db.prepare(`INSERT INTO users (id, email, username, full_name, password_hash, role, status, email_verified) VALUES (?, ?, ?, ?, 'x', ?, 'active', 1)`).run(id, `${id}@example.test`, id, id, role);
}
writeFileSync(join(data, 'agents', 'g-lead', 'rules.md'), 'be kind\n');
const { getKeyManager } = await import(join(backendDir, 'src/encryption/key-manager.ts'));
await getKeyManager().initialize(join(data, 'encryption', 'keys.db'));
const B = await import(join(backendDir, 'src/services/backups.ts'));
const { generateToken } = await import(join(backendDir, 'src/auth/jwt.ts'));
const { buildServer } = await import(join(backendDir, 'src/api/app.ts'));
const app = await buildServer({ logger: false });
await app.ready();
const call = (user, method, url, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${generateToken(user, 1)}` }, ...(payload ? { payload } : {}) });
after(async () => { await app.close().catch(() => {}); rmSync(dir, { recursive: true, force: true }); });

const joinFile = join(data, B.JOIN_FILE), secretsFile = join(data, 'secrets.env');
const firstKeys = { MASTER_ENCRYPTION_KEY: randomBytes(32).toString('base64'), ENCRYPTION_KEY: randomBytes(32).toString('hex'), WORKFLOW_SECRET: randomBytes(32).toString('hex') };
writeFileSync(secretsFile, `JWT_SECRET=${'j'.repeat(64)}\nENCRYPTION_KEY=${'a'.repeat(64)}\n`, { mode: 0o600 });

test('after a join the restored account link takes this computer back; another account is never bound', async () => {
  const P = await import(join(backendDir, 'src/accounts/joined-principal.ts'));
  const linkFile = join(data, B.JOINED_PRINCIPAL_FILE);
  const link = (account) => ({ principal: { origin: 'https://id.example.test', account_id: account, issuer: 'iss', subject: 'sub', device_id: 'new-dev', device_public_key: 'new-key', approved_family_id: 'fam-new', security_epoch: 2, registry_version: 5 }, pins: [{ device_id: 'first-dev', public_key: 'first-key', pinned_at: 7 }, { device_id: 'new-dev', public_key: 'new-key', pinned_at: 7 }] });
  db.prepare(`DELETE FROM dpro_local_principals WHERE user_id='s-owner'`).run();
  db.prepare(`INSERT INTO dpro_local_principals(user_id,origin,account_id,issuer,subject,security_epoch,registry_version,device_id,device_public_key,approved_family_id,approved_token_version,approved_factor_version,verified_at,created_at) VALUES ('s-owner','https://id.example.test','acc-1','iss','sub',1,1,'first-dev','first-key','fam-first',0,0,1,1)`).run();
  db.prepare(`INSERT INTO dpro_trusted_devices(user_id,account_id,device_id,public_key,pinned_at,revoked) VALUES ('s-owner','acc-1','new-dev','new-key',1,0)`).run();
  assert.equal(await P.adoptJoinedPrincipal(), 'none', 'nothing to do without a join');
  writeFileSync(linkFile, JSON.stringify(link('acc-1')), { mode: 0o600 });
  assert.equal(await P.adoptJoinedPrincipal(), 'rebound');
  const row = db.prepare(`SELECT * FROM dpro_local_principals WHERE user_id='s-owner'`).get();
  assert.deepEqual([row.device_id, row.device_public_key, row.approved_family_id, row.security_epoch, row.registry_version], ['new-dev', 'new-key', 'fam-new', 2, 5]);
  assert.equal(row.approved_token_version, db.prepare(`SELECT token_version FROM users WHERE id='s-owner'`).get().token_version);
  const pins = db.prepare(`SELECT device_id FROM dpro_trusted_devices WHERE user_id='s-owner' AND account_id='acc-1' AND revoked=0 ORDER BY device_id`).all().map((x) => x.device_id);
  assert.deepEqual(pins, ['first-dev'], 'it trusts the computer it came from, and is no peer of itself');
  assert.throws(() => readFileSync(linkFile), { code: 'ENOENT' }, 'runs once');
  writeFileSync(linkFile, JSON.stringify(link('acc-2')), { mode: 0o600 });
  assert.equal(await P.adoptJoinedPrincipal(), 'dropped');
  assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM dpro_local_principals WHERE user_id='s-owner'`).get().n, 0, 'another account: linked again, never bound');
  writeFileSync(linkFile, '{"principal":{"origin":1}}', { mode: 0o600 });
  assert.equal(await P.adoptJoinedPrincipal(), 'none'); assert.equal(existsSync(linkFile), false);
  db.prepare(`DELETE FROM dpro_trusted_devices WHERE user_id='s-owner'`).run();
});

test('carried keys for another backup are dropped, and never travel in a backup', async () => {
  const before = readFileSync(secretsFile, 'utf8');
  writeFileSync(joinFile, JSON.stringify({ backupId: 'not-this-one', secrets: firstKeys }), { mode: 0o600 });
  const made = await B.backUpNow('manual');
  const m = JSON.parse(readFileSync(join(B.getBackup(made.id).dir, 'manifest.json'), 'utf8'));
  assert.ok(!m.entries.some((e) => e.path === B.JOIN_FILE || e.path === 'secrets.before-join.env'));
  await B.requestRestore(made.id);
  const done = await B.applyPendingRestore();
  assert.equal(done.ok, true, done.error);
  assert.equal(readFileSync(secretsFile, 'utf8'), before);
  assert.equal(existsSync(joinFile), false);
});

test('owner only: a member cannot ask another computer for the keys', async () => {
  const x = await call('s-user', 'POST', '/api/backups/join', { deviceId: 'x', confirmed: true });
  assert.ok([401, 403].includes(x.statusCode), x.body);
});
