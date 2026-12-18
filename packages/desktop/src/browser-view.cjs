'use strict';
// BROWSER-IN-01: the Browser app's pages live inside the Girru window. Each tab is a sandboxed
// WebContentsView (Girru's own Chromium) placed where the Browser page's content area is; nothing opens
// a window of its own. The owner's tabs share one sign-in store; each agent has its own. Agents reach
// their tabs through a loopback broker (same connection files as the Browser app's tool), never through
// a debugging port. Site permissions and downloads ask the owner through the Browser page.
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomBytes, randomUUID, createHash } = require('node:crypto');
const { webAddress, agentMayLoad } = require('./browser-guard.cjs');
const { createTabAutomation, runAgentCommand } = require('./browser-agent.cjs');
const PRESETS = require('./browser-device-presets.json');
const { createStartStore } = require('./browser-start.cjs');
const { createBookmarkStore } = require('./browser-bookmarks.cjs');
const { createCdpRelay } = require('./browser-cdp-relay.cjs');
const { createRulesStore, cleanRules, siteAllowed, classify, describeRules, ACTION_WORDS: ASK_WORDS } = require('./browser-agent-rules.cjs');
const { desktopText } = require('./page-text.cjs');

const LAYOUT = 'dpro:browser-layout';
const PERMISSION_LABELS = { media: 'Camera or microphone', geolocation: 'Location', notifications: 'Notifications', 'clipboard-read': 'Clipboard', midi: 'MIDI devices', 'midiSysex': 'MIDI devices', pointerLock: 'Pointer lock', fullscreen: 'Full screen', 'window-management': 'Window management', 'local-fonts': 'Local fonts', 'idle-detection': 'Idle detection', 'storage-access': 'Storage access', 'top-level-storage-access': 'Storage access' };
const DRIVE_MS = 15000;
const hash = v => createHash('sha256').update(v).digest('hex').slice(0, 32);
// BR2: one line per agent action for the tab's History menu. Typed text and form values are never kept.
const ACTION_WORDS = { browser_navigate: 'Opened', browser_navigate_back: 'Went back', browser_click: 'Clicked', browser_hover: 'Pointed at', browser_type: 'Typed in a field', browser_fill_form: 'Filled a form', browser_select_option: 'Chose an option', browser_press_key: 'Pressed a key', browser_take_screenshot: 'Took a screenshot', browser_wait_for: 'Waited', browser_tabs: 'Changed tabs' };
function historyLine(name, args) {
  const word = ACTION_WORDS[name];
  if (!word) return null;
  if (name === 'browser_navigate') { try { return `${word} ${new URL(String(args.url)).hostname}`; } catch { return word; } }
  if (name === 'browser_click' || name === 'browser_hover') { const el = String(args.element || '').replace(/[\u0000-\u001f]/g, ' ').slice(0, 60); return el ? `${word} “${el}”` : word; }
  return word;
}

function userAgent(fallback) {
  // A plain Chrome user agent: some sites refuse sign-in when they see "Electron".
  return String(fallback || '').replace(/\s(Electron|Girru|Dpro)\/\S+/g, '');
}

/** Move a finished download into place without ever replacing a file: "name (1).ext", "name (2).ext", … */
async function keepDownload(from, dir, name) {
  const ext = path.extname(name), base = name.slice(0, name.length - ext.length);
  for (let i = 0; i < 1000; i++) {
    const to = path.join(dir, i ? `${base} (${i})${ext}` : name);
    try { await fs.link(from, to); await fs.unlink(from); return to; } catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
  throw new Error('no free download name');
}

/**
 * CAPTURE-01 P1: a picture's file name, from the page's site and the time (local), safe on every system:
 * "example.com 2026-12-18 13.05.22.png". Pages without a site are "Page …".
 */
function captureName(url, when) {
  let site = '';
  try { site = new URL(url).hostname.replace(/^www\./, ''); } catch { /* no site */ }
  site = site.replace(/[^a-z0-9.-]/gi, '').slice(0, 60) || 'Page';
  const two = n => String(n).padStart(2, '0');
  return `${site} ${when.getFullYear()}-${two(when.getMonth() + 1)}-${two(when.getDate())} ${two(when.getHours())}.${two(when.getMinutes())}.${two(when.getSeconds())}.png`;
}
/** Writes `data` under `name` in `dir`, never over an existing file: "name (1).png" and so on. */
async function writeNew(dir, name, data) {
  const ext = path.extname(name), base = name.slice(0, name.length - ext.length);
  for (let i = 0; i < 1000; i++) {
    const to = path.join(dir, i ? `${base} (${i})${ext}` : name);
    try { await fs.writeFile(to, data, { flag: 'wx', mode: 0o600 }); return to; } catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
  throw new Error('no free capture name');
}

function installBrowserView({ electron, getWindow, getOrigin, profileDir, downloadsDir, capturesDir }) {
  const { ipcMain, WebContentsView, session, app, Menu, clipboard, shell, nativeImage } = electron;
  // CAPTURE-01: pictures of pages go to the Captures folder in Girru's data folder; they stay on this computer.
  const captured = new Set(); // names of pictures made in this run, the only ones Undo and Show may touch
  const requests = []; // BR11: what the owner chose in a page's right-click menu, for the Browser page to act on
  const tabs = new Map(); // id -> { id, agentId, view, viewport, automation, driver, driverUntil }
  const agents = new Map(); // id -> { id, name, department, workspaceId, token }
  const prompts = new Map(); // id -> { id, texts, actions, resolve }
  const grants = new Map(); // partition|origin|permission -> true
  const configured = new Set();
  let active = null, area = null, devArea = null, visible = false, broker = null;
  const paused = new Set();
  const connectionFile = path.join(profileDir, 'connections', 'owner-runtime.json');
  const settingsFile = path.join(profileDir, 'settings.json');
  let settings = { askDownloads: true, playwright: true, devtoolsSide: 'bottom', devtoolsSize: 0.4 };
  // The owner's start page (shortcuts, search engine); site icons come through the owner's own session.
  // Icons are fetched with a session of their own (no owner sign-ins, nothing kept), public addresses only.
  const iconSession = () => { const ses = session.fromPartition('girru-browser-icons'); if (!configured.has('icons')) { configured.add('icons'); ses.setUserAgent?.(userAgent(app.userAgentFallback)); ses.setPermissionRequestHandler?.((_w, _p, cb) => cb(false)); } return ses; };
  const iconFetch = (url, opts) => iconSession().fetch(url, { ...opts, redirect: 'manual', credentials: 'omit' });
  const rules = createRulesStore(profileDir); // BR4: the owner's Browser rules for each Girru agent
  const start = createStartStore({ profileDir, mayLoad: agentMayLoad, fetch: iconFetch });
  const bookmarks = createBookmarkStore({ profileDir, mayLoad: agentMayLoad, fetch: iconFetch });
  void fs.readFile(settingsFile, 'utf8').then(raw => { const v = JSON.parse(raw); if (typeof v.askDownloads === 'boolean') settings.askDownloads = v.askDownloads; if (typeof v.playwright === 'boolean') settings.playwright = v.playwright; if (v.devtoolsSide === 'right' || v.devtoolsSide === 'bottom') settings.devtoolsSide = v.devtoolsSide; if (typeof v.devtoolsSize === 'number' && v.devtoolsSize >= 0.15 && v.devtoolsSize <= 0.85) settings.devtoolsSize = v.devtoolsSize; }).catch(() => {});

  const window = () => { const w = getWindow(); return w && !w.isDestroyed() ? w : null; };
  const trusted = event => {
    const w = window(), origin = getOrigin();
    if (!w || !origin || event.sender !== w.webContents || event.senderFrame !== w.webContents.mainFrame) return false;
    try { return new URL(event.senderFrame.url).origin === origin && /^http:\/\/127\.0\.0\.1:\d+$/.test(origin); } catch { return false; }
  };

  function ask(texts, labels) {
    return new Promise(resolve => {
      const id = randomUUID();
      const actions = labels.map(label => ({ id: randomUUID(), label, enabled: true }));
      prompts.set(id, { id, texts, actions, resolve: label => { prompts.delete(id); resolve(label); } });
    });
  }

  function partitionFor(agentId) {
    if (agentId === 'owner') return 'persist:girru-browser-owner';
    const a = agents.get(agentId);
    // BR4: its own sign-ins (default), its team's, or the owner's (then only for the sites the owner listed).
    if (a?.rules?.signins === 'owner') return 'persist:girru-browser-owner';
    if (a?.rules?.signins === 'team' && a.department) return 'persist:girru-browser-team-' + hash(a.department.toLowerCase());
    return 'persist:girru-browser-agent-' + hash(a?.girruId || a?.workspaceId || agentId);
  }
  const ownerPartition = partition => partition === 'persist:girru-browser-owner';

  function prepare(partition, forAgent) {
    const ses = session.fromPartition(partition);
    if (configured.has(partition)) return ses;
    configured.add(partition);
    ses.setUserAgent(userAgent(app.userAgentFallback));
    ses.setPermissionCheckHandler((_wc, permission, origin) => grants.has(`${partition}|${origin}|${permission}`));
    ses.setPermissionRequestHandler((wc, permission, callback, details) => {
      let origin = '';
      try { origin = new URL(details.requestingUrl || wc.getURL()).origin; } catch { return callback(false); }
      if (!/^https?:/.test(origin) || !PERMISSION_LABELS[permission]) return callback(false);
      const key = `${partition}|${origin}|${permission}`;
      if (grants.has(key)) return callback(true);
      const tab = [...tabs.values()].find(t => t.view.webContents === wc);
      const who = tab && tab.agentId !== 'owner' ? `Asked in ${agents.get(tab.agentId)?.name || 'an agent'}’s tab. Only you can allow this.` : 'Asked in your tab.';
      void ask(['Allow website access?', origin, PERMISSION_LABELS[permission], who], ['Block', 'Allow']).then(label => { if (label === 'Allow') grants.set(key, true); callback(label === 'Allow'); });
    });
    ses.on('will-download', (_event, item, wc) => {
      const name = path.basename(item.getFilename() || 'download').replace(/[\x00-\x1f/\\:]/g, '_').slice(0, 200) || 'download';
      item.setSavePath(path.join(downloadsDir, `.${randomUUID()}.part`));
      item.pause();
      const tab = [...tabs.values()].find(t => t.view.webContents === wc);
      const who = tab && tab.agentId !== 'owner' ? `${agents.get(tab.agentId)?.name || 'An agent'} wants to download it.` : 'Download it?';
      const owner = !tab || tab.agentId === 'owner';
      void (owner && !settings.askDownloads ? Promise.resolve('Download') : ask(['Download this file?', name, who], ['Cancel', 'Download'])).then(async label => {
        if (label !== 'Download') return item.cancel();
        await fs.mkdir(downloadsDir, { recursive: true });
        item.once('done', async (_e, state) => { if (state === 'completed') await keepDownload(item.getSavePath(), downloadsDir, name).catch(() => {}); });
        item.resume();
      });
    });
    // Agent tabs reach public addresses only, and only the sites their rules allow. The owner's own tabs pass;
    // in an agent's session anything not tied to an owner tab is checked like an agent's.
    ses.webRequest.onBeforeRequest(async (details, callback) => {
      if (details.url.startsWith('data:') || details.url.startsWith('blob:')) return callback({});
      const tab = Number.isInteger(details.webContentsId) ? [...tabs.values()].find(t => t.view.webContents.id === details.webContentsId) : undefined;
      const lent = ownerPartition(partition) && [...agents.values()].some(a => a.rules?.signins === 'owner' && [...tabs.values()].some(t => t.agentId === a.id));
      if (tab ? tab.agentId === 'owner' : (ownerPartition(partition) && !forAgent && !lent)) return callback({});
      // Requests that name no tab are checked against every agent using this sign-in store.
      const users = tab ? [agents.get(tab.agentId)].filter(Boolean) : [...agents.values()].filter(a => [...tabs.values()].some(t => t.agentId === a.id) && partitionFor(a.id) === partition);
      const blocked = users.some(a => a.rules && !siteAllowed(a.rules, details.url));
      callback({ cancel: blocked || !(await agentMayLoad(details.url)) });
    });
    return ses;
  }

  function layout() {
    const w = window();
    if (!w) return;
    for (const t of tabs.values()) {
      const show = visible && area && t.id === active;
      if (t.devtools) { const dShow = show && devArea; if (dShow) { const zf = w.webContents.getZoomFactor(); t.devtools.view.setBounds({ x: Math.round(devArea.x * zf), y: Math.round(devArea.y * zf), width: Math.max(1, Math.round(devArea.width * zf)), height: Math.max(1, Math.round(devArea.height * zf)) }); } t.devtools.view.setVisible(!!dShow); }
      if (!show) {
        // Agent and Playwright tabs keep working while not shown: a normal size, outside the window, so the page
        // still lays out and paints (screenshots, clicks). The owner's other tabs simply hide.
        if (t.agentId !== 'owner') {
          t.view.setBounds({ x: -30000, y: 0, width: t.viewport?.width || 1280, height: t.viewport?.height || 800 }); t.view.setVisible(true);
          // Chromium gives a view outside the window no viewport; a fixed screen size keeps the page laid out.
          t.offscreen = true;
          if (t.ready2) offscreenSize(t);
        }
        else t.view.setVisible(false);
        continue;
      }
      const zoom = w.webContents.getZoomFactor();
      let { x, y, width, height } = area;
      x = Math.round(x * zoom); y = Math.round(y * zoom); width = Math.round(width * zoom); height = Math.round(height * zoom);
      if (t.viewport) {
        const vw = Math.min(width, Math.round(t.viewport.width * zoom)), vh = Math.min(height, Math.round(t.viewport.height * zoom));
        x += Math.round((width - vw) / 2); y += Math.round((height - vh) / 2); width = vw; height = vh;
      }
      if (t.offscreen && !t.viewport) { try { t.view.webContents.disableDeviceEmulation(); } catch { /* gone */ } }
      t.offscreen = false;
      t.view.setBounds({ x, y, width: Math.max(1, width), height: Math.max(1, height) });
      t.view.setVisible(true);
    }
  }

  // Chromium gives a view outside the window no viewport; a fixed screen size keeps an agent's page laid out.
  // Only after the page has its renderer (setting it earlier crashes Electron).
  function offscreenSize(t) {
    if (!t.offscreen || t.viewport) return;
    try { t.view.webContents.enableDeviceEmulation({ screenPosition: 'desktop', screenSize: { width: 1280, height: 800 }, viewPosition: { x: 0, y: 0 }, deviceScaleFactor: 0, viewSize: { width: 1280, height: 800 }, scale: 1 }); } catch { /* gone */ }
  }
  const changed = () => layout();
  const hooked = new WeakSet();

  function createTab(agentId, url) {
    const w = window();
    if (!w) throw Error('No window');
    if (tabs.size >= 48) throw Error('Too many tabs');
    if (!hooked.has(w)) { hooked.add(w); w.once('closed', () => { for (const t of tabs.values()) t.automation.detach(); tabs.clear(); active = null; }); }
    const partition = partitionFor(agentId);
    prepare(partition, agentId !== 'owner');
    const view = new WebContentsView({ webPreferences: { partition, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, webviewTag: false, spellcheck: true, safeDialogs: true, backgroundThrottling: agentId === 'owner' } });
    view.setVisible(false);
    w.contentView.addChildView(view);
    if (agentId !== 'owner') { view.setBounds({ x: -30000, y: 0, width: 1280, height: 800 }); view.setVisible(true); }
    const id = randomUUID();
    const tab = { id, agentId, view, viewport: null, automation: createTabAutomation(view.webContents), driver: null, driverUntil: 0, offscreen: agentId !== 'owner' };
    tabs.set(id, tab);
    const wc = view.webContents;
    wc.setWindowOpenHandler(({ url: next }) => {
      if (webAddress(next) && tabs.size < 48) { const t = createTab(agentId, next); if (agentId === 'owner') active = t.id; if (agentId === 'playwright') relay.tabOpened({ id: t.id, webContents: t.view.webContents }); changed(); }
      return { action: 'deny' };
    });
    const stopOther = (event, next) => { if (!webAddress(next)) event.preventDefault(); };
    wc.on('will-navigate', stopOther);
    wc.on('will-redirect', stopOther);
    wc.on('will-attach-webview', e => e.preventDefault());
    wc.on('page-title-updated', changed);
    wc.on('did-navigate', changed);
    wc.on('did-navigate-in-page', changed);
    wc.on('dom-ready', () => { tab.ready2 = true; offscreenSize(tab); });
    if (agentId === 'owner') wc.on('context-menu', (_e, params) => pageMenu(tab, params));
    // CAPTURE-01: ⌘⇧S (Ctrl+Shift+S) takes a picture while the page has the keys; the Browser page shows the notice.
    if (agentId === 'owner') wc.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown' || !input.shift || input.alt || !(input.meta || input.control) || !(input.code === 'KeyS' || String(input.key).toLowerCase() === 's')) return; // the key's place, so Arabic and other keyboards work too
      event.preventDefault();
      captureForPage(tab, 'visible');
    });
    if (agentId === 'owner') wc.on('page-favicon-updated', (_e, icons) => { void start.pageIcon(wc.getURL(), icons).catch(() => {}); });
    // The first load of a new tab; an agent's first navigate waits for it, or the two loads race.
    tab.ready = wc.loadURL(url && webAddress(url) ? url : 'about:blank').catch(() => {});
    return tab;
  }

  // BR11: the right-click menu inside a page — the system's own menu, with Girru's actions where the text is.
  function pageMenu(tab, params) {
    if (!Menu || typeof Menu.buildFromTemplate !== 'function') return;
    const wc = tab.view.webContents;
    const selection = String(params.selectionText || '').trim().slice(0, 4000);
    const request = kind => () => { requests.push({ id: randomUUID(), kind, tabId: tab.id, selection, title: wc.getTitle().slice(0, 200), url: wc.getURL() }); if (requests.length > 8) requests.shift(); };
    const items = [];
    if (params.linkURL && webAddress(params.linkURL)) items.push({ label: desktopText('desktop.openLinkInNewTab'), click: () => { const t = createTab('owner', params.linkURL); active = t.id; changed(); } }, { label: desktopText('desktop.copyLinkAddress'), click: () => clipboard?.writeText(params.linkURL) }, { type: 'separator' });
    if (selection) items.push({ label: desktopText('desktop.askGirru'), accelerator: 'CmdOrCtrl+J', click: request('ask') }, { label: desktopText('desktop.addTask'), click: request('task') }, { label: desktopText('desktop.saveToMemory'), click: request('memory') }, { type: 'separator' });
    if (params.isEditable) items.push({ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }, { type: 'separator' });
    else if (selection) items.push({ role: 'copy' }, { type: 'separator' });
    items.push({ label: desktopText('desktop.back'), enabled: wc.navigationHistory.canGoBack(), click: () => wc.navigationHistory.goBack() }, { label: desktopText('desktop.reload'), click: () => wc.reload() }, { type: 'separator' });
    if (!selection) items.push({ label: desktopText('desktop.askGirruAboutThisPage'), click: request('ask') });
    items.push({ label: desktopText('desktop.watchThisPage'), click: request('watch') }, { label: desktopText('desktop.addToStartPage'), click: request('shortcut') });
    // CAPTURE-01 (CAP0): a picture of what you see, from the page's own menu too.
    items.push({ type: 'separator' }, { label: desktopText('desktop.pictureOfWhatYouSee'), accelerator: 'CmdOrCtrl+Shift+S', click: () => captureForPage(tab, 'visible') });
    // Developer tools (Elements, Console, Network…) for this page, in their own window, on the clicked element.
    items.push({ type: 'separator' }, { label: desktopText('desktop.inspect'), accelerator: 'Alt+CmdOrCtrl+I', click: () => inspect(tab, params.x, params.y) });
    Menu.buildFromTemplate(items).popup({ window: window() || undefined });
  }

  // BR20: developer tools docked inside Girru — Chromium's own DevTools, drawn in a view of their own that the
  // Browser page places under (or beside) the page. Each owner tab keeps its own.
  function openDock(tab) {
    if (tab.devtools) return;
    const w = window();
    if (!w) return;
    const dt = new WebContentsView();
    dt.setVisible(false);
    w.contentView.addChildView(dt);
    tab.devtools = { view: dt };
    try { tab.view.webContents.setDevToolsWebContents(dt.webContents); tab.view.webContents.openDevTools({ mode: 'detach', activate: false }); } catch { closeDock(tab); return; }
    tab.view.webContents.once?.('devtools-closed', () => closeDock(tab));
  }
  function closeDock(tab) {
    const d = tab.devtools;
    if (!d) return;
    tab.devtools = null;
    try { if (tab.view.webContents.isDevToolsOpened?.()) tab.view.webContents.closeDevTools(); } catch { /* gone */ }
    const w = window();
    try { if (w && w.contentView.children.includes(d.view)) w.contentView.removeChildView(d.view); d.view.webContents.close?.(); } catch { /* gone */ }
    changed();
  }
  function inspect(tab, x, y) {
    if (tab.agentId !== 'owner') return;
    openDock(tab);
    active = tab.id;
    try { if (Number.isFinite(x) && Number.isFinite(y)) tab.view.webContents.inspectElement(x, y); } catch { /* the page is gone */ }
    changed();
  }

  /** BR10: the page as the owner's message sees it — only when the owner sends it. Read in an isolated world. */
  async function pageContext(tab) {
    const wc = tab.view.webContents;
    const code = `(() => { const s = String(getSelection() || '').trim().slice(0, 4000); const b = document.body ? document.body.innerText : ''; return { selection: s, text: String(b).replace(/\\n{3,}/g, '\\n\\n').slice(0, 20000) }; })()`;
    let read = { selection: '', text: '' };
    try { const v = typeof wc.executeJavaScriptInIsolatedWorld === 'function' ? await wc.executeJavaScriptInIsolatedWorld(4242, [{ code }]) : null; if (v && typeof v === 'object') read = { selection: String(v.selection || '').slice(0, 4000), text: String(v.text || '').slice(0, 20000) }; } catch { /* the page is still loading; send what is known */ }
    const url = wc.getURL();
    return { title: wc.getTitle().slice(0, 200), url: url === 'about:blank' ? '' : url, ...read };
  }

  function closeTab(id) {
    const t = tabs.get(id);
    if (!t) return;
    if (t.agentId === 'playwright') relay.tabClosed(id);
    if (t.devtools) closeDock(t);
    const owner = agents.get(t.agentId);
    if (owner?.rules?.afterTask === 'clear' && owner.rules.signins === 'own' && ![...tabs.values()].some(x => x.id !== id && x.agentId === t.agentId)) void session.fromPartition(partitionFor(t.agentId)).clearStorageData().catch(() => {});
    tabs.delete(id);
    t.automation.detach();
    const w = window();
    try { if (w && w.contentView.children.includes(t.view)) w.contentView.removeChildView(t.view); t.view.webContents.close(); } catch { /* gone */ }
    if (active === id) active = [...tabs.values()].find(x => x.agentId === 'owner')?.id || [...tabs.keys()][0] || null;
  }

  function state() {
    const now = Date.now();
    return {
      active,
      tabs: [...tabs.values()].map(t => {
        const wc = t.view.webContents, url = wc.getURL();
        return { id: t.id, agentId: t.agentId, title: wc.getTitle() || desktopText('desktop.newTab'), url: url === 'about:blank' ? '' : url, viewport: t.viewport, driver: t.driverUntil > now ? agents.get(t.driver)?.name || null : null, paused: paused.has(t.id), ...(t.devtools ? { devtools: { side: settings.devtoolsSide, size: settings.devtoolsSize } } : {}) };
      }),
      agents: [...agents.values()].map(a => ({ id: a.id, name: a.name, department: a.department })),
    };
  }

  /** CAPTURE-01 P2: the whole page, past the bottom of the window, through the page's own DevTools protocol. */
  async function wholePage(t) {
    const dbg = t.view.webContents.debugger, was = dbg.isAttached();
    try {
      const { cssContentSize: size } = await t.automation.send('Page.getLayoutMetrics');
      const width = Math.max(1, Math.ceil(Math.min(size.width, 8192))), height = Math.max(1, Math.ceil(Math.min(size.height, 16384)));
      const { data } = await t.automation.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, fromSurface: true, clip: { x: 0, y: 0, width, height, scale: 1 } });
      return nativeImage.createFromBuffer(Buffer.from(data, 'base64'));
    } finally { if (!was) { try { dbg.detach(); } catch { /* gone */ } } }
  }
  /**
   * CAPTURE-01 P2: "Pick a part of the page". An outline follows the block under the pointer (a card, a table, a
   * chart); a click picks it, Esc or a minute cancels. It runs in a world of its own, so the page's scripts never
   * see it; the outline is gone before the picture is taken. Returns the part's place in the window, or null.
   */
  async function pickPart(t) {
    const hint = JSON.stringify(desktopText('desktop.pickPartHint'));
    const code = `new Promise(done => {
      const box = document.createElement('div'), tip = document.createElement('div');
      box.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;border:2px solid #6E8BFF;background:rgba(110,139,255,.12);border-radius:6px;display:none';
      tip.textContent = ${hint};
      tip.style.cssText = 'position:fixed;z-index:2147483647;left:50%;top:12px;transform:translateX(-50%);padding:6px 12px;border-radius:8px;background:rgba(20,22,28,.92);color:#fff;font:13px system-ui,sans-serif;pointer-events:none';
      document.documentElement.append(box, tip);
      let part = null, timer = 0;
      const block = el => { while (el && el !== document.body && el !== document.documentElement) { const r = el.getBoundingClientRect(); if (r.width >= 80 && r.height >= 40 && !getComputedStyle(el).display.startsWith('inline')) return el; el = el.parentElement; } return null; };
      const move = e => { part = block(document.elementFromPoint(e.clientX, e.clientY)); if (!part) { box.style.display = 'none'; return; } const r = part.getBoundingClientRect(); Object.assign(box.style, { display: 'block', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' }); };
      const stop = e => { e.preventDefault(); e.stopImmediatePropagation(); };
      const end = value => { clearTimeout(timer); for (const [n, f] of [['mousemove', move], ['click', click], ['mousedown', stop], ['mouseup', stop], ['keydown', key]]) removeEventListener(n, f, true); box.remove(); tip.remove(); requestAnimationFrame(() => requestAnimationFrame(() => done(value))); };
      const click = e => { stop(e); if (!part) return; const r = part.getBoundingClientRect(), x = Math.max(0, r.left), y = Math.max(0, r.top); end({ x: Math.floor(x), y: Math.floor(y), width: Math.ceil(Math.min(r.right, innerWidth) - x), height: Math.ceil(Math.min(r.bottom, innerHeight) - y) }); };
      const key = e => { if (e.key === 'Escape') { stop(e); end(null); } };
      for (const [n, f] of [['mousemove', move], ['click', click], ['mousedown', stop], ['mouseup', stop], ['keydown', key]]) addEventListener(n, f, true);
      timer = setTimeout(() => end(null), 60000);
    })`;
    const r = await t.view.webContents.executeJavaScriptInIsolatedWorld(1999, [{ code }], true);
    const ok = n => Number.isFinite(n) && n >= 0 && n <= 16384;
    return r && ok(r.x) && ok(r.y) && ok(r.width) && ok(r.height) && r.width >= 1 && r.height >= 1 ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
  }
  // Electron 44 copies with clipboard.write([ClipboardItem]); older Electron has writeImage. Never throws.
  async function copyImage(image) {
    try {
      if (typeof clipboard?.writeImage === 'function') { clipboard.writeImage(image); return true; }
      if (typeof electron.ClipboardItem === 'function' && typeof clipboard?.write === 'function') { await clipboard.write([new electron.ClipboardItem({ 'image/png': new Blob([image.toPNG()], { type: 'image/png' }) })]); return true; }
    } catch { /* saved anyway */ }
    return false;
  }
  /** CAPTURE-01: a picture of the tab (what you see, the whole page or a part), saved to Captures and copied. */
  async function capture(t, kind = 'visible') {
    if (!t || !capturesDir) throw Error('No tab');
    // The Capture menu hides the owner's page while it is open; wait until the page is back on screen.
    if (t.agentId === 'owner') { for (let i = 0; i < 30 && !(visible && area && active === t.id); i++) await new Promise(r => setTimeout(r, 50)); await new Promise(r => setTimeout(r, 60)); }
    const wc = t.view.webContents;
    let image;
    if (kind === 'full') image = await wholePage(t);
    else if (kind === 'part') { const rect = await pickPart(t); if (!rect) return null; image = await wc.capturePage(rect); }
    else image = await wc.capturePage();
    if (!image || image.isEmpty?.()) throw Error('Nothing to capture yet');
    const dir = capturesDir();
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    const file = await writeNew(dir, captureName(wc.getURL(), new Date()), image.toPNG());
    captured.add(path.basename(file));
    const copied = await copyImage(image);
    const size = image.getSize?.() || { width: 0, height: 0 };
    // A small picture for the notice: the top of a long page, so it stays small.
    let thumb;
    try { const top = size.width && size.height > size.width * 2 / 3 && image.crop ? image.crop({ x: 0, y: 0, width: size.width, height: Math.round(size.width * 2 / 3) }) : image; const small = top.resize?.({ width: Math.min(240, size.width || 240) }); const url = small?.toDataURL?.(); if (typeof url === 'string' && url.length <= 300000) thumb = url; } catch { /* no thumbnail */ }
    return { name: path.basename(file), width: size.width, height: size.height, copied, ...(thumb ? { thumb } : {}) };
  }
  // Only a bare name made in this run, inside Captures; never a path from the page.
  // A capture started inside the page (keys, page menu): the Browser page shows its notice.
  const captureForPage = (tab, kind) => { void capture(tab, kind).then(c => { if (c) { requests.push({ id: randomUUID(), kind: 'captured', tabId: tab.id, selection: '', title: c.name, url: '', copied: c.copied, ...(c.thumb ? { thumb: c.thumb } : {}) }); if (requests.length > 8) requests.shift(); } }).catch(() => {}); };
  const capturedFile = name => { if (typeof name !== 'string' || path.basename(name) !== name || !captured.has(name)) throw Error('Not a picture from this Browser'); return path.join(capturesDir(), name); };

  async function command(body) {
    const t = body.id ? tabs.get(body.id) : tabs.get(active);
    switch (body.action) {
      case 'state': return state();
      case 'devices': return { presets: PRESETS };
      case 'prompts': return { prompts: [...prompts.values()].map(p => ({ id: p.id, texts: p.texts, actions: p.actions })) };
      case 'respond-prompt': {
        const p = prompts.get(body.prompt), a = p?.actions.find(x => x.id === body.button);
        if (!p || !a) throw Error('Unknown prompt');
        p.resolve(a.label); return { ok: true };
      }
      case 'new': { const n = createTab('owner', body.url); active = n.id; changed(); return { ok: true }; }
      case 'select': if (t) { active = t.id; changed(); } return { ok: true };
      case 'close': if (t) { closeTab(t.id); changed(); } return { ok: true };
      case 'navigate': {
        if (!t || !webAddress(body.url)) throw Error('Not allowed');
        if (t.agentId !== 'owner' && !(await agentMayLoad(body.url))) throw Error('Not allowed');
        void t.view.webContents.loadURL(body.url).catch(() => {}); return { ok: true };
      }
      case 'back': if (t?.view.webContents.navigationHistory.canGoBack()) t.view.webContents.navigationHistory.goBack(); return { ok: true };
      case 'forward': if (t?.view.webContents.navigationHistory.canGoForward()) t.view.webContents.navigationHistory.goForward(); return { ok: true };
      case 'reload': t?.view.webContents.reload(); return { ok: true };
      case 'viewport': {
        if (!t) throw Error('No tab');
        if (body.reset) { t.viewport = null; t.view.webContents.disableDeviceEmulation(); }
        else {
          t.viewport = { width: body.width, height: body.height, mobile: body.mobile === true };
          t.view.webContents.enableDeviceEmulation({ screenPosition: body.mobile ? 'mobile' : 'desktop', screenSize: { width: body.width, height: body.height }, viewPosition: { x: 0, y: 0 }, deviceScaleFactor: 0, viewSize: { width: body.width, height: body.height }, scale: 1 });
        }
        changed(); return { ok: true };
      }
      case 'settings': { const v = await start.view(), b = await bookmarks.view(); return { settings: { ...settings, searchEngine: v.searchEngine, showShortcuts: v.showShortcuts, showBookmarks: b.showBar, playwrightEndpoint: settings.playwright ? relay.endpoint : null } }; }
      case 'bookmarks': return { bookmarks: await bookmarks.view() };
      case 'set-bookmarks': return { bookmarks: await bookmarks.setTree({ bar: body.bar, other: body.other }) };
      case 'start': return { start: await start.view() };
      case 'agent-rules': return { agentRules: await rules.all() };
      case 'set-agent-rules': {
        const saved = await rules.set(String(body.agentKey || ''), body.rules);
        // Live agents follow at once; their tabs close, since sign-ins or sites may have changed.
        for (const a of agents.values()) if (a.girruId === body.agentKey) { a.rules = saved; for (const t of [...tabs.values()]) if (t.agentId === a.id) closeTab(t.id); }
        changed(); return { agentRules: await rules.all() };
      }
      case 'page-context': { if (!t || t.agentId !== 'owner') throw Error('Your tabs only'); return { page: await pageContext(t) }; }
      case 'requests': return { requests: requests.splice(0) };
      case 'capture': { if (t && t.agentId !== 'owner') throw Error('Your tabs only'); const c = await capture(t, ['full', 'part'].includes(body.kind) ? body.kind : 'visible'); return c ? { capture: c } : { ok: true }; }
      case 'capture-undo': { const file = capturedFile(body.name); await fs.unlink(file).catch(e => { if (e.code !== 'ENOENT') throw e; }); captured.delete(body.name); return { ok: true }; }
      case 'capture-show': { shell?.showItemInFolder?.(capturedFile(body.name)); return { ok: true }; }
      case 'devtools': { if (!t || t.agentId !== 'owner') throw Error('Your tabs only'); if (t.devtools) closeDock(t); else inspect(t); return { ok: true }; }
      case 'devtools-dock': {
        if (body.side === 'right' || body.side === 'bottom') settings.devtoolsSide = body.side;
        if (typeof body.size === 'number' && body.size >= 0.15 && body.size <= 0.85) settings.devtoolsSize = body.size;
        await fs.mkdir(profileDir, { recursive: true, mode: 0o700 });
        await fs.writeFile(settingsFile, JSON.stringify(settings), { mode: 0o600 });
        changed(); return { ok: true };
      }
      case 'history': return { history: t ? [...(t.history || [])].reverse() : [] };
      case 'set-shortcuts': return { start: await start.setShortcuts(body.shortcuts) };
      case 'set-settings': {
        if (typeof body.askDownloads === 'boolean') settings.askDownloads = body.askDownloads;
        if (typeof body.playwright === 'boolean' && body.playwright !== settings.playwright) { settings.playwright = body.playwright; await playwrightDoor(settings.playwright); }
        if (typeof body.showBookmarks === 'boolean') await bookmarks.setShowBar(body.showBookmarks);
        if (body.searchEngine !== undefined || body.showShortcuts !== undefined) await start.setSettings({ searchEngine: body.searchEngine, showShortcuts: body.showShortcuts });
        await fs.mkdir(profileDir, { recursive: true, mode: 0o700 });
        await fs.writeFile(settingsFile, JSON.stringify(settings), { mode: 0o600 });
        return { ok: true };
      }
      case 'clear-data': {
        const partition = partitionFor('owner');
        await session.fromPartition(partition).clearStorageData();
        for (const k of [...grants.keys()]) if (k.startsWith(partition + '|')) grants.delete(k);
        return { ok: true };
      }
      case 'takeover': if (t) { paused.add(t.id); changed(); } return { ok: true };
      case 'release': if (t) { paused.delete(t.id); changed(); } return { ok: true };
      // Frames and forwarded input belonged to the old separate browser; the page is real now.
      case 'frame': return { seq: 0 };
      case 'input': case 'onboard': return { ok: true };
      default: throw Error('Unknown browser command');
    }
  }

  async function startBroker() {
    if (broker) return broker;
    const dir = path.dirname(connectionFile), admin = randomBytes(32).toString('hex');
    const byToken = token => [...agents.values()].find(a => a.token === token);
    const server = http.createServer(async (req, res) => {
      const send = (status, data) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(JSON.stringify(data)); };
      if (req.headers.origin || !/^127\.0\.0\.1:\d+$/.test(req.headers.host || '')) return send(403, { error: 'Local application requests only.' });
      if (req.method !== 'POST') return send(405, { error: 'POST required.' });
      const token = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization || '')?.[1];
      const isAdmin = token === admin, agent = token && !isAdmin ? byToken(token) : null;
      if (!isAdmin && !agent) return send(403, { error: 'Browser connection required.' });
      try {
        let size = 0; const chunks = [];
        for await (const chunk of req) { size += chunk.length; if (size > 65536) { req.destroy(); return; } chunks.push(chunk); }
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        if (isAdmin && req.url === '/agents') {
          if (typeof body.id !== 'string' || !/^[a-f0-9]{40}$/.test(body.id)) return send(400, { error: 'Invalid identity.' });
          const existing = agents.get(body.id);
          const a = existing || { id: body.id, token: randomBytes(32).toString('hex') };
          // The Girru agent id links the owner's rules; without it nothing is registered (no rules, no Browser).
          if (typeof body.agentKey !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(body.agentKey)) return send(400, { error: 'The Girru agent is required.' });
          a.girruId = body.agentKey;
          a.rules = await rules.get(a.girruId);
          Object.assign(a, { name: String(body.name || 'Agent').slice(0, 80), department: String(body.department || '').slice(0, 80), workspaceId: typeof body.workspaceId === 'string' ? body.workspaceId.slice(0, 80) : body.id });
          agents.set(a.id, a);
          const file = path.join(dir, a.id + '.json');
          await fs.writeFile(file, JSON.stringify({ schema: 1, url: `http://127.0.0.1:${server.address().port}`, token: a.token }), { mode: 0o600 });
          changed();
          return send(200, { id: a.id, connectionFile: file });
        }
        if (!agent || req.url !== '/call') return send(404, { error: 'Unknown browser request.' });
        return send(200, await agentCall(agent, String(body.name || ''), body.arguments && typeof body.arguments === 'object' ? body.arguments : {}));
      } catch { return send(400, { error: 'Browser request could not be completed.' }); }
    });
    server.requestTimeout = 60000; server.headersTimeout = 10000;
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    await fs.writeFile(connectionFile, JSON.stringify({ schema: 1, presentation: 'embedded', url: `http://127.0.0.1:${server.address().port}`, token: admin }), { mode: 0o600 });
    broker = { server };
    return broker;
  }

  async function agentCall(agent, name, args) {
    if (name === 'browser_start_shortcuts') return startShortcutsTool(agent, args);
    if (name === 'browser_bookmarks') return bookmarksTool(agent, args);
    const r = agent.rules || cleanRules({});
    if (name === 'browser_rules') return { content: [{ type: 'text', text: describeRules(r, agent.name) }] };
    if (!r.use) return { content: [{ type: 'text', text: `The owner has not allowed ${agent.name} to use the Browser. Ask the owner; they can change it in Settings › Apps › Browser.` }], isError: true };
    const mine = () => [...tabs.values()].filter(t => t.agentId === agent.id);
    let tab = mine().find(t => t.id === agent.current) || mine()[0];
    if (!tab && name !== 'browser_tabs') { tab = createTab(agent.id); agent.current = tab.id; changed(); }
    if (tab && paused.has(tab.id)) return { content: [{ type: 'text', text: 'The owner has taken over this tab. Wait until they give it back.' }], isError: true };
    if (tab) {
      const now = Date.now();
      if (tab.driverUntil > now && tab.driver !== agent.id && name !== 'browser_snapshot' && name !== 'browser_take_screenshot') return { content: [{ type: 'text', text: `${agents.get(tab.driver)?.name || 'Another agent'} is using this tab. Read it with snapshot, or try again shortly.` }], isError: true };
      if (name !== 'browser_snapshot' && name !== 'browser_take_screenshot') { tab.driver = agent.id; tab.driverUntil = now + DRIVE_MS; }
    }
    // BR4: before pressing what pays, posts or sends a form, the owner is asked (when the agent's rules say so).
    if (tab && agent.id !== 'playwright') {
      // Everything that presses a control or sends a form: clicks, ticking boxes in a form fill, Enter or Space,
      // and typed text with a line break or submit.
      const pressKey = name === 'browser_press_key' && /^(enter|return|space| |\r|\n)$/i.test(String(args.key || ''));
      const typedSubmit = name === 'browser_type' && (args.submit === true || /[\r\n]/.test(String(args.text ?? '')));
      const asks = [];
      if (name === 'browser_click' || name === 'browser_hover') { if (name === 'browser_click') { const t = tab.automation.describe?.(args.ref) || { role: 'button', name: '' }; asks.push([classify(t.role, t.name), t]); } }
      else if (pressKey || typedSubmit) {
        // What the key really presses: the field being typed into, or whatever has focus. Unknown: ask as the strictest kind.
        const t = name === 'browser_type' ? tab.automation.describe?.(args.ref) : await tab.automation.focused?.();
        const strictest = ['pay', 'post', 'form'].find(k => r.ask[k]) || null;
        const enter = typedSubmit || /^(enter|return|\r|\n)$/i.test(String(args.key || '')); // Space only presses buttons and boxes; Enter also sends forms
        // Space in a plain text field only types; anything else a key presses is checked, and an unknown target is
        // asked as the strictest rule that is on.
        const textEntry = t && ['textbox', 'searchbox', 'combobox', 'spinbutton'].includes(t.role);
        if (name === 'browser_type') asks.push([classify('button', t?.name || '', true) || 'form', t || { role: 'button', name: '' }]);
        else if (!t) asks.push([strictest, { role: 'button', name: 'the focused control' }]);
        else if (!(textEntry && !enter)) asks.push([classify(textEntry ? 'button' : (['button', 'link', 'menuitem', 'checkbox', 'switch'].includes(t.role) ? t.role : 'button'), t.name, true) || 'form', t]);
      }
      else if (name === 'browser_fill_form' && Array.isArray(args.fields)) for (const f of args.fields.slice(0, 50)) if (f && (f.type === 'checkbox' || f.type === 'radio')) { const t = tab.automation.describe?.(f.ref) || { role: 'checkbox', name: '' }; asks.push([classify(['checkbox', 'radio', 'switch'].includes(t.role) ? 'checkbox' : 'button', t.name), t]); }
      const found = asks.find(([k]) => k && r.ask[k]);
      const kind = found ? found[0] : null, target = found ? found[1] : null;
      if (kind && r.ask[kind]) {
        let host = ''; try { host = new URL(tab.view.webContents.getURL()).hostname; } catch { /* blank */ }
        const label = await ask([`${agent.name} wants to ${ASK_WORDS[kind]}`, target.name ? `“${target.name.slice(0, 120)}”${host ? ' on ' + host : ''}` : host, 'Asked because of this agent’s Browser rules.'], ['Block', 'Allow once']);
        if (label !== 'Allow once') return { content: [{ type: 'text', text: 'The owner said no. Do not try again unless the owner asks you to.' }], isError: true };
      }
    }
    const line = tab ? historyLine(name, args) : null;
    if (line) { tab.history = [...(tab.history || []), { at: Date.now(), agent: agent.name, text: line }].slice(-50); }
    const result = await runAgentCommand({
      name, args, tab, mayLoad: async url => siteAllowed(r, url) && agentMayLoad(url),
      tabs: {
        list: () => mine().map(t => ({ id: t.id, title: t.view.webContents.getTitle(), url: t.view.webContents.getURL(), active: t.id === agent.current })),
        create: async url => { if (url && (!siteAllowed(r, url) || !(await agentMayLoad(url)))) throw Error('Not allowed'); const t = createTab(agent.id, url); agent.current = t.id; changed(); return t; },
        select: id => { agent.current = id; },
        close: id => { closeTab(id); changed(); },
      },
    });
    changed();
    return result;
  }

  // D9: the Playwright door — Playwright (connectOverCDP) or Playwright MCP (--cdp-endpoint) drive their own
  // Browser tabs through a token-protected loopback relay. Its tabs keep their own sign-ins and reach public
  // addresses only, like an agent's; the owner's tabs and Girru's window are never part of it.
  const PLAYWRIGHT = 'playwright';
  const playwrightFile = path.join(profileDir, 'connections', 'playwright.json');
  const relay = createCdpRelay({
    product: 'Girru/' + (app.getVersion?.() || '0') + ' (Chrome ' + (process.versions.chrome || '') + ')',
    userAgent: userAgent(app.userAgentFallback),
    tabs: () => [...tabs.values()].filter(t => t.agentId === PLAYWRIGHT).map(t => ({ id: t.id, webContents: t.view.webContents })),
    createTab: async url => { if (url !== 'about:blank' && !(await agentMayLoad(url))) throw Error('Only public web addresses'); const t = createTab(PLAYWRIGHT, url); changed(); await t.ready; return { id: t.id, webContents: t.view.webContents }; },
    closeTab: id => { closeTab(id); changed(); },
    paused: id => paused.has(id),
    mayLoad: agentMayLoad,
  });
  async function playwrightDoor(on) {
    if (on) {
      if (!agents.has(PLAYWRIGHT)) agents.set(PLAYWRIGHT, { id: PLAYWRIGHT, name: 'Playwright', department: 'Program on this computer', workspaceId: PLAYWRIGHT, token: null });
      const endpoint = await relay.start();
      await fs.mkdir(path.dirname(playwrightFile), { recursive: true, mode: 0o700 });
      await fs.writeFile(playwrightFile, JSON.stringify({ schema: 1, endpoint }), { mode: 0o600 });
      return endpoint;
    }
    await relay.stop();
    for (const t of [...tabs.values()]) if (t.agentId === PLAYWRIGHT) closeTab(t.id);
    agents.delete(PLAYWRIGHT);
    await fs.rm(playwrightFile, { force: true }).catch(() => {});
    changed();
    return null;
  }

  // The owner's start page belongs to the owner: an agent may list it, and changes only after the owner says yes.
  async function startShortcutsTool(agent, args) {
    const text = t => ({ content: [{ type: 'text', text: t }] });
    const v = await start.view();
    if (args.action === 'list' || args.action === undefined) return text(v.shortcuts.map((s, i) => `${i + 1}. ${s.name} — ${s.url}`).join('\n') || 'No shortcuts.');
    if (args.action === 'add') {
      const url = webAddress(String(args.url || ''))?.href;
      if (!url || url === 'about:blank') return { ...text('A web address (http or https) is required.'), isError: true };
      if (!(await agentMayLoad(url))) return { ...text('Only public web addresses can go on the start page.'), isError: true };
      if (v.shortcuts.length >= 20) return { ...text('The start page already has 20 shortcuts.'), isError: true };
      const name = String(args.name || '').slice(0, 60);
      const label = await ask([`${agent.name} wants to add a shortcut to your start page`, name || url, url], ['Don’t add', 'Add']);
      if (label !== 'Add') return { ...text('The owner said no.'), isError: true };
      await start.setShortcuts([...v.shortcuts, { name, url }]);
      return text('Added to the owner’s start page.');
    }
    if (args.action === 'remove') {
      const hit = v.shortcuts.find(s => s.url === args.url || s.name.toLowerCase() === String(args.name || '').toLowerCase());
      if (!hit) return { ...text('No such shortcut.'), isError: true };
      const label = await ask([`${agent.name} wants to remove a shortcut from your start page`, hit.name, hit.url], ['Keep it', 'Remove']);
      if (label !== 'Remove') return { ...text('The owner said no.'), isError: true };
      await start.setShortcuts(v.shortcuts.filter(s => s.id !== hit.id));
      return text('Removed from the owner’s start page.');
    }
    return { ...text('action must be list, add or remove.'), isError: true };
  }

  // BR18: the owner's bookmarks. An agent may list them; it adds or removes one only after the owner says yes.
  async function bookmarksTool(agent, args) {
    const text = t => ({ content: [{ type: 'text', text: t }] });
    const fail = t => ({ ...text(t), isError: true });
    const all = await bookmarks.list();
    if (args.action === 'list' || args.action === undefined) return text(all.map((b, i) => `${i + 1}. ${b.name} — ${b.url} (${b.where})`).join('\n') || 'No bookmarks.');
    const tree = await bookmarks.view();
    if (args.action === 'add') {
      const url = webAddress(String(args.url || ''))?.href;
      if (!url || url === 'about:blank') return fail('A web address (http or https) is required.');
      if (!(await agentMayLoad(url))) return fail('Only public web addresses can be bookmarked.');
      const name = String(args.name || '').slice(0, 80);
      const label = await ask([`${agent.name} wants to add a bookmark`, name || url, url, 'It goes to the end of your bookmarks bar.'], ['Don’t add', 'Add']);
      if (label !== 'Add') return fail('The owner said no.');
      await bookmarks.setTree({ bar: [...tree.bar, { type: 'link', name, url }], other: tree.other });
      return text('Added to the owner’s bookmarks bar.');
    }
    if (args.action === 'remove') {
      const hit = all.find(b => b.url === args.url || b.name.toLowerCase() === String(args.name || '').toLowerCase());
      if (!hit) return fail('No such bookmark.');
      const label = await ask([`${agent.name} wants to remove a bookmark`, hit.name, hit.url], ['Keep it', 'Remove']);
      if (label !== 'Remove') return fail('The owner said no.');
      const drop = list => list.filter(x => x.type === 'folder' || x.url !== hit.url).map(x => (x.type === 'folder' ? { ...x, children: drop(x.children) } : x));
      await bookmarks.setTree({ bar: drop(tree.bar), other: drop(tree.other) });
      return text('Removed from the owner’s bookmarks.');
    }
    return fail('action must be list, add or remove.');
  }

  // When the Girru window loads another page (sign-in after a restart, a reload, a crash), the Browser
  // page cannot say "hide" any more, so the view hides itself until a Browser page places it again.
  const watched = new WeakSet();
  const hideAll = () => { visible = false; area = null; devArea = null; layout(); };
  const watchWindowPage = wc => {
    if (!wc || typeof wc.on !== 'function' || watched.has(wc)) return;
    watched.add(wc);
    wc.on('did-start-navigation', (a, _url, c, d) => {
      const details = a && typeof a === 'object' && 'isMainFrame' in a ? a : { isSameDocument: c, isMainFrame: d };
      if (details.isMainFrame !== false && !details.isSameDocument) hideAll();
    });
    wc.on('render-process-gone', hideAll);
  };

  ipcMain.on(LAYOUT, (event, value) => {
    if (!trusted(event) || !value || typeof value !== 'object') return;
    watchWindowPage(event.sender);
    const ok = n => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 20000;
    visible = value.visible === true;
    area = ok(value.x) && ok(value.y) && ok(value.width) && ok(value.height) ? { x: value.x, y: value.y, width: value.width, height: value.height } : null;
    const d = value.devtools;
    devArea = d && ok(d.x) && ok(d.y) && ok(d.width) && ok(d.height) ? { x: d.x, y: d.y, width: d.width, height: d.height } : null;
    layout();
  });

  return {
    connectionFile,
    async status() { return { available: !!window(), running: tabs.size > 0 }; },
    async open() {
      await startBroker();
      if (settings.playwright) await playwrightDoor(true).catch(() => {});
      if (![...tabs.values()].some(t => t.agentId === 'owner')) { const t = createTab('owner'); active = t.id; changed(); }
      return { available: true, running: true };
    },
    command,
    // Stops tabs and the agent broker (Girru restarting or quitting); the window keeps its layout listener.
    async close() {
      for (const p of prompts.values()) p.resolve('');
      for (const id of [...tabs.keys()]) closeTab(id);
      if (broker) { broker.server.closeAllConnections(); await new Promise(r => broker.server.close(r)); broker = null; }
      await relay.stop().catch(() => {});
      await fs.rm(playwrightFile, { force: true }).catch(() => {});
      await fs.rm(connectionFile, { force: true }).catch(() => {});
    },
  };
}

module.exports = { keepDownload, installBrowserView, userAgent, captureName };
