// MEM-SEARCH-TIME-01 (boards MT1–MT2, approved 2026-12-03): the meaning search shows how long it took,
// and "As <agent>" shows what that agent's own memory search finds (file parts too).
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('../node_modules/react');
const { renderToStaticMarkup } = require('../node_modules/react-dom/server');
const { allowedRequest } = require('../src/session.ts');
const { allowed } = require('../scripts/application-server.cjs');
const { agentCardResponse } = require('../src/agent-card-contract.js');
const { MemoryExplorerController, searchTime } = require('../src/memory-explorer.ts');
const { Explorer } = require('../src/MemoryExplorer.tsx');

const id = n => `0b9c1d2e-0000-4000-8000-${String(n).padStart(12, '0')}`;
const mem = (n, content, drawer) => ({ id: id(n), type: 'fact', content, importance: 6, drawer, createdAt: '2026-12-03T08:00:00.000Z', tags: [] });

function backend(answer) {
  const calls = [];
  const client = { request: async r => {
    calls.push(r);
    assert.ok(allowedRequest(r.method, r.path, r.body), `${r.method} ${r.path}`); assert.ok(allowed(r.method, r.path, r.body), `bridge ${r.method} ${r.path}`);
    if (r.path === '/api/memory/search') return { status: 200, body: agentCardResponse(r.path, 200, answer(r.body)) };
    return { status: 200, body: { items: [], total: 0, nextCursor: null, facets: { type: {}, layer: {}, drawer: {} } } };
  } };
  return { client, calls };
}
const you = () => ({ success: true, results: [], memories: [mem(1, 'Release notes are written in English', { kind: 'owner' })], tookMs: 18, mode: 'meaning' });
const nora = () => ({ success: true, memories: [mem(2, 'Changelog lines start with a verb', { kind: 'project', key: 'girru' })], tookMs: 24, mode: 'meaning',
  as: { id: 'nora', name: 'Nora' }, documents: [{ file: 'docs/RELEASING.md', page: 2, text: 'Write the notes in English, one line per change.' }] });

test('the time is formatted short, and the reason only when slow', () => {
  assert.equal(searchTime({ tookMs: 18, mode: 'meaning' }), '18 ms');
  assert.equal(searchTime({ tookMs: 900, mode: 'meaning', slow: 'helper-loading' }), '900 ms (the memory helper was loading)');
  assert.equal(searchTime({ tookMs: 1240, mode: 'meaning', slow: 'first-search' }), '1.2 s (first search after Girru started)');
});

test('the contract keeps the time and which search ran, bounded; bad values are dropped', () => {
  const out = agentCardResponse('/api/memory/search', 200, { ...nora(), slow: 'helper-loading', tookMs: 31.6 });
  assert.equal(out.tookMs, 32); assert.equal(out.mode, 'meaning'); assert.equal(out.slow, 'helper-loading');
  assert.deepEqual(out.as, { id: 'nora', name: 'Nora' });
  assert.deepEqual(out.documents, [{ file: 'docs/RELEASING.md', page: 2, text: 'Write the notes in English, one line per change.' }]);
  const bad = agentCardResponse('/api/memory/search', 200, { memories: [], tookMs: -1, mode: 'x', slow: 'boom', as: { id: '../x' }, documents: [{ file: 1 }] });
  assert.deepEqual(Object.keys(bad), ['memories', 'documents']); assert.deepEqual(bad.documents, []);
});

test('As <agent>: only a valid agent id is sent, and never with other keys', () => {
  const ok = { query: 'release notes', asAgent: 'nora' };
  assert.ok(allowedRequest('POST', '/api/memory/search', ok)); assert.ok(allowed('POST', '/api/memory/search', ok));
  for (const asAgent of ['', '../x', 42, 'a b']) assert.equal(allowedRequest('POST', '/api/memory/search', { query: 'q', asAgent }), false, String(asAgent));
  assert.equal(allowedRequest('POST', '/api/memory/search', { query: 'q', asAgent: 'nora', userId: 'x' }), false);
});

test('a meaning search shows its time; As Nora sends her id (her own limit) and shows her file parts', async () => {
  const { client, calls } = backend(body => (body.asAgent ? nora() : you()));
  const c = new MemoryExplorerController(client);
  c.setQuery('release notes');
  await c.searchMeaning();
  let s = c.getSnapshot();
  assert.deepEqual(calls.findLast(r => r.path === '/api/memory/search').body, { query: 'release notes', limit: 50 });
  assert.deepEqual(s.searchInfo, { tookMs: 18, mode: 'meaning' });
  let html = renderToStaticMarkup(React.createElement(Explorer, { c, agents: { nora: 'Nora' } }));
  assert.match(html, /1 found by meaning · <span[^>]*>18 ms<\/span>/);
  assert.match(html, /aria-label="Search as"/);

  c.setAs('nora');
  await new Promise(r => setTimeout(r, 0));
  s = c.getSnapshot();
  assert.deepEqual(calls.findLast(r => r.path === '/api/memory/search').body, { query: 'release notes', asAgent: 'nora' });
  assert.equal(s.searchInfo.as.name, 'Nora');
  assert.equal(s.docs.length, 1);
  html = renderToStaticMarkup(React.createElement(Explorer, { c, agents: { nora: 'Nora' } }));
  assert.match(html, /As Nora finds it · 1 memory · 1 file part · <span[^>]*>24 ms<\/span>/);
  assert.match(html, /docs\/RELEASING\.md · page 2/);
  // A word search hides the line again.
  await c.load();
  assert.equal(c.getSnapshot().searchInfo, null);
  c.dispose();
});

test('nothing found as an agent teaches one sentence and one action; words only says why', async () => {
  const { client } = backend(body => (body.asAgent ? { memories: [], tookMs: 15, mode: 'meaning', as: { id: 'sam', name: 'Sam' } } : { memories: [mem(1, 'x', { kind: 'owner' })], tookMs: 6, mode: 'words' }));
  const c = new MemoryExplorerController(client);
  c.setQuery('release notes');
  await c.searchMeaning();
  let html = renderToStaticMarkup(React.createElement(Explorer, { c, agents: { sam: 'Sam' } }));
  assert.match(html, /1 found by words only/);
  assert.match(html, /meaning search is off: the memory helper is not running/);
  c.setAs('sam');
  await new Promise(r => setTimeout(r, 0));
  html = renderToStaticMarkup(React.createElement(Explorer, { c, agents: { sam: 'Sam' } }));
  assert.match(html, /Sam finds nothing for “release notes”/);
  assert.match(html, /Add to memory/);
  c.dispose();
});

test('the Memory page (MemoryDesktop) shows the same line: time, As menu, and what the agent finds', async () => {
  const { MeaningNotice } = require('../src/MemoryDesktop.tsx');
  const { client } = backend(body => (body.asAgent ? nora() : you()));
  const c = new MemoryExplorerController(client);
  c.setQuery('release notes');
  await c.searchMeaning();
  const k = { x: c, d: {} };
  let html = renderToStaticMarkup(React.createElement(MeaningNotice, { k, s: c.getSnapshot(), agents: { nora: 'Nora' }, projectName: null }));
  assert.match(html, /aria-label="Search as"/);
  assert.match(html, /Found by meaning · <span[^>]*>18 ms<\/span> · /);
  assert.match(html, /Word matches only/);
  c.setAs('nora');
  await new Promise(r => setTimeout(r, 0));
  html = renderToStaticMarkup(React.createElement(MeaningNotice, { k, s: c.getSnapshot(), agents: { nora: 'Nora' }, projectName: null }));
  assert.match(html, /As Nora finds it · 1 memory · 1 file part · <span[^>]*>24 ms<\/span>/);
  // No agents yet: no As menu.
  html = renderToStaticMarkup(React.createElement(MeaningNotice, { k, s: c.getSnapshot(), agents: {}, projectName: null }));
  assert.doesNotMatch(html, /Search as/);
  c.dispose();
});
