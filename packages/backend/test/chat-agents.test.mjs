// BOT-CHAT-01: the Bot place lists every agent with its mark (main / department head / member)
// and its latest direct chat; pins and hidden agents are kept per person; owner only.
// Throwaway DB/keys; no network.
// Run: node --import tsx --test test/chat-agents.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const backendDir = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'ap-chat-agents-'));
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
const quiet = () => {}; console.log = quiet; console.info = quiet; console.warn = quiet;

const svc = await import(join(backendDir, 'src/services/chat-agents.ts'));

test('pure list: main first, then departments by name, head first, newest chat, no department last', () => {
  const agents = [
    { id: 'm1', name: 'Omar', department: 'marketing', department_id: 'd-m', is_primary: 0 },
    { id: 'm2', name: 'Nora', department: 'marketing', department_id: 'd-m', is_primary: 0 },
    { id: 'd1', name: 'Karim', department: 'development', department_id: 'd-d', is_primary: 0 },
    { id: 'x1', name: 'Zed', department: null, department_id: null, is_primary: 0 },
    { id: 's1', name: 'Sara', department: 'operations', department_id: null, is_primary: 1 },
    { id: 'small-local-agent', name: 'Helper', department: null, department_id: null, is_primary: 0 },
  ];
  const departments = [{ id: 'd-m', name: 'Marketing', lead_agent_id: 'm2' }, { id: 'd-d', name: 'Development', lead_agent_id: null }, { id: 'd-empty', name: 'Legal', lead_agent_id: null }];
  const chats = [
    { id: 'c1', agentId: 'm1', projectId: null, preview: 'old', updatedAt: '2026-12-01T10:00:00Z' },
    { id: 'c2', agentId: 'm1', projectId: null, preview: 'new', updatedAt: '2026-12-10T10:00:00Z', running: true, waiting: 2 },
    { id: 'c3', agentId: 'm2', projectId: 'p1', preview: 'project chat', updatedAt: '2026-12-11T10:00:00Z' },
    { id: 'c4', agentId: 'd1', projectId: null, preview: 'meeting', updatedAt: '2026-12-11T10:00:00Z', meeting: { id: 'mt' } },
    { id: 'c5', agentId: 'd1', projectId: null, preview: 'archived', updatedAt: '2026-12-11T10:00:00Z', archived: true },
    { id: 'c6', agentId: 'd1', projectId: null, preview: 'child', updatedAt: '2026-12-11T10:00:00Z', parentId: 'c2' },
  ];
  const out = svc.buildChatAgents(agents, departments, chats, { pinned: ['x1'], hidden: ['d1'] });
  assert.deepEqual(out.agents.map((a) => a.id), ['s1', 'd1', 'm2', 'm1', 'x1']);
  assert.deepEqual(out.agents.map((a) => a.mark), ['main', 'member', 'head', 'member', 'member']);
  assert.equal(out.agents[0].department, 'Operations', 'a department name without a row is still shown');
  const omar = out.agents.find((a) => a.id === 'm1');
  assert.deepEqual(omar.chat, { id: 'c2', preview: 'new', updatedAt: '2026-12-10T10:00:00Z', running: true, waiting: 2 });
  assert.equal(out.agents.find((a) => a.id === 'm2').chat, null, 'project chats are not direct chats');
  assert.equal(out.agents.find((a) => a.id === 'd1').chat, null, 'meetings, archived and child chats are not direct chats');
  assert.equal(out.agents.find((a) => a.id === 'x1').pinned, true);
  assert.equal(out.agents.find((a) => a.id === 'd1').hidden, true);
  assert.deepEqual(out.departments, [{ id: 'd-d', name: 'Development', headId: null }, { id: 'd-m', name: 'Marketing', headId: 'm2' }], 'only departments that have agents');
});

test('prefs: bad input refused, values cleaned, pin and unpin', () => {
  assert.equal(svc.botPrefChange(null), null);
  assert.equal(svc.botPrefChange({ agentId: 'a' }), null, 'needs pinned or hidden');
  assert.equal(svc.botPrefChange({ agentId: 'a', pinned: 'yes' }), null);
  assert.equal(svc.botPrefChange({ agentId: 'a', pinned: true, extra: 1 }), null);
  assert.equal(svc.botPrefChange({ agentId: '../x', pinned: true }), null);
  assert.deepEqual(svc.botPrefs({ pinned: ['a', 'a', 5, '../b'], hidden: 'x' }), { pinned: ['a'], hidden: [] });
  let p = svc.applyBotChange({ pinned: [], hidden: [] }, { agentId: 'a', pinned: true, hidden: true });
  assert.deepEqual(p, { pinned: ['a'], hidden: ['a'] });
  p = svc.applyBotChange(p, { agentId: 'a', hidden: false });
  assert.deepEqual(p, { pinned: ['a'], hidden: [] });
});

test('routes: owner gets the list, saves a pin and a hide; others are refused', async () => {
  const { getDatabase } = await import(join(backendDir, 'src/db/database.ts'));
  const db = getDatabase();
  await db.initialize();
  for (const [id, role] of [['o-owner', 'owner'], ['o-user', 'user']]) {
    db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status, email_verified) VALUES (?, ?, ?, 'x', ?, 'active', 1)`).run(id, `${id}@example.test`, id, role);
  }
  db.prepare(`INSERT INTO agents_config (id, name, provider, model, is_primary) VALUES ('a-nora', 'Nora', 'ollama', 'm', 0)`).run();
  db.prepare(`INSERT INTO departments (id, owner_id, name, norm_name, lead_agent_id) VALUES ('d-mk', 'o-owner', 'Marketing', 'marketing', 'a-nora')`).run();
  db.prepare(`UPDATE agents_config SET department_id = 'd-mk' WHERE id = 'a-nora'`).run();
  const { generateToken } = await import(join(backendDir, 'src/auth/jwt.ts'));
  const { buildServer } = await import(join(backendDir, 'src/api/app.ts'));
  const app = await buildServer({ logger: false });
  await app.ready();
  const call = (user, method, url, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${generateToken(user, 1)}` }, ...(payload ? { payload } : {}) });
  try {
    const made = await call('o-owner', 'POST', '/api/chat/conversations', { agentId: 'a-nora' });
    assert.equal(made.statusCode, 201, made.body);
    let r = await call('o-owner', 'GET', '/api/chat/agents');
    assert.equal(r.statusCode, 200, r.body);
    let body = r.json();
    assert.equal(body.agents.filter((a) => a.mark === 'main').length, 1, 'the seeded main agent');
    const nora = body.agents.find((a) => a.id === 'a-nora');
    assert.equal(nora.mark, 'head');
    assert.equal(nora.department, 'Marketing');
    assert.equal(nora.chat?.id, made.json().conversation.id);
    assert.equal(body.agents[0].mark, 'main');

    assert.equal((await call('o-owner', 'PUT', '/api/chat/agents/prefs', { agentId: 'a-nora', pinned: 'x' })).statusCode, 400);
    assert.equal((await call('o-owner', 'PUT', '/api/chat/agents/prefs', { agentId: 'nobody', pinned: true })).statusCode, 404);
    r = await call('o-owner', 'PUT', '/api/chat/agents/prefs', { agentId: 'a-nora', pinned: true, hidden: true });
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual(r.json().prefs, { pinned: ['a-nora'], hidden: ['a-nora'] });
    body = (await call('o-owner', 'GET', '/api/chat/agents')).json();
    assert.equal(body.agents.find((a) => a.id === 'a-nora').pinned, true);
    assert.equal(body.agents.find((a) => a.id === 'a-nora').hidden, true);

    // MCP: the same list and the same changes, only in the owner's own chat.
    const tools = await import(join(backendDir, 'src/tools/chat-agents.ts'));
    const own = { userId: 'o-owner', sessionId: made.json().conversation.id };
    const listed = await tools.chatAgentsListTool.execute({ department: 'marketing' }, own);
    assert.ok(!listed.error, listed.content[0].text);
    assert.match(listed.content[0].text, /Nora \(a-nora\) · head of Marketing · has a direct chat/);
    assert.equal(listed.data.agents.length, 1);
    const opened = await tools.chatOpenWithAgentTool.execute({ agent_id: 'a-nora' }, own);
    assert.deepEqual(opened.data, { success: true, agentId: 'a-nora', chatId: made.json().conversation.id });
    assert.equal((await tools.chatOpenWithAgentTool.execute({ agent_id: 'a-nora', new: true }, own)).data.chatId, null);
    assert.equal((await tools.chatOpenWithAgentTool.execute({ agent_id: 'ghost' }, own)).error, 'not found');
    const pinned = await tools.chatAgentPinTool.execute({ agent_id: 'a-nora', hidden: false }, own);
    assert.deepEqual(pinned.data.prefs, { pinned: ['a-nora'], hidden: [] });
    assert.equal((await tools.chatAgentPinTool.execute({ agent_id: 'a-nora' }, own)).error, 'bad input');
    const userChat = (await call('o-user', 'POST', '/api/chat/conversations', {})).json().conversation.id;
    for (const [tool, input] of [[tools.chatAgentsListTool, {}], [tools.chatOpenWithAgentTool, { agent_id: 'a-nora' }], [tools.chatAgentPinTool, { agent_id: 'a-nora', pinned: false }]]) {
      assert.equal((await tool.execute(input, { userId: 'o-user', sessionId: userChat })).error, 'not here', `${tool.name}: not for a member's chat`);
      assert.equal((await tool.execute(input, { userId: 'o-owner', sessionId: own.sessionId, taskId: 't1' })).error, 'not here', `${tool.name}: not in a task run`);
    }

    assert.equal((await call('o-user', 'GET', '/api/chat/agents')).statusCode, 403);
    assert.equal((await call('o-user', 'PUT', '/api/chat/agents/prefs', { agentId: 'a-nora', pinned: true })).statusCode, 403);
  } finally { await app.close(); }
});
