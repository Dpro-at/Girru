// MemorySearchProject S1d (approved 2026-11-29): Memory files of a project shows the
// files read for memory and the memory files Girru writes, each with how it stands.
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('../node_modules/react');
const { renderToStaticMarkup } = require('../node_modules/react-dom/server');
const W = require('../src/MemoryProjectWork.tsx');
const { WrittenFiles } = require('../src/MemoryDesktop.tsx');
const { ProjectFilesController } = require('../src/project-files.ts');

const project = (files) => ({ projectId: 'girru', name: 'Girru', folder: '/x/girru', writeFiles: true, companyFacts: false, state: 'up_to_date', needsYou: false, writtenAt: null, version: 3, files });

test('each written file says in plain words how it stands', () => {
  assert.equal(W.writtenLine({ state: 'up_to_date', version: 3 }), 'Written by Girru · up to date');
  assert.equal(W.writtenLine({ state: 'changed_in_both', version: 3 }), 'Changed in the folder too · see Needs you');
  assert.match(W.writtenLine({ state: 'could_not_write', version: null }), /Could not be written/);
});

test('the list shows the written files, marks the ones that need you, and opens Coding apps', () => {
  const files = project([{ path: 'AGENTS.md', what: 'agents', version: 3, state: 'up_to_date' }, { path: '.girru/brief.md', what: 'brief', version: 3, state: 'changed_in_both' }]);
  const html = renderToStaticMarkup(React.createElement(W.GirruFilesList, { files, onOpen() {} }));
  assert.match(html, /Memory files Girru writes · 2/);
  assert.match(html, /AGENTS\.md[\s\S]*up to date/);
  assert.match(html, /data-attention="true"[\s\S]*\.girru\/brief\.md/);
  assert.match(html, /Coding apps and these files/);
  assert.equal(renderToStaticMarkup(React.createElement(W.GirruFilesList, { files: null })), '');
  assert.equal(renderToStaticMarkup(React.createElement(W.GirruFilesList, { files: project([]) })), '');
});

test('WrittenFiles finds the project folder by id and renders nothing before the files load', () => {
  const pf = new ProjectFilesController({ request: async () => ({ status: 404, body: {} }) });
  assert.equal(renderToStaticMarkup(React.createElement(WrittenFiles, { k: { pf }, project: { slug: 'girru', name: 'Girru' } })), '');
  pf.dispose?.();
});
