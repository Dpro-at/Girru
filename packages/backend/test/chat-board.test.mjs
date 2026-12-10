// CHAT-PRO-02 I step 2: a chat task becomes a board card.
//  - owner only (others 401/403); the conversation and board must be the owner's;
//  - the card keeps the conversation, lands in "To do" by default, with its agents;
//  - moves, comments (owner and agent) and "done" are logged and shown to the chat;
//  - the card panel reads its conversation and the agents' progress (replies, plans, running);
//  - an agent suggests a card (board_suggest_card writes nothing in Ask); in the owner's Auto chat it is created at once.
// Throwaway DB/keys; the local model is stubbed (no network).
// Run: node --import tsx --test test/chat-board.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { offeredNames, expectedNumCtx, expectedNumPredict, p2bOn } from './helpers/p2b.mjs';

const backendDir = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'ap-chat-board-'));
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
const { addAssistantMessage } = await import(join(backendDir, 'src/repositories/chat-conversations.ts'));
const { agentComment, agentMove, agentReview } = await import(join(backendDir, 'src/services/task-board.ts'));
const { cardSuggestion, boardSuggestCardTool } = await import(join(backendDir, 'src/tools/board/board-suggest.ts'));
const app = await buildServer({ logger: false });
await app.ready();
const as = (id) => ({ authorization: `Bearer ${generateToken(id, 1)}` });
const call = (user, method, url, payload) => app.inject({ method, url, headers: as(user), ...(payload ? { payload } : {}) });
const ended = (runId) => new Promise((r) => { const run = chatRuns.get(runId); if (run.status !== 'running') r(); else run.emitter.once('end', r); });

const boards = (await call('cb-owner', 'GET', '/api/boards')).json().boards;
let board = (await call('cb-owner', 'GET', `/api/boards/${boards[0].id}`)).json();
const col = (name) => board.columns.find((c) => c.name === name).id;
const conv = (await call('cb-owner', 'POST', '/api/chat/conversations', { title: 'Launch plan' })).json().conversation;
const cardsUrl = `/api/chat/conversations/${conv.id}/cards`;
let card;

test('only the owner turns a chat task into a card', async () => {
  assert.equal((await app.inject({ method: 'GET', url: cardsUrl })).statusCode, 401);
  for (const who of ['cb-admin', 'cb-user']) {
    assert.equal((await call(who, 'GET', cardsUrl)).statusCode, 403, who);
    assert.equal((await call(who, 'POST', cardsUrl, { boardId: board.id, title: 'x' })).statusCode, 403, who);
    assert.equal((await call(who, 'GET', `/api/boards/${board.id}/cards/x/chat`)).statusCode, 403, who);
  }
});

test('a card made from the chat keeps the conversation, lands in "To do" with its agents', async () => {
  const r = await call('cb-owner', 'POST', cardsUrl, { boardId: board.id, title: 'Launch the newsletter', description: 'From the chat: plan and write it.', agents: ['cb-writer', 'cb-coder'], priority: 'high' });
  assert.equal(r.statusCode, 201, r.body);
  card = r.json().card;
  assert.equal(card.conversationId, conv.id);
  assert.equal(card.columnId, col('To do'));
  assert.deepEqual(card.agents, ['cb-coder', 'cb-writer']);
  board = (await call('cb-owner', 'GET', `/api/boards/${board.id}`)).json();
  assert.equal(board.cards.find((c) => c.id === card.id).conversationId, conv.id, 'the board shows the link back');
  const list = (await call('cb-owner', 'GET', cardsUrl)).json();
  assert.equal(list.cards.length, 1);
  assert.deepEqual([list.cards[0].column, list.cards[0].done, list.cards[0].boardName], ['To do', false, board.name]);
  assert.deepEqual(list.cards[0].activity.map((a) => [a.kind, a.actorKind, a.detail]), [['created', 'user', 'To do']]);
  // A chosen column is kept; a card made on the board has no conversation.
  const idea = (await call('cb-owner', 'POST', cardsUrl, { boardId: board.id, columnId: col('Ideas'), title: 'Later idea' })).json().card;
  assert.equal(idea.columnId, col('Ideas'));
  const plain = (await call('cb-owner', 'POST', `/api/boards/${board.id}/cards`, { columnId: col('Backlog'), title: 'Plain' })).json();
  assert.equal(plain.conversationId, null);
  assert.deepEqual((await call('cb-owner', 'GET', `/api/boards/${board.id}/cards/${plain.id}/chat`)).json().conversation, null);
});

test('bad requests are refused; other ids look missing', async () => {
  for (const [payload, status, why] of [
    [{ title: 'x' }, 400, 'no board'], [{ boardId: board.id, title: '' }, 400, 'empty title'], [{ boardId: board.id, title: 'x', agents: ['ghost'] }, 400, 'unknown agent'],
    [{ boardId: board.id, title: 'x', conversationId: 'y' }, 400, 'extra field'], [{ boardId: 'nope', title: 'x' }, 404, 'unknown board'],
    [{ boardId: board.id, columnId: 'nope', title: 'x' }, 404, 'unknown column'],
  ]) assert.equal((await call('cb-owner', 'POST', cardsUrl, payload)).statusCode, status, why);
  assert.equal((await call('cb-owner', 'POST', '/api/chat/conversations/no-such-conversation/cards', { boardId: board.id, title: 'x' })).statusCode, 404);
  assert.equal((await call('cb-owner', 'GET', '/api/chat/conversations/no-such-conversation/cards')).statusCode, 404);
  assert.equal((await call('cb-owner', 'GET', `/api/boards/${board.id}/cards/nope/chat`)).statusCode, 404);
  // The board route itself never takes a conversation id.
  assert.equal((await call('cb-owner', 'POST', `/api/boards/${board.id}/cards`, { columnId: col('Backlog'), title: 'x', conversationId: conv.id })).statusCode, 400);
});

test('moves, comments and "done" from the board appear in the chat', async () => {
  const put = (patch) => call('cb-owner', 'PUT', `/api/boards/${board.id}/cards/${card.id}`, { expectedVersion: card.version, ...patch });
  card = (await put({ columnId: col('In progress') })).json();
  await call('cb-owner', 'POST', `/api/boards/${board.id}/cards/${card.id}/comments`, { body: 'Please keep it short.' });
  await agentComment('cb-owner', 'cb-writer', card.id, 'First draft is ready.');
  await agentMove('cb-owner', 'cb-writer', card.id, 'Review');
  card = (await call('cb-owner', 'GET', `/api/boards/${board.id}`)).json().cards.find((c) => c.id === card.id);
  card = (await put({ columnId: col('Done') })).json();
  const c = (await call('cb-owner', 'GET', cardsUrl)).json().cards.find((x) => x.id === card.id);
  assert.deepEqual(c.activity.map((a) => [a.kind, a.actorKind, a.actorId, a.detail]), [
    ['created', 'user', 'cb-owner', 'To do'], ['moved', 'user', 'cb-owner', 'In progress'], ['comment', 'user', 'cb-owner', 'Please keep it short.'],
    ['comment', 'agent', 'cb-writer', 'First draft is ready.'], ['moved', 'agent', 'cb-writer', 'Review'], ['done', 'user', 'cb-owner', 'Done'],
  ]);
  assert.equal(c.done, true); assert.equal(c.comments, 2);
  card = (await put({ archived: true })).json();
  const archived = (await call('cb-owner', 'GET', cardsUrl)).json().cards.find((x) => x.id === card.id);
  assert.equal(archived.archived, true, 'an archived card stays in the chat, marked');
  assert.equal(archived.activity.at(-1).kind, 'archived');
});

test('the card shows who works on it and how far they are (replies, plans)', async () => {
  const plan = JSON.stringify({ steps: [{ title: 'Outline', status: 'done' }, { title: 'Draft', status: 'active' }, { title: 'Polish', status: 'pending' }] });
  await addAssistantMessage(conv.id, { runId: 'run-cb-1', content: 'Working on it.', parts: [{ kind: 'tools', step: 0, calls: [{ id: 't1', name: 'plan_steps', input: plan }] }], status: 'complete', durationMs: 10, agentId: 'cb-writer' });
  await addAssistantMessage(conv.id, { runId: 'run-cb-2', content: 'Hello.', parts: [], status: 'complete', durationMs: 5 });
  const r = (await call('cb-owner', 'GET', `/api/boards/${board.id}/cards/${card.id}/chat`)).json();
  assert.deepEqual(r.conversation, { id: conv.id, title: 'Launch plan' });
  const by = Object.fromEntries(r.progress.agents.map((a) => [a.agentId, a]));
  assert.deepEqual([by['cb-writer'].replies, by['cb-writer'].plan.done, by['cb-writer'].plan.total, by['cb-writer'].plan.active], [1, 1, 3, 'Draft']);
  assert.deepEqual([by['cb-coder'].replies, by['cb-coder'].plan], [0, null], 'assigned, not started yet');
  assert.equal(by['cb-main'].replies, 1, 'a reply without a writer is the main agent');
  assert.equal(r.progress.running, false);
  const chat = (await call('cb-owner', 'GET', cardsUrl)).json();
  assert.ok(chat.progress.agents.some((a) => a.agentId === 'cb-writer' && a.plan?.active === 'Draft'));
});

test('a suggested card keeps a long description, adds the structured sections, and is refused past the card limit (never cut)', async () => {
  const long = 'a'.repeat(3000);
  const kept = cardSuggestion({ title: 'Long', description: long });
  assert.equal(kept.description, long, 'more than 2000 characters are kept');
  const s = cardSuggestion({
    title: 'Board fixes', description: 'Fix the board tools.', problem: 'Cards are cut.', goal: 'Full instructions on the card.',
    assignments: [{ agent: '@Writer', work: 'write  the text', reviewer: 'Coder' }, { agent: 'Designer', work: 'check the sheet' }],
    doneWhen: ['tests pass', ' '], limits: ['no new UI'], openQuestions: ['which board?'], agents: ['Writer'],
  });
  assert.equal(s.description, [
    'Fix the board tools.', '## Problem\nCards are cut.', '## Goal\nFull instructions on the card.',
    '## Assignments\n- Writer: write the text (reviewer: Coder)\n- Designer: check the sheet',
    '## Done when\n- tests pass', '## Limits\n- no new UI', '## Open questions\n- which board?',
  ].join('\n\n'));
  assert.deepEqual(s.agents, ['Writer', 'Coder', 'Designer'], 'assignment agents and reviewers join the card');
  assert.match(cardSuggestion({ title: 'Too long', description: 'b'.repeat(5001) }), /5001 characters; a card holds at most 5000/);
  assert.match(cardSuggestion({ title: 'Too long', description: 'b'.repeat(4990), goal: 'c'.repeat(20) }), /a card holds at most 5000/, 'the sections count too');
  assert.equal(cardSuggestion({ title: 'Exact', description: 'd'.repeat(5000) }).description.length, 5000);
  assert.match(cardSuggestion({ title: 'Bad', assignments: [{ agent: 'Writer' }] }), /assignments must be/);
  assert.match(cardSuggestion({ title: 'Bad', doneWhen: 'tests pass' }), /doneWhen must be a list/);
  const refused = await boardSuggestCardTool.execute({ title: 'Too long', description: 'b'.repeat(6000) });
  assert.match(refused.error, /^Not suggested: .*at most 5000/);
  assert.match(boardSuggestCardTool.description, /at most 5000 characters/);
  assert.match(boardSuggestCardTool.input_schema.properties.description.description, /5000/);
  for (const k of ['problem', 'goal', 'assignments', 'doneWhen', 'limits', 'openQuestions']) assert.ok(boardSuggestCardTool.input_schema.properties[k], k);
  // The created card holds the whole description.
  const card = (await call('cb-owner', 'POST', cardsUrl, { boardId: board.id, title: s.title, description: `${long}\n\n${s.description}` })).json().card;
  assert.equal(card.description, `${long}\n\n${s.description}`);
});

test('in Ask an agent only suggests a card; the suggestion travels in the run and nothing is created', async () => {
  assert.equal(typeof cardSuggestion({}), 'string');
  assert.deepEqual(cardSuggestion({ title: '  Ship  it ', agents: ['@Writer', 'Writer', 'Coder'], priority: 'asap' }), { title: 'Ship it', description: '', agents: ['Writer', 'Coder'], priority: 'normal' });
  assert.equal(boardSuggestCardTool.selfOnly, true);
  const before = (await call('cb-owner', 'GET', `/api/boards/${board.id}`)).json().cards.length;
  const c = (await call('cb-owner', 'POST', '/api/chat/conversations', {})).json().conversation;
  assert.equal((await call('cb-owner', 'PUT', `/api/chat/conversations/${c.id}`, { mode: 'ask' })).statusCode, 200);
  script.push(
    [{ message: { content: '', tool_calls: [{ function: { name: 'board_suggest_card', arguments: { title: 'Website relaunch', agents: ['Writer'], description: 'New pages' } } }] } }, { done: true }],
    [{ message: { content: 'I suggested a card.' } }, { done: true }],
  );
  const runId = `run-${randomBytes(6).toString('hex')}`;
  assert.equal((await call('cb-owner', 'POST', `/api/chat/conversations/${c.id}/runs`, { runId, message: 'Plan the website relaunch with the team' })).statusCode, 202);
  await ended(runId);
  assert.ok(offeredNames(bodies.at(-2)).includes('board_suggest_card'), 'offered in chat runs without a grant');
  const m = (await call('cb-owner', 'GET', `/api/chat/conversations/${c.id}/messages`)).json().messages.at(-1);
  const callPart = m.parts.find((p) => p.kind === 'tools').calls[0];
  assert.equal(callPart.name, 'board_suggest_card');
  assert.match(callPart.output, /Card suggestion shown to the owner/);
  assert.equal((await call('cb-owner', 'GET', `/api/boards/${board.id}`)).json().cards.length, before, 'no card was created');
  assert.deepEqual((await call('cb-owner', 'GET', `/api/chat/conversations/${c.id}/cards`)).json().cards, [], 'nothing linked to the chat');
  // The tool called outside a chat turn (no run context) never creates either.
  const direct = await boardSuggestCardTool.execute({ title: 'Direct' }, { userId: 'cb-owner', sessionId: c.id, chatPlan: true, workspaceDir: dir });
  assert.match(direct.content[0].text, /^Card suggestion shown to the owner/);
});

// TEAM-AUTO-CARDS: in the owner's own Auto chat the main agent's card is created at once (same path and checks as the owner's).
test('in Auto the card is created at once: linked to the chat, in "To do", with its agents; no suggestion waits', async () => {
  const before = (await call('cb-owner', 'GET', `/api/boards/${board.id}`)).json().cards.length;
  const c = (await call('cb-owner', 'POST', '/api/chat/conversations', { title: 'Auto cards' })).json().conversation;
  assert.equal(c.mode ?? 'auto', 'auto', 'a new chat starts in Auto');
  script.push(
    [{ message: { content: '', tool_calls: [{ function: { name: 'board_suggest_card', arguments: { title: 'Shop relaunch', agents: ['Writer', 'Nobody'], assignments: [{ agent: 'Coder', work: 'build it' }], description: 'New shop', priority: 'high' } } }] } }, { done: true }],
    [{ message: { content: 'Card made.' } }, { done: true }],
  );
  const runId = `run-${randomBytes(6).toString('hex')}`;
  assert.equal((await call('cb-owner', 'POST', `/api/chat/conversations/${c.id}/runs`, { runId, message: 'Put the shop relaunch on the board' })).statusCode, 202);
  await ended(runId);
  const m = (await call('cb-owner', 'GET', `/api/chat/conversations/${c.id}/messages`)).json().messages.at(-1);
  const callPart = m.parts.find((p) => p.kind === 'tools').calls[0];
  assert.equal(callPart.name, 'board_suggest_card');
  assert.ok(!callPart.isError, callPart.output);
  assert.equal(callPart.approvalId, undefined, 'nothing waits for the owner');
  const made = /card id ([A-Za-z0-9_-]+), board ([A-Za-z0-9_-]+)\./.exec(callPart.output);
  assert.ok(made, callPart.output);
  const linked = (await call('cb-owner', 'GET', `/api/chat/conversations/${c.id}/cards`)).json().cards;
  assert.equal(linked.length, 1);
  assert.deepEqual([linked[0].id, linked[0].boardId, linked[0].title, linked[0].column, linked[0].priority], [made[1], made[2], 'Shop relaunch', 'To do', 'high']);
  assert.deepEqual(linked[0].agents, ['cb-coder', 'cb-writer'], 'known agents by name; unknown names left out');
  assert.deepEqual(linked[0].activity.map((a) => [a.kind, a.actorKind]), [['created', 'user']]);
  assert.equal((await call('cb-owner', 'GET', `/api/boards/${board.id}`)).json().cards.length, before + 1);
});

// M44 live finding: a new project with a folder writes its memory files and task file at once; its card is in tasks.md.
test('a new project writes AGENTS.md, CLAUDE.md, GEMINI.md and .girru/tasks.md; its card is T-1 there', async () => {
  const { mkdirSync: mk } = await import('node:fs');
  const folder = join(dir, 'm44-site'); mk(folder, { recursive: true });
  const pr = await call('cb-owner', 'POST', '/api/chat/projects', { name: 'M44 site', folder });
  assert.ok([200, 201].includes(pr.statusCode), pr.body);
  const projectId = (pr.json().project ?? pr.json()).id;
  const c = (await call('cb-owner', 'POST', '/api/chat/conversations', { title: 'M44 card', projectId })).json().conversation;
  script.push(
    [{ message: { content: '', tool_calls: [{ function: { name: 'board_suggest_card', arguments: { title: 'Bakery site', description: 'Three pages' } } }] } }, { done: true }],
    [{ message: { content: 'Card made.' } }, { done: true }],
  );
  const runId = `run-${randomBytes(6).toString('hex')}`;
  assert.equal((await call('cb-owner', 'POST', `/api/chat/conversations/${c.id}/runs`, { runId, message: 'Put the bakery site on the board' })).statusCode, 202);
  await ended(runId);
  const callPart = (await call('cb-owner', 'GET', `/api/chat/conversations/${c.id}/messages`)).json().messages.at(-1).parts.find((p) => p.kind === 'tools').calls[0];
  assert.ok(!callPart.isError, callPart.output);
  assert.match(callPart.output, /Its task is T-1 in the project's \.girru\/tasks\.md\./);
  const { readFileSync: rd, existsSync: ex } = await import('node:fs');
  for (const f of ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md', '.girru/tasks.md']) assert.ok(ex(join(folder, f)), f);
  assert.match(rd(join(folder, 'CLAUDE.md'), 'utf8'), /@AGENTS\.md/);
  assert.match(rd(join(folder, '.girru/tasks.md'), 'utf8'), /## T-1 · Bakery site/);
});

test('a project the owner turned off stays off: a later chat writes nothing, the card says it is not in tasks.md', async () => {
  const { mkdirSync: mk, existsSync: ex } = await import('node:fs');
  const folder = join(dir, 'm44-off'); mk(folder, { recursive: true });
  const projectId = ((await call('cb-owner', 'POST', '/api/chat/projects', { name: 'M44 off', folder })).json().project).id;
  const { patchFolder } = await import(join(backendDir, 'src/memory/bridge/store.ts'));
  const { q } = await import(join(backendDir, 'src/repositories/sql-steps.ts'));
  await patchFolder('cb-owner', projectId, { filesEnabled: false });
  await q.run('UPDATE agent_rule_files SET tasks = 0 WHERE project_id = ?', projectId);
  const { rmSync } = await import('node:fs');
  for (const f of ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md', '.girru']) rmSync(join(folder, f), { recursive: true, force: true });
  const c = (await call('cb-owner', 'POST', '/api/chat/conversations', { title: 'M44 off card', projectId })).json().conversation;
  script.push(
    [{ message: { content: '', tool_calls: [{ function: { name: 'board_suggest_card', arguments: { title: 'Off site' } } }] } }, { done: true }],
    [{ message: { content: 'Card made.' } }, { done: true }],
  );
  const runId = `run-${randomBytes(6).toString('hex')}`;
  assert.equal((await call('cb-owner', 'POST', `/api/chat/conversations/${c.id}/runs`, { runId, message: 'Put it on the board' })).statusCode, 202);
  await ended(runId);
  const callPart = (await call('cb-owner', 'GET', `/api/chat/conversations/${c.id}/messages`)).json().messages.at(-1).parts.find((p) => p.kind === 'tools').calls[0];
  assert.match(callPart.output, /NOT in the project's \.girru\/tasks\.md: the task file is off/);
  assert.ok(!ex(join(folder, 'AGENTS.md')) && !ex(join(folder, '.girru/tasks.md')), 'nothing written');
});

// M44 live finding: the lead agent runs a card itself (like the owner's Run button), with the agent it names.
test('board_card_run: in the owner\'s Auto chat the agent runs a card with the named agent; outside it is refused', async () => {
  const { boardCardRunTool } = await import(join(backendDir, 'src/tools/board/board-suggest.ts'));
  const c = (await call('cb-owner', 'POST', '/api/chat/conversations', { title: 'Run a card' })).json().conversation;
  const card = (await call('cb-owner', 'POST', `/api/chat/conversations/${c.id}/cards`, { boardId: board.id, title: 'Bakery pages', agents: ['cb-coder'] })).json();
  const cardId = (card.card ?? card).id;
  assert.ok(cardId, JSON.stringify(card));
  const refused = await boardCardRunTool.execute({ card_id: cardId }, { userId: 'cb-owner', sessionId: c.id });
  assert.match(refused.error, /only in the owner's own chat in Auto/);
  script.push(
    [{ message: { content: '', tool_calls: [{ function: { name: 'board_card_run', arguments: { card_id: cardId, agent: 'Writer' } } }] } }, { done: true }],
    [{ message: { content: 'The card is running.' } }, { done: true }],
    [{ message: { content: 'Pages written.' } }, { done: true }],
    [{ message: { content: 'Done.' } }, { done: true }],
  );
  const runId = `run-${randomBytes(6).toString('hex')}`;
  assert.equal((await call('cb-owner', 'POST', `/api/chat/conversations/${c.id}/runs`, { runId, message: 'Run the bakery card with Writer' })).statusCode, 202);
  await ended(runId);
  const callPart = (await call('cb-owner', 'GET', `/api/chat/conversations/${c.id}/messages`)).json().messages.at(-1).parts.find((p) => p.kind === 'tools').calls[0];
  assert.equal(callPart.name, 'board_card_run');
  assert.ok(!callPart.isError, callPart.output);
  assert.match(callPart.output, new RegExp(`Card ${cardId} is running with Writer`));
  // The card works in its own chat with Writer; wait until it (and the chat it wakes) are done.
  const cardChat = (await call('cb-owner', 'GET', `/api/chat/conversations/${c.id}/cards`)).json().cards.find((x) => x.id === cardId);
  assert.ok(cardChat, 'card linked to the chat');
  let found = false;
  for (let i = 0; i < 200; i++) {
    const { q } = await import(join(backendDir, 'src/repositories/sql-steps.ts'));
    const rows = await q.all("SELECT s.id, s.agent_id FROM chat_sessions s JOIN board_card_chats h ON h.conversation_id = s.id WHERE h.card_id = ?", cardId);
    const busy = rows.some((r) => chatRuns.activeFor(r.id)) || chatRuns.activeFor(c.id);
    if (rows.length && !busy) { assert.equal(rows[0].agent_id, 'cb-writer', 'Writer does the card'); found = true; break; }
    await new Promise((r) => setTimeout(r, 25));
  }
  assert.ok(found, 'the card ran in its own chat');
  // A card's own chat cannot start further cards.
  const { runCardFromChat } = await import(join(backendDir, 'src/api/routes/chat-conversations.ts'));
  const { q: qq } = await import(join(backendDir, 'src/repositories/sql-steps.ts'));
  const cardConv = (await qq.one('SELECT conversation_id FROM board_card_chats WHERE card_id = ?', cardId)).conversation_id;
  assert.deepEqual(await runCardFromChat('cb-owner', cardConv, cardId), { ok: false, reason: 'a card run cannot start another card' });
  while (chatRuns.activeFor(c.id)) await new Promise((r) => setTimeout(r, 25));
  script.length = 0;
  const again = await boardCardRunTool.execute({ card_id: 'no-such-card' }, { userId: 'cb-owner', sessionId: c.id });
  assert.ok(again.error);
});

test('in Auto the same card limits apply: a refused card is reported, nothing is created', async () => {
  const c = (await call('cb-owner', 'POST', '/api/chat/conversations', { title: 'Auto limit' })).json().conversation;
  const { MAX_CHAT_CARDS } = await import(join(backendDir, 'src/services/chat-board.ts'));
  for (let i = 0; i < MAX_CHAT_CARDS; i++) assert.equal((await call('cb-owner', 'POST', `/api/chat/conversations/${c.id}/cards`, { boardId: board.id, title: `Fill ${i}` })).statusCode, 201);
  script.push(
    [{ message: { content: '', tool_calls: [{ function: { name: 'board_suggest_card', arguments: { title: 'One too many' } } }] } }, { done: true }],
    [{ message: { content: 'Could not.' } }, { done: true }],
  );
  const runId = `run-${randomBytes(6).toString('hex')}`;
  assert.equal((await call('cb-owner', 'POST', `/api/chat/conversations/${c.id}/runs`, { runId, message: 'Another card please' })).statusCode, 202);
  await ended(runId);
  const callPart = (await call('cb-owner', 'GET', `/api/chat/conversations/${c.id}/messages`)).json().messages.at(-1).parts.find((p) => p.kind === 'tools').calls[0];
  assert.equal(callPart.isError, true);
  assert.match(callPart.output, new RegExp(`Not created: A conversation can have at most ${MAX_CHAT_CARDS} cards`));
  assert.equal((await call('cb-owner', 'GET', `/api/chat/conversations/${c.id}/cards`)).json().cards.length, MAX_CHAT_CARDS);
});

// AUTO-CLOSE-01: in Auto the main agent may close a card after the checker accepted it and the checklist is done.
test('auto-close: the main agent in Auto closes a reviewed card with a done checklist; otherwise owner_only_column', async () => {
  const auto = { mainAgent: true, autoMode: true };
  const fresh = async (mode) => {
    const c = (await call('cb-owner', 'POST', '/api/chat/conversations', { title: `Auto close ${mode}` })).json().conversation;
    if (mode !== 'auto') assert.equal((await call('cb-owner', 'PUT', `/api/chat/conversations/${c.id}`, { mode })).statusCode, 200);
    const k = (await call('cb-owner', 'POST', `/api/chat/conversations/${c.id}/cards`, { boardId: board.id, title: `Close me ${mode}`, agents: ['cb-writer', 'cb-coder'] })).json().card;
    const item = (await call('cb-owner', 'POST', `/api/boards/${board.id}/cards/${k.id}/checklist`, { text: 'Write it' })).json().items[0];
    return { conv: c, card: k, item };
  };
  const tick = (k, item) => call('cb-owner', 'PUT', `/api/boards/${board.id}/cards/${k.id}/checklist/${item.id}`, { done: true });
  const refused = (p, why) => assert.rejects(p, (e) => e.status === 403 && e.code === 'owner_only_column' && why.test(e.message));

  // Accepted and every item done: allowed, with the note as a comment and a 'done' activity.
  const a = await fresh('auto');
  await tick(a.card, a.item);
  await agentReview('cb-owner', 'cb-writer', a.card.id, 'accept', 'Looks right.');
  const done = await agentMove('cb-owner', 'cb-coder', a.card.id, 'Done', auto);
  assert.deepEqual(done, { column: 'Done', closedAfterReview: true });
  const shown = (await call('cb-owner', 'GET', `/api/chat/conversations/${a.conv.id}/cards`)).json().cards[0];
  assert.equal(shown.done, true);
  assert.equal(shown.activity.at(-1).kind, 'done');
  assert.match(shown.activity.at(-1).detail, /^Closed automatically after review/);

  // Missing accept (none, or the newest verdict asks for changes, or the agent reviewed itself): 403.
  const b = await fresh('auto');
  await tick(b.card, b.item);
  await refused(agentMove('cb-owner', 'cb-coder', b.card.id, 'Done', auto), /no accepted review/);
  await agentReview('cb-owner', 'cb-writer', b.card.id, 'accept', '');
  await agentReview('cb-owner', 'cb-writer', b.card.id, 'changes', 'Fix the title.');
  await refused(agentMove('cb-owner', 'cb-coder', b.card.id, 'Done', auto), /no accepted review/);
  await agentReview('cb-owner', 'cb-coder', b.card.id, 'accept', '');
  await refused(agentMove('cb-owner', 'cb-coder', b.card.id, 'Done', auto), /no accepted review/);

  // An open checklist item: 403.
  const c = await fresh('auto');
  await agentReview('cb-owner', 'cb-writer', c.card.id, 'accept', '');
  await refused(agentMove('cb-owner', 'cb-coder', c.card.id, 'Done', auto), /checklist/);

  // Ask mode (the run is not Auto, or the card's chat is set to Ask): 403 even when reviewed and done.
  const d = await fresh('ask');
  await tick(d.card, d.item);
  await agentReview('cb-owner', 'cb-writer', d.card.id, 'accept', '');
  await refused(agentMove('cb-owner', 'cb-coder', d.card.id, 'Done', auto), /not in Auto/);
  await refused(agentMove('cb-owner', 'cb-coder', a.card.id, 'Done', { mainAgent: true, autoMode: false }), /only in Auto/);
  await refused(agentMove('cb-owner', 'cb-coder', d.card.id, 'Done'), /only in Auto/);
});
