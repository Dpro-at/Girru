// INBOX-BUILD-01: a start taken back while the Live facts are read never runs, and its chat stays usable.
// Temp folder + temp SQLite; the model is a stubbed local Ollama answer.
// Run: node --import tsx --test test/chat-start-gate.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';

const backend = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'chat-start-gate-'));
mkdirSync(join(dir, '.data'));
process.chdir(dir);
process.env.HOME = dir;
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex');
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex');
process.env.OLLAMA_URL = 'http://127.0.0.1:11434';
process.env.AGENT_PLAYER_BACKGROUND = 'off';
console.log = () => {}; console.warn = () => {};
const fetchOriginal = globalThis.fetch;
globalThis.fetch = async (url) => String(url).startsWith('http://127.0.0.1:11434')
  ? new Response(JSON.stringify({ message: { role: 'assistant', content: 'Done.' }, done: true }), { status: 200 })
  : new Response('{}', { status: 404 });

const { getDatabase, closeDatabase } = await import(join(backend, 'src/db/database.ts'));
const db = getDatabase(); await db.initialize();
db.prepare("INSERT INTO users(id,email,username,password_hash,role,status) VALUES('owner','owner@example.test','owner','x','owner','active')").run();
db.prepare('UPDATE agents_config SET is_primary=0').run();
db.prepare("INSERT INTO agents_config(id,name,is_primary,provider,model) VALUES('main','Main Agent',1,'ollama','qwen3:4b')").run();
await db.exec('CREATE TABLE IF NOT EXISTS genvr_worlds (user_id TEXT NOT NULL, project_id TEXT NOT NULL, folder TEXT NOT NULL, chat_project_id TEXT, agent_id TEXT, updated_at TEXT, chat_conversation_id TEXT, PRIMARY KEY(user_id,project_id))');
await db.exec('CREATE TABLE IF NOT EXISTS genvr_live (user_id TEXT NOT NULL,id TEXT PRIMARY KEY,name TEXT NOT NULL,kit TEXT NOT NULL,design TEXT NOT NULL,revision INTEGER NOT NULL,renamed INTEGER NOT NULL,created INTEGER NOT NULL,updated INTEGER NOT NULL,removed INTEGER)');

const { createConversation, findConversation } = await import(join(backend, 'src/repositories/chat-conversations.ts'));
const { startTurn } = await import(join(backend, 'src/api/routes/chat-conversations.ts'));
const { obsReader } = await import(join(backend, 'src/services/live/chat.ts'));
const { chatRuns } = await import(join(backend, 'src/services/chat-runs.ts'));
const settle = async () => { for (let i = 0; i < 400 && chatRuns.runningCount('owner') > 0; i++) await new Promise((r) => setTimeout(r, 25)); };
test.after(async () => { await settle(); obsReader(() => null); globalThis.fetch = fetchOriginal; closeDatabase(); process.chdir(backend); rmSync(dir, { recursive: true, force: true }); });

test('a start taken back while the Live facts are read is refused, closed, and leaves the chat free', async () => {
  const chat = await createConversation('owner', { title: 'Beside a Live', agentId: 'main' }), live = randomUUID();
  db.prepare("INSERT INTO genvr_worlds(user_id,project_id,folder,chat_conversation_id) VALUES('owner',?,?,?)").run(`live-${live}`, dir, chat.id);
  db.prepare("INSERT INTO genvr_live(user_id,id,name,kit,design,revision,renamed,created,updated) VALUES('owner',?,'Show','plain','{}',1,0,1,1)").run(live);
  const c = await findConversation('owner', chat.id);

  // The facts are read after the earlier checks said yes: this is the moment the owner takes it back.
  let allowed = true, yesBefore = 0;
  obsReader(() => { allowed = false; return null; });
  const canStart = async () => { if (allowed) yesBefore++; return allowed; };
  const refused = await startTurn({ userId: 'owner', role: 'owner', c, runId: 'run-startgate01', message: 'Hello', canStart });
  assert.equal(allowed, false, 'the Live facts were read');
  assert.ok(yesBefore > 0, 'it was allowed until then');
  assert.equal(refused.code, 409);
  assert.equal(chatRuns.get('run-startgate01'), undefined, 'nothing runs');
  assert.equal(db.prepare("SELECT state FROM chat_run_journal WHERE run_id='run-startgate01'").get().state, 'interrupted');

  obsReader(() => null);
  const next = await startTurn({ userId: 'owner', role: 'owner', c, runId: 'run-startgate02', message: 'Again', canStart: async () => true });
  assert.equal(next.code, 202, 'the chat is not left busy');
  await settle();
});
