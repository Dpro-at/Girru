// REPORT-01: report a problem — cleaning on this computer, GitHub device-flow sign-in kept encrypted,
// a preview before every send, a send limit, and agents only drafting. A fake GitHub; no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const backendDir = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'ap-problem-reports-'));
mkdirSync(join(dir, '.data', 'multi-agent'), { recursive: true });
process.chdir(dir);
process.env.HOME = dir;
process.env.AGENT_PLAYER_CONFIG_DIR = join(dir, 'cli-config');
process.env.AGENT_PLAYER_DATA_DIR = join(dir, '.data');
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
process.env.NODE_ENV = 'test';
process.env.GIRRU_REPORTS_GITHUB_CLIENT_ID = 'Iv1.testclient01';
globalThis.fetch = async (url) => { throw new Error(`unexpected network call in test: ${url}`); };
const quiet = () => {};
console.log = quiet; console.info = quiet; console.warn = quiet; console.error = quiet;

const { getDatabase } = await import(join(backendDir, 'src/db/database.ts'));
await getDatabase().initialize();
const { getCredentialStorage } = await import(join(backendDir, 'src/credentials/storage.ts'));
await getCredentialStorage().initialize();
const R = await import(join(backendDir, 'src/services/problem-reports.ts'));

const TOKEN = 'ghu_' + 'a'.repeat(36);
function fakeGitHub() {
  const calls = [];
  let pending = 1, issue = 127;
  const f = async (url, init) => {
    calls.push({ url, init });
    const json = (status, body) => ({ ok: status < 300, status, json: async () => body });
    if (url.endsWith('/login/device/code')) return json(200, { device_code: 'dev-1', user_code: 'WDJB-MJHT', verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 5 });
    if (url.endsWith('/login/oauth/access_token')) return pending-- > 0 ? json(200, { error: 'authorization_pending' }) : json(200, { access_token: TOKEN, token_type: 'bearer' });
    if (url.endsWith('/user')) return json(200, { login: 'tester' });
    if (url.endsWith('/repos/Dpro-at/girru-reports/issues') && init.method === 'POST') return json(201, { number: ++issue });
    if (url.includes('/repos/Dpro-at/girru-reports/issues?creator=tester')) return json(200, [{ number: 128, title: 'Chat froze', state: 'open', created_at: '2026-12-06T10:00:00Z' }, { number: 3, pull_request: {}, title: 'x' }]);
    return json(404, {});
  };
  return { f, calls };
}

const input = (over = {}) => R.readInput({
  what: 'The chat froze after I pasted my key sk-ant-api03-' + 'x'.repeat(40) + ' and wrote to bob@example.com',
  page: 'Chat', version: '1.4.9', system: 'macOS 15 (arm64)',
  errors: ['TypeError at /Users/mohamed/Library/Girru/app.js:12 from 192.168.1.20'],
  log: ['2026-12-06T10:00:00Z GET /api/chat 200', 'token=' + 'b'.repeat(48)],
  includeErrors: true, includeLog: true, ...over,
});

test('cleaning removes keys, emails, home folders and IP addresses, and keeps the rest', () => {
  const r = R.buildReport(input());
  assert.match(r.title, /^The chat froze/);
  for (const bad of ['sk-ant-api03', 'bob@example.com', '/Users/mohamed', '192.168.1.20', 'b'.repeat(48)]) assert.ok(!r.body.includes(bad), `removed: ${bad}`);
  assert.match(r.body, /\[removed: /);
  assert.ok(r.removed >= 5);
  assert.match(r.body, /Page: Chat/);
  assert.match(r.body, /Girru: 1\.4\.9 · macOS 15 \(arm64\)/);
  assert.ok(r.body.includes('127.0.0.1') === false);
  assert.equal(R.cleanText('open http://127.0.0.1:41521').text, 'open http://127.0.0.1:41521', 'the local address stays');
});

test('errors and the log are left out when switched off, and fences cannot be broken', () => {
  const r = R.buildReport(input({ includeErrors: false, includeLog: false, what: 'Broken ``` fence here' }));
  assert.ok(!r.body.includes('### Errors'));
  assert.ok(!r.body.includes('<details>'));
  assert.ok(!r.body.includes('Broken ```'));
  assert.throws(() => R.readInput({ what: ' ' }), /report_what_missing/);
});

test('linking GitHub: device code, waiting, then linked; the sign-in is kept encrypted', async () => {
  const gh = fakeGitHub(); R.setProblemReportsForTests(gh.f);
  assert.deepEqual(await R.linkStatus('u1'), { ready: true, repo: 'Dpro-at/girru-reports', linked: null });
  const start = await R.startLink('u1');
  assert.equal(start.code, 'WDJB-MJHT');
  assert.equal(start.url, 'https://github.com/login/device');
  assert.deepEqual(await R.pollLink('u1'), { state: 'waiting' });
  assert.deepEqual(await R.pollLink('u1'), { state: 'linked', login: 'tester' });
  assert.deepEqual((await R.linkStatus('u1')).linked, { login: 'tester' });
  const rows = (await getCredentialStorage().getByUser('u1')).filter((c) => c.skillId === R.SKILL_ID);
  assert.equal(rows.length, 1);
  assert.ok(!JSON.stringify(rows[0]).includes(TOKEN), 'the GitHub token is stored encrypted');
  assert.ok(!gh.calls.some((c) => (c.init.body ?? '').includes('client_secret')), 'no client secret is used');
  assert.deepEqual(await R.linkStatus('u2'), { ready: true, repo: 'Dpro-at/girru-reports', linked: null }, 'another person is not linked');
});

test('sending needs a preview the person saw, posts one issue and answers R-<n>', async () => {
  const gh = fakeGitHub(); R.setProblemReportsForTests(gh.f);
  await assert.rejects(() => R.send('u1', 'made-up'), /report_preview_needed/);
  const p = R.preview('u1', input());
  assert.ok(!p.body.includes('bob@example.com'));
  await assert.rejects(() => R.send('u2', p.previewId), /report_preview_needed/, 'another person cannot use my preview');
  const out = await R.send('u1', p.previewId);
  assert.deepEqual(out, { id: 'R-128', url: 'https://github.com/Dpro-at/girru-reports/issues/128' });
  const post = gh.calls.find((c) => c.init.method === 'POST' && c.url.endsWith('/issues'));
  assert.equal(post.init.headers.Authorization, `Bearer ${TOKEN}`);
  const sentBody = JSON.parse(post.init.body);
  assert.equal(sentBody.body, p.body, 'exactly what the preview showed is sent');
  await assert.rejects(() => R.send('u1', p.previewId), /report_preview_needed/, 'a preview is used once');
  const list = await R.mine('u1');
  assert.deepEqual(list.items.map((x) => x.id), ['R-128'], 'pull requests are not listed');
});

test('at most five reports an hour, and a person without GitHub cannot send', async () => {
  let now = 1_000_000; R.setProblemReportsForTests(fakeGitHub().f, () => now);
  for (let i = 0; i < R.SEND_LIMIT; i++) await R.send('u1', R.preview('u1', input()).previewId);
  await assert.rejects(() => R.send('u1', R.preview('u1', input()).previewId), /report_limit/);
  now += 3_600_001;
  await R.send('u1', R.preview('u1', input()).previewId);
  await assert.rejects(() => R.send('u2', R.preview('u2', input()).previewId), /github_link_needed/);
});

test('a GitHub sign-in that stopped working is forgotten; unlink forgets it too', async () => {
  R.setProblemReportsForTests(async () => ({ ok: false, status: 401, json: async () => ({}) }));
  await assert.rejects(() => R.send('u1', R.preview('u1', input()).previewId), /github_link_needed/);
  assert.equal((await R.linkStatus('u1')).linked, null);
  const gh = fakeGitHub(); R.setProblemReportsForTests(gh.f);
  await R.startLink('u1'); await R.pollLink('u1'); await R.pollLink('u1');
  await R.unlink('u1');
  assert.equal((await R.linkStatus('u1')).linked, null);
});

test('without the app id the feature says it is not ready and asks GitHub nothing', async () => {
  const gh = fakeGitHub(); R.setProblemReportsForTests(gh.f);
  const saved = process.env.GIRRU_REPORTS_GITHUB_CLIENT_ID; delete process.env.GIRRU_REPORTS_GITHUB_CLIENT_ID;
  try {
    assert.equal((await R.linkStatus('u3')).ready, false);
    await assert.rejects(() => R.startLink('u3'), /reports_not_ready/);
    assert.equal(gh.calls.length, 0);
  } finally { process.env.GIRRU_REPORTS_GITHUB_CLIENT_ID = saved; }
});

test('agents prepare a draft only; it is read back and dropped after sending', async () => {
  R.setProblemReportsForTests(fakeGitHub().f);
  R.saveDraft('u1', { what: 'Memory page shows nothing', page: 'Memory' });
  assert.deepEqual(R.readDraft('u1'), { draft: { what: 'Memory page shows nothing', page: 'Memory' } });
  assert.deepEqual(R.readDraft('u2'), { draft: null });
  assert.throws(() => R.saveDraft('u1', { what: '' }), /report_what_missing/);
  R.dropDraft('u1');
  assert.deepEqual(R.readDraft('u1'), { draft: null });
});
