// MemorySearchProject S1c (approved 2026-11-29): the project page has no view row;
// its panel says where the project's memories came from (click = only that kind)
// and opens its memory files; Design and Databases move to the ⋯ menu.
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const React = require('../node_modules/react');
const { renderToStaticMarkup } = require('../node_modules/react-dom/server');
const M = require('../src/MemoryDesktop.tsx');
const { MemoryDesktopController } = require('../src/memory-desktop.ts');
const { MemoryExplorerController } = require('../src/memory-explorer.ts');
const { MemoryScopesController } = require('../src/memory-scopes.ts');
const { DiscoveryController } = require('../src/discovery-controller.ts');
const { ProjectFilesController } = require('../src/project-files.ts');

const page = (source) => ({ status: 200, body: { scope: 'project:girru', items: [], total: 42, nextCursor: null, facets: { type: {}, layer: {}, drawer: {}, source } } });
const stub = (source) => ({ request: async (r) => r.path.startsWith('/api/memory/scopes/memories') ? page(source) : { status: 404, body: {} } });

test('"Where its memories came from": one row per kind with memories, largest first, in plain words', () => {
  assert.deepEqual(M.cameFrom({ owner: 5, chat: 22, memory_file: 12, unknown: 3, agent: 0 }).map(c => `${c.n} ${c.label}`), ['22 from chats', '12 from project files', '5 added by you']);
  assert.deepEqual(M.cameFrom(undefined), []);
});

test('the project panel lists the sources, a click keeps only that kind, Open goes to the memory files', async () => {
  const client = stub({ chat: 22, memory_file: 12, owner: 5 });
  const x = new MemoryExplorerController(client); x.setScope('project:girru'); await x.load();
  const k = { d: new MemoryDesktopController(client, () => {}), x, sc: new MemoryScopesController(client), disc: new DiscoveryController(client), pf: new ProjectFilesController(client) };
  let opened = 0;
  const project = { slug: 'girru', name: 'Girru', memories: 42, pinned: false, archived: false, departmentId: null };
  const html = () => renderToStaticMarkup(React.createElement(M.ProjectInspector, { k, project, onGroup() {}, onOpenFiles: () => opened++ }));
  const h = html();
  assert.match(h, /Where its memories came from/);
  assert.match(h, /22 from chats[\s\S]*12 from project files[\s\S]*5 added by you/);
  assert.match(h, /Memory files/);
  assert.doesNotMatch(h, /design and databases/);
  x.setSource('chat');
  assert.match(html(), /aria-pressed="true"[^>]*title="Show every memory"/);
  assert.equal(opened, 0);
});

test('the page has no view row; Memory files opens from the ⋯ menu with Back and Esc; Design and Databases left Memory', () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/MemoryDesktop.tsx'), 'utf8');
  assert.doesNotMatch(src, /aria-label="Project views"/);
  // Mohamed 2026-12-01: project memory only; Design and Databases get a new home later (DESIGN-HOME-01).
  assert.doesNotMatch(src, /label: 'Design', icon: 'palette'/);
  assert.doesNotMatch(src, /label: 'Databases', icon: 'database'/);
  assert.doesNotMatch(src, /<DesignView|<DatabasesView/);
  assert.match(src, /label: 'Memory files', icon: 'file'/);
  assert.match(src, /label="Back to the memories" shortcut="Esc"/);
  assert.match(src, /projectView !== 'memories'\) k\.d\.setView\('memories'\)/);
});
