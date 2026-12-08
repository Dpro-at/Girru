'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { englishT } = require('./page-words.cjs');

const pages = path.join(__dirname, '..', 'src', 'pages');
class Element {
  constructor(tag = 'div') { this.tag = tag; this.children = []; this.hidden = false; this.disabled = false; this.textContent = ''; this.attributes = {}; this.open = false; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  setAttribute(key, value) { this.attributes[key] = value; }
  showModal() { this.open = true; }
  close() { this.open = false; }
}

class Node extends Element {
  constructor(id) { super(); this.id = id; this.listeners = {}; this.value = ''; this.dataset = {}; this.classList = { removed: [], remove: c => this.classList.removed.push(c) }; }
  addEventListener(type, fn) { this.listeners[type] = fn; }
  removeAttribute(key) { delete this.attributes[key]; }
  focus() { this.focused = true; }
}
function page(file, ids, api, search = '') {
  const elements = Object.fromEntries(ids.map(id => [id, new Node(id)]));
  const context = {
    window: { location: { search }, dproDesktop: api, girruT: englishT, close() { context.closed = true; } },
    URLSearchParams, Number,
    navigator: {},
    document: { getElementById: id => elements[id] ?? (elements[id] = new Node(id)), querySelector: () => ({ value: context.choice ?? 'keep' }), addEventListener() {} },
  };
  vm.runInNewContext(fs.readFileSync(path.join(pages, file), 'utf8'), context);
  return { elements, context };
}
const failedIds = ['title', 'lead', 'reason', 'error-id', 'restore', 'update', 'workspace', 'retry', 'logs', 'copy-id', 'connect', 'local', 'new-workspace', 'connect-form', 'connect-cancel', 'connect-error', 'url', 'actions'];

test('SIGNIN-01: no welcome page and no Connect window — Girru picks the workspace by itself', () => {
  for (const name of ['welcome.html', 'welcome.js', 'connect.html', 'connect.js']) assert.equal(fs.existsSync(path.join(pages, name)), false, name);
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.cjs'), 'utf8');
  assert.doesNotMatch(main, /welcome\.html|connect\.html|new BrowserWindow\(\{[^}]*title: 'Connect/);
  assert.match(main, /showPage\('failed\.html', \{ kind: decision\.kind === 'unreadable' \? 'unreadable_data' : 'missing_workspace' \}\)/);
  assert.match(main, /label: desktopText\('desktop\.connectToAnExistingGirru'\), click: openConnect/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'locales', 'en', 'desktop.json'), 'utf8')).connectToAnExistingGirru, 'Connect to an Existing Girru…');
  assert.match(main, /label: desktopText\('desktop\.uninstallGirru'\), click: openUninstallWindow/);
});

test('failed-start screen provides retry, log, and an in-page Connect form', async () => {
  const html = fs.readFileSync(path.join(pages, 'failed.html'), 'utf8');
  assert.match(html, /Try again/); assert.match(html, /Show the log/); assert.match(html, /id="connect-form"/);
  const calls = [];
  const api = { retry() { calls.push('retry'); }, showLogs() { calls.push('logs'); }, connect: async url => { calls.push(['connect', url]); return { ok: false, error: 'Not reachable.' }; }, onShowConnect() {} };
  const { elements } = page('failed.js', failedIds, api, '?reason=Engine%20stopped');
  assert.equal(elements.reason.textContent, 'Engine stopped');
  elements.connect.listeners.click();
  assert.equal(elements['connect-form'].hidden, false); assert.equal(elements.actions.hidden, true);
  elements.url.value = 'https://girru.example.invalid';
  await elements['connect-form'].listeners.submit({ preventDefault() {} });
  assert.deepEqual(calls, [['connect', 'https://girru.example.invalid']]);
  assert.equal(elements['connect-error'].textContent, 'Not reachable.');
  elements['connect-cancel'].listeners.click(); assert.equal(elements['connect-form'].hidden, true);
});

test('earlier data that cannot be opened is explained; a new workspace goes beside it only on request', () => {
  for (const kind of ['unreadable_data', 'missing_workspace']) {
    const calls = [];
    const api = { startNewWorkspace() { calls.push('new'); }, otherWorkspace() { calls.push('choose'); }, onShowConnect() {} };
    const { elements } = page('failed.js', failedIds, api, `?kind=${kind}`);
    assert.match(elements.title.textContent, kind === 'unreadable_data' ? /could not be opened/ : /missing/);
    assert.match(elements.reason.textContent, /changed/);
    assert.equal(elements['new-workspace'].hidden, false); assert.equal(elements.workspace.hidden, false);
    assert.deepEqual(calls, [], 'nothing happens by itself');
    elements.workspace.listeners.click(); elements['new-workspace'].listeners.click();
    assert.deepEqual(calls, ['choose', 'new']);
  }
});

test('uninstall: keep is the default; delete needs DELETE typed; only then the app is asked to delete', async () => {
  const ids = ['step-data', 'step-delete', 'step-done', 'dot-data', 'dot-remove', 'dot-done', 'next', 'back', 'cancel', 'backup', 'confirm', 'delete', 'close', 'error', 'done-text', 'warn-text', 'kept'];
  const calls = [];
  const api = {
    uninstallInfo: async () => ({ owner: 'Fictional Owner', agents: 3, keptFolders: ['/fictional/elsewhere'], removesApp: true }),
    uninstallRun: async (deleteData, confirm) => { calls.push([deleteData, confirm]); return { ok: true, deleted: deleteData, removedApp: true }; },
    uninstallBackup: async () => { calls.push('backup'); }, uninstallClose: async () => { calls.push('close'); },
  };
  let p = page('uninstall.js', ids, api);
  await new Promise(resolve => setImmediate(resolve));
  assert.match(p.elements['warn-text'].textContent, /Fictional Owner’s workspace \(3 agents\)/);
  assert.match(p.elements.kept.textContent, /\/fictional\/elsewhere/);
  await p.elements.next.listeners.click();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, [[false, '']], 'keep: nothing deleted');
  assert.equal(p.elements['step-done'].hidden, false);
  calls.length = 0;
  p = page('uninstall.js', ids, api); p.context.choice = 'delete';
  p.elements.next.listeners.click();
  assert.equal(p.elements['step-delete'].hidden, false); assert.deepEqual(calls, []);
  p.elements.confirm.value = 'delete'; p.elements.confirm.listeners.input(); assert.equal(p.elements.delete.disabled, true);
  p.elements.delete.listeners.click(); assert.deepEqual(calls, [], 'wrong word: nothing happens');
  p.elements.confirm.value = 'DELETE'; p.elements.confirm.listeners.input(); assert.equal(p.elements.delete.disabled, false);
  await p.elements.delete.listeners.click(); await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, [[true, 'DELETE']]);
  assert.match(p.elements['done-text'].textContent, /deleted/);
});

test('uninstall in the main process deletes only inside the app-data folder and never during an update', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.cjs'), 'utf8');
  assert.match(main, /if \(choice\.deleteData && choice\.confirm !== 'DELETE'\) return/);
  assert.match(main, /deleted: workspaces\.filter\(inside\),\n    kept: workspaces\.filter\(d => !inside\(d\)\)/);
  const nsh = fs.readFileSync(path.join(__dirname, '..', 'build', 'installer.nsh'), 'utf8');
  assert.match(nsh, /\$\{ifNot\} \$\{isUpdated\}/); assert.match(nsh, /MB_DEFBUTTON2/); assert.match(nsh, /--delete-app-data/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')).build.nsis.include, 'build/installer.nsh');
});

test('startup screen announces real stages without claiming a numeric percentage', () => {
  const html = fs.readFileSync(path.join(pages, 'starting.html'), 'utf8');
  const script = fs.readFileSync(path.join(pages, 'starting.js'), 'utf8');
  assert.match(html, /role="progressbar"/);
  assert.doesNotMatch(html, /aria-valuenow=/);
  const status = new Element('p');
  let receive;
  const context = {
    window: {
      location: { search: '?status=Preparing%20your%20workspace%E2%80%A6' },
      dproDesktop: { onStartupStatus: callback => { receive = callback; } },
      girruT: englishT,
    },
    URLSearchParams,
    document: { getElementById: id => id === 'start-status' ? status : null },
  };
  vm.runInNewContext(script, context);
  assert.equal(status.textContent, 'Preparing your workspace…');
  receive('Starting the local engine…');
  assert.equal(status.textContent, 'Starting the local engine…');
  receive('Invented status');
  assert.equal(status.textContent, 'Starting the local engine…');
});


test('connect: only the local Girru page or the start page may ask, and the page cannot switch without a native confirm', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.cjs'), 'utf8');
  assert.match(main, /const fromLocalAppPage = event => fromAppPage\(event\) && appOrigin\.startsWith\('http:\/\/127\.0\.0\.1:'\);/);
  assert.match(main, /if \(fromAppPage\(event\)\) \{\n    const answer = await dialog\.showMessageBox\(mainWindow, \{ type: 'question', message: desktopText\('desktop\.connectTo', \{ origin: String\(origin\) \}\)/);
  assert.match(main, /ipcMain\.handle\('dpro:use-local', async event => \{\n  if \(!fromFailed\(event\)\) return \{ ok: false \};/);
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '..', 'src', 'preload.cjs'), 'utf8'), /useLocal: \(\) => ipcRenderer\.invoke\('dpro:use-local'\),\n  uninstall/);
});
