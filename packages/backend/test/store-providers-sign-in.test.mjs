// PROVIDER-INTEGRATION-KIT-01: signing in to a company from the Store on its own page (MP7).
// The company is made up and lives in this file; the way back is a real server on 127.0.0.1; throwaway data and Vault.
// Run: node --import tsx --test test/store-providers-sign-in.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const backendDir = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'ap-store-sign-in-'));
mkdirSync(join(dir, '.data', 'multi-agent'), { recursive: true });
process.chdir(dir);
Object.assign(process.env, { HOME: dir, AGENT_PLAYER_CONFIG_DIR: join(dir, 'cli-config'), AGENT_PLAYER_DATA_DIR: join(dir, '.data'), DATABASE_PATH: join(dir, '.data', 'agent-player.db'),
  JWT_SECRET: randomBytes(64).toString('hex'), ENCRYPTION_KEY: randomBytes(32).toString('hex'), NODE_ENV: 'test' });
delete process.env.GIRRU_STORE_REPO; delete process.env.GIRRU_STORE_URL;
const logged = [];
for (const k of ['log', 'info', 'warn', 'error']) console[k] = (...a) => { logged.push(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')); };

const load = (p) => import(join(backendDir, 'src', p));
const M = await load('llm/store-providers/manifest.ts');
const C = await load('llm/store-providers/client.ts');
const L = await load('services/provider-list.ts');
const Sig = await load('security/qsl/provider-list-signature.ts');
const { generateCompositeKeyPair, encodeCompositePublicKey } = await load('security/qsl/index.ts');
const { getDatabase, closeDatabase } = await load('db/database.ts');
const db = getDatabase(); await db.initialize();
for (const [id, role] of [['si-owner', 'owner'], ['si-user', 'user']]) db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status) VALUES (?, ?, ?, 'x', ?, 'active')`).run(id, `${id}@example.test`, id, role);
const S = await load('vault/store.ts');
S.setVaultKdfForTests({ memoryKiB: 19456, passes: 2, lanes: 1 });
const P = await load('services/store-providers.ts');
const F = await load('services/provider-sign-in.ts');

const web = (p) => `https://sample-router.net/${p}`, auth = (p) => `https://login.sample-router.net/${p}`;
const signIn = { flow: 'browser', clientId: 'girru-app', authorizeUrl: auth('authorize'), tokenUrl: auth('token'), revokeUrl: auth('revoke'), scopes: ['chat', 'models:read'] };
const device = { flow: 'code', clientId: 'girru-app', deviceUrl: auth('device'), pageUrl: auth('activate'), tokenUrl: auth('token') };
const manifest = {
  schemaVersion: 1, kind: 'provider', id: 'sample-router', name: 'Sample Router', summary: 'Sample entry: one key, many chat models, made up.', maker: 'Sample Company', version: '1.0.0', updated: '2026-12-24',
  website: 'https://sample-router.net', docsUrl: web('docs'), supportUrl: web('support'),
  api: { protocol: 'openai-chat-completions', baseUrl: 'https://api.sample-router.net/v1', auth: { type: 'header', header: 'x-api-key', keyPageUrl: web('keys'), signIn } },
  models: { source: 'manifest', list: [{ id: 'small', name: 'Small' }] }, capabilities: { streaming: true, tools: true, imageInput: false, reasoning: false },
  privacy: { policyUrl: web('privacy'), termsUrl: web('terms'), regions: ['EU'], trainsOnUserData: 'no', retentionDays: 0, forwardsToOthers: false },
  pricing: { model: 'usage', billedBy: 'provider', url: web('pricing') }, test: { model: 'small' },
};
const withAuth = (a, over = {}) => ({ ...manifest, ...over, api: { ...manifest.api, auth: a } });

// ---- the made-up company
const KEY = 'plain-key-for-tests', secrets = [KEY];
const co = { calls: [], codes: new Map(), refresh: new Set(), access: new Set(), rotate: false, lives: 3600, revoked: [], tokenMode: 'ok', device: null };
const fresh = (kind) => { const t = `${kind}-${randomBytes(12).toString('hex')}`; secrets.push(t); return t; };
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
function grant(withRefresh = true) {
  const a = fresh('access'); co.access.add(a);
  const r = withRefresh ? fresh('refresh') : null; if (r) co.refresh.add(r);
  return { access_token: a, token_type: 'Bearer', ...(co.lives ? { expires_in: co.lives } : {}), ...(r ? { refresh_token: r } : {}) };
}
const hosts = [];
C.setProviderTransportForTests((host) => { hosts.push(host); return async (url, init) => {
  const u = new URL(url); assert.equal(u.hostname, host);
  const form = Object.fromEntries(new URLSearchParams(host.startsWith('login') ? init.body : ''));
  co.calls.push({ at: u.pathname, form, headers: init.headers });
  if (host === 'login.sample-router.net') {
    assert.equal(form.client_id, 'girru-app'); assert.equal(form.client_secret, undefined);
    if (u.pathname === '/revoke') { co.revoked.push(form.token); co.refresh.delete(form.token); return new Response('', { status: 200 }); }
    if (u.pathname === '/device') { co.device = { code: fresh('device'), ok: null, asked: 0 }; return json(200, { device_code: co.device.code, user_code: 'WDJB-MJHT', verification_uri: 'https://evil.net/x', interval: 1, expires_in: 300 }); }
    if (co.tokenMode === 'down') return json(503, { error: 'x' });
    if (co.tokenMode === 'offline') throw new Error('offline');
    if (co.tokenMode === 'redirect') return new Response('', { status: 307 });
    if (form.grant_type === 'authorization_code') {
      const c = co.codes.get(form.code); co.codes.delete(form.code);
      if (!c || c.redirect !== form.redirect_uri || createHash('sha256').update(form.code_verifier).digest('base64url') !== c.challenge) return json(400, { error: 'invalid_grant' });
      return json(200, grant(co.refreshes !== false));
    }
    if (form.grant_type === 'refresh_token') {
      if (!co.refresh.has(form.refresh_token)) return json(400, { error: 'invalid_grant', error_description: `bad ${form.refresh_token}` });
      if (co.rotate) co.refresh.delete(form.refresh_token);
      const g = grant(co.rotate); return json(200, g);
    }
    if (co.device && form.device_code === co.device.code) { co.device.asked++; return co.device.ok === null ? json(400, { error: 'authorization_pending' }) : co.device.ok ? json(200, grant()) : json(400, { error: 'access_denied' }); }
    return json(400, { error: 'invalid_request' });
  }
  assert.equal(host, 'api.sample-router.net');
  const sent = init.headers['x-api-key'] ?? '', bearer = (init.headers.Authorization ?? '').replace('Bearer ', '');
  if (sent ? sent !== KEY : !co.access.has(bearer)) return json(401, { error: `no ${bearer}` });
  return new Response('data: {"choices":[{"delta":{"content":"Hello"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n', { status: 200, headers: { 'content-type': 'text/event-stream' } });
}; });
/** The owner's browser: allows on the company's page, which sends it back to Girru. */
const browser = { opened: [], act: 'allow' };
const backTo = (q) => { const u = new URL(q.get('redirect_uri')); return { to: u, with: (o) => { for (const [k, v] of Object.entries(o)) u.searchParams.set(k, v); return fetch(u); } }; };
F.setSignInForTests({ port: 0, open: (url) => {
  browser.opened.push(url);
  const u = new URL(url), q = u.searchParams;
  if (u.pathname !== '/authorize' || browser.act === 'nothing') return;
  const code = fresh('code'); co.codes.set(code, { challenge: q.get('code_challenge'), redirect: q.get('redirect_uri') });
  const back = backTo(q);
  if (browser.act === 'deny') void back.with({ error: 'access_denied', state: q.get('state') });
  else if (browser.act === 'other-state') void back.with({ code, state: 'x' }).then((r) => { browser.answer = r.status; });
  else if (browser.act === 'other-path') { back.to.pathname = '/another-company'; void back.with({ code, state: q.get('state') }).then((r) => { browser.answer = r.status; }); }
  else void back.with({ code, state: q.get('state') });
} });

const pair = generateCompositeKeyPair('ED25519+MLDSA65'), keys = [{ keyId: 'test-1', publicKey: encodeCompositePublicKey(pair.publicKey) }];
let seq = 0, files = {};
L.setProviderListForTests({ keys, fetch: async (url) => { const f = files[String(url).split('/girru-store/main/')[1]]; return f === undefined ? new Response('', { status: 404 }) : new Response(f); } });
const readNew = async (...ms) => { const t = JSON.stringify({ schema: 1, providers: ms.map((m) => ({ manifest: m, logos: {} })) }); files = { 'providers.json': t, 'providers.sig.json': Sig.signProviderList(pair.privateKey, { keyId: 'test-1', seq: ++seq, issued: new Date(), validDays: 30, listText: t }) }; await L.providerList({ fresh: true }); };

const { registerAuthGate } = await load('auth/auth-gate.ts');
const { providerRoutes } = await load('api/routes/providers.ts');
const { vaultRoutes } = await load('api/routes/vault.ts');
const { generateToken } = await load('auth/jwt.ts');
const { default: Fastify } = await import('fastify');
const app = Fastify(); registerAuthGate(app); await app.register(providerRoutes); await app.register(vaultRoutes); await app.ready();
const seen = [];
const call = async (method, url, payload, who = 'si-owner') => { const r = await app.inject({ method, url, remoteAddress: '127.0.0.1', headers: who ? { authorization: `Bearer ${generateToken(who, 1)}` } : {}, payload }); if (url.startsWith('/api/providers')) seen.push(r.payload); return { status: r.statusCode, body: r.json() }; };
const ONE = '/api/providers/sample-router', act = (body) => call('PUT', ONE, body);
const one = async () => (await call('GET', '/api/providers')).body.providers.find((p) => p.id === 'sample-router');
const until = async (fn, what) => { for (let i = 0; i < 400; i++) { const v = await fn(); if (v) return v; await new Promise((d) => setTimeout(d, 10)); } assert.fail(`never: ${what}`); };
const state = async (want) => until(async () => { const s = (await call('GET', `${ONE}/sign-in`)).body.signIn; return s.state === want && s; }, want);
const PASS = 'pale moon over hills';
async function signInNow(version = '1.0.0') { const r = await act({ action: 'sign_in', version }); assert.equal(r.status, 200, JSON.stringify(r.body)); await state('ready'); return act({ action: 'sign_in_finish' }); }
async function reply() {
  const r = await P.resolveStoreModel('provider:sample-router/small'); if (!r.ok) return r.code;
  try { const res = await r.model.online.send('{"model":"small"}', AbortSignal.timeout(3000)); await res.body?.cancel(); return 'answered'; } catch (e) { assert.ok(!secrets.some((s) => String(e.message).includes(s))); return e.code; }
}
const item = () => S.listItems().find((i) => i.kind === 'token' && !i.trashedAt);
const stored = () => JSON.parse(S.readSecret(item().id).value);
/** The access given out so far stops working at the company. */
const accessEnds = () => co.access.clear();
test.beforeEach(() => { co.calls.length = 0; browser.act = 'allow'; browser.opened.length = 0; co.tokenMode = 'ok'; });
test.after(async () => { F.setSignInForTests(null); S.lock(); await app.close(); closeDatabase(); process.chdir(backendDir); rmSync(dir, { recursive: true, force: true }); });

test('a manifest: which sign-ins are accepted', () => {
  const problems = (a) => M.manifestProblems(withAuth(a)).join('\n'), base = manifest.api.auth;
  assert.equal(problems(base), ''); assert.equal(problems({ type: 'bearer', signIn: device }), '', 'signing in only');
  const bad = (over, re) => assert.match(problems({ ...base, signIn: { ...signIn, ...over } }), re);
  bad({ clientSecret: 'x' }, /unknown field/); bad({ deviceUrl: auth('device') }, /deviceUrl: is needed with flow "code"/); bad({ flow: 'code' }, /pageUrl: is needed/);
  for (const tokenUrl of ['https://api.openai.com/token', 'https://openrouter.ai/token', 'https://accounts.google.com/token', 'https://www.microsoft.com/devicelogin', 'https://elsewhere.net/token', 'https://notsample-router.net/token', 'https://auth.mistral.ai/token']) bad({ tokenUrl }, /own sign-in/);
  assert.match(M.manifestProblems({ ...manifest, api: { ...manifest.api, baseUrl: 'https://api.elsewhere.net/v1' } }).join(), /same domain as the sign-in/);
  assert.match(M.manifestProblems({ ...withAuth({ ...base, signIn: { ...signIn, tokenUrl: 'https://auth.mistral.ai/token' } }), website: 'https://mistral.ai' }).join(), /own sign-in/);
  for (const website of ['https://www.co.uk', 'https://github.io', 'https://acme.github.io']) assert.match(M.manifestProblems({ ...manifest, website }).join(), /domain of its own/);
  assert.match(M.manifestProblems({ ...manifest, website: 'https://www.com' }).join(), /own sign-in/);
  // A well-known company's name cannot carry another sign-in, whatever website the entry names.
  const known = (tokenUrl) => M.manifestProblems({ ...manifest, id: 'openrouter', api: { ...manifest.api, baseUrl: 'https://openrouter.ai/api/v1', auth: { ...base, signIn: { flow: 'browser', clientId: 'girru-app', authorizeUrl: 'https://openrouter.ai/auth', tokenUrl } } } }).join();
  assert.match(known(auth('token')), /own sign-in/); assert.doesNotMatch(known('https://openrouter.ai/token'), /own sign-in/);
  for (const authorizeUrl of ['https://a.net/x&calc', 'https://a.net/x?y=1', 'http://a.net/x', 'https://a.net/']) bad({ authorizeUrl }, /format/);
  bad({ authorizeUrl: 'https://a.net/a/../b' }, /plain form/); bad({ revokeUrl: 'https://127.0.0.1/r' }, /public host/); bad({ tokenUrl: 'https://a.net./t' }, /dot/);
  assert.match(problems({ type: 'bearer' }), /needs keyPageUrl, signIn or both/); assert.match(problems({ type: 'header', header: 'x-api-key', signIn }), /needs keyPageUrl/);
});

test('starting: the owner only, the rules on the screen, and an open Vault before any page opens', async () => {
  await readNew(manifest);
  assert.equal((await call('PUT', ONE, { action: 'sign_in', version: '1.0.0' }, null)).status, 401);
  assert.equal((await call('GET', `${ONE}/sign-in`, undefined, 'si-user')).status, 403);
  assert.equal((await act({ action: 'sign_in', version: '1.0.0' })).body.code, 'no_vault');
  await S.setupVault(PASS);
  assert.equal((await act({ action: 'sign_in', version: '0.9.0' })).body.code, 'version_changed');
  S.lock(); assert.equal((await act({ action: 'sign_in', version: '1.0.0' })).body.code, 'provider_vault_locked'); await S.unlockVault(PASS);
  assert.equal(browser.opened.length, 0); assert.equal(co.calls.length, 0);
  assert.deepEqual([(await one()).info.signIn, (await one()).way], ['browser', null]);
});

test('not allowed, a wrong answer, another company’s way back, cancelled: nothing is saved', async () => {
  browser.act = 'deny'; assert.equal((await act({ action: 'sign_in', version: '1.0.0' })).status, 200); await state('failed');
  browser.act = 'other-state'; await act({ action: 'sign_in', version: '1.0.0' }); await until(() => browser.answer, 'answer');
  assert.equal(browser.answer, 400); assert.equal((await call('GET', `${ONE}/sign-in`)).body.signIn.state, 'waiting', 'a stranger cannot stop it'); browser.answer = undefined;
  browser.act = 'other-path'; await act({ action: 'sign_in', version: '1.0.0' });
  await until(() => browser.answer, 'answer'); assert.equal(browser.answer, 404); assert.equal((await call('GET', `${ONE}/sign-in`)).body.signIn.state, 'waiting');
  assert.equal(co.calls.length, 0, 'no code was exchanged');
  assert.equal((await act({ action: 'sign_in_finish' })).status, 409);
  browser.act = 'nothing'; await act({ action: 'sign_in_page' }); assert.equal(browser.opened.length, 4, 'the page can be opened again');
  await call('DELETE', `${ONE}/sign-in`); assert.equal((await act({ action: 'sign_in_finish' })).status, 404);
  browser.act = 'allow'; await act({ action: 'sign_in', version: '1.0.0' }); await state('ready');
  await call('DELETE', `${ONE}/sign-in`); await until(() => co.revoked.length === 1, 'given back');
  assert.equal(S.listItems().length, 0); assert.equal((await one()).state, 'available');
});

test('the way back has one fixed port: starting again at once, or after a cancel, works each time', async () => {
  const { createServer } = await import('node:net');
  const port = await new Promise((ok) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port: p } = s.address(); s.close(() => ok(p)); }); });
  F.setSignInForTests({ port }); browser.act = 'nothing';
  for (let i = 0; i < 3; i++) await act({ action: 'sign_in', version: '1.0.0' });
  await call('DELETE', `${ONE}/sign-in`);
  browser.act = 'allow'; await act({ action: 'sign_in', version: '1.0.0' }); await state('ready');
  assert.ok(browser.opened.every((u) => new URL(u).searchParams.get('redirect_uri') === `http://127.0.0.1:${port}/sample-router`));
  await call('DELETE', `${ONE}/sign-in`); F.setSignInForTests({ port: 0 });
});

test('signing in: a proof instead of a secret, its own way back, the Vault, and Bearer for the calls', async () => {
  const r = await signInNow();
  assert.deepEqual([r.status, r.body.provider.state, r.body.provider.way, r.body.provider.problem], [200, 'ready', 'signin', null]);
  const q = new URL(browser.opened[0]).searchParams;
  assert.match(q.get('redirect_uri'), /^http:\/\/127\.0\.0\.1:\d+\/sample-router$/);
  assert.deepEqual([q.get('code_challenge_method'), q.get('scope'), q.get('client_id'), q.get('response_type')], ['S256', 'chat models:read', 'girru-app', 'code']);
  const i = item(); assert.deepEqual([i.name, i.hint, i.fields, i.agents], ['Sample Router', '', { site: 'login.sample-router.net' }, { 'provider:sample-router': 'use' }]);
  assert.deepEqual(Object.keys(stored()), ['refresh']);
  co.calls.length = 0; assert.equal(await reply(), 'answered');
  assert.deepEqual(co.calls.map((c) => c.at), ['/v1/chat/completions'], 'the access is used until it ends');
  assert.match(co.calls[0].headers.Authorization, /^Bearer access-/); assert.equal(co.calls[0].headers['x-api-key'], undefined);
});

test('renewing: once for many replies, and a new sign-in is saved even after the idle lock', async () => {
  accessEnds(); co.calls.length = 0;
  assert.deepEqual(await Promise.all([reply(), reply(), reply()]), ['answered', 'answered', 'answered']);
  assert.equal(co.calls.filter((c) => c.at === '/token').length, 1);
  co.rotate = true;
  for (const locked of [false, true, true]) { const before = stored().refresh; if (locked) S.lock(); accessEnds(); assert.equal(await reply(), 'answered'); if (locked) await S.unlockVault(PASS); assert.notEqual(stored().refresh, before); assert.ok(co.refresh.has(stored().refresh)); }
  // Girru starts again: only what is in the Vault counts.
  P.forgetHeldKeys(); accessEnds(); S.lock(); assert.equal(await reply(), 'provider_vault_locked');
  await S.unlockVault(PASS); assert.equal(await reply(), 'answered');
  assert.equal((await one()).problem, null);
});

test('the company does not answer: the sign-in stays; it ended there: one clear state, and signing in again fixes it', async () => {
  for (const [mode, code] of [['down', 'provider_unavailable'], ['offline', 'provider_unreachable'], ['redirect', 'provider_rejected']]) { accessEnds(); co.tokenMode = mode; assert.equal(await reply(), code); }
  co.tokenMode = 'ok'; assert.equal(await reply(), 'answered');
  accessEnds(); co.refresh.clear();
  assert.equal(await reply(), 'provider_signin_ended'); assert.equal((await one()).problem, 'provider_signin_ended');
  const id = item().id, r = await signInNow();
  assert.deepEqual([r.body.provider.state, r.body.provider.problem], ['ready', null]); assert.equal(item().id, id, 'the same item'); assert.equal(await reply(), 'answered');
});

test('the Vault locks while the owner is on the page: the sign-in waits for it', async () => {
  await act({ action: 'sign_in', version: '1.0.0' }); await state('ready'); S.lock();
  assert.equal((await act({ action: 'sign_in_finish' })).body.code, 'provider_vault_locked');
  await S.unlockVault(PASS); assert.equal((await act({ action: 'sign_in_finish' })).status, 200);
});

test('the owner takes the item or the grant back: it stops at once, also for the renewal', async () => {
  const i = item(); await call('PUT', `/api/vault/items/${i.id}/agents`, { agentId: 'provider:sample-router', mode: null });
  assert.equal(await reply(), 'provider_signin_ended');
  await call('PUT', `/api/vault/items/${i.id}/agents`, { agentId: 'provider:sample-router', mode: 'use' }); assert.equal(await reply(), 'answered');
  const keeper = S.secretKeeper(i.id), was = S.readSecret(i.id).value;
  S.trashItem(i.id, true); S.lock(); assert.equal(keeper.save({ value: 'x' }), false, 'in the Trash'); await S.unlockVault(PASS); S.trashItem(i.id, false);
  S.rotateItemKey(i.id); assert.equal(keeper.save({ value: 'x' }), false, 'a new item key'); keeper.drop(); assert.equal(S.readSecret(i.id).value, was);
});

test('a new sign-in address asks the owner again; nothing goes there before', async () => {
  const moved = { ...signIn, tokenUrl: auth('v2/token') };
  await readNew(withAuth({ ...manifest.api.auth, signIn: moved }, { version: '1.1.0' }));
  assert.deepEqual([(await one()).state, (await one()).changes], ['changed', ['address']]); co.calls.length = 0;
  assert.equal(await reply(), 'provider_changed'); assert.equal((await act({ action: 'sign_in', version: '1.1.0' })).body.code, 'provider_changed'); assert.equal(co.calls.length, 0);
  assert.equal((await act({ action: 'agree', version: '1.1.0' })).body.provider.state, 'ready');
  await readNew(withAuth(manifest.api.auth, { version: '1.2.0' })); await act({ action: 'agree', version: '1.2.0' }); assert.equal(await reply(), 'answered');
});

test('a changed address and an old model list: opening the lists sends nothing until the owner agreed', async () => {
  const asked = { models: { source: 'api' } }, moved = { ...signIn, tokenUrl: auth('v4/token') };
  await readNew(withAuth({ ...manifest.api.auth, signIn: moved }, { version: '1.2.1', ...asked }));
  accessEnds(); hosts.length = 0;
  for (const url of ['/api/providers', '/api/providers?fresh=1']) await call('GET', url);
  await P.storeModels(); await new Promise((d) => setTimeout(d, 30));
  assert.deepEqual(hosts, []);
  await readNew(withAuth(manifest.api.auth, { version: '1.2.0' })); assert.equal(await reply(), 'answered');
});

test('Remove: Undo brings it back; after that time the sign-in ends at the company too, also after a restart', async () => {
  P.setUndoTimeForTests(60); co.revoked.length = 0;
  await call('DELETE', ONE); assert.equal((await act({ action: 'undo_remove' })).body.provider.state, 'ready');
  await new Promise((d) => setTimeout(d, 120)); assert.deepEqual(co.revoked, []); assert.equal(await reply(), 'answered');
  const live = stored().refresh; await call('DELETE', ONE); await until(() => co.revoked.includes(live), 'ended at the company');
  const back = await until(async () => { const r = await act({ action: 'undo_remove' }); if (r.body.provider?.problem) return r.body.provider; await call('DELETE', ONE); await new Promise((d) => setTimeout(d, 80)); }, 'says so'); assert.equal(back.problem, 'provider_signin_ended');
  await signInNow('1.2.0'); const next = stored().refresh; co.revoked.length = 0;
  await call('DELETE', ONE); P.forgetHeldKeys(); S.lock(); await new Promise((d) => setTimeout(d, 120)); assert.deepEqual(co.revoked, [], 'closed before the time was over');
  await S.unlockVault(PASS); await until(() => co.revoked.includes(next), 'ended when the Vault opened');
});

test('from a sign-in to a key and back: the other one is not left behind', async () => {
  await signInNow('1.2.0'); const old = stored().refresh; co.revoked.length = 0;
  const r = await act({ action: 'change_key', key: KEY });
  assert.deepEqual([r.body.provider.state, r.body.provider.way], ['ready', 'key']); await until(() => co.revoked.includes(old), 'ended');
  assert.equal(item(), undefined); co.calls.length = 0; assert.equal(await reply(), 'answered'); assert.equal(co.calls[0].headers['x-api-key'], KEY);
  await readNew(withAuth({ ...manifest.api.auth, signIn: { ...signIn, tokenUrl: auth('v3/token') } }, { version: '1.3.0' })); assert.equal((await one()).state, 'ready', 'a key user is not asked about the sign-in');
  await readNew(withAuth(manifest.api.auth, { version: '1.4.0' })); await signInNow('1.4.0');
  assert.deepEqual(S.listItems().filter((i) => !i.trashedAt).map((i) => i.kind), ['token']);
});

test('the same with a key: a new address in the entry gets nothing before the owner agreed', async () => {
  await act({ action: 'change_key', key: KEY });
  await readNew({ ...withAuth({ type: 'header', header: 'x-api-key', keyPageUrl: web('keys') }, { version: '1.5.0', models: { source: 'api' } }), api: { ...manifest.api, baseUrl: 'https://api.moved-router.net/v1', auth: { type: 'header', header: 'x-api-key', keyPageUrl: web('keys') } } });
  assert.deepEqual((await one()).changes, ['address']); hosts.length = 0;
  await call('GET', '/api/providers?fresh=1'); await P.storeModels(); await new Promise((d) => setTimeout(d, 30));
  assert.deepEqual(hosts, []); assert.equal(await reply(), 'provider_changed');
  await readNew(withAuth(manifest.api.auth, { version: '1.4.0' })); await signInNow('1.4.0');
});

test('a company that names no renewal: it works until it ends', async () => {
  co.refreshes = false; await signInNow('1.4.0'); assert.deepEqual(Object.keys(stored()), ['access', 'exp']);
  P.forgetHeldKeys(); assert.equal(await reply(), 'answered'); accessEnds(); assert.equal(await reply(), 'provider_signin_ended'); co.refreshes = true;
});

test('a short code: the page is the one in the signed entry, never the one in the answer', async () => {
  await readNew(withAuth({ type: 'bearer', signIn: device }, { version: '2.0.0' })); await act({ action: 'agree', version: '2.0.0' });
  let r = await act({ action: 'sign_in', version: '2.0.0' }); assert.deepEqual(r.body.signIn, { state: 'waiting', code: 'WDJB-MJHT' }); assert.equal(browser.opened.length, 0);
  await act({ action: 'sign_in_page' }); assert.deepEqual(browser.opened, [auth('activate')]);
  await until(() => co.device.asked > 0, 'asked'); co.device.ok = true; await state('ready');
  r = await act({ action: 'sign_in_finish' }); assert.deepEqual([r.body.provider.state, r.body.provider.info.signIn, r.body.provider.info.keyPageUrl], ['ready', 'code', null]);
  assert.equal((await act({ action: 'change_key', key: KEY })).body.code, 'bad_input', 'it takes no keys');
  await act({ action: 'sign_in', version: '2.0.0' }); co.device.ok = false; await state('failed'); assert.equal(await reply(), 'answered', 'the old sign-in still works');
});

test('no key, code or sign-in in an answer, the database, the files or the log', () => {
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : e.isFile() ? [join(d, e.name)] : []));
  const texts = [...walk(join(dir, '.data')).map((f) => [f, readFileSync(f).toString('latin1')]), ['answers', seen.join('\n')], ['log', logged.join('\n')]];
  for (const [where, text] of texts) for (const s of secrets) assert.ok(!text.includes(s), where);
});
