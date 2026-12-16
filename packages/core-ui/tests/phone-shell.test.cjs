// The computer's chat page inside the Girru phone app (girru-app://computer):
// the origin is accepted only with the app's shell object, no token or cookie
// leaves the page, and the page starts signed in with a placeholder.
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { SessionClient, createSameOriginTransport, isShellOrigin, SHELL_ORIGIN, SHELL_SESSION } = require('../src/session.ts');
const { localSessionKeep } = require('../src/local-session-keep.ts');

const user = { id: 'fiction-owner', username: 'Fiction', email: 'fiction@example.invalid', role: 'owner' };

test('the shell origin needs the shell object', () => {
  assert.equal(isShellOrigin(SHELL_ORIGIN, { platform: 'ios', bridge: 1 }), true);
  assert.equal(isShellOrigin(SHELL_ORIGIN, undefined), false);
  assert.equal(isShellOrigin('girru-app://evil', { platform: 'ios' }), false);
  assert.equal(isShellOrigin('https://computer', { platform: 'ios' }), false);
  assert.throws(() => createSameOriginTransport(SHELL_ORIGIN, fetch));
});

test('inside the app: no Authorization, no cookies, and the page starts signed in', async () => {
  globalThis.girruShell = Object.freeze({ platform: 'ios', bridge: 1 });
  try {
    const calls = [];
    const fetcher = async (url, init) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ user }), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    const keep = localSessionKeep('computer', SHELL_ORIGIN);
    assert.equal(keep.load(), SHELL_SESSION);
    const client = new SessionClient({ live: createSameOriginTransport(SHELL_ORIGIN, fetcher) });
    client.selectMode('live');
    assert.equal(await client.resume(keep), true);
    assert.equal(client.getSnapshot().phase, 'authenticated');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, `${SHELL_ORIGIN}/api/auth/me`);
    assert.equal(calls[0].init.credentials, 'omit');
    assert.equal(Object.keys(calls[0].init.headers).some((k) => k.toLowerCase() === 'authorization'), false);
  } finally { delete globalThis.girruShell; }
});

test('outside the app nothing changes', () => {
  assert.equal(localSessionKeep('computer', 'http://computer'), null);
  assert.equal(localSessionKeep('127.0.0.1', 'http://127.0.0.1:42522').load(), 'dpro-remembered-session');
});

test('the chat drawer gear asks the phone app to open its Settings, and only inside the app', () => {
  const { openPhoneSettings } = require('../src/phone-terminal-keys.ts');
  const sent = [];
  const ios = { girruShell: { platform: 'ios', bridge: 1 }, webkit: { messageHandlers: { girru: { postMessage: (m) => { sent.push(m); return Promise.resolve({ ok: true }); } } } } };
  assert.equal(openPhoneSettings(ios), true);
  assert.deepEqual(sent, [{ type: 'settings.open' }]);
  const out = [];
  const android = { girruShell: { platform: 'android', bridge: 1 }, girruNative: { postMessage: (m) => out.push(JSON.parse(m)) } };
  assert.equal(openPhoneSettings(android), true);
  assert.deepEqual(out, [{ method: 'settings.open', id: 'settings-open', args: {} }]);
  assert.equal(openPhoneSettings({ webkit: ios.webkit }), false, 'no app shell, no message');
  assert.equal(openPhoneSettings(undefined), false);
});

test('phone phase 1: the phone opens Chat, Approvals, Board and Agents, and nothing else', () => {
  const fs = require('node:fs'), path = require('node:path');
  const shell = fs.readFileSync(path.join(__dirname, '../src/SignedInShell.tsx'), 'utf8');
  assert.match(shell, /const PHONE_PAGES: readonly string\[\] = \['chat', 'approvals', 'board', 'agents'\];/);
  assert.match(shell, /if \(phone && !PHONE_PAGES\.includes\(page\)\) setPage\('chat'\)/);
  // The three pages sit before the computer-only block; Memory, Library, Store, Vault, Security, Settings stay inside it.
  const block = shell.indexOf('{!phone&&<>');
  for (const page of ['page-agents', 'page-board', 'page-approvals']) assert.ok(shell.indexOf(`className="page ${page}"`) < block, page);
  for (const page of ['page-reports', 'page-runs', 'page-library', 'page-store', 'page-vault', 'page-security', 'page-computers', 'page-settings']) assert.ok(shell.indexOf(`page ${page}`) > block, page);
  // The team is read only on the phone.
  const staff = fs.readFileSync(path.join(__dirname, '../src/StaffDirectory.tsx'), 'utf8');
  assert.match(staff, /owner=viewer&&!isPhoneShell\(\),hire=owner\?onHire:undefined/);
});

test('iPhone: the page draws the bottom bar, the app has no tab bar, and approving asks Face ID', () => {
  const fs = require('node:fs'), path = require('node:path');
  const shell = fs.readFileSync(path.join(__dirname, '../src/SignedInShell.tsx'), 'utf8');
  assert.match(shell, /girruShell\?\.platform === 'ios'/);
  assert.match(shell, /\{phone&&iosBar&&<nav className="phone-tabbar"/);
  // Android keeps its own tab bar for now, so its four places stay in the drawer.
  assert.match(shell, /\{!iosBar&&<nav className="phone-sections"/);
  const ios = path.join(__dirname, '../../mobile/ios');
  const main = fs.readFileSync(path.join(ios, 'App/Screens/MainTabs.swift'), 'utf8');
  assert.doesNotMatch(main, /TabView/);
  for (const gone of ['TasksScreen', 'TeamScreen', 'ApprovalsScreen']) assert.ok(!fs.existsSync(path.join(ios, `App/Screens/${gone}.swift`)), gone);
  const source = fs.readFileSync(path.join(ios, 'Web/SessionCoreUISource.swift'), 'utf8');
  assert.match(source, /isApprove\(method: m, path: p\), !\(await confirm\("Approve the request"\)\)/);
});
