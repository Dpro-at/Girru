// TEAM-LEAD-01 on a fresh install: the built-in agents (the default Main Agent and the small local helper)
// are not a team, so the main agent keeps its tools; once the owner adds an agent it leads and loses them.
// Throwaway DB/keys; the local model is stubbed (no network).
// Run: node --import tsx --test test/chat-team-lead-fresh.test.mjs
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
const dir = mkdtempSync(join(tmpdir(), 'ap-chat-lead-fresh-'));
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

const bodies = [];
globalThis.fetch = async (url, init = {}) => {
  if (String(url) !== 'http://127.0.0.1:11434/api/chat') throw new Error(`unexpected network call in test: ${url}`);
  bodies.push(JSON.parse(init.body));
  return new Response(JSON.stringify({ message: { content: 'ok' }, done: true }) + '\n', { status: 200 });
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
db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status, email_verified) VALUES ('f-owner', 'f-owner@example.test', 'f-owner', 'x', 'owner', 'active', 1)`).run();
const { ensureSmallAgent } = await backendModule('src/services/small-agent.ts');
await ensureSmallAgent();
// The fresh install's default agent, on a stubbed local model for this test.
db.prepare("UPDATE agents_config SET provider = 'ollama', model = 'qwen-test' WHERE id = 'main-agent'").run();

const tools = await backendModule('src/tools/index.ts');
const grants = await backendModule('src/tools/grants.ts');
const avail = tools.createToolsRegistry({ workspaceDir: dir }).listRegistered();
await grants.setAgentGrants('main-agent', { grants: ['read', 'write', 'edit'] }, 'f-owner', avail);
const { generateToken } = await backendModule('src/auth/jwt.ts');
const { buildServer } = await backendModule('src/api/app.ts');
const { chatRuns } = await backendModule('src/services/chat-runs.ts');
const routes = await backendModule('src/api/routes/chat-conversations.ts');
const R = await backendModule('src/repositories/chat-conversations.ts');
const app = await buildServer({ logger: false });
await app.ready();
const call = (method, url, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${generateToken('f-owner', 1)}` }, ...(payload ? { payload } : {}) });
const rid = () => `run-${randomBytes(6).toString('hex')}`;
const ended = (runId) => new Promise((r) => { const run = chatRuns.get(runId); if (run.status !== 'running') r(); else run.emitter.once('end', r); });
async function turn() {
  const c = await R.createConversation('f-owner', { agentId: 'main-agent' });
  const first = bodies.length, runId = rid();
  const out = await call('POST', `/api/chat/conversations/${c.id}/runs`, { runId, message: 'build the feature' });
  assert.equal(out.statusCode, 202, out.body);
  await ended(runId);
  return { offered: offeredNames(bodies[first]), system: bodies[first].messages.filter(m => m.role === 'system').map(m => m.content).join('\n') };
}

test('a fresh install has only built-in agents: the main agent keeps its tools', async () => {
  const ids = db.prepare('SELECT id FROM agents_config ORDER BY id').all().map(r => r.id);
  assert.deepEqual(ids, ['main-agent', 'small-local-agent'], 'what a fresh install creates');
  assert.equal(await routes.leadsTeam('main-agent'), false);
  const { offered, system } = await turn();
  assert.ok(offered.includes('write') && offered.includes('edit'));
  assert.doesNotMatch(system, /You lead the team/);
});

test('after the owner adds an agent the main agent leads: it keeps its file tools, lead note', async () => {
  const made = await call('POST', '/api/agents', { name: 'Hayden', provider: 'ollama', model: 'qwen-test' });
  assert.equal(made.statusCode, 201, made.body);
  assert.equal(await routes.leadsTeam('main-agent'), true);
  const { offered, system } = await turn();
  assert.ok(offered.includes('read'));
  assert.ok(offered.includes('write') && offered.includes('edit'));
  assert.match(system, /You lead the team/);
});

test.after(async () => { await app.close(); });
