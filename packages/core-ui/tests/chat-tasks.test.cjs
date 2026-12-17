// CHAT-TASKS-01 (CH14, Mohamed 2026-12-02): tasks live in the side panel's Tasks tab; a task is one reply's plan;
// the reply keeps one line that opens the tab on it; waits mark the open task; finished tasks fold (D4); sessions this
// chat started are listed "from" them (D2); the tab never switches by itself (D1, a dot instead).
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
const { ChatTasksPanel, StepCard, TaskLine, tasksOfTurns, taskSummary, checklistText } = require('../src/ChatTasks.tsx');

const planCall = steps => ({ id: Math.random().toString(36).slice(2), name: 'plan_steps', input: JSON.stringify({ steps }), running: false });
const user = (key, content) => ({ key, role: 'user', content, parts: [], status: 'complete', runId: null, durationMs: null });
const reply = (key, steps, status = 'complete') => ({ key, role: 'assistant', content: '', parts: [{ kind: 'tools', step: 0, calls: [planCall(steps)] }], status, runId: null, durationMs: null });
const turns = [
  user('u1', 'Fix the paging'), reply('r1', [{ title: 'Read', status: 'done' }, { title: 'Fix', status: 'done' }, { title: 'Test', status: 'skipped' }]),
  user('u2', 'Add a test for 100 agents'), reply('r2', [{ title: 'Write the test', status: 'done' }, { title: 'Run it', status: 'active' }, { title: 'Check paging', status: 'pending', parent: 2 }, { title: 'Commit', status: 'pending' }], 'running'),
];
async function mount(t, el) {
  const container = document.createElement('div'); document.body.append(container); const root = createRoot(container);
  t.after(async () => { await act(async () => root.unmount()); container.remove(); });
  await act(async () => { root.render(el); });
  return { container, root };
}
const button = (c, label) => [...c.querySelectorAll('button')].find(b => b.textContent.startsWith(label) || b.getAttribute('aria-label') === label);

test('a task per plan, newest first; working, done, waits; its words', () => {
  const tasks = tasksOfTurns(turns, () => 'Main Agent');
  assert.deepEqual(tasks.map(t => [t.id, t.state, t.done, t.total]), [['r2', 'working', 1, 3], ['r1', 'done', 2, 3]]);
  assert.equal(tasks[0].title, 'Add a test for 100 agents');
  assert.equal(taskSummary(tasks[0]), '1 of 3 · Working now: Run it');
  assert.equal(tasksOfTurns(turns, () => 'Main Agent', 1)[0].state, 'waits', 'something waits in the chat: the open task waits for you');
  assert.equal(taskSummary(tasksOfTurns(turns, () => 'x', 1)[0]), '1 of 3 · waits for you');
  assert.equal(checklistText(tasks[1]), 'Fix the paging\n- [x] Read\n- [x] Fix\n- [-] Test');
});

test('the task line opens the Tasks tab on its task', async t => {
  const opened = [];
  const [task] = tasksOfTurns(turns, () => 'Main Agent');
  const { container } = await mount(t, React.createElement(TaskLine, { task, onOpen: id => opened.push(id) }));
  assert.match(container.textContent, /Add a test for 100 agents1 of 3 · Working now: Run it/);
  await act(async () => { container.querySelector('button').click(); });
  assert.deepEqual(opened, ['r2']);
});

test('CHAT-TIDY-01: the step card under the message — rows with neutral marks, folds when done, opens the Tasks tab', async t => {
  const opened = [];
  const [working, done] = tasksOfTurns(turns, () => 'Main Agent');
  const { container } = await mount(t, React.createElement(StepCard, { task: working, live: true, onOpen: id => opened.push(id) }));
  assert.deepEqual([...container.querySelectorAll('.step-card-list li')].map(li => li.dataset.state), working.steps.map(s => s.status));
  assert.equal(container.querySelector('li[data-state="active"] .step-card-who').textContent, 'Main Agent', 'who works on the step now');
  assert.equal(container.querySelector('li[data-state="active"] .task-dot').dataset.state, 'active', 'a neutral spinning ring, no orb');
  await act(async () => { button(container, 'Open in Tasks').click(); });
  assert.deepEqual(opened, ['r2']);
  const waits = tasksOfTurns(turns, () => 'Main Agent', 1)[0];
  const w = await mount(t, React.createElement(StepCard, { task: waits, live: true }));
  assert.equal(w.container.querySelector('li[data-state="you"] .step-card-who').textContent, 'needs you');
  let slot = null;
  const ws = await mount(t, React.createElement(StepCard, { task: waits, live: true, askSlot: el => { slot = el; } }));
  assert.equal(slot, ws.container.querySelector('li[data-state="you"] .step-card-ask'), 'D2: the ask goes inside the waiting step');
  assert.equal(w.container.querySelector('.step-card-ask'), null, 'no place without askSlot');
  const f = await mount(t, React.createElement(StepCard, { task: done, live: false, ms: 360000 }));
  assert.match(f.container.textContent, /^Done · 3 steps · 6m/);
  await act(async () => { f.container.querySelector('.step-card-fold').click(); });
  assert.equal(f.container.querySelectorAll('.step-card-list li').length, 3, 'opens to the steps again');
  await act(async () => { button(f.container, 'Fold').click(); });
  assert.ok(f.container.querySelector('.step-card-fold'));
});

test('the tab: Now with steps, a selected step, Done folded, sessions from this chat, Stop, Go to it, Skip drafts', async t => {
  const went = [], drafts = []; let stopped = 0;
  const own = tasksOfTurns(turns, () => 'Main Agent');
  const fromSession = { id: 'x1', chatId: 'c2', from: 'Release notes', title: 'Write the notes', who: 'Writer', state: 'working', steps: [{ title: 'Read PRs', status: 'done' }, { title: 'Group', status: 'active' }], done: 1, total: 2 };
  const { container } = await mount(t, React.createElement(ChatTasksPanel, { tasks: [...own, fromSession], onGoTo: id => went.push(id), onDraft: d => drafts.push(d), onStop: () => stopped++ }));
  const groups = [...container.querySelectorAll('.tasks-group')].map(g => g.textContent);
  assert.deepEqual(groups, ['Now', 'Running now', 'Done in this chat · 1']);
  assert.equal(container.querySelector('details.tasks-done').open, false, 'finished tasks are folded (D4)');
  assert.match(container.textContent, /From Release notes · Write the notes/);
  // Owner 2026-12-08: every card starts closed; a click opens it and closes the one that was open.
  assert.equal(container.querySelector('.task-card[data-open]'), null, 'cards start closed');
  const heads = () => [...container.querySelectorAll('.task-card-head')];
  await act(async () => { heads()[1].click(); });
  assert.equal(container.querySelectorAll('.task-card[data-open]').length, 1);
  await act(async () => { heads()[0].click(); });
  assert.equal(container.querySelectorAll('.task-card[data-open]').length, 1, 'opening one closes the other');
  const steps = container.querySelectorAll('.task-card[data-open] .task-steps li');
  assert.deepEqual([...steps].map(li => li.dataset.state), ['done', 'active', 'pending', 'pending']);
  assert.equal(steps[2].dataset.sub, 'true', 'a sub-step is drawn under its step');
  await act(async () => { steps[1].click(); });
  assert.match(container.querySelector('.task-step-detail').textContent, /Working now · Main Agent/);
  await act(async () => { button(container.querySelector('.task-step-detail'), 'Go to it in the chat').click(); });
  assert.deepEqual(went, ['r2']);
  // Right-click a step: Skip this step only drafts a message (never sends); Stop the task stops the chat's work.
  await act(async () => { steps[3].dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, clientX: 5, clientY: 5 })); });
  const menu = () => [...document.querySelectorAll('[role="menu"] button, .dk-menu button')];
  assert.ok(menu().some(b => /Copy as a checklist/.test(b.textContent)));
  await act(async () => { menu().find(b => /Skip this step/.test(b.textContent)).click(); });
  assert.deepEqual(drafts, ['Skip this step: Commit']);
  await act(async () => { container.querySelector('.task-card[data-open]').dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, clientX: 5, clientY: 5 })); });
  await act(async () => { menu().find(b => /Stop the task/.test(b.textContent)).click(); });
  assert.equal(stopped, 1);
});

test('empty tab: one sentence and one action; focus from a task line opens a finished task', async t => {
  let added = 0;
  const empty = await mount(t, React.createElement(ChatTasksPanel, { tasks: [], onAddToBoard: () => added++ }));
  assert.match(empty.container.textContent, /No tasks in this chat yetWhen work takes 3 or more steps the agent makes a plan, and it shows here\./);
  await act(async () => { button(empty.container, 'Add to board').click(); });
  assert.equal(added, 1);
  const own = tasksOfTurns(turns, () => 'Main Agent');
  const f = await mount(t, React.createElement(ChatTasksPanel, { tasks: own, focus: { id: 'r1', n: 1 } }));
  assert.equal(f.container.querySelector('details.tasks-done').open, true);
  assert.equal(f.container.querySelector('.task-card[data-open]').getAttribute('aria-label'), 'Task Fix the paging');
});

test('wiring: Details · Tasks · Changes · Files, ⌥⌘T, no list above the box, the board card in the tab, ui_open_panel only while live', () => {
  const v = fs.readFileSync(path.join(__dirname, '../src/ChatView.tsx'), 'utf8');
  assert.match(v, /\{ name: 'details', icon: 'info', label: 'Details' \},\n    \{ name: 'tasks', icon: 'list', label: 'Tasks'/);
  assert.match(v, /e\.altKey && e\.code === 'KeyT'\) \{ e\.preventDefault\(\); setPane\(p => \(p === 'tasks' \? null : 'tasks'\)\)/);
  assert.doesNotMatch(v, /<TaskList /);
  assert.match(v, /board=\{cardsCtl \? <ChatCards /);
  assert.match(v, /if \(!lastReply \|\| lastReply\.status !== 'running'\) return;/);
  assert.match(v, /dot: pane !== 'tasks' && tasksBusy/, 'D1: a dot, never a switch');
  // CHAT-ENV-ROWS: an agent opens the same two places as the Details rows (Library › Rules, the project Memory).
  assert.match(v, /if \(tab === 'rules' && project && onOpenProjectRules\) \{ onOpenProjectRules\(project\.id, null\);/);
  assert.match(v, /if \(tab === 'memory' && project && onOpenProjectMemory\) \{ onOpenProjectMemory\(\{ id: project\.id, slug: project\.slug \}\);/);
});

// CHAT-BG-01 / MEM-SIDE-01 (board CH15): Running now (renamed, same Stop), one quiet "N finished · M failed" line that
// opens Runs for this chat, and the chat's memory work; empty parts hide.
test('Running now, the ended line and the memory part', async t => {
  let opened = 0, stopped = '', checked = 0;
  const { container } = await mount(t, React.createElement(ChatTasksPanel, { tasks: [],
    running: [{ id: 'chat:r1', name: 'Cameron', about: 'board card · Chat texts', icon: 'board', onStop: () => { stopped = 'chat:r1'; } }],
    ended: { finished: 3, failed: 1, onOpen: () => { opened++; } },
    memory: { learned: 2, waiting: [{ id: 'm1', text: 'Bailey reviews every German part' }], onCheck: () => { checked++; } } }));
  const text = container.textContent;
  assert.match(text, /Running now/); assert.doesNotMatch(text, /Also running/);
  assert.match(text, /Cameron · board card · Chat texts/);
  assert.match(text, /3 finished · 1 failed/);
  assert.match(text, /Saved 2 notes from this chat/);
  assert.match(text, /Waits for you: “Bailey reviews every German part”/);
  await act(async () => { button(container, '3 finished').click(); });
  await act(async () => { button(container, 'Check').click(); });
  await act(async () => { container.querySelector('.task-running .row-tool').click(); });
  assert.deepEqual([opened, checked, stopped], [1, 1, 'chat:r1']);
});

test('nothing ran and nothing learned: the parts stay hidden', async t => {
  const { container } = await mount(t, React.createElement(ChatTasksPanel, { tasks: [], running: [], ended: { finished: 0, failed: 0 }, memory: { learned: 0, waiting: [] } }));
  assert.doesNotMatch(container.textContent, /Running now|finished|Memory/);
});

// CHAT-AUTO-LINE-01: a turn Girru started by itself reads as a quiet line, never as the owner's words.
test('automatic turns get plain words', () => {
  const { autoLineText } = require('../src/ChatView.tsx');
  assert.equal(autoLineText('Continue with the next open step of your plan.'), 'Continued by itself');
  assert.match(autoLineText('The session with id abc ended. Read its result with session_read'), /A session it started finished/);
  assert.match(autoLineText('The board card with id c1, started by itself, finished its run'), /A board card finished/);
});

// The Tasks tab and the side panel's branches read through the wire contract: both routes are allowed (read only)
// and every answer is cut to the reviewed fields. Before this the requests were refused and the tab stayed empty.
test('contract: /tasks and /branches are allowed read only and projected', () => {
  const { allowedConversation, conversationResponse } = require('../src/conversation-contract.js');
  const id = '5c4de91c-9f2f-4247-9bd5-08f77a5d1109';
  for (const r of ['tasks', 'branches']) {
    assert.equal(allowedConversation('GET', `/api/chat/conversations/${id}/${r}`), true, r);
    assert.equal(allowedConversation('POST', `/api/chat/conversations/${id}/${r}`, {}), false, r);
  }
  const t = conversationResponse(`/api/chat/conversations/${id}/tasks`, 200, { tasks: [{ id: 'msg-12345678', chatId: id, chatTitle: 'x', title: 'Do it', agentId: 'main', state: 'working', done: 1, total: 2, at: '2026-12-08', steps: [{ title: 'a', status: 'done', secret: 1 }] }],
    waits: 0, running: [{ id: 'chat:auto-1', kind: 'chat', title: 'Card', agentId: 'a1', agentName: 'Cameron', app: null, startedAt: 'x', sessionId: id, card: true, extra: 'no' }, { id: 'bad id', title: 'x' }], ended: { finished: 3, failed: 1 } });
  assert.equal(t.running.length, 1); assert.equal(t.running[0].extra, undefined); assert.equal(t.running[0].card, true);
  assert.deepEqual(t.ended, { finished: 3, failed: 1 }); assert.equal(t.tasks[0].steps[0].secret, undefined);
  const b = conversationResponse(`/api/chat/conversations/${id}/branches`, 200, { branches: [{ name: 'auto-steps', main: false, git: { branch: 'chat/x', token: 'no' }, pr: { number: 4, url: 'https://github.com/o/r/pull/4', state: 'open', title: 't' } }] });
  assert.equal(b.branches[0].git.branch, 'chat/x'); assert.equal(b.branches[0].git.token, undefined); assert.equal(b.branches[0].pr.number, 4);
  const { runsRoute } = require('../src/runs-contract.js');
  assert.ok(runsRoute(`/api/runs?place=finished&chat=${id}`), 'Runs accepts the chat filter');
});

test('task titles skip what Girru wrote itself', () => {
  const user = (key, content, runId = null) => ({ key, role: 'user', content, parts: [], status: 'complete', runId, durationMs: null });
  const reply = (key, steps) => ({ key, role: 'assistant', content: '', parts: [{ kind: 'tools', step: 0, calls: [planCall(steps)] }], status: 'complete', runId: null, durationMs: null });
  const tasks = tasksOfTurns([user('u1', 'Translate to German'), user('u2', 'Continue with the next open step of your plan.', 'auto-1'), reply('r1', [{ title: 'a', status: 'done' }, { title: 'b', status: 'active' }])], () => 'x');
  assert.equal(tasks[0].title, 'Translate to German');
});

test('board cards in the Tasks tab show their stage as a dot', () => {
  const { cardStage } = require('../src/ChatView.tsx');
  assert.equal(cardStage({ column: 'To do', done: false, archived: false }), 'todo');
  assert.equal(cardStage({ column: 'In progress', done: false, archived: false }), 'active');
  assert.equal(cardStage({ column: 'Review', done: false, archived: false }), 'review');
  assert.equal(cardStage({ column: 'Review', done: true, archived: false }), 'done');
  assert.equal(cardStage({ column: 'To do', done: false, archived: true }), 'archived');
});

test('CHAT-TIDY-01: Arabic steps read from the right; Running now uses the quiet ring, not the orb', () => {
  const React = require('react'); const { renderToStaticMarkup } = require('react-dom/server');
  const { StepCard } = require('../src/ChatTasks.tsx');
  const task = { id: 't', title: 'x', who: 'Main Agent', state: 'working', steps: [{ title: 'اقتراح ثلاثة أسماء', status: 'done' }, { title: 'اختيار أفضل اسم', status: 'active' }], done: 1, total: 2 };
  assert.match(renderToStaticMarkup(React.createElement(StepCard, { task, live: true })), /<section class="step-card" dir="rtl"/);
  const en = { ...task, steps: [{ title: 'Read', status: 'active' }] };
  assert.doesNotMatch(renderToStaticMarkup(React.createElement(StepCard, { task: en, live: true })), /dir="rtl"/);
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '../src/ChatTasks.tsx'), 'utf8');
  assert.doesNotMatch(src, /ChatOrb/);
});
