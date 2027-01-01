// Team replies in a chat:
//  - "[Name]" tags are never doubled in the history, and a reply's own leading tag is removed before it is stored;
//  - a round member answers with its own model; its own coding app missing here gives a plain notice, never another model;
//  - tool-call markup a coding app writes is never shown as the reply;
//  - a reply that stops keeps a short reason;
//  - the primary agent leads a team and keeps Girru's own file tools and commands, never coding apps (TEAM-FILES-01).
// Throwaway DB/keys; the local model is stubbed (no network).
// Run: node --import tsx --test test/chat-team-replies.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomBytes } from 'node:crypto';
import { offeredNames } from './helpers/p2b.mjs';

const backendDir = process.cwd();
const backendModule = relative => import(pathToFileURL(join(backendDir, relative)).href);
const dir = mkdtempSync(join(tmpdir(), 'ap-chat-team-'));
mkdirSync(join(dir, '.data', 'multi-agent'), { recursive: true });
process.chdir(dir);
process.env.HOME = dir;
process.env.AGENT_PLAYER_CONFIG_DIR = join(dir, 'cli-config');
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
process.env.NODE_ENV = 'test';
process.env.OLLAMA_URL = 'http://127.0.0.1:11434';
for (const k of ['AGENT_EXEC_TOOLS', 'OLLAMA_THINK', 'DEFAULT_MODEL', 'DPRO_SUBSCRIPTION_CHAT']) delete process.env[k];

const script = [];
const bodies = [];
globalThis.fetch = async (url, init = {}) => {
  if (String(url) !== 'http://127.0.0.1:11434/api/chat') throw new Error(`unexpected network call in test: ${url}`);
  bodies.push(JSON.parse(init.body));
  const lines = script.shift() ?? [{ message: { content: 'ok' }, done: true }];
  return new Response(lines.map(l => JSON.stringify(l)).join('\n') + '\n', { status: 200 });
};
const quiet = () => {};
console.log = quiet; console.info = quiet; console.warn = quiet;

const { getDatabase } = await backendModule('src/db/database.ts');
const db = getDatabase();
await db.initialize();
const { getCredentialStorage } = await backendModule('src/credentials/storage.ts');
await getCredentialStorage().initialize();
const { getOrchestrator } = await backendModule('src/multi-agent/index.ts');
await getOrchestrator().initialize(join(dir, '.data', 'multi-agent', 'orchestrator.db'));
db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status, email_verified) VALUES ('t-owner', 't-owner@example.test', 't-owner', 'x', 'owner', 'active', 1)`).run();
for (const [id, name, primary] of [['t-lead', 'Bailey 35', 1], ['t-hayden', 'Hayden', 0], ['t-charlie', 'Charlie', 0]])
  db.prepare('INSERT INTO agents_config (id, name, provider, model, is_primary) VALUES (?, ?, ?, ?, ?)').run(id, name, 'ollama', 'qwen-' + id, primary);

const tools = await backendModule('src/tools/index.ts');
const grants = await backendModule('src/tools/grants.ts');
const avail = tools.createToolsRegistry({ workspaceDir: dir }).listRegistered();
await grants.setAgentGrants('t-lead', { grants: ['read', 'write', 'edit'] }, 't-owner', avail);
for (const id of ['t-hayden', 't-charlie']) await grants.setAgentGrants(id, { grants: ['read'] }, 't-owner', avail);

const { generateToken } = await backendModule('src/auth/jwt.ts');
const { buildServer } = await backendModule('src/api/app.ts');
const { chatRuns, ChatRunRegistry } = await backendModule('src/services/chat-runs.ts');
const routes = await backendModule('src/api/routes/chat-conversations.ts');
const R = await backendModule('src/repositories/chat-conversations.ts');
const G = await backendModule('src/services/chat-reply-rounds.ts');
const text = await backendModule('src/services/chat-reply-text.ts');
const { subscriptionToolLoop } = await backendModule('src/agent/execution/subscription-turn.ts');
const { withChatRun } = await backendModule('src/services/chat-run-context.ts');
const app = await buildServer({ logger: false });
await app.ready();
const as = (id) => ({ authorization: `Bearer ${generateToken(id, 1)}` });
const call = (method, url, payload) => app.inject({ method, url, headers: as('t-owner'), ...(payload ? { payload } : {}) });
const rid = () => `run-${randomBytes(6).toString('hex')}`;
const ended = (runId) => new Promise((r) => { const run = chatRuns.get(runId); if (run.status !== 'running') r(); else run.emitter.once('end', r); });
async function until(fn) { const end = Date.now() + 15000; while (!await fn()) { if (Date.now() > end) throw Error('timeout'); await new Promise(r => setTimeout(r, 10)); } }
const messages = async (c) => (await call('GET', `/api/chat/conversations/${c.id}/messages`)).json().messages;

test('another agent\'s reply carries its name once, even when it already started with the tag', () => {
  const team = new Map([['t-lead', 'Bailey 35'], ['t-hayden', 'Hayden']]);
  const out = routes.namedReplies([
    { id: 'a', role: 'assistant', content: '[Bailey 35] [Bailey 35] Done.', agentId: 't-lead' },
    { id: 'b', role: 'assistant', content: '[Hayden]  [SECRET:k:1] kept', agentId: 't-hayden' },
  ], team, 't-charlie');
  assert.equal(out[0].content, '[Bailey 35] Done.');
  assert.equal(out[1].content, '[Hayden] [SECRET:k:1] kept', 'a secret reference is never dropped');
  assert.equal(text.stripLeadingTags('[A] [B]\nhi'), 'hi');
});

test('a reply that begins with its own [Name] tag is stored and streamed without it', async () => {
  const c = await R.createConversation('t-owner', { agentId: 't-lead' });
  script.push([{ message: { content: '[Bailey 35] [Bail' }, done: false }, { message: { content: 'ey 35] Hello there' }, done: true }]);
  const runId = rid();
  const out = await call('POST', `/api/chat/conversations/${c.id}/runs`, { runId, message: 'hi' });
  assert.equal(out.statusCode, 202, out.body);
  await ended(runId);
  const last = (await messages(c)).at(-1);
  assert.equal(last.content, 'Hello there');
  const streamed = chatRuns.get(runId).events.filter(e => e.frame.type === 'text').map(e => e.frame.content).join('');
  assert.equal(streamed, 'Hello there');
});

test('the team note tells agents never to start with their own name', async () => {
  const c = await R.createConversation('t-owner', { agentId: 't-lead' });
  await R.addAssistantMessage(c.id, { runId: rid(), content: 'Earlier', parts: [], status: 'complete', durationMs: 1, agentId: 't-hayden' });
  const first = bodies.length, runId = rid();
  await call('POST', `/api/chat/conversations/${c.id}/runs`, { runId, message: 'go on' });
  await ended(runId);
  const system = bodies[first].messages.filter(m => m.role === 'system').map(m => m.content).join('\n');
  assert.match(system, /Never begin your reply with your own name or a \[Name\] tag/);
});

test('a member answers with its own model; the lead in its own chat follows the picker', () => {
  assert.equal(routes.turnModel('picked', 'own', true), 'own');
  assert.equal(routes.turnModel('picked', undefined, true), 'picked');
  assert.equal(routes.turnModel('picked', 'own', false), 'picked');
  assert.equal(routes.turnModel(undefined, 'own', false), 'own');
});

test('a member whose coding app is not available says so instead of answering with another model', async () => {
  db.prepare("UPDATE agents_config SET model = 'subscription:codex' WHERE id = 't-charlie'").run();
  try {
    assert.equal(await routes.memberAppMissing('subscription:codex'), true, 'coding apps are off in this test');
    const c = await R.createConversation('t-owner', { agentId: 't-lead' });
    await call('PUT', `/api/chat/conversations/${c.id}`, { model: 'qwen-override' });
    const first = bodies.length;
    script.push([{ message: { content: 'Hayden here' }, done: true }]);
    const out = await call('POST', `/api/chat/conversations/${c.id}/runs`, { runId: rid(), message: '@Charlie @Hayden please reply' });
    assert.equal(out.statusCode, 202, out.body);
    await until(async () => (await G.replyRoundStatus('t-owner', c.id))?.state === 'complete');
    const replies = (await messages(c)).filter(m => m.role === 'assistant');
    const charlie = replies.find(m => m.agentId === 't-charlie');
    assert.equal(charlie.content, "Codex isn't available on this computer, so Charlie did not answer.");
    assert.deepEqual(bodies.slice(first).map(b => b.model), ['qwen-t-hayden'], 'only Hayden reached a model, with its own model');
  } finally { db.prepare("UPDATE agents_config SET model = 'qwen-t-charlie' WHERE id = 't-charlie'").run(); }
});

test('tool-call markup from a coding app is never the visible reply', async () => {
  const markup = '<invoke name="read"><parameter name="path">src/a.ts</parameter></invoke>';
  const base = { prompt: 'p', signal: new AbortController().signal, tools: [{ name: 'tool_load', description: 'load', input_schema: { type: 'object' } }], execute: async () => ({ content: [] }) };
  const replies = [markup, markup];
  const out = await subscriptionToolLoop({ ...base, reply: async () => replies.shift() });
  assert.doesNotMatch(out, /<invoke|<parameter/);
  assert.equal(out, text.toolFormatDropped());
  const mixed = await subscriptionToolLoop({ ...base, reply: async () => JSON.stringify({ type: 'answer', text: `Reading it now.\n<function_calls>${markup}</function_calls>` }) });
  assert.equal(mixed, 'Reading it now.');
  const ns = 'antml' + ':';
  const prefixed = text.stripToolMarkup(`Hi <${ns}invoke name="x"><${ns}parameter name="a">1</${ns}parameter></${ns}invoke> there`);
  assert.equal(prefixed, 'Hi  there');
  assert.equal(text.stripToolMarkup('Done.\n<invoke name="read"><parameter name="path">x'), 'Done.', 'an unfinished block at the end is dropped');
});

test('a reply that stops keeps a short reason', async () => {
  assert.match(text.codingStopText('cli_exit_2'), /exit code 2/);
  assert.match(text.codingStopText('cli_timeout'), /time limit/);
  assert.match(text.codingStopText('cli_tool_limit'), /tool steps/);
  const saved = [];
  const registry = new ChatRunRegistry(Date.now, async (_sid, msg) => { saved.push(msg); });
  const failed = registry.start({ runId: rid(), userId: 't-owner', sessionId: 's1', execute: async (reply) => { reply.raw.write(`data: ${JSON.stringify({ type: 'error', code: 'model_unavailable' })}\n\n`); reply.raw.end(); } });
  await new Promise(r => failed.emitter.once('end', r));
  const notice = saved[0].parts.find(p => p.kind === 'notice' && p.code === 'run_stopped');
  assert.ok(notice?.text, 'the failed reply keeps its reason');
  assert.match(notice.text, /model it uses was not available/);
  let release;
  const stopped = registry.start({ runId: rid(), userId: 't-owner', sessionId: 's2', execute: async (reply) => { await new Promise(r => { release = r; reply.raw.once('close', r); }); reply.raw.end(); } });
  await until(() => release);
  stopped.requestStop();
  await new Promise(r => stopped.emitter.once('end', r));
  assert.equal(saved[1].status, 'stopped');
  assert.match(saved[1].parts.find(p => p.kind === 'notice' && p.code === 'run_stopped').text, /you stopped this reply/);
  const end = stopped.events.find(e => e.frame.type === 'notice');
  assert.equal(end.frame.code, 'run_stopped', 'readers see the reason too');
});

test('the primary agent leads a team with the file tools and commands of Girru, no coding apps, and the lead note', async () => {
  assert.equal(await routes.leadsTeam('t-lead'), true);
  assert.equal(await routes.leadsTeam('t-hayden'), false, 'only the primary agent leads');
  const c = await R.createConversation('t-owner', { agentId: 't-lead' });
  const first = bodies.length, runId = rid();
  await call('POST', `/api/chat/conversations/${c.id}/runs`, { runId, message: 'build the feature' });
  await ended(runId);
  const offered = offeredNames(bodies[first]);
  assert.ok(offered.includes('read'), 'reading stays');
  assert.ok(offered.includes('write') && offered.includes('edit'), 'the lead changes files itself');
  const system = bodies[first].messages.filter(m => m.role === 'system').map(m => m.content).join('\n');
  assert.match(system, /You lead the team\. Split the work into Board cards/);
  // A delegated run of the same agent inside the lead's turn keeps its own tools.
  const ctx = { reviewTools: false, coordinatorAgent: 't-lead', beforeTool: async () => '', afterTool: async () => {} };
  const lead = await withChatRun(ctx, () => tools.createAgentToolsRegistry({ userId: 't-owner', sessionId: c.id, agentId: 't-lead', workspaceDir: dir, chatPlan: true }));
  for (const name of ['write', 'edit', 'run_command', 'run_command_owner', 'team_folders']) assert.ok(lead.listRegistered().some(t => t.name === name), name);
  for (const name of ['ask_coding_app', 'execute_code', 'exec', 'desktop_control', 'screen_agent']) assert.ok(!lead.listRegistered().some(t => t.name === name), name);
  const delegated = await withChatRun(ctx, () => tools.createAgentToolsRegistry({ userId: 't-owner', sessionId: c.id, agentId: 't-lead', workspaceDir: dir, delegatedFrom: ['t-x'] }));
  assert.ok(delegated.listRegistered().some(t => t.name === 'write'));
});

test('alone, the primary agent keeps its tools and gets no lead note', async () => {
  db.prepare("DELETE FROM agents_config WHERE id <> 't-lead'").run();
  assert.equal(await routes.leadsTeam('t-lead'), false);
  const c = await R.createConversation('t-owner', { agentId: 't-lead' });
  const first = bodies.length, runId = rid();
  await call('POST', `/api/chat/conversations/${c.id}/runs`, { runId, message: 'build the feature' });
  await ended(runId);
  assert.ok(offeredNames(bodies[first]).includes('write'));
  const system = bodies[first].messages.filter(m => m.role === 'system').map(m => m.content).join('\n');
  assert.doesNotMatch(system, /You lead the team/);
});

test.after(async () => { await app.close(); });
