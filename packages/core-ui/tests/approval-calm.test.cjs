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
const { ApprovalCard, MomentsContext, calmAsk, SETTLE_MS, useApprovalDock } = require('../src/ChatMoments.tsx');
const CID = '3f0c2b6e-1d2a-4f4e-9b1a-6c7d8e9f0a1b';
const HASH = 'a'.repeat(64);

/** A fake session client; `byId` gives each request its own command (the stored request, as the server keeps it). */
function fakeClient(tool = 'run_command_owner', params = { command: 'npm test' }, byId = { a2: { command: 'npm run lint' }, a3: { command: 'npm run build' } }) {
  const sent = [];
  return { sent, request: async req => {
    sent.push(req);
    const id = req.path.split('/')[3];
    if (req.method === 'GET') return { status: 200, body: { approval: { id, toolName: tool, sessionId: CID, status: 'pending', paramsHash: HASH, params: byId[id] ?? params, agentId: 'lead', category: 'other' } } };
    return { status: 200, body: {} };
  } };
}
const button = (c, label) => [...c.querySelectorAll('button')].find(b => b.textContent === label || b.getAttribute('aria-label') === label);
/** The chat's dock, the same hook ChatView uses. */
function Harness({ client, calls }) {
  const [el, setEl] = React.useState(null); const dock = useApprovalDock(el);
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
  assert.deepEqual([cmd.question, cmd.main, cmd.other, cmd.show], ['Run this command now?', 'Run', 'Not now', 'the whole command']);
  const file = calmAsk({ who: 'Main Agent', what: 'Write a file', command: null, file: 'test/paging.test.mjs' });
  assert.deepEqual([file.recap, file.question, file.main, file.other], ['Main Agent wants to change test/paging.test.mjs.', 'Make this change?', 'Allow', 'Deny']);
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
  assert.equal(dockEl.querySelector('pre').textContent, 'npm test', 'a short command always shows before Run');
  assert.equal(c.querySelector('[data-tone="needs"]'), null, 'no amber card');
  await act(async () => { button(dockEl, 'Next request').click(); });
  assert.match(dockEl.textContent, /2 of 2/);
  assert.equal(button(dockEl, 'Run').disabled, true, 'a box that just took the place waits a moment before Run works');
  await act(async () => { await new Promise(r => setTimeout(r, SETTLE_MS + 50)); });
  await act(async () => { button(dockEl, 'Run').click(); }); await act(async () => {});
  const approve = client.sent.filter(r => r.method === 'POST');
  assert.deepEqual(approve.map(r => r.path), ['/api/approvals/a2/approve'], 'Run answers the request shown');
  assert.deepEqual(approve[0].body, { paramsHash: HASH }, 'it covers exactly the request that was read');
  assert.match(chat.textContent, /Allowed: run npm run lint/);
  assert.equal(dockEl.querySelectorAll('.approval-box').length, 1); assert.doesNotMatch(dockEl.textContent, /of 2/, 'the other ask is alone now');
});

test('a long command shows its first lines and says it is longer; the whole text is under Show', async t => {
  const long = ['echo 1', 'echo 2', 'echo 3', 'rm -rf build'].join('\n');
  const c = await mount(t, React.createElement(Harness, { client: fakeClient('run_command_owner', { command: long }), calls: [run('a1', long)] }));
  const dockEl = c.querySelector('.approval-dock');
  assert.equal(dockEl.querySelector('pre').textContent, 'echo 1\necho 2\necho 3…');
  assert.match(dockEl.textContent, /The command is longer: 4 lines; open it before you run it\./);
  await act(async () => { button(dockEl, 'Show the whole command').click(); });
  assert.ok([...dockEl.querySelectorAll('pre')].some(p => p.textContent === long));
});

test('the shown ask is kept by id: when another ask finishes, the one on screen stays', async t => {
  const client = fakeClient();
  const calls = [run('a1', 'npm test'), run('a2', 'npm run lint'), run('a3', 'npm run build')];
  const container = document.createElement('div'); document.body.append(container); const root = createRoot(container);
  t.after(async () => { await act(async () => root.unmount()); container.remove(); });
  await act(async () => { root.render(React.createElement(Harness, { client, calls })); }); await act(async () => {}); await act(async () => {});
  const dockEl = container.querySelector('.approval-dock');
  await act(async () => { button(dockEl, 'Next request').click(); });
  assert.match(dockEl.querySelector('pre').textContent, /npm run lint/);
  await act(async () => { root.render(React.createElement(Harness, { client, calls: calls.slice(1) })); }); await act(async () => {});
  assert.match(dockEl.querySelector('pre').textContent, /npm run lint/, 'removing a1 does not move a3 under the pointer');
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
  assert.match(view, /<div className="approval-dock" ref=\{setDockEl\}\/>\s*\{readOnlyHere && company \? <ReadOnlyLine company=\{company\}\/> : <>\s*<form className="chat-composer"/);
  assert.match(view, /dock: approvalDock/);
  const css = fs.readFileSync(path.join(__dirname, '../src/styles.css'), 'utf8');
  assert.match(css, /\.app-shell \.approval-box \{/);
});

test('Show stays open for the same kind of ask (CH16 rule 5)', async t => {
  const { shownKinds } = require('../src/ChatMoments.tsx'); shownKinds.clear();
  const long = ['echo 1', 'echo 2', 'echo 3', 'echo 4'].join('\n');
  const first = await mount(t, React.createElement(Harness, { client: fakeClient('run_command_owner', { command: long }, {}), calls: [run('a1', long)] }));
  await act(async () => { button(first.querySelector('.approval-dock'), 'Show the whole command').click(); });
  const second = await mount(t, React.createElement(Harness, { client: fakeClient('run_command_owner', { command: long }, {}), calls: [run('b1', long)] }));
  assert.ok(button(second.querySelector('.approval-dock'), 'Hide the whole command'), 'the next command ask opens with its details shown');
});

test('a request that needs your code shows the six boxes inside the box, not a separate sheet', async t => {
  const base = fakeClient('telegram_send', { text: 'hi' }, {});
  const client = { sent: base.sent, getSnapshot: () => ({ epoch: 1, phase: 'authenticated' }), subscribe: () => () => {}, request: async req => { const r = await base.request(req); if (req.method === 'GET') r.body.approval.verificationRequired = true; return r; } };
  const call = { id: 'm1', name: 'telegram_send', input: '{}', running: false, approvalId: 'a9' };
  const c = await mount(t, React.createElement(MomentsContext.Provider, { value: { client, conversationId: CID } }, React.createElement(ApprovalCard, { call, who: 'Main Agent' })));
  await act(async () => { button(c, 'Allow').click(); }); await act(async () => {});
  assert.ok(c.querySelector('.approval-box .verification-inline'), 'the code is asked inside the box');
  assert.equal(c.querySelector('dialog.code-sheet'), null);
  assert.equal(c.querySelector('.approval-box-buttons'), null, 'the box shows one thing to do: the code');
  assert.equal(base.sent.filter(r => r.path.endsWith('/approve')).length, 0, 'nothing is allowed before the code');
});

// CHAT-FOLDER-ASK-01 (CH15): an agent asks to add a folder — the full path, the reason, and "Read only instead".
test('a folder ask names the full path and why; Read only instead narrows it on the server, then Allow covers the read ask', async t => {
  const { folderWords } = require('../src/ChatMoments.tsx');
  const w = folderWords('Main Agent', { path: '/Users/me/design-kit', write: true, reason: 'It holds the shared icons.' });
  assert.deepEqual([w.recap, w.question, w.main, w.other], ['Main Agent needs /Users/me/design-kit, which is outside this chat’s folder. It holds the shared icons.', 'Let Main Agent read and write in design-kit?', 'Allow', 'Deny']);
  assert.equal(folderWords('Main Agent', { path: '/x/kit', write: false, reason: '' }).question, 'Let Main Agent read kit?');
  const READ = 'b'.repeat(64); const sent = []; let access = 'write';
  const client = { sent, request: async req => {
    sent.push(req);
    const approval = () => ({ id: 'f1', toolName: 'chat_add_folder', sessionId: CID, status: 'pending', paramsHash: access === 'write' ? HASH : READ, params: { path: '/Users/me/design-kit', access, reason: 'It holds the shared icons.' }, agentId: 'lead', category: 'other' });
    if (req.method === 'GET') return { status: 200, body: { approval: approval() } };
    if (req.path.endsWith('/request')) { access = req.body.request; return { status: 200, body: { approval: approval() } }; }
    return { status: 200, body: {} };
  } };
  const call = { id: 'f1', name: 'chat_add_folder', input: '{}', running: false, approvalId: 'f1' };
  const c = await mount(t, React.createElement(MomentsContext.Provider, { value: { client, conversationId: CID } }, React.createElement(ApprovalCard, { call, who: 'Main Agent' })));
  assert.match(c.textContent, /Main Agent needs \/Users\/me\/design-kit, which is outside this chat’s folder\./);
  assert.match(c.textContent, /Let Main Agent read and write in design-kit\?/);
  await act(async () => { button(c, 'Show the folder').click(); });
  assert.match(c.textContent, /Added to this chat’s project, so its other chats can use it too/);
  await act(async () => { button(c, 'Read only instead').click(); }); await act(async () => {});
  assert.deepEqual(sent.filter(r => r.method === 'POST').map(r => [r.path, r.body]), [['/api/approvals/f1/request', { paramsHash: HASH, request: 'read' }]]);
  assert.match(c.textContent, /Let Main Agent read design-kit\?/);
  assert.equal(button(c, 'Read only instead'), undefined, 'a read ask has no narrower choice');
  await act(async () => { button(c, 'Allow').click(); }); await act(async () => {});
  const approve = sent.filter(r => r.path.endsWith('/approve'));
  assert.deepEqual(approve.map(r => r.body), [{ paramsHash: READ }], 'Allow covers the narrowed request, not the first one');
});

test('a command in an added folder names that folder in full, from the stored request', () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/ChatMoments.tsx'), 'utf8');
  assert.match(src, /const place = addedFolder \?\?/);
  const cmd = calmAsk({ who: 'Main Agent', what: 'run ls', command: 'ls', place: '/Users/me/design-kit', hint: '' });
  assert.match(cmd.recap, /in \/Users\/me\/design-kit\./);
});

test('CH15 leftovers: Allow writing too, Read and write instead, Undo after Allow, a refused folder with OK', async t => {
  const { folderWords, FolderRefused } = require('../src/ChatMoments.tsx');
  const up = folderWords('Main Agent', { path: '/w/team-list', write: true, reason: '' }, true);
  assert.deepEqual([up.recap, up.question, up.main, up.other], ['Main Agent wants to write in team-list. You allowed reading only there.', 'Allow writing in team-list too?', 'Allow writing', 'Not now']);
  // A read ask offers Read and write instead (the owner's own choice); an allowed ask says so with Undo.
  const sent = []; let access = 'read'; let status = 'pending';
  const client = { sent, request: async req => {
    sent.push(req);
    const approval = () => ({ id: 'g1', toolName: 'chat_add_folder', sessionId: CID, status, paramsHash: HASH, params: { path: '/w/team-list', access, reason: 'Read the code.' }, agentId: 'lead', category: 'other' });
    if (req.method === 'GET') return { status: 200, body: { approval: approval() } };
    if (req.path.endsWith('/request')) { access = req.body.request; return { status: 200, body: { approval: approval() } }; }
    if (req.path.endsWith('/approve')) { status = 'approved'; return { status: 200, body: {} }; }
    return { status: 200, body: {} };
  } };
  const removed = [];
  const folders = [{ path: '/w/team-list', write: true, addedBy: 'lead' }];
  const call = { id: 'g1', name: 'chat_add_folder', input: JSON.stringify({ path: '/w/team-list', access: 'read', reason: 'Read the code.' }), running: false, approvalId: 'g1' };
  const c = await mount(t, React.createElement(MomentsContext.Provider, { value: { client, conversationId: CID, projectFolders: folders, onRemoveFolder: async p => { removed.push(p); return true; } } }, React.createElement(ApprovalCard, { call, who: 'Main Agent' })));
  await act(async () => { button(c, 'Read and write instead').click(); }); await act(async () => {});
  assert.equal(sent.find(r => r.path.endsWith('/request')).body.request, 'write');
  await act(async () => { button(c, 'Allow').click(); }); await act(async () => {});
  assert.match(c.textContent, /You allowed: team-list added to this project · read and write/);
  await act(async () => { button(c, 'Undo').click(); }); await act(async () => {});
  assert.deepEqual(removed, ['/w/team-list']);
  assert.match(c.textContent, /no longer in this project\. The files stay\./);
  // Refused by Girru: one calm box with OK, never an ask; other errors stay a plain tool row.
  const refused = { id: 'r1', name: 'chat_add_folder', input: JSON.stringify({ path: '/Users/me/.ssh', access: 'read', reason: 'x' }), output: 'Folder not asked for: that folder holds keys or passwords. Do not ask for it again.', isError: true, running: false };
  const r = await mount(t, React.createElement(FolderRefused, { call: refused, who: 'Main Agent' }));
  assert.match(r.textContent, /Main Agent asked for \/Users\/me\/\.ssh\. That folder holds keys or passwords: Girru never gives that to agents, so it was not asked of you\./);
  assert.equal(r.querySelectorAll('button').length, 1);
  await act(async () => { button(r, 'OK').click(); });
  assert.match(r.textContent, /^Not asked: \/Users\/me\/\.ssh\./);
  const other = await mount(t, React.createElement(FolderRefused, { call: { ...refused, output: 'Folder not asked for: the owner already said no.' } }));
  assert.equal(other.textContent, '');
});

test('CH16 file change: first changed lines always show, Open in Changes shows the waiting change before it is applied; a no to a command says not now', async t => {
  const { reviewDiff, editReview } = require('../src/edit-review.ts');
  const { PanesController } = require('../src/panes.ts');
  const before = 'a\nb\nc\n', after = 'a\nB\nc\nd\n';
  const r = editReview('edit', { path: 'src/x.ts', before, after });
  const d = reviewDiff(r);
  assert.match(d.diff, /^@@ -\d+,\d+ \+\d+,\d+ @@\n/); assert.match(d.diff, /\n-b\n/); assert.match(d.diff, /\n\+B/); assert.ok(d.added >= 1 && d.removed >= 1);
  const panes = new PanesController({ request: async () => { throw new Error('a waiting change is never fetched'); } });
  panes.openProposed({ path: r.path, diff: d.diff, truncated: false, binary: false, hidden: false }, d.added, d.removed);
  const s = panes.getSnapshot();
  assert.equal(s.proposed.path, 'src/x.ts'); assert.equal(s.diffs['src/x.ts'].phase, 'ready'); assert.equal(s.changes.data.changes[0].path, 'src/x.ts');
  await panes.loadChanges(); await panes.toggleDiff('src/x.ts'); await panes.toggleDiff('src/x.ts');
  assert.equal(panes.getSnapshot().diffs['src/x.ts'].phase, 'ready', 'closing and opening uses the same waiting diff');
  panes.clearReply(); assert.equal(panes.getSnapshot().proposed, undefined);
  // In the box: the first changed lines always, and Open in Changes hands the exact review to the side panel.
  const opened = [];
  const client = { request: async req => (req.method === 'GET' ? { status: 200, body: { approval: { id: 'e1', toolName: 'edit', sessionId: CID, status: 'pending', paramsHash: HASH, params: { path: 'src/x.ts', before, after }, agentId: 'lead', category: 'files' } } } : { status: 200, body: {} }) };
  const call = { id: 'e1', name: 'edit', input: '{}', running: false, approvalId: 'e1' };
  const c = await mount(t, React.createElement(MomentsContext.Provider, { value: { client, conversationId: CID, onOpenProposed: rv => opened.push(rv.path) } }, React.createElement(ApprovalCard, { call, who: 'Main Agent' })));
  assert.match(c.querySelector('.approval-file-first pre').textContent, /^- b[\s\S]*\+ B/);
  await act(async () => { button(c, 'Open in Changes').click(); });
  assert.deepEqual(opened, ['src/x.ts']);
  const src = fs.readFileSync(path.join(__dirname, '../src/ChatMoments.tsx'), 'utf8');
  assert.match(src, /`You said not now: \$\{commandText\.split/);
});
