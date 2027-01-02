// Runs › Running now: conversations of coding apps outside Girru (board 06).
require('./load.cjs');
const { test } = require('node:test'), assert = require('node:assert/strict');
const React = require('../node_modules/react'), { renderToStaticMarkup } = require('../node_modules/react-dom/server');
const { outsideSessions, OutsideList, OutsideInspector } = require('../src/OutsideSessions.tsx');
const now = Date.parse('2027-01-02T12:00:00Z'), ago = h => new Date(now - h * 3_600_000).toISOString();
const row = (id, source, h, more = {}) => ({ id: id.repeat(32), source, title: 'Session ' + id, cwd: '/demo', rootName: 'demo', project: null, updatedAt: ago(h), turns: null, ...more });
const reader = state => ({ subscribe: () => () => {}, getSnapshot: () => ({ phase: 'ready', sessions: [], selected: [], archive: '', ...state }), load() {}, preview() {}, closePreview() {}, olderMessages() {} });

test('only the last 24 hours of the three apps, newest first, and searchable', () => {
  const all = [row('a', 'codex', 5), row('b', 'claude-code', 1), row('c', 'antigravity', 23), row('d', 'codex', 25), row('e', 'gemini-cli', 1)];
  assert.deepEqual(outsideSessions(all, '', now).map(s => s.id[0]), ['b', 'a', 'c']);
  assert.deepEqual(outsideSessions(all, 'antigrav', now).map(s => s.id[0]), ['c']);
});
test('an outside session is never shown as working or done, and nothing offers to stop it', () => {
  const s = row('a', 'codex', 0, { updatedAt: new Date().toISOString() });
  const html = renderToStaticMarkup(React.createElement(OutsideList, { reader: reader({ sessions: [s] }), query: '', selected: '', onSelect() {} }));
  assert.match(html, /Unknown/); assert.match(html, /Girru cannot stop these/); assert.doesNotMatch(html, />Working<|>Done</);
  assert.match(renderToStaticMarkup(React.createElement(OutsideList, { reader: reader({ phase: 'idle' }), query: '', selected: '', onSelect() {} })), /Look for sessions/);
});
test('a copy needs a project with the same folder; Antigravity can only be read', () => {
  const view = (s, projects) => renderToStaticMarkup(React.createElement(OutsideInspector, { reader: reader({ preview: { id: s.id, source: s.source, messages: [{ role: 'user', text: 'newest', cut: false }], older: '3-' + 'a'.repeat(16) } }), session: s, projects, onContinue() {} }));
  const button = /<button type="button" class="primary"([^>]*)>.*?Continue as a copy/;
  const ok = view(row('a', 'codex', 1), [{ id: 'p', name: 'Demo', folder: '/demo' }]);
  assert.doesNotMatch(button.exec(ok)[1], /disabled/); assert.match(ok, /newest/); assert.match(ok, /Show older messages/); assert.match(ok, /same project files/); assert.match(ok, /does not mean it is done/);
  const none = view(row('a', 'codex', 1), [{ id: 'p', name: 'Demo', folder: '/demo/sub' }]);
  assert.match(button.exec(none)[1], /disabled/); assert.match(none, /add its folder as a project/);
  const agy = view(row('a', 'antigravity', 1), [{ id: 'p', name: 'Demo', folder: '/demo' }]);
  assert.doesNotMatch(agy, /Continue as a copy/); assert.match(agy, /saves only the text/);
});
