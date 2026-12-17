// TEAM-CONTROL-01: the main agent sees and manages the team through owner-approved calls
// that reuse the owner pages' services. Throwaway database; no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'girru-team-control-'));
process.env.HOME = root; process.env.AGENT_PLAYER_DATA_DIR = root; process.env.DATABASE_PATH = path.join(root, 'test.db'); process.env.AGENT_PLAYER_DB = 'sqlite';
process.env.ENCRYPTION_KEY ||= (await import('node:crypto')).randomBytes(32).toString('hex'); process.env.MASTER_ENCRYPTION_KEY ||= (await import('node:crypto')).randomBytes(32).toString('base64'); // throwaway, test only (keys fail closed since QSL-01 Q0)
const fetchBefore = globalThis.fetch; globalThis.fetch = async () => { throw Error('External network forbidden in team control test'); };
const { getDatabase, closeDatabase } = await import('../src/db/database.ts'); const db = getDatabase({ path: process.env.DATABASE_PATH }); await db.initialize();
const { getCredentialStorage } = await import('../src/credentials/storage.ts'); await getCredentialStorage().initialize();
const { q } = await import('../src/repositories/sql-steps.ts');
const owner = 'control-owner';
await q.run("INSERT INTO users(id,email,username,password_hash,role,status) VALUES(?,?,?,'synthetic','owner','active')", owner, 'control@example.invalid', 'Control');
const { repositories } = await import('../src/repositories/index.ts'); const { userActor } = await import('../src/repositories/actor.ts'); const actor = userActor({ id: owner, role: 'owner' });
const lead = await repositories.agents.createConfig(actor, { name: 'Synthetic Lead', role: 'main' }); await repositories.agents.setPrimary(actor, lead.id);
const worker = await repositories.agents.createConfig(actor, { name: 'Synthetic Builder', role: 'specialist', department: 'Development' });
const helper = await repositories.agents.createConfig(actor, { name: 'Synthetic Tester', role: 'specialist', department: 'Development' });
const { createConversation } = await import('../src/repositories/chat-conversations.ts'); const chat = await createConversation(owner, { title: 'Synthetic control', agentId: lead.id });
const { createAgentToolsRegistry } = await import('../src/tools/index.ts'); const { setAgentGrants } = await import('../src/tools/grants.ts');
const scope = { workspaceDir: root, userId: owner, agentId: lead.id, sessionId: chat.id, chatPlan: true };
let registry = await createAgentToolsRegistry(scope);
const names = ['team_admin_read', 'team_access_apply', 'team_mcp_apply', 'team_department_apply', 'team_agent_delete', 'team_agent_update', 'mind_reach_apply', 'memory_scopes', 'memory_access_apply'];
await setAgentGrants(lead.id, { grants: names }, owner, registry.listRegistered()); registry = await createAgentToolsRegistry(scope);
const lead_id = () => lead.id;
const { getApprovalDetail, approveAndRun } = await import('../src/tools/approvals.ts');
const read = async (params) => { const out = await registry.execute('team_admin_read', params); assert.equal(out.error, undefined, JSON.stringify(out)); return out.data; };
async function change(name, params) {
  const pending = await registry.execute(name, params);
  assert.equal(pending.details?.status, 'pending_approval', JSON.stringify(pending));
  const detail = await getApprovalDetail(pending.details.approvalId);
  return (await approveAndRun(detail.id, owner, detail.paramsHash)).result;
}

test('team_view shows every agent with specialties, skills, tools, memory access and modes', async () => {
  const view = await read({ action: 'team_view' });
  const row = view.agents.find((a) => a.id === worker.id);
  assert.ok(row, 'worker listed');
  for (const key of ['specialties', 'skills', 'tools', 'memory', 'modes', 'reportsTo']) assert.ok(key in row, key);
  assert.equal(row.department.toLowerCase(), 'development');
  assert.ok(Array.isArray(row.tools.mcp));
  const profile = await read({ action: 'agent_profile', agentId: worker.id });
  assert.equal(profile.agent.id, worker.id); assert.equal(typeof profile.grants.version, 'number'); assert.ok(profile.permissions);
});

test('grants: approval required, added with the page rules, never team-admin tools, never self or primary', async () => {
  let profile = await read({ action: 'agent_profile', agentId: worker.id }); // the first read fills in the default tools, as the page does
  const before = Number((await q.one('SELECT COUNT(*) n FROM agent_tool_grants WHERE agent_id=?', worker.id)).n);
  const grantable = (await read({ action: 'grantable_tools' })).tools.map((t) => t.name);
  assert.ok(!grantable.includes('team_access_apply'));
  const have = new Set(profile.grants.tools.map((g) => g.tool));
  const tool = grantable.find((n) => !have.has(n));
  const pending = await registry.execute('team_access_apply', { action: 'grants', agentId: worker.id, draft: { add: [tool], expectedVersion: profile.grants.version } });
  assert.equal(pending.details?.status, 'pending_approval');
  assert.equal(Number((await q.one('SELECT COUNT(*) n FROM agent_tool_grants WHERE agent_id=?', worker.id)).n), before, 'nothing before approval');
  profile = await read({ action: 'agent_profile', agentId: worker.id });
  const out = await change('team_access_apply', { action: 'grants', agentId: worker.id, draft: { add: [tool], expectedVersion: profile.grants.version } });
  assert.equal(out.error, undefined, JSON.stringify(out));
  assert.ok((await read({ action: 'agent_profile', agentId: worker.id })).grants.tools.some((g) => g.tool === tool));
  const admin = await change('team_access_apply', { action: 'grants', agentId: helper.id, draft: { add: ['team_agent_delete'], expectedVersion: 0 } });
  assert.match(admin.error, /^not_allowed_tool/);
  const self = await change('team_access_apply', { action: 'grants', agentId: lead.id, draft: { add: [tool], expectedVersion: 1 } });
  assert.match(self.error, /^not_allowed_target/);
  const stale = await change('team_access_apply', { action: 'grants', agentId: worker.id, draft: { remove: [tool], expectedVersion: -5 } });
  assert.equal(stale.error, 'version_conflict');
});

test('permissions: full replacement through the permissions service, risky allow needs confirmRisky', async () => {
  const current = (await read({ action: 'agent_profile', agentId: worker.id })).permissions;
  const base = { memoryRead: current.memoryRead, memoryWrite: current.memoryWrite, sharedMemory: true, modes: current.modes, expectedVersion: current.version };
  const ok = await change('team_access_apply', { action: 'permissions', agentId: worker.id, draft: base });
  assert.equal(ok.error, undefined, JSON.stringify(ok)); assert.equal(ok.data.permissions.sharedMemory, true);
  const risky = await change('team_access_apply', { action: 'permissions', agentId: worker.id, draft: { ...base, modes: { ...current.modes, money: 'allow' }, expectedVersion: ok.data.permissions.version } });
  assert.match(risky.error, /^risky_not_confirmed/);
});

test('departments: create and move agents with who they report to', async () => {
  const created = await change('team_department_apply', { action: 'create', draft: { name: 'Quality' } });
  assert.equal(created.error, undefined, JSON.stringify(created));
  const moved = await change('team_department_apply', { action: 'move', draft: { agentIds: [helper.id], department: 'Quality', reportsTo: worker.id } });
  assert.equal(moved.error, undefined, JSON.stringify(moved));
  const row = await repositories.agents.getConfig(actor, helper.id);
  assert.equal(row.department.toLowerCase(), 'quality'); assert.equal(row.reports_to, worker.id);
  const self = await change('team_department_apply', { action: 'move', draft: { agentIds: [lead.id], department: 'Quality' } });
  assert.match(self.error, /^not_allowed_target/);
  const deps = (await read({ action: 'departments' })).departments;
  assert.ok(deps.some((d) => d.name.toLowerCase() === 'quality'));
  const quality = deps.find((d) => d.name.toLowerCase() === 'quality');
  const asLead = await change('team_department_apply', { action: 'update', id: quality.id, draft: { version: quality.version, leadAgentId: lead_id() } });
  assert.match(asLead.error, /^not_allowed_target/);
  await repositories.agents.updateConfig(actor, lead_id(), { department: 'Quality', expectedVersion: (await repositories.agents.getConfig(actor, lead_id())).version });
  const merge = await change('team_department_apply', { action: 'merge', id: (await read({ action: 'departments' })).departments.find((d) => d.name.toLowerCase() === 'quality').id, draft: { into: 'x' } });
  assert.match(merge.error, /^not_allowed_target/);
  const q2 = (await read({ action: 'departments' })).departments.find((d) => d.name.toLowerCase() === 'quality');
  const rename = await change('team_department_apply', { action: 'update', id: q2.id, draft: { version: q2.version, name: 'Quality Two' } });
  assert.match(rename.error, /^not_allowed_target/, 'a rename moves the main agent too');
  // A member linked by name only (not by id yet) is still protected.
  await q.run('UPDATE agents_config SET department_id = NULL WHERE id = ?', lead.id);
  const byName = await change('team_department_apply', { action: 'merge', id: q2.id, draft: { into: 'x' } });
  assert.match(byName.error, /^not_allowed_target/);
});

test('mcp: lists found servers without secret values; enable needs the exact launch line', async () => {
  const found = await read({ action: 'mcp_found' });
  assert.ok(Array.isArray(found.found));
  assert.deepEqual((await read({ action: 'mcp_servers' })).servers.filter((s) => s.secretValues), []);
  const missing = await change('team_mcp_apply', { action: 'enable', id: 'no-such-server', draft: { launch: 'x', launchHash: 'y' } });
  assert.equal(missing.error, 'not_found');
});

test('delete: preview first, a stale preview is refused, then the agent is gone', async () => {
  const preview = await read({ action: 'agent_delete_preview', agentId: helper.id });
  assert.equal(preview.irreversible, true); assert.equal(typeof preview.previewHash, 'string');
  const wrong = await change('team_agent_delete', { action: 'delete', agentId: helper.id, draft: { expectedPreviewHash: '0'.repeat(64) } });
  assert.match(wrong.error, /^preview_changed/);
  assert.ok(await repositories.agents.getConfig(actor, helper.id));
  const done = await change('team_agent_delete', { action: 'delete', agentId: helper.id, draft: { expectedPreviewHash: preview.previewHash } });
  assert.equal(done.error, undefined, JSON.stringify(done));
  assert.equal(await repositories.agents.getConfig(actor, helper.id), null);
  const primary = await change('team_agent_delete', { action: 'delete', agentId: lead.id, draft: { expectedPreviewHash: 'x' } });
  assert.match(primary.error, /^not_allowed_target/);
});

test.after(async () => { globalThis.fetch = fetchBefore; closeDatabase(); fs.rmSync(root, { recursive: true, force: true }); });

test('launch lines and addresses never show secret parts to the model', async () => {
  const { redactLaunch } = await import('../src/tools/tasks/team-control.ts');
  assert.equal(redactLaunch('npx -y server --token abc123 --port 80'), 'npx -y server --token hidden --port 80');
  assert.equal(redactLaunch('node s.js API_KEY=xyz MODE=fast'), 'node s.js API_KEY=hidden MODE=fast');
  assert.equal(redactLaunch('https://user:pass@mcp.example.invalid/sse?key=s3cr3t&x=1'), 'https://hidden@mcp.example.invalid/sse?key=hidden&x=hidden');
  assert.equal(redactLaunch('run ghp_abcdefghijklmnop1234'), 'run hidden');
  assert.equal(redactLaunch(null), null);
  assert.equal(redactLaunch('aVeryLongProgramNameThatLooksLikeATokenToo1234567 --x', true), 'aVeryLongProgramNameThatLooksLikeATokenToo1234567 --x', 'a launch line shows its program');
  assert.equal(redactLaunch('aVeryLongProgramNameThatLooksLikeATokenToo1234567 failed'), 'hidden failed', 'errors get no exception');
  assert.equal(redactLaunch('ghp_abcdefghijklmnop1234 run', true), 'hidden run', 'a known token prefix is hidden even first');
  assert.equal(redactLaunch('API_KEY=xyz node s.js', true), 'API_KEY=hidden node s.js');
});

test('a launch line with hidden parts is turned on only by the owner, on the MCP page', async () => {
  const { createServer } = await import('../src/mcp-client/index.ts');
  const before = process.env.AGENT_EXEC_TOOLS; process.env.AGENT_EXEC_TOOLS = 'true'; // only to store the row; nothing is started
  const server = await createServer({ name: 'synthetic-secret', transport: 'stdio', command: 'node', args: ['server.js', '--token', 'not-a-real-token'] }, owner);
  const view = (await read({ action: 'mcp_server', id: server.id })).server;
  assert.equal(view.launch, 'node server.js --token hidden');
  const out = await change('team_mcp_apply', { action: 'enable', id: server.id, draft: { launch: view.launch, launchHash: view.launchHash } });
  assert.match(out.error, /^owner_page_required/);
  if (before === undefined) delete process.env.AGENT_EXEC_TOOLS; else process.env.AGENT_EXEC_TOOLS = before;
});

test('a new chat with no saved agent (the default, primary agent) still gets the team tools', async () => {
  const plain = await createConversation(owner, { title: 'Default agent chat' });
  const row = await q.one('SELECT agent_id FROM chat_sessions WHERE id=?', plain.id);
  if (row.agent_id !== null) await q.run('UPDATE chat_sessions SET agent_id=NULL WHERE id=?', plain.id);
  const reg = await createAgentToolsRegistry({ ...scope, sessionId: plain.id });
  assert.ok(reg.getAll().some((t) => t.name === 'team_admin_read'), 'listed for the main agent');
  const out = await reg.execute('team_admin_read', { action: 'team_view' });
  assert.equal(out.error, undefined, JSON.stringify(out));
  // Another agent in the same chat is not the main agent.
  const other = await createAgentToolsRegistry({ ...scope, sessionId: plain.id, agentId: worker.id });
  assert.ok(!other.getAll().some((t) => t.name === 'team_admin_read'));
});

test('R40: Mind asks to change what it can reach; nothing changes until the owner allows it', async () => {
  const { mindReach } = await import('../src/tools/core/mind-reach.ts');
  const before = (await read({ action: 'mind_reach' })).level;
  const want = before === 'change' ? 'projects' : 'change';
  const pending = await registry.execute('mind_reach_apply', { action: 'set', draft: { level: want } });
  assert.equal(pending.details?.status, 'pending_approval', JSON.stringify(pending));
  assert.equal(await mindReach(owner), before, 'nothing before approval');
  const out = await change('mind_reach_apply', { action: 'set', draft: { level: want } });
  assert.equal(out.error, undefined, JSON.stringify(out));
  assert.equal(await mindReach(owner), want);
  assert.equal((await read({ action: 'mind_reach' })).level, want);
  const bad = await change('mind_reach_apply', { action: 'set', draft: { level: 'everything' } });
  assert.equal(bad.error, 'invalid_input');
  assert.equal(await mindReach(owner), want);
  // Another agent never gets it.
  const other = await createAgentToolsRegistry({ ...scope, agentId: worker.id });
  const refused = await other.execute('mind_reach_apply', { action: 'set', draft: { level: 'read' } });
  assert.ok(refused.error, JSON.stringify(refused));
  assert.equal(await mindReach(owner), want);
  const logged = await q.one("SELECT COUNT(*) n FROM audit_logs WHERE action='mind_reach.set'");
  assert.ok(Number(logged.n) >= 1);
});

test('the owner tells Mind "let agent X reach this project memory": a card in Approvals, applied only after Allow, even with settings on allow', async () => {
  const perms = await import('../src/tools/agent-permissions.ts');
  const cur = await perms.getAgentPermissionsView(lead.id);
  const modes = { ...cur.modes, settings: 'allow' };
  await perms.setAgentPermissions(lead.id, { memoryRead: cur.memoryRead, memoryWrite: cur.memoryWrite, sharedMemory: cur.sharedMemory, modes }, cur.version, owner);
  await q.run("INSERT INTO chat_projects (id, user_id, name, slug) VALUES ('p-reach', ?, 'Reach', 'reach') ON CONFLICT(id) DO NOTHING", owner);
  const { previewAccessChanges } = await import('../src/memory/scopes/access.ts');
  const changes = [{ op: 'set_rule', scope: 'project:p-reach', agentId: worker.id, drawerKind: 'project', read: 'allow', write: 'deny' }];
  const preview = await previewAccessChanges(owner, changes, 'test');
  const pending = await registry.execute('memory_access_apply', { changes, preview_hash: preview.previewHash });
  assert.equal(pending.details?.status, 'pending_approval', JSON.stringify(pending));
  const { effectiveAccess } = await import('../src/memory/scopes/access.ts');
  const before = JSON.stringify(await effectiveAccess(owner, worker.id, 'p-reach'));
  const out = await change('memory_access_apply', { changes, preview_hash: preview.previewHash });
  assert.equal(out.error, undefined, JSON.stringify(out));
  const after = await effectiveAccess(owner, worker.id, 'p-reach');
  assert.notEqual(JSON.stringify(after), before, 'the agent page (same effective view) shows the new level after Allow');
  const logged = await q.one("SELECT COUNT(*) n FROM audit_logs WHERE action='memory_access.apply'");
  assert.ok(Number(logged.n) >= 1);
});
