import {fileURLToPath as backendFixtureFileURLToPath} from 'node:url';
// MEM-SEARCH-TIME-01: Memory › search shows its time, sends the shape the page reads,
// and "As <agent>" runs exactly the agent's memory_search (its drawers and permissions).
// Run: node --import tsx --test test/memory-search-time.test.mjs
// Throwaway DB + cwd, random test-only secrets, no network (local word-count embedding).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const backendDir = backendFixtureFileURLToPath(new URL('../', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'ap-search-time-'));
mkdirSync(join(dir, '.data'), { recursive: true });
process.chdir(dir);
process.env.HOME = dir;
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only

const realFetch = globalThis.fetch;
globalThis.fetch = async (url) => { throw new Error(`unexpected network call in test: ${url}`); };
const quiet = { log: console.log, warn: console.warn };
console.log = () => {};
console.warn = () => {};

const { getDatabase, closeDatabase } = await import(join(backendDir, 'src/db/database.ts'));
const db = getDatabase();
await db.initialize();
const addUser = (id, role) => db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status) VALUES (?, ?, ?, 'x', ?, 'active')`).run(id, `${id}@example.test`, id, role);
addUser('st-owner', 'owner');
addUser('st-member', 'user');
db.prepare(`INSERT INTO agents_config (id, name) VALUES (?, ?)`).run('st-nora', 'Nora');
db.prepare(`INSERT INTO agents_config (id, name) VALUES (?, ?)`).run('st-sam', 'Sam');

const { registerAuthGate } = await import(join(backendDir, 'src/auth/auth-gate.ts'));
const { memoryRoutes, searchTiming, memoryItemOf, SLOW_SEARCH_MS } = await import(join(backendDir, 'src/api/routes/memory.ts'));
const { memorySearchTool } = await import(join(backendDir, 'src/tools/memory/search.ts'));
const { loadAgentPermissions, setAgentPermissions } = await import(join(backendDir, 'src/tools/agent-permissions.ts'));
const { generateToken } = await import(join(backendDir, 'src/auth/jwt.ts'));
const { default: Fastify } = await import('fastify');

const app = Fastify();
registerAuthGate(app);
await app.register(memoryRoutes);
await app.ready();
console.log = quiet.log;
console.warn = quiet.warn;

test.after(async () => {
  globalThis.fetch = realFetch;
  await app.close();
  closeDatabase();
  rmSync(dir, { recursive: true, force: true });
});

const auth = (id) => ({ authorization: `Bearer ${generateToken(id, 1)}` });
const quietly = async (fn) => { const l = console.log; const w = console.warn; console.log = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.log = l; console.warn = w; } };
const TEXT = 'release notes written english';
const search = (who, payload) => quietly(() => app.inject({ method: 'POST', url: '/api/memory/search', headers: auth(who), payload: { query: TEXT, limit: 50, ...payload } }));
async function seed(name, drawer) {
  const res = await quietly(() => app.inject({ method: 'POST', url: '/api/memory', headers: auth('st-owner'), payload: { type: 'fact', content: `${TEXT} ${name}`, importance: 8, ...(drawer ? { drawer } : {}) } }));
  assert.equal(res.statusCode, 200, res.body);
}
const names = (list) => list.map((m) => m.content.slice(TEXT.length + 1)).sort();

test('seed: owner, experience and two project drawers', async () => {
  await seed('company');
  await seed('lesson', { kind: 'experience' });
  await seed('girru', { kind: 'project', key: 'girru' });
  await seed('flowxtra', { kind: 'project', key: 'flowxtra' });
});

test('the search answer has the page shape (memories), the time and which search ran', async () => {
  const res = await search('st-owner', {});
  assert.equal(res.statusCode, 200, res.body);
  const body = res.json();
  assert.ok(Array.isArray(body.results) && body.results.length === 4, 'results are still sent');
  assert.deepEqual(names(body.memories), ['company', 'flowxtra', 'girru', 'lesson']);
  const one = body.memories.find((m) => m.content.endsWith('girru'));
  assert.deepEqual(one.drawer, { kind: 'project', key: 'girru' });
  assert.equal(one.type, 'fact');
  assert.equal(one.importance, 8);
  assert.match(one.createdAt, /^\d{4}-\d\d-\d\dT/);
  assert.ok(!('embedding' in one) && !('metadata' in one), 'no vectors or metadata go to the page');
  assert.equal(typeof body.tookMs, 'number');
  assert.ok(body.tookMs >= 0);
  assert.equal(body.mode, 'words', 'no memory helper in the test: the word search ran');
});

test('the reason shows only when the search was slow', () => {
  assert.deepEqual(searchTiming(18.4, 5, 'meaning'), { tookMs: 18, mode: 'meaning' });
  assert.equal(searchTiming(SLOW_SEARCH_MS + 650, 800, 'meaning').slow, 'helper-loading');
  assert.equal(searchTiming(SLOW_SEARCH_MS + 650, 10, 'meaning').slow, 'slow');
  assert.equal(searchTiming(SLOW_SEARCH_MS + 650, 800, 'words').slow, 'slow', 'words only never blames the helper');
});

test('memoryItemOf: importance from the score, tags only strings, a missing drawer is the owner', () => {
  const item = memoryItemOf({ id: 'm1', type: 'fact', content: 'x', importanceScore: 0.74, metadata: { tags: ['a', 3] }, createdAt: new Date('2026-12-03T10:00:00Z') });
  assert.deepEqual(item, { id: 'm1', type: 'fact', content: 'x', importance: 7, drawer: { kind: 'owner' }, layer: null, createdAt: '2026-12-03T10:00:00.000Z', tags: ['a'] });
});

test('As an agent: the same memories as the agent tool in the owner chat with that project', async () => {
  const res = await search('st-owner', { asAgent: 'st-nora', project: 'girru' });
  assert.equal(res.statusCode, 200, res.body);
  const body = res.json();
  assert.deepEqual(body.as, { id: 'st-nora', name: 'Nora' });
  assert.equal(typeof body.tookMs, 'number');
  // The agent's own call: owner + experience + the chat's project (never the other project), limit 5.
  assert.deepEqual(names(body.memories), ['company', 'girru', 'lesson']);
  const tool = await quietly(() => memorySearchTool.execute({ query: TEXT }, {
    userId: 'st-owner', agentId: 'st-nora',
    memoryDrawers: [{ kind: 'owner' }, { kind: 'experience' }, { kind: 'project', key: 'girru' }],
  }));
  assert.deepEqual(names(tool.data.memories), names(body.memories), 'page and agent never differ');
  assert.equal(typeof tool.data.tookMs, 'number', 'the tool answer carries its time too');
});

test('As an agent: its memory permissions narrow what it finds', async () => {
  const p = await loadAgentPermissions('st-sam');
  await setAgentPermissions('st-sam', { memoryRead: ['project'], memoryWrite: [], sharedMemory: false, modes: p.modes }, p.version, 'st-owner');
  const inProject = (await search('st-owner', { asAgent: 'st-sam', project: 'flowxtra' })).json();
  assert.deepEqual(names(inProject.memories), ['flowxtra']);
  const noProject = (await search('st-owner', { asAgent: 'st-sam' })).json();
  assert.deepEqual(noProject.memories, [], 'without a project Sam finds nothing');
});

test('As an agent: owner only, known agents only, and nothing is written', async () => {
  const before = db.prepare('SELECT COUNT(*) AS n FROM memories').get().n;
  const member = await search('st-member', { asAgent: 'st-nora' });
  assert.equal(member.statusCode, 403, member.body);
  assert.equal((await search('st-owner', { asAgent: 'nobody' })).statusCode, 404);
  assert.equal((await search('st-owner', { asAgent: 'bad id!' })).statusCode, 404);
  assert.equal((await search('st-owner', { asAgent: 42 })).statusCode, 404);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM memories').get().n, before);
});
