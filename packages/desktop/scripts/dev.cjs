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
 *
 * `npm run dev:real` (--real-copy) works on a COPY of the installed app's data
 * in ~/.girru-dev-real: copied once, again with --refresh. The installed Girru
 * must be closed while it copies. The original is never opened or changed.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { RELAUNCH_CODE, copyRealProfile, installedProfile } = require('../src/dev-mode.cjs');

const here = path.resolve(__dirname, '..');
const flags = new Set(['--real-copy', '--refresh']);
const real = process.argv.includes('--real-copy');
const args = process.argv.slice(2).filter(a => !flags.has(a));
const profile = process.env.GIRRU_PROFILE_DIR || path.join(os.homedir(), real ? '.girru-dev-real' : '.girru-dev-profile');
if (!path.isAbsolute(profile)) { console.error('GIRRU_PROFILE_DIR must be an absolute path.'); process.exit(1); }
if (real) {
  const source = installedProfile();
  try {
    const { copied } = copyRealProfile({ source, target: profile, refresh: process.argv.includes('--refresh') });
    console.log(copied ? `[dev] copied your Girru data from ${source}` : '[dev] using the copy made earlier (add --refresh to copy your data again)');
  } catch (error) { console.error(`[dev] ${error.message}`); process.exit(1); }
}
fs.mkdirSync(profile, { recursive: true, mode: 0o700 });
if (process.platform !== 'win32') fs.chmodSync(profile, 0o700);

const electron = require('electron'); // the path of the Electron binary when required from Node
const env = { ...process.env, GIRRU_DESKTOP_DEV: '1', GIRRU_PROFILE_DIR: fs.realpathSync(profile) };
delete env.ELECTRON_RUN_AS_NODE;

function run() {
  const child = spawn(electron, ['.', ...args], { cwd: here, env, stdio: 'inherit' });
  child.on('exit', (code, signal) => {
    if (code === RELAUNCH_CODE) { console.log('[dev] desktop files changed; starting Girru again'); return run(); }
    process.exit(signal ? 1 : code ?? 0);
  });
  for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => child.kill(sig));
}

console.log(`[dev] Girru dev mode${real ? ' on a copy of your data' : ''} — profile ${env.GIRRU_PROFILE_DIR}`);
run();
