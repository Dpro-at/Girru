// CHAT-ORCH-01: the main agent starts sub-sessions (new chats under this one)
// only after the owner approves; it lists, reads, messages and stops them;
// only the owner's coordinators may; depth stops at 2.
// Temp folder + temp SQLite; the model is a stubbed local Ollama answer.
// Run: node --import tsx --test test/sub-sessions.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const backend = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'sub-sessions-'));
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
let releaseHelper = null;
const asked = [];
globalThis.fetch = async (url, init = {}) => {
  if (String(url).startsWith('http://127.0.0.1:11434') && init.body) asked.push(JSON.parse(String(init.body)).model);
  // A helper whose task says HELPER_LONG keeps working until the test releases it.
  if (String(url).startsWith('http://127.0.0.1:11434') && String(init.body ?? '').includes('HELPER_LONG')) await new Promise((r) => { releaseHelper = r; });
  if (String(url).startsWith('http://127.0.0.1:11434')) return new Response(JSON.stringify({ message: { role: 'assistant', content: 'Report: five slogans written.' }, done: true }), { status: 200 });
  return new Response('{}', { status: 404 });
};
const { getDatabase, closeDatabase } = await import(join(backend, 'src/db/database.ts'));
const db = getDatabase(); await db.initialize();
for (const [id, role] of [['owner', 'owner'], ['member', 'user']]) db.prepare("INSERT INTO users(id,email,username,password_hash,role,status) VALUES(?,?,?,'x',?,'active')").run(id, `${id}@example.test`, id, role);
db.prepare('UPDATE agents_config SET is_primary=0').run();
db.prepare("INSERT INTO agents_config(id,name,is_primary,provider,model) VALUES('main','Main Agent',1,'ollama','qwen3:4b')").run();
db.prepare("INSERT INTO agents_config(id,name,is_primary,provider,model) VALUES('milo','Milo',0,'ollama','qwen3:4b')").run();
const { createConversation, findConversation } = await import(join(backend, 'src/repositories/chat-conversations.ts'));
const { createAgentToolsRegistry } = await import(join(backend, 'src/tools/index.ts'));
const s = await import(join(backend, 'src/tools/tasks/sessions.ts'));
const { chatRuns } = await import(join(backend, 'src/services/chat-runs.ts'));
const parent = await createConversation('owner', { title: 'Coffee shop launch', agentId: 'main' });
const ctx = (extra = {}) => ({ workspaceDir: dir, agentId: 'main', userId: 'owner', sessionId: parent.id, chatPlan: true, memoryDrawers: [], ...extra });
const text = (r) => r.content.map((b) => b.text).join('\n');
const settle = async () => { for (let i = 0; i < 200 && chatRuns.runningCount('owner') > 0; i++) await new Promise((r) => setTimeout(r, 25)); };
test.after(async () => { await settle(); globalThis.fetch = fetchOriginal; closeDatabase(); process.chdir(backend); rmSync(dir, { recursive: true, force: true }); });

test('the session tools are offered in an owner chat without a grant; starting asks the owner first', async () => {
  const registry = await createAgentToolsRegistry(ctx());
  const names = registry.listRegistered().map((t) => t.name);
  for (const n of s.SESSION_TOOLS) assert.ok(names.includes(n), `${n} is offered`);
  const r = await registry.execute('session_start', { agent_id: 'milo', task: 'Write 5 slogans' });
  assert.equal(r.details?.status, 'pending_approval');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM chat_sessions WHERE parent_id = ?').get(parent.id).n, 0, 'nothing starts before the approval');
});

test('a start makes a chat under this one with the agent and the task; list, read and message reach it', async () => {
  const r = await s.sessionStartTool.execute({ agent_id: 'milo', task: 'Write 5 slogans', title: 'Slogans' }, ctx());
  assert.equal(r.error, undefined, text(r));
  const id = r.details.session.id;
  const child = await findConversation('owner', id);
  assert.equal(child.parentId, parent.id); assert.equal(child.agentId, 'milo'); assert.equal(child.title, 'Slogans');
  assert.equal(child.mode ?? 'auto', 'auto', 'a sub-session of an Auto chat works in Auto (AUTO-MODE-01)');
  await settle();
  const list = await s.sessionListTool.execute({}, ctx());
  assert.equal(list.details.sessions.length, 1);
  assert.equal(list.details.sessions[0].agent, 'Milo');
  assert.ok(['done', 'failed'].includes(list.details.sessions[0].state), list.details.sessions[0].state);
  const read = await s.sessionReadTool.execute({ session_id: id }, ctx());
  assert.match(text(read), /Slogans/);
  const asked = await (await createAgentToolsRegistry(ctx())).execute('session_message', { session_id: id, text: 'Also one in Arabic' });
  assert.equal(asked.details?.status, 'pending_approval', 'a message to a session asks the owner first');
  const msg = await s.sessionMessageTool.execute({ session_id: id, text: 'Also one in Arabic' }, ctx());
  assert.equal(msg.error, undefined, text(msg));
  await settle();
  assert.match(text(await s.sessionStopTool.execute({ session_id: id }, ctx())), /not working|Stopped/);
});

test('SUB-MODEL-01: a session works on the model of the chat that starts it, also for later messages; never on the agent\'s own', async () => {
  const { withChatRun } = await import(join(backend, 'src/services/chat-run-context.ts'));
  const { chatModel } = await import(join(backend, 'src/tools/tasks/chat-model.ts'));
  db.prepare("INSERT INTO agents_config(id,name,is_primary,provider,model) VALUES('nokey','Nokey',0,'claude','claude-sonnet-4-5-20250929')").run();
  const chat = await createConversation('owner', { title: 'Picked', agentId: 'main', model: 'picked-model:7b' });
  const run = (model, fn) => withChatRun({ reviewTools: false, model, beforeTool: async () => '', afterTool: async () => {} }, fn);
  // The chat itself is woken when its session finishes and answers on its own picked model.
  const helperModels = () => asked.filter((m) => m !== 'picked-model:7b');
  asked.length = 0;
  const r = await run('running-model:7b', () => s.sessionStartTool.execute({ agent_id: 'nokey', task: 'Say hello' }, ctx({ sessionId: chat.id })));
  assert.equal(r.error, undefined, text(r));
  assert.match(text(r), /with Nokey on running-model:7b/);
  const id = r.details.session.id;
  await settle();
  assert.equal((await findConversation('owner', id)).model, 'running-model:7b');
  assert.ok(helperModels().length && helperModels().every((m) => m === 'running-model:7b'), asked.join());
  asked.length = 0;
  assert.equal((await s.sessionMessageTool.execute({ session_id: id, text: 'Again' }, ctx({ sessionId: chat.id }))).error, undefined);
  await settle();
  assert.ok(helperModels().length && helperModels().every((m) => m === 'running-model:7b'), asked.join());
  // Started after an approval there is no running reply: the chat's picked model, else the calling agent's own.
  assert.equal(await chatModel(ctx({ sessionId: chat.id })), 'picked-model:7b');
  assert.equal(await chatModel(ctx()), 'qwen3:4b');
  // The same coding app and model, never the exact session this chat continues.
  assert.equal(await run(`subscription:claude:${'a'.repeat(32)}/opus`, () => chatModel(ctx())), 'subscription:claude/opus');
});

test('SUB-MODEL-01: the main agent may name another coding app; one that is not signed in is refused, nothing starts', async () => {
  const { setTeamSignedApps } = await import(join(backend, 'src/tools/tasks/team.ts'));
  const before = db.prepare('SELECT COUNT(*) AS n FROM chat_sessions').get().n;
  setTeamSignedApps(async () => new Set(['subscription:claude']));
  try {
    for (const [source, why] of [['subscription:codex', /not signed in/], ['gpt-x', /not one of the coding apps/], [`subscription:claude:${'a'.repeat(32)}`, /not one of the coding apps/]])
      assert.match(text(await s.sessionStartTool.execute({ agent_id: 'milo', task: 'x', reply_source: source }, ctx())), why);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM chat_sessions').get().n, before);
  } finally { setTeamSignedApps(null); }
});

test('an agent made after "Agents can run commands" was turned on has the command tools; the owner\'s own tool choice stays', async () => {
  const { setPref } = await import(join(backend, 'src/repositories/user-prefs.ts'));
  const { setAgentGrants } = await import(join(backend, 'src/tools/grants.ts'));
  const has = async (id) => (await createAgentToolsRegistry(ctx({ agentId: id }))).getAll().map((t) => t.name).filter((n) => n.startsWith('run_command')).sort();
  const add = (id) => db.prepare("INSERT INTO agents_config(id,name,is_primary,provider,model) VALUES(?,?,0,'ollama','qwen3:4b')").run(id, id);
  add('early'); assert.deepEqual(await has('early'), [], 'switch off');
  await setPref('owner', 'agent-commands', true);
  add('late');
  assert.deepEqual(await has('late'), ['run_command', 'run_command_owner']);
  assert.deepEqual(await has('early'), ['run_command', 'run_command_owner']);
  await setAgentGrants('late', { grants: ['read'] }, 'owner', (await createAgentToolsRegistry(ctx())).listRegistered());
  assert.deepEqual(await has('late'), [], 'taken away by the owner');
  await setPref('owner', 'agent-commands', false);
});

test('refused: other agents, members, channels, unknown chats, too deep', async () => {
  assert.ok((await s.sessionStartTool.execute({ agent_id: 'nobody', task: 'x' }, ctx())).error);
  assert.ok((await s.sessionStartTool.execute({ agent_id: 'main', task: 'x' }, ctx())).error, 'not itself');
  assert.ok((await s.sessionStartTool.execute({ agent_id: 'milo', task: 'x' }, ctx({ userId: 'member' }))).error, 'only the owner');
  assert.ok((await s.sessionStartTool.execute({ agent_id: 'milo', task: 'x' }, ctx({ toolPolicy: { channel: 'telegram' } }))).error, 'never in a channel');
  assert.ok((await s.sessionReadTool.execute({ session_id: parent.id }, ctx())).error, 'only its own sub-sessions');
  const other = await createConversation('owner', { title: 'Elsewhere', agentId: 'main' });
  assert.ok((await s.sessionStopTool.execute({ session_id: other.id }, ctx())).error, 'not a chat outside its family');
  const a = await createConversation('owner', { title: 'A', agentId: 'main', parentId: parent.id });
  const b = await createConversation('owner', { title: 'B', agentId: 'main', parentId: a.id });
  const deep = await s.sessionStartTool.execute({ agent_id: 'milo', task: 'x' }, ctx({ sessionId: b.id }));
  assert.match(text(deep), /deep/);
});

test('a sub-session of an "Ask me" chat still works in Ask me', async () => {
  const strict = await createConversation('owner', { title: 'Careful', agentId: 'main', mode: 'ask' });
  const r = await s.sessionStartTool.execute({ agent_id: 'milo', task: 'Draft a note' }, ctx({ sessionId: strict.id }));
  assert.equal(r.error, undefined, text(r));
  assert.equal((await findConversation('owner', r.details.session.id)).mode, 'ask');
  await settle();
});

test('a helper keeps working when the main agent\'s reply ends, the owner writes again or stops the main reply; only session_stop stops it, and says who', async () => {
  const { startTurn } = await import(join(backend, 'src/api/routes/chat-conversations.ts'));
  const main = await createConversation('owner', { title: 'Big job', agentId: 'main' });
  const started = await s.sessionStartTool.execute({ agent_id: 'milo', task: 'HELPER_LONG: research the market', title: 'Research' }, ctx({ sessionId: main.id }));
  assert.equal(started.error, undefined, text(started));
  const helperId = started.details.session.id;
  for (let i = 0; i < 100 && !releaseHelper; i++) await new Promise((r) => setTimeout(r, 10));
  const helper = chatRuns.activeFor(helperId);
  assert.ok(helper, 'the helper is working');
  // The main chat: a new owner message, its reply ending, and Stop on the main reply.
  const conv = await findConversation('owner', main.id);
  const turn = await startTurn({ userId: 'owner', role: 'owner', c: conv, runId: 'run-mainreply01', message: 'How is it going?' });
  assert.equal(turn.code, 202);
  for (let i = 0; i < 200 && chatRuns.activeFor(main.id); i++) await new Promise((r) => setTimeout(r, 10));
  const { stopDelegations } = await import(join(backend, 'src/tools/tasks/team.ts'));
  stopDelegations(main.id);
  assert.equal(helper.status, 'running', 'still working after the main reply ended and a stop of the main chat');
  // An explicit session_stop by the main agent stops it and its chat says who stopped it.
  assert.match(text(await s.sessionStopTool.execute({ session_id: helperId }, ctx({ sessionId: main.id }))), /is stopping now/, 'a stop is a request, not yet a fact');
  releaseHelper?.();
  await settle();
  const reply = db.prepare("SELECT status, parts FROM chat_messages WHERE session_id = ? AND role = 'assistant' ORDER BY rowid DESC LIMIT 1").get(helperId);
  assert.equal(reply.status, 'stopped');
  assert.match(reply.parts, /Stopped by Main Agent \(session_stop\)\./);
  assert.doesNotMatch(reply.parts, /you stopped this reply/);
});

test('an approval asked by an agent a reply handed work to shows as a card in that chat (not only on the Approvals page)', async () => {
  const c = await createConversation('owner', { title: 'Cards', agentId: 'main' });
  let release; const gate = new Promise((r) => { release = r; });
  const run = chatRuns.start({ runId: 'run-cardtest001', userId: 'owner', sessionId: c.id, agentId: 'main', execute: () => gate });
  const { ToolsRegistry } = await import(join(backend, 'src/tools/registry.ts'));
  const { staticGrants } = await import(join(backend, 'src/tools/grants.ts'));
  const r = new ToolsRegistry({ userId: 'owner', agentId: 'milo', sessionId: c.id, delegatedFrom: ['main'], workspaceDir: dir, grants: staticGrants(['fixture_send']) });
  r.register({ name: 'fixture_send', description: 'fixture', input_schema: { type: 'object', properties: {} }, async execute() { return { content: [{ type: 'text', text: 'sent' }] }; } });
  const asked = await r.execute('fixture_send', {});
  assert.equal(asked.details?.status, 'pending_approval');
  const card = run.parts.flatMap((p) => (p.kind === 'tools' ? p.calls : [])).find((call) => call.approvalId === asked.details.approvalId);
  assert.ok(card, 'the chat shows the card');
  assert.equal(card.name, 'fixture_send');
  run.approvalCard(asked.details.approvalId, 'fixture_send');
  assert.equal(run.parts.flatMap((p) => (p.kind === 'tools' ? p.calls : [])).filter((call) => call.approvalId === asked.details.approvalId).length, 1, 'once');
  release(); await settle();
});

test('HEARTBEAT-01: a finished session wakes the chat that started it (Auto), once; a Stop there keeps it asleep', async () => {
  const { haltAutoContinue } = await import(join(backend, 'src/api/routes/chat-conversations.ts'));
  const boss = await createConversation('owner', { title: 'Wake test', agentId: 'main' });
  const bctx = ctx({ sessionId: boss.id });
  const woke = () => db.prepare("SELECT content FROM chat_messages WHERE session_id = ? AND role = 'user' AND content LIKE 'The session %'").all(boss.id);
  const r = await s.sessionStartTool.execute({ agent_id: 'milo', task: 'Write 3 names', title: 'Names' }, bctx);
  assert.equal(r.error, undefined, text(r));
  for (let i = 0; i < 200 && woke().length === 0; i++) await new Promise((res) => setTimeout(res, 25));
  await settle();
  assert.equal(woke().length, 1, 'the parent got one wake note');
  assert.match(woke()[0].content, /^The session with id \S+ finished.*session_read/); assert.doesNotMatch(woke()[0].content, /Names/, 'no agent-written title');
  // The owner stopped the parent: a second finished session does not wake it.
  haltAutoContinue(boss.id);
  const r2 = await s.sessionStartTool.execute({ agent_id: 'milo', task: 'Write 3 more names', title: 'More names' }, bctx);
  assert.equal(r2.error, undefined, text(r2));
  await settle(); await new Promise((res) => setTimeout(res, 300)); await settle();
  assert.equal(woke().length, 1, 'no wake after Stop');
});

test('HEARTBEAT-01: a To do card with an agent, made in an Auto chat, starts by itself; its end wakes that chat', async () => {
  const { startReadyCards, CARD_AUTOSTART_MAX } = await import(join(backend, 'src/api/routes/chat-conversations.ts'));
  const { createBoard } = await import(join(backend, 'src/services/task-board.ts'));
  const { createChatCard } = await import(join(backend, 'src/services/chat-board.ts'));
  const lead = await createConversation('owner', { title: 'Card lead', agentId: 'main' });
  const board = await createBoard('owner', { name: 'Auto board' });
  const card = await createChatCard('owner', lead.id, { boardId: board.id, title: 'Write a tagline', agents: ['milo'] });
  const plain = await createChatCard('owner', lead.id, { boardId: board.id, title: 'No agent yet' });
  const runs = (id) => db.prepare('SELECT COUNT(*) AS n FROM board_card_chats WHERE card_id = ? AND conversation_id <> ?').get(id, lead.id).n;
  assert.equal(CARD_AUTOSTART_MAX, 3);
  assert.equal(await startReadyCards(), 1, 'only the card with an agent starts');
  assert.equal(runs(card.id), 1); assert.equal(runs(plain.id), 0);
  const woke = () => db.prepare("SELECT content FROM chat_messages WHERE session_id = ? AND role = 'user' AND content LIKE 'The board card %'").all(lead.id);
  for (let i = 0; i < 200 && woke().length === 0; i++) await new Promise((res) => setTimeout(res, 25));
  await settle();
  assert.equal(woke().length, 1, 'the chat that made the card woke once');
  assert.match(woke()[0].content, new RegExp(`card with id ${card.id}, started by itself.*board tools`)); assert.doesNotMatch(woke()[0].content, /tagline/, 'no card title');
  assert.equal(await startReadyCards(), 0, 'a card that already ran never starts again by itself');
  assert.equal(runs(card.id), 1);
});

test('CARD-ROLES-01: a card run starts with the agent that does it, never the reviewer its Assignments name', async () => {
  const { cardDoer } = await import(join(backend, 'src/api/routes/chat-conversations.ts'));
  const { createBoard } = await import(join(backend, 'src/services/task-board.ts'));
  const { createChatCard } = await import(join(backend, 'src/services/chat-board.ts'));
  const { setPerson } = await import(join(backend, 'src/services/task-page.ts'));
  const lead = await createConversation('owner', { title: 'Roles lead', agentId: 'main' });
  const board = await createBoard('owner', { name: 'Roles board' });
  // Older card: both agents "does"; the Assignments say Milo translates and Main Agent reviews ('main' sorts first by id).
  const old = await createChatCard('owner', lead.id, { boardId: board.id, title: 'Old card', agents: ['main', 'milo'], description: '## Assignments\n- Milo: Translate the files. (reviewer: Main Agent)\n- Main Agent: Review each file.' });
  assert.equal(await cardDoer(old.id), 'milo');
  // With roles: the checker is never the one that starts.
  const card = await createChatCard('owner', lead.id, { boardId: board.id, title: 'New card', agents: ['main', 'milo'] });
  await setPerson('owner', board.id, card.id, { kind: 'agent', id: 'main', role: 'checks' });
  assert.equal(await cardDoer(card.id), 'milo');
});
