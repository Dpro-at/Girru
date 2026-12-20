// CHAT-BUILD-01 stage 4 (CH8): the side panel — status line, parts with folds and order, the rail, the schedule.
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readPanel, movePart, DEFAULT_PANEL, scheduleWords, elapsed, undoTarget } = require('../src/ChatDetails.tsx');
const { allowedConversation: allow, conversationResponse: res } = require('../src/conversation-contract.js');
const CID = '3f0c2b6e-1d2a-4f4e-9b1a-6c7d8e9f0a1b';

test('panel layout: known parts only, missing ones added; parts move one place at a time', () => {
  assert.deepEqual(readPanel({ order: ['places', 'place', 'team', 'results', 'mcp', 'memory'] }).order, DEFAULT_PANEL.order, 'an existing default layout follows the new position');
  assert.deepEqual(DEFAULT_PANEL.order, ['place', 'team', 'places', 'results', 'mcp', 'memory'], 'the Memory and Rules rows after Team, From memory last');
  assert.deepEqual(readPanel({ order: ['places', 'mcp', 'nope', 'mcp'], folded: ['team', 'x'], hidden: ['results', 'y'] }), { order: ['places', 'mcp', 'place', 'team', 'results', 'memory'], folded: ['team'], hidden: ['results'] });
  assert.deepEqual(readPanel({ order: ['place', 'rules', 'team', 'results', 'memory', 'mcp'], folded: ['rules'] }), { order: ['place', 'team', 'places', 'results', 'mcp', 'memory'], folded: [], hidden: [] }, 'a layout from before the rows: rows after Team, From memory last, the old Rules part drops out');
  assert.equal(allow('PUT', '/api/chat/panel', { order: ['rules', 'memory'], folded: ['rules'] }), true);
  assert.deepEqual(readPanel(null).folded, ['memory'], 'From memory starts folded until the person opens it');
  assert.deepEqual(readPanel({ folded: [] }).folded, []);
  assert.deepEqual(movePart(['place', 'team'], 'team', -1), ['team', 'place']);
  assert.deepEqual(movePart(['place', 'team'], 'place', -1), ['place', 'team']);
});

test('schedule words read like a sentence', () => {
  assert.equal(scheduleWords({ every: 'daily', at: '09:00', weekday: null }), 'Runs every day at 09:00');
  assert.equal(scheduleWords({ every: 'weekly', at: '08:30', weekday: 1 }), 'Runs every Monday at 08:30');
  assert.equal(scheduleWords({ every: 'hourly', at: '00:15', weekday: null }), 'Runs every hour at :15');
});

test('contract: usage, team, schedule, stop and panel; a chat in the list carries its next scheduled run', () => {
  for (const k of ['usage', 'team', 'schedule']) assert.equal(allow('GET', `/api/chat/conversations/${CID}/${k}`, undefined), true, k);
  assert.equal(allow('POST', `/api/chat/conversations/${CID}/stop`, undefined), true);
  assert.equal(allow('PUT', `/api/chat/conversations/${CID}/schedule`, { every: 'daily', at: '09:00', message: 'Check' }), true);
  assert.equal(allow('PUT', `/api/chat/conversations/${CID}/schedule`, { every: 'daily', at: '9am', message: 'Check' }), false);
  assert.equal(allow('PUT', '/api/chat/panel', { order: ['team'], folded: [] }), true);
  assert.equal(allow('PUT', '/api/chat/panel', { order: ['nope'] }), false);
  const team = res(`/api/chat/conversations/${CID}/team`, 200, { team: [{ agentId: 'qa', agentName: 'QA', model: 'm', status: 'weird', at: 'x' }] }).team;
  assert.equal(team[0].status, 'failed', 'unknown states are never shown as working');
  const list = res('/api/chat/conversations', 200, { conversations: [{ id: CID, title: 't', agentId: null, projectId: null, pinned: false, preview: '', createdAt: '', updatedAt: '', schedule: { next: 'Tue 09:00', paused: false } }] }).conversations;
  assert.deepEqual(list[0].schedule, { next: 'Tue 09:00', paused: false });
});

test('running times read like a clock and never show for a bad or future start', () => {
  const t0 = Date.parse('2026-11-02T10:00:00Z');
  assert.equal(elapsed('2026-11-02T10:00:00Z', t0 + 72_000), '1:12');
  assert.equal(elapsed('2026-11-02 10:00:00', t0 + 72_000), '1:12', 'SQLite timestamps remain UTC in every client timezone');
  assert.equal(elapsed('2026-11-02T10:00:00', t0 + 72_000), '1:12');
  assert.equal(elapsed('2026-11-02T10:00:00Z', t0 + 5_000), '0:05');
  assert.equal(elapsed('2026-11-02T10:00:00Z', t0 + 3_729_000), '1:02:09');
  assert.equal(elapsed('not a time', t0), '');
  assert.equal(elapsed('2026-11-02T10:00:10Z', t0), '');
});

test('Undo these changes targets the newest reply with changes, and nothing once it was undone', () => {
  const a = (key, changes) => ({ key, role: 'assistant', ...(changes ? { changes } : {}) });
  assert.equal(undoTarget([a('m1', { files: 2 }), { key: 'u', role: 'user' }, a('m2')]), 'm1');
  assert.equal(undoTarget([a('m1', { files: 2 }), a('m2', { files: 1 })]), 'm2');
  assert.equal(undoTarget([a('m1', { files: 2 }), a('m2', { files: 1, undone: true })]), null);
  assert.equal(undoTarget([]), null);
});

test('Pause and Resume send the whole schedule with paused set', () => {
  assert.equal(allow('PUT', `/api/chat/conversations/${CID}/schedule`, { every: 'daily', at: '09:00', weekday: null, message: 'Check', paused: true }), true);
  assert.equal(allow('PUT', `/api/chat/conversations/${CID}/schedule`, { every: 'weekly', at: '08:30', weekday: 1, message: 'Check', paused: false }), true);
});

test('contract: steer is POST only with exactly { message } of 1-4000 characters and answers { ok: true }', () => {
  const RUN = 'run-0123456789';
  const path = `/api/chat/runs/${RUN}/steer`;
  assert.equal(allow('POST', path, { message: 'Also check the footer' }), true);
  assert.equal(allow('POST', path, { message: 'x'.repeat(4000) }), true);
  assert.equal(allow('POST', path, { message: 'x'.repeat(4001) }), false, 'too long');
  assert.equal(allow('POST', path, { message: '' }), false, 'empty');
  assert.equal(allow('POST', path, { message: '   ' }), false, 'only spaces');
  assert.equal(allow('POST', path, { message: 'hi', extra: 1 }), false, 'other keys');
  assert.equal(allow('POST', path, { message: 7 }), false);
  assert.equal(allow('POST', path, undefined), false);
  assert.equal(allow('GET', path, undefined), false, 'POST only');
  assert.equal(allow('PUT', path, { message: 'hi' }), false);
  assert.equal(allow('POST', '/api/chat/runs/bad id/steer', { message: 'hi' }), false, 'a bad run id');
  assert.deepEqual(res(path, 200, { ok: true, secret: 'x' }), { ok: true });
  assert.throws(() => res(path, 200, { ok: false }), /protocol/);
  assert.deepEqual(res(path, 409, { code: 'run_ended', error: 'The reply has ended' }), { code: 'run_ended' });
});

test('Team: every writer gets the app badge (name in its tooltip), the lead shows only its role, and the title counts each writer model', async t => {
  const { JSDOM } = require('../../backend/node_modules/jsdom');
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
  const saved = { window: globalThis.window, document: globalThis.document, HTMLElement: globalThis.HTMLElement, navigator: Object.getOwnPropertyDescriptor(globalThis, 'navigator') };
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.window.navigator });
  const React = require('../node_modules/react');
  const { createRoot } = require('../node_modules/react-dom/client');
  const { ChatDetails } = require('../src/ChatDetails.tsx');
  const state = { activeId: CID, agentId: '', conversations: [{ id: CID, agentId: null }], model: 'auto', models: [], runId: null, git: null, turns: [
      { key: 'a', role: 'assistant', status: 'complete', content: 'x', parts: [] },
      { key: 'b', role: 'assistant', status: 'complete', content: 'y', parts: [], agentId: 'cameron' }],
    agents: [{ id: 'main', name: 'Main Agent', primary: true, model: 'subscription:claude/sonnet' }, { id: 'cameron', name: 'Cameron', model: 'subscription:codex' }] };
  const controller = { subscribe: () => () => {}, getSnapshot: () => state, activeProject: () => null, open() {} };
  const client = { getSnapshot: () => ({ user: { role: 'owner' } }), request: async r => r.path.endsWith('/usage') ? { status: 200, body: { usage: [] } } : r.path.endsWith('/team') ? { status: 200, body: { team: [], apps: [] } } : { status: 200, body: {} } };
  const container = document.createElement('div'); document.body.append(container); const root = createRoot(container);
  t.after(async () => { await React.act(async () => root.unmount()); container.remove(); dom.window.close(); Object.assign(globalThis, { window: saved.window, document: saved.document, HTMLElement: saved.HTMLElement }); if (saved.navigator) Object.defineProperty(globalThis, 'navigator', saved.navigator); });
  await React.act(async () => { root.render(React.createElement(ChatDetails, { controller, client, onOpenPane() {}, onClose() {}, onStop() {}, onSchedule() {}, onAddFolder() {} })); });
  const team = container.querySelector('[data-part="team"]');
  const rows = [...team.querySelectorAll('.details-row')];
  const row = name => rows.find(r => r.querySelector('b')?.textContent === name);
  const badge = name => row(name)?.querySelector('.details-face-app');
  assert.equal(badge('Main Agent')?.getAttribute('title'), 'Claude Code');
  assert.equal(badge('Main Agent')?.getAttribute('aria-label'), 'Answers with Claude Code');
  assert.equal(badge('Cameron')?.getAttribute('title'), 'Codex', 'a writer other than the lead has its own badge');
  assert.equal(row('Main Agent').querySelector('small').textContent, 'Leads', 'no provider words under the lead');
  assert.match(team.textContent, /2 agents · 2 models/);
});

test('CHAT-ENV-ROWS: owner shortcuts follow Team with or without a project', async t => {
  const { JSDOM } = require('../../backend/node_modules/jsdom');
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
  const saved = { window: globalThis.window, document: globalThis.document, HTMLElement: globalThis.HTMLElement, navigator: Object.getOwnPropertyDescriptor(globalThis, 'navigator') };
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.window.navigator });
  const React = require('../node_modules/react');
  const { createRoot } = require('../node_modules/react-dom/client');
  const { ChatDetails } = require('../src/ChatDetails.tsx');
  const state = { activeId: CID, agentId: '', conversations: [{ id: CID, agentId: 'coder' }], model: 'auto', models: [], runId: null, git: null, turns: [{ key: 'a', role: 'assistant', status: 'complete', content: 'x', parts: [] }],
    agents: [{ id: 'main', name: 'Main Agent', primary: true, model: 'local' }, { id: 'coder', name: 'Coder', model: 'local' }] };
  let project = { id: 'p-1', slug: 'helios', name: 'Helios', folder: '/work/helios', repoUrl: null };
  const controller = { subscribe: () => () => {}, getSnapshot: () => state, activeProject: () => project, open() {} };
  const asked = [];
  let role = 'owner';
  const client = { getSnapshot: () => ({ user: { role } }), request: async r => { asked.push(r.path);
    if (r.path === '/api/memory/scopes/tree') return { status: 200, body: { projects: [{ slug: 'p-1', memories: 42 }] } };
    if (r.path === '/api/agent-rules') return { status: 200, body: { rules: [{ status: 'active' }] } };
    return r.path === '/api/chat/panel' ? { status: 200, body: { panel: { order: [], folded: [] } } } : r.path.endsWith('/usage') ? { status: 200, body: { usage: [] } } : r.path.endsWith('/team') ? { status: 200, body: { team: [], apps: [] } } : { status: 200, body: {} }; } };
  const opened = [];
  const container = document.createElement('div'); document.body.append(container); const root = createRoot(container);
  t.after(async () => { await React.act(async () => root.unmount()); container.remove(); dom.window.close(); Object.assign(globalThis, { window: saved.window, document: saved.document, HTMLElement: saved.HTMLElement }); if (saved.navigator) Object.defineProperty(globalThis, 'navigator', saved.navigator); });
  const draw = async key => { await React.act(async () => { root.render(React.createElement(ChatDetails, { key, controller, client, face: React.createElement('div', { id: 'avatar' }), memoryCard: React.createElement('p', null, 'card'), onOpenRules: () => opened.push('rules'), onOpenMemory: () => opened.push('memory'), onOpenPane() {}, onClose() {}, onStop() {}, onSchedule() {}, onAddFolder() {} })); }); };
  await draw('owner');
  const env = container.querySelector('.details-env');
  assert.ok(env, 'the rows show for the owner in a project chat');
  assert.deepEqual([...env.querySelectorAll('button')].map(b => b.textContent), ['Memory42', 'Rules1'], 'counts follow the active project');
  assert.equal(container.querySelectorAll('.details-env').length, 1);
  assert.equal([...container.querySelectorAll('.details-part')].at(-1).getAttribute('data-part'), 'memory', 'From memory last');
  assert.equal(container.querySelector('[data-part="rules"]'), null, 'the old Rules part is gone');
  assert.equal(env.previousElementSibling.dataset.part, 'team');
  for (const b of env.querySelectorAll('button')) await React.act(async () => { b.click(); });
  assert.deepEqual(opened, ['memory', 'rules']);
  asked.length = 0;
  project = null; await draw('no-project');
  const general = container.querySelector('.details-env');
  assert.equal(general.previousElementSibling.dataset.part, 'team');
  assert.deepEqual([...general.querySelectorAll('button')].map(b => b.textContent), ['Memory', 'Rules']);
  for (const b of general.querySelectorAll('button')) await React.act(async () => { b.click(); });
  assert.deepEqual(opened.slice(2), ['memory', 'rules']);
  assert.ok(!asked.includes('/api/agent-rules'));
  project = { id: 'p-1', slug: 'helios', name: 'Helios', folder: null, repoUrl: null }; role = 'member'; await draw('member');
  assert.equal(container.querySelector('.details-env'), null, 'owner only');
});

test('CH18 Read by: who reads the chat project, with its access; click opens the agent, right-click changes access at once with Undo', async t => {
  const { JSDOM } = require('../../backend/node_modules/jsdom');
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
  const saved = { window: globalThis.window, document: globalThis.document, HTMLElement: globalThis.HTMLElement, navigator: Object.getOwnPropertyDescriptor(globalThis, 'navigator') };
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.window.navigator });
  const React = require('../node_modules/react');
  const { createRoot } = require('../node_modules/react-dom/client');
  const { ChatReadBy, readerChanges, readerWords } = require('../src/ChatReadBy.tsx');
  assert.equal(readerWords({ id: 'a', name: 'A', write: true, until: null }), 'Read + write');
  assert.match(readerWords({ id: 'a', name: 'A', write: false, until: '2026-12-20T12:00:00Z' }), /^Read · until Dec 2\d$/);
  const rule = { id: 'r1', scope: 'project:p-1', agentId: 'bailey', drawerKind: 'project', read: 'allow', write: 'deny', endsAt: '2026-12-20T00:00:00Z', expired: false, reason: 'trial', createdAt: '' };
  assert.deepEqual(readerChanges('project:p-1', 'bailey', 'write', [rule]).undo, { op: 'set_rule', scope: 'project:p-1', agentId: 'bailey', drawerKind: 'project', read: 'allow', write: 'deny', endsAt: '2026-12-20T00:00:00Z', reason: 'trial' }, 'Undo puts the old rule back with its end date');
  assert.deepEqual(readerChanges('project:p-1', 'coder', 'none', [rule]), { change: { op: 'set_rule', scope: 'project:p-1', agentId: 'coder', drawerKind: 'project', read: 'deny', write: 'deny', endsAt: null, reason: null }, undo: { op: 'clear_rule', scope: 'project:p-1', agentId: 'coder', drawerKind: 'project' } });

  const sent = [];
  let agents = [{ id: 'coder', name: 'Coder', read: true, write: true, template: null, exception: false, until: null }, { id: 'bailey', name: 'Bailey', read: true, write: false, template: null, exception: true, until: '2026-12-20T00:00:00Z' }, { id: 'nope', name: 'Nope', read: false, write: false, template: null, exception: false }];
  const client = { request: async r => {
    if (r.path.startsWith('/api/memory/access/agents')) return r.path.includes('scope=project%3Ap-1') ? { status: 200, body: { scope: 'project:p-1', column: 'project', mode: 'read', count: 2, total: 3, agents, nextCursor: null } } : { status: 404, body: {} };
    if (r.path === '/api/memory/access') return { status: 200, body: { version: 1, rules: [], templates: [] } };
    if (r.path === '/api/memory/access/preview') { sent.push(['preview', r.body.changes]); return { status: 200, body: { previewHash: 'h'.repeat(64) } }; }
    if (r.path === '/api/memory/access/apply') { sent.push(['apply', r.body.changes, r.body.confirm]); agents = agents.filter(a => a.id !== 'coder'); return { status: 200, body: { version: 2 } }; }
    return { status: 404, body: {} }; } };
  const opened = [];
  const container = document.createElement('div'); document.body.append(container); const root = createRoot(container);
  t.after(async () => { await React.act(async () => root.unmount()); container.remove(); dom.window.close(); Object.assign(globalThis, { window: saved.window, document: saved.document, HTMLElement: saved.HTMLElement }); if (saved.navigator) Object.defineProperty(globalThis, 'navigator', saved.navigator); });
  await React.act(async () => { root.render(React.createElement(ChatReadBy, { client, project: { id: 'p-1', slug: 'helios' }, onOpenAgentMemory: id => opened.push(id) })); });
  const rows = () => [...container.querySelectorAll('.details-row')];
  const text = r => r.querySelector('b').textContent + ' | ' + r.querySelector('.panel-end').textContent;
  assert.equal(rows().length, 2, 'only agents that read');
  assert.equal(text(rows()[0]), 'Coder | Read + write');
  assert.match(text(rows()[1]), /^Bailey \| Read · until Dec/);
  await React.act(async () => { rows()[0].click(); });
  assert.deepEqual(opened, ['coder']);
  {
    const many = { request: async r => r.path.startsWith('/api/memory/access/agents') ? { status: 200, body: { scope: 'project:p-2', column: 'project', mode: 'read', count: 6, total: 6, agents: [1, 2, 3, 4, 5, 6].map(i => ({ id: `a${i}`, name: `Agent ${i}`, read: true, write: true, template: null, exception: false })), nextCursor: null } } : { status: 404, body: {} } };
    const box = document.createElement('div'); document.body.append(box); const r2 = createRoot(box);
    await React.act(async () => { r2.render(React.createElement(ChatReadBy, { client: many, project: { id: 'p-2', slug: 'p-2' } })); });
    assert.equal(box.querySelectorAll('.details-row').length, 4, 'four first');
    const more = [...box.querySelectorAll('button')].find(b => /2 more/.test(b.textContent));
    await React.act(async () => { more.click(); });
    assert.equal(box.querySelectorAll('.details-row').length, 6);
    await React.act(async () => r2.unmount()); box.remove();
  }
  await React.act(async () => { rows()[0].dispatchEvent(new dom.window.MouseEvent('contextmenu', { bubbles: true, clientX: 5, clientY: 5 })); });
  const item = [...document.querySelectorAll('[role=menuitem]')].find(b => b.textContent.includes('Remove access'));
  assert.ok(item, 'right-click offers Remove access');
  await React.act(async () => { item.click(); });
  await React.act(async () => {});
  assert.deepEqual(sent.map(x => x[0]), ['preview', 'apply']);
  assert.deepEqual(sent[1][1], [{ op: 'set_rule', scope: 'project:p-1', agentId: 'coder', drawerKind: 'project', read: 'deny', write: 'deny', endsAt: null, reason: null }]);
  assert.match(container.textContent, /Coder no longer reads this project\./);
  assert.ok(!rows().some(r => text(r).startsWith('Coder')), 'the list is read again');
  const undo = [...container.querySelectorAll('button')].find(b => b.textContent === 'Undo');
  await React.act(async () => { undo.click(); });
  await React.act(async () => {});
  assert.deepEqual(sent.at(-1)[1], [{ op: 'clear_rule', scope: 'project:p-1', agentId: 'coder', drawerKind: 'project' }]);
});

// CHAT-PANEL-ARRANGE (board P2-P4): the Arrange the panel button opens a menu: a check shows or hides a part, Alt+↓
// moves it, Original order shows everything in the usual order; a header's right-click hides that part; all hidden
// leaves one quiet line with Show all. Every change is saved once for all chats.
test('Arrange the panel: show or hide, move, original order, hide from a header, Show all', async t => {
  const { JSDOM } = require('../../backend/node_modules/jsdom');
  const dom = new JSDOM('<!doctype html><html><body><div class="app-shell"></div></body></html>', { url: 'http://localhost/' });
  const saved = { window: globalThis.window, document: globalThis.document, HTMLElement: globalThis.HTMLElement, navigator: Object.getOwnPropertyDescriptor(globalThis, 'navigator') };
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.window.navigator });
  const React = require('../node_modules/react');
  const { createRoot } = require('../node_modules/react-dom/client');
  const { ChatDetails } = require('../src/ChatDetails.tsx');
  const state = { activeId: CID, agentId: '', conversations: [{ id: CID, agentId: null }], model: 'auto', models: [], runId: null, git: { files: 2, added: 3, removed: 1, branch: 'main' }, turns: [{ key: 'a', role: 'assistant', status: 'complete', content: 'x', parts: [] }],
    agents: [{ id: 'main', name: 'Main Agent', primary: true, model: 'local' }] };
  const project = { id: 'p-1', slug: 'helios', name: 'Helios', folder: '/work/helios', repoUrl: null };
  const controller = { subscribe: () => () => {}, getSnapshot: () => state, activeProject: () => project, open() {}, refreshGit() {}, refreshActive() {} };
  const puts = [];
  const client = { getSnapshot: () => ({ user: { role: 'owner' } }), request: async r => {
    if (r.path === '/api/chat/panel') { if (r.method === 'PUT') puts.push(r.body); return { status: 200, body: { panel: { order: [], folded: [], hidden: [] } } }; }
    return r.path.endsWith('/usage') ? { status: 200, body: { usage: [] } } : r.path.endsWith('/team') ? { status: 200, body: { team: [], apps: [] } } : { status: 200, body: {} }; } };
  const host = document.querySelector('.app-shell'); const container = document.createElement('div'); host.append(container); const root = createRoot(container);
  t.after(async () => { await React.act(async () => root.unmount()); container.remove(); dom.window.close(); Object.assign(globalThis, { window: saved.window, document: saved.document, HTMLElement: saved.HTMLElement }); if (saved.navigator) Object.defineProperty(globalThis, 'navigator', saved.navigator); });
  await React.act(async () => { root.render(React.createElement(ChatDetails, { controller, client, memoryCard: React.createElement('p', null, 'card'), onOpenRules() {}, onOpenMemory() {}, onOpenPane() {}, onClose() {}, onStop() {}, onSchedule() {}, onAddFolder() {} })); });
  const button = container.querySelector('.details-arrange');
  assert.equal(button.getAttribute('aria-label'), 'Arrange the panel');
  await React.act(async () => { button.click(); });
  const menu = () => host.querySelector('.details-arrange-menu');
  const row = id => menu().querySelector(`[data-part="${id}"]`);
  assert.deepEqual([...menu().querySelectorAll('[role="menuitemcheckbox"]')].map(b => b.textContent), ['Place', 'Team', 'Rules and Memory', 'Results', 'MCP connections', 'From memory']);
  assert.ok([...menu().querySelectorAll('[role="menuitemcheckbox"]')].every(b => b.getAttribute('aria-checked') === 'true'));
  await React.act(async () => { row('team').click(); });
  assert.deepEqual(puts.at(-1).hidden, ['team'], 'saved for every chat');
  assert.equal(container.querySelector('[data-part="team"]'), null, 'Team left the panel');
  assert.equal(row('team').getAttribute('aria-checked'), 'false', 'still in the menu, unchecked');
  await React.act(async () => { row('places').dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true })); });
  assert.deepEqual(puts.at(-1).order.slice(2, 4), ['results', 'places'], 'Alt+↓ moves a part down one place');
  const original = [...menu().querySelectorAll('[role="menuitem"]')].find(b => b.textContent === 'Original order');
  await React.act(async () => { original.click(); });
  assert.deepEqual(puts.at(-1), { order: ['place', 'team', 'places', 'results', 'mcp', 'memory'], folded: [], hidden: [] });
  await React.act(async () => { document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
  assert.equal(menu(), null, 'Escape closes the menu');
  // Right-click a header: Hide this part.
  const head = container.querySelector('[data-part="results"] .details-head');
  await React.act(async () => { head.dispatchEvent(new dom.window.MouseEvent('contextmenu', { bubbles: true, clientX: 10, clientY: 10 })); });
  const hide = [...host.querySelectorAll('.dk-menu [role="menuitem"]')].find(b => b.textContent === 'Hide this part');
  assert.ok(hide, 'a header menu offers Hide this part');
  await React.act(async () => { hide.click(); });
  assert.deepEqual(puts.at(-1).hidden, ['results']);
  assert.equal(container.querySelector('[data-part="results"]'), null);
});
