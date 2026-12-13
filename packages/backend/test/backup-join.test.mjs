// SYNC-BACKUP-01 board SB2: the first computer hands the sync place and the keys to
// the owner's new computer, which brings the newest data; the carried keys go into
// secrets.env only after that exact backup was put in place. One throwaway data dir
// plays both computers (the new one drops its copy first). No network.
// Run: node --import tsx --test test/backup-join.test.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const backendDir = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'ap-sync-'));
const data = join(dir, '.data');
const outside = join(dir, 'Girru Backups');
const placeA = join(dir, 'place-a');
const placeB = join(dir, 'place-b');
for (const p of [join(data, 'encryption'), join(data, 'agents', 'g-lead'), placeA, placeB]) mkdirSync(p, { recursive: true });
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
const Arch = await import(join(backendDir, 'src/services/backup-archive.ts'));
const Dest = await import(join(backendDir, 'src/services/backup-destinations.ts'));
const Sync = await import(join(backendDir, 'src/services/backup-sync.ts'));
const Join = await import(join(backendDir, 'src/services/backup-join.ts'));
const { generateToken } = await import(join(backendDir, 'src/auth/jwt.ts'));
const { buildServer } = await import(join(backendDir, 'src/api/app.ts'));
const app = await buildServer({ logger: false });
await app.ready();
const call = (user, method, url, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${generateToken(user, 1)}` }, ...(payload ? { payload } : {}) });
const ok = async (r, code = 200) => { const x = await r; assert.equal(x.statusCode, code, x.body); return x.json(); };
after(async () => { Sync.stopBackupSync(); await app.close().catch(() => {}); rmSync(dir, { recursive: true, force: true }); });

const syncDir = join(placeA, 'girru-offsite', Dest.SYNC_DIR);
const blobs = () => (existsSync(syncDir) ? readdirSync(syncDir).filter((n) => n.endsWith('.gbk')).sort() : []);

const joinFile = join(data, B.JOIN_FILE), marker = join(data, B.RESTORE_MARKER), secretsFile = join(data, 'secrets.env');
const rules = join(data, 'agents', 'g-lead', 'rules.md');
let a; let sent;

test('the first computer: sends its newest data, then hands over the place, its sign-in and the keys', async () => {
  a = (await ok(call('s-owner', 'POST', '/api/backups/destinations', { type: 'folder', folder: placeA, label: 'Place A' }))).destination;
  await assert.rejects(Join.handoverPackage(), (e) => e.code === 'sync_off');
  await ok(call('s-owner', 'PUT', `/api/backups/destinations/${a.id}/sync`, { on: true }));
  await assert.rejects(Join.handoverPackage(), (e) => e.code === 'nothing_to_bring');
  writeFileSync(rules, 'from the first computer\n');
  const going = Sync.syncNow('button');
  assert.deepEqual(await Join.handoverPackage(), { wait: true }, 'still sending: the new computer waits');
  sent = (await going).backupId;
  const h = await Join.handoverPackage();
  assert.equal(h.backup.id, sent); assert.equal(h.place.id, a.id); assert.equal(h.place.label, 'Place A');
  assert.equal(Buffer.from(h.dataKey.key, 'base64').length, 32);
  assert.deepEqual(h.secrets, { MASTER_ENCRYPTION_KEY: process.env.MASTER_ENCRYPTION_KEY, ENCRYPTION_KEY: process.env.ENCRYPTION_KEY, WORKFLOW_SECRET: process.env.WORKFLOW_SECRET, BACKUP_ENCRYPTION_KEY: process.env.BACKUP_ENCRYPTION_KEY });
  assert.equal(h.secrets.JWT_SECRET, undefined, 'the sign-in secret stays per computer');
  assert.ok(Buffer.byteLength(JSON.stringify(h)) < 64_000, 'fits one message on the computer link');
});

const asNew = async () => { const h = await Join.handoverPackage(); try { B.deleteBackup(h.backup.id); } catch { /* already gone here */ } return h; };
const firstKeys = { MASTER_ENCRYPTION_KEY: randomBytes(32).toString('base64'), ENCRYPTION_KEY: randomBytes(32).toString('hex'), WORKFLOW_SECRET: randomBytes(32).toString('hex') };

test('a handover that does not open, or does not make sense, leaves nothing behind', async () => {
  const h = await asNew();
  await assert.rejects(Join.joinFromHandover({ ...h, dataKey: { id: h.dataKey.id, key: randomBytes(32).toString('base64') } }, 's-owner'), (e) => e.code === 'cannot_open');
  assert.equal(existsSync(joinFile), false); assert.equal(existsSync(marker), false);
  assert.throws(() => B.getBackup(h.backup.id));
  for (const bad of [null, { ...h, version: 2 }, { ...h, secrets: { ...h.secrets, ENCRYPTION_KEY: 'short' } }, { ...h, dataKey: { id: h.dataKey.id, key: 'AAAA' } }, { ...h, place: { ...h.place, config: 'x' } }]) {
    await assert.rejects(Join.joinFromHandover(bad, 's-owner'), (e) => e.code === 'handover_invalid');
  }
  assert.equal(existsSync(joinFile), false);
});

test('the new computer brings the newest data; its keys change only after that restore went in place', async () => {
  writeFileSync(secretsFile, `JWT_SECRET=${'j'.repeat(64)}\nENCRYPTION_KEY=${'a'.repeat(64)}\n`, { mode: 0o600 });
  writeFileSync(rules, 'made on the new computer\n');
  const h = await asNew();
  // This computer's own account link (made when it signed in) travels beside the keys, to be given back after the restart.
  db.prepare(`INSERT INTO dpro_local_principals(user_id,origin,account_id,issuer,subject,security_epoch,registry_version,device_id,device_public_key,approved_family_id,approved_token_version,approved_factor_version,verified_at,created_at) VALUES ('s-owner','https://id.example.test','acc-1','iss','sub',1,1,'new-dev','new-key','fam-new',1,0,1,1)`).run();
  // The new computer made its own backup key at first start; the backup opens with the handed-over one.
  const firstBackupKey = process.env.BACKUP_ENCRYPTION_KEY;
  process.env.BACKUP_ENCRYPTION_KEY = randomBytes(32).toString('hex');
  let r;
  try { r = await Join.joinFromHandover({ ...h, secrets: { ...firstKeys, BACKUP_ENCRYPTION_KEY: h.secrets.BACKUP_ENCRYPTION_KEY } }, 's-owner'); }
  finally { process.env.BACKUP_ENCRYPTION_KEY = firstBackupKey; }
  assert.equal(r.backupId, sent); assert.ok(r.undoId, 'the new computer is backed up first');
  assert.equal(JSON.parse(readFileSync(joinFile, 'utf8')).secrets.BACKUP_ENCRYPTION_KEY, firstBackupKey, 'the handed-over backup key becomes this computer\'s after the restart');
  assert.equal(JSON.parse(readFileSync(joinFile, 'utf8')).link.principal.device_id, 'new-dev', 'this computer notes its own account link');
  assert.ok(existsSync(marker));
  const active = JSON.parse(readFileSync(join(placeA, 'girru-offsite', Dest.SYNC_DIR, Dest.ACTIVE_FILE), 'utf8'));
  assert.equal(active.released, false, 'the new computer works now; the first one waits until work moves back');
  assert.equal(active.instance, Dest.thisOrigin().instance);
  assert.equal(statSync(joinFile).mode & 0o777, 0o600);
  assert.equal(readFileSync(secretsFile, 'utf8').includes(firstKeys.MASTER_ENCRYPTION_KEY), false, 'nothing changes before the restart');
  const s = await ok(call('s-owner', 'GET', '/api/backups/sync'));
  assert.equal(s.lastDirection, 'brought');
  const done = await B.applyPendingRestore();
  assert.equal(done.ok, true, done.error);
  assert.equal(readFileSync(rules, 'utf8'), 'from the first computer\n');
  const now = readFileSync(secretsFile, 'utf8');
  for (const [k, v] of Object.entries(firstKeys)) assert.ok(now.includes(`${k}=${v}\n`), k);
  assert.ok(now.includes(`JWT_SECRET=${'j'.repeat(64)}`), 'the sign-in secret stays');
  assert.ok(!now.includes('a'.repeat(64)), 'the old key is replaced, not kept twice');
  assert.equal(statSync(secretsFile).mode & 0o777, 0o600);
  assert.ok(readFileSync(join(data, 'secrets.before-join.env'), 'utf8').includes('a'.repeat(64)), 'the replaced keys are kept beside it');
  assert.equal(existsSync(joinFile), false);
  const linkFile = join(data, B.JOINED_PRINCIPAL_FILE);
  assert.equal(JSON.parse(readFileSync(linkFile, 'utf8')).principal.device_id, 'new-dev', 'its own link waits for the next account start');
  rmSync(linkFile, { force: true });
});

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
