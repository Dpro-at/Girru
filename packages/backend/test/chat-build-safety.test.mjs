// CHAT-BUILD-01 stage 1: chat safety and correctness.
//  - a journal row left 'running' without a live run never locks the conversation;
//  - a retry with the same runId after a lost 202 gets the accepted turn back, never a second one.
// Throwaway DB/keys; the local model is stubbed (no network).
// Run: node --import tsx --test test/chat-build-safety.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const backendDir = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'ap-chat-build-'));
mkdirSync(join(dir, '.data', 'multi-agent'), { recursive: true });
process.chdir(dir);
process.env.HOME = dir;
process.env.AGENT_PLAYER_CONFIG_DIR = join(dir, 'cli-config');
process.env.AGENT_PLAYER_DATA_DIR = join(dir, '.data');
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
  bodies.push(init.body);
  const lines = script.shift() ?? [{ message: { content: 'ok' }, done: true }];
  const enc = new TextEncoder();
  return new Response(new ReadableStream({ start(c) { for (const l of lines) c.enqueue(enc.encode(JSON.stringify(l) + '\n')); c.close(); } }), { status: 200 });
};
const logged = [];
const capture = (...a) => { logged.push(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')); };
console.log = capture; console.info = capture; console.warn = capture; console.error = capture;

const { getDatabase } = await import(join(backendDir, 'src/db/database.ts'));
const db = getDatabase();
await db.initialize();
const { getCredentialStorage } = await import(join(backendDir, 'src/credentials/storage.ts'));
await getCredentialStorage().initialize();
const { getOrchestrator } = await import(join(backendDir, 'src/multi-agent/index.ts'));
await getOrchestrator().initialize(join(dir, '.data', 'multi-agent', 'orchestrator.db'));
for (const [id, role] of [['b-owner', 'owner'], ['b-other', 'user']]) {
  db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status, email_verified) VALUES (?, ?, ?, 'x', ?, 'active', 1)`).run(id, `${id}@example.test`, id, role);
}
db.prepare(`INSERT INTO agents_config (id, name, provider, model, is_primary) VALUES ('b-agent', 'Build Agent', 'ollama', 'qwen-test', 1)`).run();

const tools = await import(join(backendDir, 'src/tools/index.ts'));
const grants = await import(join(backendDir, 'src/tools/grants.ts'));
const approvals = await import(join(backendDir, 'src/tools/approvals.ts'));
const sent = [];
tools.registerExtensionTool({ name: 'x_send_note', description: 'sends a note to someone', extensionId: 'x', requiresApproval: true,
  input_schema: { type: 'object', properties: { to: { type: 'string' } } },
  execute: async (p) => { sent.push(p.to); return { content: [{ type: 'text', text: `note sent to ${p.to}` }] }; } });
const avail = tools.createToolsRegistry({ workspaceDir: dir }).listRegistered();
await grants.setAgentGrants('b-agent', { grants: ['x_send_note'] }, 'b-owner', avail);
const { generateToken } = await import(join(backendDir, 'src/auth/jwt.ts'));
const { buildServer } = await import(join(backendDir, 'src/api/app.ts'));
const { chatRuns } = await import(join(backendDir, 'src/services/chat-runs.ts'));
const recovery = await import(join(backendDir, 'src/repositories/chat-recovery.ts'));
const app = await buildServer({ logger: false });
await app.ready();
const as = (id) => ({ authorization: `Bearer ${generateToken(id, 1)}` });
const call = (user, method, url, payload) => app.inject({ method, url, headers: as(user), ...(payload ? { payload } : {}) });
const ended = (runId) => new Promise((r) => { const run = chatRuns.get(runId); if (!run || run.status !== 'running') r(); else run.emitter.once('end', r); });
const rid = () => `run-${randomBytes(6).toString('hex')}`;
const newConversation = async () => (await call('b-owner', 'POST', '/api/chat/conversations', {})).json().conversation;
const journalState = (runId) => db.prepare('SELECT state FROM chat_run_journal WHERE run_id = ?').get(runId)?.state;

test('a journal row left running with no live run is reconciled; the next message is accepted', async () => {
  const c = await newConversation();
  const stale = rid();
  await recovery.acceptChatRun({ run_id: stale, session_id: c.id, user_id: 'b-owner', agent_id: null, started_at: Date.now() - 60_000 }, 'An earlier request');
  assert.equal(journalState(stale), 'running');
  const next = rid();
  const start = await call('b-owner', 'POST', `/api/chat/conversations/${c.id}/runs`, { runId: next, message: 'Hello again' });
  assert.equal(start.statusCode, 202, start.body);
  await ended(next);
  assert.equal(journalState(stale), 'interrupted');
  assert.equal(journalState(next), 'complete');
  const messages = (await call('b-owner', 'GET', `/api/chat/conversations/${c.id}/messages`)).json().messages;
  assert.deepEqual(messages.map((m) => [m.role, m.status]), [['user', 'complete'], ['assistant', 'error'], ['user', 'complete'], ['assistant', 'complete']]);
  assert.equal(messages[1].code, 'run_interrupted');
});

test('a live run still answers conversation_busy', async () => {
  const c = await newConversation();
  let release;
  const gate = new Promise((r) => { release = r; });
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (...a) => { await gate; return realFetch(...a); };
  const first = rid();
  try {
    assert.equal((await call('b-owner', 'POST', `/api/chat/conversations/${c.id}/runs`, { runId: first, message: 'Slow one' })).statusCode, 202);
    const busy = await call('b-owner', 'POST', `/api/chat/conversations/${c.id}/runs`, { runId: rid(), message: 'Second' });
    assert.equal(busy.statusCode, 409);
    assert.equal(busy.json().code, 'conversation_busy');
    assert.equal(journalState(first), 'running');
  } finally { globalThis.fetch = realFetch; release(); }
  await ended(first);
  assert.equal(journalState(first), 'complete');
});

test('the same runId after a lost 202 returns the accepted turn and never adds a second one', async () => {
  const c = await newConversation();
  const runId = rid();
  // The first POST was accepted and finished; its in-memory run is gone (as after the TTL).
  await recovery.acceptChatRun({ run_id: runId, session_id: c.id, user_id: 'b-owner', agent_id: null, started_at: Date.now() }, 'Do it once');
  await recovery.finishChatRun(runId, 'complete');
  const retry = await call('b-owner', 'POST', `/api/chat/conversations/${c.id}/runs`, { runId, message: 'Do it once' });
  assert.equal(retry.statusCode, 202, retry.body);
  assert.equal(retry.json().replayed, true);
  assert.equal(retry.json().userMessage.content, 'Do it once');
  const users = db.prepare("SELECT COUNT(*) AS n FROM chat_messages WHERE session_id = ? AND role = 'user'").get(c.id).n;
  assert.equal(users, 1);
  // The same runId in another conversation is still refused.
  const other = await newConversation();
  const reused = await call('b-owner', 'POST', `/api/chat/conversations/${other.id}/runs`, { runId, message: 'Do it once' });
  assert.equal(reused.statusCode, 409);
  assert.equal(reused.json().code, 'run_id_reused');
});

test('an approval the owner decides returns into the chat: the conversation continues with the result', async () => {
  const c = await newConversation();
  script.push(
    [{ message: { content: '', tool_calls: [{ function: { name: 'x_send_note', arguments: { to: 'bob' } } }] } }, { done: true }],
    [{ message: { content: 'It waits for your approval.' } }, { done: true }],
  );
  const runId = rid();
  assert.equal((await call('b-owner', 'POST', `/api/chat/conversations/${c.id}/runs`, { runId, message: 'Send bob a note' })).statusCode, 202);
  await ended(runId);
  assert.deepEqual(sent, [], 'nothing runs before approval');
  const pending = db.prepare("SELECT id FROM tool_approvals WHERE session_id = ? AND status = 'pending'").all(c.id);
  assert.equal(pending.length, 1);
  const detail = await approvals.getApprovalDetail(pending[0].id);
  script.push([{ message: { content: 'Done: the note went to bob.' } }, { done: true }]);
  const before = bodies.length;
  await approvals.approveAndRun(detail.id, 'b-owner', detail.paramsHash);
  assert.deepEqual(sent, ['bob']);
  const cont = `approval-${detail.id}`;
  for (let i = 0; i < 50 && !chatRuns.get(cont); i++) await new Promise((r) => setTimeout(r, 20));
  assert.ok(chatRuns.get(cont), 'a continuation turn started');
  await ended(cont);
  const messages = (await call('b-owner', 'GET', `/api/chat/conversations/${c.id}/messages`)).json().messages;
  assert.deepEqual(messages.slice(-2).map((m) => [m.role, m.content]), [['user', 'I decided the waiting approval. Continue the task with its result.'], ['assistant', 'Done: the note went to bob.']]);
  assert.match(bodies.slice(before).join('\n'), /note sent to bob/, 'the model got the approved result');
  assert.equal(sent.length, 1, 'the approved call never runs twice');
});

test('a request left waiting from an earlier reply does not stop the chat from continuing after a later OK', async () => {
  const c = await newConversation();
  const ask = async (to) => {
    script.push(
      [{ message: { content: '', tool_calls: [{ function: { name: 'x_send_note', arguments: { to } } }] } }, { done: true }],
      [{ message: { content: 'It waits for your approval.' } }, { done: true }],
    );
    const runId = rid();
    assert.equal((await call('b-owner', 'POST', `/api/chat/conversations/${c.id}/runs`, { runId, message: `Send ${to} a note` })).statusCode, 202);
    await ended(runId);
    return db.prepare("SELECT id FROM tool_approvals WHERE session_id = ? AND status = 'pending' ORDER BY requested_at DESC, rowid DESC").get(c.id).id;
  };
  const old = await ask('carol');
  db.prepare("UPDATE tool_approvals SET requested_at = datetime('now', '-10 minutes') WHERE id = ?").run(old);
  const later = await ask('dave');
  const detail = await approvals.getApprovalDetail(later);
  script.push([{ message: { content: 'Done: the note went to dave.' } }, { done: true }]);
  await approvals.approveAndRun(detail.id, 'b-owner', detail.paramsHash);
  const cont = `approval-${detail.id}`;
  for (let i = 0; i < 50 && !chatRuns.get(cont); i++) await new Promise((r) => setTimeout(r, 20));
  assert.ok(chatRuns.get(cont), 'the chat continued although an older request still waits');
  await ended(cont);
  assert.equal(db.prepare('SELECT status FROM tool_approvals WHERE id = ?').get(old).status, 'pending', 'the older request is left for the owner');
});

test('model choice: a picked Claude model is used as picked; only "auto" lets the router choose', async () => {
  const chat = await import(join(backendDir, 'src/api/routes/chat.ts'));
  assert.equal(chat.AUTO_MODEL, 'auto');
  const src = (await import('node:fs')).readFileSync(join(backendDir, 'src/agent/execution/chat-turn.ts'), 'utf8');
  assert.match(src, /if \(autoModel && \(provider === 'claude' \|\| provider === undefined\)\)/);
  assert.equal(chat.capMiddle('abc', 10), 'abc');
  const capped = chat.capMiddle('A'.repeat(5000) + 'END', 1000);
  assert.ok(capped.length <= 1000 && capped.startsWith('AAA') && capped.endsWith('END') && capped.includes('left out for size'));
});

test('long conversations open one page at a time (newest last) with earlier pages on request', async () => {
  const c = await newConversation();
  for (let i = 0; i < 7; i++) {
    const runId = rid();
    await recovery.acceptChatRun({ run_id: runId, session_id: c.id, user_id: 'b-owner', agent_id: null, started_at: Date.now() }, `message ${i}`);
    await recovery.finishChatRun(runId, 'complete');
  }
  const first = (await call('b-owner', 'GET', `/api/chat/conversations/${c.id}/messages?limit=3`)).json();
  assert.deepEqual(first.messages.map((m) => m.content), ['message 4', 'message 5', 'message 6']);
  assert.equal(first.hasMore, true);
  const second = (await call('b-owner', 'GET', `/api/chat/conversations/${c.id}/messages?limit=3&before=${first.messages[0].id}`)).json();
  assert.deepEqual(second.messages.map((m) => m.content), ['message 1', 'message 2', 'message 3']);
  const last = (await call('b-owner', 'GET', `/api/chat/conversations/${c.id}/messages?limit=3&before=${second.messages[0].id}`)).json();
  assert.deepEqual(last.messages.map((m) => m.content), ['message 0']);
  assert.equal(last.hasMore, false);
  assert.equal((await call('b-owner', 'GET', `/api/chat/conversations/${c.id}/messages`)).json().messages.length, 7, 'without paging the whole conversation (other callers)');
  assert.equal((await call('b-owner', 'GET', `/api/chat/conversations/${c.id}/messages?limit=0`)).statusCode, 400);
  assert.equal((await call('b-other', 'GET', `/api/chat/conversations/${c.id}/messages?limit=3`)).statusCode, 404);
});

test('stage 2: the chat list says who works and what waits; a chat can be archived and brought back', async () => {
  const c = await newConversation();
  const put = (body) => call('b-owner', 'PUT', `/api/chat/conversations/${c.id}`, body);
  assert.equal((await put({ archived: true })).json().conversation.archived, true);
  let row = (await call('b-owner', 'GET', '/api/chat/conversations')).json().conversations.find((x) => x.id === c.id);
  assert.equal(row.archived, true);
  assert.equal((await put({ archived: 'yes' })).statusCode, 400);
  assert.equal((await put({ archived: false })).json().conversation.archived, undefined);
  const reg = await tools.createAgentToolsRegistry({ workspaceDir: dir, userId: 'b-owner', sessionId: c.id, agentId: 'b-agent' });
  assert.equal((await reg.execute('x_send_note', { to: 'zed' })).details?.status, 'pending_approval');
  row = (await call('b-owner', 'GET', '/api/chat/conversations')).json().conversations.find((x) => x.id === c.id);
  assert.equal(row.waiting, 1);
  assert.equal(row.running, undefined);
  assert.equal((await call('b-other', 'PUT', `/api/chat/conversations/${c.id}`, { archived: true })).statusCode, 404);
});

test('stage 2: the sidebar layout is saved per person; bad values are refused', async () => {
  assert.deepEqual((await call('b-owner', 'GET', '/api/chat/sidebar')).json().sidebar, { order: ['scheduled', 'running', 'pinned', 'projects', 'other', 'meetings', 'archived'], hidden: ['running', 'archived'], folded: [] });
  const saved = (await call('b-owner', 'PUT', '/api/chat/sidebar', { order: ['pinned', 'other'], hidden: [], folded: ['proj-1'] })).json().sidebar;
  assert.deepEqual(saved.order.slice(0, 2), ['pinned', 'other']);
  assert.equal(saved.order.length, 7);
  assert.deepEqual((await call('b-other', 'GET', '/api/chat/sidebar')).json().sidebar.hidden, ['running', 'archived'], 'another person keeps the usual layout');
  for (const bad of [{}, { order: ['nope'] }, { folded: ['../x'] }, { theme: 'x' }]) assert.equal((await call('b-owner', 'PUT', '/api/chat/sidebar', bad)).statusCode, 400);
});

test('stage 3: Mode, Thinking and waiting messages are saved per chat; a waiting message never keeps a raw secret', async () => {
  const c = await newConversation();
  const put = (body) => call('b-owner', 'PUT', `/api/chat/conversations/${c.id}`, body);
  const r = (await put({ mode: 'plan', thinking: 'deep', queued: [{ key: 'q-12345678', text: 'Next: deploy with ghp_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8' }] })).json().conversation;
  assert.equal(r.mode, 'plan'); assert.equal(r.thinking, 'deep');
  assert.equal(r.queued.length, 1);
  assert.match(r.queued[0].text, /\[SECRET:github_token:/);
  assert.ok(!JSON.stringify(db.prepare('SELECT queued FROM chat_sessions WHERE id = ?').get(c.id)).includes('A1b2C3d4'), 'no raw secret stored');
  const listed = (await call('b-owner', 'GET', '/api/chat/conversations')).json().conversations.find((x) => x.id === c.id);
  assert.equal(listed.queued, undefined, 'waiting messages travel with the open chat only');
  assert.equal(listed.mode, 'plan');
  for (const bad of [{ mode: 'yolo' }, { thinking: 'max' }, { queued: 'x' }, { queued: [{ key: 'k', text: 'x' }] }]) assert.equal((await put(bad)).statusCode, 400, JSON.stringify(bad));
  assert.equal((await put({ mode: 'auto', thinking: 'normal', queued: [] })).json().conversation.mode, undefined);
});

test('stage 3: in "Ask me" a tool that changes something asks first; reading does not', async () => {
  const context = await import(join(backendDir, 'src/services/chat-run-context.ts'));
  const { changesSomething } = await import(join(backendDir, 'src/tools/registry.ts'));
  assert.equal(changesSomething({ name: 'read' }), false);
  assert.equal(changesSomething({ name: 'memory_save' }), false);
  assert.equal(changesSomething({ name: 'x_send_note' }), true);
  assert.equal(changesSomething({ name: 'file_write' }), true);
  assert.equal(changesSomething({ name: 'git_commit', extensionId: 'x' }), true, 'an extension tool changes something unless it only reads');
  assert.equal(changesSomething({ name: 'x_list_items', extensionId: 'x' }), false);
  assert.equal(changesSomething({ name: 'board_comment' }), true);
  const made = (await call('b-owner', 'POST', '/api/chat/conversations', { mode: 'plan', thinking: 'quick' })).json().conversation;
  assert.deepEqual([made.mode, made.thinking], ['plan', 'quick'], 'a new chat is created with its Mode, never run in auto first');
  assert.equal((await call('b-owner', 'POST', '/api/chat/conversations', { mode: 'yolo' })).statusCode, 400);
  const c = await newConversation();
  tools.registerExtensionTool({ name: 'x_rename_file', description: 'renames a file', extensionId: 'x', requiresApproval: false, input_schema: { type: 'object' }, execute: async () => ({ content: [{ type: 'text', text: 'renamed' }] }) });
  await grants.setAgentGrants('b-agent', { grants: ['x_send_note', 'x_rename_file'] }, 'b-owner', tools.createToolsRegistry({ workspaceDir: dir }).listRegistered());
  const reg = await tools.createAgentToolsRegistry({ workspaceDir: dir, userId: 'b-owner', sessionId: c.id, agentId: 'b-agent' });
  const ctx = (chatMode) => ({ reviewTools: false, chatMode, beforeTool: async () => 'i', afterTool: async () => {} });
  assert.equal((await context.withChatRun(ctx('auto'), () => reg.execute('x_rename_file', {}))).content[0].text, 'renamed');
  assert.equal((await context.withChatRun(ctx('ask'), () => reg.execute('x_rename_file', {}))).details?.status, 'pending_approval');
  assert.equal((await context.withChatRun(ctx('plan'), () => reg.execute('x_rename_file', {}))).details?.status, 'pending_approval');
});

test('stage 3: projects keep added folders; variables are encrypted, listed by name only, refused for reserved names', async () => {
  const { mkdtempSync } = await import('node:fs');
  const main = mkdtempSync(join(dir, 'main-')), extra = mkdtempSync(join(dir, 'brand-'));
  const p = (await call('b-owner', 'POST', '/api/chat/projects', { name: 'Site', folder: main, folders: [{ path: extra, write: true }, { path: main }] })).json().project;
  assert.deepEqual(p.folders.map((f) => f.write), [true], 'the main folder is never added twice');
  const v = (await call('b-owner', 'PUT', `/api/chat/projects/${p.id}/variables/API_URL`, { value: 'https://api.example.test/token-value' })).json();
  assert.deepEqual(v.variables, ['API_URL']);
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM credentials').all()).includes('token-value'), 'stored encrypted');
  assert.equal((await call('b-owner', 'PUT', `/api/chat/projects/${p.id}/variables/PATH`, { value: '/tmp' })).statusCode, 400);
  assert.equal((await call('b-owner', 'PUT', `/api/chat/projects/${p.id}/variables/lower`, { value: 'x' })).statusCode, 400);
  assert.equal((await call('b-owner', 'PUT', `/api/chat/projects/${p.id}/variables/ZDOTDIR`, { value: '/tmp' })).statusCode, 400, 'shell start-up names are refused');
  const env = await (await import(join(backendDir, 'src/services/project-variables.ts'))).variablesEnv('b-owner', p.id);
  assert.deepEqual(env, { API_URL: 'https://api.example.test/token-value' });
  assert.equal((await call('b-other', 'GET', `/api/chat/projects/${p.id}/variables`)).statusCode, 403);
  assert.equal((await call('b-owner', 'DELETE', `/api/chat/projects/${p.id}`)).statusCode, 200);
  assert.deepEqual(await (await import(join(backendDir, 'src/services/project-variables.ts'))).listVariables('b-owner', p.id), [], 'variables go with the project');
});

test('images: saved with the chat (checked by their bytes), kept on the message, sent to a model that can see, removed with the chat', async () => {
  const { existsSync } = await import('node:fs');
  const c = await newConversation();
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), randomBytes(64)]).toString('base64');
  const up = await call('b-owner', 'POST', `/api/chat/conversations/${c.id}/images`, { data: png, name: 'screen/shot.png' });
  assert.equal(up.statusCode, 201, up.body);
  const img = up.json().image;
  assert.equal(img.type, 'image/png'); assert.equal(img.name, 'screen shot.png');
  for (const body of [{ data: Buffer.from('<svg onload=alert(1)>').toString('base64') }, { data: 'not base64!' }, { data: png, path: '/etc' }]) assert.equal((await call('b-owner', 'POST', `/api/chat/conversations/${c.id}/images`, body)).statusCode, 400, JSON.stringify(body).slice(0, 40));
  assert.equal((await call('b-other', 'POST', `/api/chat/conversations/${c.id}/images`, { data: png })).statusCode, 404, 'not someone else’s chat');
  assert.equal((await call('b-other', 'GET', `/api/chat/conversations/${c.id}/images/${img.id}`)).statusCode, 404);
  assert.equal((await call('b-owner', 'GET', `/api/chat/conversations/${c.id}/images/${img.id}`)).json().image.data, png);
  assert.equal((await call('b-owner', 'POST', `/api/chat/conversations/${c.id}/runs`, { runId: rid(), message: 'x', images: ['f'.repeat(32)] })).statusCode, 400, 'only images of this chat');
  const before = bodies.length, runId = rid();
  assert.equal((await call('b-owner', 'POST', `/api/chat/conversations/${c.id}/runs`, { runId, message: 'What is in the picture?', images: [img.id] })).statusCode, 202);
  await ended(runId);
  const sent = JSON.parse(bodies.slice(before).find((x) => x.includes('What is in the picture?')));
  assert.deepEqual(sent.messages.at(-1).images, [png], 'the local model gets the image');
  const user = (await call('b-owner', 'GET', `/api/chat/conversations/${c.id}/messages?limit=5`)).json().messages.find((m) => m.role === 'user');
  assert.deepEqual(user.parts, [{ kind: 'images', images: [{ id: img.id, type: 'image/png', name: 'screen shot.png' }] }]);
  const folder = join(dir, '.data', 'chat-images', c.id);
  assert.ok(existsSync(folder));
  assert.equal((await call('b-owner', 'DELETE', `/api/chat/conversations/${c.id}`)).statusCode, 200);
  assert.equal(existsSync(folder), false, 'removed with the chat');
});

test('chat settings: the done-in-the-background notice is on by default and saved per person', async () => {
  assert.deepEqual((await call('b-owner', 'GET', '/api/chat/settings')).json(), { settings: { notifyDone: true } });
  assert.equal((await call('b-owner', 'PUT', '/api/chat/settings', { notifyDone: false })).statusCode, 200);
  assert.deepEqual((await call('b-owner', 'GET', '/api/chat/settings')).json(), { settings: { notifyDone: false } });
  assert.deepEqual((await call('b-other', 'GET', '/api/chat/settings')).json(), { settings: { notifyDone: true } });
  for (const body of [{}, { notifyDone: 'no' }, { notifyDone: true, x: 1 }]) assert.equal((await call('b-owner', 'PUT', '/api/chat/settings', body)).statusCode, 400);
});

test('the chat that was open is kept per person; only an existing chat of the caller', async () => {
  const c = await newConversation();
  assert.deepEqual((await call('b-owner', 'GET', '/api/chat/last')).json(), { last: null });
  assert.equal((await call('b-owner', 'PUT', '/api/chat/last', { last: c.id })).statusCode, 200);
  assert.deepEqual((await call('b-owner', 'GET', '/api/chat/last')).json(), { last: c.id });
  assert.deepEqual((await call('b-other', 'GET', '/api/chat/last')).json(), { last: null }, 'another person keeps their own');
  assert.equal((await call('b-other', 'PUT', '/api/chat/last', { last: c.id })).statusCode, 404, 'not someone else’s chat');
  for (const body of [{}, { last: '../x' }, { last: c.id, more: 1 }]) assert.equal((await call('b-owner', 'PUT', '/api/chat/last', body)).statusCode, 400);
  assert.equal((await call('b-owner', 'DELETE', `/api/chat/conversations/${c.id}`)).statusCode, 200);
  assert.deepEqual((await call('b-owner', 'GET', '/api/chat/last')).json(), { last: null }, 'a deleted chat is not opened');
  assert.equal((await call('b-owner', 'PUT', '/api/chat/last', { last: null })).statusCode, 200);
});

test('the folder is fixed after the first message: moving to a project on another folder is refused', async () => {
  const { mkdtempSync } = await import('node:fs');
  const one = (await call('b-owner', 'POST', '/api/chat/projects', { name: 'One', folder: mkdtempSync(join(dir, 'one-')) })).json().project;
  const two = (await call('b-owner', 'POST', '/api/chat/projects', { name: 'Two', folder: mkdtempSync(join(dir, 'two-')) })).json().project;
  const c = (await call('b-owner', 'POST', '/api/chat/conversations', { projectId: one.id })).json().conversation;
  assert.equal((await call('b-owner', 'PUT', `/api/chat/conversations/${c.id}`, { projectId: two.id })).statusCode, 200, 'no message yet: it may still move');
  assert.equal((await call('b-owner', 'PUT', `/api/chat/conversations/${c.id}`, { projectId: one.id })).statusCode, 200);
  const { addUserMessage } = await import(join(backendDir, 'src/repositories/chat-conversations.ts'));
  await addUserMessage(c.id, 'Start here', rid());
  for (const projectId of [two.id, null]) {
    const r = await call('b-owner', 'PUT', `/api/chat/conversations/${c.id}`, { projectId });
    assert.equal(r.statusCode, 409, `to ${projectId ?? 'no project'}`);
    assert.equal(r.json().code, 'folder_fixed');
  }
  assert.equal((await call('b-owner', 'PUT', `/api/chat/conversations/${c.id}`, { projectId: one.id, pinned: true })).statusCode, 200, 'same project: other changes still save');
});

test('stage 4: a chat on a schedule sends its message at the time, once; the list shows the next run', async () => {
  const c = await newConversation();
  const sched = await import(join(backendDir, 'src/services/chat-schedules.ts'));
  const { sendScheduled } = await import(join(backendDir, 'src/api/routes/chat-conversations.ts'));
  const nx = sched.nextRun('daily', '09:00', null, new Date(2026, 9, 27, 10, 0));
  assert.deepEqual([nx.getDate(), nx.getHours()], [28, 9]);
  assert.equal(sched.nextRun('weekly', '08:30', 1, new Date(2026, 9, 27, 10, 0)).getDay(), 1);
  const put = await call('b-owner', 'PUT', `/api/chat/conversations/${c.id}/schedule`, { every: 'daily', at: '09:00', message: 'Check the site' });
  assert.equal(put.statusCode, 200, put.body);
  assert.equal((await call('b-owner', 'PUT', `/api/chat/conversations/${c.id}/schedule`, { every: 'daily', at: '25:00', message: 'x' })).statusCode, 400);
  assert.equal((await call('b-other', 'GET', `/api/chat/conversations/${c.id}/schedule`)).statusCode, 403);
  const listed = (await call('b-owner', 'GET', '/api/chat/conversations')).json().conversations.find((x) => x.id === c.id);
  assert.ok(listed.schedule && listed.schedule.paused === false && listed.schedule.next);
  db.prepare('UPDATE chat_schedules SET next_run = ? WHERE session_id = ?').run(new Date(Date.now() - 60_000).toISOString(), c.id);
  const n = await sched.runDueSchedules(sendScheduled);
  assert.equal(n, 1);
  assert.equal(await sched.runDueSchedules(sendScheduled), 0, 'never twice for one time');
  const runId = db.prepare("SELECT run_id FROM chat_messages WHERE session_id = ? AND role = 'user' AND content = 'Check the site'").get(c.id)?.run_id;
  assert.ok(runId, 'the message was sent to the chat');
  await ended(runId);
  // Tokens by model: the stored reply keeps its model and estimates.
  const usage = (await call('b-owner', 'GET', `/api/chat/conversations/${c.id}/usage`)).json().usage;
  assert.equal(usage.length, 1); assert.ok(usage[0].tokensIn > 0 && usage[0].replies === 1);
  assert.deepEqual([usage[0].tokensCached, usage[0].exactReplies], [null, 0], 'an estimate is never shown as counted');
  db.prepare("UPDATE chat_messages SET tokens_cached = 90, tokens_exact = 1 WHERE run_id = ? AND role = 'assistant'").run(runId);
  const counted = (await call('b-owner', 'GET', `/api/chat/conversations/${c.id}/usage`)).json().usage[0];
  assert.deepEqual([counted.tokensCached, counted.exactReplies], [90, 1]);
  // The same replies in Settings > Models and replies > Usage: this person's chats only, inside the period.
  const all = (await call('b-owner', 'GET', '/api/chat/usage/7')).json();
  assert.equal(all.days, 7); assert.ok(all.models.some((m) => m.model === counted.model && m.exactReplies >= 1 && m.tokensCached === 90));
  const sum = (rows) => rows.reduce((n, r) => n + r.tokensIn + r.tokensOut, 0);
  assert.equal(sum(all.models), sum(all.projects), 'both lists add up to the same total');
  assert.ok(!JSON.stringify((await call('b-other', 'GET', '/api/chat/usage/7')).json()).includes('"tokensCached":90'), 'never the usage of someone else');
  // A chat that points at someone else's project never shows that project's name.
  const before = db.prepare('SELECT project_id FROM chat_sessions WHERE id = ?').get(c.id).project_id;
  db.prepare("INSERT INTO chat_projects (id, user_id, name, slug) VALUES ('p-foreign', 'b-other', 'Foreign secret name', 'foreign')").run();
  db.prepare("UPDATE chat_sessions SET project_id = 'p-foreign' WHERE id = ?").run(c.id);
  const foreign = (await call('b-owner', 'GET', '/api/chat/usage/7')).json();
  assert.ok(foreign.projects.some((p) => p.id === 'p-foreign' && p.name === null)); assert.ok(!JSON.stringify(foreign).includes('Foreign secret'));
  db.prepare('UPDATE chat_sessions SET project_id = ? WHERE id = ?').run(before, c.id); db.prepare("DELETE FROM chat_projects WHERE id = 'p-foreign'").run();
  db.prepare("UPDATE chat_messages SET created_at = datetime('now', '-8 days') WHERE run_id = ?").run(runId);
  assert.ok(!(await call('b-owner', 'GET', '/api/chat/usage/7')).json().models.some((m) => m.tokensCached === 90), 'an older reply is outside the period');
  assert.ok((await call('b-owner', 'GET', '/api/chat/usage/30')).json().models.some((m) => m.tokensCached === 90));
  for (const bad of ['0', '8', '07', 'x']) assert.equal((await call('b-owner', 'GET', `/api/chat/usage/${bad}`)).statusCode, 400, bad);
  assert.equal((await app.inject({ url: '/api/chat/usage/7' })).statusCode, 401);
  assert.equal((await call('b-owner', 'DELETE', `/api/chat/conversations/${c.id}/schedule`)).statusCode, 200);
});

test('stage 4: panel layout per person; team list; Stop for the whole chat', async () => {
  assert.deepEqual((await call('b-owner', 'GET', '/api/chat/panel')).json().panel.order, ['places', 'place', 'team', 'results', 'mcp', 'memory', 'rules']);
  assert.deepEqual((await call('b-owner', 'PUT', '/api/chat/panel', { order: ['results'], folded: ['mcp'] })).json().panel, { order: ['results', 'places', 'place', 'team', 'mcp', 'memory', 'rules'], folded: ['mcp'], hidden: [], diff: 'unified' });
  assert.equal((await call('b-owner', 'PUT', '/api/chat/panel', { order: ['nope'] })).statusCode, 400);
  // CH4/CH8: the diff view is kept with the panel, alone, without touching order or folds; only two values.
  assert.deepEqual((await call('b-owner', 'PUT', '/api/chat/panel', { diff: 'split' })).json().panel, { order: ['results', 'places', 'place', 'team', 'mcp', 'memory', 'rules'], folded: ['mcp'], hidden: [], diff: 'split' });
  // CHAT-PANEL-ARRANGE: hidden parts are kept alone; unknown parts are refused; a layout saved before the Rules and
  // Memory rows gets them first and From memory last when it is read.
  assert.deepEqual((await call('b-owner', 'PUT', '/api/chat/panel', { hidden: ['team', 'mcp'] })).json().panel.hidden, ['team', 'mcp']);
  assert.equal((await call('b-owner', 'PUT', '/api/chat/panel', { hidden: ['nope'] })).statusCode, 400);
  assert.equal((await call('b-owner', 'PUT', '/api/chat/panel', { hidden: 'team' })).statusCode, 400);
  const { panelPrefs } = await import(join(backendDir, 'src/api/routes/chat-conversations.ts'));
  assert.deepEqual(panelPrefs({ order: ['place', 'team', 'results', 'memory', 'rules', 'mcp'] }).order, ['places', 'place', 'team', 'results', 'mcp', 'memory', 'rules']);
  assert.equal((await call('b-owner', 'GET', '/api/chat/panel')).json().panel.diff, 'split');
  assert.equal((await call('b-owner', 'PUT', '/api/chat/panel', { order: ['team'] })).json().panel.diff, 'split', 'saving the order keeps the diff view');
  for (const diff of ['wide', 1, null]) assert.equal((await call('b-owner', 'PUT', '/api/chat/panel', { diff })).statusCode, 400, String(diff));
  assert.equal((await call('b-other', 'GET', '/api/chat/panel')).json().panel.diff, 'unified', 'per person');
  const c = await newConversation();
  assert.deepEqual((await call('b-owner', 'GET', `/api/chat/conversations/${c.id}/team`)).json().team, []);
  assert.deepEqual((await call('b-owner', 'POST', `/api/chat/conversations/${c.id}/stop`)).json(), { ok: true, stopped: 0 });
  assert.equal((await call('b-other', 'POST', `/api/chat/conversations/${c.id}/stop`)).statusCode, 404);
});

test('coding apps: Team lists each one an agent started, with its own Stop; Stop for the chat ends them too', async () => {
  const { startCodingRun } = await import('../src/services/coding-runs.ts');
  const c = await newConversation();
  const run = startCodingRun(c.id, 'Claude Code', null, 'Check the hero at phone width\nmore detail');
  const apps = (await call('b-owner', 'GET', `/api/chat/conversations/${c.id}/team`)).json().apps;
  assert.equal(apps.length, 1);
  assert.deepEqual({ id: apps[0].id, app: apps[0].app, agentName: apps[0].agentName, about: apps[0].about }, { id: run.id, app: 'Claude Code', agentName: null, about: 'Check the hero at phone width' });
  assert.equal((await call('b-other', 'POST', `/api/chat/conversations/${c.id}/apps/${run.id}/stop`)).statusCode, 404, 'not someone else’s chat');
  assert.equal(run.signal.aborted, false);
  assert.deepEqual((await call('b-owner', 'POST', `/api/chat/conversations/${c.id}/apps/${run.id}/stop`)).json(), { ok: true });
  assert.equal(run.signal.aborted, true);
  run.done();
  assert.deepEqual((await call('b-owner', 'GET', `/api/chat/conversations/${c.id}/team`)).json().apps, []);
  assert.equal((await call('b-owner', 'POST', `/api/chat/conversations/${c.id}/apps/${run.id}/stop`)).statusCode, 404, 'gone once it ended');
  const two = startCodingRun(c.id, 'Codex', null, 'x');
  assert.equal((await call('b-owner', 'POST', `/api/chat/conversations/${c.id}/stop`)).json().stopped, 1);
  assert.equal(two.signal.aborted, true);
  two.done();
});

test('CH6: the team list carries the live step of each delegated agent (empty when none works)', async () => {
  const c = await newConversation();
  assert.deepEqual((await call('b-owner', 'GET', `/api/chat/conversations/${c.id}/team`)).json().steps, []);
  const { readFileSync } = await import('node:fs');
  const team = readFileSync(join(backendDir, 'src/tools/tasks/team.ts'), 'utf8');
  assert.match(team, /execute: async \(name, args\) => \{ setStep\(session, target\.id, name\); try \{ return await registry\.execute\(name, args\); \} finally \{ setStep\(session, target\.id, 'thinking'\); \} \}/);
  assert.match(team, /finally \{ active\.delete\(key\); setStep\(session, params\.agent_id as string, null\);/);
});

test('images: Codex gets the chat\'s own image files with -i; nothing outside the images folder, at most 4', async () => {
  const { subscriptionArgs, chatImageFiles } = await import('../src/services/subscription-chat.ts');
  const { dataPath } = await import('../src/config/data-root.ts');
  const base = dataPath('chat-images');
  const ok = [1, 2, 3, 4, 5].map(n => join(base, 'chat-1', `${'a'.repeat(31)}${n}.png`));
  assert.deepEqual(chatImageFiles([...ok, '/etc/passwd', join(base, '..', 'x.png'), 'relative.png', join(base, 'c', 'y.svg')]), ok.slice(0, 4));
  const args = subscriptionArgs('codex', undefined, undefined, true, false, false, [], [ok[0], '/etc/hosts.png']);
  assert.deepEqual(args.slice(args.indexOf('-i'), args.indexOf('-i') + 2), ['-i', ok[0]]);
  assert.equal(args.filter(a => a === '-i').length, 1);
  const many = subscriptionArgs('codex', undefined, undefined, true, false, false, [], ok.slice(0, 3)); assert.deepEqual(many.filter((a, i) => many[i - 1] === '-i'), ok.slice(0, 3), 'the pictures keep their order');
  assert.equal(args.at(-1), '-', 'the prompt still comes on stdin');
  assert.ok(!subscriptionArgs('claude', undefined, undefined, true, false, false, [], [ok[0]]).includes(ok[0]), 'Claude Code is not given files');
});

test('a continuation after an approval is reminded of the plan steps still open, so its Tasks list can end finished', async () => {
  const { openPlanReminder } = await import(join(backendDir, 'src/api/routes/chat-conversations.ts'));
  const plan = (statuses) => ({ role: 'assistant', parts: [{ kind: 'tools', step: 1, calls: [{ id: 'p', name: 'plan_steps', input: JSON.stringify({ steps: statuses.map((status, i) => ({ title: `Step ${i + 1}`, status })) }), output: 'ok' }] }] });
  const text = { role: 'assistant', parts: [{ kind: 'text', text: 'Final report' }] };
  assert.equal(openPlanReminder([plan(['done', 'done', 'done', 'active', 'pending', 'pending']), text]),
    ' Your plan shows 3 of 6 done (open: Step 4; Step 5; Step 6). Update it with plan_steps as each step finishes, and mark every step done or skipped before your final answer.');
  assert.equal(openPlanReminder([plan(['done', 'skipped'])]), '', 'a finished plan needs no reminder');
  assert.equal(openPlanReminder([plan(['active', 'pending']), plan(['done', 'done'])]), '', 'only the latest plan counts');
  assert.equal(openPlanReminder([text, { role: 'user', parts: [] }]), '', 'no plan, no reminder');
});

// AUTO-CONTINUE-01: in Auto the agent keeps going by itself while its plan has open steps and nothing waits on the owner.
const planCall = (statuses) => [{ message: { content: '', tool_calls: [{ function: { name: 'plan_steps', arguments: { steps: statuses.map((status, i) => ({ title: `Step ${i + 1}`, status })) } } }] } }, { done: true }];
const answer = (text) => [{ message: { content: text } }, { done: true }];
const autoRuns = (id) => db.prepare("SELECT run_id, state FROM chat_run_journal WHERE session_id = ? AND run_id LIKE 'auto-%' ORDER BY started_at").all(id);
const settleChat = async (id) => { for (let i = 0; i < 200; i++) { await new Promise((r) => setTimeout(r, 20)); if (!chatRuns.activeFor(id) && db.prepare("SELECT COUNT(*) AS n FROM chat_run_journal WHERE session_id = ? AND state = 'running'").get(id).n === 0) { await new Promise((r) => setTimeout(r, 60)); if (!chatRuns.activeFor(id)) return; } } };

test('Auto: a reply that ends with open plan steps continues by itself until the plan is done, then stops', async () => {
  const c = await newConversation();
  script.length = 0;
  script.push(planCall(['done', 'pending']), answer('Step 1 done.'), planCall(['done', 'done']), answer('All done.'));
  const runId = rid();
  assert.equal((await call('b-owner', 'POST', `/api/chat/conversations/${c.id}/runs`, { runId, message: 'Do the two steps' })).statusCode, 202);
  await ended(runId); await settleChat(c.id);
  const auto = autoRuns(c.id);
  assert.equal(auto.length, 1, 'exactly one automatic continuation');
  assert.equal(auto[0].state, 'complete');
  const users = db.prepare("SELECT content FROM chat_messages WHERE session_id = ? AND role = 'user' ORDER BY rowid").all(c.id).map((m) => m.content);
  assert.match(users[1], /^Continue with the next open step of your plan\. If only the owner can decide the next step, call ask_choice .* Your plan shows 1 of 2 done/);
});

// M44 live finding: a reply that asks the owner in text waited for nobody and repeated the question twice.
test('Auto: a reply that asks the owner to decide (in text) does not continue by itself', async () => {
  const { asksOwner } = await import(join(backendDir, 'src/api/routes/chat-conversations.ts'));
  for (const t of ['Which one do you want: 1 or 2?', 'اختار وحدة:\n1. sub-session\n2. شغّلت البطاقة', 'حتى نكمل، اكتبلي رقم 1 أو 2.', 'Shall I go on? **']) assert.ok(asksOwner(t), t);
  for (const t of ['Step 1 done.', 'Wrote index.html and styles.css.', '']) assert.ok(!asksOwner(t), t);
  const c = await newConversation();
  script.length = 0;
  script.push(planCall(['done', 'pending']), answer('The build is stuck. Choose one: 1. run it with Bailey 35, 2. you press Run. Which one?'));
  const runId = rid();
  assert.equal((await call('b-owner', 'POST', `/api/chat/conversations/${c.id}/runs`, { runId, message: 'Build it' })).statusCode, 202);
  await ended(runId); await settleChat(c.id);
  assert.equal(autoRuns(c.id).length, 0, 'it waits for the owner');
});

test('Auto continuation stops at once on Stop, waits for an approval card, and never runs in "Ask me"', async () => {
  const { continueOpenPlan, haltAutoContinue } = await import(join(backendDir, 'src/api/routes/chat-conversations.ts'));
  // Stop: the chain ends and nothing starts until the owner writes again.
  const c = await newConversation();
  script.length = 0;
  script.push(planCall(['pending', 'pending']), answer('Working.'));
  const first = rid();
  // The owner presses Stop (the chat's Stop endpoint) while the reply works; the reply itself still completes here.
  let release; const gate = new Promise((r) => { release = r; });
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (...a) => { await gate; return realFetch(...a); };
  try {
    assert.equal((await call('b-owner', 'POST', `/api/chat/conversations/${c.id}/runs`, { runId: first, message: 'Go' })).statusCode, 202);
    haltAutoContinue(c.id); // what both Stop endpoints call
  } finally { globalThis.fetch = realFetch; release(); }
  await ended(first); await settleChat(c.id);
  assert.equal(autoRuns(c.id).length, 0, 'stopped: no continuation');
  assert.equal(await continueOpenPlan('b-owner', 'owner', c.id, first, 'complete'), null);
  assert.equal((await call('b-owner', 'POST', `/api/chat/conversations/${c.id}/stop`)).statusCode, 200);
  // A stopped or failed reply never continues.
  assert.equal(await continueOpenPlan('b-owner', 'owner', c.id, first, 'stopped'), null);
  // "Ask me": no continuation.
  const ask = await newConversation();
  assert.equal((await call('b-owner', 'PUT', `/api/chat/conversations/${ask.id}`, { mode: 'ask' })).statusCode, 200);
  script.length = 0;
  script.push(planCall(['done', 'pending']), answer('Half.'));
  const r2 = rid();
  assert.equal((await call('b-owner', 'POST', `/api/chat/conversations/${ask.id}/runs`, { runId: r2, message: 'Go' })).statusCode, 202);
  await ended(r2); await settleChat(ask.id);
  assert.equal(autoRuns(ask.id).length, 0);
  // An approval card waits: no continuation (the approval's own continuation takes over after the owner decides).
  const waits = await newConversation();
  script.length = 0;
  script.push(planCall(['done', 'pending']), [{ message: { content: '', tool_calls: [{ function: { name: 'x_send_note', arguments: { to: 'ann' } } }] } }, { done: true }], answer('It waits for your approval.'));
  const r3 = rid();
  assert.equal((await call('b-owner', 'POST', `/api/chat/conversations/${waits.id}/runs`, { runId: r3, message: 'Go' })).statusCode, 202);
  await ended(r3); await settleChat(waits.id);
  assert.equal(autoRuns(waits.id).length, 0);
  script.length = 0;
});

// M44 live finding: Auto re-read "still working" five times while a sub-session worked; now it waits for the wake-up.
test('Auto waits while a session started from the chat still works', async () => {
  const { childStillWorking } = await import(join(backendDir, 'src/api/routes/chat-conversations.ts'));
  const { createConversation } = await import(join(backendDir, 'src/repositories/chat-conversations.ts'));
  const parent = await newConversation();
  const child = await createConversation('b-owner', { title: 'Review', parentId: parent.id });
  assert.equal(await childStillWorking('b-owner', parent.id), false, 'an idle sub-session does not hold Auto');
  script.length = 0;
  script.push(answer('Reviewing.'));
  let release; const gate = new Promise((r) => { release = r; });
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (...a) => { await gate; return realFetch(...a); };
  const r = rid();
  try {
    assert.equal((await call('b-owner', 'POST', `/api/chat/conversations/${child.id}/runs`, { runId: r, message: 'Go' })).statusCode, 202);
    assert.equal(await childStillWorking('b-owner', parent.id), true, 'a working sub-session holds Auto');
  } finally { globalThis.fetch = realFetch; release(); }
  await ended(r); await settleChat(child.id);
  assert.equal(await childStillWorking('b-owner', parent.id), false);
  script.length = 0;
});

test('Auto continuation is capped at AUTO_CONTINUE_MAX turns in a row', async () => {
  const { AUTO_CONTINUE_MAX, setAutoStuckLimit } = await import(join(backendDir, 'src/api/routes/chat-conversations.ts'));
  // The mock model is shared with background calls, so a turn may lose its plan call; only the cap is tested here.
  setAutoStuckLimit(Infinity);
  assert.equal(AUTO_CONTINUE_MAX, 20);
  const c = await newConversation();
  script.length = 0;
  // Every turn does work (a plan call), so it never counts as stuck.
  for (let i = 0; i <= AUTO_CONTINUE_MAX + 2; i++) script.push(planCall(['done', 'pending']), answer(`Turn ${i}`));
  const runId = rid();
  assert.equal((await call('b-owner', 'POST', `/api/chat/conversations/${c.id}/runs`, { runId, message: 'Never-ending plan' })).statusCode, 202);
  await ended(runId);
  for (let i = 0; i < 4000 && autoRuns(c.id).length < AUTO_CONTINUE_MAX; i++) await new Promise((r) => setTimeout(r, 20));
  await settleChat(c.id);
  assert.equal(autoRuns(c.id).length, AUTO_CONTINUE_MAX);
  setAutoStuckLimit(2);
  script.length = 0;
});

test('Auto continuation stops after two continued turns that did no work and moved no plan step', async () => {
  const c = await newConversation();
  script.length = 0;
  script.push(planCall(['done', 'pending']), answer('Blocked.'));
  for (let i = 0; i < 6; i++) script.push(answer(`Still blocked ${i}`));
  const runId = rid();
  assert.equal((await call('b-owner', 'POST', `/api/chat/conversations/${c.id}/runs`, { runId, message: 'Blocked plan' })).statusCode, 202);
  await ended(runId);
  for (let i = 0; i < 300 && autoRuns(c.id).length < 2; i++) await new Promise((r) => setTimeout(r, 20));
  await new Promise((r) => setTimeout(r, 300));
  await settleChat(c.id);
  assert.equal(autoRuns(c.id).length, 2, 'two continuations without progress, then it stops');
  script.length = 0;
});
