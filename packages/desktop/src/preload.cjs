'use strict';
// Buttons of the app's own local pages (permissions / starting / failed / uninstall) only.
// Pages from a Girru server (local or remote) get nothing from here.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

if (window.location.protocol === 'file:') {
  // I18N-01: the page's words (English underneath), applied by pages/page-text.js.
  contextBridge.exposeInMainWorld('girruPageText', ipcRenderer.sendSync('girru:page-text'));
  contextBridge.exposeInMainWorld('dproDesktop', {
    enableNotifications: () => ipcRenderer.invoke('dpro:permissions-notifications'),
    notificationSettings: () => ipcRenderer.invoke('dpro:permissions-notification-settings'),
    permissionStatus: () => ipcRenderer.invoke('dpro:permissions-status'),
    fullDiskSettings: () => ipcRenderer.invoke('dpro:permissions-full-disk'),
    enableFiles: () => ipcRenderer.invoke('dpro:permissions-files'),
    enableMicrophone: () => ipcRenderer.invoke('dpro:permissions-microphone'),
    permissionsNext: () => ipcRenderer.invoke('dpro:permissions-next'),
    // SIGNIN-01: from the start page, when earlier data cannot be opened (made beside it, never over it).
    startNewWorkspace: () => ipcRenderer.invoke('dpro:failed-new-workspace'),
    onShowConnect: callback => { const listener = () => callback(); ipcRenderer.on('dpro:show-connect', listener); return () => ipcRenderer.removeListener('dpro:show-connect', listener); },
    uninstallInfo: () => ipcRenderer.invoke('dpro:uninstall-info'),
    uninstallRun: (deleteData, confirm) => ipcRenderer.invoke('dpro:uninstall-run', { deleteData: deleteData === true, confirm: String(confirm ?? '') }),
    uninstallBackup: () => ipcRenderer.invoke('dpro:uninstall-backup'),
    uninstallClose: () => ipcRenderer.invoke('dpro:uninstall-close'),
    connect: url => ipcRenderer.invoke('dpro:connect', String(url)),
    useLocal: () => ipcRenderer.invoke('dpro:use-local'),
      retry: () => ipcRenderer.invoke('dpro:retry'),
    updateFromFailed: () => ipcRenderer.invoke('dpro:failed-update'),
    restoreFromFailed: () => ipcRenderer.invoke('dpro:failed-restore'),
    otherWorkspace: () => ipcRenderer.invoke('dpro:failed-workspace'),
    openConnect: () => ipcRenderer.invoke('dpro:open-connect'),
    showLogs: () => ipcRenderer.invoke('dpro:show-log-folder'),
    onStartupStatus: callback => {
      const listener = (_event, value) => callback(value);
      ipcRenderer.on('dpro:startup-status', listener);
      return () => ipcRenderer.removeListener('dpro:startup-status', listener);
    },
  });
}

// Public application metadata and fixed navigation only; never filesystem or authentication access.
contextBridge.exposeInMainWorld('dproApp', {
  notifyDone: () => ipcRenderer.invoke('dpro:notify-done'),
  // NOTIFY-01: a side card as a system notification while Girru is in the background, and Touch ID for allowing a new computer.
  notifyCard: value => ipcRenderer.invoke('dpro:notify-card', value && typeof value === 'object' ? { title: String(value.title ?? '').slice(0, 120), body: String(value.body ?? '').slice(0, 300), security: value.security === true } : null),
  confirmTouchId: reason => ipcRenderer.invoke('dpro:confirm-touch-id', String(reason ?? '').slice(0, 80)),
  nabu: {
    review: value => ipcRenderer.invoke('dpro:nabu-review', value),
    clearReview: id => ipcRenderer.invoke('dpro:nabu-review-clear', id),
    onReviewDecision: callback => { const listener = (_event,value) => callback(value); ipcRenderer.on('dpro:nabu-review-decision',listener); return () => ipcRenderer.removeListener('dpro:nabu-review-decision',listener); },
    status: () => ipcRenderer.invoke('dpro:nabu-status'),
    showCommands: () => ipcRenderer.invoke('dpro:nabu-commands'),
    // CODE-OPEN-01: options { line?, note?, readOnly? } (sent only when given).
    open: (folder, file, top, bottom, right = 0, options) => ipcRenderer.invoke('dpro:nabu-open', options && typeof options === 'object' && Object.keys(options).length ? { folder, file: file ?? null, top, bottom, right, options } : { folder, file: file ?? null, top, bottom, right }),
    select: (mode, top, bottom, right = 0) => ipcRenderer.invoke('dpro:nabu-select', { mode, top, bottom, right }),
    layout: (top, bottom, right = 0) => ipcRenderer.send('dpro:nabu-layout', { top, bottom, right }),
    onState: callback => {
      const listener = (_event, value) => callback(value);
      ipcRenderer.on('dpro:nabu-state', listener);
      return () => ipcRenderer.removeListener('dpro:nabu-state', listener);
    },
  },
  // Where a file the person dropped here lives, so it can be linked instead of copied. Only for the page of this
  // computer's own Girru (the app checks the page); a page from another computer gets nothing and uploads a copy.
  mediaPath: file => { try { return ipcRenderer.sendSync('dpro:own-page') !== true ? '' : webUtils.getPathForFile(file); } catch { return ''; } },
  chooseMediaFiles: () => ipcRenderer.invoke('dpro:choose-media-files'),
  chooseProjectFolders: options => ipcRenderer.invoke('dpro:choose-project-folders', options),
  // VAULT-01: Touch ID for the Vault (macOS only; the app checks the page) and a sign when the computer sleeps.
  vault: {
    touchId: () => ipcRenderer.invoke('dpro:vault-touch-id'),
    saveQuickKey: key => ipcRenderer.invoke('dpro:vault-touch-id-save', String(key)),
    forgetQuickKey: () => ipcRenderer.invoke('dpro:vault-touch-id-forget'),
    unlockWithTouchId: reason => ipcRenderer.invoke('dpro:vault-touch-id-unlock', String(reason ?? '')),
    onSleep: callback => { const listener = () => callback(); ipcRenderer.on('dpro:vault-sleep', listener); return () => ipcRenderer.removeListener('dpro:vault-sleep', listener); },
  },
  // BROWSER-IN-01: where the Browser page's content area is, so its pages are placed there (no other data).
  browserLayout: value => ipcRenderer.send('dpro:browser-layout', value && typeof value === 'object' ? { x: Number(value.x), y: Number(value.y), width: Number(value.width), height: Number(value.height), visible: value.visible === true, ...(value.devtools && typeof value.devtools === 'object' ? { devtools: { x: Number(value.devtools.x), y: Number(value.devtools.y), width: Number(value.devtools.width), height: Number(value.devtools.height) } } : {}) } : { visible: false }),
  // Live Wallpapers: the room behind the windows of this computer (live-wallpaper.cjs checks every value).
  wallpaper: {
    set: value => ipcRenderer.invoke('dpro:wallpaper-set', value ?? null),
    state: () => ipcRenderer.invoke('dpro:wallpaper-state'),
    onState: callback => { const listener = (_event, value) => callback(value); ipcRenderer.on('dpro:wallpaper-state', listener); return () => ipcRenderer.removeListener('dpro:wallpaper-state', listener); },
  },
  openChatWindow: id => ipcRenderer.invoke('dpro:open-chat-window', String(id)),
  // SIGNIN-01: the owner's name for the sign-in card; Connect as a sheet; Uninstall Girru… (each checked by the app).
  workspaceOwner: () => ipcRenderer.invoke('dpro:workspace-owner'),
  openTeamCompany: seed => ipcRenderer.invoke('dpro:team-company-open', seed),
  workspaces: () => ipcRenderer.invoke('dpro:workspaces'),
  switchWorkspace: id => ipcRenderer.invoke('dpro:workspace-switch', id),
  connect: url => ipcRenderer.invoke('dpro:connect', String(url)),
  uninstall: () => ipcRenderer.invoke('dpro:open-uninstall'),
  setSetupWindow: compact => ipcRenderer.invoke('dpro:setup-window', compact === true),
  // WIN-01: the app menu (File, Edit, View, Window, Help) under the bar's ☰ button on Windows.
  openAppMenu: (x, y) => ipcRenderer.invoke('dpro:app-menu', { x: Number(x), y: Number(y) }),
  revealFolder: folder => ipcRenderer.invoke('dpro:reveal-folder', String(folder)),
  // CODE-OPEN-01: one file in Finder / Explorer (the fallback when Code is not installed).
  revealFile: file => ipcRenderer.invoke('dpro:reveal-file', String(file)),
  // The browsers on this computer (names and icons, no paths), and a web address opened in one of them.
  browsers: () => ipcRenderer.invoke('dpro:browsers'),
  openInBrowser: (id, url) => ipcRenderer.invoke('dpro:browser-open', String(id), String(url)),
  openLocalModelProvider: provider => ipcRenderer.invoke('dpro:open-local-model-provider', String(provider)),
  info: () => ipcRenderer.invoke('dpro:app-info'),
  // MACAPP-01: updates of the installed app. The page reads and asks; installing is confirmed by the app itself.
  appUpdate: {
    state: () => ipcRenderer.invoke('dpro:app-update-state'),
    check: () => ipcRenderer.invoke('dpro:app-update-check'),
    install: () => ipcRenderer.invoke('dpro:app-update-install'),
    openRelease: () => ipcRenderer.invoke('dpro:app-update-page'),
    onState: callback => {
      const listener = (_event, value) => callback(value);
      ipcRenderer.on('dpro:app-update', listener);
      return () => ipcRenderer.removeListener('dpro:app-update', listener);
    },
  },
  // REPORT-01: the last 10 minutes of the backend log and the system name, for a problem report.
  problemLog: () => ipcRenderer.invoke('dpro:problem-log'),
  onNavigate: callback => {
    const listener = (_event, destination) => { if (['home', 'settings', 'account', 'about', 'new-chat', 'agents', 'library', 'board', 'memory', 'wallpapers', 'connect', 'report'].includes(destination)) callback(destination); };
    ipcRenderer.on('dpro:navigate', listener);
    return () => ipcRenderer.removeListener('dpro:navigate', listener);
  },
});

// Reuse the signed-in shell's actual footer actions and role gates.
ipcRenderer.on('dpro:code-footer', (_event, id) => {
  const names = { chat: 'Chat', agents: 'Agents', library: 'Library', board: 'Board', memory: 'Memory', approvals: 'Approvals', store: 'Store', terminal: 'Terminal', genvr: 'GenVR', skills: 'Skills', personalities: 'Personalities', specialties: 'Specialties', settings: 'Settings' };
  if (!Object.hasOwn(names, id)) return;
  const name = names[id];
  const button = Array.from(document.querySelectorAll('.shell-footer button[aria-label]')).find(b => b.getAttribute('aria-label') === name || b.getAttribute('aria-label')?.startsWith(name + ','));
  button?.click();
});

// WIN-01: the page knows it is the window's bar (Mac or Windows), so its top bar can be dragged and leaves
// room for the window buttons. On Windows the buttons take the bar's colours, light or dark.
const desktopKind = process.platform === 'darwin' ? 'mac' : process.platform === 'win32' ? 'win' : '';
if (desktopKind) {
  const mark = () => { if (document.documentElement) document.documentElement.dataset.desktop = desktopKind; };
  mark();
  window.addEventListener('DOMContentLoaded', () => {
    mark();
    if (desktopKind !== 'win') return;
    const hex = value => { const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(value || ''); if (!m || (m[4] !== undefined && Number(m[4]) === 0)) return null; return '#' + [m[1], m[2], m[3]].map(n => Number(n).toString(16).padStart(2, '0')).join(''); };
    let last = '', queued = false;
    const send = () => {
      queued = false;
      const bar = document.querySelector('.titlebar');
      const color = hex(getComputedStyle(bar || document.body).backgroundColor) || hex(getComputedStyle(document.body).backgroundColor);
      const symbol = hex(getComputedStyle(bar || document.body).color);
      if (!color || !symbol || color + symbol === last) return;
      last = color + symbol;
      ipcRenderer.send('dpro:window-bar', { color, symbol });
    };
    const later = () => { if (!queued) { queued = true; requestAnimationFrame(send); } };
    new MutationObserver(later).observe(document.documentElement, { attributes: true, subtree: true, childList: true, attributeFilter: ['data-theme', 'class'] });
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', later);
    later();
  });
}
