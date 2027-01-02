// SESSION-TASK-LINK-01 (board 09): outside conversations linked to tasks.
require('./load.cjs');
const { test } = require('node:test'), assert = require('node:assert/strict');
const React = require('../node_modules/react'), { renderToStaticMarkup } = require('../node_modules/react-dom/server');
const C = require('../src/session-links-contract.js'), L = require('../src/session-links.ts');
const { OutsideList, OutsideInspector } = require('../src/OutsideSessions.tsx');
const id = 'a'.repeat(32), rev = '00000000-0000-4000-8000-000000000001', path = C.sessionLinkPath(id);
const task = (cardId, more = {}) => ({ boardId: 'b1', cardId, no: null, title: cardId, state: 'To do', projectId: null, projectName: null, closed: false, ...more });

test('the contract takes the exact calls only', () => {
  const t = { boardId: 'b1', cardId: 'c1' };
  for (const [m, p, b] of [['GET', C.LINK_TASKS_PATH], ['GET', path], ['PUT', path, { task: t, rev: null }], ['PUT', path, { task: null, rev }], ['GET', C.cardSessionsPath('b1', 'c1')], ['POST', C.cardUnlinkPath('b1', 'c1'), { sessionId: id, rev }]]) assert.equal(C.allowedSessionLinks(m, p, b), true, `${m} ${p}`);
  for (const [m, p, b] of [['POST', C.LINK_TASKS_PATH, {}], ['DELETE', path], ['PUT', path], ['PUT', path, { task: t }], ['PUT', path, { task: { ...t, title: 'x' }, rev }], ['PUT', path, { task: t, rev: 'x' }], ['GET', `${path}/x`], ['GET', '/api/session-links/cards/../x'], ['GET', C.cardUnlinkPath('b1', 'c1')], ['GET', `${C.LINK_TASKS_PATH}?all=1`]]) assert.equal(C.allowedSessionLinks(m, p, b), false, `${m} ${p}`);
});
test('answers carry reviewed fields only', () => {
  const body = { rev, task: { ...task('c1', { no: 'T-4' }), description: 'private' }, extra: 1 }, once = C.sessionLinksResponse(path, 200, body);
  assert.deepEqual(once, { rev, task: task('c1', { no: 'T-4' }) }); assert.deepEqual(C.sessionLinksResponse(path, 200, once), once);
  const s = C.sessionLinksResponse(C.cardSessionsPath('b1', 'c1'), 200, { sessions: [{ id, source: 'codex', title: 'x', state: 'found', updatedAt: null, rev, text: 'private' }] });
  assert.deepEqual(Object.keys(s.sessions[0]), ['id', 'source', 'title', 'state', 'updatedAt', 'rev']);
  assert.deepEqual(C.sessionLinksResponse(path, 409, { code: 'link_changed', text: 'x' }), { code: 'link_changed' });
  assert.deepEqual(C.sessionLinksResponse(path, 500, { code: 'secret detail' }), { code: 'unavailable' });
  assert.throws(() => C.sessionLinksResponse(path, 200, { rev: 'x', task: null }));
});
test('the browser and the local bridge both use this contract', () => {
  const fs = require('node:fs'), read = f => fs.readFileSync(require('node:path').join(__dirname, '..', f), 'utf8');
  for (const f of ['src/session.ts', 'scripts/application-server.cjs']) { assert.match(read(f), /sessionLinksRoute\((path|target)\)\) return allowedSessionLinks/); assert.match(read(f), /sessionLinksResponse\(/); }
});
test('a change is sent once; a definite no and an unclear answer are told apart', async () => {
  const answer = async r => { let calls = 0; const out = await L.writeSessionLink({ request: async () => { calls++; if (r instanceof Error) throw r; return r; } }, id, task('c1'), rev); assert.equal(calls, 1); return out; };
  assert.deepEqual(await answer({ status: 200, body: { rev, task: null } }), { rev, task: null });
  for (const [r, want] of [[{ status: 409, body: { code: 'link_changed' } }, 'link_changed'], [{ status: 409, body: { code: 'task_closed' } }, 'task_closed'], [{ status: 404, body: { code: 'not_found' } }, 'task_closed'], [{ status: 400, body: { code: 'invalid_input' } }, 'refused'], [{ status: 503, body: { code: 'unavailable' } }, 'unknown'], [Error('offline'), 'unknown']]) assert.equal(await answer(r), want);
  let sent; await L.writeSessionLink({ request: async r => { sent = r.body; return { status: 200, body: {} }; } }, id, task('c1'), null); assert.deepEqual(sent, { task: { boardId: 'b1', cardId: 'c1' }, rev: null });
});
test('the own project comes first, tasks without one last; search takes title and number', () => {
  const all = [task('x'), task('web', { projectId: 'p2', projectName: 'Website', no: 'T-38', title: 'Write the price page' }), task('app', { projectId: 'p1', projectName: 'App', no: 'T-42', title: 'Menu icons' })];
  assert.deepEqual(L.groupTasks(all, '', { id: 'p1' }).map(g => g.name), ['App', 'Website', null]);
  assert.deepEqual(L.groupTasks(all, '', { name: 'Website' }).map(g => g.name), ['Website', 'App', null]);
  assert.deepEqual(L.groupTasks(all, 't-38 PRICE', {}).flatMap(g => g.tasks.map(t => t.cardId)), ['web']);
  assert.deepEqual(L.groupTasks(all, 'banner', {}), []);
});
test('a conversation opened from its task shows whatever its age, and says so; only that one', () => {
  const row = (c, h) => ({ id: c.repeat(32), source: 'codex', title: `Session ${c}`, cwd: '/demo', rootName: 'demo', project: null, updatedAt: new Date(Date.now() - h * 3_600_000).toISOString() });
  const reader = { subscribe: () => () => {}, getSnapshot: snap }, state = { phase: 'ready', sessions: [row('a', 1), row('b', 90), row('c', 90)], selected: [], archive: '' }; function snap() { return state; }
  const list = p => renderToStaticMarkup(React.createElement(OutsideList, { reader, query: '', selected: '', onSelect() {}, ...p }));
  assert.doesNotMatch(list({}), /Session b|Outside the last/);
  const html = list({ asked: 'b'.repeat(32), query: 'nothing like it' }); assert.match(html, /Outside the last 24 hours/); assert.match(html, /Session b/); assert.doesNotMatch(html, /Session c|Session a/);
  const recent = list({ asked: 'a'.repeat(32) }); assert.doesNotMatch(recent, /Outside the last/); assert.equal(recent.match(/Session a/g).length, 1);
  const insp = p => renderToStaticMarkup(React.createElement(OutsideInspector, { reader, projects: [], ...p }));
  assert.match(insp({ id: 'b'.repeat(32), asked: 'b'.repeat(32) }), /Session b/); assert.doesNotMatch(insp({ id: 'b'.repeat(32) }), /Session b/);
});
