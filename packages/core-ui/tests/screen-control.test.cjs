// SCREEN-SWITCH-01: the settings row, its two windows, and the words on the chat cards.
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('../../backend/node_modules/jsdom');
const dom = new JSDOM('<!doctype html><html lang="en"><body></body></html>', { url: 'http://localhost/' });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Event: dom.window.Event, IS_REACT_ACT_ENVIRONMENT: true });
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.window.navigator });
const React = require('../node_modules/react'); const { act } = React;
const { createRoot } = require('../node_modules/react-dom/client');
const { ScreenControlSwitch } = require('../src/ScreenControlSwitch.tsx');
const { macAskWords } = require('../src/ChatMoments.tsx');
const APPS = [{ id: 'a', name: 'Notes' }, { id: 'b', name: 'Numbers' }];
async function show(first) {
  let s = first; const sent = [];
  const client = { request: async r => { sent.push(r); if (!s) return { status: 403, body: {} }; if (r.path.endsWith('/apps')) return { status: 200, body: { apps: APPS } }; if (r.method === 'PUT') s = { ...s, on: r.body.on, ends: r.body.ends, apps: APPS.filter(a => r.body.apps.includes(a.id)) }; return { status: 200, body: s }; } };
  const el = document.body.appendChild(document.createElement('div')), root = createRoot(el);
  await act(async () => root.render(React.createElement(ScreenControlSwitch, { client })));
  const press = async (b) => act(async () => b.click());
  return { el, sent, press, button: t => [...el.querySelectorAll('button')].find(b => b.textContent.trim() === t), close: () => act(async () => root.unmount()) };
}
const OFF = { support: 'ok', on: false, ends: 'close', apps: [], access: null };

test('off: the switch opens the choice, nothing is chosen in advance, and only the choice is sent', async () => {
  const p = await show(OFF);
  await p.press(p.el.querySelector('.switch input'));
  assert.ok(!p.sent.some(r => r.method === 'PUT'), 'opening the window changes nothing');
  const boxes = [...p.el.querySelectorAll('.screen-pick input')]; assert.equal(boxes.length, 2); assert.ok(boxes.every(b => !b.checked));
  assert.equal(p.button('Turn on').disabled, true);
  await p.press(boxes[1]); await p.press(p.button('Turn on for 1 app'));
  assert.deepEqual(p.sent.find(r => r.method === 'PUT').body, { on: true, ends: 'close', apps: ['b'] });
  assert.equal(p.el.querySelector('.switch input').checked, true);
  await p.close();
});
test('on: remove an app, and turning it off needs one press', async () => {
  const p = await show({ ...OFF, on: true, access: true, apps: APPS });
  await p.press(p.el.querySelector('[aria-label="Remove Notes"]'));
  assert.deepEqual(p.sent.at(-1).body, { on: true, ends: 'close', apps: ['b'] });
  await p.press(p.el.querySelector('.switch input')); assert.equal(p.sent.at(-1).body.on, false);
  await p.close();
});
test('macOS access missing, another system, and a member', async () => {
  let p = await show({ ...OFF, access: false });
  await p.press(p.el.querySelector('.switch input')); await p.press(p.el.querySelector('.screen-pick input')); await p.press(p.button('Turn on for 1 app'));
  assert.match(p.el.textContent, /macOS must allow it too/); assert.match(p.el.textContent, /macOS does not allow it yet/); assert.equal(p.el.querySelector('.switch input').checked, true); await p.close();
  p = await show({ ...OFF, support: 'platform' }); assert.match(p.el.textContent, /Works on a Mac only/); assert.equal(p.el.querySelector('input').disabled, true); await p.close();
  p = await show(null); assert.match(p.el.textContent, /Only the owner can change this/); assert.equal(p.el.querySelector('input'), null); await p.close();
});
test('the chat cards say the stored request, and only that', () => {
  const t = macAskWords('Nora', 'mac_task_start', { apps: ['Notes', 'Numbers'], steps: ['Read', 'Write'] });
  assert.match(t.recap, /Nora wants to use Notes and Numbers/); assert.deepEqual(t.steps, ['Read', 'Write']); assert.equal(t.main, 'Allow for this task');
  assert.match(macAskWords('Nora', 'mac_press_owner', { app: 'Notes', id: 2, label: 'Delete' }).recap, /“Delete” in Notes/);
  assert.match(macAskWords('Nora', 'mac_press_owner', { app: 'Notes', id: 2, label: '' }).recap, /without a name/);
  assert.match(macAskWords('Nora', 'mac_press_owner', { app: 'Notes', keys: 'return', on: 'Button “Send”' }).recap, /return key in Notes, on: Button “Send”/);
  for (const bad of [null, {}, { apps: 'Notes', steps: ['x'] }, { apps: ['Notes'] }, { apps: ['Notes', 3], steps: ['x'] }]) assert.equal(macAskWords('Nora', 'mac_task_start', bad), null);
  assert.equal(macAskWords('Nora', 'other_tool', { app: 'Notes' }), null);
});
