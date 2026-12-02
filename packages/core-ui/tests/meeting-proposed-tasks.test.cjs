// MEET-TASKS-01: proposed tasks from the meeting summary show in the meeting side panel with
// one-click Approve (adds it to its department's board) and Dismiss, through the shared contract.
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('../../backend/node_modules/jsdom');
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Event: dom.window.Event, MouseEvent: dom.window.MouseEvent, NodeFilter: dom.window.NodeFilter, IS_REACT_ACT_ENVIRONMENT: true });
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.window.navigator });
dom.window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
const React = require('../node_modules/react'); const { act } = React;
const { createRoot } = require('../node_modules/react-dom/client');
const { renderToStaticMarkup } = require('react-dom/server');
const { allowedMeetings, meetingsResponse } = require('../src/meetings-contract.js');
const { allowedRequest } = require('../src/session.ts');
const bridge = require('../scripts/application-server.cjs');
const { MeetingProposals } = require('../src/MeetingPeople.tsx');

const decision = (id, title, extra = {}) => ({ id, title, description: '', agentId: null, department: null, dueDate: null, enabled: true, boardId: null, cardId: null, ...extra });
const meeting = { id: 'm1', conversationId: 'c1', title: 'Quarter plan', objective: 'Plan', state: 'active', version: 7, count: 2, cursor: 2, activeRunId: null, speaker: null, summary: 'Invoices fail.', selection: { mode: 'agents', departments: [], agentIds: ['main'], headsOnly: false }, reviewReady: true, coordinator: null,
  decisions: [decision('d1', 'Fix the invoice export', { department: 'finance', description: 'Invoices fail every Monday.' }), decision('d2', 'Write the bank memo'), decision('d3', 'Order laptops', { department: 'operations', boardId: 'b1', cardId: 'card-1' })] };

test('the contract allows one proposal to be approved or dismissed, nothing else', () => {
  const ok = [['POST', '/api/meetings/m1/decisions/d1/approve', {}], ['POST', '/api/meetings/m1/decisions/d1/approve', { boardId: 'board-1' }], ['POST', '/api/meetings/m1/decisions/d1/dismiss', {}], ['POST', '/api/meetings/m1/decisions/d1/dismiss', undefined]];
  for (const [m, p, b] of ok) { assert.equal(allowedMeetings(m, p, b), true, p); assert.equal(allowedRequest(m, p, b), true, p); assert.equal(bridge.allowed(m, p, b), true, p); }
  const bad = [['GET', '/api/meetings/m1/decisions/d1/approve'], ['POST', '/api/meetings/m1/decisions/../approve', {}], ['POST', '/api/meetings/m1/decisions/d1/approve', { boardId: '../x' }], ['POST', '/api/meetings/m1/decisions/d1/approve', { agentId: 'a' }], ['POST', '/api/meetings/m1/decisions/d1/dismiss', { boardId: 'b' }], ['POST', '/api/meetings/m1/decisions/d1/delete', {}], ['POST', '/api/meetings/m1/decisions/d1/approve?x=1', {}]];
  for (const [m, p, b] of bad) { assert.equal(allowedMeetings(m, p, b), false, p); assert.equal(bridge.allowed(m, p, b), false, p); }
  assert.equal(meetingsResponse('/api/meetings/m1/decisions/d1/approve', 200, { meeting, secret: 'x' }).meeting.decisions.length, 3);
});

test('the side panel lists open proposals with their department, Approve and Dismiss icons with tooltips', () => {
  const client = { getSnapshot: () => ({ user: { id: 'o', username: 'owner', role: 'owner' } }), request: async () => ({ status: 200, body: {} }) };
  const html = renderToStaticMarkup(React.createElement(MeetingProposals, { client, meeting, onChanged() {} }));
  for (const t of ['aria-label="Proposed tasks"', 'Fix the invoice export', 'Write the bank memo', 'title="Add to the Finance board"', 'title="Add to the company board"', 'title="Dismiss"', 'No department', 'Invoices fail every Monday.', '1 already on the board']) assert.ok(html.includes(t), t);
  assert.ok(!html.includes('Order laptops'), 'a task already on the board is not proposed again');
  assert.ok(!html.includes('No tasks proposed yet'));
  // Nothing to show before a summary.
  assert.equal(renderToStaticMarkup(React.createElement(MeetingProposals, { client, meeting: { ...meeting, decisions: [], reviewReady: false }, onChanged() {} })), '');
  assert.match(renderToStaticMarkup(React.createElement(MeetingProposals, { client, meeting: { ...meeting, decisions: [] }, onChanged() {} })), /found no problem or decision/);
});

test('one click approves or dismisses through the meeting route and shows the new meeting', async () => {
  const sent = [], changed = [];
  let current = meeting;
  const client = { getSnapshot: () => ({ user: { id: 'o', role: 'owner' } }), request: async req => {
    sent.push(req);
    assert.equal(allowedMeetings(req.method, req.path, req.body), true, req.path);
    const id = req.path.split('/')[5];
    current = { ...current, decisions: req.path.endsWith('/approve') ? current.decisions.map(d => d.id === id ? { ...d, boardId: 'b2', cardId: 'card-2' } : d) : current.decisions.filter(d => d.id !== id) };
    return { status: 200, body: { meeting: current } };
  } };
  const host = document.createElement('div'); document.body.append(host);
  const root = createRoot(host);
  const render = () => root.render(React.createElement(MeetingProposals, { client, meeting: current, onChanged: m => { changed.push(m); current = m; render(); } }));
  await act(async () => render());
  await act(async () => host.querySelector('button[aria-label="Add “Fix the invoice export” to the board"]').click());
  assert.deepEqual(sent.map(r => [r.method, r.path]), [['POST', '/api/meetings/m1/decisions/d1/approve']]);
  assert.match(host.textContent, /“Fix the invoice export” added to the board/);
  assert.equal(!!host.querySelector('button[aria-label="Add “Fix the invoice export” to the board"]'), false, 'the approved task left the list');
  await act(async () => host.querySelector('button[aria-label="Dismiss “Write the bank memo”"]').click());
  assert.equal(sent[1].path, '/api/meetings/m1/decisions/d2/dismiss');
  assert.equal(changed.length, 2);
  assert.match(host.textContent, /Every proposed task is on the board/);
  await act(async () => root.unmount()); host.remove();
});
