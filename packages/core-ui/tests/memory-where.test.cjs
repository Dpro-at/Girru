// MemorySearchProject S1e (approved 2026-11-29): one number per memory and
// "Where it appears" in its panel: the memory itself, Girru's files that hold it
// (same, or an older copy written again on the next round), the number agents pass to memory_where.
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('../node_modules/react');
const { renderToStaticMarkup } = require('../node_modules/react-dom/server');
const W = require('../src/MemoryProjectWork.tsx');
const { projectFilesWherePath, projectFilesUpdatePath } = require('../src/project-files-contract.js');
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

test('part 2: the owner\'s files after Girru\'s; only a line that says something else offers "Update the file"', () => {
  const w = where({ ownerFiles: [
    { path: 'docs/CONTRIBUTING.md', line: 12, text: 'Release notes in Arabic and English', state: 'different' },
    { path: 'README.md', line: 3, text: 'Release notes are written in English', state: 'same' },
    { path: 'docs/notes.md', line: null, text: null, state: 'mentions' },
  ] });
  const r = W.whereRows(w);
  assert.deepEqual(r.rows.slice(3).map((x) => [x.name, x.line, !!x.update]), [
    ['docs/CONTRIBUTING.md · line 12 (your file)', 'says something else: “Release notes in Arabic and English”', true],
    ['README.md · line 3 (your file)', 'says the same', false],
    ['docs/notes.md (your file)', 'mentions it', false],
  ]);
  const picked = [];
  const html = renderToStaticMarkup(React.createElement(W.WhereItAppears, { where: w, onUpdate: (f) => picked.push(f) }));
  assert.equal((html.match(/>Update the file<\/button>/g) || []).length, 1);
  assert.match(html, /you see the change first, and Undo works/);
  // Only owner files and no Girru file: no "not in the project files" note.
  assert.equal(W.whereRows(where({ files: [], ownerFiles: w.ownerFiles })).note, null);
  const sheet = renderToStaticMarkup(React.createElement(W.UpdatePreviewBody, { preview: { path: 'docs/CONTRIBUTING.md', line: 12, before: '- Release notes in Arabic and English', after: '- Release notes are written in English', previewHash: 'h' } }));
  assert.match(sheet, /line 12\. Only this line changes/);
  assert.match(sheet, /dk-update-before[^>]*><small>Now<\/small>- Release notes in Arabic and English/);
});

test('part 2: preview, write and undo go to the project\'s update-file route; a refusal says why', async () => {
  const calls = []; const notices = [];
  const preview = { path: 'docs/C.md', line: 7, before: 'a', after: 'b', previewHash: 'h' };
  const answers = [{ status: 200, body: { preview } }, { status: 200, body: { path: 'docs/C.md', line: 7, undo: 'ofu_1' } }, { status: 200, body: { path: 'docs/C.md' } }, { status: 409, body: { error: 'The file changed since the preview; look again', code: 'changed' } }];
  const c = new ProjectFilesController({ request: async (r) => { calls.push(r); return answers.shift(); } });
  c.say = (t) => notices.push(t);
  assert.deepEqual(await c.previewUpdate('p1', { id: 'm1', path: 'docs/C.md', line: 7 }), preview);
  assert.equal(calls[0].path, projectFilesUpdatePath('p1', { id: 'm1', path: 'docs/C.md', line: 7 }));
  assert.match(calls[0].path, /update-file\?id=m1&path=docs%2FC\.md&line=7$/);
  assert.equal(await c.applyUpdate('p1', 'm1', preview), 'ofu_1');
  assert.deepEqual(calls[1], { method: 'POST', path: projectFilesUpdatePath('p1'), body: { id: 'm1', path: 'docs/C.md', line: 7, previewHash: 'h' } });
  assert.equal(await c.undoUpdate('p1', 'ofu_1'), true);
  assert.deepEqual(calls[2], { method: 'POST', path: `${projectFilesUpdatePath('p1')}/undo`, body: { undo: 'ofu_1' } });
  assert.equal(await c.applyUpdate('p1', 'm1', preview), null);
  assert.deepEqual(notices, ['The file changed since the preview; look again']);
});

test('live check fix: the real session contract lets where and update-file through, with safe fields only', () => {
  const { allowedRequest } = require('../src/session.ts');
  const C2 = require('../src/project-files-contract.js');
  const id = '43380a02-42c1-4aa5-ab93-88d60a45fee7', mem = '51718b8e-af95-4e18-98e0-449665c47f0e';
  const wherePath = projectFilesWherePath(id, mem);
  assert.equal(allowedRequest('GET', wherePath), true);
  assert.equal(allowedRequest('GET', `${projectFilesWherePath(id, mem)}&x=1`), false);
  const prev = projectFilesUpdatePath(id, { id: mem, path: 'docs/NOTES.md', line: 7 });
  assert.equal(allowedRequest('GET', prev), true);
  for (const bad of ['.girru/brief.md', '../x.md', '/etc/x.md', 'docs/a.pdf']) assert.equal(allowedRequest('GET', projectFilesUpdatePath(id, { id: mem, path: bad, line: 1 })), false, bad);
  const h = 'a'.repeat(64);
  assert.equal(allowedRequest('POST', projectFilesUpdatePath(id), { id: mem, path: 'docs/NOTES.md', line: 7, previewHash: h }), true);
  assert.equal(allowedRequest('POST', projectFilesUpdatePath(id), { id: mem, path: 'docs/NOTES.md', line: 7, previewHash: h, extra: 1 }), false);
  assert.equal(allowedRequest('POST', `${projectFilesUpdatePath(id)}/undo`, { undo: 'ofu_abc' }), true);
  const w = C2.projectFilesResponse(wherePath, 200, { where: { id: mem, kind: 'memory', version: 2, inBrief: true, folderMissing: false, secret: 'x',
    files: [{ path: 'AGENTS.md', version: 2, current: true }, { path: '/etc/passwd', version: 1, current: true }],
    ownerFiles: [{ path: 'docs/NOTES.md', line: 7, text: 'Release notes in Arabic and English', state: 'different' }, { path: '../up.md', line: 1, text: 'x', state: 'same' }] } });
  assert.deepEqual(w.where.files, [{ path: 'AGENTS.md', version: 2, current: true }]);
  assert.deepEqual(w.where.ownerFiles, [{ path: 'docs/NOTES.md', line: 7, text: 'Release notes in Arabic and English', state: 'different' }]);
  assert.equal('secret' in w.where, false);
  assert.throws(() => C2.projectFilesResponse(wherePath, 200, { where: { id: 'another-id' } }));
  const p = C2.projectFilesResponse(prev, 200, { preview: { path: 'docs/NOTES.md', line: 7, before: 'a', after: 'b', previewHash: h } });
  assert.deepEqual(p.preview, { path: 'docs/NOTES.md', line: 7, before: 'a', after: 'b', previewHash: h });
  assert.deepEqual(C2.projectFilesResponse(prev, 409, { code: 'changed', error: 'x' }), { code: 'changed' });
});
