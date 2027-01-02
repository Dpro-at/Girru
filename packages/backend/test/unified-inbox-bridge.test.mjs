// INBOX-BUILD-01: what the page may send to POST /api/computers/account/people also passes the real route.
// Real gate, route and handler with a stub runtime. Throwaway DB, no server, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ap-inbox-bridge-')));
mkdirSync(join(dir, '.data'));
mkdirSync(join(dir, 'home'));
process.env.HOME = join(dir, 'home');
process.env.AGENT_PLAYER_DATA_DIR = join(dir, '.data');
process.env.AGENT_PLAYER_CONFIG_DIR = join(dir, 'config');
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.AGENT_PLAYER_BACKGROUND = 'off';
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
const quiet = { log: console.log, warn: console.warn };
console.log = () => {}; console.warn = () => {};

const { getDatabase, closeDatabase } = await import('../src/db/database.ts');
const db = getDatabase();
await db.initialize();
for (const [id, role] of [['ib-owner', 'owner'], ['ib-admin', 'admin'], ['ib-user', 'user']]) {
  db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status) VALUES (?, ?, ?, 'x', ?, 'active')`).run(id, `${id}@example.test`, id, role);
}
const { registerAuthGate } = await import('../src/auth/auth-gate.ts');
const { dproAccountRoutes } = await import('../src/api/routes/dpro-account.ts');
const { generateToken } = await import('../src/auth/jwt.ts');
const { default: Fastify } = await import('fastify');
const { allowedComputer } = await import('../../core-ui/src/computer-contract.js');

const calls = [];
let failure = null;
const runtime = {
  people: async (actor, body) => { calls.push({ actor, body }); if (failure) throw failure; return { handled: body.action }; },
  close: async () => {},
};
const app = Fastify();
registerAuthGate(app);
await app.register(dproAccountRoutes, { runtime });
await app.ready();
console.log = quiet.log; console.warn = quiet.warn;
test.after(async () => { await app.close(); closeDatabase(); rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });
test.beforeEach(() => { calls.length = 0; failure = null; });

const PATH = '/api/computers/account/people';
const post = (payload, { who = 'ib-owner', remoteAddress = '127.0.0.1' } = {}) => app.inject({
  method: 'POST', url: PATH, remoteAddress, payload,
  headers: who ? { authorization: `Bearer ${generateToken(who, 1)}` } : {},
});
async function passes(body) {
  calls.length = 0;
  const res = await post(body);
  assert.equal(res.statusCode, 200, `${JSON.stringify(body)}: ${res.body}`);
  assert.deepEqual(res.json(), { handled: body.action });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].body, body, 'the runtime gets the body unchanged');
  assert.equal(calls[0].actor.userId, 'ib-owner');
}

const ORBIT = [
  { action: 'chats' },
  { action: 'main' },
  { action: 'messages', publicId: 'person_1', looking: true },
  { action: 'messages', publicId: 'person_1', before: 12 },
  { action: 'send-message', linkId: 'link_1', text: 'Hello' },
  { action: 'delete-message', publicId: 'person_1', messageId: 'message_1', mine: true, both: false },
  { action: 'clear-chat', publicId: 'person_1', confirmed: true },
  { action: 'choose-main', deviceId: 'device_1', confirmed: true, code: '123456' },
  { action: 'choose-main', deviceId: 'device_1', confirmed: true, password: 'example only' },
  { action: 'allow', taskId: 'task_1', confirmed: true },
  { action: 'decline', linkId: 'link_1', block: true },
];
const INBOX = [
  { action: 'inbox' },
  { action: 'inbox-messages', threadId: 'thread_1', before: 12, looking: true },
  { action: 'inbox-agents', linkId: 'link_1' },
  { action: 'inbox-agents', deviceId: 'device_1' },
  { action: 'inbox-open', linkId: 'link_1', agentId: 'agent_1', asAgentId: 'agent_2' },
  { action: 'inbox-open', deviceId: 'device_1', agentId: 'agent_1', asAgentId: 'agent_2' },
  { action: 'inbox-send', threadId: 'thread_1', text: 'Hello' },
  { action: 'inbox-cancel', threadId: 'thread_1', messageId: 'message_1' },
  { action: 'inbox-delete', threadId: 'thread_1', messageId: 'message_1', mine: true, both: true },
  { action: 'inbox-clear', threadId: 'thread_1', confirmed: true },
  { action: 'inbox-shared', linkId: 'link_1' },
  { action: 'inbox-share-agent', linkId: 'link_1', agentId: 'agent_1', shared: true, confirmed: true },
];

test('Orbit actions pass the page contract and the route', async () => {
  for (const body of ORBIT) {
    assert.equal(allowedComputer('POST', PATH, body), true, `page: ${body.action}`);
    await passes(body);
  }
});

test('Inbox actions and the approval choices reach the runtime unchanged', async () => {
  for (const body of INBOX) await passes(body);
  await passes({ action: 'allow', taskId: 'task_1', confirmed: true, projectId: 'project_1', always: true });
});

test('the route accepts every people field the page contract lists', async () => {
  // Read from the source, so that a field added only on the page side fails here.
  const source = readFileSync(new URL('../../core-ui/src/computer-contract.js', import.meta.url), 'utf8');
  const list = /\bpeople:\s*\[([^\]]*)\]/.exec(source);
  assert.ok(list, 'the people fields are in the page contract');
  const fields = [...list[1].matchAll(/['"]([A-Za-z]+)['"]/g)].map(m => m[1]);
  assert.ok(fields.includes('action') && fields.includes('looking'));
  for (const field of fields) {
    const body = { action: 'probe', ...(field === 'action' ? {} : { [field]: 'x' }) };
    assert.equal(allowedComputer('POST', PATH, body), true, `page: ${field}`);
    await passes(body);
  }
});

test('unrelated fields and bodies that are no object are refused before the runtime', async () => {
  for (const extra of ['unrelated', 'userId', 'accessToken', 'origin', 'selection', 'thread_id']) {
    const body = { action: 'inbox', [extra]: 'x' };
    assert.equal(allowedComputer('POST', PATH, body), false, `page: ${extra}`);
    const res = await post(body);
    assert.equal(res.statusCode, 409, extra);
    assert.deepEqual(res.json(), { code: 'account_input_invalid' });
  }
  const list = await post([{ action: 'inbox' }]);
  assert.equal(list.statusCode, 409);
  assert.deepEqual(list.json(), { code: 'account_input_invalid' });
  assert.equal(calls.length, 0);
});

test('only the signed-in owner on this computer gets through', async () => {
  const body = { action: 'inbox' };
  assert.equal(app.routeAccessTable.find(r => r.method === 'POST' && r.url === PATH)?.access, 'owner');
  assert.equal((await post(body, { who: null })).statusCode, 401);
  assert.equal((await post(body, { who: 'ib-user' })).statusCode, 403);
  assert.equal((await post(body, { who: 'ib-admin' })).statusCode, 403);
  const remote = await post(body, { remoteAddress: '203.0.113.9' });
  assert.equal(remote.statusCode, 403);
  assert.deepEqual(remote.json(), { code: 'account_local_desktop_required' });
  assert.equal(calls.length, 0);
});

test('Inbox errors keep their code, anything else stays private, and answers are not cached', async () => {
  failure = Error('account_inbox_read_only');
  const known = await post({ action: 'inbox-send', threadId: 'system', text: 'Hello' });
  assert.equal(known.statusCode, 409);
  assert.deepEqual(known.json(), { code: 'account_inbox_read_only' });
  assert.equal(known.headers['cache-control'], 'no-store');
  failure = Error('private detail /somewhere');
  const unknown = await post({ action: 'inbox' });
  assert.equal(unknown.statusCode, 409);
  assert.deepEqual(unknown.json(), { code: 'account_operation_refused' });
});
