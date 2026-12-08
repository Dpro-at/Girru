'use strict';
const path = require('node:path');
const { desktopText } = require('./page-text.cjs');
function createSystemTray({ electron, platform, getWindow, navigate, checkUpdates }) {
  if (!['darwin', 'win32'].includes(platform)) return null;
  const image = electron.nativeImage.createFromPath(path.join(__dirname, 'pages', platform === 'darwin' ? 'trayTemplate.png' : 'tray.png')).resize({ width: platform === 'darwin' ? 18 : 24, height: platform === 'darwin' ? 18 : 24 });
  if (platform === 'darwin') image.setTemplateImage(true);
  const tray = new electron.Tray(image);
  tray.setToolTip('Girru');
  const show = () => { const win = getWindow(); if (!win || win.isDestroyed()) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); };
  const open = destination => { show(); navigate(destination); };
  tray.setContextMenu(electron.Menu.buildFromTemplate([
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
  tray.on('double-click', show);
  return tray;
}
module.exports = { createSystemTray };
