// NEEDS-ONE-01: a memory question raised in a chat keeps that chat's id, so the chat can show it as a card
// (Approvals › Memory questions still lists every question).
//  - a proposal made during a chat reply stores the conversation id; one made outside a chat has none;
//  - an open question asked during a chat reply stores it too;
//  - GET /api/memory/proposals?status=pending&conversation=<id> and GET /api/memory/open-questions?conversation=<id>
//    list only that chat's questions; a bad id is refused; the owner only.
// Run: node --import tsx --test test/memory-question-chat.test.mjs
// Throwaway DB + cwd + HOME, random test-only secrets, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { clearEnv } from './helpers/switches.mjs';

const backendDir = process.cwd();
const load = (rel) => import(pathToFileURL(join(backendDir, rel)).href);
const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ap-question-chat-')));
mkdirSync(join(dir, '.data'), { recursive: true });
process.chdir(dir);
process.env.HOME = dir;
process.env.AGENT_PLAYER_CONFIG_DIR = join(dir, 'cli-config');
process.env.AGENT_PLAYER_DATA_DIR = join(dir, '.data');
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
process.env.NODE_ENV = 'test';
process.env.OLLAMA_URL = 'http://127.0.0.1:9';
process.env.MEMORY_EMBEDDINGS = 'hash';
process.env.MEMORY_GRAPH_MODEL = 'off';
for (const k of ['GIRRU_STORE_P2', 'GIRRU_STORE_P3', 'GIRRU_STORE_P9', 'GIRRU_STORE_PILOT']) clearEnv(k);
process.env.GIRRU_STORE_P9B = '1';
const realFetch = globalThis.fetch;
globalThis.fetch = async (url) => { throw new Error(`unexpected network call in test: ${url}`); };
const quiet = () => {};
console.log = quiet; console.info = quiet; console.warn = quiet;

const { getDatabase, closeDatabase } = await load('src/db/database.ts');
const db = getDatabase();
await db.initialize();
const OWNER = 'qc-owner', MEMBER = 'qc-member';
for (const [u, role] of [[OWNER, 'owner'], [MEMBER, 'user']]) {
  db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status, email_verified) VALUES (?, ?, ?, 'x', ?, 'active', 1)`).run(u, `${u}@example.test`, u, role);
}
const { getMemoryStorage } = await load('src/memory/storage.ts');
await getMemoryStorage().initialize();
const MF = await load('src/memory/memory-files.ts');
const { askOnce } = await load('src/memory/quality/pipeline.ts');
const { resetTrustForTests } = await load('src/memory/quality/trust.ts');
const { withChatRun } = await load('src/services/chat-run-context.ts');
const { registerAuthGate } = await load('src/auth/auth-gate.ts');
const { memoryFilesRoutes } = await load('src/api/routes/memory-files.ts');
const { storeP9bRoutes } = await load('src/api/routes/store-p9b.ts');
const { generateToken } = await load('src/auth/jwt.ts');
const { default: Fastify } = await import('fastify');
resetTrustForTests();

const app = Fastify();
registerAuthGate(app);
await app.register(memoryFilesRoutes);
await app.register(storeP9bRoutes);
await app.ready();

test.after(async () => { globalThis.fetch = realFetch; await app.close(); closeDatabase(); rmSync(dir, { recursive: true, force: true }); });

const CHAT = 'chat-question-one', OTHER = 'chat-question-two';
const inChat = (conversationId, fn) => withChatRun({ reviewTools: false, conversationId, beforeTool: async () => 'x', afterTool: async () => {} }, fn);
const add = (content) => ({ userId: OWNER, agentId: 'main', drawer: { kind: 'owner' }, changes: [{ op: 'add', after: { type: 'fact', importance: 8, content } }], source: 'agent', reasons: ['chat'], createdBy: 'agent:main' });
const get = (url, who = OWNER) => app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${generateToken(who, 1)}` } });

test('a proposal made in a chat reply keeps the chat id; one made elsewhere has none', async () => {
  const here = await inChat(CHAT, () => MF.createChangeProposal(add('The owner prefers tea in the morning')));
  const there = await inChat(OTHER, () => MF.createChangeProposal(add('The owner works from Vienna')));
  const outside = await MF.createChangeProposal(add('The owner likes short answers'));
  assert.equal(here.conversationId, CHAT);
  assert.equal(there.conversationId, OTHER);
  assert.equal(outside.conversationId, undefined);
  assert.equal((await MF.getProposal(OWNER, here.id)).conversationId, CHAT);
  // An explicit id wins; an invalid one is never stored.
  const given = await MF.createChangeProposal({ ...add('The owner reads before noon'), conversationId: OTHER });
  assert.equal(given.conversationId, OTHER);
  const bad = await inChat('../x', () => MF.createChangeProposal(add('The owner walks every day')));
  assert.equal(bad.conversationId, undefined);
  // The review hash does not depend on where it came from.
  assert.match(here.reviewHash, /^[a-f0-9]{64}$/);

  const r = await get(`/api/memory/proposals?status=pending&conversation=${CHAT}`);
  assert.equal(r.statusCode, 200);
  assert.deepEqual(r.json().proposals.map((p) => p.id), [here.id]);
  assert.equal(r.json().proposals[0].conversationId, CHAT);
  assert.deepEqual((await get(`/api/memory/proposals?status=pending&conversation=${OTHER}`)).json().proposals.map((p) => p.id).sort(), [there.id, given.id].sort());
  // Without the filter every pending proposal is listed (Approvals).
  assert.equal((await get('/api/memory/proposals?status=pending')).json().proposals.length, 5);
  assert.equal((await get('/api/memory/proposals?status=pending&conversation=..%2Fx')).statusCode, 400);
  assert.equal((await get(`/api/memory/proposals?status=pending&conversation=${CHAT}`, MEMBER)).statusCode, 403);

  // Decided: it leaves the chat's waiting list.
  await MF.rejectProposal(OWNER, here.id, OWNER, here.reviewHash);
  assert.deepEqual((await get(`/api/memory/proposals?status=pending&conversation=${CHAT}`)).json().proposals, []);
});

test('an open question asked in a chat reply keeps the chat id and is listed for that chat only', async () => {
  const asked = await inChat(CHAT, () => askOnce(OWNER, 'main', 'Which city is the office in?', 'hash-office-city'));
  const elsewhere = await askOnce(OWNER, 'main', 'What is the main project called?', 'hash-main-project');
  assert.ok(asked && !asked.alreadyAsked && elsewhere);
  const mine = await get(`/api/memory/open-questions?conversation=${CHAT}`);
  assert.equal(mine.statusCode, 200);
  assert.deepEqual(mine.json().items.map((q) => q.id), [asked.id]);
  assert.equal(mine.json().items[0].conversationId, CHAT);
  assert.equal(mine.json().items[0].status, 'open');
  assert.deepEqual((await get(`/api/memory/open-questions?conversation=${OTHER}`)).json().items, []);
  const all = (await get('/api/memory/open-questions')).json().items;
  assert.equal(all.length, 2);
  assert.equal(all.find((q) => q.id === elsewhere.id).conversationId, undefined);
  assert.equal((await get('/api/memory/open-questions?conversation=..%2Fx')).statusCode, 400);
  assert.equal((await get(`/api/memory/open-questions?conversation=${CHAT}`, MEMBER)).statusCode, 403);
});
