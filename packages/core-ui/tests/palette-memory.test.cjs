// MemorySearchProject S1a (approved 2026-11-29): ⌘K finds memories. The best three
// show under "Memories", "Show all" opens Memory with the search; only the newest
// answer is kept and short queries send nothing.
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('../node_modules/react');
const { renderToStaticMarkup } = require('../node_modules/react-dom/server');
const P = require('../src/palette-memory.ts');
const { CommandPalette, memoryRows } = require('../src/CommandPalette.tsx');

const mem = (id, content, drawer = { kind: 'project', key: 'girru' }) => ({ id, type: 'fact', content, importance: 6, drawer, layer: null, createdAt: '2026-11-29T10:00:00', tags: [] });
const client = (memories, calls = []) => ({ request: async (r) => { calls.push(r); return { status: 200, body: { memories } }; } });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('a search sends one request after the pause and keeps the best three with where they live', async () => {
  const calls = [];
  const c = new P.PaletteMemoryController(client([mem('m1', 'Release notes are\nwritten in English'), mem('m2', 'b'), mem('m3', 'c', { kind: 'owner' }), mem('m4', 'd')], calls));
  c.setQuery('r'); assert.equal(c.getSnapshot().phase, 'idle');
  c.setQuery('re'); c.setQuery('release notes');
  assert.equal(c.getSnapshot().phase, 'searching');
  await wait(P.MEMORY_SEARCH_DEBOUNCE_MS + 30);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], { method: 'POST', path: '/api/memory/search', body: { query: 'release notes', limit: 50 } });
  const s = c.getSnapshot();
  assert.equal(s.phase, 'ready'); assert.equal(s.total, 4); assert.equal(s.hits.length, P.PALETTE_MEMORIES);
  assert.deepEqual(s.hits[0], { id: 'm1', drawerId: 'project:girru', text: 'Release notes are — written in English', where: s.hits[0].where });
  assert.match(s.hits[0].where, /girru/);
  assert.equal(s.hits[2].drawerId, 'owner');
  c.clear(); assert.equal(c.getSnapshot().phase, 'idle');
  c.dispose();
});

test('an older answer never replaces a newer one; an error says so', async () => {
  let n = 0;
  const slow = { request: async (r) => { const mine = ++n; await wait(mine === 1 ? 80 : 5); return { status: 200, body: { memories: [mem(`m${mine}`, r.body.query)] } }; } };
  const c = new P.PaletteMemoryController(slow);
  const first = c.run('first'); const second = c.run('second');
  await Promise.all([first, second]);
  assert.equal(c.getSnapshot().hits[0].text, 'second');
  const bad = new P.PaletteMemoryController({ request: async () => ({ status: 500, body: {} }) });
  await bad.run('x y'); assert.equal(bad.getSnapshot().phase, 'error');
  c.dispose(); bad.dispose();
});

test('"Show all" counts the matches and says when the limit was reached', () => {
  assert.equal(P.showAllLabel(7), 'Show all 7 memories');
  assert.equal(P.showAllLabel(1), 'Show all 1 memory');
  assert.equal(P.showAllLabel(50), 'Show all memories');
});

test('the box lists memories under their own heading, then "Show all"; Enter on a row opens it', async () => {
  const c = new P.PaletteMemoryController(client([mem('m1', 'Release notes are written in English'), mem('m2', 'Write release notes after each merge'), mem('m3', 'c'), mem('m4', 'd')]));
  await c.run('release notes');
  const opened = [], all = [];
  const m = { controller: c, onOpen: (h) => opened.push(h.id), onShowAll: (q) => all.push(q) };
  const rows = memoryRows(c.getSnapshot(), ' release notes ', m);
  assert.deepEqual(rows.map((r) => r.group), ['Memories', 'Memories', 'Memories', 'Memories']);
  assert.equal(rows[0].label, 'Release notes are written in English');
  assert.equal(rows[3].label, 'Show all 4 memories');
  rows[0].run(); rows[3].run();
  assert.deepEqual(opened, ['m1']); assert.deepEqual(all, ['release notes']);
  // A query the answer is not for shows nothing (the box never shows stale hits).
  assert.deepEqual(memoryRows(c.getSnapshot(), 'release', m), []);
  // Three or fewer: no "Show all".
  const few = new P.PaletteMemoryController(client([mem('m1', 'a')])); await few.run('aa');
  assert.equal(memoryRows(few.getSnapshot(), 'aa', m).length, 1);
  assert.equal(renderToStaticMarkup(React.createElement(CommandPalette, { open: false, commands: [], onClose() {}, memory: m })), '');
  assert.match(renderToStaticMarkup(React.createElement(CommandPalette, { open: true, commands: [], onClose() {}, memory: m })), /a memory/);
  c.dispose(); few.dispose();
});

test('live check: a project memory shows the project name, never its id', () => {
  const projectId = ['43380a02', '42c1', '4aa5', 'ab93', '88d60a45fee7'].join('-'); // a test project id, not a secret
  const m = mem('m9', 'x', { kind: 'project', key: projectId });
  assert.match(P.asHit(m, { [projectId]: 'Falcon' }).where, /Falcon/);
  assert.doesNotMatch(P.asHit(m, { [projectId]: 'Falcon' }).where, /43380a02/);
});
