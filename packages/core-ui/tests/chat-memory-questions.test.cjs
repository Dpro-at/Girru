// NEEDS-ONE-01: a memory question raised in a chat shows in that chat too (one quiet card per
// question, its two choices, "Open in Approvals"), and disappears once decided; the reads are the
// proposal list and the open questions, each filtered by the chat (no new route).
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('../../backend/node_modules/jsdom');
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Event: dom.window.Event, MouseEvent: dom.window.MouseEvent, IS_REACT_ACT_ENVIRONMENT: true });
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.window.navigator });
const React = require('../node_modules/react'); const { act } = React;
const { createRoot } = require('../node_modules/react-dom/client');
const { ChatMemoryQuestions, questionCard } = require('../src/ChatMemoryQuestions.tsx');
const { MemoryReviewController } = require('../src/memory-review.ts');
const { allowedRequest } = require('../src/session.ts');
const { chatProposalsPath, chatProposalsOf } = require('../src/chat-memory-contract.js');
const { allowedTrust, chatQuestionsPath, trustPathResponse } = require('../src/memory-trust-contract.js');
const { memoryResponse } = require('../scripts/memory-response.cjs');

const CID = '3f0c2b6e-1d2a-4f4e-9b1a-6c7d8e9f0a1b';
const H = c => c.repeat(64);
const summary = (id, o = {}) => ({ id, userId: 'owner-1', agentId: 'main', drawerId: 'owner', drawer: { kind: 'owner' }, reviewHash: H(id[0]), baseHash: H('b'), baseRevision: 1, status: 'pending', source: 'agent', note: null, createdBy: 'agent:main', createdAt: '2026-12-02T09:00:00.000Z', decidedBy: null, decidedAt: null, appliedRevision: null, reasons: [], importBatchId: null, conversationId: CID, ...o });
const entry = content => ({ type: 'fact', importance: 8, content });
const PROPOSALS = {
  a1: { ...summary('a1'), counts: { add: 1, update: 0, delete: 0 }, changes: [{ op: 'add', after: entry('The owner prefers tea in the morning') }] },
  c2: { ...summary('c2', { conflictWith: 'm1' }), counts: { add: 0, update: 1, delete: 0 }, changes: [{ op: 'update', id: 'm1', before: entry('The office is in Graz'), after: entry('The office is in Vienna') }] },
  e3: { ...summary('e3'), counts: { add: 1, update: 0, delete: 0 }, changes: [{ op: 'add', after: entry('Shown under the reply already') }] },
};

/** A fake session client: the chat's waiting questions, and every request it was sent. */
function fakeClient() {
  const sent = [], decided = new Set();
  return { sent, decided, request: async req => {
    sent.push(req);
    if (req.method === 'GET' && req.path === chatProposalsPath(CID)) return { status: 200, body: { proposals: Object.values(PROPOSALS).filter(p => !decided.has(p.id)).map(({ changes, ...s }) => s) } };
    if (req.method === 'GET' && req.path === chatQuestionsPath(CID)) return { status: 200, body: { items: [{ id: 'oq-1', question: 'Which city is the office in?', agentId: 'main', status: 'open', askedAt: '2026-12-02T09:00:00Z', resolvedAt: null, resolvedMemoryId: null, endsAt: '2026-12-16T09:00:00Z', conversationId: CID }, { id: 'oq-2', question: 'Old one', agentId: null, status: 'resolved', askedAt: '2026-12-01T09:00:00Z', resolvedAt: null, resolvedMemoryId: null, endsAt: '' }] } };
    if (req.method === 'GET' && req.path === '/api/agents') return { status: 200, body: { agents: [{ id: 'main', name: 'Main agent' }] } };
    if (req.method === 'GET' && req.path === '/api/memory/scopes/tree') return { status: 200, body: { projects: [] } };
    const one = /^\/api\/memory\/proposals\/([a-z0-9]+)$/.exec(req.path);
    if (req.method === 'GET' && one) { const { counts, ...p } = PROPOSALS[one[1]]; return decided.has(p.id) ? { status: 404, body: null } : { status: 200, body: p }; }
    const act = /^\/api\/memory\/proposals\/([a-z0-9]+)\/(approve|reject|decide)$/.exec(req.path);
    if (req.method === 'POST' && act) { decided.add(act[1]); return { status: 200, body: { decision: req.body.decision } }; }
    return { status: 404, body: null };
  } };
}
async function mount(t, el) {
  const container = document.createElement('div'); document.body.append(container); const root = createRoot(container);
  t.after(async () => { await act(async () => root.unmount()); container.remove(); });
  await act(async () => { root.render(el); });
  for (let i = 0; i < 4; i++) await act(async () => {});
  return { container, root };
}
const button = (el, text) => [...el.querySelectorAll('button')].find(b => b.textContent === text);

test('the card shows each question from this chat with its two choices; decided, it disappears', async t => {
  const client = fakeClient(), opened = [], changed = [];
  const { container } = await mount(t, React.createElement(ChatMemoryQuestions, { client, conversationId: CID, active: true, skip: new Set(['e3']), onOpen: i => opened.push(i), onChanged: () => changed.push(1) }));
  const cards = () => [...container.querySelectorAll('.memory-question')];
  assert.equal(cards().length, 3, 'two proposals (one already under its reply is left out) and the open question');
  assert.match(container.textContent, /Remember this\? · About you/);
  assert.match(container.textContent, /The owner prefers tea in the morning/);
  assert.match(container.textContent, /This changes something Girru already knows/);
  assert.match(container.textContent, /Which city is the office in\?/);
  assert.doesNotMatch(container.textContent, /Old one|Shown under the reply already/);
  assert.ok(button(container, 'Remember') && button(container, 'Reject') && button(container, 'Use the new one') && button(container, 'Keep the old one'));
  // Only the chat's own reads: the filtered list and questions, never the whole inbox or map links.
  assert.ok(!client.sent.some(r => r.path === '/api/memory/proposals?status=pending' || r.path.startsWith('/api/memory/graph/links')));

  await act(async () => { button(container, 'Remember').click(); });
  for (let i = 0; i < 4; i++) await act(async () => {});
  const approve = client.sent.find(r => r.method === 'POST' && r.path === '/api/memory/proposals/a1/approve');
  assert.deepEqual(approve.body, { expectedReviewHash: H('a') }, 'the same decide action as Approvals, with the hash it read');
  assert.doesNotMatch(container.textContent, /The owner prefers tea/);
  assert.equal(cards().length, 2);
  assert.ok(changed.length >= 1, 'the Approvals badge reads again');

  await act(async () => { button(container, 'Use the new one').click(); });
  for (let i = 0; i < 4; i++) await act(async () => {});
  assert.deepEqual(client.sent.find(r => r.path === '/api/memory/proposals/c2/decide').body, { decision: 'keep_new', expectedReviewHash: H('c') });
  assert.equal(cards().length, 1);

  await act(async () => { button(container, 'Open in Approvals').click(); });
  assert.deepEqual(opened, ['q:oq-1']);
});

test('nothing waits: no card at all', async t => {
  const client = fakeClient(); client.decided.add('a1'); client.decided.add('c2'); client.decided.add('e3');
  const quiet = { ...client, request: async req => (req.path === chatQuestionsPath(CID) ? { status: 200, body: { items: [] } } : client.request(req)) };
  const { container } = await mount(t, React.createElement(ChatMemoryQuestions, { client: quiet, conversationId: CID, active: true }));
  assert.equal(container.innerHTML, '');
});

test('several changes or a sensitive topic are decided only in Approvals', () => {
  const item = (counts, reasons = []) => ({ key: 'p:x', kind: 'agent', id: 'x', drawerId: 'owner', agent: 'main', createdAt: '', summary: { ...summary('x'), reasons, counts } });
  assert.equal(questionCard(item({ add: 2, update: 0, delete: 0 })).choices, null);
  assert.equal(questionCard(item({ add: 1, update: 0, delete: 0 }, ['special-category'])).choices, null);
  assert.deepEqual(questionCard(item({ add: 0, update: 0, delete: 1 })).choices, [['reject', 'Reject'], ['approve', 'Forget it']]);
});

test('the review controller in chat mode reads only that chat and decides with the inbox actions', async () => {
  const client = fakeClient();
  const c = new MemoryReviewController(client, () => {}, CID);
  await c.load();
  assert.deepEqual(c.getSnapshot().items.map(i => i.id).sort(), ['a1', 'c2', 'e3']);
  assert.equal(await c.choose('p:a1', 'reject'), true);
  assert.ok(client.sent.some(r => r.method === 'POST' && r.path === '/api/memory/proposals/a1/reject'));
  assert.equal(await c.choose('p:e3', 'keep_new'), false, 'keep new is only for a conflict');
  c.dispose();
});

test('the wire: the chat filters are allowed, bad ids are not; the chat id survives the projections', () => {
  assert.equal(allowedRequest('GET', chatProposalsPath(CID)), true);
  assert.equal(chatProposalsOf(chatProposalsPath(CID)), CID);
  for (const bad of ['..%2Fx', 'short', `${CID}&status=approved`, `${CID}#x`]) assert.equal(allowedRequest('GET', `/api/memory/proposals?status=pending&conversation=${bad}`), false, bad);
  assert.equal(allowedRequest('GET', `/api/memory/proposals?status=approved&conversation=${CID}`), false);
  assert.equal(allowedTrust('GET', chatQuestionsPath(CID)), true);
  assert.equal(allowedTrust('POST', chatQuestionsPath(CID)), false);
  for (const bad of ['..', 'short', `${CID}&x=1`]) assert.equal(allowedTrust('GET', `/api/memory/open-questions?conversation=${bad}`), false, bad);
  const q = trustPathResponse(chatQuestionsPath(CID), 200, { items: [{ id: 'oq-1', question: 'Q?', agentId: null, status: 'open', askedAt: '2026-12-02T09:00:00Z', resolvedAt: null, resolvedMemoryId: null, endsAt: '', conversationId: CID }, { id: 'oq-2', question: 'Q2?', agentId: null, status: 'open', askedAt: '2026-12-02T09:00:00Z', resolvedAt: null, resolvedMemoryId: null, endsAt: '', conversationId: '../x' }] });
  assert.equal(q.items[0].conversationId, CID);
  assert.equal('conversationId' in q.items[1], false);
  const listed = memoryResponse(chatProposalsPath(CID), { proposals: [PROPOSALS.a1, { ...PROPOSALS.c2, conversationId: undefined }].map(({ changes, ...s }) => s) }).proposals;
  assert.equal(listed[0].conversationId, CID);
  assert.equal('conversationId' in listed[1], false);
});
