// SIGNIN-01 (D-ONE-SIGNIN): one sign-in in the Girru window. The Account step of "Set up Girru"
// (Create your account ⇄ Sign in), a returning sign-in with no second owner, and no sign-in in a
// plain web browser on this computer. Fictional data only.
globalThis.window = { location: { hash: '', pathname: '/', search: '', hostname: '127.0.0.1', origin: 'http://127.0.0.1:42522' }, history: { replaceState() {} } };
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { SessionClient } = require('../src/session.ts');
const { AuthBoundary } = require('../src/AuthBoundary.tsx');
const complete = { status: 200, body: { setupComplete: true, setupRequired: false, message: 'Setup already completed' } };
const render = client => renderToStaticMarkup(React.createElement(AuthBoundary, { client }, 'PRIVATE_SENTINEL'));
async function liveClient(reply = complete) {
  const client = new SessionClient({ live: async () => reply });
  client.selectMode('live'); await client.discoverSetup();
  return client;
}

test('a plain web browser on this computer gets no sign-in form: Girru signs in only in its window', async () => {
  delete globalThis.window.dproApp;
  const html = render(await liveClient());
  assert.match(html, /Open Girru on this computer/);
  assert.doesNotMatch(html, /type="password"|auth-email|Continue with Google|PRIVATE_SENTINEL/);
});

test('inside the Girru window: Sign in with email, password (show), no second owner, no technical lines', async () => {
  globalThis.window.dproApp = { onNavigate: () => () => {}, info: async () => ({}) };
  try {
    const html = render(await liveClient());
    assert.match(html, /aria-label="Sign in to Girru"/);
    assert.match(html, /<h2>Sign in<\/h2>/);
    assert.match(html, /id="auth-email"/); assert.match(html, /id="auth-password"/); assert.match(html, /aria-label="Show password"/);
    assert.match(html, /No account\? The owner adds you in People\./, 'a second owner cannot be created here');
    assert.doesNotMatch(html, /Create an account|setup-steps|Welcome to Girru|masked-only|Setup reports complete|Girru · Account/);
    assert.equal((html.match(/class="primary"/g) || []).length, 1, 'one main button');
  } finally { delete globalThis.window.dproApp; }
});

test('a server or remote Girru opened by its own address (not this computer) still signs in', async () => {
  globalThis.window.location.hostname = 'girru.example.invalid';
  try { assert.match(render(await liveClient()), /<h2>Sign in<\/h2>/); }
  finally { globalThis.window.location.hostname = '127.0.0.1'; }
});

test('source: one first page — Google decides new or existing (no new-or-already question); email and recovery key below; Terms before every new owner', () => {
  const auth = fs.readFileSync(path.join(__dirname, '../src/AuthBoundary.tsx'), 'utf8');
  assert.match(auth, /readSetupEntry\(\) === 'recover' \? 'recover' : 'join'/, 'a fresh install opens on the one Google page');
  assert.doesNotMatch(auth, /signin\.choose(New|Already)/, 'no new-or-already question');
  assert.match(auth, /writeSetupEntry\(null\); onGoogle\(\{ setupToken: code, unifiedWelcome: true \}\)/, 'the road after Google is decided from the account (setupRoad)');
  assert.match(auth, /writeSetupEntry\(null\); setMode\('create'\); \}\}>[^\n]{0,80}signin\.createWithEmail'/);
  assert.match(auth, /writeSetupEntry\('recover'\); setMode\('recover'\);/, 'an owner without a Girru account opens the work with the recovery key');
  const first = fs.readFileSync(path.join(__dirname, '../src/FirstRunSetup.tsx'), 'utf8');
  assert.match(first, /entry === 'recover' \? <UnlockSheet/, 'right after this computer’s sign-in, the unlock sheet opens');
  const en = JSON.parse(fs.readFileSync(path.join(__dirname, '../../../locales/en/signin.json'), 'utf8'));
  assert.equal(en.welcomeTitle, 'Welcome to Girru'); assert.equal(en.createWithEmail, 'Create your account with email'); assert.equal(en.useRecoveryKey, 'Use your recovery key');
  const start = fs.readFileSync(path.join(__dirname, '../src/ComputerStart.tsx'), 'utf8');
  assert.match(start, /hasOthers && !status\.workspaces\?\.length/, 'an account with other computers brings the work from them by itself');
  assert.match(auth, /client\.createOwnerAfterTerms\(/, 'an email owner reads and accepts the Terms first');
  const session = fs.readFileSync(path.join(__dirname, '../src/session.ts'), 'utf8');
  assert.match(session, /if\(pending\.owner\)\{this\.#publish\(\{\.\.\.this\.#state,legalConsent:undefined\}\);return this\.createOwner\(\{\.\.\.pending\.owner,legalAcceptance\}\);\}/);
});

test('Connect is a sheet in the Girru window (signed in or out); Uninstall Girru… sits in Settings › About for the owner', () => {
  const { ConnectSheet } = require('../src/ConnectSheet.tsx');
  const html = renderToStaticMarkup(React.createElement(ConnectSheet, { onClose() {} }));
  assert.match(html, /Connect to Girru on another computer/); assert.match(html, /id="connect-url"/);
  for (const file of ['PublicShell.tsx', 'SignedInShell.tsx']) assert.match(fs.readFileSync(path.join(__dirname, '../src', file), 'utf8'), /destination === 'connect'/, file);
  const settings = fs.readFileSync(path.join(__dirname, '../src/AppSettings.tsx'), 'utf8');
  assert.match(settings, /owner&&info\?\.connection==='local'&&typeof window!=='undefined'&&window\.dproApp\?\.uninstall&&<PreferenceRow title="Uninstall Girru"/);
});

test('a Girru on a server opened in the app without a setup link asks for the private link; a plain browser does not', async () => {
  const required = { status: 200, body: { setupComplete: false, setupRequired: true, message: 'Setup required' } };
  globalThis.window.dproApp = { onNavigate: () => () => {}, info: async () => ({}) };
  try {
    const html = render(await liveClient(required));
    assert.match(html, /Private setup link or code/); assert.match(html, /id="setup-code"/);
    assert.doesNotMatch(html, /id="owner-password"/, 'no account form before a valid code');
  } finally { delete globalThis.window.dproApp; }
  assert.match(render(await liveClient(required)), /Open Girru on this computer/);
});

test('one step bar: the join road uses the same dots and starts with Account; kinds have icons; Skip for now is the main button', () => {
  const { SetupRoad } = require('../src/ComputerStart.tsx');
  const road = renderToStaticMarkup(React.createElement(SetupRoad, { at: 3 }));
  assert.match(road, /<ol class="setup-steps computer-join-steps"/); assert.match(road, /data-done="true">Account</); assert.match(road, /aria-current="step">New or Same as</);
  assert.doesNotMatch(road, /Sign in/);
  const { KindStep } = require('../src/CompanyWizard.tsx'); const { COMPANY_KIND_CHOICES } = require('../src/company-kinds.js');
  const kinds = renderToStaticMarkup(React.createElement(KindStep, { workspaceType: 'company', kinds: COMPANY_KIND_CHOICES, more: 0, query: '', busy: false, onQuery() {}, onMore() {}, onBack() {}, onDone() {} }));
  assert.equal((kinds.match(/class="setup-kind-icon"/g) || []).length, COMPANY_KIND_CHOICES.length + 2, 'every kind, Office and Other have an icon');
  assert.match(fs.readFileSync(path.join(__dirname, '../src/PhonePairing.tsx'), 'utf8'), /className="primary" onClick=\{onSkip\}>Skip for now</);
});
