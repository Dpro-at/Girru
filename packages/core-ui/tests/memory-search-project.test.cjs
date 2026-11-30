// MemorySearchProject S1b (approved 2026-11-29): inside a project the Memory search
// looks in that project first; one click searches all memory; the box shows ⌘F.
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('../node_modules/react');
const { renderToStaticMarkup } = require('../node_modules/react-dom/server');
const { allowedRequest } = require('../src/session.ts');
const { allowed } = require('../scripts/application-server.cjs');
const { agentCardResponse, allowedAgentCard } = require('../src/agent-card-contract.js');
const { MemoryExplorerController, projectFirst } = require('../src/memory-explorer.ts');
const { MeaningNotice } = require('../src/MemoryDesktop.tsx');

const id = n => `0b9c1d2e-0000-4000-8000-${String(n).padStart(12, '0')}`;
const mem = (n, content, drawer) => ({ id: id(n), type: 'fact', content, importance: 6, drawer, createdAt: '2026-11-29T08:00:00.000Z' });

function backend() {
  const calls = [];
  const client = { request: async r => {
    calls.push(r);
    assert.ok(allowedRequest(r.method, r.path, r.body), `${r.method} ${r.path}`); assert.ok(allowed(r.method, r.path, r.body), `bridge ${r.method} ${r.path}`);
    if (r.path === '/api/memory/search') {
      const body = { results: [mem(1, 'Public text stays in English', { kind: 'owner' }), mem(2, 'Release notes are written in English', { kind: 'project', key: 'girru' }), mem(3, 'Changelog lines start with a verb', { kind: 'project', key: 'girru' })] };
      return { status: 200, body: agentCardResponse(r.path, 200, agentCardResponse(r.path, 200, body)) };
    }
    return { status: 200, body: { items: [], total: 0, nextCursor: null, facets: { type: {}, layer: {}, drawer: {} } } };
  } };
  return { client, calls };
}

test('in a project the meaning search sends the project and lists its memories first', async () => {
  const { client, calls } = backend();
  const c = new MemoryExplorerController(client);
  c.setScope('project:girru'); c.setQuery('ملاحظات الإصدار');
  await c.searchMeaning();
  const sent = calls.findLast(r => r.path === '/api/memory/search');
  assert.deepEqual(sent.body, { query: 'ملاحظات الإصدار', limit: 50, project: 'girru' });
  const s = c.getSnapshot();
  assert.equal(s.meaningIn, 'girru');
  assert.deepEqual(s.items.map(i => i.drawerId), ['project:girru', 'project:girru', 'owner']);
  // All memory: no project sent, the order as found.
  c.setScope('company'); await c.searchMeaning();
  assert.deepEqual(calls.findLast(r => r.path === '/api/memory/search').body, { query: 'ملاحظات الإصدار', limit: 50 });
  assert.equal(c.getSnapshot().meaningIn, null);
  // A word search clears it.
  await c.load(); assert.equal(c.getSnapshot().meaningIn, null);
  c.dispose();
});

test('the request is checked: a project key is one short line, nothing else is added', () => {
  assert.ok(allowedAgentCard('POST', '/api/memory/search', { query: 'a b', project: 'girru' }));
  assert.equal(allowedAgentCard('POST', '/api/memory/search', { query: 'a b', project: '' }), false);
  assert.equal(allowedAgentCard('POST', '/api/memory/search', { query: 'a b', project: 'a\nb' }), false);
  assert.equal(allowedAgentCard('POST', '/api/memory/search', { query: 'a b', project: 7 }), false);
  assert.equal(allowedAgentCard('POST', '/api/memory/search', { query: 'a b', people: 'x' }), false);
  assert.deepEqual(projectFirst([{ drawerId: 'owner' }, { drawerId: 'project:a' }], null).map(i => i.drawerId), ['owner', 'project:a']);
});

test('the notice says where it looked, with "Search all memory" only inside a project', () => {
  const k = { x: {}, d: {} };
  const inProject = renderToStaticMarkup(React.createElement(MeaningNotice, { k, projectName: 'Girru' }));
  assert.match(inProject, /Found by meaning in <b>Girru<\/b>/);
  assert.match(inProject, /Search all memory/); assert.match(inProject, /Word matches only/);
  const all = renderToStaticMarkup(React.createElement(MeaningNotice, { k, projectName: null }));
  assert.doesNotMatch(all, /Search all memory/); assert.match(all, /Found by meaning\./);
});
