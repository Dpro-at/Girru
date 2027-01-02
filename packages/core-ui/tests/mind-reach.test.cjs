// R40 board 5: Settings › Permissions › What Mind can reach — owner picks one of three; members see it disabled;
// the never-list and the always-ask line always show; the footer line words follow the choice.
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('../../backend/node_modules/jsdom');
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Event: dom.window.Event, MouseEvent: dom.window.MouseEvent, IS_REACT_ACT_ENVIRONMENT: true });
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.window.navigator });
const React = require('../node_modules/react'); const { act } = React;
const { createRoot } = require('../node_modules/react-dom/client');
const { MindReachSettings, mindReachChip } = require('../src/MindReachSettings.tsx');
const { mindReachResponse } = require('../src/session.ts');
const mount = async (el) => { const box = document.createElement('div'); document.body.append(box); const root = createRoot(box); await act(async () => root.render(el)); await act(async () => { await new Promise(r => setTimeout(r, 0)); }); return { box, root }; };
const client = (state, calls = []) => ({ async request(r) { calls.push(r); if (r.method === 'PUT') { if (!state.canChange) return { status: 403, body: {} }; state.level = r.body.level; return { status: 200, body: { level: r.body.level } }; } return { status: 200, body: { ...state } }; } });

test('the footer words follow the choice', () => {
  assert.equal(mindReachChip({ level: 'projects', projects: ['a', 'b', 'c'] }), 'Mind · 3 projects');
  assert.equal(mindReachChip({ level: 'projects', projects: ['a'] }), 'Mind · 1 project');
  assert.equal(mindReachChip({ level: 'read' }), 'Mind · reads Mac');
  assert.equal(mindReachChip({ level: 'change' }), 'Mind · whole Mac');
});

test('the response filter keeps only the page fields', () => {
  assert.deepEqual(mindReachResponse({ level: 'read', canChange: true, projects: ['A'], mac: 'given', token: 'x', home: '/Users/x' }), { level: 'read', canChange: true, projects: ['A'], mac: 'given' });
  assert.deepEqual(mindReachResponse({ level: 'all' }), {});
});

test('owner: Read and change everywhere is marked recommended; choosing Projects only saves it; never-list shows', async () => {
  const calls = [], state = { level: 'read', canChange: true, projects: ['agent_player', 'Flowxtra'], mac: 'given' };
  const { box, root } = await mount(React.createElement(MindReachSettings, { client: client(state, calls) }));
  const radios = [...box.querySelectorAll('input[type=radio]')];
  assert.equal(radios.length, 3); assert.ok(radios[1].checked);
  assert.match(box.textContent, /Read and change everywhere · recommended/);
  assert.match(box.textContent, /Your home folder.*read/);
  assert.match(box.textContent, /agent_player, Flowxtra/);
  assert.match(box.textContent, /macOS lets Girru open your folders/);
  assert.match(box.textContent, /Passwords and keys \(\.env, \.ssh, Keychain\)/);
  assert.match(box.textContent, /Other people’s user folders/);
  assert.match(box.textContent, /Deleting, installing and paying always ask/);
  await act(async () => { radios[0].click(); });
  await act(async () => { await new Promise(r => setTimeout(r, 0)); });
  assert.deepEqual(calls.find(c => c.method === 'PUT'), { method: 'PUT', path: '/api/me/mind-reach', body: { level: 'projects' } });
  assert.ok(box.querySelectorAll('input[type=radio]')[0].checked);
  await act(async () => root.unmount()); box.remove();
});

test('not the owner: the choice is disabled; no project and macOS not given show their lines', async () => {
  const calls = [], state = { level: 'projects', canChange: false, projects: [], mac: 'missing' };
  const { box, root } = await mount(React.createElement(MindReachSettings, { client: client(state, calls) }));
  assert.ok([...box.querySelectorAll('input[type=radio]')].every(r => r.disabled));
  assert.match(box.textContent, /Only the owner can change this/);
  assert.match(box.textContent, /No folder yet\. Add a project, or choose Read everywhere/);
  assert.match(box.textContent, /macOS has not let Girru open/);
  assert.equal(calls.filter(c => c.method === 'PUT').length, 0);
  await act(async () => root.unmount()); box.remove();
});

test('the local bridge passes only GET and PUT { level } of the three levels', async () => {
  const { allowedMePrefs, mePrefsResponse } = await import('../src/me-prefs-contract.js');
  assert.ok(allowedMePrefs('GET', '/api/me/mind-reach', undefined));
  assert.ok(allowedMePrefs('PUT', '/api/me/mind-reach', { level: 'read' }));
  for (const b of [{ level: 'all' }, { level: 'read', x: 1 }, {}]) assert.equal(allowedMePrefs('PUT', '/api/me/mind-reach', b), false);
  assert.equal(allowedMePrefs('POST', '/api/me/mind-reach', { level: 'read' }), false);
  assert.deepEqual(mePrefsResponse('/api/me/mind-reach', 200, { level: 'change', secret: 1 }), { level: 'change' });
});
