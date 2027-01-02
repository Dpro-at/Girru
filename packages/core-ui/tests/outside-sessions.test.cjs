// Runs › Running now: conversations of coding apps outside Girru (board 06).
require('./load.cjs');
const { test } = require('node:test'), assert = require('node:assert/strict');
const React = require('../node_modules/react'), { renderToStaticMarkup } = require('../node_modules/react-dom/server');
const { aheadOfClock, outsideSessions, OutsideList, OutsideInspector } = require('../src/OutsideSessions.tsx');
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
  const view = (given, projects, s = { ...given, updatedAt: new Date(Date.now() - 3_600_000).toISOString() }) => renderToStaticMarkup(React.createElement(OutsideInspector, { reader: reader({ sessions: [s], preview: { id: s.id, source: s.source, messages: [{ role: 'user', text: 'newest', cut: false }], older: '3-' + 'a'.repeat(16) } }), id: s.id, projects, onContinue() {} }));
  const button = /<button type="button" class="primary"([^>]*)>.*?Continue as a copy/;
  const ok = view(row('a', 'codex', 1), [{ id: 'p', name: 'Demo', folder: '/demo' }]);
  assert.doesNotMatch(button.exec(ok)[1], /disabled/); assert.match(ok, /newest/); assert.match(ok, /Show older messages/); assert.match(ok, /same project files/); assert.match(ok, /does not mean it is done/);
  const none = view(row('a', 'codex', 1), [{ id: 'p', name: 'Demo', folder: '/demo/sub' }]);
  assert.match(button.exec(none)[1], /disabled/); assert.match(none, /add its folder as a project/);
  const two = view(row('a', 'codex', 1), [{ id: 'p', name: 'Demo', folder: '/demo' }, { id: 'q', name: 'Twin', folder: '/demo' }]);
  assert.match(button.exec(two)[1], /disabled/); assert.match(two, /More than one project/); assert.doesNotMatch(two, /Suggest to memory/);
  const agy = view(row('a', 'antigravity', 1), [{ id: 'p', name: 'Demo', folder: '/demo' }]);
  assert.doesNotMatch(agy, /Continue as a copy/); assert.match(agy, /saves only the text/);
});
test('a reader of another sign-in or connection is never drawn, and its late answers are dropped', async () => {
  const { scopedReader } = require('../src/use-session-reader.ts'), { LocalImportController } = require('../src/local-import.ts');
  const a = {}, b = {}, made = { client: a, epoch: 1, reader: 'reader' };
  assert.deepEqual([scopedReader(made, a, 1), scopedReader(made, a, 2), scopedReader(made, b, 1), scopedReader(made, a, 1, false), scopedReader(null, a, 1)], ['reader', null, null, null, null]);
  let answer; const s = row('a', 'codex', 1), calls = [];
  const c = new LocalImportController({ request: r => { calls.push(r.path); return r.path.endsWith('/latest') ? new Promise(done => { answer = done; }) : Promise.resolve({ status: 200, body: { sessions: [s] } }); } });
  await c.load(); const pending = c.preview(s.id); c.dispose();
  answer({ status: 200, body: { id: s.id, source: 'codex', messages: [{ role: 'user', text: 'private', cut: false }], older: null } }); await pending;
  assert.equal(calls.length, 2); assert.deepEqual([c.getSnapshot().sessions, c.getSnapshot().preview], [[], undefined]);
});
test('a picked conversation that left the list shows nothing of it', () => {
  const html = renderToStaticMarkup(React.createElement(OutsideInspector, { reader: reader({ sessions: [] }), id: 'a'.repeat(32), projects: [{ id: 'p', name: 'Demo', folder: '/demo' }], onContinue() {} }));
  assert.doesNotMatch(html, /Session|Continue as a copy/);
});
test('a file time in the future is called unclear, not "seen now"', () => {
  const s = row('a', 'codex', 0, { updatedAt: new Date(Date.now() + 3_600_000).toISOString() });
  const html = renderToStaticMarkup(React.createElement(OutsideList, { reader: reader({ sessions: [s] }), query: '', selected: '', onSelect() {} }));
  assert.match(html, /time unclear/); assert.doesNotMatch(html, />seen /);
  assert.deepEqual([aheadOfClock(new Date(now + 60_000).toISOString(), now), aheadOfClock(new Date(now + 180_000).toISOString(), now)], [false, true]);
});
test('a suggestion is one short text of the owner; the contract takes nothing else', async () => {
  const { allowedLocalImport, localImportResponse } = require('../src/local-import-contract.js'), { LocalImportController } = require('../src/local-import.ts'), { SuggestToMemory } = require('../src/OutsideSessions.tsx');
  const s = row('a', 'codex', 1), path = `/api/memory/import/local/sessions/${s.id}/suggest`;
  const good = { text: 'Done: 12 icons.', projectId: 'p-1' };
  assert.equal(allowedLocalImport('POST', path, good), true);
  for (const body of [undefined, {}, { text: 'x' }, { ...good, text: ' ' }, { ...good, text: 'x'.repeat(2001) }, { ...good, projectId: '../x' }, { ...good, drawer: 'owner' }]) assert.equal(allowedLocalImport('POST', path, body), false);
  assert.equal(allowedLocalImport('GET', path), false);
  assert.deepEqual(localImportResponse(path, 200, { result: 'proposed', projectId: 'p-1', text: 'private' }), { result: 'proposed', projectId: 'p-1' });
  assert.throws(() => localImportResponse(path, 200, { proposed: false }));
  assert.deepEqual([localImportResponse(path, 409, { code: 'no_project' }), localImportResponse(path, 422, { code: 'has_secret' })], [{ code: 'no_project' }, { code: 'has_secret' }]);
  const sent = []; let reply;
  const c = new LocalImportController({ request: async r => { if (r.method === 'POST') { sent.push(r.body); if (reply instanceof Error) throw reply; return reply; } return { status: 200, body: { sessions: [s] } }; } });
  await c.load();
  for (const [answer, want] of [[{ status: 200, body: { result: 'proposed', projectId: 'p-1' } }, 'proposed'], [{ status: 200, body: { result: 'already_known', projectId: 'p-1' } }, 'already_known'], [{ status: 200, body: { result: 'not_proposed', projectId: 'p-1' } }, 'not_proposed'],
    [{ status: 200, body: { result: 'proposed', projectId: 'p-2' } }, 'unknown'], [{ status: 409, body: { code: 'no_project' } }, 'no_project'], [{ status: 422, body: { code: 'has_secret' } }, 'has_secret'], [{ status: 500, body: {} }, 'unknown'], [Error('lost'), 'unknown']]) { reply = answer; assert.equal(await c.suggest(s.id, 'p-1', 'a'), want); }
  assert.equal(sent.length, 8, 'an unclear answer is never sent again by itself'); assert.equal(await c.suggest('b'.repeat(32), 'p-1', 'a'), 'unknown'); assert.equal(sent.length, 8); c.dispose();
  const html = renderToStaticMarkup(React.createElement(SuggestToMemory, { reader: reader({}), id: s.id, project: { id: 'p-1', name: 'Demo shop' }, last: 'The newest answer', onClose() {} }));
  assert.match(html, /The newest answer/); assert.match(html, /never the whole conversation/); assert.match(html, /For the project .*Demo shop/);
});
