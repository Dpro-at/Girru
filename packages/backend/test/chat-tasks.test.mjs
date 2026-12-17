// CHAT-TASKS-01 (CH14, Mohamed 2026-12-02): a chat's tasks are its replies' plans (task id = reply id), newest first,
// with the sessions it started (D2); chat_tasks reads only this chat or a session it started; ui_open_panel only
// names a tab. Temp SQLite; no network.
// Run: node --import tsx --test test/chat-tasks.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';

const backend = process.cwd();
const dir = realpathSync(mkdtempSync(join(tmpdir(), 'chat-tasks-')));
mkdirSync(join(dir, '.data'));
process.chdir(dir);
process.env.HOME = dir;
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex');
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex');
process.env.AGENT_PLAYER_BACKGROUND = 'off';
console.log = () => {}; console.warn = () => {};
const { getDatabase, closeDatabase } = await import(join(backend, 'src/db/database.ts'));
const db = getDatabase(); await db.initialize();
db.prepare("INSERT INTO users(id,email,username,password_hash,role,status) VALUES('owner','owner@example.test','owner','x','owner','active')").run();
db.prepare("INSERT INTO users(id,email,username,password_hash,role,status) VALUES('other','other@example.test','other','x','user','active')").run();
const { createConversation, addUserMessage, addAssistantMessage } = await import(join(backend, 'src/repositories/chat-conversations.ts'));
const { chatTasks, tasksText } = await import(join(backend, 'src/services/chat-tasks.ts'));
const { chatTasksTool, uiOpenPanelTool } = await import(join(backend, 'src/tools/chat-tasks.ts'));
const text = (r) => r.content.map((b) => b.text).join('\n');
test.after(() => { closeDatabase(); process.chdir(backend); rmSync(dir, { recursive: true, force: true }); });

const plan = (steps) => [{ kind: 'tools', step: 1, calls: [{ id: randomUUID(), name: 'plan_steps', input: JSON.stringify({ steps }), output: 'ok' }] }];
async function reply(chatId, asked, steps) {
  const runId = randomUUID();
  await addUserMessage(chatId, asked, runId);
  return addAssistantMessage(chatId, { runId, content: 'ok', parts: plan(steps), status: 'complete', durationMs: 5, agentId: 'main' });
}

test('tasks: one per plan (id = the reply), newest first, done or stopped, with the sessions this chat started', async () => {
  const chat = await createConversation('owner', { title: 'Team list' });
  const first = await reply(chat.id, 'Fix the paging', [{ title: 'Read', status: 'done' }, { title: 'Fix', status: 'done' }, { title: 'Test', status: 'skipped' }]);
  const second = await reply(chat.id, 'Add a test for 100 agents', [{ title: 'Write the test', status: 'done' }, { title: 'Run it', status: 'active' }, { title: 'Commit', status: 'pending' }]);
  const child = await createConversation('owner', { title: 'Release notes', parentId: chat.id });
  await reply(child.id, 'Write the notes', [{ title: 'Read PRs', status: 'done' }, { title: 'Group', status: 'active' }, { title: 'Write', status: 'pending' }]);
  const t = await chatTasks('owner', chat.id);
  assert.deepEqual(t.tasks.map(k => [k.id, k.state, k.done, k.total]).slice(0, 2), [[second.id, 'stopped', 1, 3], [first.id, 'done', 2, 3]]);
  assert.equal(t.tasks[0].title, 'Add a test for 100 agents');
  assert.equal(t.tasks[2].chatId, child.id, 'a session it started follows');
  assert.equal(await chatTasks('other', chat.id), null, 'another person’s chat is not found');
  db.prepare("INSERT INTO tool_approvals(id,status,agent_id,user_id,session_id,tool_name,category,params_encrypted,params_iv,params_tag) VALUES('w1','pending','main','owner',?,'run_command_owner','other','x','x','x')").run(chat.id);
  const w = await chatTasks('owner', chat.id);
  assert.equal(w.waits, 1); assert.equal(w.tasks[0].state, 'waits', 'the open task waits for the owner');
  assert.match(tasksText(w, chat.id), /1 request waits for the owner in this chat\.\nAdd a test for 100 agents — waits for the owner, 1 of 3 done/);
  assert.match(tasksText(w, chat.id), /From the session “Release notes”: Write the notes/);
});

test('chat_tasks reads this chat or a session it started only; ui_open_panel names a known tab and changes nothing', async () => {
  const chat = await createConversation('owner', { title: 'A' });
  const stranger = await createConversation('owner', { title: 'B' });
  const ctx = { userId: 'owner', sessionId: chat.id, agentId: 'main' };
  assert.match(text(await chatTasksTool.execute({}, ctx)), /no tasks yet/);
  const other = await chatTasksTool.execute({ chat_id: stranger.id }, ctx);
  assert.ok(other.error); assert.match(text(other), /only this chat or a session it started/);
  assert.ok((await chatTasksTool.execute({}, { ...ctx, toolPolicy: {} })).error, 'not in a channel or service run');
  const open = await uiOpenPanelTool.execute({ tab: 'tasks' }, ctx);
  assert.equal(open.error, undefined); assert.equal(open.data.tab, 'tasks');
  assert.ok((await uiOpenPanelTool.execute({ tab: 'settings' }, ctx)).error);
});

// CHAT-ENV-ROWS: the Details rows' places (Library › Rules, the project's Memory) open only for a chat in a project.
test('ui_open_panel opens rules and memory only for a chat in a project, only in the owner\'s own chat', async () => {
  db.prepare("INSERT INTO chat_projects(id,user_id,name,slug) VALUES('p1','owner','Dpro','dpro')").run();
  const loose = await createConversation('owner', { title: 'No project' });
  const inProject = await createConversation('owner', { title: 'In project', projectId: 'p1' });
  const none = await uiOpenPanelTool.execute({ tab: 'rules' }, { userId: 'owner', sessionId: loose.id, agentId: 'main' });
  assert.equal(none.error, 'no project');
  for (const tab of ['rules', 'memory']) {
    const r = await uiOpenPanelTool.execute({ tab }, { userId: 'owner', sessionId: inProject.id, agentId: 'main' });
    assert.equal(r.error, undefined); assert.equal(r.data.tab, tab); assert.equal(r.data.projectId, 'p1');
  }
  assert.ok((await uiOpenPanelTool.execute({ tab: 'memory' }, { userId: 'owner', sessionId: inProject.id, agentId: 'main', toolPolicy: {} })).error, 'not in a channel or service run');
  assert.ok((await uiOpenPanelTool.execute({ tab: 'memory' }, { userId: 'other', sessionId: inProject.id, agentId: 'main' })).error, 'another person\'s chat');
});

// CHAT-BG-01 (board CH15): Running now lists what this chat has working — its reply, sessions it started, chats its
// board cards ran in — and counts ended runs; only the caller's own chats count; the Runs list filters the same way.
test('running now: the chat, its sessions and its card runs; ended counts; other chats and people stay out', async () => {
  const { chatFamily, chatRunning } = await import(join(backend, 'src/services/chat-tasks.ts'));
  const { listRuns } = await import(join(backend, 'src/services/runs.ts'));
  const chat = await createConversation('owner', { title: 'German' });
  const session = await createConversation('owner', { title: 'Codex part', parentId: chat.id });
  const cardChat = await createConversation('owner', { title: 'Card · Chat texts' });
  const stranger = await createConversation('owner', { title: 'Unrelated' });
  const foreign = await createConversation('other', { title: 'Not mine' });
  db.prepare("INSERT INTO boards (id, owner_id, name) VALUES ('b-bg', 'owner', 'Board')").run();
  db.prepare("INSERT INTO board_columns (id, board_id, name, position) VALUES ('c-bg', 'b-bg', 'To do', 0)").run();
  db.prepare("INSERT INTO board_cards (id, board_id, column_id, title, position, task_id, created_by, conversation_id) VALUES ('card-bg', 'b-bg', 'c-bg', 'Chat texts', 0, 'task-bg', 'owner', ?)").run(chat.id);
  for (const c of [chat.id, cardChat.id, foreign.id]) db.prepare('INSERT INTO board_card_chats (card_id, conversation_id) VALUES (?, ?)').run('card-bg', c);
  const now = Date.now();
  const run = (id, sid, user, state) => db.prepare('INSERT INTO chat_run_journal (run_id, session_id, user_id, agent_id, state, started_at) VALUES (?, ?, ?, ?, ?, ?)').run(id, sid, user, 'main', state, now - 1000);
  run('r-chat', chat.id, 'owner', 'running'); run('r-session', session.id, 'owner', 'running'); run('r-card', cardChat.id, 'owner', 'running');
  run('r-stranger', stranger.id, 'owner', 'running'); run('r-foreign', foreign.id, 'other', 'running');
  run('r-done', session.id, 'owner', 'complete'); run('r-failed', cardChat.id, 'owner', 'error');

  const fam = await chatFamily('owner', chat.id);
  assert.deepEqual(new Set(fam.ids), new Set([chat.id, session.id, cardChat.id]), 'another person’s chat never joins, even through a card');
  assert.equal(await chatFamily('other', chat.id), null);
  const r = await chatRunning('owner', chat.id);
  assert.deepEqual(new Set(r.running.map(x => x.id)), new Set(['chat:r-chat', 'chat:r-session', 'chat:r-card']));
  assert.equal(r.running.find(x => x.id === 'chat:r-card').card, true);
  assert.deepEqual(r.ended, { finished: 1, failed: 1 });
  const t = await chatTasks('owner', chat.id);
  assert.equal(t.running.length, 3);
  assert.match(tasksText(t, chat.id), /Running now in this chat:\n.*Board card run: /s);
  assert.match(tasksText(t, chat.id), /Ended runs of this chat: 1 finished, 1 failed or stopped\./);
  const listed = await listRuns({ userId: null, place: 'running', sessionIds: fam.ids });
  assert.ok(!listed.runs.some(x => x.id === 'chat:r-stranger' || x.id === 'chat:r-foreign'));
  assert.deepEqual((await listRuns({ userId: null, place: 'running', sessionIds: [] })).runs, [], 'an empty chat filter matches nothing');
});
