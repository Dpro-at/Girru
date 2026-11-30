// MemorySearchProject S1e (approved 2026-11-29): one number per memory and
// "Where it appears" in its panel: the memory itself, Girru's files that hold it
// (same, or an older copy written again on the next round), the number agents pass to memory_where.
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('../node_modules/react');
const { renderToStaticMarkup } = require('../node_modules/react-dom/server');
const W = require('../src/MemoryProjectWork.tsx');
const { projectFilesWherePath } = require('../src/project-files-contract.js');
const { ProjectFilesController } = require('../src/project-files.ts');

const where = (over = {}) => ({ id: 'a1b2c3d4e5f6', kind: 'memory', version: 3, inBrief: true, files: [{ path: 'AGENTS.md', version: 3, current: true }, { path: '.girru/brief.md', version: 3, current: true }], folderMissing: false, ...over });

test('rows: the original, then each Girru file "same as memory"; an older copy asks to be written again', () => {
  const r = W.whereRows(where());
  assert.deepEqual(r.rows.map((x) => [x.name, x.line]), [
    ['Girru memory (the original)', 'version 3'],
    ['AGENTS.md · Girru section', 'same as memory · written by Girru'],
    ['.girru/brief.md', 'same as memory · written by Girru'],
  ]);
  assert.equal(r.stale, false); assert.equal(r.note, null);
  const old = W.whereRows(where({ files: [{ path: 'AGENTS.md', version: 2, current: false }] }));
  assert.equal(old.stale, true);
  assert.match(old.rows[1].line, /older copy \(version 2\) · Girru writes it again/);
  assert.equal(old.rows[1].attention, true);
});

test('notes: not written yet, not among the important ones, folder missing; a pinned fact', () => {
  assert.match(W.whereRows(where({ files: [] })).note, /Not in the project files yet/);
  assert.match(W.whereRows(where({ files: [], inBrief: false })).note, /only the most important memories/);
  assert.match(W.whereRows(where({ files: [], folderMissing: true })).note, /folder is not on this computer/);
  const p = W.whereRows(where({ kind: 'pinned', version: null, files: [{ path: 'AGENTS.md', version: null, current: true }] }));
  assert.deepEqual([p.rows[0].name, p.rows[0].line], ['Girru memory (pinned)', 'pinned for every agent']);
});

test('the part: number, rows, "Write the files again" only for an older copy; loading, error, nothing', () => {
  const html = renderToStaticMarkup(React.createElement(W.WhereItAppears, { where: where(), onWriteAgain() {}, onCopy() {} }));
  assert.match(html, /Where it appears/);
  assert.match(html, /Memory <span title="a1b2c3d4e5f6">#a1b2c3d4<\/span> · version 3/);
  assert.match(html, /Copy its number/);
  assert.doesNotMatch(html, /Write the files again/);
  const stale = renderToStaticMarkup(React.createElement(W.WhereItAppears, { where: where({ files: [{ path: 'AGENTS.md', version: 2, current: false }] }), onWriteAgain() {} }));
  assert.match(stale, /data-attention="true"/);
  assert.match(stale, /Write the files again/);
  assert.match(renderToStaticMarkup(React.createElement(W.WhereItAppears, { where: 'loading' })), /Looking in the project files/);
  assert.match(renderToStaticMarkup(React.createElement(W.WhereItAppears, { where: 'error' })), /Could not look/);
  assert.equal(renderToStaticMarkup(React.createElement(W.WhereItAppears, { where: null })), '');
});

test('the controller asks the project\'s where route; 404 is "not there", other answers an error', async () => {
  const calls = [];
  const answers = [{ status: 200, body: { where: where() } }, { status: 404, body: {} }, { status: 500, body: {} }];
  const c = new ProjectFilesController({ request: async (r) => { calls.push(r); return answers.shift(); } });
  assert.deepEqual(await c.where('p1', 'a1 b'), where());
  assert.deepEqual(calls[0], { method: 'GET', path: projectFilesWherePath('p1', 'a1 b') });
  assert.match(calls[0].path, /\/where\?id=a1%20b$/);
  assert.equal(await c.where('p1', 'x'), null);
  assert.equal(await c.where('p1', 'x'), 'error');
});
