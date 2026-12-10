// QSL-01 Q5: encrypted backups and the recovery code. A backup holds no readable data and
// no root secrets; the recovery code (shown once, never stored) restores it on a new profile;
// a wrong code fails and leaves nothing. The new profile runs in its own process with its
// own data folder and keys. Throwaway folders and keys only; no network.
// Run: node --import tsx --test test/qsl-backup-recovery.test.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync, statSync, cpSync } from 'node:fs';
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
  assert.deepEqual(await ok(call('GET', '/api/backups/recovery-code')), { hasCode: false, createdAt: null, current: false, waitUntil: null, asked: false });
  // An agent asks the owner to make one: the sheet opens on the owner's screen; the agent gets no code.
  assert.deepEqual(await ok(call('POST', '/api/backups/recovery-code/ask')), { asked: true });
  assert.equal((await ok(call('GET', '/api/backups/recovery-code'))).asked, true);
  const r = await call('POST', '/api/backups/recovery-code');
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(r.headers['cache-control'], 'no-store');
  code = r.json().code;
  assert.match(code, /^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){5}$/);
  const s = await ok(call('GET', '/api/backups/recovery-code'));
  assert.equal(s.hasCode, true); assert.equal(s.current, true); assert.equal(s.asked, false, 'making the code answers the ask');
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
  await assert.rejects(B.requestRestoreWithRecoveryCode(backupId, wrong), (e) => e.status === 403 && e.code === 'bad_code');
  for (const bad of ['hello', '', null]) {
    await assert.rejects(B.requestRestoreWithRecoveryCode(backupId, bad), (e) => e.status === 400 && e.code === 'bad_code_format', 'not a code: no try is counted');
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

test('RC3: five wrong codes, then a wait that doubles and survives a restart; the right code clears it', async () => {
  rmSync(join(data, R.TRIES_FILE), { force: true });
  const wrong = 'AAAA-AAAA-AAAA-AAAA-AAAA-AAAA';
  for (let i = 1; i <= 4; i++) await assert.rejects(B.requestRestoreWithRecoveryCode(backupId, wrong), (e) => e.code === 'bad_code', `try ${i}`);
  assert.equal(R.recoveryWaitUntil(), null, 'four wrong codes cost nothing');
  await assert.rejects(B.requestRestoreWithRecoveryCode(backupId, wrong), (e) => e.status === 429 && e.code === 'too_many_tries');
  const first = R.recoveryWaitUntil();
  assert.ok(first && first - Date.now() > 14 * 60_000 && first - Date.now() <= 15 * 60_000, 'a 15-minute wait');
  // Even the right code waits: guessing cannot go on.
  await assert.rejects(B.requestRestoreWithRecoveryCode(backupId, code), (e) => e.code === 'too_many_tries');
  const st = (await ok(call('GET', '/api/backups/recovery-code'))).waitUntil;
  assert.equal(st, new Date(first).toISOString());
  // Kept in the data folder (a restart reads it again), never in a backup.
  const saved = JSON.parse(readFileSync(join(data, R.TRIES_FILE), 'utf8'));
  assert.equal(saved.wrong, 5); assert.equal(statSync(join(data, R.TRIES_FILE)).mode & 0o777, 0o600);
  R.noteRecoveryTry(false, first + 1);
  const second = R.recoveryWaitUntil(first + 1);
  assert.equal(second - (first + 1), 30 * 60_000, 'the next wrong code doubles the wait');
  R.noteRecoveryTry(true);
  assert.equal(R.recoveryWaitUntil(), null, 'the right code clears the count');
  const b = (await ok(call('POST', '/api/backups', {}))).backup;
  const m = JSON.parse(readFileSync(join(B.workspaceBackupsDir(), b.id, 'manifest.json'), 'utf8'));
  assert.ok(!m.entries.some((e) => e.path === R.TRIES_FILE), 'the count is not saved in a backup');
});

test('RC1/RC4: each backup says which computer made it; one brought from a folder waits for the code', async () => {
  const s = await ok(call('GET', '/api/backups'));
  const mine = s.backups.find((x) => x.id === backupId);
  assert.equal(typeof mine.madeOn, 'string'); assert.ok(mine.madeOn.length > 0);
  assert.equal(mine.needsCode, false);
  // A drive with a backup made on another computer (another backup key, its own code).
  const drive = join(dir, 'USB', 'Girru Backups');
  const otherId = backupId.replace(/^(\d{8})-(\d{6})/, (_, d) => `${d}-010203`);
  const theirs = join(drive, 'Main', otherId);
  cpSync(join(B.workspaceBackupsDir(), backupId), theirs, { recursive: true });
  const tm = JSON.parse(readFileSync(join(theirs, 'manifest.json'), 'utf8'));
  tm.id = otherId; tm.origin = { computer: 'Mac Studio' }; tm.crypto.kid = 'bek-0000000000000000'; tm.crypto.recovery = { ...tm.crypto.recovery, bekKid: 'bek-0000000000000000' };
  writeFileSync(join(theirs, 'manifest.json'), JSON.stringify(tm));
  // A damaged one beside it.
  const brokenId = backupId.replace(/^(\d{8})-(\d{6})/, (_, d) => `${d}-010204`);
  cpSync(theirs, join(drive, 'Main', brokenId), { recursive: true });
  writeFileSync(join(drive, 'Main', brokenId, 'manifest.json'), JSON.stringify({ ...tm, id: brokenId, checked: false }));
  const before = allFiles(drive).map((f) => [f, readFileSync(f).toString('base64')]);
  const found = await ok(call('POST', '/api/backups/bring/find', { folder: drive }));
  assert.deepEqual(found.backups.map((x) => [x.id, x.madeOn, x.usable]).sort(), [[brokenId, 'Mac Studio', false], [otherId, 'Mac Studio', true]].sort());
  // Picking the drive itself also finds its "Girru Backups" folder.
  assert.deepEqual((await ok(call('POST', '/api/backups/bring/find', { folder: join(dir, 'USB') }))).backups.map((x) => x.id).sort(), [brokenId, otherId].sort());
  await ok(call('POST', '/api/backups/bring', { folder: drive, id: brokenId }), 409);
  const brought = (await ok(call('POST', '/api/backups/bring', { folder: drive, id: otherId }))).backup;
  assert.equal(brought.madeOn, 'Mac Studio'); assert.equal(brought.needsCode, true);
  assert.deepEqual(allFiles(drive).map((f) => [f, readFileSync(f).toString('base64')]), before, 'the drive is not changed');
  await assert.rejects(B.requestRestore(otherId), (e) => e.code === 'other_backup_key');
  assert.ok(!B.prune(new Date(Date.now() + 400 * 86_400_000)).includes(otherId), 'a brought backup waits for the code, not rotated away');
  // A folder with nothing in it, a relative path, a missing one.
  mkdirSync(join(dir, 'Empty'), { recursive: true });
  assert.deepEqual((await ok(call('POST', '/api/backups/bring/find', { folder: join(dir, 'Empty') }))).backups, []);
  await ok(call('POST', '/api/backups/bring/find', { folder: 'relative/path' }), 400);
  await ok(call('POST', '/api/backups/bring/find', { folder: join(dir, 'nope') }), 404);
  // A changed part is caught while copying, and nothing half-copied stays.
  const tamperedId = backupId.replace(/^(\d{8})-(\d{6})/, (_, d) => `${d}-010205`);
  const tampered = join(drive, 'Main', tamperedId);
  cpSync(theirs, tampered, { recursive: true });
  writeFileSync(join(tampered, 'manifest.json'), JSON.stringify({ ...tm, id: tamperedId }));
  const part = tm.entries.find((e) => e.type === 'file');
  const pf = join(tampered, part.root, part.path); const bytes = readFileSync(pf); bytes[bytes.length - 1] ^= 1; writeFileSync(pf, bytes);
  await ok(call('POST', '/api/backups/bring', { folder: drive, id: tamperedId }), 409);
  assert.equal(existsSync(join(B.workspaceBackupsDir(), tamperedId)), false);
  assert.deepEqual(readdirSync(B.workspaceBackupsDir()).filter((n) => n.startsWith('.bringing-')), []);
});
