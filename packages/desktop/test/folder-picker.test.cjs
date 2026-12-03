'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createFolderPicker } = require('../src/folder-picker.cjs');

function fixture() {
  const calls = [], steps = [];
  let finish;
  const dialog = { showOpenDialog: (win, options) => { calls.push(options); steps.push('dialog'); return new Promise(r => { finish = r; }); } };
  const app = { focus: o => steps.push(`app.focus:${o.steal}`) };
  const win = { isMinimized: () => true, restore: () => steps.push('restore'), show: () => steps.push('show'), focus: () => steps.push('focus') };
  return { calls, steps, win, picker: createFolderPicker({ dialog, app }), finish: r => finish(r) };
}

test('the window comes to the front before the chooser opens', async () => {
  const f = fixture();
  const answer = f.picker.choose(f.win, { multiple: false });
  assert.deepEqual(f.steps, ['restore', 'show', 'app.focus:true', 'focus', 'dialog']);
  assert.deepEqual(f.calls[0], { title: 'Choose a project folder', properties: ['openDirectory'] });
  f.finish({ canceled: false, filePaths: ['/work/team-list'] });
  assert.deepEqual(await answer, ['/work/team-list']);
});

test('asking again while a chooser is open brings it back and shares its answer; no second chooser', async () => {
  const f = fixture();
  const first = f.picker.choose(f.win, { multiple: false });
  const second = f.picker.choose(f.win, { multiple: false });
  assert.equal(f.calls.length, 1);
  assert.equal(f.steps.filter(s => s === 'focus').length, 2);
  assert.equal(f.picker.isOpen(), true);
  f.finish({ canceled: true, filePaths: [] });
  assert.deepEqual(await first, []);
  assert.deepEqual(await second, []);
  assert.equal(f.picker.isOpen(), false);
  // Once closed, the next ask opens a new chooser.
  f.picker.choose(f.win, { multiple: true });
  assert.equal(f.calls.length, 2);
  assert.deepEqual(f.calls[1], { title: 'Choose project folders', properties: ['openDirectory', 'multiSelections'] });
});

test('a chooser that fails counts as cancelled and frees the next one', async () => {
  const dialog = { showOpenDialog: () => Promise.reject(new Error('gone')) };
  const picker = createFolderPicker({ dialog, app: { focus() {} } });
  const win = { isMinimized: () => false, restore() {}, show() {}, focus() {} };
  assert.deepEqual(await picker.choose(win, { multiple: false }), []);
  assert.equal(picker.isOpen(), false);
});
