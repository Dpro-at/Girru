'use strict';
/**
 * Desktop dev mode: `npm run dev` in packages/desktop.
 *
 * Starts the Girru app from source with live reload (see src/dev-mode.cjs):
 * screen files reload in the window, backend files restart the engine, and
 * desktop files start the app again.
 *
 * It always uses a separate development profile, never the installed app's
 * data: GIRRU_PROFILE_DIR, or ~/.girru-dev-profile when it is not set.
 * GIRRU_DEV_UI_PORT picks the live UI port (default 41522).
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { RELAUNCH_CODE } = require('../src/dev-mode.cjs');

const here = path.resolve(__dirname, '..');
const profile = process.env.GIRRU_PROFILE_DIR || path.join(os.homedir(), '.girru-dev-profile');
if (!path.isAbsolute(profile)) { console.error('GIRRU_PROFILE_DIR must be an absolute path.'); process.exit(1); }
fs.mkdirSync(profile, { recursive: true, mode: 0o700 });
if (process.platform !== 'win32') fs.chmodSync(profile, 0o700);

const electron = require('electron'); // the path of the Electron binary when required from Node
const env = { ...process.env, GIRRU_DESKTOP_DEV: '1', GIRRU_PROFILE_DIR: fs.realpathSync(profile) };
delete env.ELECTRON_RUN_AS_NODE;

function run() {
  const child = spawn(electron, ['.', ...process.argv.slice(2)], { cwd: here, env, stdio: 'inherit' });
  child.on('exit', (code, signal) => {
    if (code === RELAUNCH_CODE) { console.log('[dev] desktop files changed; starting Girru again'); return run(); }
    process.exit(signal ? 1 : code ?? 0);
  });
  for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => child.kill(sig));
}

console.log(`[dev] Girru dev mode — profile ${env.GIRRU_PROFILE_DIR}`);
run();
