// MemorySearchProject S1f (approved 2026-11-29): chips on top of the memory list keep
// only one kind of source; All shows every memory; same filter as Filter › From.
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('../node_modules/react');
const { renderToStaticMarkup } = require('../node_modules/react-dom/server');
const { SourceChips } = require('../src/MemoryDesktop.tsx');
const { MemoryExplorerController } = require('../src/memory-explorer.ts');

const render = (p) => renderToStaticMarkup(React.createElement(SourceChips, { onPick() {}, ...p }));

test('chips: All first, then each kind largest first; none for a list of one kind', () => {
  const html = render({ source: { owner: 5, chat: 22, memory_file: 12 }, active: '' });
  assert.match(html, /aria-pressed="true"[^>]*>All<\/button>[\s\S]*Chats[\s\S]*Files[\s\S]*Added by you/);
  assert.equal(render({ source: { chat: 3 }, active: '' }), '');
  // While one kind is kept, All stays to go back.
  assert.match(render({ source: { chat: 3 }, active: 'chat' }), /aria-pressed="false"[^>]*>All/);
});

test('a chip asks the list for that source only, the same request as Filter › From', async () => {
  const calls = [];
  const x = new MemoryExplorerController({ request: async (r) => { calls.push(r.path); return { status: 200, body: { scope: 'project:girru', items: [], total: 0, nextCursor: null, facets: { type: {}, layer: {}, drawer: {}, source: { chat: 2, owner: 1 } } } }; } });
  x.setScope('project:girru'); await x.load();
  x.setSource('chat'); await new Promise(r => setTimeout(r, 400));
  assert.ok(calls.some(p => /source=chat/.test(p)), calls.join('\n'));
  x.dispose();
});
