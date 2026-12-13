// MEM-UNIFY-01 (board M38/M40): the Memory page's source tabs filter by where a memory came from.
// Run: node --import tsx --test test/memory-origin-tabs.test.mjs
// Throwaway DB + HOME, random test-only secrets, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const backendDir = process.cwd();
const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ap-origin-tabs-')));
mkdirSync(join(dir, '.data'), { recursive: true });
process.chdir(dir);
process.env.HOME = dir;
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
process.env.NODE_ENV = 'test';
process.env.MEMORY_EMBEDDINGS = 'hash';
process.env.MEMORY_GRAPH_MODEL = 'off';
globalThis.fetch = async (url) => { throw new Error(`unexpected network call in test: ${url}`); };
console.log = () => {}; console.warn = () => {}; console.info = () => {};

const { getDatabase } = await import(join(backendDir, 'src/db/database.ts'));
const db = getDatabase();
await db.initialize();
const OWNER = 'ot-owner';
db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status, email_verified) VALUES (?, ?, ?, 'x', 'owner', 'active', 1)`).run(OWNER, `${OWNER}@example.test`, OWNER);
const { newMemory, saveVersioned } = await import(join(backendDir, 'src/memory/learning.ts'));
const { exploreScope } = await import(join(backendDir, 'src/memory/scopes/tree.ts'));
const { resetOriginLabels } = await import(join(backendDir, 'src/memory/origin-tabs.ts'));
const OWN = { kind: 'owner', key: '' };
const add = (content, meta) => saveVersioned(newMemory(OWNER, OWN, { type: 'fact', importance: 5, content }, meta), 'test', 'test');
await add('Saved by you in Girru.', { source: 'owner' });
await add('Learned in a Girru chat.', { source: 'chat' });
await add('From a Claude Code memory file.', { source: 'import', originApp: 'claude-code', originFile: 'memory/stack.md' });
await add('From AGENTS.md.', { source: 'import', originApp: 'codex', originFile: 'AGENTS.md' });
await add('From GEMINI.md.', { source: 'import', originApp: 'antigravity', originFile: 'GEMINI.md' });
await add('From a project note.', { source: 'import', originApp: 'files', originFile: 'docs/VISION.md' });
await add('Said in Claude Code through the memory tools.', { source: 'coding_app', client: 'claude-code', app: 'Claude Code' });
await add('An old import nobody labelled.', { source: 'import', proposalId: 'p-1' });

const tab = async (app) => (await exploreScope(OWNER, { scope: 'company', app })).items.map((i) => i.preview).sort();

test('each tab shows only its own memories', async () => {
  resetOriginLabels();
  assert.deepEqual(await tab('girru'), ['Learned in a Girru chat.', 'Saved by you in Girru.']);
  assert.deepEqual(await tab('claude-code'), ['From a Claude Code memory file.', 'Said in Claude Code through the memory tools.']);
  assert.deepEqual(await tab('codex'), ['From AGENTS.md.']);
  assert.deepEqual(await tab('antigravity'), ['From GEMINI.md.']);
  assert.deepEqual(await tab('files'), ['An old import nobody labelled.', 'From a project note.']);
  assert.equal((await exploreScope(OWNER, { scope: 'company' })).items.length, 8, 'All shows every memory');
});

test('MCP parity: memory_scopes memories takes the same app filter as the page', async () => {
  const { memoryScopesTool } = await import(join(backendDir, 'src/tools/memory/scopes.ts'));
  const ctx = { workspaceDir: dir, userId: OWNER, memoryDrawers: [{ kind: 'owner', key: '' }] };
  const r = await memoryScopesTool.execute({ action: 'memories', scope: 'owner', app: 'codex' }, ctx);
  assert.ok(r.data?.success, JSON.stringify(r).slice(0, 300));
  assert.deepEqual(r.data.items.map((i) => i.preview), ['From AGENTS.md.']);
  assert.equal(r.data.items[0].originApp, 'codex');
  const bad = await memoryScopesTool.execute({ action: 'memories', scope: 'owner', app: 'cursor' }, ctx);
  assert.ok(bad.error, 'an unknown app is refused');
});

test('an older import with no known source is labelled as Files once; items carry their tab and file name', async () => {
  const row = db.prepare("SELECT metadata FROM memories WHERE content = 'An old import nobody labelled.'").get();
  assert.match(row.metadata, /"originApp":"files"/);
  const items = (await exploreScope(OWNER, { scope: 'company', app: 'codex' })).items;
  assert.equal(items[0].originApp, 'codex');
  assert.equal(items[0].originFile, 'AGENTS.md');
  await assert.rejects(() => exploreScope(OWNER, { scope: 'company', app: 'gemini' }), /app must be one of/);
});

test('a large install: every older import is labelled on the first open, not 500 every few minutes', async () => {
  const { labelOrigins } = await import(join(backendDir, 'src/memory/origin-tabs.ts'));
  const seed = db.prepare("SELECT * FROM memories WHERE user_id = ? LIMIT 1").get(OWNER);
  const cols = Object.keys(seed);
  const put = db.prepare(`INSERT INTO memories (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`);
  for (let i = 0; i < 1200; i++) put.run(...cols.map((c) => (c === 'id' ? `bulk-${i}` : c === 'metadata' ? JSON.stringify({ source: 'import', n: i }) : seed[c])));
  resetOriginLabels();
  const n = await labelOrigins(OWNER);
  assert.ok(n >= 1200, `labelled ${n}`);
  const left = db.prepare(`SELECT COUNT(*) AS c FROM memories WHERE user_id = ? AND metadata LIKE '%"source":"import"%' AND metadata NOT LIKE '%"originApp"%'`).get(OWNER).c;
  assert.equal(left, 0);
});
