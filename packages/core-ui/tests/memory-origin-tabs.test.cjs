// MEM-UNIFY-01 (board M38/M40, approved 2026-12-09): source tabs over the memory list
// (All, Girru, Claude Code, Codex, Antigravity, Files) ask the list for one source only.
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('../node_modules/react');
const { renderToStaticMarkup } = require('../node_modules/react-dom/server');
const { OriginTabs } = require('../src/MemoryDesktop.tsx');
const { MemoryExplorerController } = require('../src/memory-explorer.ts');

test('tabs in the approved order, Girru right after All; the active one is selected', () => {
  const html = renderToStaticMarkup(React.createElement(OriginTabs, { active: 'codex', onPick() {} }));
  const order = [...html.matchAll(/role="tab"[^>]*>(?:<[^>]+>)*?(?:<\/[^>]+>)*([A-Za-z ]+)<\/button>/g)].map(m => m[1].trim());
  assert.deepEqual(order, ['All', 'Girru', 'Claude Code', 'Codex', 'Antigravity', 'Files']);
  assert.match(html, /aria-selected="true"[^>]*>[\s\S]*?Codex<\/button>/);
  assert.doesNotMatch(html, /Gemini|Cursor|Lessons/);
});

test('a tab asks the list for that source only', async () => {
  const calls = [];
  const x = new MemoryExplorerController({ request: async (r) => { calls.push(r.path); return { status: 200, body: { scope: 'company', items: [], total: 0, nextCursor: null, facets: { type: {}, layer: {}, drawer: {}, source: {} } } }; } });
  await x.load();
  x.setApp('claude-code'); await new Promise(r => setTimeout(r, 400));
  assert.ok(calls.some(p => /app=claude-code/.test(p)), calls.join('\n'));
  x.setApp(''); await new Promise(r => setTimeout(r, 400));
  assert.ok(!/app=/.test(calls[calls.length - 1]), 'All sends no tab');
  x.dispose();
});

test('the window lets the tab through and keeps where a memory came from (MEM-UNIFY-01)', () => {
  const { memoryPagesPath, memoryPagesResponse } = require('../src/memory-pages-contract.js');
  const { allowed } = require('../scripts/application-server.cjs');
  assert.ok(memoryPagesPath('/api/memory/scopes/memories?scope=company&app=codex'));
  assert.ok(allowed('GET', '/api/memory/scopes/memories?scope=company&app=antigravity'));
  assert.ok(!memoryPagesPath('/api/memory/scopes/memories?scope=company&app=gemini'), 'unknown tab refused');
  const page = memoryPagesResponse('/api/memory/scopes/memories', 200, { scope: 'company', total: 1, nextCursor: null, facets: { type: {}, layer: {}, drawer: {}, source: {} },
    items: [{ id: 'm1', type: 'fact', preview: 'x', drawerId: 'owner', topicKey: null, importance: 5, layer: 'factual', createdAt: '2026-12-09T00:00:00', sourceAgentId: null, source: 'import', originApp: 'codex', originFile: 'AGENTS.md', alsoIn: ['claude-code', 'codex', 'antigravity', 'gemini'] }] });
  assert.equal(page.items[0].originApp, 'codex');
  assert.equal(page.items[0].originFile, 'AGENTS.md');
  assert.deepEqual(page.items[0].alsoIn, ['claude-code', 'codex', 'antigravity']);
});
