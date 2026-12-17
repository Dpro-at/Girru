// CP15 (MCP): POST /api/commands/run — the same command rules for agents connected by MCP. Throwaway DB, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ap-cmd-')));
mkdirSync(join(dir, '.data'), { recursive: true });
const project = join(dir, 'project'); mkdirSync(project);
process.env.AGENT_PLAYER_DATA_DIR = join(dir, '.data');
process.env.HOME = join(dir, 'home'); mkdirSync(process.env.HOME);
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
const quiet = { log: console.log, warn: console.warn };
console.log = () => {}; console.warn = () => {};

const { getDatabase, closeDatabase } = await import('../src/db/database.ts');
const db = getDatabase();
await db.initialize();
const addUser = (id, role) => db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status) VALUES (?, ?, ?, 'x', ?, 'active')`).run(id, `${id}@example.test`, id, role);
addUser('cr-owner', 'owner');
addUser('cr-user', 'user');
const { createProject } = await import('../src/repositories/chat-conversations.ts');
const p = await createProject('cr-owner', { name: 'Demo', folder: project });
const { registerAuthGate } = await import('../src/auth/auth-gate.ts');
const { agentCommandRunRoutes, agentCommandsRoutes, mindReachRoutes } = await import('../src/api/routes/ui-footer.ts');
const { generateToken } = await import('../src/auth/jwt.ts');
const { default: Fastify } = await import('fastify');
const app = Fastify();
registerAuthGate(app);
await app.register(agentCommandsRoutes);
await app.register(agentCommandRunRoutes);
await app.register(mindReachRoutes);
await app.ready();
console.log = quiet.log; console.warn = quiet.warn;
test.after(async () => { await app.close(); closeDatabase(); rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });
const call = (who, payload, url = '/api/commands/run', method = 'POST') => app.inject({ method, url, headers: who ? { authorization: `Bearer ${generateToken(who, 1)}` } : {}, payload });

test('CP15 MCP: off until the owner turns it on; owner only; known commands run, others wait for Run in Approvals', async () => {
  assert.equal((await call(null, { projectId: p.id, command: 'pwd' })).statusCode, 401);
  assert.equal((await call('cr-user', { projectId: p.id, command: 'pwd' })).statusCode, 403);
  assert.equal((await call('cr-owner', { projectId: p.id, command: 'pwd', cwd: '/' })).statusCode, 400);
  assert.equal((await call('cr-owner', { projectId: 'missing', command: 'pwd' })).statusCode, 404);
  assert.equal((await call('cr-owner', { projectId: p.id, command: 'pwd' })).json().code, 'agent_commands_off');
  assert.equal((await call('cr-owner', { on: true }, '/api/me/agent-commands', 'PUT')).statusCode, 200);
  const ran = (await call('cr-owner', { projectId: p.id, command: 'node --version' })).json();
  assert.equal(ran.ran, true); assert.match(ran.output, /v\d+\./);
  const waits = (await call('cr-owner', { projectId: p.id, command: 'rm -rf build' })).json();
  assert.equal(waits.code, 'waiting_for_run'); assert.equal(typeof waits.approvalId, 'string');
  const row = db.prepare('SELECT status, tool_name FROM tool_approvals WHERE id = ?').get(waits.approvalId);
  assert.deepEqual({ ...row }, { status: 'pending', tool_name: 'run_command_owner' });
  // The owner's Run in Approvals runs it in the same project folder.
  const { writeFileSync, existsSync } = await import('node:fs');
  writeFileSync(join(project, 'version'), "require('node:fs').writeFileSync('unexpected.txt', 'executed')");
  const script = (await call('cr-owner', { projectId: p.id, command: 'node version' })).json();
  assert.equal(script.code, 'waiting_for_run', 'a project script is not a version probe');
  assert.equal(existsSync(join(project, 'unexpected.txt')), false, 'no side effects before owner approval');
  writeFileSync(join(project, 'note.txt'), 'x');
  const asked = (await call('cr-owner', { projectId: p.id, command: `node -e "require('node:fs').unlinkSync('note.txt')"` })).json();
  const { approveAndRun } = await import('../src/tools/approvals.ts');
  const hash = db.prepare('SELECT params_hash FROM tool_approvals WHERE id = ?').get(asked.approvalId).params_hash;
  const done = await approveAndRun(asked.approvalId, 'cr-owner', hash);
  assert.equal(done.result.error, undefined, JSON.stringify(done.result));
  assert.equal(existsSync(join(project, 'note.txt')), false);
});

test('a command that cannot run never shows a Run card: commands off, or longer than the limit', async () => {
  db.prepare(`INSERT INTO agents_config (id, name, provider, model, is_primary) VALUES ('cr-agent', 'Main', 'ollama', 'qwen-test', 1)`).run();
  assert.equal((await call('cr-owner', { on: true }, '/api/me/agent-commands', 'PUT')).statusCode, 200);
  const { createToolsRegistry } = await import('../src/tools/index.ts');
  const grants = await import('../src/tools/grants.ts');
  await grants.setAgentGrants('cr-agent', { grants: ['run_command', 'run_command_owner'] }, 'cr-owner', createToolsRegistry({ workspaceDir: project }).listRegistered());
  const registry = createToolsRegistry({ userId: 'cr-owner', accessOwnerId: 'cr-owner', agentId: 'cr-agent', workspaceDir: project, fileReadRoot: project });
  const rows = () => db.prepare("SELECT COUNT(*) AS n FROM tool_approvals WHERE tool_name = 'run_command_owner'").get().n;
  const before = rows();
  const long = await registry.execute('run_command_owner', { command: `echo ${'x'.repeat(8100)}` });
  assert.equal(long.error, 'command_too_long', JSON.stringify(long));
  assert.match(long.content[0].text, /at most 8000/);
  assert.equal(rows(), before, 'no card for a command that is too long');
  assert.equal((await call('cr-owner', { on: false }, '/api/me/agent-commands', 'PUT')).statusCode, 200);
  const off = await registry.execute('run_command_owner', { command: 'rm -rf build' });
  assert.equal(off.error, 'agent_commands_off', JSON.stringify(off));
  assert.equal(rows(), before, 'no card while commands are off');
  assert.equal((await call('cr-owner', { on: true }, '/api/me/agent-commands', 'PUT')).statusCode, 200);
  const asks = await registry.execute('run_command_owner', { command: 'rm -rf build' });
  assert.equal(asks.details?.status, 'pending_approval', JSON.stringify(asks));
  assert.equal(rows(), before + 1, 'a command that can run still waits for the owner');
});

test('R40: What Mind can reach — everyone signed in reads it, only the owner changes it, only the three levels', async () => {
  assert.equal((await call(null, undefined, '/api/me/mind-reach', 'GET')).statusCode, 401);
  const seen = (await call('cr-user', undefined, '/api/me/mind-reach', 'GET')).json();
  assert.equal(seen.canChange, false); assert.ok(['projects', 'read', 'change'].includes(seen.level));
  assert.deepEqual(seen.projects, []); assert.equal(seen.mac, 'not-needed');
  assert.equal((await call('cr-user', { level: 'change' }, '/api/me/mind-reach', 'PUT')).statusCode, 403);
  assert.equal((await call('cr-owner', { level: 'all' }, '/api/me/mind-reach', 'PUT')).statusCode, 400);
  assert.equal((await call('cr-owner', { level: 'read', extra: 1 }, '/api/me/mind-reach', 'PUT')).statusCode, 400);
  const fromApp = await app.inject({ method: 'PUT', url: '/api/me/mind-reach', headers: { authorization: `Bearer ${generateToken('cr-owner', 1)}`, 'x-girru-memory-reader': 'coding-app' }, payload: { level: 'change' } });
  assert.equal(fromApp.statusCode, 403);
  assert.equal((await call('cr-owner', { level: 'change' }, '/api/me/mind-reach', 'PUT')).json().level, 'change');
  const owner = (await call('cr-owner', undefined, '/api/me/mind-reach', 'GET')).json();
  assert.equal(owner.level, 'change'); assert.equal(owner.canChange, true); assert.deepEqual(owner.projects, ['Demo']);
});
