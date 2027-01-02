const assert = require('node:assert/strict');
const test = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
require('./load.cjs');
const React = require('../node_modules/react');
const { keepComposingKeys } = require('../src/composing-keys.ts');
const { SessionClient } = require('../src/session.ts');
const { BoardController } = require('../src/board.ts');
const { TaskBoard } = require('../src/TaskBoard.tsx');
const { createLoginMock } = require('../src/session-mock.ts');

test('Enter and Escape that choose a word while writing it never add, close or save anything', async t => {
  const { JSDOM } = require('../../backend/node_modules/jsdom');
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://127.0.0.1/' }), before = {};
  for (const [k, v] of Object.entries({ window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })) { before[k] = global[k]; global[k] = v; }
  keepComposingKeys(dom.window);
  const seen = []; dom.window.addEventListener('keydown', e => seen.push(e.key), true);
  const client = new SessionClient({ mock: createLoginMock() }); client.selectMode('mock'); await client.discoverSetup();
  await client.login('demo@example.invalid', 'mock-only');
  const board = new BoardController(client); await board.load();
  const { createRoot } = require('../node_modules/react-dom/client'), root = createRoot(document.getElementById('root'));
  t.after(async () => { await React.act(async () => root.unmount()); board.dispose(); Object.assign(global, before); dom.window.close(); });
  await React.act(async () => root.render(React.createElement(TaskBoard, { controller: board })));
  await React.act(async () => document.querySelector('.board-add-card').click());
  const field = () => document.querySelector('.board-new-card input');
  const write = text => React.act(async () => { Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(field(), text); field().dispatchEvent(new dom.window.Event('input', { bubbles: true })); });
  const press = (key, more) => React.act(async () => { field().dispatchEvent(new dom.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more })); });
  const count = board.getSnapshot().cards.length;
  await write('会議');
  await press('Enter', { isComposing: true }); assert.equal(board.getSnapshot().cards.length, count, 'Enter that chooses a word adds no task');
  await press('Escape', { isComposing: true }); await press('Enter', { keyCode: 229 });
  assert.equal(board.getSnapshot().cards.length, count); assert.equal(field()?.value, '会議'); assert.deepEqual(seen, []);
  await write('会議の準備'); await press('Enter', { keyCode: 13 });
  assert.deepEqual(board.getSnapshot().cards.slice(count).map(c => c.title), ['会議の準備']); assert.deepEqual(seen, ['Enter']);
});

test('the terminal still gets these keys: it needs them to write such words', () => {
  const { JSDOM } = require('../../backend/node_modules/jsdom');
  const { window } = new JSDOM('<div class="xterm"><textarea></textarea></div><input>'), seen = [];
  keepComposingKeys(window);
  for (const el of window.document.querySelectorAll('textarea, input')) { el.addEventListener('keydown', () => seen.push(el.tagName)); el.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Process', keyCode: 229, bubbles: true })); }
  assert.deepEqual(seen, ['TEXTAREA']);
  window.close();
});

test('the app takes care of these keys before anything else listens', () => {
  const main = readFileSync(join(__dirname, '../src/main.tsx'), 'utf8');
  assert.ok(main.indexOf('keepComposingKeys(window);') > 0 && main.indexOf('keepComposingKeys(window);') < main.indexOf('createRoot(root)'));
});
