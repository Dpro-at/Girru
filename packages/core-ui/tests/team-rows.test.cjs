require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('../node_modules/react');
const { renderToStaticMarkup } = require('../node_modules/react-dom/server');
const { TeamRows, NumberPick, daysLeft } = require('../src/TeamSettings.tsx');

const now = Date.UTC(2026, 11, 15, 12);
const view = {
  ready: { online: true, server: true, admin: true, keyKept: true },
  projects: [{ id: 'p-web', name: 'Website relaunch' }, { id: 'p-shop', name: 'Shop' }],
  members: [{ fingerprint: 'fp-sample', name: 'Sample Member', all: null, projects: { 'p-web': 'write', 'p-shop': 'read' }, since: now - 86_400_000 }],
  invites: [
    { inviteId: 'inv-sent', name: 'Sent Person', state: 'open', expiresAt: now + 2 * 86_400_000, waiting: false },
    { inviteId: 'inv-wait', name: 'Waiting Person', state: 'claimed', expiresAt: now + 86_400_000, waiting: true },
  ],
};
const rows = (pick = null) => renderToStaticMarkup(React.createElement(TeamRows, {
  view, pick, now, onPick() {}, onCopy() {}, onCancel() {}, onRemove() {}, onMenu() {},
  memberItems: () => [], inviteItems: () => [], waiting: i => React.createElement('span', { 'data-confirm': i.inviteId }),
}));

test('waiting people come first, then links sent, then the team (board ST2t)', () => {
  const html = rows();
  const wait = html.indexOf('Waiting Person'), sent = html.indexOf('Sent Person'), member = html.indexOf('Sample Member');
  assert.ok(wait >= 0 && sent > wait && member > sent, 'order: waiting, sent, member');
  assert.match(html, /data-confirm="inv-wait"/, 'a waiting person is let in from their own row');
  assert.doesNotMatch(html, /data-confirm="inv-sent"/);
});

test('states and actions are icons with tooltips', () => {
  const html = rows('fp-sample');
  assert.match(html, /title="Waiting for you to let in"/);
  assert.match(html, /title="Link sent · 2 days left"/);
  assert.match(html, /title="In the team"/);
  assert.match(html, /aria-label="Copy link"/);
  assert.match(html, /aria-label="Cancel this link"/);
  assert.match(html, /aria-label="More"/);
  assert.match(html, /aria-selected="true"/);
  assert.match(html, /Website relaunch, Shop/, 'a member line names their projects');
  assert.doesNotMatch(html, /Until |Links</, 'no old date text or Links heading');
});

test('days left counts whole days and never shows 0 while the link works', () => {
  assert.equal(daysLeft(now + 2 * 86_400_000, now), 2);
  assert.equal(daysLeft(now + 60_000, now), 1);
  assert.equal(daysLeft(now + 36 * 3_600_000, now), 2);
});

test('the number choice shows three two-digit numbers and keeps Let in off until a number and the password are given', () => {
  const pick = (value, password) => renderToStaticMarkup(React.createElement(NumberPick, {
    name: 'Waiting Person', numbers: [7, 42, 93], value, onPick() {}, password, onPassword() {}, busy: false, error: null, onLetIn() {},
  }));
  const off = pick(null, '');
  assert.match(off, />07<.*>42<.*>93</s);
  assert.match(off, /The number on Waiting Person(&#x27;|')s screen:/);
  assert.match(off, /<button type="submit" class="primary" disabled="">Let in<\/button>/);
  assert.match(pick(42, 'fixture-only'), /<button type="submit" class="primary">Let in<\/button>/);
  assert.match(pick(42, 'fixture-only'), /aria-checked="true"[^>]*>42</);
});

test('unlocked for the session, Let in needs only the number', () => {
  const html = renderToStaticMarkup(React.createElement(NumberPick, {
    name: 'Waiting Person', numbers: [7, 42, 93], value: 42, onPick() {}, password: '', onPassword() {}, needPassword: false, busy: false, error: null, onLetIn() {},
  }));
  assert.doesNotMatch(html, /type="password"/);
  assert.match(html, /<button type="submit" class="primary">Let in<\/button>/);
});
