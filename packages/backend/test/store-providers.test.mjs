// PROVIDER-INTEGRATION-KIT-01: model providers from the Store, end to end in the backend.
// The company is a mock on 127.0.0.1; the Store list is signed with a throwaway key; throwaway data and Vault.
// Run: node --import tsx --test test/store-providers.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync, crc32 } from 'node:zlib';
import { GOOD_KEY, startMock } from './fixtures/provider-mock.mjs';

const backendDir = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'ap-store-providers-'));
mkdirSync(join(dir, '.data', 'multi-agent'), { recursive: true });
process.chdir(dir);
Object.assign(process.env, { HOME: dir, AGENT_PLAYER_CONFIG_DIR: join(dir, 'cli-config'), AGENT_PLAYER_DATA_DIR: join(dir, '.data'), DATABASE_PATH: join(dir, '.data', 'agent-player.db'),
  JWT_SECRET: randomBytes(64).toString('hex'), ENCRYPTION_KEY: randomBytes(32).toString('hex'), NODE_ENV: 'test', OLLAMA_URL: 'http://127.0.0.1:9', LMSTUDIO_API_URL: 'http://127.0.0.1:9/v1' });
delete process.env.GIRRU_STORE_REPO; delete process.env.GIRRU_STORE_URL;
const logged = [];
for (const k of ['log', 'info', 'warn', 'error']) console[k] = (...a) => { logged.push(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')); };

const load = (p) => import(join(backendDir, 'src', p));
const M = await load('llm/store-providers/manifest.ts');
const C = await load('llm/store-providers/client.ts');
const L = await load('services/provider-list.ts');
const Sig = await load('security/qsl/provider-list-signature.ts');
const { generateCompositeKeyPair, encodeCompositePublicKey } = await load('security/qsl/index.ts');
const { pinnedFetch } = await load('services/net/pinned-request.ts');
const { getDatabase, closeDatabase } = await load('db/database.ts');
const db = getDatabase(); await db.initialize();
db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status) VALUES (?, ?, ?, 'x', ?, 'active')`).run('sp-owner', 'sp-owner@example.test', 'sp-owner', 'owner');
db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status) VALUES (?, ?, ?, 'x', ?, 'active')`).run('sp-user', 'sp-user@example.test', 'sp-user', 'user');
const S = await load('vault/store.ts');
S.setVaultKdfForTests({ memoryKiB: 19456, passes: 2, lanes: 1 });
const P = await load('services/store-providers.ts');
const { loadModelCatalogue, canonicalModelSelection } = await load('services/model-catalogue.ts');

const mock = await startMock();
/** One valid still PNG of the given size. */
function png(px) {
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]); const out = Buffer.alloc(body.length + 8); out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4); return out; };
  const head = Buffer.alloc(13); head.writeUInt32BE(px, 0); head.writeUInt32BE(px, 4); head[8] = 8;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.alloc(px * (px + 1)))), chunk('IEND', Buffer.alloc(0))]);
}
const logos = { 'logo.png': png(512), 'logo-small.png': png(96) };
const sum = (b) => createHash('sha256').update(b).digest('hex');
const link = (p) => `https://router-sample.net/${p}`;
const manifest = {
  schemaVersion: 1, kind: 'provider', id: 'sample-router', name: 'Sample Router', summary: 'Sample entry: one key, many chat models, made up.', maker: 'Sample Company', version: '1.0.0', updated: '2026-12-23',
  website: 'https://router-sample.net', docsUrl: link('docs'), supportUrl: link('support'),
  api: { protocol: 'openai-chat-completions', baseUrl: 'https://api.router-sample.net/v1', auth: { type: 'bearer', keyPageUrl: link('keys') } },
  models: { source: 'api' }, capabilities: { streaming: true, tools: true, imageInput: false, reasoning: true },
  privacy: { policyUrl: link('privacy'), termsUrl: link('terms'), regions: ['EU', 'US'], trainsOnUserData: 'no', retentionDays: 30, forwardsToOthers: true, subprocessorsUrl: link('sub') },
  pricing: { model: 'usage', billedBy: 'provider', url: link('pricing') }, test: { model: 'example/small-chat' },
};
const pair = generateCompositeKeyPair('ED25519+MLDSA65'), other = generateCompositeKeyPair('ED25519+MLDSA65');
const keys = [{ keyId: 'test-1', publicKey: encodeCompositePublicKey(pair.publicKey) }];
let seq = 0;
const listOf = (...ms) => JSON.stringify({ schema: 1, providers: ms.map((m) => ({ manifest: m, logos: { 'logo.png': sum(logos['logo.png']), 'logo-small.png': sum(logos['logo-small.png']) } })) });
const signed = (listText, key = pair, over = {}) => Sig.signProviderList(key.privateKey, { keyId: 'test-1', seq: ++seq, issued: new Date(), validDays: 30, listText, ...over });
const github = { files: {}, down: false, asked: [] };
const answer = async (url) => {
  const name = String(url).split('/girru-store/main/')[1]; github.asked.push(name);
  if (github.down) throw new Error('offline');
  const f = github.files[name];
  return f === undefined ? new Response('', { status: 404 }) : new Response(f, { status: 200 });
};
function publish(...ms) { const t = listOf(...ms); github.files = { 'providers.json': t, 'providers.sig.json': signed(t), 'providers/sample-router/logo.png': logos['logo.png'], 'providers/sample-router/logo-small.png': logos['logo-small.png'] }; }
const readNew = async (...ms) => { publish(...ms); await L.providerList({ fresh: true }); };
L.setProviderListForTests({ keys, fetch: answer });
C.setProviderTransportForTests((host) => { assert.equal(host, 'api.router-sample.net'); return mock.fetchFor(manifest); });

const { registerAuthGate } = await load('auth/auth-gate.ts');
const { providerRoutes } = await load('api/routes/providers.ts');
const { vaultRoutes } = await load('api/routes/vault.ts');
const { generateToken } = await load('auth/jwt.ts');
const { default: Fastify } = await import('fastify');
const app = Fastify(); registerAuthGate(app); await app.register(providerRoutes); await app.register(vaultRoutes); await app.ready();
const call = async (method, url, payload, who = 'sp-owner') => { const r = await app.inject({ method, url, remoteAddress: '127.0.0.1', headers: who ? { authorization: `Bearer ${generateToken(who, 1)}` } : {}, payload }); return { status: r.statusCode, body: r.headers['content-type']?.includes('json') ? r.json() : r.rawPayload }; };
const one = async () => (await call('GET', '/api/providers')).body.providers.find((p) => p.id === 'sample-router');
const act = (body) => call('PUT', '/api/providers/sample-router', body);
test.after(async () => { S.lock(); await app.close(); await mock.close(); closeDatabase(); process.chdir(backendDir); rmSync(dir, { recursive: true, force: true }); });
test.beforeEach(() => { mock.mode = 'ok'; mock.requests.length = 0; });

test('a manifest: a good one passes; a private address, a known name or address and unknown fields do not', () => {
  assert.deepEqual(M.manifestProblems(manifest), []);
  const bad = (over, re) => assert.match(M.manifestProblems({ ...manifest, ...over }).join('\n'), re);
  for (const host of ['api.openai.com.', 'openrouter.ai.']) bad({ api: { ...manifest.api, baseUrl: `https://${host}/v1` } }, /end the host name with a dot/);
  for (const c of ['\u001b[2J', '\n', '\u200b', '\u200f', '\u202e', '\u2066']) bad({ name: `Acme${c}Router` }, /name: has invisible characters/);
  const api = (baseUrl) => ({ api: { ...manifest.api, baseUrl } });
  for (const u of ['https://127.0.0.1/v1', 'https://router.internal/v1', 'https://localhost/v1', 'https://api.router.example/v1']) bad(api(u), /public host/);
  for (const u of ['http://api.router-sample.net/v1', 'https://api.router-sample.net:8443/v1', 'https://user@api.router-sample.net/v1']) bad(api(u), /format/);
  bad(api('https://api.router-sample.net/v1/chat/completions'), /leave out/);
  bad(api('https://api.router-sample.net/a/../v1'), /plain form/);
  bad(api('https://api.openai.com/v1'), /belongs to openai/);
  bad(api('https://openrouter.ai/api/v1'), /belongs to openrouter/);
  for (const id of ['claude', 'anthropic', 'google', 'ollama', 'local', 'provider', 'subscription', 'codex', 'gemini']) bad({ id }, /already used/);
  bad({ id: 'groq' }, /must use api\.groq\.com/);
  bad({ run: 'x' }, /unknown field/);
  bad({ __proto__: null, id: '../x' }, /format/);
  bad({ capabilities: { ...manifest.capabilities, streaming: false } }, /must be true/);
});

test('the list: only a valid signature counts, an older list is refused, the kept copy is checked again', async () => {
  const reads = async () => { const r = await L.providerList({ fresh: true }); return [r.providers.length, r.fresh]; };
  github.files = {}; assert.deepEqual(await reads(), [0, true], 'nothing published yet is not an error');
  const t = listOf(manifest);
  github.files = { 'providers.json': t }; assert.deepEqual(await reads(), [0, false], 'no signature');
  github.files = { 'providers.json': t, 'providers.sig.json': signed(t, other) }; assert.deepEqual(await reads(), [0, false], 'another key');
  const first = signed(t);
  github.files = { 'providers.json': `${t} `, 'providers.sig.json': first }; assert.deepEqual(await reads(), [0, false], 'changed after signing');
  github.files = { 'providers.json': t, 'providers.sig.json': signed(t, pair, { issued: new Date(Date.now() - 40 * 86_400_000) }) }; assert.deepEqual(await reads(), [0, false], 'expired');
  await readNew(manifest, { ...manifest, id: 'claude' });
  assert.deepEqual((await L.providerList()).providers.map((p) => p.manifest.id), ['sample-router'], 'a bad entry is left out, the good one stays');
  github.files = { 'providers.json': t, 'providers.sig.json': first }; assert.deepEqual(await reads(), [1, false], 'an older statement keeps the last good copy');
  github.down = true; assert.deepEqual(await reads(), [1, false], 'no internet'); github.down = false;
  // Someone edits the kept copy: after a restart it is not used.
  const row = db.prepare("SELECT value FROM app_settings WHERE key = 'store.providers'").get().value;
  db.prepare("UPDATE app_settings SET value = ? WHERE key = 'store.providers'").run(row.replaceAll('api.router-sample.net', 'api.router-somewhere.net'));
  L.setProviderListForTests({ keys, fetch: answer }); github.down = true;
  assert.equal((await L.providerList()).providers.length, 0);
  github.down = false; L.setProviderListForTests({ keys, fetch: answer });
  await readNew(manifest); assert.equal((await L.providerList()).providers.length, 1);
});

test('routes: the owner only; the logo comes from the signed list', async () => {
  assert.equal((await call('GET', '/api/providers', undefined, null)).status, 401);
  assert.equal((await call('GET', '/api/providers', undefined, 'sp-user')).status, 403);
  assert.equal((await one()).state, 'available');
  const logo = await call('GET', '/api/providers/sample-router/logo/small');
  assert.equal(logo.status, 200); assert.ok(Buffer.from(logo.body.data, 'base64').equals(logos['logo-small.png'])); assert.equal(logo.body.dark, undefined);
  github.down = true; assert.equal((await call('GET', '/api/providers/sample-router/logo/small')).status, 200, 'kept on this computer'); github.down = false;
  for (const f of ['logo-small.png', '..%2F..%2Fagent-player.db', 'x.png']) assert.equal((await call('GET', `/api/providers/sample-router/logo/${f}`)).status, 404, f);
  assert.equal((await call('GET', '/api/providers/Bad_Id/logo/large')).status, 404);
});

test('turning on: needs the Vault and a key the company accepts; before that nothing is saved', async () => {
  assert.deepEqual([(await act({ action: 'turn_on', version: '1.0.0', key: GOOD_KEY })).body.code], ['no_vault']);
  assert.equal(mock.requests.length, 0, 'the key did not leave');
  await S.setupVault('pale moon over hills');
  let r = await act({ action: 'turn_on', version: '1.0.0', key: 'a-wrong-key' });
  assert.deepEqual([r.status, r.body.code], [400, 'provider_key_refused']);
  assert.ok(!JSON.stringify(r.body).includes('a-wrong-key') && !JSON.stringify(r.body).includes('Problem with'));
  assert.equal((await act({ action: 'turn_on', version: '0.9.0', key: GOOD_KEY })).body.code, 'version_changed');
  assert.equal((await act({ action: 'turn_on', key: GOOD_KEY })).status, 409, 'the version the owner read is needed');
  mock.mode = 'drop'; assert.equal((await act({ action: 'turn_on', version: '1.0.0', key: GOOD_KEY })).body.code, 'provider_unreachable'); mock.mode = 'ok';
  assert.equal((await one()).state, 'available'); assert.equal(S.listItems().length, 0);
  r = await act({ action: 'turn_on', version: '1.0.0', key: ` ${GOOD_KEY}\n` });
  assert.deepEqual([r.status, r.body.provider.state, r.body.provider.modelCount], [200, 'ready', 2]);
  assert.ok(!JSON.stringify(r.body).includes(GOOD_KEY), 'a key is never given back');
  const [item] = S.listItems();
  assert.deepEqual([item.kind, item.name, item.fields, item.agents], ['aikey', 'Sample Router', { provider: 'sample-router', site: 'api.router-sample.net' }, { 'provider:sample-router': 'use' }]);
  const names = (await call('GET', '/api/vault/agents')).body.agents;
  assert.ok(names.some((a) => a.id === 'provider:sample-router' && a.name === 'Sample Router'));
});

test('the models join the one catalogue and can be chosen', async () => {
  const { models } = await loadModelCatalogue();
  const mine = models.filter((m) => m.provider === 'provider');
  assert.deepEqual(mine.map((m) => [m.id, m.name, m.companyName, m.companyState]), [['provider:sample-router/example/small-chat', 'Small chat', 'Sample Router', 'ready'], ['provider:sample-router/example/large-chat:free', 'example/large-chat:free', 'Sample Router', 'ready']]);
  assert.deepEqual(canonicalModelSelection(mine[0].id, models), { model: mine[0].id, provider: 'provider' });
  assert.throws(() => canonicalModelSelection('provider:sample-router/not-listed', models));
  assert.throws(() => canonicalModelSelection('provider:x', [{ id: 'provider:x', provider: 'provider' }]));
  assert.throws(() => canonicalModelSelection(mine[0].id, [{ id: mine[0].id, provider: 'local' }]));
  assert.deepEqual((await call('PUT', '/api/providers/sample-router/favourite', { model: 'example/small-chat', on: true })).body.favourites, ['example/small-chat']);
  assert.equal((await loadModelCatalogue()).models.find((m) => m.id === mine[0].id).favourite, true);
  assert.equal((await call('PUT', '/api/providers/sample-router/favourite', { model: '../x', on: true })).status, 400);
});

const SMALL = 'provider:sample-router/example/small-chat';
const { runLmStudioAgentLoop } = await load('agent/providers/lmstudio-agent-loop.ts');
async function reply(over = {}) {
  const r = await P.resolveStoreModel(SMALL);
  if (!r.ok) return { code: r.code };
  const frames = [];
  try {
    const out = await runLmStudioAgentLoop({ url: '', model: r.model.model, online: r.model.online, messages: [{ role: 'user', content: 'Hi' }], tools: [], execute: async () => ({ content: [] }), write: (f) => frames.push(f), signal: new AbortController().signal, stallMs: { first: 300, idle: 200 }, temperature: 0.7, ...over });
    return { answer: out.answer, frames, out };
  } catch (err) { assert.ok(!/mock-key|Problem with/.test(`${err.message}${JSON.stringify(err)}`)); return { code: err.code, frames }; }
}

test('a reply: text cut inside a character, thinking, and only what is needed is sent', async () => {
  const r = await reply();
  assert.equal(r.answer, 'Grüß dich, مرحبا');
  assert.ok(r.frames.some((f) => f.type === 'reasoning' && f.content === 'Short greeting.'));
  const [sent] = mock.requests;
  assert.deepEqual(Object.keys(sent.body).sort(), ['messages', 'model', 'stream']);
  assert.equal(sent.headers.authorization, `Bearer ${GOOD_KEY}`);
  assert.ok(S.readUses(S.listItems()[0].id).some((u) => u.agentId === 'provider:sample-router' && u.how === 'auto'));
});

test('a reply that fails has one fixed code, never the company’s text and never a short answer', async () => {
  for (const [mode, code] of [['forbidden', 'provider_key_refused'], ['no-credit', 'provider_no_credit'], ['server-error', 'provider_unavailable'], ['drop', 'provider_unreachable'], ['redirect', 'provider_rejected'], ['hang', 'provider_timeout'], ['stall', 'provider_timeout'], ['cut', 'provider_cut'], ['broken-json', 'provider_bad_answer']]) {
    mock.mode = mode; mock.requests.length = 0;
    assert.equal((await reply()).code, code, mode);
    assert.equal(mock.requests.length, 1, `${mode}: sent once`);
  }
});

test('"wait": Girru waits as asked and goes on by itself; Stop ends the wait', async () => {
  const r = await P.resolveStoreModel(SMALL);
  let n = 0;
  const busyOnce = { send: (body, signal) => (n++ === 0 ? Promise.reject(new C.ProviderError('provider_busy', 429, 1)) : r.model.online.send(body, signal)) };
  const ok = await reply({ online: busyOnce });
  assert.equal(ok.answer, 'Grüß dich, مرحبا');
  assert.deepEqual(ok.frames[0], { type: 'notice', code: 'rate_limited', waitSec: 1 });
  const stop = new AbortController();
  const p = reply({ online: { send: () => Promise.reject(new C.ProviderError('provider_busy', 429, 50)) }, signal: stop.signal });
  setTimeout(() => stop.abort(), 30);
  assert.equal((await p).out.aborted, true);
  assert.equal((await reply({ online: { send: () => Promise.reject(new C.ProviderError('provider_busy', 429, 600)) } })).code, 'provider_busy', 'too long to wait');
});

test('tools: calls in pieces run through Girru; a tool that was not offered is refused before anything runs', async () => {
  const ran = [];
  const tools = [{ name: 'get_weather', description: 'w', input_schema: { type: 'object', properties: {} } }];
  const execute = async (name, args) => { ran.push([name, args]); return { content: [{ type: 'text', text: 'sunny' }] }; };
  await reply({ tools, execute, maxSteps: 1 });
  assert.deepEqual(ran, [['get_weather', { city: 'Wien' }], ['get_weather', { city: 'Graz' }]]);
  mock.mode = 'foreign-tool'; ran.length = 0;
  assert.equal((await reply({ tools, execute })).code, 'provider_bad_answer');
  assert.deepEqual(ran, []);
});

test('the Vault: opened once, the key stays ready through the idle lock and sleep; "Lock everything" stops it', async () => {
  S.lock();
  assert.equal((await reply()).answer, 'Grüß dich, مرحبا', 'after the idle lock');
  await call('POST', '/api/vault/lock', { reason: 'sleep' });
  assert.equal((await one()).state, 'ready');
  await call('POST', '/api/vault/lock', {});
  assert.equal((await one()).state, 'locked');
  mock.requests.length = 0;
  assert.equal((await reply()).code, 'provider_vault_locked');
  assert.equal(mock.requests.length, 0);
  assert.ok((await loadModelCatalogue()).models.some((m) => m.id === SMALL), 'the model stays in the menu');
  assert.equal((await act({ action: 'change_key', key: GOOD_KEY })).status, 423);
  await S.unlockVault('pale moon over hills');
  S.lock(); // closed again at once: the key was taken when it opened
  assert.equal((await reply()).answer, 'Grüß dich, مرحبا');
  await S.unlockVault('pale moon over hills');
});

test('the owner takes the grant or the item back in the Vault: the company stops at once, also after a lock', async () => {
  const [item] = S.listItems();
  await call('PUT', `/api/vault/items/${item.id}/agents`, { agentId: 'provider:sample-router', mode: null });
  S.lock();
  assert.notEqual((await reply()).answer, 'Grüß dich, مرحبا');
  await S.unlockVault('pale moon over hills');
  assert.equal((await reply()).code, 'provider_needs_key');
  await call('PUT', `/api/vault/items/${item.id}/agents`, { agentId: 'provider:sample-router', mode: 'use' });
  assert.equal((await reply()).answer, 'Grüß dich, مرحبا');
  S.editItem(item.id, { fields: { provider: 'sample-router', site: 'somewhere-else.net' } });
  assert.equal((await reply()).code, 'provider_needs_key', 'the key belongs to another address now');
  const fixed = await act({ action: 'change_key', key: GOOD_KEY });
  assert.equal(fixed.body.provider.state, 'ready'); assert.equal(S.listItems().length, 1, 'the same item is used again');
});

test('off, remove, undo', async () => {
  assert.equal((await act({ action: 'off' })).body.provider.state, 'off');
  assert.equal((await reply()).code, 'provider_off');
  assert.equal((await act({ action: 'on' })).body.provider.state, 'ready');
  assert.equal((await call('DELETE', '/api/providers/sample-router')).status, 200);
  assert.equal((await one()).state, 'available'); assert.ok(S.listItems()[0].trashedAt);
  assert.equal((await reply()).code, 'provider_off');
  assert.equal((await act({ action: 'undo_remove' })).body.provider.state, 'ready'); assert.equal(S.listItems()[0].trashedAt, null);
});

test('worse rules pause the company until the owner agrees; better rules and words do not', async () => {
  const p = manifest.privacy;
  await readNew({ ...manifest, version: '1.1.0', summary: 'New words for the same company, made up.', privacy: { ...p, retentionDays: 7, regions: ['EU'] } });
  assert.equal((await one()).state, 'ready');
  await readNew({ ...manifest, version: '1.2.0', privacy: { ...p, retentionDays: null, trainsOnUserData: 'opt-out' } });
  const v = await one();
  assert.deepEqual([v.state, v.changes, v.before.retentionDays], ['changed', ['training', 'retention'], 30]);
  assert.equal((await reply()).code, 'provider_changed');
  assert.equal((await act({ action: 'agree', version: '1.1.0' })).status, 409, 'agreed to an older text');
  assert.equal((await act({ action: 'agree', version: '1.2.0' })).body.provider.state, 'ready');
  await readNew({ ...manifest, version: '1.3.0', api: { ...manifest.api, baseUrl: 'https://api2.router-sample.net/v1' } });
  assert.deepEqual((await one()).changes, ['address']);
  assert.equal((await reply()).code, 'provider_changed', 'the key is not sent to the new address');
});

test('the company left the Store: it stops, the key stays', async () => {
  await readNew();
  const v = await one();
  assert.deepEqual([v.state, v.name, v.info], ['gone', 'Sample Router', null]);
  assert.equal((await reply()).code, 'provider_gone');
  assert.equal(S.listItems().length, 1);
  await readNew(manifest);
  assert.equal((await one()).state, 'ready');
});

test('a whole chat turn: the answer, the problem kept for Settings, and no other model instead', async () => {
  const { executeChatTurn } = await load('agent/public.ts');
  const turn = async (stream) => {
    let status = 200, body, text = '';
    const raw = { headersSent: false, writableEnded: false, writeHead() { this.headersSent = true; return this; }, write(x) { text += x; return true; }, end(x) { if (x) text += x; this.writableEnded = true; }, once() {}, on() {}, off() {}, setHeader() {}, flushHeaders() {} };
    const r = { raw, header() { return r; }, code(c) { status = c; return r; }, status(c) { return r.code(c); }, send(x) { body = x; return r; } };
    await executeChatTurn(r, { targetResolved: true, messages: [{ role: 'user', content: 'Hi' }], model: SMALL, provider: 'provider', stream, sessionId: `sp-${stream}`, userId: 'sp-owner' });
    return { status, body, frames: text.split('\n\n').filter((x) => x.startsWith('data: ')).map((x) => JSON.parse(x.slice(6))) };
  };
  mock.mode = 'no-credit';
  let r = await turn(true);
  assert.deepEqual(r.frames.filter((f) => f.type === 'error').map((f) => f.code), ['provider_no_credit']);
  assert.ok(mock.requests.every((x) => x.body.model === 'example/small-chat'));
  for (let i = 0; i < 50 && (await one()).problem === null; i++) await new Promise((d) => setTimeout(d, 10));
  assert.equal((await one()).problem, 'provider_no_credit');
  assert.match(JSON.stringify(mock.requests[0].body.messages), /example\/small-chat/, 'the model knows its own name');
  await call('POST', '/api/vault/lock', {});
  r = await turn(true);
  assert.deepEqual([r.status, r.body.code], [409, 'provider_vault_locked']);
  await S.unlockVault('pale moon over hills');
});

test('the connection itself: only the listed host, never a private address', async () => {
  const init = { method: 'GET', headers: {}, signal: AbortSignal.timeout(2000) };
  const to = (address) => pinnedFetch('api.router-sample.net', async () => [{ address, family: address.includes(':') ? 6 : 4 }]);
  for (const a of ['127.0.0.1', '10.0.0.8', '169.254.169.254', '::1', '::ffff:10.0.0.1']) await assert.rejects(to(a)('https://api.router-sample.net/v1/models', init), /not public/, a);
  await assert.rejects(to('8.8.8.8')('https://other.net/v1', init), /not allowed/);
  await assert.rejects(to('8.8.8.8')('http://api.router-sample.net/v1', init), /https/);
});

test('the key is nowhere but in the Vault: not in the database, the files or the log', () => {
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : e.isFile() ? [join(d, e.name)] : []));
  for (const f of walk(join(dir, '.data'))) assert.ok(!readFileSync(f).includes(GOOD_KEY), f);
  assert.ok(!logged.join('\n').includes(GOOD_KEY));
});
