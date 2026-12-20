// DOWNLOADS-01: App Store › Downloads routes, owner only. Throwaway DB, stub publisher, no network.
// Run: node --import tsx --import ../../scripts/test-temp-root.mjs --test test/downloads-routes.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';

const dir = mkdtempSync(join(tmpdir(), 'ap-downloads-'));
process.env.DATABASE_PATH = join(dir, 'test.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex');
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex');
const { getDatabase, closeDatabase } = await import('../src/db/database.ts');
const db = getDatabase(); await db.initialize();
for (const [id, role] of [['owner1', 'owner'], ['member', 'user']]) db.prepare("INSERT INTO users(id,email,username,password_hash,role,status,email_verified) VALUES(?,?,?,?,?,'active',1)").run(id, id + '@example.invalid', id, 'x', role);
const { generateToken } = await import('../src/auth/jwt.ts');
const { registerAuthGate } = await import('../src/auth/auth-gate.ts');
const { downloadsRoutes } = await import('../src/api/routes/downloads.ts');
const { createDownloadCentre } = await import('../src/services/downloads/download-centre.ts');
const { parseDownloadList } = await import('../src/services/downloads/download-list.ts');
const { default: Fastify } = await import('fastify');

const body = Buffer.from('one picture of the team');
const list = parseDownloadList([
  { id: 'team-pictures', name: 'Girru team pictures', publisher: 'Girru', group: 'pictures', licence: { id: 'ours', words: 'Ours.' },
    file: { url: 'https://files.example.org/team.png', hosts: ['files.example.org'], bytes: body.length, sha256: createHash('sha256').update(body).digest('hex'), kind: 'file', name: 'team.png' } },
  { id: 'outside-thing', name: 'Outside thing', publisher: 'Someone', group: 'models', licence: { id: 'x', words: 'Their terms.', accept: true },
    file: { url: 'https://files.example.org/x.png', hosts: ['files.example.org'], bytes: body.length, sha256: createHash('sha256').update(body).digest('hex'), kind: 'file', name: 'x.png' } },
]);
async function* once() { yield body; }
const centre = createDownloadCentre({ folder: join(dir, 'downloads'), list, open: async () => ({ status: 200, headers: {}, body: once() }), freeBytes: async () => 1e12 });
const app = Fastify(); registerAuthGate(app); await app.register(downloadsRoutes(() => centre)); await app.ready();
const auth = (id) => ({ authorization: 'Bearer ' + generateToken(id, 1) });
test.after(async () => { await app.close(); closeDatabase(); });

test('the owner lists, adds, forgets and brings back; no addresses or paths are sent', async () => {
  const listed = await app.inject({ method: 'GET', url: '/api/downloads', headers: auth('owner1') });
  assert.equal(listed.statusCode, 200);
  assert.equal(listed.json().items.length, 2);
  assert.equal(listed.json().device.free, 1e12);
  assert.equal(listed.json().device.arch, process.arch);
  assert.ok(listed.json().device.ram > 0);
  assert.equal(listed.json().items[0].needed, body.length + 200 * 1024 ** 2);
  assert.deepEqual(Object.keys(listed.json().device).sort(), ['arch', 'cpu', 'free', 'platform', 'ram']);
  assert.doesNotMatch(listed.body, /files\.example\.org|downloads\//);
  const add = await app.inject({ method: 'POST', url: '/api/downloads/team-pictures/add', headers: auth('owner1'), payload: {} });
  assert.equal(add.statusCode, 200);
  await centre.settle();
  assert.equal((await centre.item('team-pictures')).state, 'added');
  const forget = await app.inject({ method: 'POST', url: '/api/downloads/team-pictures/forget', headers: auth('owner1') });
  assert.equal(forget.statusCode, 200);
  const back = await app.inject({ method: 'POST', url: '/api/downloads/restore', headers: auth('owner1'), payload: { kept: forget.json().kept } });
  assert.deepEqual(back.json(), { id: 'team-pictures' });
});

test('outside items need the terms accepted; errors come back as plain words with a code', async () => {
  const refused = await app.inject({ method: 'POST', url: '/api/downloads/outside-thing/add', headers: auth('owner1'), payload: {} });
  assert.equal(refused.statusCode, 400);
  assert.equal(refused.json().code, 'accept');
  const unknown = await app.inject({ method: 'POST', url: '/api/downloads/nope-nope/add', headers: auth('owner1'), payload: { accept: true } });
  assert.equal(unknown.statusCode, 404);
  const ok = await app.inject({ method: 'POST', url: '/api/downloads/outside-thing/add', headers: auth('owner1'), payload: { accept: true } });
  assert.equal(ok.statusCode, 200);
  await centre.settle();
  assert.equal((await centre.item('outside-thing')).accepted.by, 'owner');
});

test('a suggestion lands under Needs you with who and why', async () => {
  await app.inject({ method: 'POST', url: '/api/downloads/outside-thing/forget', headers: auth('owner1') });
  const r = await app.inject({ method: 'POST', url: '/api/downloads/outside-thing/suggest', headers: auth('owner1'), payload: { why: 'To test the app', by: 'Tester' } });
  assert.deepEqual(r.json(), { id: 'outside-thing', asked: true });
  assert.equal((await centre.item('outside-thing')).suggested.by, 'Tester');
});

test('members and signed-out callers never reach it', async () => {
  assert.equal((await app.inject({ method: 'GET', url: '/api/downloads', headers: auth('member') })).statusCode, 403);
  assert.equal((await app.inject({ method: 'GET', url: '/api/downloads' })).statusCode, 401);
  assert.equal((await app.inject({ method: 'POST', url: '/api/downloads/team-pictures/add', headers: auth('member'), payload: {} })).statusCode, 403);
});
