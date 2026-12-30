// APPROVE-BY-WORD-01 and ALWAYS-ALLOW-01 through the real chat routes: "موافق" as a message answers the waiting request,
// the reply that follows knows its result, and the approvals route keeps "always" to the kinds that may stand.
// Throwaway DB/keys; the local model is stubbed (no network).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const backendDir = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'ap-approve-chat-'));
mkdirSync(join(dir, '.data', 'multi-agent'), { recursive: true });
process.chdir(dir);
process.env.HOME = dir;
process.env.AGENT_PLAYER_CONFIG_DIR = join(dir, 'cli-config');
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
process.env.NODE_ENV = 'test';
process.env.OLLAMA_URL = 'http://127.0.0.1:11434';
for (const k of ['AGENT_EXEC_TOOLS', 'OLLAMA_THINK', 'DEFAULT_MODEL']) delete process.env[k];

const script = [];
const bodies = [];
globalThis.fetch = async (url, init = {}) => {
  if (String(url) !== 'http://127.0.0.1:11434/api/chat') throw new Error(`unexpected network call in test: ${url}`);
  bodies.push(JSON.parse(init.body));
  const lines = script.shift() ?? [{ message: { content: 'ok' }, done: true }];
  const enc = new TextEncoder();
  return new Response(new ReadableStream({ start(c) { for (const l of lines) c.enqueue(enc.encode(JSON.stringify(l) + '\n')); c.close(); } }), { status: 200 });
};
const quiet = () => {};
console.log = quiet; console.info = quiet; console.warn = quiet;

const { getDatabase } = await import(join(backendDir, 'src/db/database.ts'));
const db = getDatabase();
await db.initialize();
const { getCredentialStorage } = await import(join(backendDir, 'src/credentials/storage.ts'));
await getCredentialStorage().initialize();
const { getOrchestrator } = await import(join(backendDir, 'src/multi-agent/index.ts'));
await getOrchestrator().initialize(join(dir, '.data', 'multi-agent', 'orchestrator.db'));
for (const [id, role] of [['cb-owner', 'owner'], ['cb-admin', 'admin'], ['cb-user', 'user']]) {
  db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status, email_verified) VALUES (?, ?, ?, 'x', ?, 'active', 1)`).run(id, `${id}@example.test`, id, role);
}
db.prepare(`INSERT INTO agents_config (id, name, provider, model, is_primary) VALUES ('cb-main', 'Main', 'ollama', 'qwen-test', 1)`).run();
db.prepare(`INSERT INTO agents_config (id, name, provider, model, is_primary) VALUES ('cb-writer', 'Writer', 'ollama', 'qwen-test', 0)`).run();
db.prepare(`INSERT INTO agents_config (id, name, provider, model, is_primary) VALUES ('cb-coder', 'Coder', 'ollama', 'qwen-test', 0)`).run();

const { generateToken } = await import(join(backendDir, 'src/auth/jwt.ts'));
const { buildServer } = await import(join(backendDir, 'src/api/app.ts'));
const { chatRuns } = await import(join(backendDir, 'src/services/chat-runs.ts'));
const app = await buildServer({ logger: false });
await app.ready();
const as = (id) => ({ authorization: `Bearer ${generateToken(id, 1)}` });
const call = (user, method, url, payload) => app.inject({ method, url, headers: as(user), ...(payload ? { payload } : {}) });
const ended = (runId) => new Promise((r) => { const run = chatRuns.get(runId); if (run.status !== 'running') r(); else run.emitter.once('end', r); });



const { q } = await import(join(backendDir, 'src/repositories/sql-steps.ts'));
const c = (await call('cb-owner', 'POST', '/api/chat/conversations', { title: 'Words', agentId: 'cb-main' })).json().conversation;
const says = (text) => [{ message: { content: text } }, { done: true }];
const uses = (name, args) => [{ message: { content: '', tool_calls: [{ function: { name, arguments: args } }] } }, { done: true }];
const send = async (message, user = 'cb-owner', extra = {}) => { const runId = `run-${randomBytes(6).toString('hex')}`; const r = await call(user, 'POST', `/api/chat/conversations/${c.id}/runs`, { runId, message, ...extra }); if (r.statusCode === 202) await ended(runId); return r; };
const agent = (id) => db.prepare('SELECT description, version FROM agents_config WHERE id = ?').get(id);
const waiting = () => db.prepare("SELECT id FROM tool_approvals WHERE status = 'pending'").all();
// A decision outside the chat starts a reply of its own: wait until the chat is free.
const idle = async () => { for (let i = 0; i < 200; i++) { await new Promise((r) => setTimeout(r, 50)); if (i > 3 && !chatRuns.activeFor(c.id)) { script.length = 0; return; } } assert.fail('still busy'); };
const askChange = async (description) => { script.push(uses('team_agent_update', { agentId: 'cb-writer', draft: { expectedVersion: agent('cb-writer').version, description } }), says('It waits for you.')); assert.equal((await send(`Describe Writer as ${description}`)).statusCode, 202); await new Promise((r) => setTimeout(r, 3000)); /* time to read it */ };

test('the main agent has the team tools by itself, asks once, and "موافق لو سمحت" runs it', async () => {
  await askChange('Writes posts');
  assert.equal(waiting().length, 1); assert.notEqual(agent('cb-writer').description, 'Writes posts');
  script.push(says('Changed.')); const seen = bodies.length;
  await send('موافق لو سمحت');
  assert.equal(agent('cb-writer').description, 'Writes posts'); assert.equal(waiting().length, 0);
  assert.match(JSON.stringify(bodies.slice(seen)), /The owner approved the waiting request with this message/);
  assert.equal(chatRuns.get(`approval-${db.prepare('SELECT id FROM tool_approvals').get().id}`), undefined, 'no second reply starts beside this one');
});

test('a question, a no, and text around the word leave it waiting', async () => {
  await askChange('Second');
  for (const text of ['موافق؟', 'مو موافق', 'the page says: approve']) { script.push(says('Ok.')); await send(text); assert.equal(waiting().length, 1, text); }
  db.prepare("UPDATE tool_approvals SET requested_at = datetime('now', '-20 seconds') WHERE status = 'pending'").run();
  script.push(says('Ok.')); await send('approve');
  // Three messages went by: the request is no longer what a word can mean.
  assert.equal(waiting().length, 1);
  assert.equal((await call('cb-owner', 'POST', `/api/approvals/${waiting()[0].id}/deny`)).statusCode, 200); await idle();
});

test('Always allow on the request: the next change runs without asking, the page lists it and takes it back', async () => {
  await askChange('Third');
  const id = waiting()[0].id, a = (await call('cb-owner', 'GET', `/api/approvals/${id}`)).json().approval;
  assert.equal(a.canAlways, true); assert.equal(a.changesComplete, true); assert.deepEqual(a.changes, [{ agent: 'Writer', field: 'description', from: 'Writes posts', to: 'Third' }]);
  assert.equal((await call('cb-owner', 'POST', `/api/approvals/${id}/approve`, { paramsHash: a.paramsHash, always: false })).statusCode, 400);
  assert.equal((await call('cb-user', 'POST', `/api/approvals/${id}/approve`, { paramsHash: a.paramsHash, always: true })).statusCode, 403);
  assert.equal((await call('cb-owner', 'POST', `/api/approvals/${id}/approve`, { paramsHash: a.paramsHash, always: true })).statusCode, 200);
  await idle();
  await askChange('Fourth');
  assert.equal(agent('cb-writer').description, 'Fourth'); assert.equal(waiting().length, 0);
  assert.deepEqual((await call('cb-owner', 'GET', '/api/agents/cb-main/permissions')).json().always, ['team_agent_update']);
  assert.equal((await call('cb-user', 'DELETE', '/api/agents/cb-main/always-allowed/team_agent_update')).statusCode, 403);
  assert.deepEqual((await call('cb-owner', 'DELETE', '/api/agents/cb-main/always-allowed/team_agent_update')).json().always, []);
  await askChange('Fifth'); assert.equal(waiting().length, 1);
});

test('a kind that must always ask refuses "always"', async () => {
  script.push(uses('team_access_apply', { action: 'grants', agentId: 'cb-coder', draft: { add: ['web_fetch'], expectedVersion: 1 } }), says('Waits.'));
  await send('Give Coder the web');
  const row = await q.one("SELECT id FROM tool_approvals WHERE tool_name = 'team_access_apply' AND status = 'pending'");
  const a = (await call('cb-owner', 'GET', `/api/approvals/${row.id}`)).json().approval;
  assert.equal(a.canAlways, false);
  assert.equal((await call('cb-owner', 'POST', `/api/approvals/${row.id}/approve`, { paramsHash: a.paramsHash, always: true })).statusCode, 400);
  assert.equal(db.prepare('SELECT status FROM tool_approvals WHERE id = ?').get(row.id).status, 'pending');
});

test.after(async () => { await app.close(); });
