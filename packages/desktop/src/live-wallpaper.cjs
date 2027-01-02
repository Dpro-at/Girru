'use strict';
/**
 * Live Wallpapers: one window per screen between the system's own wallpaper and the desktop icons (macOS).
 * It only shows a room of this Girru's own page, takes no mouse and no keyboard, has no bridge to the app,
 * and rests on battery. With Depth on, it gets one number: where the pointer stands across its own screen. Behind a full screen app the system hides the window and the room stops drawing by itself.
 */
const ID = /^(?=[a-z0-9-]{1,64}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The wish of the page, or null when it is not one: a wallpaper id and a small plain object. */
function wallpaperWish(value) {
  if (!value || typeof value !== 'object' || typeof value.id !== 'string' || !ID.test(value.id) || !value.options || typeof value.options !== 'object' || Array.isArray(value.options)) return null;
  const options = JSON.stringify(value.options);
  const name = typeof value.name === 'string' && value.name.length <= 80 && !/[\u0000-\u001f\u007f]/.test(value.name) ? value.name : '';
  return options.length <= 2000 ? { id: value.id, name, options: JSON.parse(options) } : null;
}

function createLiveWallpaper({ electron, platform, getOrigin, onChange = () => {} }) {
  const supported = platform === 'darwin', windows = new Map();
  let wish = null, paused = false, battery = false, origin = null, away = false, timer = null;
  const told = new Map();
  const { screen, powerMonitor, BrowserWindow } = electron;
  const state = () => ({ supported, showing: wish && windows.size ? wish.id : null, paused, battery, ...(wish?.name && windows.size ? { name: wish.name } : {}) });
  const address = () => `${origin}/live-wallpapers/${wish.id}/index.html?in${/^[a-z0-9]{1,16}$/.test(wish.options.copy ?? '') ? '=' + wish.options.copy : ''}#${encodeURIComponent(JSON.stringify({ ...wish.options, rest: paused || battery }))}`;
  const load = win => { void win.loadURL(address()).catch(() => { /* a newer address replaced it, or Girru stops */ }); };
  /** A room may be somebody else's work: its own empty session (no sign-in, nothing kept), and nothing but the rooms and the world player of this Girru can be reached, not even by leaving the page. */
  function fence(contents) {
    contents.session.webRequest.onBeforeRequest((d, done) => {
      let ok = /^(?:data|blob):/.test(d.url);
      try { const u = new URL(d.url); ok ||= u.origin === origin && /^\/(?:live-wallpapers|genvr)\//.test(u.pathname); } catch { /* not an address */ }
      done({ cancel: !ok });
    });
    contents.session.setPermissionRequestHandler((_c, _what, done) => done(false));
    contents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
  }
  function open(display) {
    const win = new BrowserWindow({
      ...display.bounds, type: 'desktop', show: false, frame: false, focusable: false, hasShadow: false, roundedCorners: false, enableLargerThanScreen: true,
      resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, backgroundColor: '#120c1d',
      webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: false, partition: 'girru-wallpaper' },
    });
    fence(win.webContents);
    win.setIgnoreMouseEvents(true);
    win.setVisibleOnAllWorkspaces(true, { skipTransformProcessType: true });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', event => event.preventDefault());
    win.webContents.setAudioMuted(true);
    win.once('ready-to-show', () => { if (!win.isDestroyed()) { win.setBounds(display.bounds); win.showInactive(); } });
    win.on('closed', () => { if (windows.get(display.id) === win) windows.delete(display.id); });
    windows.set(display.id, win);
    load(win);
  }
  /**
   * Depth: the pointer is read only while a still picture with Depth runs, on mains power, on an open screen.
   * Each window gets one rounded number from -1 (left) to 1 (right), 0 when the pointer is on another screen.
   * No clicks, no keys; nothing is kept. A hidden picture is asked once a second whether it shows again.
   */
  const deep = () => !!wish && wish.options.view === 'still' && wish.options.depth === 'pointer' && !paused && !battery && !away && windows.size > 0;
  function follow() {
    if (!deep()) { clearTimeout(timer); timer = null; return; }
    timer ??= setTimeout(look, 40);
  }
  async function look() {
    const shown = [...windows].filter(([id]) => told.get(id)?.seen !== false).length, at = shown ? screen.getCursorScreenPoint() : null;
    await Promise.all([...windows].map(async ([id, win]) => {
      if (win.isDestroyed() || win.webContents.isLoading()) { told.delete(id); return; }
      const b = win.getBounds(), here = at && at.x >= b.x && at.x < b.x + b.width && at.y >= b.y && at.y < b.y + b.height;
      const value = here ? Math.round(((at.x - b.x) / b.width * 2 - 1) * 200) / 200 : 0, last = told.get(id), now = Date.now();
      if (last && last.value === value && now - last.time < 1000) return;
      const seen = await win.webContents.executeJavaScript(`window.girruPointer?.(${value})`).catch(() => undefined);
      told.set(id, { value, time: now, seen: seen !== false });
    }));
    timer = null;
    if (deep()) timer = setTimeout(look, [...told.values()].some(t => t.seen) || !told.size ? 40 : 1000);
  }
  function close() { for (const win of [...windows.values()]) if (!win.isDestroyed()) win.destroy(); windows.clear(); }
  function refresh() { for (const win of windows.values()) if (!win.isDestroyed()) load(win); follow(); onChange(state()); }
  /** A screen came, went or changed its size. A window that still fits stays as it is: the system also reports the Dock and the menu bar, and opening again would flash. */
  function screens() {
    if (!wish) return;
    const now = screen.getAllDisplays();
    for (const [id, win] of [...windows]) if (!now.some(d => d.id === id)) { windows.delete(id); if (!win.isDestroyed()) win.destroy(); }
    for (const d of now) {
      const win = windows.get(d.id);
      if (!win || win.isDestroyed()) { open(d); continue; }
      const b = win.getBounds();
      if (['x', 'y', 'width', 'height'].some(k => b[k] !== d.bounds[k])) win.setBounds(d.bounds);
    }
    follow();
    onChange(state());
  }
  function set(value) {
    const next = supported ? wallpaperWish(value) : null, now = getOrigin();
    if (!next || !now) { const had = !!wish; wish = null; paused = false; close(); told.clear(); follow(); if (had) onChange(state()); return state(); }
    const same = wish?.id === next.id && origin === now && windows.size > 0;
    wish = next; origin = now;
    if (same) refresh(); else { paused = false; close(); screens(); }
    return state();
  }
  if (supported) {
    battery = powerMonitor.isOnBatteryPower?.() === true;
    powerMonitor.on('on-battery', () => { battery = true; refresh(); });
    powerMonitor.on('on-ac', () => { battery = false; refresh(); });
    for (const [event, gone] of [['lock-screen', true], ['suspend', true], ['unlock-screen', false], ['resume', false]]) powerMonitor.on(event, () => { away = gone; follow(); });
    let settle; const later = () => { clearTimeout(settle); settle = setTimeout(screens, 600); };
    for (const e of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(e, later);
  }
  return { set, state, pause: on => { paused = on === true; refresh(); return state(); }, stop: () => set(null),
    /** Stop in the menu bar: the page hears that a person chose it, so it is saved and does not come back. */
    quit: () => { if (!wish) return state(); set(null); onChange({ ...state(), stopped: true }); return state(); } };
}
module.exports = { createLiveWallpaper, wallpaperWish };
