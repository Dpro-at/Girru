'use strict';
/**
 * The web browsers on this computer, so a person can choose where a platform opens (Content Planner, P18–P20).
 *
 *  - macOS: the well-known browsers in the Applications folders, and whichever one opens web links now.
 *  - Windows: what the browsers themselves registered as web browsers.
 *  - Elsewhere the list is empty and the system's own browser opens the link.
 *
 * A page only ever names a browser from this list. It can never give a path, a program or an option.
 */
const fs = require('node:fs');
const path = require('node:path');
const childProcess = require('node:child_process');

const MAC = ['Safari', 'Google Chrome', 'Firefox', 'Microsoft Edge', 'Brave Browser', 'Arc', 'Opera', 'Opera GX', 'Vivaldi', 'DuckDuckGo', 'Chromium', 'Zen', 'Orion', 'Dia', 'Comet', 'ChatGPT Atlas', 'Firefox Developer Edition', 'Google Chrome Beta', 'Google Chrome Canary', 'Safari Technology Preview', 'Tor Browser'];
const KEYS = ['HKCU\\SOFTWARE\\Clients\\StartMenuInternet', 'HKLM\\SOFTWARE\\Clients\\StartMenuInternet', 'HKLM\\SOFTWARE\\WOW6432Node\\Clients\\StartMenuInternet'];

/** Name and program of each browser in what `reg query … /s` printed. The word for "default" differs by language. */
function parseRegistry(text, root) {
  const found = new Map(), start = root.replace(/^HKCU/, 'HKEY_CURRENT_USER').replace(/^HKLM/, 'HKEY_LOCAL_MACHINE').toLowerCase() + '\\';
  let id = '', part = '';
  for (const line of String(text).split(/\r?\n/)) {
    if (/^HKEY_/i.test(line)) {
      const rest = line.trim().toLowerCase().startsWith(start) ? line.trim().slice(start.length).split('\\') : [];
      id = rest[0] ?? ''; part = rest.slice(1).join('\\').toLowerCase();
      continue;
    }
    const value = /^\s+\([^)]*\)\s+REG_(?:EXPAND_)?SZ\s+(.+?)\s*$/.exec(line)?.[1];
    if (!id || !value || (part !== '' && part !== 'shell\\open\\command')) continue;
    const row = found.get(id) ?? { id, name: id, file: '' };
    if (part === '') row.name = value; else row.file = /^"([^"]+)"/.exec(value)?.[1] ?? value;
    found.set(id, row);
  }
  return [...found.values()].filter(b => /\.exe$/i.test(b.file) && !/\\iexplore\.exe$/i.test(b.file));
}

function createInstalledBrowsers({ app, nativeImage, platform = process.platform, run = childProcess, files = fs, home = '' }) {
  const isThere = file => { try { files.statSync(file); return true; } catch { return false; } };
  const real = file => { try { return files.realpathSync(file).toLowerCase(); } catch { return String(file).toLowerCase(); } };
  const ask = (file, args) => new Promise(done => run.execFile(file, args, { windowsHide: true, timeout: 5000, maxBuffer: 4 << 20 }, (error, out) => done(error ? '' : String(out))));
  const usualFile = async () => { try { return (await app.getApplicationInfoForProtocol('https://example.com')).path ?? ''; } catch { return ''; } };

  async function find() {
    const usual = await usualFile();
    let rows = [];
    if (platform === 'darwin') {
      const folders = ['/Applications', path.posix.join(home || app.getPath('home'), 'Applications')];
      rows = MAC.map(name => ({ id: name, name, file: folders.map(f => path.posix.join(f, `${name}.app`)).find(isThere) })).filter(b => b.file);
      if (/\.app\/?$/.test(usual) && !rows.some(b => real(b.file) === real(usual))) { const name = path.posix.basename(usual).replace(/\.app$/, ''); rows.push({ id: name, name, file: usual }); }
    } else if (platform === 'win32') {
      const reg = path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe');
      for (const root of KEYS) for (const b of parseRegistry(await ask(reg, ['query', root, '/s']), root)) if (isThere(b.file) && !rows.some(x => x.id === b.id || real(x.file) === real(b.file))) rows.push(b);
    }
    return rows.map(b => ({ ...b, usual: !!usual && real(b.file) === real(usual) }));
  }

  const icons = new Map();
  async function icon(file) {
    // macOS: getFileIcon gives a blank tile for a bundle; the thumbnail is the real icon, but not through a link (Safari is one).
    const read = () => platform === 'darwin' && nativeImage ? nativeImage.createThumbnailFromPath(files.realpathSync(file), { width: 64, height: 64 }) : app.getFileIcon(file, { size: 'normal' });
    if (!icons.has(file)) { try { const image = await read(); icons.set(file, image.isEmpty() ? '' : image.toDataURL({ scaleFactor: 2 })); } catch { return ''; } }
    return icons.get(file);
  }

  /** For the page: no paths. */
  const list = async () => Promise.all((await find()).map(async b => ({ id: b.id, name: b.name.slice(0, 80), usual: b.usual, icon: await icon(b.file) })));

  /** Opens a web address in one of the browsers found now. False when it is not there or the address is not a web address. */
  async function open(id, address) {
    let url; try { url = new URL(String(address)); } catch { return false; }
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.href.length > 4096) return false;
    const browser = (await find()).find(b => b.id === id);
    if (!browser) return false;
    return new Promise(done => {
      if (platform === 'darwin') { run.execFile('/usr/bin/open', ['-a', browser.file, url.href], { timeout: 15000 }, error => done(!error)); return; }
      try { const child = run.spawn(browser.file, [url.href], { detached: true, stdio: 'ignore' }); child.once('error', () => done(false)); child.once('spawn', () => { child.unref(); done(true); }); } catch { done(false); }
    });
  }
  return { list, open };
}
module.exports = { createInstalledBrowsers, parseRegistry };
