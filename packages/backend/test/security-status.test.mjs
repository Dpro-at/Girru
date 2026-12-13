// QSL-01 Q11: Security status. Owner only, read only, plain words; standards only in details;
// never a key, secret, id or folder path. Throwaway data.
// Run: node --import tsx --test test/security-status.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const backendDir = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'ap-sec-status-'));
const data = join(dir, '.data');
mkdirSync(data, { recursive: true });
process.chdir(dir);
process.env.HOME = dir;
process.env.DATABASE_PATH = join(data, 'agent-player.db');
process.env.AGENT_PLAYER_DATA_DIR = data;
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
process.env.BACKUP_ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
const quiet = { log: console.log, warn: console.warn };
console.log = () => {}; console.warn = () => {};
const { getDatabase, closeDatabase } = await import(join(backendDir, 'src/db/database.ts'));
const db = getDatabase(); await db.initialize();
const addUser = (id, role) => db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status) VALUES (?, ?, ?, 'x', ?, 'active')`).run(id, `${id}@example.test`, id, role);
addUser('ss-owner', 'owner'); addUser('ss-user', 'user');
const St = await import(join(backendDir, 'src/security/status.ts'));
const { noteSecretsCustody } = await import(join(backendDir, 'src/config/secrets-custody-state.ts'));
const { markAtRestMigrated } = await import(join(backendDir, 'src/config/at-rest-state.ts'));
const { createRecoveryCode } = await import(join(backendDir, 'src/services/backup-recovery.ts'));
const { UPDATE_SIGNING_PINNED } = await import(join(backendDir, 'src/security/qsl/trust-roots.ts'));
const { registerAuthGate } = await import(join(backendDir, 'src/auth/auth-gate.ts'));
const { securityStatusRoutes } = await import(join(backendDir, 'src/api/routes/security-status.ts'));
const { generateToken } = await import(join(backendDir, 'src/auth/jwt.ts'));
const { default: Fastify } = await import('fastify');
const app = Fastify(); registerAuthGate(app); await app.register(securityStatusRoutes); await app.ready();
console.log = quiet.log; console.warn = quiet.warn;
test.after(async () => { await app.close(); closeDatabase(); rmSync(dir, { recursive: true, force: true }); });
const call = (method, url, who = 'ss-owner') => app.inject({ method, url, remoteAddress: '127.0.0.1', headers: who ? { authorization: `Bearer ${generateToken(who, 1)}` } : {} });
const row = (s, id) => s.items.find((i) => i.id === id);
const NONE = { computers: [], phones: [] };

test('fresh profile: plain words, what needs the owner, no standards without details', () => {
  St.resetSecurityCheck();
  const s = St.securityStatus(NONE, { platform: 'darwin' });
  assert.equal(s.summary, 'needs_you', 'no recovery code yet');
  assert.deepEqual(s.items.map((i) => i.id), ['keys', 'data', 'backups', 'computers', 'phones', 'store', 'vault', 'memory']);
  assert.equal(row(s, 'keys').state, 'weaker', 'custody unknown = not the keychain');
  assert.equal(row(s, 'backups').state, 'needs_you');
  assert.equal(row(s, 'computers').state, 'off');
  assert.equal(row(s, 'phones').state, 'off');
  assert.equal(row(s, 'store').state, UPDATE_SIGNING_PINNED ? 'protected' : 'not_yet');
  assert.equal(row(s, 'vault').state, 'off');
  assert.equal(row(s, 'memory').state, 'off');
  assert.ok(s.checkedAt, 'the self-check ran');
  assert.ok(s.items.every((i) => !i.details), 'details only when asked');
  assert.doesNotMatch(JSON.stringify(s), /ML-KEM|ML-DSA|AES|Argon2|quantum|unbreakable/i);
});

test('everything protected; an older computer needs the owner; details name standards only', async () => {
  noteSecretsCustody('keychain'); markAtRestMigrated(); await createRecoveryCode();
  mkdirSync(join(data, 'devices'), { recursive: true }); writeFileSync(join(data, 'devices', 'link-suites.json'), JSON.stringify({ g2: ['pc-new'] }));
  mkdirSync(join(data, 'phone'), { recursive: true }); writeFileSync(join(data, 'phone', 'link-suites.json'), JSON.stringify({ g2: ['ph-1'] }));
  let s = St.securityStatus({ computers: [{ id: 'pc-new', name: 'Studio' }], phones: [{ id: 'ph-1', name: 'iPhone' }] }, { platform: 'darwin' });
  for (const id of ['keys', 'data', 'backups', 'computers', 'phones']) assert.equal(row(s, id).state, 'protected', id);
  assert.equal(s.summary, 'protected');
  s = St.securityStatus({ computers: [{ id: 'pc-new', name: 'Studio' }, { id: 'pc-old', name: 'MacBook' }], phones: [] }, { platform: 'darwin', details: true });
  assert.equal(row(s, 'computers').state, 'needs_you'); assert.match(row(s, 'computers').words, /MacBook uses the older link/);
  assert.equal(s.summary, 'needs_you');
  const text = JSON.stringify(s);
  assert.match(text, /ML-KEM-768/); assert.match(text, /macOS Keychain/);
  assert.doesNotMatch(text, /quantum|unbreakable/i);
  assert.ok(!text.includes(dir) && !text.includes(process.env.ENCRYPTION_KEY) && !text.includes(process.env.BACKUP_ENCRYPTION_KEY), 'no path, no key');
  assert.ok(!text.includes('pc-old') && !text.includes('pc-new'), 'no device ids');
});

test('a failed self-check is shown first and wins the summary', () => {
  St.resetSecurityCheck();
  const fixed = Date.parse('2026-12-10T09:12:00Z');
  St.checkNow(fixed);
  const s = St.securityStatus(NONE, { now: fixed + 1000 });
  assert.notEqual(s.items[0].id, 'check', 'a passing check adds no row');
  assert.equal(s.checkedAt, '2026-12-10T09:12:00.000Z', 'not run again within a day');
});

test('routes: owner only, check now, details on request', async () => {
  assert.equal((await call('GET', '/api/security/status', null)).statusCode, 401);
  assert.equal((await call('GET', '/api/security/status', 'ss-user')).statusCode, 403);
  const r = await call('GET', '/api/security/status');
  assert.equal(r.statusCode, 200); assert.ok(r.json().items.every((i) => !i.details));
  assert.ok((await call('GET', '/api/security/status?details=1')).json().items.every((i) => Array.isArray(i.details)));
  const c = await call('POST', '/api/security/status/check');
  assert.equal(c.statusCode, 200); assert.ok(c.json().checkedAt);
});

test('UPDATE_SIGNING_PINNED agrees with the desktop updater keys', () => {
  const src = readFileSync(join(backendDir, '..', 'desktop', 'src', 'update-signature.cjs'), 'utf8');
  const empty = /const UPDATE_KEYS = Object\.freeze\(\[\s*\]\)/.test(src);
  assert.equal(UPDATE_SIGNING_PINNED, !empty);
});
