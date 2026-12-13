// Board MS: an imported memory says where it came from (MS1), Sources rows show the app (MS2),
// and a folder Girru linked by itself can be taken back (Q-MS-1). Both boundaries and the projections.
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { allowedRequest } = require('../src/session.ts');
const { allowed } = require('../scripts/application-server.cjs');
const { allowedDiscovery, discoveryResponse } = require('../src/discovery-contract.js');
const { allowedMemoryBridge, memoryBridgeResponse } = require('../src/memory-bridge-contract.js');
const { cameFromLine } = require('../src/MemoryCameFrom.tsx');
const { codingAppName } = require('../src/CodingAppTile.tsx');
const src = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const ID = 'c'.repeat(32);

test('MS1: memory sources pass both boundaries with ids only, and come back with the file state', () => {
  const P = '/api/memory/import/discovery/memory-sources';
  for (const ok of [allowedDiscovery, allowedRequest, allowed]) assert.equal(ok('POST', P, { ids: ['mem-1'] }), true);
  assert.equal(allowedDiscovery('POST', P, { ids: [] }), false);
  assert.equal(allowedDiscovery('POST', P, { ids: ['x'], path: '/etc' }), false);
  assert.equal(allowedDiscovery('GET', P), false);
  const out = discoveryResponse(P, 200, { sources: [{ memoryId: 'mem-1', itemId: ID, app: 'codex', kind: 'memory', project: null, file: '~/.codex/memories/a.md', state: 'imported', fileState: 'changed', checkedAt: '2026-12-08T10:00:00.000Z', updatedAt: 'x', secret: 1 }, { memoryId: 'bad' }] });
  assert.deepEqual(out.sources, [{ memoryId: 'mem-1', itemId: ID, app: 'codex', kind: 'memory', project: null, file: '~/.codex/memories/a.md', state: 'imported', fileState: 'changed', checkedAt: '2026-12-08T10:00:00.000Z', updatedAt: 'x' }]);
  // A memory taken out of a project file has no Store item: an empty itemId passes, a wrong one does not.
  const doc = discoveryResponse(P, 200, { sources: [{ memoryId: 'mem-2', itemId: '', app: 'claude-code', kind: 'note', project: 'shop', file: '~/shop/CLAUDE.md', state: 'imported', fileState: 'same', checkedAt: null, updatedAt: 'x' }, { memoryId: 'mem-3', itemId: 'nope' }] });
  assert.deepEqual(doc.sources.map(x => [x.memoryId, x.itemId, x.kind, x.file]), [['mem-2', '', 'note', '~/shop/CLAUDE.md']]);
});

test('MS1: the state line says same, changed, gone; Update now only when the file changed; a saved memory has no row', () => {
  const now = Date.parse('2026-12-08T10:03:00Z');
  assert.equal(cameFromLine({ fileState: 'same', checkedAt: '2026-12-08T10:00:00Z' }, now), 'Same as the file · checked 3 min ago');
  assert.equal(cameFromLine({ fileState: 'changed', checkedAt: null }), 'The file changed · taken on the next round');
  assert.equal(cameFromLine({ fileState: 'gone', checkedAt: null }), 'The file is gone · the memory stays');
  const p = src('src/MemoryCameFrom.tsx');
  assert.match(p, /x\.state === 'imported'/);
  assert.match(p, /src\.fileState === 'changed' && src\.itemId && <>/);
  assert.match(src('src/MemoryDesktop.tsx'), /<MemoryCameFrom disc=\{k\.disc\} memoryId=\{item\.id\}/);
});

test('MS2: a Sources row shows its app picture with the kind in the tooltip; unknown apps keep the kind word', () => {
  assert.equal(codingAppName('claude-code'), 'Claude Code'); assert.equal(codingAppName('cursor'), 'Cursor'); assert.equal(codingAppName('other'), null);
  const v = discoveryResponse('/api/memory/import/discovery', 200, { scannedAt: null, ms: 0, leftOut: 0, settings: { watch: true, intervalMinutes: 30, kinds: {} }, allowedFolders: 0, roots: [], suggestions: [],
    items: [{ id: ID, kind: 'note', name: 'AGENTS.md', from: 'x', rootId: null, to: 'y', state: 'changed', updatedAt: '', app: 'codex' }] });
  assert.equal(v.items[0].app, 'codex');
  assert.match(src('src/Discovery.tsx'), /codingAppName\(it\.app\) \? <span className="disc-kind disc-kind-app" title=\{`\$\{codingAppName\(it\.app\)\} · \$\{KIND_SHORT\[it\.kind\]\}`\}>/);
});

test('Q-MS-1: a folder Girru linked by itself shows "Linked automatically" with Undo', () => {
  const P = '/api/memory-bridge/projects/p-1/folder-link/undo';
  for (const ok of [allowedMemoryBridge, allowedRequest, allowed]) assert.equal(ok('POST', P), true);
  assert.equal(allowedMemoryBridge('POST', P, { folder: '/' }), false);
  assert.deepEqual(memoryBridgeResponse(P, 200, { result: { undone: true, filesChanged: 2, extra: 1 } }), { result: { undone: true, filesChanged: 2 } });
  const st = memoryBridgeResponse('/api/memory-bridge', 200, { clients: [], registrations: [], projects: [{ projectId: 'p-1', name: 'A', folder: '/x', linkedAt: '2026-12-08T10:00:00Z' }] });
  assert.equal(st.projects[0].linkedAt, '2026-12-08T10:00:00');
  assert.match(src('src/MemoryBridge.tsx'), /f\.linkedAt && <span className="fine-print mem-bridge-auto"/);
});
