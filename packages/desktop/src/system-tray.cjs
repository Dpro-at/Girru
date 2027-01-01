'use strict';
const path = require('node:path');
const { desktopText } = require('./page-text.cjs');
function createSystemTray({ electron, platform, getWindow, navigate, checkUpdates, wallpaper = null }) {
  if (!['darwin', 'win32'].includes(platform)) return null;
  const image = electron.nativeImage.createFromPath(path.join(__dirname, 'pages', platform === 'darwin' ? 'trayTemplate.png' : 'tray.png')).resize({ width: platform === 'darwin' ? 18 : 24, height: platform === 'darwin' ? 18 : 24 });
  if (platform === 'darwin') image.setTemplateImage(true);
  const tray = new electron.Tray(image);
  tray.setToolTip('Girru');
  const show = () => { const win = getWindow(); if (!win || win.isDestroyed()) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); };
  const open = destination => { show(); navigate(destination); };
  // While a live wallpaper runs: pause it or change it from here (board L11).
  const wallpaperItems = () => {
    const now = wallpaper?.state(); if (!now?.showing) return [];
    return [
      { label: desktopText(now.paused ? 'desktop.continueWallpaper' : 'desktop.pauseWallpaper'), click: () => { wallpaper.pause(!wallpaper.state().paused); } },
      { label: desktopText('desktop.changeWallpaper'), click: () => open('wallpapers') },
      { type: 'separator' },
    ];
  };
  const refresh = () => tray.setContextMenu(electron.Menu.buildFromTemplate([
    ...wallpaperItems(),
    { label: desktopText('desktop.openGirru'), click: show },
    { label: desktopText('desktop.newChat'), click: () => open('new-chat') },
    { label: desktopText('desktop.tools'), submenu: [
      { label: desktopText('desktop.agents'), click: () => open('agents') },
      { label: desktopText('desktop.library'), click: () => open('library') },
      { label: desktopText('desktop.board'), click: () => open('board') },
      { label: desktopText('desktop.memory'), click: () => open('memory') },
    ] },
    { type: 'separator' },
    { label: desktopText('desktop.settings'), click: () => open('settings') },
    { label: desktopText('desktop.checkForUpdates'), click: () => { open('about'); void Promise.resolve().then(checkUpdates).catch(() => {}); } },
    { type: 'separator' },
    { label: desktopText('desktop.quitGirru'), click: () => electron.app.quit() },
  ]));
  refresh(); tray.refresh = refresh;
  tray.on('double-click', show);
  return tray;
}
module.exports = { createSystemTray };
