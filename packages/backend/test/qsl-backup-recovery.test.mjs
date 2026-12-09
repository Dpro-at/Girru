// QSL-01 Q5: encrypted backups and the recovery code. A backup holds no readable data and
// no root secrets; the recovery code (shown once, never stored) restores it on a new profile;
// a wrong code fails and leaves nothing. The new profile runs in its own process with its
// own data folder and keys. Throwaway folders and keys only; no network.
// Run: node --import tsx --test test/qsl-backup-recovery.test.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { fork } from 'node:child_process';

const backendDir = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'ap-q5-'));
const data = join(dir, '.data');
const outside = join(dir, 'Girru Backups');
for (const p of [join(data, 'encryption'), join(data, 'agents', 'g-lead'), join(data, 'uploads')]) mkdirSync(p, { recursive: true });
process.chdir(dir);
process.env.HOME = dir;
process.env.AGENT_PLAYER_CONFIG_DIR = join(dir, 'cli-config');
process.env.AGENT_PLAYER_DATA_DIR = data;
process.env.DATABASE_PATH = join(data, 'agent-player.db');
process.env.GIRRU_BACKUPS_DIR = outside;
process.env.JWT_SECRET = randomBytes(64).toString('hex');
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex');
process.env.MASTER_ENCRYPTION_KEY = randomBytes(32).toString('base64');
process.env.WORKFLOW_SECRET = randomBytes(32).toString('hex');
process.env.BACKUP_ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
process.env.NODE_ENV = 'test';
globalThis.fetch = async (url) => { throw new Error(`unexpected network call in test: ${url}`); };
const quiet = () => {}; console.log = quiet; console.info = quiet; console.warn = quiet;

const SENTINEL = `Q5-SENTINEL-${randomBytes(8).toString('hex')}`;
const { getDatabase } = await import(join(backendDir, 'src/db/database.ts'));
const db = getDatabase();
await db.initialize();
db.prepare(`INSERT INTO users (id, email, username, full_name, password_hash, role, status, email_verified) VALUES ('q-owner', 'q@example.test', 'q', 'q', 'x', 'owner', 'active', 1)`).run();
writeFileSync(join(data, 'agents', 'g-lead', 'rules.md'), `be kind\n${SENTINEL}\n`);
writeFileSync(join(data, 'uploads', 'note.txt'), `${SENTINEL} in an upload\n`);
writeFileSync(join(data, 'secrets.env'), `ENCRYPTION_KEY=${process.env.ENCRYPTION_KEY}\n`, { mode: 0o600 });
const { getKeyManager } = await import(join(backendDir, 'src/encryption/key-manager.ts'));
await getKeyManager().initialize(join(data, 'encryption', 'keys.db'));
const B = await import(join(backendDir, 'src/services/backups.ts'));
const R = await import(join(backendDir, 'src/services/backup-recovery.ts'));
const F = await import(join(backendDir, 'src/security/qsl/file-seal.ts'));
const { generateToken } = await import(join(backendDir, 'src/auth/jwt.ts'));
const { buildServer } = await import(join(backendDir, 'src/api/app.ts'));
const app = await buildServer({ logger: false });
await app.ready();
const call = (method, url, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${generateToken('q-owner', 1)}` }, ...(payload ? { payload } : {}) });
const ok = async (r, code = 200) => { const x = await r; assert.equal(x.statusCode, code, x.body); return x.json(); };
after(async () => { await app.close().catch(() => {}); rmSync(dir, { recursive: true, force: true }); });

const allFiles = (root) => { const out = []; const visit = (p) => { for (const n of readdirSync(p, { withFileTypes: true })) { const f = join(p, n.name); if (n.isDirectory()) visit(f); else if (n.isFile()) out.push(f); } }; visit(root); return out; };
const contains = (root, needle) => allFiles(root).filter((f) => readFileSync(f).includes(Buffer.from(needle)));

test('a sealed file opens only whole, in order, in its own place, with its key', () => {
  const key = { kid: 'k1', key: randomBytes(32) };
  const src = join(dir, 'big.bin'); const sealed = join(dir, 'big.gqf'); const back = join(dir, 'big.out');
  const bytes = randomBytes(F.FILE_CHUNK * 2 + 12345);
  writeFileSync(src, bytes);
  F.sealFile(key, src, sealed, 'backup/test');
  assert.equal(statSync(sealed).mode & 0o777, 0o600);
  assert.ok(F.isSealedFile(sealed));
  F.openFile(() => key, sealed, back, 'backup/test');
  assert.deepEqual(readFileSync(back), bytes);
  rmSync(back);
  const fails = (mutate, label = 'backup/test', k = key) => {
    const copy = join(dir, `m-${randomBytes(3).toString('hex')}`);
    writeFileSync(copy, mutate(readFileSync(sealed)));
    assert.throws(() => F.openFile(() => k, copy, back, label));
    assert.equal(existsSync(back), false, 'nothing half-written is left');
  };
  fails((b) => { const c = Buffer.from(b); c[c.length - 40] ^= 1; return c; }); // a changed byte
  fails((b) => b.subarray(0, b.length - (F.FILE_CHUNK + 12345 + 20))); // the last chunk cut off
  assert.throws(() => F.openFile(() => key, sealed, back, 'backup/other'));
  assert.throws(() => F.openFile(() => ({ kid: 'k1', key: randomBytes(32) }), sealed, back, 'backup/test'));
  // Every file gets its own salt, so the same bytes under the same key never share a key stream.
  const again = join(dir, 'big2.gqf'); F.sealFile(key, src, again, 'backup/test');
  const salt = (f) => JSON.parse(readFileSync(f).subarray(8, 8 + readFileSync(f).readUInt32BE(4)).toString('utf8')).salt;
  assert.match(salt(sealed), /^[0-9a-f]{64}$/); assert.notEqual(salt(sealed), salt(again));
  // An empty file round-trips too.
  writeFileSync(src, ''); rmSync(sealed); F.sealFile(key, src, sealed, 'backup/test');
  F.openFile(() => key, sealed, back, 'backup/test'); assert.equal(readFileSync(back).length, 0);
});

let code; let backupId;
test('the recovery code: made once on this computer, never stored, and copied into each backup as a wrap', async () => {
  assert.deepEqual(await ok(call('GET', '/api/backups/recovery-code')), { hasCode: false, createdAt: null, current: false });
  const r = await call('POST', '/api/backups/recovery-code');
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(r.headers['cache-control'], 'no-store');
  code = r.json().code;
  assert.match(code, /^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){5}$/);
  const s = await ok(call('GET', '/api/backups/recovery-code'));
  assert.equal(s.hasCode, true); assert.equal(s.current, true);
  assert.equal(statSync(join(data, R.RECOVERY_FILE)).mode & 0o777, 0o600);
  assert.deepEqual(contains(data, code.replace(/-/g, '')), [], 'the code is stored nowhere');
  assert.deepEqual(contains(data, code), []);
  // Lower case, spaces and look-alike letters are read as the same code.
  assert.equal(R.normalizeRecoveryCode(code.toLowerCase().replace(/-/g, ' ')), code.replace(/-/g, ''));
  assert.equal(R.normalizeRecoveryCode('hello'), null);
});

test('a backup holds no readable data and no root secrets', async () => {
  const b = (await ok(call('POST', '/api/backups', {}))).backup;
  assert.equal(b.checked, true);
  backupId = b.id;
  const bdir = join(B.workspaceBackupsDir(), b.id);
  const m = JSON.parse(readFileSync(join(bdir, 'manifest.json'), 'utf8'));
  assert.equal(m.version, 2);
  assert.equal(m.crypto.kid, R.kidOf(Buffer.from(process.env.BACKUP_ENCRYPTION_KEY, 'hex')));
  assert.equal(m.crypto.recovery.bekKid, m.crypto.kid, 'the recovery wrap travels with the backup');
  assert.ok(!m.entries.some((e) => e.path === 'secrets.env'), 'the root secrets are not saved');
  for (const needle of [SENTINEL, process.env.ENCRYPTION_KEY, process.env.BACKUP_ENCRYPTION_KEY, process.env.MASTER_ENCRYPTION_KEY, process.env.WORKFLOW_SECRET, 'SQLite format 3']) {
    assert.deepEqual(contains(bdir, needle), [], `not readable in the backup: ${needle.slice(0, 12)}…`);
  }
  for (const e of m.entries) assert.ok(F.isSealedFile(join(bdir, e.root, e.path)), e.path);
  // Plain database snapshots were made in a private scratch folder inside the data folder, and removed.
  assert.deepEqual(existsSync(join(data, 'tmp')) ? readdirSync(join(data, 'tmp')).filter((x) => x.startsWith('backup-')) : [], []);
  assert.ok(!allFiles(bdir).some((f) => /\.(plain|tmp)$/.test(f)), 'no plain or temporary file in the backup folder');
});

test('on this computer a restore needs no code; with another backup key it asks for the code', async () => {
  const marker = join(data, B.RESTORE_MARKER);
  writeFileSync(join(data, 'agents', 'g-lead', 'rules.md'), 'changed later\n');
  await B.requestRestore(backupId);
  assert.ok(existsSync(join(data, B.RESTORE_STAGING)), 'opened into the private staging folder');
  const done = await B.applyPendingRestore();
  assert.equal(done.ok, true, done.error);
  assert.equal(readFileSync(join(data, 'agents', 'g-lead', 'rules.md'), 'utf8'), `be kind\n${SENTINEL}\n`);
  assert.equal(existsSync(join(data, B.RESTORE_STAGING)), false, 'the opened copy is wiped');
  assert.equal(existsSync(marker), false);
  const real = process.env.BACKUP_ENCRYPTION_KEY;
  process.env.BACKUP_ENCRYPTION_KEY = randomBytes(32).toString('hex');
  try {
    await assert.rejects(B.requestRestore(backupId), (e) => e.code === 'other_backup_key');
  } finally { process.env.BACKUP_ENCRYPTION_KEY = real; }
});

test('a wrong recovery code fails and asks for nothing', async () => {
  const marker = join(data, B.RESTORE_MARKER);
  const wrong = R.normalizeRecoveryCode(code).split('').reverse().join('');
  for (const bad of [wrong, 'hello', '', null]) {
    await assert.rejects(B.requestRestoreWithRecoveryCode(backupId, bad), (e) => e.status === 403 && e.code === 'bad_code');
  }
  const r = await call('POST', `/api/backups/${backupId}/restore-with-code`, { code: wrong });
  assert.equal(r.statusCode, 403);
  assert.equal(existsSync(marker), false); assert.equal(existsSync(join(data, B.JOIN_FILE)), false);
  assert.equal(existsSync(join(data, B.RESTORE_STAGING)), false);
});

test('a new profile restores the backup with the recovery code and takes over its keys', async () => {
  // The new computer: a fresh install with its own folder and keys; the owner copied the backup over.
  const home = join(dir, 'new-computer');
  const newData = join(home, '.data');
  const newOutside = join(home, 'Girru Backups');
  mkdirSync(newData, { recursive: true });
  const script = join(dir, 'new-computer.mjs');
  writeFileSync(script, `
    const { join } = await import('node:path');
    const { readFileSync, existsSync } = await import('node:fs');
    console.log = console.info = console.warn = () => {};
    const backendDir = ${JSON.stringify(backendDir)};
    const { getDatabase } = await import(join(backendDir, 'src/db/database.ts'));
    await getDatabase().initialize();
    const B = await import(join(backendDir, 'src/services/backups.ts'));
    const id = process.env.Q5_ID; const out = {};
    // The owner copied the backup folder into this computer's backups folder.
    (await import('node:fs')).cpSync(process.env.Q5_SRC, join(B.workspaceBackupsDir(), id), { recursive: true });
    try { await B.requestRestore(id); out.plain = 'restored'; } catch (e) { out.plain = e.code; }
    try { await B.requestRestoreWithRecoveryCode(id, 'AAAA-AAAA-AAAA-AAAA-AAAA-AAAA'); out.wrong = 'restored'; } catch (e) { out.wrong = e.code; }
    await B.requestRestoreWithRecoveryCode(id, process.env.Q5_CODE.toLowerCase());
    const done = await B.applyPendingRestore();
    out.ok = done.ok; out.error = done.error;
    out.rules = readFileSync(join(process.env.AGENT_PLAYER_DATA_DIR, 'agents', 'g-lead', 'rules.md'), 'utf8');
    out.secrets = readFileSync(join(process.env.AGENT_PLAYER_DATA_DIR, 'secrets.env'), 'utf8');
    out.recovery = JSON.parse(readFileSync(join(process.env.AGENT_PLAYER_DATA_DIR, 'recovery.json'), 'utf8')).bekKid;
    out.staging = existsSync(join(process.env.AGENT_PLAYER_DATA_DIR, B.RESTORE_STAGING));
    process.send(out, () => process.exit(0));
  `);
  const env = {
    ...process.env, HOME: home, AGENT_PLAYER_DATA_DIR: newData, DATABASE_PATH: join(newData, 'agent-player.db'), GIRRU_BACKUPS_DIR: newOutside,
    AGENT_PLAYER_CONFIG_DIR: join(home, 'cli-config'), JWT_SECRET: randomBytes(64).toString('hex'), ENCRYPTION_KEY: randomBytes(32).toString('hex'),
    MASTER_ENCRYPTION_KEY: randomBytes(32).toString('base64'), WORKFLOW_SECRET: randomBytes(32).toString('hex'), BACKUP_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
    Q5_ID: backupId, Q5_CODE: code, Q5_SRC: join(B.workspaceBackupsDir(), backupId),
  };
  const out = await new Promise((resolve, reject) => {
    const child = fork(script, [], { execArgv: ['--import', import.meta.resolve('tsx')], env, cwd: home, stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
    let err = ''; child.stderr.on('data', (d) => { err += d; });
    child.on('message', resolve);
    child.on('exit', (c) => { if (c !== 0) reject(new Error(`new computer exited ${c}: ${err.slice(-600)}`)); });
  });
  assert.equal(out.plain, 'other_backup_key', 'its own key does not open the backup');
  assert.equal(out.wrong, 'bad_code');
  assert.equal(out.ok, true, out.error);
  assert.equal(out.rules, `be kind\n${SENTINEL}\n`, 'the data is back');
  for (const k of ['ENCRYPTION_KEY', 'MASTER_ENCRYPTION_KEY', 'WORKFLOW_SECRET', 'BACKUP_ENCRYPTION_KEY']) assert.ok(out.secrets.includes(`${k}=${process.env[k]}\n`), `${k} taken over`);
  assert.equal(out.recovery, R.kidOf(Buffer.from(process.env.BACKUP_ENCRYPTION_KEY, 'hex')), 'the same code keeps working there');
  assert.equal(out.staging, false);
});

test('a version 1 backup made before Q5 still restores', async () => {
  // Rebuild the newest backup as an old plain one: open every file, drop the crypto header, sign it.
  const src = join(B.workspaceBackupsDir(), backupId);
  const m = JSON.parse(readFileSync(join(src, 'manifest.json'), 'utf8'));
  const oldId = backupId.replace(/-manual$/, '-before-update').replace(/^(\d{8})-(\d{6})/, (_, d) => `${d}-000001`);
  const dst = join(B.workspaceBackupsDir(), oldId);
  const { createHash } = await import('node:crypto');
  const entries = [];
  for (const e of m.entries) {
    mkdirSync(join(dst, e.root, e.path, '..'), { recursive: true, mode: 0o700 });
    B.openStoredBackupFile(backupId, e.root, e.path, join(dst, e.root, e.path));
    entries.push({ ...e, sha256: createHash('sha256').update(readFileSync(join(dst, e.root, e.path))).digest('hex') });
  }
  const old = { version: 1, id: oldId, kind: 'before-update', at: new Date(Date.parse(m.at) - 60_000).toISOString(), checked: m.checked, entries };
  B.signManifest(old);
  writeFileSync(join(dst, 'manifest.json'), JSON.stringify(old), { mode: 0o600 });
  writeFileSync(join(data, 'agents', 'g-lead', 'rules.md'), 'changed again\n');
  await B.requestRestore(oldId);
  assert.equal(existsSync(join(data, B.RESTORE_STAGING)), false, 'a plain backup needs no staging');
  const done = await B.applyPendingRestore();
  assert.equal(done.ok, true, done.error);
  assert.equal(readFileSync(join(data, 'agents', 'g-lead', 'rules.md'), 'utf8'), `be kind\n${SENTINEL}\n`);
});
