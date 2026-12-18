'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
// Connection details are taken from what Girru writes (kept in memory here), the same data a real
// program reads from the connection file; the tests never read tokens back from disk.
const fsp = require('node:fs/promises');
const written = new Map();
const realWrite = fsp.writeFile;
fsp.writeFile = async (file, data, options) => { if (typeof file === 'string' && file.includes(`${path.sep}connections${path.sep}`)) written.set(file, String(data)); return realWrite(file, data, options); };
const conn = file => JSON.parse(written.get(file));
const { installBrowserView } = require('../src/browser-view.cjs');

function fakeElectron() {
  const listeners = {};
  const sessions = new Map();
  const views = [];
  class WebContents extends EventEmitter {
    constructor() { super(); this.url = 'about:blank'; this.title = ''; this.zoom = 1; this.emulation = null; this.navigationHistory = { canGoBack: () => false, canGoForward: () => false, goBack() {}, goForward() {} };
      this.debugger = Object.assign(new EventEmitter(), { calls: [], attached: false, isAttached() { return this.attached; }, attach() { this.attached = true; }, detach() { this.attached = false; },
        sendCommand: async function (method, params, session) { this.calls.push([method, session]); return method === 'Accessibility.getFullAXTree' ? { nodes: [{ nodeId: '1', role: { value: 'RootWebArea' }, name: { value: 'Example' }, childIds: ['2'] }, { nodeId: '2', parentId: '1', role: { value: 'button' }, name: { value: 'Send' }, backendDOMNodeId: 7 }] } : method === 'Runtime.evaluate' ? { result: { type: 'number', value: 2 } } : {}; } }); }
    loadURL(u) { if (this.pending) this.raced = true; this.pending = true; return new Promise(r => setTimeout(() => { this.pending = false; this.url = u; this.title = u === 'about:blank' ? '' : 'Page ' + u; r(); }, 5)); }
    getURL() { return this.url; } getTitle() { return this.title; } getZoomFactor() { return this.zoom; }
    setWindowOpenHandler(fn) { this.openHandler = fn; } reload() { this.reloaded = true; } close() { this.closed = true; }
    enableDeviceEmulation(v) { this.emulation = v; } disableDeviceEmulation() { this.emulation = null; }
    setDevToolsWebContents(d) { this.dtHost = d; } openDevTools(o) { this.dtOpts = o; this.dtOpen = true; } isDevToolsOpened() { return !!this.dtOpen; } closeDevTools() { this.dtOpen = false; } inspectElement(x, y) { this.inspected = [x, y]; }
    isDestroyed() { return false; }
  }
  class WebContentsView { constructor(opts) { this.opts = opts; this.webContents = new WebContents(); this.visible = true; this.bounds = null; views.push(this); } setVisible(v) { this.visible = v; } setBounds(b) { this.bounds = b; } }
  const children = [];
  const win = Object.assign(new EventEmitter(), { isDestroyed: () => false, webContents: Object.assign(new EventEmitter(), { mainFrame: { url: 'http://127.0.0.1:5000/' }, getZoomFactor: () => 1 }), contentView: { children, addChildView: v => children.push(v), removeChildView: v => children.splice(children.indexOf(v), 1) } });
  const session = { fromPartition: p => { if (!sessions.has(p)) { const s = Object.assign(new EventEmitter(), { partition: p, setUserAgent(u) { this.ua = u; }, setPermissionCheckHandler(f) { this.check = f; }, setPermissionRequestHandler(f) { this.request = f; }, webRequest: { onBeforeRequest(f) { s.guard = f; } }, clearStorageData: async () => { s.cleared = true; } }); sessions.set(p, s); } return sessions.get(p); } };
  const electron = { ipcMain: { on: (c, f) => { listeners[c] = f; }, removeAllListeners() {} }, WebContentsView, session, app: { userAgentFallback: 'Mozilla/5.0 Chrome/140 Electron/44.9.3 Safari/537.36' } };
  return { electron, win, views, sessions, listeners, children };
}

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'girru-browser-'));

test('Browser pages are views inside the Girru window, placed where the page says', async () => {
  const f = fakeElectron(), dir = temp();
  const browser = installBrowserView({ electron: f.electron, getWindow: () => f.win, getOrigin: () => 'http://127.0.0.1:5000', profileDir: dir, downloadsDir: path.join(dir, 'dl') });
  await browser.open();
  assert.equal(f.children.length, 1, 'one view, a child of the Girru window');
  const opts = f.views[0].opts.webPreferences;
  assert.equal(opts.sandbox, true); assert.equal(opts.nodeIntegration, false); assert.equal(opts.contextIsolation, true); assert.equal(opts.partition, 'persist:girru-browser-owner');
  assert.doesNotMatch(f.sessions.get('persist:girru-browser-owner').ua, /Electron/);
  // Only the Girru window's own main frame may place the view.
  const event = { sender: f.win.webContents, senderFrame: f.win.webContents.mainFrame };
  f.listeners['dpro:browser-layout'](event, { x: 10, y: 80, width: 800, height: 500, visible: true });
  assert.deepEqual(f.views[0].bounds, { x: 10, y: 80, width: 800, height: 500 }); assert.equal(f.views[0].visible, true);
  f.listeners['dpro:browser-layout']({ sender: {}, senderFrame: {} }, { x: 0, y: 0, width: 1, height: 1, visible: true });
  assert.deepEqual(f.views[0].bounds, { x: 10, y: 80, width: 800, height: 500 }, 'other senders are ignored');
  f.listeners['dpro:browser-layout'](event, { visible: false });
  assert.equal(f.views[0].visible, false, 'hidden while a Girru menu or another page shows');
  // A link that opens a new window becomes a tab instead.
  const opened = f.views[0].webContents.openHandler({ url: 'https://example.com/' });
  assert.deepEqual(opened, { action: 'deny' }); assert.equal(f.children.length, 2);
  const nonWeb = f.views[0].webContents.openHandler({ url: 'file:///etc/passwd' });
  assert.deepEqual(nonWeb, { action: 'deny' }); assert.equal(f.children.length, 2);
  const state = await browser.command({ action: 'state' });
  assert.equal(state.tabs.length, 2);
  await browser.command({ action: 'close', id: state.tabs[0].id });
  assert.equal((await browser.command({ action: 'state' })).tabs.length, 1);
  await assert.rejects(browser.command({ action: 'navigate', id: state.tabs[1].id, url: 'javascript:alert(1)' }));
  await browser.close();
  assert.equal(f.children.length, 0);
  assert.equal(fs.existsSync(path.join(dir, 'connections', 'owner-runtime.json')), false);
});

test('site permissions ask the owner; settings save', async () => {
  const f = fakeElectron(), dir = temp();
  const browser = installBrowserView({ electron: f.electron, getWindow: () => f.win, getOrigin: () => 'http://127.0.0.1:5000', profileDir: dir, downloadsDir: path.join(dir, 'dl') });
  await browser.open();
  const owner = f.sessions.get('persist:girru-browser-owner');
  let answer = null;
  owner.request(f.views[0].webContents, 'geolocation', v => { answer = v; }, { requestingUrl: 'https://maps.example/' });
  const { prompts } = await browser.command({ action: 'prompts' });
  assert.equal(prompts.length, 1); assert.equal(prompts[0].texts[1], 'https://maps.example');
  await browser.command({ action: 'respond-prompt', prompt: prompts[0].id, button: prompts[0].actions.find(a => a.label === 'Allow').id });
  assert.equal(answer, true);
  assert.equal(owner.check(null, 'geolocation', 'https://maps.example'), true, 'remembered for this session');
  owner.request(f.views[0].webContents, 'usb', v => { answer = v; }, { requestingUrl: 'https://maps.example/' });
  assert.equal(answer, false, 'unknown permissions are refused');
  assert.deepEqual(await browser.command({ action: 'settings' }), { settings: { askDownloads: true, playwright: true, devtoolsSide: 'bottom', devtoolsSize: 0.4, searchEngine: 'google', showShortcuts: true, showBookmarks: true, playwrightEndpoint: (await browser.command({ action: 'settings' })).settings.playwrightEndpoint } });
  await browser.command({ action: 'set-settings', askDownloads: false });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8')), { askDownloads: false, playwright: true, devtoolsSide: 'bottom', devtoolsSize: 0.4 });
  await browser.command({ action: 'clear-data' });
  assert.equal(owner.cleared, true);
  await browser.close();
});

test('agents get their own tab and sign-in store through the loopback broker', async () => {
  const f = fakeElectron(), dir = temp();
  const browser = installBrowserView({ electron: f.electron, getWindow: () => f.win, getOrigin: () => 'http://127.0.0.1:5000', profileDir: dir, downloadsDir: path.join(dir, 'dl') });
  await browser.open();
  const admin = conn(browser.connectionFile);
  assert.equal(admin.presentation, 'embedded');
  const post = (c, route, body) => fetch(c.url + route, { method: 'POST', headers: { Authorization: 'Bearer ' + c.token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const id = 'a'.repeat(40);
  const paired = await (await post(admin, '/agents', { agentKey: 'agent-sara1', id, name: 'Sara', department: 'Marketing', workspaceId: 'w1' })).json();
  assert.equal(paired.connectionFile, path.join(dir, 'connections', id + '.json'));
  const agent = conn(paired.connectionFile);
  assert.equal((await post(agent, '/agents', { agentKey: 'agent-t1', id: 'b'.repeat(40) })).status, 404, 'agents cannot register others');
  const snap = await (await post(agent, '/call', { name: 'browser_snapshot', arguments: {} })).json();
  assert.match(snap.content[0].text, /button "Send" \[ref=e1\]/);
  const agentView = f.views.find(v => v.opts.webPreferences.partition.startsWith('persist:girru-browser-agent-'));
  assert.ok(agentView, 'the agent works in its own tab with its own sign-ins');
  const second = await (await post(agent, '/call', { name: 'browser_navigate', arguments: { url: 'http://93.184.215.14/' } })).json();
  assert.match(second.content[0].text, /Page URL: http:\/\/93\.184\.215\.14\//, 'the first navigate of a new tab lands');
  const fresh = await (await post(agent, '/call', { name: 'browser_tabs', arguments: { action: 'new' } })).json();
  assert.ok(!fresh.isError);
  const onNew = await (await post(agent, '/call', { name: 'browser_navigate', arguments: { url: 'http://93.184.215.14/' } })).json();
  assert.match(onNew.content[0].text, /Page URL: http:\/\/93\.184\.215\.14\//);
  assert.ok(f.views.every(v => !v.webContents.raced), 'a navigate never races the new tab\'s first load');
  const blocked = await (await post(agent, '/call', { name: 'browser_navigate', arguments: { url: 'http://127.0.0.1:41521/' } })).json();
  assert.equal(blocked.isError, true);
  const state = await browser.command({ action: 'state' });
  const tab = state.tabs.filter(t => t.agentId === id).at(-1); // the agent's current tab
  assert.ok(state.agents.some(a => a.name === 'Sara'));
  await browser.command({ action: 'takeover', id: tab.id });
  const paused = await (await post(agent, '/call', { name: 'browser_snapshot', arguments: {} })).json();
  assert.match(paused.content[0].text, /taken over/);
  await browser.command({ action: 'release', id: tab.id });
  assert.equal((await post({ url: admin.url, token: 'f'.repeat(64) }, '/call', {})).status, 403);
  await browser.close();
});

test('BR7: the start page is the owner’s; an agent changes it only after the owner says yes', async () => {
  const f = fakeElectron(), dir = temp();
  const browser = installBrowserView({ electron: f.electron, getWindow: () => f.win, getOrigin: () => 'http://127.0.0.1:5000', profileDir: dir, downloadsDir: path.join(dir, 'dl') });
  await browser.open();
  assert.equal((await browser.command({ action: 'start' })).start.shortcuts.length, 8);
  const admin = conn(browser.connectionFile);
  const post = (c, route, body) => fetch(c.url + route, { method: 'POST', headers: { Authorization: 'Bearer ' + c.token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
  const paired = await post(admin, '/agents', { agentKey: 'agent-t2', id: 'e'.repeat(40), name: 'Sara', workspaceId: 'w' });
  const agent = conn(paired.connectionFile);
  assert.match((await post(agent, '/call', { name: 'browser_start_shortcuts', arguments: { action: 'list' } })).content[0].text, /1\. Gmail/);
  const answer = async label => { for (let i = 0; i < 50; i++) { const { prompts } = await browser.command({ action: 'prompts' }); if (prompts.length) return browser.command({ action: 'respond-prompt', prompt: prompts[0].id, button: prompts[0].actions.find(a => a.label === label).id }); await new Promise(r => setTimeout(r, 10)); } throw Error('no prompt'); };
  const no = post(agent, '/call', { name: 'browser_start_shortcuts', arguments: { action: 'add', name: 'Stripe docs', url: 'https://docs.stripe.com/' } });
  await answer('Don’t add');
  assert.equal((await no).isError, true);
  const yes = post(agent, '/call', { name: 'browser_start_shortcuts', arguments: { action: 'add', name: 'Stripe docs', url: 'https://docs.stripe.com/' } });
  await answer('Add');
  assert.equal((await yes).isError, undefined);
  assert.equal((await browser.command({ action: 'start' })).start.shortcuts.at(-1).name, 'Stripe docs');
  assert.equal((await post(agent, '/call', { name: 'browser_start_shortcuts', arguments: { action: 'add', url: 'javascript:alert(1)' } })).isError, true);
  await browser.close();
});

test('BR10–BR11: the owner’s page is read only on request, and the page menu hands Girru’s actions to the Browser page', async () => {
  const f = fakeElectron(), dir = temp();
  let template = null;
  f.electron.Menu = { buildFromTemplate: t => { template = t; return { popup() {} }; } };
  const browser = installBrowserView({ electron: f.electron, getWindow: () => f.win, getOrigin: () => 'http://127.0.0.1:5000', profileDir: dir, downloadsDir: path.join(dir, 'dl') });
  await browser.open();
  const wc = f.views[0].webContents;
  await wc.loadURL('https://ads.example/report');
  wc.executeJavaScriptInIsolatedWorld = async (world, scripts) => { assert.notEqual(world, 0, 'never the page’s own world'); assert.equal(scripts.length, 1); return { selection: '€1.67', text: 'Brand — Display €1,640' }; };
  const { tabs } = await browser.command({ action: 'state' });
  assert.deepEqual((await browser.command({ action: 'page-context', id: tabs[0].id })).page, { title: 'Page https://ads.example/report', url: 'https://ads.example/report', selection: '€1.67', text: 'Brand — Display €1,640' });
  wc.emit('context-menu', {}, { selectionText: '€1.67', isEditable: false });
  const labels = template.map(i => i.label || i.role || '—');
  assert.deepEqual(labels.slice(0, 3), ['Ask Girru', 'Add task…', 'Save to memory']);
  assert.ok(labels.includes('Watch this page…') && labels.includes('Add to start page'));
  assert.equal(labels.at(-1), 'Inspect', 'developer tools on the clicked element');
  wc.emit('context-menu', {}, { selectionText: '', x: 12, y: 34 }); template.at(-1).click();
  assert.deepEqual(wc.inspected, [12, 34]);
  const dock = f.children.find(v => v.webContents === wc.dtHost);
  assert.ok(dock, 'the developer tools are a view inside the Girru window, not a window of their own');
  const st = await browser.command({ action: 'state' });
  assert.deepEqual(st.tabs[0].devtools, { side: 'bottom', size: 0.4 });
  const event = { sender: f.win.webContents, senderFrame: f.win.webContents.mainFrame };
  f.listeners['dpro:browser-layout'](event, { x: 0, y: 80, width: 800, height: 300, visible: true, devtools: { x: 0, y: 410, width: 800, height: 200 } });
  assert.deepEqual(dock.bounds, { x: 0, y: 410, width: 800, height: 200 }); assert.equal(dock.visible, true);
  await browser.command({ action: 'devtools-dock', side: 'right', size: 0.3 });
  assert.deepEqual((await browser.command({ action: 'state' })).tabs[0].devtools, { side: 'right', size: 0.3 });
  await browser.command({ action: 'devtools', id: st.tabs[0].id });
  assert.equal(f.children.includes(dock), false, 'closing removes the view'); assert.equal(wc.dtOpen, false);
  wc.emit('context-menu', {}, { selectionText: '€1.67', isEditable: false });
  template.find(i => i.label === 'Add task…').click();
  const { requests } = await browser.command({ action: 'requests' });
  assert.equal(requests.length, 1); assert.equal(requests[0].kind, 'task'); assert.equal(requests[0].selection, '€1.67'); assert.equal(requests[0].tabId, tabs[0].id);
  assert.equal((await browser.command({ action: 'requests' })).requests.length, 0, 'each request is handed over once');
  await browser.close();
});

test('BR18: an agent lists bookmarks and adds one only after the owner says yes', async () => {
  const f = fakeElectron(), dir = temp();
  const browser = installBrowserView({ electron: f.electron, getWindow: () => f.win, getOrigin: () => 'http://127.0.0.1:5000', profileDir: dir, downloadsDir: path.join(dir, 'dl') });
  await browser.open();
  await browser.command({ action: 'set-bookmarks', bar: [{ type: 'folder', name: 'Clients', children: [{ type: 'link', name: 'Acme', url: 'https://acme.example/' }] }], other: [] });
  const admin = conn(browser.connectionFile);
  const post = (c, route, body) => fetch(c.url + route, { method: 'POST', headers: { Authorization: 'Bearer ' + c.token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
  const agent = conn((await post(admin, '/agents', { agentKey: 'agent-t3', id: 'f'.repeat(40), name: 'Omar', workspaceId: 'w' })).connectionFile);
  assert.match((await post(agent, '/call', { name: 'browser_bookmarks', arguments: {} })).content[0].text, /Acme — https:\/\/acme\.example\/ \(Bookmarks bar › Clients\)/);
  const answer = async label => { for (let i = 0; i < 50; i++) { const { prompts } = await browser.command({ action: 'prompts' }); if (prompts.length) return browser.command({ action: 'respond-prompt', prompt: prompts[0].id, button: prompts[0].actions.find(a => a.label === label).id }); await new Promise(r => setTimeout(r, 10)); } throw Error('no prompt'); };
  const yes = post(agent, '/call', { name: 'browser_bookmarks', arguments: { action: 'add', name: 'Docs', url: 'https://93.184.215.14/' } });
  await answer('Add');
  assert.equal((await yes).isError, undefined);
  assert.equal((await browser.command({ action: 'bookmarks' })).bookmarks.bar.at(-1).url, 'https://93.184.215.14/');
  assert.equal((await post(agent, '/call', { name: 'browser_bookmarks', arguments: { action: 'add', url: 'http://192.168.1.1/' } })).isError, true, 'private addresses never');
  await browser.close();
});

test('BR2: an agent tab keeps a short History of what the agent did, never what it typed', async () => {
  const f = fakeElectron(), dir = temp();
  const browser = installBrowserView({ electron: f.electron, getWindow: () => f.win, getOrigin: () => 'http://127.0.0.1:5000', profileDir: dir, downloadsDir: path.join(dir, 'dl') });
  await browser.open();
  const admin = conn(browser.connectionFile);
  const post = (c, route, body) => fetch(c.url + route, { method: 'POST', headers: { Authorization: 'Bearer ' + c.token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
  const agent = conn((await post(admin, '/agents', { agentKey: 'agent-t4', id: '9'.repeat(40), name: 'Sara', workspaceId: 'w' })).connectionFile);
  await post(agent, '/call', { name: 'browser_navigate', arguments: { url: 'http://93.184.215.14/report' } });
  await post(agent, '/call', { name: 'browser_type', arguments: { ref: 'e1', element: 'Password', text: 'secret-value' } });
  const tab = (await browser.command({ action: 'state' })).tabs.find(t => t.agentId === '9'.repeat(40));
  const { history } = await browser.command({ action: 'history', id: tab.id });
  assert.deepEqual(history.map(h => `${h.agent}: ${h.text}`), ['Sara: Typed in a field', 'Sara: Opened 93.184.215.14']);
  assert.doesNotMatch(JSON.stringify(history), /secret-value/);
  await browser.close();
});


test('D9: the Playwright door speaks CDP over a token address, shows only its own tabs, and can be turned off', async () => {
  const f = fakeElectron(), dir = temp();
  const browser = installBrowserView({ electron: f.electron, getWindow: () => f.win, getOrigin: () => 'http://127.0.0.1:5000', profileDir: dir, downloadsDir: path.join(dir, 'dl') });
  await browser.open();
  const { settings } = await browser.command({ action: 'settings' });
  assert.match(settings.playwrightEndpoint, /^http:\/\/127\.0\.0\.1:\d+\/[a-f0-9]{48}$/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'connections', 'playwright.json'), 'utf8')).endpoint, settings.playwrightEndpoint);
  const port = new URL(settings.playwrightEndpoint).port;
  assert.equal((await fetch(`http://127.0.0.1:${port}/json/version`)).status, 404, 'no token, nothing');
  assert.equal((await fetch(settings.playwrightEndpoint + '/json/version', { headers: { Origin: 'https://evil.example' } })).status, 403, 'web pages are refused');
  const version = await (await fetch(settings.playwrightEndpoint + '/json/version')).json();
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  const inbox = []; let waiters = [];
  ws.onmessage = e => { const m = JSON.parse(e.data); inbox.push(m); waiters = waiters.filter(w => !w(m)); };
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let next = 1;
  const call = (method, params = {}, sessionId) => new Promise(r => { const id = next++; waiters.push(m => (m.id === id ? (r(m), true) : false)); ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); });
  assert.match((await call('Browser.getVersion')).result.product, /^Girru\//);
  assert.deepEqual((await call('Target.getTargets')).result.targetInfos, [], 'the owner’s tab is never shown');
  await call('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
  const created = await call('Target.createTarget', { url: 'http://93.184.215.14/' });
  const attached = inbox.find(m => m.method === 'Target.attachedToTarget');
  assert.equal(attached.params.targetInfo.targetId, created.result.targetId);
  const evalReply = await call('Runtime.evaluate', { expression: '1+1' }, attached.params.sessionId);
  assert.deepEqual(evalReply.result, { result: { type: 'number', value: 2 } });
  assert.equal(evalReply.sessionId, attached.params.sessionId);
  assert.match((await call('Target.createTarget', { url: 'http://127.0.0.1:41521/' })).error.message, /public/, 'private addresses never');
  const state = await browser.command({ action: 'state' });
  assert.equal(state.tabs.find(t => t.id === created.result.targetId).agentId, 'playwright');
  assert.ok(state.agents.some(a => a.name === 'Playwright'), 'its tab shows who drives it');
  for (const [method, params] of [['Target.createTarget', { url: 'about:blank' }], ['Target.attachToTarget', { targetId: 'x' }], ['Browser.close', {}], ['Storage.getCookies', {}], ['Page.setDownloadBehavior', { behavior: 'allow' }], ['Security.setIgnoreCertificateErrors', { ignore: true }], ['Fetch.continueRequest', { requestId: '1', url: 'http://127.0.0.1/' }], ['DOM.setFileInputFiles', { files: ['/etc/passwd'] }], ['Network.loadNetworkResource', { url: 'http://127.0.0.1/' }], ['Fetch.fulfillRequest', { requestId: '1', responseCode: 302, responseHeaders: [{ name: 'Location', value: 'http://127.0.0.1/' }] }], ['Input.setInterceptDrags', { enabled: true }], ['Network.setRequestInterception', { patterns: [] }]])
    assert.match((await call(method, params, attached.params.sessionId)).error.message, /not available/, method + ' is refused inside a page');
  assert.match((await call('Page.navigate', { url: 'file:///etc/passwd' }, attached.params.sessionId)).error.message, /public/);
  assert.match((await call('Page.navigate', { url: 'http://192.168.1.1/' }, attached.params.sessionId)).error.message, /public/);
  const dbgEvents = f.views.find(v => v.webContents.debugger.calls.length).webContents.debugger;
  dbgEvents.emit('message', {}, 'Target.attachedToTarget', { sessionId: 'S2', targetInfo: { type: 'page', targetId: 'other' } }, undefined);
  dbgEvents.emit('message', {}, 'Target.attachedToTarget', { sessionId: 'S3', targetInfo: { type: 'iframe', targetId: 'frame' } }, undefined);
  await call('Browser.getVersion');
  assert.ok(!inbox.some(m => m.params?.sessionId === 'S2'), 'another page is never passed on');
  assert.ok(inbox.some(m => m.params?.sessionId === 'S3'), 'the page’s own frame is');
  await browser.command({ action: 'takeover', id: created.result.targetId });
  assert.match((await call('Input.dispatchMouseEvent', { type: 'mousePressed', x: 1, y: 1 }, attached.params.sessionId)).error.message, /taken over/);
  assert.match((await call('Runtime.callFunctionOn', { functionDeclaration: '()=>1' }, attached.params.sessionId)).error.message, /taken over/);
  assert.equal((await call('Page.captureScreenshot', {}, attached.params.sessionId)).error, undefined, 'reading is fine');
  await browser.command({ action: 'set-settings', playwright: false });
  assert.equal((await browser.command({ action: 'settings' })).settings.playwrightEndpoint, null);
  assert.equal(fs.existsSync(path.join(dir, 'connections', 'playwright.json')), false);
  assert.ok(!(await browser.command({ action: 'state' })).tabs.some(t => t.agentId === 'playwright'), 'its tabs close with it');
  await browser.close();
});

test('agent and Playwright tabs keep a real size off-screen while not shown, so they still paint', async () => {
  const f = fakeElectron(), dir = temp();
  const browser = installBrowserView({ electron: f.electron, getWindow: () => f.win, getOrigin: () => 'http://127.0.0.1:5000', profileDir: dir, downloadsDir: path.join(dir, 'dl') });
  await browser.open();
  const admin = conn(browser.connectionFile);
  const post = (c, route, body) => fetch(c.url + route, { method: 'POST', headers: { Authorization: 'Bearer ' + c.token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
  const agent = conn((await post(admin, '/agents', { agentKey: 'agent-t5', id: '8'.repeat(40), name: 'Sara', workspaceId: 'w' })).connectionFile);
  await post(agent, '/call', { name: 'browser_snapshot', arguments: {} });
  const view = f.views.find(v => v.opts.webPreferences.partition.startsWith('persist:girru-browser-agent-'));
  assert.equal(view.opts.webPreferences.backgroundThrottling, false);
  assert.deepEqual(view.bounds, { x: -30000, y: 0, width: 1280, height: 800 }); assert.equal(view.visible, true);
  assert.equal(f.views[0].opts.webPreferences.backgroundThrottling, true, 'the owner’s tabs rest when not shown');
  await browser.close();
});

test('BR4: an agent’s rules are kept: no Browser, listed sites only, and asking before it posts', async () => {
  const f = fakeElectron(), dir = temp();
  const browser = installBrowserView({ electron: f.electron, getWindow: () => f.win, getOrigin: () => 'http://127.0.0.1:5000', profileDir: dir, downloadsDir: path.join(dir, 'dl') });
  await browser.open();
  const admin = conn(browser.connectionFile);
  const post = (c, route, body) => fetch(c.url + route, { method: 'POST', headers: { Authorization: 'Bearer ' + c.token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
  await browser.command({ action: 'set-agent-rules', agentKey: 'agent-sara', rules: { use: false } });
  const sara = conn((await post(admin, '/agents', { id: '7'.repeat(40), name: 'Sara', agentKey: 'agent-sara', workspaceId: 'w' })).connectionFile);
  assert.match((await post(sara, '/call', { name: 'browser_snapshot', arguments: {} })).content[0].text, /not allowed Sara to use the Browser/);
  assert.match((await post(sara, '/call', { name: 'browser_rules', arguments: {} })).content[0].text, /may not use the Browser/);
  await browser.command({ action: 'set-agent-rules', agentKey: 'agent-sara', rules: { sites: 'only', siteList: ['example.com'] } });
  assert.match((await post(sara, '/call', { name: 'browser_snapshot', arguments: {} })).content[0].text, /button "Send" \[ref=e1\]/);
  const view = f.views.find(v => v.opts.webPreferences.partition.startsWith('persist:girru-browser-agent-'));
  const ses = f.sessions.get(view.opts.webPreferences.partition);
  const verdict = url => new Promise(r => ses.guard({ url, webContentsId: view.webContents.id }, v => r(v.cancel)));
  view.webContents.id = 777;
  assert.equal(await verdict('http://93.184.215.14/'), true, 'not a listed site');
  const answer = async label => { for (let i = 0; i < 50; i++) { const { prompts } = await browser.command({ action: 'prompts' }); if (prompts.length) { await browser.command({ action: 'respond-prompt', prompt: prompts[0].id, button: prompts[0].actions.find(a => a.label === label).id }); return prompts[0]; } await new Promise(r => setTimeout(r, 10)); } throw Error('no prompt'); };
  const click = post(sara, '/call', { name: 'browser_click', arguments: { ref: 'e1', element: 'Send' } });
  const asked = await answer('Block');
  assert.match(asked.texts[0], /Sara wants to post or publish/);
  assert.match((await click).content[0].text, /owner said no/);
  const enter = post(sara, '/call', { name: 'browser_press_key', arguments: { key: ' ' } });
  assert.match((await answer('Block')).texts[0], /Sara wants to/, 'Space presses a control too');
  assert.match((await enter).content[0].text, /owner said no/);
  const typed = post(sara, '/call', { name: 'browser_type', arguments: { ref: 'e1', text: 'hello\n' } });
  assert.match((await answer('Block')).texts[0], /Sara wants to/, 'a typed line break sends the form');
  assert.match((await typed).content[0].text, /owner said no/);
  assert.equal((await post(admin, '/agents', { id: '4'.repeat(40), name: 'NoKey' })).error, 'The Girru agent is required.');
  assert.deepEqual((await browser.command({ action: 'agent-rules' })).agentRules['agent-sara'].siteList, ['example.com']);
  await browser.close();
});

test('BR4: an agent limited to listed sites cannot open others, even when the request names no tab', async () => {
  const f = fakeElectron(), dir = temp();
  const browser = installBrowserView({ electron: f.electron, getWindow: () => f.win, getOrigin: () => 'http://127.0.0.1:5000', profileDir: dir, downloadsDir: path.join(dir, 'dl') });
  await browser.open();
  await browser.command({ action: 'set-agent-rules', agentKey: 'agent-omar', rules: { sites: 'only', siteList: ['93.184.215.14.example'] } });
  const admin = conn(browser.connectionFile);
  const post = (c, route, body) => fetch(c.url + route, { method: 'POST', headers: { Authorization: 'Bearer ' + c.token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
  const omar = conn((await post(admin, '/agents', { id: '5'.repeat(40), name: 'Omar', agentKey: 'agent-omar', workspaceId: 'w' })).connectionFile);
  const nav = await post(omar, '/call', { name: 'browser_navigate', arguments: { url: 'http://93.184.215.14/' } });
  assert.equal(nav.isError, true, 'not a listed site');
  const view = f.views.find(v => v.opts.webPreferences.partition.startsWith('persist:girru-browser-agent-'));
  const ses = f.sessions.get(view.opts.webPreferences.partition);
  const cancelled = await new Promise(r => ses.guard({ url: 'http://93.184.215.14/x' }, v => r(v.cancel)));
  assert.equal(cancelled, true, 'a request without a tab still follows the rules of that store’s agent');
  await browser.close();
});

test('BR4: a key press is checked against the focused control in Chromium’s own tree; unknown focus asks', async () => {
  const f = fakeElectron(), dir = temp();
  const browser = installBrowserView({ electron: f.electron, getWindow: () => f.win, getOrigin: () => 'http://127.0.0.1:5000', profileDir: dir, downloadsDir: path.join(dir, 'dl') });
  await browser.open();
  await browser.command({ action: 'set-agent-rules', agentKey: 'agent-k', rules: { ask: { form: false, pay: true, post: false } } });
  const admin = conn(browser.connectionFile);
  const post = (c, route, body) => fetch(c.url + route, { method: 'POST', headers: { Authorization: 'Bearer ' + c.token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
  const k = conn((await post(admin, '/agents', { agentKey: 'agent-k', id: '3'.repeat(40), name: 'Kai', workspaceId: 'w' })).connectionFile);
  await post(k, '/call', { name: 'browser_snapshot', arguments: {} });
  const answer = async label => { for (let i = 0; i < 50; i++) { const { prompts } = await browser.command({ action: 'prompts' }); if (prompts.length) { await browser.command({ action: 'respond-prompt', prompt: prompts[0].id, button: prompts[0].actions.find(a => a.label === label).id }); return prompts[0]; } await new Promise(r => setTimeout(r, 10)); } throw Error('no prompt'); };
  // The fake tree marks nothing focused: unknown, so the strictest rule that is on (pay) asks.
  const key = post(k, '/call', { name: 'browser_press_key', arguments: { key: 'Enter' } });
  assert.match((await answer('Block')).texts[0], /Kai wants to pay or buy/);
  assert.match((await key).content[0].text, /owner said no/);
  await browser.close();
});

test('the Browser page hides when the Girru window loads another page (sign-in after a restart, reload, crash)', async () => {
  const f = fakeElectron(), dir = temp();
  const browser = installBrowserView({ electron: f.electron, getWindow: () => f.win, getOrigin: () => 'http://127.0.0.1:5000', profileDir: dir, downloadsDir: path.join(dir, 'dl') });
  await browser.open();
  const event = { sender: f.win.webContents, senderFrame: f.win.webContents.mainFrame }, place = () => f.listeners['dpro:browser-layout'](event, { x: 10, y: 80, width: 800, height: 500, visible: true });
  place(); assert.equal(f.views[0].visible, true);
  f.win.webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true }); assert.equal(f.views[0].visible, true, 'a change inside the same page keeps it');
  f.win.webContents.emit('did-start-navigation', { isMainFrame: false, isSameDocument: false }); assert.equal(f.views[0].visible, true, 'a frame inside the page keeps it');
  f.win.webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false }); assert.equal(f.views[0].visible, false, 'the window loads another page');
  place(); assert.equal(f.views[0].visible, true, 'the Browser page places it again');
  f.win.webContents.emit('did-start-navigation', {}, 'http://127.0.0.1:6000/', false, true); assert.equal(f.views[0].visible, false, 'older Electron arguments');
  place(); f.win.webContents.emit('render-process-gone', {}, { reason: 'crashed' }); assert.equal(f.views[0].visible, false, 'the window page crashed');
  assert.equal(f.win.webContents.listenerCount('did-start-navigation'), 1, 'watched once');
  await browser.close();
});

test('CAPTURE-01: a picture of the page goes to Captures and the clipboard; Undo and Show touch only its own files', async () => {
  const { captureName } = require('../src/browser-view.cjs');
  assert.equal(captureName('https://www.example.com/a?b', new Date(2026, 11, 18, 13, 5, 2)), 'example.com 2026-12-18 13.05.02.png');
  assert.equal(captureName('about:blank', new Date(2026, 0, 1, 0, 0, 0)), 'Page 2026-01-01 00.00.00.png');
  const f = fakeElectron(), dir = temp(), captures = path.join(dir, 'data', 'Captures');
  let copied = null, shown = null;
  f.electron.clipboard = { writeImage: img => { copied = img; } };
  f.electron.shell = { showItemInFolder: file => { shown = file; } };
  const browser = installBrowserView({ electron: f.electron, getWindow: () => f.win, getOrigin: () => 'http://127.0.0.1:5000', profileDir: dir, downloadsDir: path.join(dir, 'dl'), capturesDir: () => captures });
  await browser.open();
  const wc = f.views[0].webContents;
  const image = { isEmpty: () => false, toPNG: () => Buffer.from('png-bytes'), getSize: () => ({ width: 800, height: 500 }) };
  wc.capturePage = async () => image;
  await browser.command({ action: 'navigate', url: 'https://example.com/' }); await new Promise(r => setTimeout(r, 20));
  const one = (await browser.command({ action: 'capture' })).capture, two = (await browser.command({ action: 'capture' })).capture;
  assert.equal(fs.existsSync(path.join(captures, one.name)), true);
  assert.match(one.name, /^example\.com \d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d\.png$/);
  assert.notEqual(one.name, two.name, 'a second picture in the same second never replaces the first');
  assert.equal(fs.readFileSync(path.join(captures, one.name), 'utf8'), 'png-bytes'); assert.equal(copied, image); assert.equal(one.copied, true);
  await browser.command({ action: 'capture-show', name: one.name }); assert.equal(shown, path.join(captures, one.name));
  await browser.command({ action: 'capture-undo', name: one.name }); assert.equal(fs.existsSync(path.join(captures, one.name)), false);
  const other = path.join(captures, 'other.png'); fs.writeFileSync(other, 'x');
  for (const name of ['other.png', '../other.png', two.name.replace('.png', ' (9).png')]) await assert.rejects(browser.command({ action: 'capture-undo', name }), /Not a picture/);
  assert.equal(fs.existsSync(other), true);
  await assert.rejects(browser.command({ action: 'capture-show', name: 'other.png' }), /Not a picture/);
  // ⌘⇧S inside the page takes one too and tells the Browser page.
  let stopped = false;
  wc.emit('before-input-event', { preventDefault: () => { stopped = true; } }, { type: 'keyDown', key: 'S', shift: true, meta: true, control: false, alt: false });
  await new Promise(r => setTimeout(r, 2600));
  assert.equal(stopped, true); // (a capture waits up to 1.5 s for the owner's page to be on screen)
  const asked = (await browser.command({ action: 'requests' })).requests;
  assert.equal(asked.length, 1, 'one picture'); assert.equal(asked[0].kind, 'captured');
  // An Arabic keyboard sends another letter for the S key; its place (KeyS) still counts.
  wc.emit('before-input-event', { preventDefault() {} }, { type: 'keyDown', key: '\u064d', code: 'KeyS', shift: true, meta: false, control: true, alt: false });
  await new Promise(r => setTimeout(r, 2600));
  assert.equal((await browser.command({ action: 'requests' })).requests.length, 1, 'a picture from an Arabic keyboard too'); assert.equal(asked[0].url, ''); assert.equal(fs.existsSync(path.join(captures, asked[0].title)), true);
  await browser.close();
});

test('CAPTURE-01 P2: the whole page and a picked part', async () => {
  const f = fakeElectron(), dir = temp(), captures = path.join(dir, 'Captures');
  const made = [];
  let cropped = null;
  const img = (tag, size) => ({ tag, isEmpty: () => false, toPNG: () => Buffer.from(tag), getSize: () => size, crop: r => { cropped = r; return img(tag, { width: r.width, height: r.height }); }, resize: () => ({ toDataURL: () => 'data:image/png;base64,AAAA' }) });
  f.electron.nativeImage = { createFromBuffer: buf => { made.push(buf.toString()); return img('whole', { width: 800, height: 3000 }); } };
  f.electron.clipboard = { writeImage() {} };
  const browser = installBrowserView({ electron: f.electron, getWindow: () => f.win, getOrigin: () => 'http://127.0.0.1:5000', profileDir: dir, downloadsDir: path.join(dir, 'dl'), capturesDir: () => captures });
  await browser.open();
  const wc = f.views[0].webContents;
  let rect = 'none';
  wc.capturePage = async r => { rect = r; return img(r ? 'part' : 'visible', { width: 400, height: 300 }); };
  wc.debugger.sendCommand = async function (method, params) { this.calls.push([method, params]); return method === 'Page.getLayoutMetrics' ? { cssContentSize: { width: 800.4, height: 99999 } } : method === 'Page.captureScreenshot' ? { data: Buffer.from('whole-png').toString('base64') } : {}; };
  let picked = { x: 10, y: 20, width: 300, height: 200 }, code = '';
  wc.executeJavaScriptInIsolatedWorld = async (world, scripts, gesture) => { assert.notEqual(world, 0, 'never the page’s own world'); assert.equal(gesture, true); code = scripts[0].code; return picked; };
  await browser.command({ action: 'navigate', url: 'https://example.com/' }); await new Promise(r => setTimeout(r, 20));
  const whole = (await browser.command({ action: 'capture', kind: 'full' })).capture;
  const shot = wc.debugger.calls.find(c => c[0] === 'Page.captureScreenshot')[1];
  assert.equal(shot.captureBeyondViewport, true); assert.deepEqual(shot.clip, { x: 0, y: 0, width: 801, height: 16384, scale: 1 }, 'very long pages stop at 16384 px');
  assert.equal(made[0], 'whole-png'); assert.equal(fs.readFileSync(path.join(captures, whole.name), 'utf8'), 'whole');
  assert.equal(wc.debugger.isAttached(), false, 'the protocol is let go again when it was not attached before');
  assert.equal(whole.thumb, 'data:image/png;base64,AAAA');
  assert.deepEqual(cropped, { x: 0, y: 0, width: 800, height: 533 }, 'the small picture of a long page is its top');
  const part = (await browser.command({ action: 'capture', kind: 'part' })).capture;
  assert.deepEqual(rect, picked); assert.match(code, /Click to capture this part · Esc cancels/); assert.equal(fs.readFileSync(path.join(captures, part.name), 'utf8'), 'part');
  picked = null; assert.deepEqual(await browser.command({ action: 'capture', kind: 'part' }), { ok: true }, 'Esc saves nothing');
  picked = { x: -5, y: 0, width: 1e9, height: 2 }; assert.deepEqual(await browser.command({ action: 'capture', kind: 'part' }), { ok: true }, 'a strange answer from the page saves nothing');
  assert.equal(fs.readdirSync(captures).length, 2);
  await browser.close();
});

test('CAPTURE-01: on Electron 44 the picture is copied with ClipboardItem (there is no writeImage)', async () => {
  const f = fakeElectron(), dir = temp(), captures = path.join(dir, 'Captures');
  const written = [];
  class ClipboardItem { constructor(items) { this.items = items; } }
  f.electron.ClipboardItem = ClipboardItem;
  let refuse = false;
  f.electron.clipboard = { write: async items => { if (refuse) throw Error('busy'); written.push(...items); } };
  const browser = installBrowserView({ electron: f.electron, getWindow: () => f.win, getOrigin: () => 'http://127.0.0.1:5000', profileDir: dir, downloadsDir: path.join(dir, 'dl'), capturesDir: () => captures });
  await browser.open();
  const wc = f.views[0].webContents;
  wc.capturePage = async () => ({ isEmpty: () => false, toPNG: () => Buffer.from('png'), getSize: () => ({ width: 4, height: 3 }) });
  await browser.command({ action: 'navigate', url: 'https://example.com/' }); await new Promise(r => setTimeout(r, 20));
  const shot = (await browser.command({ action: 'capture' })).capture;
  assert.equal(shot.copied, true);
  assert.equal(written.length, 1); assert.ok(written[0] instanceof ClipboardItem);
  assert.equal(written[0].items['image/png'].type, 'image/png');
  refuse = true;
  assert.equal((await browser.command({ action: 'capture' })).capture.copied, false, 'a refused copy still saves the picture');
  await browser.close();
});
