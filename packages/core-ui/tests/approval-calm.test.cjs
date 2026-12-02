// APPROVAL-CALM-01 (CH16, Mohamed 2026-12-03): every ask is one calm box — two sentences, one question, the recommended
// answer light and first, X = later (never a no), the exact request folded under "Show …", docked above the message box
// one at a time (1 of N), and a quiet line in the chat where it was asked.
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('../../backend/node_modules/jsdom');
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Event: dom.window.Event, MouseEvent: dom.window.MouseEvent, KeyboardEvent: dom.window.KeyboardEvent, IS_REACT_ACT_ENVIRONMENT: true });
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.window.navigator });
const React = require('../node_modules/react'); const { act } = React;
const { createRoot } = require('../node_modules/react-dom/client');
const { ApprovalCard, MomentsContext, calmAsk } = require('../src/ChatMoments.tsx');
const CID = '3f0c2b6e-1d2a-4f4e-9b1a-6c7d8e9f0a1b';
const HASH = 'a'.repeat(64);

function fakeClient(tool = 'run_command_owner', params = { command: 'npm test' }) {
  const sent = [];
  return { sent, request: async req => {
    sent.push(req);
    const id = req.path.split('/')[3];
    if (req.method === 'GET') return { status: 200, body: { approval: { id, toolName: tool, sessionId: CID, status: 'pending', paramsHash: HASH, params, agentId: 'lead', category: 'other' } } };
    return { status: 200, body: {} };
  } };
}
const button = (c, label) => [...c.querySelectorAll('button')].find(b => b.textContent === label || b.getAttribute('aria-label') === label);
/** The chat's dock registry, as ChatView keeps it. */
function Harness({ client, calls }) {
  const [el, setEl] = React.useState(null); const [ids, setIds] = React.useState([]); const [at, setAt] = React.useState(0);
  const dock = { el, ids, index: ids.length ? ((at % ids.length) + ids.length) % ids.length : 0,
    add: id => setIds(v => (v.includes(id) ? v : [...v, id])), remove: id => setIds(v => v.filter(x => x !== id)), step: by => setAt(i => i + by) };
  return React.createElement(MomentsContext.Provider, { value: { client, conversationId: CID, folder: '/work/team-list', dock } },
    React.createElement('div', { className: 'chat' }, calls.map(c => React.createElement(ApprovalCard, { key: c.id, call: c, who: 'Main Agent' }))),
    React.createElement('div', { className: 'approval-dock', ref: setEl }));
}
async function mount(t, el) {
  const container = document.createElement('div'); document.body.append(container); const root = createRoot(container);
  t.after(async () => { await act(async () => root.unmount()); container.remove(); });
  await act(async () => { root.render(el); }); await act(async () => {}); await act(async () => {});
  return container;
}
const run = (id, command) => ({ id, name: 'run_command_owner', input: JSON.stringify({ command }), running: false, approvalId: id });

test('the words: two sentences, one question, the light answer first; each kind its own', () => {
  const cmd = calmAsk({ who: 'Main Agent', what: 'run npm test', command: 'npm test', place: 'team-list', hint: 'Runs the tests; changes no files.' });
  assert.equal(cmd.recap, 'Main Agent wants to run a command in team-list. Runs the tests; changes no files.');
  assert.deepEqual([cmd.question, cmd.main, cmd.other, cmd.show], ['Run this command now?', 'Run', 'Not now', 'the command']);
  const file = calmAsk({ who: 'Main Agent', what: 'Write a file', command: null, file: 'test/paging.test.mjs' });
  assert.deepEqual([file.recap, file.question, file.main, file.other], ['Main Agent wants to change paging.test.mjs. Nothing else changes.', 'Make this change?', 'Allow', 'Deny']);
  const hand = calmAsk({ who: 'The lead', what: 'hand this to QA Tester', command: null, hand: true });
  assert.equal(hand.question, 'Hand this part to QA Tester?');
  const other = calmAsk({ who: 'Main Agent', what: 'Send a message', command: null });
  assert.deepEqual([other.question, other.main, other.other], ['Allow this once?', 'Allow', 'Deny']);
});

test('docked: the chat keeps a quiet line, the box sits in the dock, one at a time with 1 of N; the command stays folded', async t => {
  const client = fakeClient();
  const c = await mount(t, React.createElement(Harness, { client, calls: [run('a1', 'npm test'), run('a2', 'npm run lint')] }));
  const chat = c.querySelector('.chat'); const dockEl = c.querySelector('.approval-dock');
  assert.equal(chat.querySelector('.approval-box'), null, 'no box inside the conversation');
  assert.equal(chat.querySelectorAll('.approval-wait').length, 2, 'one quiet line per ask');
  assert.equal(dockEl.querySelectorAll('.approval-box').length, 1, 'one box at a time');
  assert.match(dockEl.textContent, /1 of 2/);
  assert.equal(dockEl.querySelector('pre'), null, 'the exact command is folded');
  assert.equal(c.querySelector('[data-tone="needs"]'), null, 'no amber card');
  await act(async () => { button(dockEl, 'Show the command').click(); });
  assert.equal(dockEl.querySelector('pre').textContent, 'npm test');
  await act(async () => { button(dockEl, 'Next request').click(); });
  assert.match(dockEl.textContent, /2 of 2/);
  await act(async () => { button(dockEl, 'Run').click(); }); await act(async () => {});
  const approve = client.sent.filter(r => r.method === 'POST');
  assert.deepEqual(approve.map(r => r.path), ['/api/approvals/a2/approve'], 'Run answers the request shown');
  assert.deepEqual(approve[0].body, { paramsHash: HASH }, 'it covers exactly the request that was read');
  assert.match(chat.textContent, /Allowed: run npm run lint/);
  assert.equal(dockEl.querySelectorAll('.approval-box').length, 1); assert.doesNotMatch(dockEl.textContent, /of 2/, 'the other ask is alone now');
});

test('X is later: nothing is sent, the box leaves the dock, Answer now brings it back; Esc does the same', async t => {
  const client = fakeClient();
  const c = await mount(t, React.createElement(Harness, { client, calls: [run('a1', 'npm test')] }));
  const dockEl = c.querySelector('.approval-dock');
  await act(async () => { button(dockEl, 'Later').click(); });
  assert.equal(dockEl.querySelector('.approval-box'), null);
  assert.equal(client.sent.filter(r => r.method === 'POST').length, 0, 'later never denies');
  assert.match(c.querySelector('.approval-wait').textContent, /Waits for you/);
  await act(async () => { button(c, 'Answer now').click(); });
  const box = dockEl.querySelector('.approval-box'); assert.ok(box);
  await act(async () => { box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
  assert.equal(dockEl.querySelector('.approval-box'), null);
  assert.equal(client.sent.filter(r => r.method === 'POST').length, 0);
});

test('wiring: ChatView keeps the dock above the message box; the amber frame is gone from asks', () => {
  const view = fs.readFileSync(path.join(__dirname, '../src/ChatView.tsx'), 'utf8');
  assert.match(view, /<div className="approval-dock" ref=\{setDockEl\}\/>\s*<form className="chat-composer"/);
  assert.match(view, /dock: approvalDock/);
  const css = fs.readFileSync(path.join(__dirname, '../src/styles.css'), 'utf8');
  assert.match(css, /\.app-shell \.approval-box \{/);
});
