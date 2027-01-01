// BOT-CHAT-01: Chat › Bot lists the agents (main pinned, heads first), filters by department,
// opens the direct chat (or a new one) and keeps pins and hidden agents with Undo.
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('../../backend/node_modules/jsdom');
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Node: dom.window.Node, Event: dom.window.Event, MouseEvent: dom.window.MouseEvent, KeyboardEvent: dom.window.KeyboardEvent, IS_REACT_ACT_ENVIRONMENT: true });
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.window.navigator });
const React = require('../node_modules/react'); const { act } = React;
const { createRoot } = require('../node_modules/react-dom/client');
const { BotList, botGroups, selectedAgent } = require('../src/BotList.tsx');

const agent = (id, name, department, departmentId, mark = 'member', extra = {}) => ({ id, name, department, departmentId, mark, pinned: false, hidden: false, chat: null, ...extra });
const AGENTS = [
  agent('sara', 'Sara', 'Operations', null, 'main', { chat: { id: 'c-sara', preview: 'Sorted today', updatedAt: '2026-12-11T09:00:00Z' } }),
  agent('karim', 'Karim', 'Development', 'd-dev', 'head'),
  agent('jonas', 'Jonas', 'Development', 'd-dev', 'member', { chat: { id: 'c-jonas', preview: 'Fixed it', updatedAt: '2026-12-11T08:00:00Z', waiting: 2, running: true } }),
  agent('nora', 'Nora', 'Marketing', 'd-mk', 'head', { chat: { id: 'c-nora', preview: 'Draft ready', updatedAt: '2026-12-11T10:00:00Z' } }),
  agent('omar', 'Omar', 'Marketing', 'd-mk', 'member', { hidden: true }),
  agent('zed', 'Zed', null, null, 'member', { pinned: true }),
];
const DEPTS = [{ id: 'd-dev', name: 'Development', headId: 'karim' }, { id: 'd-mk', name: 'Marketing', headId: 'nora' }];

test('groups: main and pins first, hidden left out, a filter keeps the main agent', () => {
  let g = botGroups(AGENTS, '', false);
  assert.deepEqual(g.pinned.map(a => a.id), ['sara', 'zed']);
  assert.deepEqual(g.groups.map(([n, l]) => [n, l.map(a => a.id)]), [['Development', ['karim', 'jonas']], ['Marketing', ['nora']]]);
  g = botGroups(AGENTS, '', true);
  assert.deepEqual(g.groups[1][1].map(a => a.id), ['nora', 'omar'], 'Show hidden agents');
  g = botGroups(AGENTS, 'd-mk', false);
  assert.deepEqual(g.pinned.map(a => a.id), ['sara']);
  assert.deepEqual(g.groups.map(([, l]) => l.map(a => a.id)), [['nora']]);
  g = botGroups(AGENTS, '-', false);
  assert.deepEqual([...g.pinned, ...g.groups.flatMap(([, l]) => l)].map(a => a.id), ['sara', 'zed'], 'No department');
});

test('selected row: the agent of the open direct chat, or the agent of a new chat', () => {
  assert.equal(selectedAgent(AGENTS, undefined, 'c-nora', ''), 'nora');
  assert.equal(selectedAgent(AGENTS, undefined, null, 'karim'), 'karim');
  assert.equal(selectedAgent(AGENTS, { id: 'old', agentId: 'jonas', projectId: null }, 'old', ''), 'jonas', 'an earlier direct chat');
  assert.equal(selectedAgent(AGENTS, { id: 'p', agentId: 'jonas', projectId: 'p1' }, 'p', ''), null, 'a project chat is not Bot');
});

function harness() {
  let state = { conversations: [], activeId: null, agentId: '', agents: [] };
  const listeners = new Set();
  const calls = [];
  const controller = {
    subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn); },
    getSnapshot: () => state,
    open: async id => { calls.push(['open', id]); state = { ...state, activeId: id }; listeners.forEach(f => f()); },
    newChatIn: p => calls.push(['newChatIn', p]),
    selectAgent: id => { calls.push(['selectAgent', id]); state = { ...state, activeId: null, agentId: id }; listeners.forEach(f => f()); },
  };
  let agents = AGENTS.map(a => ({ ...a }));
  const client = { request: async r => {
    calls.push([r.method, r.path, r.body]);
    if (r.method === 'GET') return { status: 200, body: { agents, departments: DEPTS } };
    agents = agents.map(a => a.id === r.body.agentId ? { ...a, ...('pinned' in r.body ? { pinned: r.body.pinned } : {}), ...('hidden' in r.body ? { hidden: r.body.hidden } : {}) } : a);
    return { status: 200, body: { prefs: {} } };
  } };
  return { controller, client, calls };
}
const settle = async () => { for (let i = 0; i < 4; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };

test('the list draws marks, opens chats, filters and hides with Undo', async t => {
  const { controller, client, calls } = harness();
  const opened = [];
  const container = document.createElement('div'); container.className = 'app-shell'; document.body.append(container);
  const root = createRoot(container);
  t.after(async () => { await act(async () => root.unmount()); container.remove(); });
  await act(async () => { root.render(React.createElement(BotList, { controller, client, onOpen: () => opened.push(1), onOpenAgent: id => opened.push(id) })); });
  await settle();
  const names = () => [...container.querySelectorAll('.bot-row')].map(r => r.dataset.name);
  assert.deepEqual(names(), ['Sara', 'Zed', 'Karim', 'Jonas', 'Nora']);
  const row = n => [...container.querySelectorAll('.bot-row')].find(r => r.dataset.name === n);
  assert.ok(row('Sara').querySelector('.bot-mark.main'), 'main agent star');
  assert.ok(row('Karim').querySelector('.bot-mark.head') && row('Nora').querySelector('.bot-mark.head'), 'head checks');
  assert.equal(row('Jonas').querySelector('.chat-row-waits').textContent, '2');
  assert.ok(row('Jonas').querySelector('.chat-row-working'));

  await act(async () => { row('Nora').click(); });
  assert.deepEqual(calls.filter(c => c[0] === 'open'), [['open', 'c-nora']]);
  assert.equal(row('Nora').getAttribute('aria-current'), 'true', 'selection is the row background');
  await act(async () => { row('Karim').click(); });
  assert.deepEqual(calls.slice(-2), [['newChatIn', ''], ['selectAgent', 'karim']], 'no direct chat yet: a new one with Karim');
  assert.equal(row('Karim').getAttribute('aria-current'), 'true');

  // Department filter.
  assert.equal(container.querySelector('.bot-filter > span').textContent, 'All departments', 'the label has its own box');
  await act(async () => { container.querySelector('.bot-filter').click(); });
  const menuItem = label => [...container.querySelectorAll('.bot-filter-menu button')].find(b => b.textContent.includes(label));
  assert.ok(menuItem('Show hidden agents (1)'));
  await act(async () => { menuItem('Marketing').click(); });
  assert.deepEqual(names(), ['Sara', 'Nora']);
  assert.equal(container.querySelector('.bot-filter-name > span').textContent, 'Marketing');
  assert.equal(container.querySelector('.bot-group[aria-expanded]'), null, 'no department heading when filtered');
  await act(async () => { container.querySelector('.bot-filter-clear').click(); });
  assert.deepEqual(names(), ['Sara', 'Zed', 'Karim', 'Jonas', 'Nora']);

  // Fold a department.
  const heading = [...container.querySelectorAll('button.bot-group')].find(b => b.textContent.includes('Development'));
  await act(async () => { heading.click(); });
  assert.deepEqual(names(), ['Sara', 'Zed', 'Nora']);
  await act(async () => { heading.click(); });

  // Keyboard: arrows move, Delete hides (with Undo), Enter opens.
  row('Karim').focus();
  await act(async () => { row('Karim').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); });
  assert.equal(document.activeElement, row('Jonas'));
  await act(async () => { row('Jonas').dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true })); });
  await settle();
  assert.deepEqual(calls.filter(c => c[0] === 'PUT').at(-1), ['PUT', '/api/chat/agents/prefs', { agentId: 'jonas', hidden: true }]);
  assert.ok(!names().includes('Jonas'));
  const undo = [...container.querySelectorAll('button')].find(b => b.textContent === 'Undo');
  assert.ok(undo, 'Undo notice');
  await act(async () => { undo.click(); });
  await settle();
  assert.deepEqual(calls.filter(c => c[0] === 'PUT').at(-1), ['PUT', '/api/chat/agents/prefs', { agentId: 'jonas', pinned: false, hidden: false }]);
  assert.ok(names().includes('Jonas'));

  // Right-click menu.
  await act(async () => { row('Nora').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 })); });
  const labels = [...document.querySelectorAll('.dk-menu button')].map(b => b.textContent);
  for (const l of ['Open chat', 'New chat with Nora', 'Open Nora’s profile', 'Pin to the top', 'Hide from this list']) assert.ok(labels.some(x => x.includes(l)), l);
  const pin = [...document.querySelectorAll('.dk-menu button')].find(b => b.textContent.includes('Pin to the top'));
  await act(async () => { pin.click(); });
  await settle();
  assert.deepEqual(calls.filter(c => c[0] === 'PUT').at(-1), ['PUT', '/api/chat/agents/prefs', { agentId: 'nora', pinned: true }]);
  assert.deepEqual([...container.querySelectorAll('section[aria-label="Pinned"] .bot-row')].map(r => r.dataset.name).sort(), ['Nora', 'Sara', 'Zed'], 'a pinned agent moves up');
});

test('the department filter fits a narrow sidebar: its menu wraps long names, its button shortens them', () => {
  const css = fs.readFileSync(path.join(__dirname, '../src/bot-list.css'), 'utf8');
  const rule = selector => css.split('\n').find(line => line.startsWith(`${selector} {`)) || '';
  assert.match(rule('.app-shell .bot-head .dk-popover'), /inline-size:min\(230px, 100%\)/, 'the menu is never wider than the sidebar');
  const name = rule('.app-shell .bot-filter-menu button > span:not(.bot-dept-tile)');
  assert.match(name, /overflow-wrap:anywhere/);
  assert.doesNotMatch(name, /nowrap|ellipsis/, 'a long name takes a second line');
  assert.match(rule('.app-shell .bot-filter > span, .app-shell .bot-filter-name > span'), /text-overflow:ellipsis/, 'the label ends in "…"');
  assert.match(rule('.app-shell .bot-filter > svg, .app-shell .bot-filter-name > svg'), /flex:none/, 'the icons stay whole');
});

test('empty: one sentence and Hire an agent', async t => {
  const { controller } = harness();
  const client = { request: async () => ({ status: 200, body: { agents: [], departments: [] } }) };
  let hired = 0;
  const container = document.createElement('div'); document.body.append(container);
  const root = createRoot(container);
  t.after(async () => { await act(async () => root.unmount()); container.remove(); });
  await act(async () => { root.render(React.createElement(BotList, { controller, client, onOpen: () => {}, onHire: () => hired++ })); });
  await settle();
  assert.match(container.textContent, /No agents yet/);
  await act(async () => { [...container.querySelectorAll('button')].find(b => b.textContent.includes('Hire an agent')).click(); });
  assert.equal(hired, 1);
});

test('contract: only the list and one pin/hide pass both gates; only shown fields come back', () => {
  const { allowedBotChat, botChatRoute, botChatResponse } = require('../src/bot-chat-contract.js');
  const { allowedRequest } = require('../src/session.ts');
  assert.equal(botChatRoute('/api/chat/agents'), true);
  assert.equal(allowedBotChat('GET', '/api/chat/agents'), true);
  assert.equal(allowedBotChat('GET', '/api/chat/agents', { x: 1 }), false);
  assert.equal(allowedBotChat('PUT', '/api/chat/agents/prefs', { agentId: 'nora', pinned: true }), true);
  assert.equal(allowedBotChat('PUT', '/api/chat/agents/prefs', { agentId: 'nora' }), false);
  assert.equal(allowedBotChat('PUT', '/api/chat/agents/prefs', { agentId: 'nora', pinned: 'yes' }), false);
  assert.equal(allowedBotChat('PUT', '/api/chat/agents/prefs', { agentId: 'nora', hidden: true, extra: 1 }), false);
  assert.equal(allowedBotChat('DELETE', '/api/chat/agents/prefs', { agentId: 'nora', hidden: true }), false);
  assert.equal(allowedRequest('GET', '/api/chat/agents'), true, 'the window gate');
  const out = botChatResponse('/api/chat/agents', 200, { agents: [{ id: 'nora', name: 'Nora', department: 'Marketing', departmentId: 'd', mark: 'head', pinned: true, hidden: false, secret: 'x', chat: { id: 'c', preview: 'p', updatedAt: 't', waiting: 2, extra: 1 } }, { id: '../bad' }], departments: [{ id: 'd', name: 'Marketing', headId: 'nora', x: 1 }] });
  assert.deepEqual(out, { agents: [{ id: 'nora', name: 'Nora', department: 'Marketing', departmentId: 'd', mark: 'head', pinned: true, hidden: false, chat: { id: 'c', preview: 'p', updatedAt: 't', waiting: 2 } }], departments: [{ id: 'd', name: 'Marketing', headId: 'nora' }] });
  assert.deepEqual(botChatResponse('/api/chat/agents', 403, { error: 'Bot chats are available to the owner.', code: 'forbidden' }), { error: 'Bot chats are available to the owner.', code: 'forbidden' });
});
