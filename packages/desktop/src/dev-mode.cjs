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
  return { uiPort };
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

module.exports = { devMode, startViteServer, watchSources, DEFAULT_UI_PORT, RELAUNCH_CODE, IGNORED };
