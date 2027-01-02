'use strict';
/**
 * Put the pieces the desktop app runs into packages/desktop/payload
 * (copied into the app by electron-builder as extraResources):
 *
 *   payload/node/node[.exe]  the Node runtime that runs the backend
 *   payload/backend/         compiled backend + its runtime node_modules
 *   payload/node_modules/    hoisted dependencies, copied by an explicit resource mapping
 *   payload/core-ui/         UI bridge scripts + contracts + the candidate UI build
 *
 * Local builds only: the Node runtime is the one running this script (or
 * --node), the modules are the ones already installed (--backend-modules).
 * Nothing is downloaded. Only locked runtime modules for the current
 * platform are copied; build tools stay in the development environment.
 *
 * Usage: node scripts/stage-payload.cjs [--node <path>] [--backend-modules <dir>] [--root-modules <dir>] [--core-ui-dist <dir>]
 */
const fs = require('node:fs');
const path = require('node:path');
const { productionModules, moduleFilter, compileBackend, BUILD_TOOLS, validateModules, compilerOptions, assertBridgeImports, assertExtensionRuntime, assertCompiledRuntime } = require('./payload-runtime.cjs');

const here = path.resolve(__dirname, '..');
const packages = path.resolve(here, '..');
const out = path.join(here, 'payload');

/** Backend parts the server needs at run time (no tests, no one-off maintenance scripts). */
const BACKEND_PARTS = ['extensions', 'skills', 'python-scripts', 'legal'];
/** Bridge parts: its scripts and the plain-JS contracts it requires. */
const CORE_UI_SCRIPTS = ['marketing-oauth.cjs', 'marketing-success.cjs', 'store-app-assets.cjs', 'live-wallpapers.cjs', 'application-server.cjs', 'build-artifacts.cjs', 'preview.cjs', 'memory-response.cjs', 'genvr-assets.cjs', 'genvr-look-covers.cjs', 'genvr-studio-host.cjs', 'genvr-characters.cjs', 'genvr-recordings.cjs', 'genvr-runtime-path.cjs', 'genvr-host.js', 'genvr-avatar-host.js', 'genvr-market-host.js', 'genvr-wallpaper-host.js', 'genvr-painted-room.js', 'voice-library-host.cjs', 'voice-runtime.cjs', 'voice-python.cjs', 'voice-dialects.cjs', 'chat-voice-host.cjs', 'chat-voice-worker.py', 'portable-voice-host.cjs', 'portable-voice-worker.py', 'portable-voice-models.json', 'apple-voice-models.json', 'apple-voice-models.cjs', 'voice-fit.cjs', 'voice-encode.cjs'];

function parseArgs(argv) {
  const options = { node: process.execPath, backendModules: path.join(packages, 'backend', 'node_modules'), rootModules: path.join(packages, '..', 'node_modules'), coreUiDist: path.join(packages, 'core-ui', 'dist') };
  for (let i = 0; i < argv.length; i += 2) {
    const key = { '--node': 'node', '--backend-modules': 'backendModules', '--root-modules': 'rootModules', '--core-ui-dist': 'coreUiDist' }[argv[i]];
    if (!key || argv[i + 1] === undefined) throw new Error(`Unknown or incomplete option: ${argv[i]}`);
    options[key] = path.resolve(argv[i + 1]);
  }
  return options;
}

/** I18N-01: the language files read outside the interface bundle (server and desktop pages). */
const RUNTIME_LOCALE_FILE = /^(?:meta|desktop|server(?:-[a-z0-9-]+)?)\.json$/;
function stageLocales(from, to) {
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(entry.name)) continue;
    for (const file of fs.readdirSync(path.join(from, entry.name))) {
      if (!RUNTIME_LOCALE_FILE.test(file)) continue;
      fs.mkdirSync(path.join(to, entry.name), { recursive: true });
      fs.copyFileSync(path.join(from, entry.name, file), path.join(to, entry.name, file));
    }
  }
  if (!fs.existsSync(path.join(to, 'en', 'desktop.json')) || !fs.existsSync(path.join(to, 'en', 'server.json'))) throw new Error('English language files are missing');
}

const copy = (from, to, filter) => fs.cpSync(from, to, { recursive: true, verbatimSymlinks: true, filter });
const noSecrets = src => !/(^|[\\/])\.env(\.|$)(?!example)/.test(src) && !src.split(path.sep).includes('.data');

/** A build made with --dev-quick-login carries test passwords: never put it into an app. */
function refuseDevAccounts(coreUi, buildDir) {
  const html = fs.readFileSync(path.join(buildDir, 'index.html'), 'utf8');
  if (!/<meta name="core-ui-dev-quick-login" content="disabled"\s*\/?\s*>/.test(html)) throw new Error('refusing UI without explicit disabled dev quick-login provenance');
  let accounts = [];
  try { accounts = JSON.parse(fs.readFileSync(path.join(coreUi, 'dev-accounts.local.json'), 'utf8')); } catch { return; }
  const needles = (Array.isArray(accounts) ? accounts : []).flatMap(a => [a && a.email, a && a.password]).filter(x => typeof x === 'string' && x.length >= 4);
  for (const file of fs.readdirSync(path.join(buildDir, 'assets'))) {
    const text = fs.readFileSync(path.join(buildDir, 'assets', file), 'utf8');
    if (needles.some(n => text.includes(n))) throw new Error('refusing a core-ui build with dev quick-login accounts compiled in; rebuild without --dev-quick-login');
  }
}

/** Dependencies of the backend's package.json that none of the module folders holds. */
function missingPackages(backendDir, moduleDirs) {
  const deps = Object.keys(JSON.parse(fs.readFileSync(path.join(backendDir, 'package.json'), 'utf8')).dependencies || {});
  return deps.filter(name => !moduleDirs.some(dir => fs.existsSync(path.join(dir, ...name.split('/'), 'package.json'))));
}

/** Copy the complete bridge runtime before adding its built UI. */
function stageUiBridge(coreUi, ui) {
  fs.mkdirSync(path.join(ui, 'scripts'), { recursive: true });
  fs.copyFileSync(path.join(coreUi, 'package.json'), path.join(ui, 'package.json'));
  for (const file of CORE_UI_SCRIPTS) fs.copyFileSync(path.join(coreUi, 'scripts', file), path.join(ui, 'scripts', file));
  // The source bridge's proxy becomes a standalone copy of the shared path validator.
  fs.copyFileSync(path.join(coreUi, '..', 'backend', 'src', 'config', 'genvr-runtime-path.cjs'), path.join(ui, 'scripts', 'genvr-runtime-path.cjs'));
  copy(path.join(coreUi,'scripts','voice-engine'),path.join(ui,'scripts','voice-engine'),src=>fs.statSync(src).isDirectory()||/\.(mjs|py|json|txt)$/.test(src));
  copy(path.join(coreUi, 'src'), path.join(ui, 'src'), src => fs.statSync(src).isDirectory() || /\.(c?js)$/.test(src));
}

function stage(options) {
  for (const [label, p] of [['Node runtime', options.node], ['backend node_modules', options.backendModules], ['root node_modules', options.rootModules], ['core-ui dist', options.coreUiDist]]) {
    if (!fs.existsSync(p)) throw new Error(`${label} not found: ${p}`);
  }
  const backend = path.join(packages, 'backend');
  const ts = require(require.resolve('typescript', { paths: [backend, path.join(packages, 'core-ui')] }));
  const compiler = compilerOptions(backend, ts);
  const lock = JSON.parse(fs.readFileSync(path.join(backend, 'package-lock.json'), 'utf8'));
  const allowed = productionModules(lock);
  validateModules(lock, allowed, [options.backendModules, options.rootModules]);
  assertExtensionRuntime(path.join(backend, 'extensions'), ts);
  assertExtensionRuntime(path.join(backend, 'skills'), ts);
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });

  const nodeName = process.platform === 'win32' ? 'node.exe' : 'node';
  fs.mkdirSync(path.join(out, 'node'));
  fs.copyFileSync(fs.realpathSync(options.node), path.join(out, 'node', nodeName));
  fs.chmodSync(path.join(out, 'node', nodeName), 0o755);

  // SCREEN-SWITCH-01: the Mac screen helper is built from its source here and signed with the app.
  if (process.platform === 'darwin') stageScreenHelper(backend, path.join(out, 'backend'));
  for (const part of BACKEND_PARTS) copy(path.join(backend, part), path.join(out, 'backend', part), noSecrets);
  compileBackend(path.join(backend, 'src'), path.join(out, 'backend', 'src'), ts, compiler);
  stageLocales(path.join(packages, '..', 'locales'), path.join(out, 'locales'));
  // The selected Node child shares only the closed proof codec, never native custody or credentials.
  fs.mkdirSync(path.join(out, 'identity', 'src'), { recursive: true });
  for (const shared of ['memory-native-proof.cjs', 'memory-native-owner-wire.cjs']) fs.copyFileSync(path.join(packages, 'identity', 'src', shared), path.join(out, 'identity', 'src', shared));
  assertCompiledRuntime(path.join(out, 'backend', 'src'), ts);
  const manifest = JSON.parse(fs.readFileSync(path.join(backend, 'package.json'), 'utf8'));
  // Development still uses tsx; the shipped server is JavaScript and needs no loader.
  for (const name of BUILD_TOOLS) delete manifest.dependencies?.[name];
  delete manifest.devDependencies;
  fs.writeFileSync(path.join(out, 'backend', 'package.json'), JSON.stringify(manifest, null, 2) + '\n');
  for (const [source, destination] of [[options.backendModules, path.join(out, 'backend', 'node_modules')], [options.rootModules, path.join(out, 'node_modules')]]) {
    const root = fs.realpathSync(source);
    copy(root, destination, moduleFilter(root, allowed, noSecrets));
  }
  // MACAPP-01: every package the program depends on must be in the app (the agent-connect
  // extension, which runs every chat channel, loads agent-connect-dpro at run time; a missing one fails quietly).
  const missing = missingPackages(path.join(out, 'backend'), [path.join(out, 'backend', 'node_modules'), path.join(out, 'node_modules')]);
  if (missing.length) throw new Error(`packages missing from the payload: ${missing.join(', ')}`);
  // node-pty's helper must stay executable (npm may have installed it without the bit).
  for (const helper of ['build/Release/spawn-helper', `prebuilds/${process.platform}-${process.arch}/spawn-helper`]) {
    const file = path.join(out, 'backend', 'node_modules', 'node-pty', helper);
    if (fs.existsSync(file)) fs.chmodSync(file, 0o755);
  }

  const coreUi = path.join(packages, 'core-ui');
  const ui = path.join(out, 'core-ui');
  stageUiBridge(coreUi, ui);
  assertBridgeImports(path.join(ui, 'scripts'), ts);
  assertBridgeImports(path.join(ui, 'src'), ts);
  // Only the candidate build the pointer names, nothing older.
  const pointer = JSON.parse(fs.readFileSync(path.join(options.coreUiDist, 'candidate.json'), 'utf8'));
  if (pointer.status !== 'ready' || !/^build-[a-f0-9-]{36}$/.test(pointer.buildId)) throw new Error('core-ui candidate build is not ready');
  if (pointer.entryMode !== 'live-candidate') throw new Error('core-ui candidate build is not a live build (build it with --candidate --live-entry)');
  fs.mkdirSync(path.join(ui, 'dist'));
  fs.copyFileSync(path.join(options.coreUiDist, 'candidate.json'), path.join(ui, 'dist', 'candidate.json'));
  copy(path.join(options.coreUiDist, pointer.buildId), path.join(ui, 'dist', pointer.buildId));
  // GenVR is installed through the Store; no SDK bytes go into the core payload.
  refuseDevAccounts(coreUi, path.join(ui, 'dist', pointer.buildId));
  return out;
}

if (require.main === module) {
  try {
    console.log(`Payload staged in ${stage(parseArgs(process.argv.slice(2)))}`);
  } catch (error) {
    console.error(`Stage failed: ${error.message}`);
    process.exitCode = 1;
  }
}

/** Builds native/macos/screen-helper.swift for this Mac's processor into the payload, where the backend looks for it. */
function stageScreenHelper(backend, out, run = require('node:child_process').execFileSync) {
  const target = path.join(out, 'native', 'bin', 'girru-screen-helper');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  run('swiftc', ['-O', '-swift-version', '5', '-target', `${process.arch === 'arm64' ? 'arm64' : 'x86_64'}-apple-macos12.0`, path.join(backend, 'native', 'macos', 'screen-helper.swift'), '-o', target], { stdio: 'inherit' });
  fs.chmodSync(target, 0o755);
  return target;
}
module.exports = { stageScreenHelper, stage, stageLocales, parseArgs, BACKEND_PARTS, refuseDevAccounts, missingPackages, stageUiBridge };
