// CHAT-BUILD-01 stage 4 (CH8): the side panel — status line, parts with folds and order, the rail, the schedule.
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readPanel, movePart, DEFAULT_PANEL, scheduleWords, elapsed, undoTarget } = require('../src/ChatDetails.tsx');
const { allowedConversation: allow, conversationResponse: res } = require('../src/conversation-contract.js');
const CID = '3f0c2b6e-1d2a-4f4e-9b1a-6c7d8e9f0a1b';

test('panel layout: known parts only, missing ones added; parts move one place at a time', () => {
  assert.deepEqual(DEFAULT_PANEL.order, ['place', 'team', 'results', 'memory', 'mcp']);
  assert.deepEqual(readPanel({ order: ['mcp', 'nope', 'mcp'], folded: ['team', 'x'] }), { order: ['mcp', 'place', 'team', 'results', 'memory'], folded: ['team'] });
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
