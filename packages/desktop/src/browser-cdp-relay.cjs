'use strict';
// BROWSER-IN-01 part 2 (decision D9): the Playwright door. A loopback endpoint that speaks the Chrome
// DevTools Protocol at browser level, so a Playwright client (connectOverCDP) or Playwright MCP
// (--cdp-endpoint) can drive Browser tabs. It is a relay, never a debugging port: it exposes only the
// tabs opened through it (its own sign-in store), never the owner's tabs or Girru's own window. The
// address carries a random token; requests that come from a web page (an Origin header) are refused.
// The WebSocket framing below is Girru's own small implementation of RFC 6455 (no package).
const http = require('node:http');
const { createHash, randomBytes, randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const nodePath = require('node:path');

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_IN = 16 * 1024 * 1024;
// Inside a page, only the page's own domains Playwright uses. Nothing that reaches other targets, the
// browser, storage of other sites, downloads or certificate checks.
const PAGE_DOMAINS = new Set(['Page', 'Runtime', 'DOM', 'DOMSnapshot', 'CSS', 'Network', 'Fetch', 'Emulation', 'Input', 'Accessibility', 'Log', 'Performance', 'Overlay', 'IO', 'Inspector', 'Animation', 'Debugger', 'Profiler']);
const PAGE_TARGET = new Set(['Target.setAutoAttach', 'Target.detachFromTarget']);
const BLOCKED = new Set(['Page.setDownloadBehavior', 'Page.crash', 'Page.close', 'Network.setBypassServiceWorker', 'Network.clearBrowserCookies', 'Network.clearBrowserCache', 'Security.setIgnoreCertificateErrors',
  // Files on this computer never go into a page through the door (uploads, dropped files).
  'Page.handleFileChooser', 'Input.setInterceptDrags', 'Input.dispatchDragEvent',
  // Requests are never loaded or rerouted outside the page's own network guard.
  'Network.loadNetworkResource', 'Network.setRequestInterception', 'Network.continueInterceptedRequest', 'Fetch.continueResponse']);
/**
 * BR19: files for a page come only from the owner's upload folder, and only while uploads are on. Every path is
 * resolved (links followed) and must be a file inside that folder.
 */
async function uploadAllowed(files, dir) {
  if (!dir || !Array.isArray(files) || !files.length || files.length > 20) return false;
  let root;
  try { root = await fs.realpath(dir); } catch { return false; }
  for (const f of files) {
    if (typeof f !== 'string' || !nodePath.isAbsolute(f)) return false;
    let real;
    try { real = await fs.realpath(f); } catch { return false; }
    if (!real.startsWith(root + nodePath.sep)) return false;
    try { if (!(await fs.stat(real)).isFile()) return false; } catch { return false; }
  }
  return true;
}

/** Whether a command may go to a page session. */
function pageMethodAllowed(method, params) {
  if (BLOCKED.has(method)) return false;
  if (PAGE_TARGET.has(method)) return true;
  if (method === 'Fetch.continueRequest' && params && params.url !== undefined) return false; // no rewriting where a request goes
  if (method === 'Fetch.fulfillRequest' && params && Number(params.responseCode) >= 300 && Number(params.responseCode) < 400) return false; // no made-up redirects
  return PAGE_DOMAINS.has(method.split('.')[0]);
}
// While the owner has a tab, only reading: screenshots, the page tree and switching events on or off.
const READ_ONLY = /^(Page\.(captureScreenshot|getFrameTree|getLayoutMetrics|getNavigationHistory)|DOM\.(getDocument|describeNode|getBoxModel|getContentQuads|querySelector|querySelectorAll|getOuterHTML)|Accessibility\.(getFullAXTree|getPartialAXTree)|[A-Za-z]+\.(enable|disable))$/;
const CHILD_TYPES = new Set(['iframe', 'worker', 'shared_worker']);

/** One WebSocket connection over a raw socket: text messages in and out, ping/pong, close. */
function wsConnection(socket, onMessage, onClose) {
  let buffer = Buffer.alloc(0), parts = [], partsSize = 0, closed = false;
  const frame = (opcode, payload) => {
    const len = payload.length;
    const head = len < 126 ? Buffer.from([0x80 | opcode, len]) : len < 65536 ? Buffer.from([0x80 | opcode, 126, len >> 8, len & 255]) : Buffer.concat([Buffer.from([0x80 | opcode, 127]), (() => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(len)); return b; })()]);
    if (!closed) socket.write(Buffer.concat([head, payload]));
  };
  const close = (code = 1000) => { if (closed) return; const p = Buffer.alloc(2); p.writeUInt16BE(code); frame(8, p); closed = true; socket.end(); onClose(); };
  socket.on('data', chunk => {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      if (buffer.length < 2) return;
      const fin = (buffer[0] & 0x80) !== 0, opcode = buffer[0] & 0x0f, masked = (buffer[1] & 0x80) !== 0;
      let len = buffer[1] & 0x7f, at = 2;
      if (len === 126) { if (buffer.length < 4) return; len = buffer.readUInt16BE(2); at = 4; }
      else if (len === 127) { if (buffer.length < 10) return; const big = buffer.readBigUInt64BE(2); if (big > BigInt(MAX_IN)) return close(1009); len = Number(big); at = 10; }
      if (!masked) return close(1002); // clients must mask (RFC 6455 5.1)
      if (len > MAX_IN) return close(1009);
      if (buffer.length < at + 4 + len) return;
      const mask = buffer.subarray(at, at + 4), data = Buffer.from(buffer.subarray(at + 4, at + 4 + len));
      for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
      buffer = buffer.subarray(at + 4 + len);
      if (opcode === 8) return close();
      if (opcode === 9) { frame(10, data); continue; }
      if (opcode === 10) continue;
      if (opcode !== 0 && opcode !== 1 && opcode !== 2) return close(1003);
      parts.push(data); partsSize += data.length;
      if (partsSize > MAX_IN) return close(1009);
      if (fin) { const text = Buffer.concat(parts).toString('utf8'); parts = []; partsSize = 0; onMessage(text); }
    }
  });
  socket.on('close', () => { if (!closed) { closed = true; onClose(); } });
  socket.on('error', () => socket.destroy());
  return { send: text => frame(1, Buffer.from(text, 'utf8')), close };
}

/**
 * hooks: tabs() → [{ id, webContents }], createTab(url) → { id, webContents }, closeTab(id),
 * paused(id) → boolean, product, userAgent.
 */
function createCdpRelay(hooks) {
  const token = randomBytes(24).toString('hex');
  const browserId = randomUUID();
  const clients = new Set();
  let server = null;

  // Chromium's own id of each tab's page target (it equals the main frame's id, which Playwright relies on).
  const cdpIds = new Map(); // tabId → target id
  async function cdpId(tab) {
    if (cdpIds.has(tab.id)) return cdpIds.get(tab.id);
    const dbg = tab.webContents.debugger;
    try { if (!dbg.isAttached()) dbg.attach('1.3'); const v = await dbg.sendCommand('Target.getTargetInfo'); if (v?.targetInfo?.targetId) { cdpIds.set(tab.id, v.targetInfo.targetId); return v.targetInfo.targetId; } } catch { /* fall back to Girru's id */ }
    return tab.id;
  }
  const byTarget = targetId => hooks.tabs().find(t => t.id === targetId || cdpIds.get(t.id) === targetId);
  const targetInfo = tab => ({ targetId: cdpIds.get(tab.id) || tab.id, type: 'page', title: tab.webContents.getTitle(), url: tab.webContents.getURL(), attached: true, canAccessOpener: false, browserContextId: 'girru' });

  function client(ws) {
    const sessions = new Map(); // sessionId → { tab, child } (child = a debugger session inside the page, e.g. an iframe)
    const bySession = new Map(); // tabId → page sessionId
    const listeners = new Map(); // tabId → { message, detach }
    let autoAttach = false, discover = false;
    const send = msg => ws.send(JSON.stringify(msg));
    const event = (method, params, sessionId) => send(sessionId ? { method, params, sessionId } : { method, params });

    async function attach(tab) {
      if (bySession.has(tab.id)) return bySession.get(tab.id);
      await cdpId(tab);
      const dbg = tab.webContents.debugger;
      try { if (!dbg.isAttached()) dbg.attach('1.3'); } catch { return null; }
      const sessionId = randomUUID().replace(/-/g, '').toUpperCase();
      sessions.set(sessionId, { tab, child: null });
      bySession.set(tab.id, sessionId);
      const message = (_e, method, params, childSession) => {
        // Only the page's own frames and workers come through; anything else stays out of reach.
        if (method === 'Target.attachedToTarget') { if (!CHILD_TYPES.has(params?.targetInfo?.type)) return; if (params?.sessionId) sessions.set(params.sessionId, { tab, child: params.sessionId }); }
        if (method === 'Target.detachedFromTarget' && params?.sessionId) sessions.delete(params.sessionId);
        event(method, params, childSession || sessionId);
      };
      const detach = () => drop(tab.id, true);
      dbg.on('message', message); dbg.on('detach', detach);
      listeners.set(tab.id, { message, detach, dbg });
      return sessionId;
    }
    function drop(tabId, destroyed) {
      const sessionId = bySession.get(tabId);
      const l = listeners.get(tabId);
      if (l) { l.dbg.removeListener('message', l.message); l.dbg.removeListener('detach', l.detach); listeners.delete(tabId); }
      for (const [id, s] of sessions) if (s.tab.id === tabId) sessions.delete(id);
      bySession.delete(tabId);
      const targetId = cdpIds.get(tabId) || tabId;
      if (sessionId) event('Target.detachedFromTarget', { sessionId, targetId });
      if (destroyed && discover) event('Target.targetDestroyed', { targetId });
    }
    async function announce(tab) {
      await cdpId(tab);
      if (discover) event('Target.targetCreated', { targetInfo: { ...targetInfo(tab), attached: false } });
      if (autoAttach) { const sessionId = await attach(tab); if (sessionId) event('Target.attachedToTarget', { sessionId, targetInfo: targetInfo(tab), waitingForDebugger: false }); }
    }

    async function browserCommand(method, params) {
      switch (method) {
        case 'Browser.getVersion': return { protocolVersion: '1.3', product: hooks.product, revision: '', userAgent: hooks.userAgent, jsVersion: '' };
        case 'Browser.setDownloadBehavior': case 'Browser.grantPermissions': case 'Browser.resetPermissions': case 'Browser.setWindowBounds': return {};
        case 'Browser.getWindowForTarget': return { windowId: 1, bounds: { left: 0, top: 0, width: 1280, height: 800, windowState: 'normal' } };
        case 'Browser.close': return {}; // never closes Girru; the client simply disconnects
        case 'Target.setDiscoverTargets': discover = params?.discover === true; if (discover) for (const t of hooks.tabs()) { await cdpId(t); event('Target.targetCreated', { targetInfo: { ...targetInfo(t), attached: bySession.has(t.id) } }); } return {};
        case 'Target.setAutoAttach': autoAttach = params?.autoAttach === true; if (autoAttach) for (const t of hooks.tabs()) if (!bySession.has(t.id)) await announce(t); return {};
        case 'Target.getTargets': { const all = hooks.tabs(); for (const t of all) await cdpId(t); return { targetInfos: all.map(targetInfo) }; }
        case 'Target.getTargetInfo': { const t = byTarget(params?.targetId); return { targetInfo: t ? targetInfo(t) : { targetId: browserId, type: 'browser', title: '', url: '', attached: true, canAccessOpener: false } }; }
        case 'Target.getBrowserContexts': return { browserContextIds: [] };
        case 'Target.createTarget': { const t = await hooks.createTab(typeof params?.url === 'string' && params.url ? params.url : 'about:blank'); await announce(t); return { targetId: cdpIds.get(t.id) || t.id }; }
        case 'Target.closeTarget': { const t = byTarget(params?.targetId); if (!t) throw Error('No such target'); drop(t.id, true); hooks.closeTab(t.id); return { success: true }; }
        case 'Target.attachToTarget': { const t = byTarget(params?.targetId); if (!t) throw Error('No such target'); const sessionId = await attach(t); if (!sessionId) throw Error('The page could not be attached'); event('Target.attachedToTarget', { sessionId, targetInfo: targetInfo(t), waitingForDebugger: false }); return { sessionId }; }
        case 'Target.detachFromTarget': { const s = sessions.get(params?.sessionId); if (s && !s.child) drop(s.tab.id, false); return {}; }
        case 'Target.createBrowserContext': throw Error('Girru’s Browser has one context for this door; use the default context');
        default: throw Error(`${method} is not available in Girru’s Browser`);
      }
    }

    ws.onMessage = async text => {
      let msg;
      try { msg = JSON.parse(text); } catch { return; }
      if (!msg || typeof msg !== 'object' || !Number.isSafeInteger(msg.id) || typeof msg.method !== 'string') return;
      const reply = result => send({ id: msg.id, ...(msg.sessionId ? { sessionId: msg.sessionId } : {}), result });
      const fail = e => send({ id: msg.id, ...(msg.sessionId ? { sessionId: msg.sessionId } : {}), error: { code: -32000, message: String(e?.message || e).slice(0, 300) } });
      try {
        if (!msg.sessionId) return reply(await browserCommand(msg.method, msg.params || {}));
        const s = sessions.get(msg.sessionId);
        if (!s || !hooks.tabs().some(t => t.id === s.tab.id)) throw Error('No such session');
        if (msg.method === 'DOM.setFileInputFiles') {
          if (!(await uploadAllowed(msg.params?.files, hooks.uploadDir?.()))) throw Error('Uploads through Girru’s Browser are off, or the file is not in the upload folder (Settings › Browser)');
        } else if (!pageMethodAllowed(msg.method, msg.params)) throw Error(`${msg.method} is not available in Girru’s Browser`);
        // The owner has taken this tab over: reading is fine, anything else waits until they give it back.
        if (hooks.paused(s.tab.id) && !READ_ONLY.test(msg.method)) throw Error('The owner has taken over this tab. Wait until they give it back.');
        // Page opens go to public web addresses only (the network guard checks again for every request).
        if (msg.method === 'Page.navigate' && !(await hooks.mayLoad(String(msg.params?.url || '')))) throw Error('Only public web addresses');
        const dbg = s.tab.webContents.debugger;
        reply(await (s.child ? dbg.sendCommand(msg.method, msg.params || {}, s.child) : dbg.sendCommand(msg.method, msg.params || {})));
      } catch (e) { fail(e); }
    };
    ws.onClose = () => { for (const tabId of [...bySession.keys()]) drop(tabId, false); clients.delete(ws); };
    // A tab opened here by the page itself (window.open) is announced like one Playwright opened.
    ws.announce = announce;
    ws.forget = tabId => drop(tabId, true);
  }

  function handle(req, res) {
    const send = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); };
    if (req.headers.origin || !/^127\.0\.0\.1:\d+$/.test(req.headers.host || '')) return send(403, { error: 'Local programs only.' });
    const base = `/${token}`;
    const path = (req.url || '').split('?')[0].replace(/\/$/, '');
    if (!path.startsWith(base + '/') && path !== base) return send(404, { error: 'Not found.' });
    const rest = path.slice(base.length) || '/';
    const ws = `ws://${req.headers.host}${base}/devtools/browser/${browserId}`;
    if (rest === '/json/version') return send(200, { Browser: hooks.product, 'Protocol-Version': '1.3', 'User-Agent': hooks.userAgent, webSocketDebuggerUrl: ws });
    if (rest === '/json/list' || rest === '/json') return send(200, hooks.tabs().map(t => ({ id: t.id, type: 'page', title: t.webContents.getTitle(), url: t.webContents.getURL() })));
    return send(404, { error: 'Not found.' });
  }

  function upgrade(req, socket) {
    const refuse = () => { socket.write('HTTP/1.1 403 Forbidden\r\n\r\n'); socket.destroy(); };
    if (req.headers.origin || !/^127\.0\.0\.1:\d+$/.test(req.headers.host || '')) return refuse();
    if ((req.url || '').split('?')[0] !== `/${token}/devtools/browser/${browserId}`) return refuse();
    const key = req.headers['sec-websocket-key'];
    if (typeof key !== 'string' || !/^[A-Za-z0-9+/]{22}==$/.test(key) || String(req.headers.upgrade).toLowerCase() !== 'websocket') return refuse();
    const accept = createHash('sha1').update(key + WS_GUID).digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    socket.setNoDelay(true);
    const holder = {};
    const conn = wsConnection(socket, text => holder.onMessage?.(text), () => holder.onClose?.());
    Object.assign(holder, conn);
    clients.add(holder);
    client(holder);
  }

  return {
    get endpoint() { return server ? `http://127.0.0.1:${server.address().port}/${token}` : null; },
    async start() {
      if (server) return this.endpoint;
      server = http.createServer(handle);
      server.on('upgrade', upgrade);
      server.headersTimeout = 10000;
      await new Promise(r => server.listen(0, '127.0.0.1', r));
      return this.endpoint;
    },
    async stop() {
      if (!server) return;
      for (const c of [...clients]) c.close(1001);
      server.closeAllConnections?.();
      await new Promise(r => server.close(r));
      server = null;
    },
    tabOpened(tab) { for (const c of clients) void c.announce?.(tab); },
    tabClosed(tabId) { for (const c of clients) c.forget?.(tabId); cdpIds.delete(tabId); },
  };
}

module.exports = { createCdpRelay, wsConnection, pageMethodAllowed, uploadAllowed };
