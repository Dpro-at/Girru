'use strict';
/**
 * Desktop dev mode: the app from source with live reload.
 *
 *   - The UI comes from a local Vite server through the app's own server, so a saved
 *     screen file reloads in the Girru window.
 *   - A saved backend file restarts the local engine.
 *   - A saved desktop file (main process, preload, pages) relaunches the app.
 *
 * Only for the app run from source (`npm run dev` in packages/desktop). A packaged
 * app never turns it on, whatever its environment says.
 */
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const DEFAULT_UI_PORT = 41522;
/** Exit code that asks scripts/dev.cjs to start the app again after a desktop file changed. */
const RELAUNCH_CODE = 77;
const IGNORED = /(^|[\\/])(node_modules|dist|payload|\.data|\.git|test|tests)([\\/]|$)|\.(log|tmp|db|db-wal|db-shm)$/;

/** The dev mode settings, or null when it is off. */
function devMode({ packaged, env = process.env }) {
  if (packaged || env.GIRRU_DESKTOP_DEV !== '1') return null;
  const uiPort = env.GIRRU_DEV_UI_PORT === undefined ? DEFAULT_UI_PORT : Number(env.GIRRU_DEV_UI_PORT);
  if (!Number.isInteger(uiPort) || uiPort < 1024 || uiPort > 65534) throw new Error("GIRRU_DEV_UI_PORT must be a port number from 1024 to 65534");
  if (env.GIRRU_DEV_BRIDGE_PORT === undefined) return { uiPort };
  const bridgePort = Number(env.GIRRU_DEV_BRIDGE_PORT);
  if (!Number.isInteger(bridgePort) || bridgePort < 1024 || bridgePort > 65535 || bridgePort === uiPort) {
    throw new Error('GIRRU_DEV_BRIDGE_PORT must be a distinct port from 1024 to 65535');
  }
  return { uiPort, bridgePort };
}

function answers(port) {
  return new Promise(resolve => {
    const req = http.get({ host: '127.0.0.1', port, path: '/', timeout: 2000 }, res => { res.resume(); resolve(true); });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

/** Starts Vite for packages/core-ui on 127.0.0.1:<port> and waits until it answers. */
async function startViteServer({ coreUiDir, port, node = process.execPath, onLog = () => {}, timeoutMs = 60000, spawnImpl = spawn, env = process.env }) {
  if (await answers(port)) throw new Error(`Port ${port} is already in use; set GIRRU_DEV_UI_PORT to a free port.`);
  const vite = path.join(coreUiDir, 'node_modules', 'vite', 'bin', 'vite.js');
  if (!fs.existsSync(vite)) throw new Error('Vite is not installed in packages/core-ui (run npm install there).');
  const child = spawnImpl(node, [vite, '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    cwd: coreUiDir, env: { ...env, ELECTRON_RUN_AS_NODE: '1', GIRRU_DEV_UI_PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  for (const stream of [child.stdout, child.stderr]) stream?.on('data', chunk => onLog(`[vite] ${String(chunk).trimEnd()}`));
  let exited = false; child.once('exit', () => { exited = true; });
  const stop = () => { if (!exited) child.kill(); };
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (exited) throw new Error('Vite stopped while starting.');
    if (await answers(port)) return { port, stop };
    await new Promise(r => setTimeout(r, 300));
  }
  stop();
  throw new Error('Vite did not start in time.');
}

/** Calls onChange once per burst of saves under the given folders. Returns close(). */
function watchSources({ dirs, onChange, debounceMs = 400, watch = fs.watch }) {
  let timer = null, changed = new Set();
  const watchers = dirs.filter(dir => fs.existsSync(dir)).map(dir => watch(dir, { recursive: true }, (_event, name) => {
    if (!name || IGNORED.test(String(name))) return;
    changed.add(path.join(dir, String(name)));
    clearTimeout(timer);
    timer = setTimeout(() => { const files = [...changed]; changed = new Set(); onChange(files); }, debounceMs);
  }));
  return () => { clearTimeout(timer); for (const w of watchers) w.close(); };
}

/** The installed app's profile folder (settings, workspace, logs) on this system. */
function installedProfile({ platform = process.platform, env = process.env, home = require('node:os').homedir() } = {}) {
  // The path rules of the system asked for, not of the one running this (a test on Windows asks for macOS).
  const p = platform === 'win32' ? path.win32 : path.posix;
  if (env.GIRRU_REAL_PROFILE) return p.resolve(env.GIRRU_REAL_PROFILE);
  if (platform === 'darwin') return p.join(home, 'Library', 'Application Support', 'Dpro');
  if (platform === 'win32') return p.join(env.APPDATA || p.join(home, 'AppData', 'Roaming'), 'Dpro');
  return p.join(env.XDG_CONFIG_HOME || p.join(home, '.config'), 'Dpro');
}
/** Caches and locks the copy does not need; the browser rebuilds them. */
const SKIP_IN_COPY = new Set(['Cache', 'Code Cache', 'GPUCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'GraphiteDawnCache', 'GPUPersistentCache', 'Shared Dictionary', 'blob_storage', 'SingletonLock', 'SingletonSocket', 'SingletonCookie', 'lockfile', 'logs', 'workspace-discovery.json']);
/**
 * The computer's own keys and its account connection stay with the installed app (Mohamed 2026-12-14). A copied vault
 * shares one account connection whose renewal key works once, so the copy and the installed app knocked each other
 * out and Girru asked to sign in again. The copy is its own computer: it signs in by itself when it needs the account.
 */
const COMPUTER_ONLY = new Set(['device-custody', 'device-witness-metadata']);
const RUNNING_MARKS = ['SingletonLock', 'SingletonSocket', 'lockfile'];

/**
 * Dev mode on real data: copies the installed app's profile into `target` (once, or again with refresh)
 * and points the copy's saved workspace at its own copied folder, so the original is never opened or changed.
 * Returns { copied }.
 */
function copyRealProfile({ source, target, refresh = false }) {
  source = path.resolve(source); target = path.resolve(target);
  if (target === source || target.startsWith(source + path.sep) || source.startsWith(target + path.sep)) throw new Error('The copy must be in a folder of its own, outside the installed app\'s folder.');
  const ready = fs.existsSync(path.join(target, 'workspace.json'));
  if (ready && !refresh) return { copied: false };
  if (!fs.existsSync(source)) throw new Error(`The installed Girru has no data here yet: ${source}`);
  if (RUNNING_MARKS.some(name => { try { fs.lstatSync(path.join(source, name)); return true; } catch { return false; } })) throw new Error('Quit the installed Girru first, so its data is copied in one piece.');
  const saved = JSON.parse(fs.readFileSync(path.join(source, 'workspace.json'), 'utf8'));
  if (typeof saved.dir !== 'string' || !(path.resolve(saved.dir) + path.sep).startsWith(source + path.sep)) throw new Error('The installed Girru keeps its workspace outside its own folder; dev mode copies only workspaces inside it.');
  fs.rmSync(target, { recursive: true, force: true });
  fs.mkdirSync(target, { recursive: true, mode: 0o700 });
  fs.cpSync(source, target, { recursive: true, verbatimSymlinks: true, filter: from => path.dirname(from) !== source || !SKIP_IN_COPY.has(path.basename(from)) && !COMPUTER_ONLY.has(path.basename(from)) });
  const dir = path.join(target, path.relative(source, path.resolve(saved.dir)));
  fs.writeFileSync(path.join(target, 'workspace.json'), JSON.stringify({ ...saved, dir }), { mode: 0o600 });
  if (process.platform !== 'win32') fs.chmodSync(target, 0o700);
  return { copied: true };
}

module.exports = { devMode, startViteServer, watchSources, installedProfile, copyRealProfile, COMPUTER_ONLY, DEFAULT_UI_PORT, RELAUNCH_CODE, IGNORED };
