// BROWSER-IN-01 (board BR11): a chat started beside a Browser page remembers that page, for the owner only.
// Throwaway DB/keys; no network. Run: node --import tsx --test test/chat-origin.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const backendDir = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'ap-chat-origin-'));
mkdirSync(join(dir, '.data', 'multi-agent'), { recursive: true });
process.chdir(dir);
process.env.HOME = dir;
process.env.AGENT_PLAYER_CONFIG_DIR = join(dir, 'cli-config');
process.env.AGENT_PLAYER_DATA_DIR = join(dir, '.data');
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
process.env.NODE_ENV = 'test';
globalThis.fetch = async (url) => { throw new Error(`unexpected network call in test: ${url}`); };
const quiet = () => {}; console.log = quiet; console.info = quiet; console.warn = quiet; console.error = quiet;

const { getDatabase } = await import(join(backendDir, 'src/db/database.ts'));
const db = getDatabase();
await db.initialize();
const { getCredentialStorage } = await import(join(backendDir, 'src/credentials/storage.ts'));
await getCredentialStorage().initialize();
const { getOrchestrator } = await import(join(backendDir, 'src/multi-agent/index.ts'));
await getOrchestrator().initialize(join(dir, '.data', 'multi-agent', 'orchestrator.db'));
for (const [id, role] of [['o-owner', 'owner'], ['o-member', 'user']]) {
  db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status, email_verified) VALUES (?, ?, ?, 'x', ?, 'active', 1)`).run(id, `${id}@example.test`, id, role);
}
const { generateToken } = await import(join(backendDir, 'src/auth/jwt.ts'));
const { buildServer } = await import(join(backendDir, 'src/api/app.ts'));
const app = await buildServer({ logger: false });
await app.ready();
const call = (user, method, url, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${generateToken(user, 1)}` }, ...(payload ? { payload } : {}) });
const origin = { kind: 'browser', title: 'Ads report — Google Ads', url: 'https://ads.google.com/reports' };

test('the owner’s chat started beside a page keeps the page, and the chat list shows it', async () => {
  const r = await call('o-owner', 'POST', '/api/chat/conversations', { origin });
  assert.equal(r.statusCode, 201);
  assert.deepEqual(r.json().conversation.origin, origin);
  const list = (await call('o-owner', 'GET', '/api/chat/conversations')).json();
  const items = list.conversations ?? list.items ?? list;
  assert.deepEqual(items.find(c => c.id === r.json().conversation.id).origin, origin);
  const plain = (await call('o-owner', 'POST', '/api/chat/conversations', {})).json().conversation;
  assert.equal(plain.origin, undefined, 'other chats have no origin');
});

test('only a Browser page in its exact shape is accepted; members’ chats never carry one', async () => {
  for (const bad of [{ kind: 'browser', title: 'x', url: 'javascript:alert(1)' }, { kind: 'file', title: 'x', url: 'https://a.example/' }, { kind: 'browser', title: 'x'.repeat(201), url: 'https://a.example/' }, 'browser'])
    assert.equal((await call('o-owner', 'POST', '/api/chat/conversations', { origin: bad })).statusCode, 400);
  const member = await call('o-member', 'POST', '/api/chat/conversations', { origin });
  assert.equal(member.statusCode, 201);
  assert.equal(member.json().conversation.origin, undefined);
});

test.after(async () => { await app.close(); });
