// APPROVE-BY-WORD-01, ALWAYS-ALLOW-01, MAIN-AGENT-RIGHTS-01: throwaway database, harmless fixtures, no network.
import test from 'node:test'; import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { randomBytes } from 'node:crypto';
const dir = mkdtempSync(join(tmpdir(), 'approve-by-word-'));
process.env.HOME = dir; process.env.DATABASE_PATH = join(dir, 'test.db'); process.env.AGENT_PLAYER_DATA_DIR = dir; process.env.AGENT_PLAYER_DB = 'sqlite';
process.env.JWT_SECRET = randomBytes(64).toString('hex'); process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); process.env.MASTER_ENCRYPTION_KEY = randomBytes(32).toString('base64');
console.log = () => {}; console.warn = () => {};
const { getDatabase, closeDatabase } = await import('../src/db/database.ts'); const db = getDatabase(); await db.initialize();
const { getCredentialStorage } = await import('../src/credentials/storage.ts'); await getCredentialStorage().initialize();
const { q } = await import('../src/repositories/sql-steps.ts');
const owner = 'word-owner';
await q.run("INSERT INTO users(id,email,username,password_hash,role,status) VALUES(?,'w@example.invalid','Owner','fixture','owner','active')", owner);
const { repositories } = await import('../src/repositories/index.ts'); const { userActor } = await import('../src/repositories/actor.ts'); const actor = userActor({ id: owner, role: 'owner' });
const lead = await repositories.agents.createConfig(actor, { name: 'Synthetic Lead', role: 'main' }); await repositories.agents.setPrimary(actor, lead.id);
const one = await repositories.agents.createConfig(actor, { name: 'Synthetic One', role: 'specialist' }), two = await repositories.agents.createConfig(actor, { name: 'Synthetic Two', role: 'specialist' });
const { createConversation } = await import('../src/repositories/chat-conversations.ts'); const chat = await createConversation(owner, { title: 'Synthetic', agentId: lead.id });
const { createAgentToolsRegistry } = await import('../src/tools/index.ts'); const { loadAgentGrants, setAgentGrants } = await import('../src/tools/grants.ts');
const { withChatRun } = await import('../src/services/chat-run-context.ts');
const { getApprovalDetail, listApprovals } = await import('../src/tools/approvals.ts');
const { approveByWord, approveWord, waitingRequests } = await import('../src/services/approve-by-word.ts');
const { allowAlways, alwaysAllowedTools, askAgain, canAlwaysAllow, isAlwaysAllowed } = await import('../src/tools/always-allow.ts');
const { approvalChanges } = await import('../src/tools/approval-changes.ts');
const { markTrustedBundledTool } = await import('../src/tools/exec-policy.ts');
test.after(() => closeDatabase());
const ctx = { workspaceDir: dir, userId: owner, agentId: lead.id, sessionId: chat.id, chatPlan: true };
const run = async (name, params, extra = {}) => { const r = await createAgentToolsRegistry({ ...ctx, ...extra }); return withChatRun({ chatMode: 'auto', async beforeTool() { return 's'; }, async afterTool() {} }, () => r.execute(name, params)); };
// A request the owner has had time to read.
const read = () => q.run("UPDATE tool_approvals SET requested_at = datetime(requested_at, '-3 seconds') WHERE status = 'pending' AND requested_at > datetime('now', '-3 seconds')");
const waitingNow = async (...a) => { await read(); return waitingRequests(...a); };
const agent = (id) => repositories.agents.getConfig(actor, id);
const said = [{ role: 'user', createdAt: new Date(Date.now() - 60_000).toISOString() }, { role: 'assistant', parts: [] }];
const clear = { clear: true, all: false }, soft = { clear: false, all: false };

test('the whole message is the word; questions, longer texts and a no are not', () => {
  for (const t of ['موافق', 'موافق.', 'مُوافق', 'موافقة', 'أوافق', 'اي موافق', 'موافق لو سمحت', 'Approve', 'allow it', 'Genehmigt']) assert.deepEqual(approveWord(t), clear, t);
  for (const t of ['نعم', 'إي', 'yes', 'OK', 'ja']) assert.deepEqual(approveWord(t), soft, t);
  for (const t of ['موافق على الكل', 'موافق ع الكل', 'approve all']) assert.deepEqual(approveWord(t), { clear: true, all: true }, t);
  for (const t of ['موافق؟', 'مو موافق', 'غير موافق', 'لا', 'not approved', 'موافق بس غير الاسم', 'the page says approve', 'approve the design and send it', '']) assert.equal(approveWord(t), null, t);
});

test('one request changes several agents, names them with old and new, and the word runs it once', async () => {
  const changes = [{ agentId: one.id, expectedVersion: (await agent(one.id)).version, description: 'First' }, { agentId: two.id, expectedVersion: (await agent(two.id)).version, description: 'Second' }];
  const asked = await run('team_agent_update', { draft: { changes } });
  assert.equal(asked.details?.status, 'pending_approval', JSON.stringify(asked));
  const { list: rows, complete } = await approvalChanges('team_agent_update', (await getApprovalDetail(asked.details.approvalId)).params);
  assert.equal(complete, true); assert.equal((await approvalChanges('team_agent_update', { agentId: one.id, draft: { expectedVersion: 1, name: 'x', surprise: 1 } })).complete, false);
  assert.deepEqual(rows.map((r) => [r.agent, r.field, r.to]), [['Synthetic One', 'description', 'First'], ['Synthetic Two', 'description', 'Second']]);
  const waiting = await waitingNow(owner, chat.id, clear, said);
  assert.equal(waiting.length, 1);
  assert.deepEqual(await approveByWord(owner, chat.id, clear, waiting), { approved: 1, note: '' });
  assert.equal((await agent(one.id)).description, 'First'); assert.equal((await agent(two.id)).description, 'Second');
  assert.equal((await approveByWord(owner, chat.id, clear, waiting)).approved, 0, 'never twice');
});

test('one bad change in the list saves none of them', async () => {
  const before = (await agent(one.id)).description;
  await run('team_agent_update', { draft: { changes: [{ agentId: one.id, expectedVersion: (await agent(one.id)).version, description: 'No' }, { agentId: two.id, expectedVersion: 999, description: 'No' }] } });
  await approveByWord(owner, chat.id, clear, await waitingNow(owner, chat.id, clear, said));
  assert.equal((await agent(one.id)).description, before);
});

test('an older request, a choice question, another chat and another person are not answered', async () => {
  const asked = await run('team_agent_update', { agentId: one.id, draft: { expectedVersion: (await agent(one.id)).version, description: 'Later' } });
  const later = (n) => ({ role: 'user', createdAt: new Date(Date.now() + n * 5000).toISOString() });
  assert.equal((await waitingNow(owner, chat.id, soft, [...said, later(1)])).length, 0, 'a yes answers only the last reply');
  assert.equal((await waitingNow(owner, chat.id, clear, [...said, later(1)])).length, 1, 'the word also after a question about it');
  assert.equal((await waitingNow(owner, chat.id, clear, [...said, later(1), later(2), later(3)])).length, 0);
  assert.equal((await waitingNow(owner, chat.id, clear, [said[0], { role: 'assistant', parts: [{ kind: 'tools', calls: [{ name: 'ask_choice' }] }] }])).length, 0);
  assert.equal((await waitingNow(owner, 'other-chat', clear, said)).length, 0); assert.equal((await waitingNow('someone', chat.id, clear, said)).length, 0);
  assert.equal((await getApprovalDetail(asked.details.approvalId)).status, 'pending');
});

test('several requests need "all", the sensitive one is answered on its own, and a plain yes never deletes', async () => {
  const preview = await run('team_admin_read', { action: 'agent_delete_preview', agentId: two.id });
  await run('team_agent_delete', { action: 'delete', agentId: two.id, draft: { expectedPreviewHash: preview.data.previewHash } });
  const waiting = await waitingNow(owner, chat.id, clear, said);
  assert.equal(waiting.length, 2);
  const out = await approveByWord(owner, chat.id, clear, waiting);
  assert.equal(out.approved, 0); assert.match(out.note, /2 requests wait/); assert.ok(await agent(two.id));
  const all = await approveByWord(owner, chat.id, { clear: true, all: true }, waiting);
  assert.equal(all.approved, 1); assert.match(all.note, /team_agent_delete .*on its own/); assert.ok(await agent(two.id), 'all never deletes');
  const left = await waitingNow(owner, chat.id, clear, said); assert.equal(left.length, 1);
  assert.equal((await approveByWord(owner, chat.id, soft, left)).approved, 0, 'a yes is not enough to delete'); assert.ok(await agent(two.id));
  assert.equal((await approveByWord(owner, chat.id, clear, left)).approved, 1);
  assert.equal(!!await agent(two.id).catch(() => null), false, 'the word for the one that waits is');
});

test('a request that just arrived, and two of one kind, are not answered by one word; a yes never runs an unknown tool', async () => {
  const change = async (d) => run('team_agent_update', { agentId: one.id, draft: { expectedVersion: (await agent(one.id)).version, description: d } });
  await change('a'); assert.equal((await waitingRequests(owner, chat.id, clear, said)).length, 0, 'not read yet');
  await change('b'); const two_ = await waitingNow(owner, chat.id, clear, said); assert.equal(two_.length, 2);
  assert.equal((await approveByWord(owner, chat.id, clear, two_)).approved, 0);
  assert.equal((await approveByWord(owner, chat.id, clear, [two_[0]])).approved, 0, 'the other one counts too, even when the word can not mean it');
  assert.equal((await approveByWord(owner, chat.id, soft, [{ ...two_[0], tool_name: 'mcp__other__do_it' }])).approved, 0);
  await q.run("UPDATE tool_approvals SET status = 'denied' WHERE status = 'pending'");
  // The action decides: the same tool that may move a department is sensitive when it deletes one.
  await change('c'); await run('team_department_apply', { action: 'delete', departmentId: 'synthetic', draft: {} });
  const both = await waitingNow(owner, chat.id, clear, said); assert.equal(both.length, 2);
  const all = await approveByWord(owner, chat.id, { clear: true, all: true }, both);
  assert.equal(all.approved, 1); assert.match(all.note, /team_department_apply .*on its own/);
  await q.run("UPDATE tool_approvals SET status = 'denied' WHERE status = 'pending'");
});

test('Always allow: this agent and tool stop asking in the owner chat only, and it can be taken back', async () => {
  const change = async (extra) => run('team_agent_update', { agentId: one.id, draft: { expectedVersion: (await agent(one.id)).version, description: `d${Math.random()}` } }, extra);
  assert.equal((await change()).details?.status, 'pending_approval');
  await allowAlways(lead.id, (await createAgentToolsRegistry(ctx)).listRegistered().find((t) => t.name === 'team_agent_update'), owner);
  const ran = await change(); assert.equal(ran.error, undefined, JSON.stringify(ran)); assert.ok(ran.data.agent);
  assert.notEqual((await change({ taskId: 'task-1' })).data?.agent?.id, one.id, 'not in a task run');
  assert.deepEqual(await alwaysAllowedTools(lead.id), ['team_agent_update']);
  assert.equal(await askAgain(lead.id, 'team_agent_update'), true);
  assert.equal((await change()).details?.status, 'pending_approval');
});

test('what cannot be taken back or opens rights is never "always"', async () => {
  const r = await createAgentToolsRegistry(ctx), tool = (n) => r.listRegistered().find((t) => t.name === n) ?? { name: n };
  for (const n of ['team_access_apply', 'team_mcp_apply', 'team_agent_delete', 'credentials_save', 'memory_forget', 'trading_execute', 'skill_install', 'slack_send', 'run_command_owner', 'mind_reach_apply', 'memory_access_apply']) assert.equal(canAlwaysAllow(tool(n), {}), false, n);
  assert.equal(canAlwaysAllow({ name: 'other_program', mcp: {}, execClass: true }, {}), false);
  assert.equal(canAlwaysAllow({ name: 'mcp__web__write', mcp: {} }, {}), false); assert.equal(canAlwaysAllow(markTrustedBundledTool({ name: 'mcp__genvr-local__world_delete', mcp: {} }), {}), false);
  const app = { name: 'shop_note', extensionId: 'shop', description: 'Note', input_schema: {}, execute: () => 1 };
  assert.equal(canAlwaysAllow({ ...app, name: 'shop_send_mail' }, {}), false); assert.equal(canAlwaysAllow(app, { operation: 'delete_all' }), false); assert.equal(canAlwaysAllow({ ...app, name: 'shopSendMail' }, {}), false); assert.equal(canAlwaysAllow(app, { action: 'wipe' }), false);
  assert.equal(canAlwaysAllow(tool('team_department_apply'), { action: 'deleteAll' }), false); assert.equal(canAlwaysAllow(app, {}), true);
  await allowAlways(lead.id, app, owner); assert.equal(await isAlwaysAllowed(lead.id, app), true);
  assert.equal(await isAlwaysAllowed(lead.id, { ...app, execute: () => 2 }), false, 'a changed app tool asks again'); assert.equal(await isAlwaysAllowed(lead.id, { ...app, extensionId: 'other' }), false);
  await askAgain(lead.id, 'shop_note');
  assert.equal(canAlwaysAllow(tool('team_department_apply'), { action: 'delete' }), false);
  assert.equal(canAlwaysAllow(tool('team_department_apply'), { action: 'move' }), true); assert.equal(canAlwaysAllow(tool('team_agent_update'), {}), true);
});

test('the main agent has every tool of Girru, its apps and GenVR; other agents, programs and the owner\'s choice stay', async () => {
  const mcp = async (server, name) => { const n = `mcp__${server}__${name}`;
    await q.run('INSERT INTO mcp_server_tools (server_id, tool_name, registry_name, input_schema, fingerprint) VALUES (?, ?, ?, ?, ?)', server, name, n, '{}', `fp-${name}`); return n; };
  for (const s of ['genvr-local', 'other']) await q.run("INSERT INTO mcp_servers (id, name, transport) VALUES (?, ?, 'stdio')", s, s);
  const genvr = await mcp('genvr-local', 'studio_action'), other = await mcp('other', 'do_it');
  const available = [{ name: 'planner_add', extensionId: 'content-planner' }, { name: 'team_access_apply' }, { name: 'team_delegate' }, { name: 'edit' }, { name: 'mind_reach_apply' }, { name: 'some_program', execClass: true },
    markTrustedBundledTool({ name: genvr, mcp: {}, execClass: true }), { name: other, mcp: {}, execClass: true }];
  const main = (await loadAgentGrants(lead.id, available)).tools, worker = (await loadAgentGrants(one.id, available)).tools;
  for (const n of ['planner_add', 'team_access_apply', 'team_delegate', genvr]) { assert.ok(main.has(n), n); assert.ok(!worker.has(n), `worker ${n}`); }
  for (const n of ['some_program', other, 'edit', 'mind_reach_apply']) assert.ok(!main.has(n), n);
  await repositories.agents.setPrimary(actor, one.id);
  const was = (await loadAgentGrants(lead.id, available)).tools; for (const n of ['planner_add', genvr]) assert.ok(!was.has(n), `no longer the main agent: ${n}`);
  await repositories.agents.setPrimary(actor, lead.id); assert.ok((await loadAgentGrants(lead.id, available)).tools.has('planner_add'));
  await setAgentGrants(lead.id, { grants: ['read'] }, owner, available);
  assert.deepEqual([...(await loadAgentGrants(lead.id, available)).tools.keys()], ['read'], 'the owner\'s own choice stays');
});
