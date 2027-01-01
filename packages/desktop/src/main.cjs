'use strict';
/**
 * Girru desktop app, Electron main process (INSTALLER-05, D-INSTALL-SHELL).
 *
 * - One instance only; a second launch focuses the open window.
 * - "This computer" (default): the bundled backend + UI bridge on 127.0.0.1,
 *   random ports, per-launch token (local-runtime.cjs). First run opens the
 *   owner setup with a one-time code in the URL fragment (INSTALLER-07).
 * - "Existing Girru": the window opens another Girru's address (https, or http
 *   on this computer); nothing runs locally.
 * - Quit (menu, Cmd/Ctrl+Q, last window closed) stops the backend first.
 */
const electron = require('electron');
let desktopDeviceCustody=null;
const { app, BrowserWindow, Menu, ipcMain, session, shell, dialog } = electron;
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createLocalRuntime, restartLocalRuntime, openLog, recentLogLines } = require('./local-runtime.cjs');
const { startProblemOf, failedParams, workspaceStartReason } = require('./start-problem.cjs');
const { resolvePayload, backendArgs, checkPayload } = require('./payload.cjs');
// Desktop dev mode (source only, `npm run dev`): live UI reload, engine restart on backend saves, relaunch on desktop saves.
const devModule = require('./dev-mode.cjs');
const dev = devModule.devMode({ packaged: app.isPackaged });
/** D-ACCOUNT-ONLINE: the installed app tells the account which computer this is (a hash of the system's own ID), so one computer is one row.
 *  Dev mode and separate trial profiles send none: they are copies on the same computer and must not replace the installed app's row. */
function computerIdEnv(){if(dev||process.env.GIRRU_PROFILE_DIR||process.argv.some(a=>a.startsWith('--user-data-dir=')))return {};const {systemMachineId,machineIdHash}=require('./machine-id.cjs');const id=machineIdHash(systemMachineId());return id?{GIRRU_MACHINE_ID:id}:{};}
let devVite = null, devWatchers = [], devRelaunch = false;
const { loadSettings, saveSettings, remoteOrigin } = require('./settings.cjs');
const { installNabuEditor } = require('./nabu-editor.cjs');
const { pageText, desktopText } = require('./page-text.cjs');

const discovery = require('./data-discovery.cjs');
// Keep the existing profile before Electron derives storage from the display name.
require('./branding.cjs').configureBranding(app);
let selectedData = null;
let discovered = [];
const PAGES = path.join(__dirname, 'pages');
const PAGES_URL = `${pathToFileURL(PAGES).href}/`;
let mainWindow = null;
let uninstallWindow = null;
let runtime = null;
let log = null;
let appOrigin = null;
let quitting = false;
let stopped = false;
let nabuEditor = null;
let editorLog = null;
let browserRuntime = null;

// The profile is chosen before the single-instance lock: the lock belongs to the profile's folder,
// so a test profile never holds the installed app's lock (the installed app then quit on open).
/** A separate profile for trials and development: GIRRU_PROFILE_DIR (or --user-data-dir=) must be an absolute path; the installed app's own settings are then never opened. */
{const arg=process.argv.find(a=>a.startsWith('--user-data-dir='));const profile=process.env.GIRRU_PROFILE_DIR||(arg?arg.slice('--user-data-dir='.length):'');if(profile){if(!path.isAbsolute(profile))throw Error('GIRRU_PROFILE_DIR must be an absolute path');require('node:fs').mkdirSync(profile,{recursive:true,mode:0o700});app.setPath('userData',profile);}}
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
  app.whenReady().then(boot);
}

/** Data for "this computer": <userData>/data (DPRO_DESKTOP_DATA_DIR overrides, e.g. for tests). */
const dataDir = () => selectedData || (process.env.DPRO_DESKTOP_DATA_DIR ? path.resolve(process.env.DPRO_DESKTOP_DATA_DIR) : path.join(app.getPath('userData'), 'data'));
const settingsDir = () => app.getPath('userData');
/**
 * Working folders of local (stdio) MCP servers, e.g. GenVR's worlds. The backend refuses a folder inside
 * the data folder, and its default is inside it, so without this every local MCP server stayed "blocked".
 * One folder per workspace, beside the data (never inside it).
 */
const mcpServersDir = () => path.join(settingsDir(), 'mcp-servers', path.basename(dataDir()));
/** CODE-STORE-01: Girru's per-computer app folder; the Code app from the Girru Store is unpacked here. */
const appRuntimesDir = () => process.env.GIRRU_APP_RUNTIMES_DIR ? path.resolve(process.env.GIRRU_APP_RUNTIMES_DIR) : path.join(settingsDir(), 'app-runtimes');
const codeRuntime = () => require('./code-runtime.cjs').resolveCodeRuntime({ bundled: process.env.DPRO_NABU_ROOT || path.join(process.resourcesPath, 'nabu-runtime'), runtimesDir: appRuntimesDir() });

function hardenSession() {
  require('./meeting-screen.cjs').installMeetingScreenCapture({ electron, session: session.defaultSession, getOrigin: () => appOrigin, getWindows: () => [mainWindow, ...chatWindows].filter(Boolean) });
  // Media, clipboard writes and full screen (a GenVR place) only for this origin; screen capture also requires the trusted picker.
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) => {
    const origin = (() => { try { return new URL(details.requestingUrl || contents.getURL()).origin; } catch { return null; } })();
    const allowed = origin !== null && origin === appOrigin && (permission === 'media' || permission === 'display-capture' || permission === 'clipboard-sanitized-write' || permission === 'fullscreen');
    if (!allowed || permission !== 'media') { callback(allowed); return; }
    require('./permissions.cjs').allowMediaRequest(electron.systemPreferences, process.platform, details.mediaTypes).then(callback, () => callback(false));
  });
  session.defaultSession.setPermissionCheckHandler((_contents, permission, requestingOrigin) => requestingOrigin === appOrigin && (permission === 'media' || permission === 'display-capture' || permission === 'clipboard-sanitized-write' || permission === 'fullscreen'));
}

function openExternal(url) {
  try {
    const { protocol } = new URL(url);
    if (protocol === 'https:' || protocol === 'http:' || protocol === 'mailto:') shell.openExternal(url);
  } catch { /* not a URL */ }
}

function createMainWindow() {
  const win = createAppWindow();
  win.on('closed', () => { mainWindow = null; });
  return win;
}

// Every window shows only the app's own origin; other links open in the normal browser.
// WIN-01: one bar on Mac and Windows. Girru's own top bar is the window's bar; the system's window
// buttons sit inside it (Mac: the three dots on the left; Windows: on the right, in the bar's colours).
const BAR_HEIGHT = 40;
// The window buttons stop 1 px above the bar's bottom line, so the line runs under them too.
const BUTTONS_HEIGHT = BAR_HEIGHT - 1;
function windowFrame() {
  if (process.platform === 'darwin') return { titleBarStyle: 'hidden', trafficLightPosition: { x: 14, y: 13 } };
  // The taskbar shows Girru's icon also when run from source (a packaged app has it in the program).
  if (process.platform === 'win32') return { titleBarStyle: 'hidden', titleBarOverlay: { color: '#0F1114', symbolColor: '#D9E0E6', height: BUTTONS_HEIGHT }, icon: path.join(__dirname, '..', 'build', 'icon.ico') };
  return {};
}

// Windows has no menu row now: pressing and releasing Alt alone opens the same menu under the top-left corner.
function altOpensMenu(win) {
  if (process.platform !== 'win32') return;
  let altAlone = false;
  win.webContents.on('before-input-event', (_event, input) => {
    if (input.type === 'keyDown') altAlone = input.key === 'Alt' && !input.control && !input.shift && !input.meta && !input.isAutoRepeat;
    else if (input.type === 'keyUp' && input.key === 'Alt' && altAlone) { altAlone = false; Menu.getApplicationMenu()?.popup({ window: win, x: 8, y: BAR_HEIGHT }); }
  });
}

// The ☰ button at the left of the bar (Windows) opens the same menu as Alt.
ipcMain.handle('dpro:app-menu', (event, at) => {
  if (process.platform !== 'win32' || event.senderFrame !== event.sender.mainFrame) return null;
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || win === uninstallWindow) return null;
  const x = Number.isFinite(at?.x) ? Math.max(0, Math.min(4000, Math.round(at.x))) : 8, y = Number.isFinite(at?.y) ? Math.max(0, Math.min(4000, Math.round(at.y))) : BAR_HEIGHT;
  Menu.getApplicationMenu()?.popup({ window: win, x, y });
  return null;
});
// I18N-01: the words for Girru's own local pages (pages/page-text.js), in the computer's language
// when a reviewed translation exists. Only the app's own file pages ask; anything else gets nothing.
let pageWords = null;
ipcMain.on('girru:page-text', event => {
  let own = false;
  try { own = event.senderFrame === event.sender.mainFrame && new URL(event.senderFrame.url).protocol === 'file:' && event.senderFrame.url.startsWith(PAGES_URL); } catch { /* invalid frame */ }
  if (own && !pageWords) {
    const payload = resolvePayload({ packaged: app.isPackaged, resourcesPath: process.resourcesPath });
    pageWords = pageText(payload.localesDir, app.getPreferredSystemLanguages());
  }
  event.returnValue = own ? pageWords : null;
});
const HEX = /^#[0-9a-f]{6}$/i;
// The page tells the window its bar colours (light or dark), so the Windows buttons match the bar.
ipcMain.on('dpro:window-bar', (event, value) => {
  if (process.platform !== 'win32' || !value || typeof value !== 'object' || !HEX.test(value.color) || !HEX.test(value.symbol)) return;
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || event.senderFrame !== event.sender.mainFrame || win === uninstallWindow) return;
  try { win.setTitleBarOverlay({ color: value.color, symbolColor: value.symbol, height: BUTTONS_HEIGHT }); } catch { /* an older system without the overlay */ }
});

function createAppWindow() {
  const area = electron.screen.getPrimaryDisplay().workAreaSize;
  const win = new BrowserWindow({
    width: Math.min(1280, area.width), height: Math.min(860, area.height), minWidth: Math.min(800, area.width), minHeight: Math.min(600, area.height),
    title: 'Girru', show: false, backgroundColor: '#111111', ...windowFrame(),
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: false, spellcheck: true, preload: path.join(__dirname, 'preload.cjs') },
  });
  win.once('ready-to-show', () => win.show());
  altOpensMenu(win);
  // Links to other sites open in the normal browser; the window stays on the app.
  win.webContents.setWindowOpenHandler(({ url }) => { openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (event, url) => {
    let origin = null;
    try { origin = new URL(url).origin; } catch { /* invalid */ }
    if (url.startsWith(PAGES_URL)) return;
    if (origin !== appOrigin) { event.preventDefault(); openExternal(url); }
  });
  win.webContents.on('will-attach-webview', event => event.preventDefault());
  return win;
}

// A chat in a window of its own (⌘O), asked for by a window of the app on the app's origin.
const chatWindows = new Set();
ipcMain.handle('dpro:open-chat-window', async (event, id) => {
  const sender = BrowserWindow.fromWebContents(event.sender);
  if (!appOrigin || !sender || (sender !== mainWindow && !chatWindows.has(sender)) || event.senderFrame !== sender.webContents.mainFrame) return false;
  let origin = null;
  try { origin = new URL(event.senderFrame.url).origin; } catch { /* invalid */ }
  if (origin !== appOrigin || typeof id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{7,63}$/.test(id) || chatWindows.size >= 8) return false;
  const win = createAppWindow();
  chatWindows.add(win);
  win.on('closed', () => chatWindows.delete(win));
  await win.loadURL(`${appOrigin}/#chat=${id}`);
  return true;
});

function showPage(name, query = {}) {
  appOrigin = null;
  liveWallpaper?.stop();
  for (const win of chatWindows) win.close();
  return mainWindow.loadFile(path.join(PAGES, name), { query });
}

// Setup uses the normal app window. Keep the owner's size and allow resizing.
function setSetupWindow(_setup) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.setResizable(true);
}

function startupStatus(status) {
  if (!mainWindow || !mainWindow.webContents || !mainWindow.webContents.getURL().startsWith(pathToFileURL(path.join(PAGES, 'starting.html')).href)) return;
  mainWindow.webContents.send('dpro:startup-status', status);
}

let nativeControlEnrollment=null,nativeControlAuthority=null,nativeControlRoot=null,nativeControlLease=null;
async function startLocal() {
  await showPage('starting.html', { status: 'Checking the installation files…' });
  try {
    const payload = resolvePayload({ packaged: app.isPackaged, resourcesPath: process.resourcesPath });
    const problems = checkPayload(payload).filter(problem => !(dev && problem === 'app UI not built'));
    if (problems.length) return showPage('failed.html', { reason: problems.join(', ') });
    startupStatus('Preparing your workspace…');
    log = log || openLog(path.join(app.getPath('userData'), 'logs', 'backend.log'));
    const { createApplicationServer } = require(path.join(payload.coreUiDir, 'scripts', 'application-server.cjs'));
    // BROWSER-IN-01: the Browser's pages live inside this window (no separate browser program).
    browserRuntime = browserRuntime || require('./browser-view.cjs').installBrowserView({electron,getWindow:()=>mainWindow,getOrigin:()=>appOrigin,profileDir:process.env.DPRO_BROWSER_PROFILE || path.join(settingsDir(),'browser'),downloadsDir:path.join(app.getPath('downloads'),'Girru'),capturesDir:()=>path.join(dataDir(),'Captures')});
    desktopDeviceCustody=desktopDeviceCustody||require('./device-custody.cjs').createDeviceCustody({root:path.join(settingsDir(),'device-custody'),safeStorage:electron.safeStorage});
    const deviceBroker=require('./device-broker.cjs').createDeviceBroker({selectInstalledClient:async clientId=>{const selected=await dialog.showOpenDialog(mainWindow,{title:desktopText('desktop.configureDproGoogleSignIn'),message:desktopText('desktop.selectTheDproDesktopOauth'),properties:['openFile'],filters:[{name:'Google Desktop OAuth JSON',extensions:['json']}]});if(selected.canceled||selected.filePaths.length!==1)return null;return require('./google-client-config.cjs').readInstalledClient(selected.filePaths[0],clientId);},accountOrigin:process.env.GIRRU_ACCOUNT_ORIGIN??'https://relay.girru.net/identity/v1',custody:desktopDeviceCustody,profileDataRoot:dataDir(),managedWitnessRoot:path.join(settingsDir(),'device-witness-metadata'),confirmLeaseRecovery:async()=>{const r=await dialog.showMessageBox(mainWindow,{type:'warning',buttons:[desktopText('desktop.cancel'),desktopText('desktop.reviewStoppedProcessLease')],defaultId:0,cancelId:0,message:desktopText('desktop.recoverDeviceCustodyOnlyAfter'),detail:desktopText('desktop.theAppWillRefuseA')});return r.response===1;},openExternal:url=>shell.openExternal(url)});
    if(nativeControlAuthority&&nativeControlRoot!==dataDir()){nativeControlAuthority.close();nativeControlAuthority=null;nativeControlRoot=null;nativeControlLease=null;}
    if(!nativeControlAuthority){nativeControlAuthority=require('./memory-native-control.cjs').createNativeControlAuthority({root:dataDir(),settingsDirectory:settingsDir(),protector:electron.safeStorage,enrollment:nativeControlEnrollment,platform:process.platform,encryptNewWorkspaces:process.env.GIRRU_MEMORY_ENCRYPTION==='on'});nativeControlRoot=dataDir();}
    const nativeControl=nativeControlLease??await nativeControlAuthority.resolve();nativeControlLease=nativeControl;nativeControlEnrollment=null;
    const memoryCatalogPermission=nativeControl.kind==='new-app-owned-control'?nativeControlAuthority.catalogPermission():null;
    const memoryOwnerFactory=nativeControl.kind==='new-app-owned-control'?require('./memory-native-owner-runtime.cjs').createMemoryNativeOwnerRuntime({dialog,protector:electron.safeStorage,getWindow:()=>mainWindow,platform:process.platform,catalogPermission:memoryCatalogPermission,catalogDirectory:memoryCatalogPermission.catalogDirectory,catalogWitnessDirectory:memoryCatalogPermission.catalogWitnessDirectory,forbiddenRoots:[...new Set([dataDir(),...discovered.map(entry=>entry.dir).filter(value=>typeof value==='string'&&path.isAbsolute(value)),path.join(settingsDir(),'device-custody'),path.join(settingsDir(),'secrets-custody'),path.join(settingsDir(),'browser'),appRuntimesDir()])]}):undefined;
    const controlLaunchId=require('node:crypto').randomBytes(32).toString('base64url');
    // QSL-01: root secrets sealed with the keychain for every profile (Mohamed, 2026-12-10). An existing
    // secrets.env is moved once (sealed, read back, then wiped). No keychain (Linux basic_text): the
    // backend keeps secrets.env and says so; a profile already sealed never starts without its key.
    const secretsCustody=require('./secrets-key-custody.cjs').createSecretsKeyCustody({root:path.join(settingsDir(),'secrets-custody'),safeStorage:electron.safeStorage});
    const secretsInKeychain=true;
    runtime = createLocalRuntime({
      deviceCustody:deviceBroker,
      secretsKey:secretsInKeychain?()=>secretsCustody.getKey({create:true}):undefined,
      appUpdate:agentAppUpdate,
      memoryOwnerFactory,
      memoryControlBootstrap:async()=>{if(nativeControl.kind!=='new-app-owned-control')return {control:null,selection:{selected:false,profileId:null,mode:'none'}};if(!nativeControl.isCurrent())throw new Error('memory_control_bootstrap_unavailable');const selection=await memoryOwnerFactory.selectionState(),control=await nativeControlAuthority.bootstrap({launchId:controlLaunchId});if(!nativeControl.isCurrent())throw new Error('memory_control_bootstrap_unavailable');return {control,selection};},
      node: payload.node,
      // No short start limit: backend-process waits while the engine keeps making progress (slow first starts on Windows).
      ...(dev ? { bridgePort: dev.bridgePort ?? dev.uiPort + 1 } : {}),
      args: backendArgs(payload.backendDir),
      cwd: path.basename(dataDir()) === '.data' ? path.dirname(dataDir()) : dataDir(),
      dataDir: dataDir(),
      extraEnv: { ...(dev && process.env.GIRRU_AVATAR_SETS_DIR ? {
        GIRRU_AVATAR_SETS_DIR: path.resolve(process.env.GIRRU_AVATAR_SETS_DIR),
        ...(process.env.GIRRU_STORE_REPO === 'off' ? { GIRRU_STORE_REPO: 'off' } : {}),
      } : {}),
      // A trial copy keeps its own GenVR: without this its engine would use the installed app's Studio and worlds.
      ...(dev ? Object.fromEntries(['DPRO_GENVR_CONNECTION', 'GIRRU_GENVR_WORLDS'].filter(name => process.env[name]).map(name => [name, path.resolve(process.env[name])])) : {}),
      ...(secretsInKeychain?{GIRRU_SECRETS_CUSTODY:'desktop'}:{}), ...computerIdEnv(), MCP_SERVERS_DIR: mcpServersDir(), DPRO_BROWSER_CONNECTION_FILE:browserRuntime.connectionFile, AGENT_TERMINAL: 'true', DPRO_SUBSCRIPTION_CHAT: '1', GIRRU_APP_RUNTIMES_DIR: appRuntimesDir(), GIRRU_CODE_RUNTIME_BUNDLED: codeRuntime()?.source === 'bundled' ? '1' : '0', ...(path.basename(dataDir()) === '.data' ? { AGENT_PLAYER_DATA_DIR: undefined } : {}), ...(app.isPackaged ? {} : { GIRRU_SOURCE_RUN: '1' }) },
      createBridge: ({ upstreamPort, launchToken }) => createApplicationServer({ devUiPort: dev ? dev.uiPort : null, packageRoot: payload.coreUiDir, genvrRuntimesDir:appRuntimesDir(), storeAppsDataDir:dataDir(), channel: 'candidate', upstreamPort, launchToken, browserController:browserRuntime }),
      onLog: line => log.write(line),
      onBackendExit: ({ code, signal }) => {
        // Restore and Store runtime changes rebuild both the engine and its UI bridge.
        if (code === 75 && !quitting) { const previous=runtime;runtime=null;log.write('local runtime restarting');void restartLocalRuntime(previous,startLocal,()=>quitting).catch(()=>{if(!quitting)void showPage('failed.html',{reason:desktopText('desktop.girruCouldNotRestartSafely')});});return; }
        log.write(`backend stopped unexpectedly (${signal || code})`);
        if (!quitting && mainWindow) showPage('failed.html', { reason: desktopText('desktop.theGirruEngineStoppedUnexpectedly') });
        runtime = null;
      },
    });
    if (dev && !devVite) { startupStatus('Starting the live UI server…'); devVite = await devModule.startViteServer({ coreUiDir: payload.coreUiDir, port: dev.uiPort, node: payload.node, onLog: line => log.write(line) }); }
    startupStatus('Starting the local engine…');
    const slowStart = setTimeout(() => startupStatus('The first start on this computer can take a few minutes…'), 20_000);
    let started;
    try { started = await runtime.start(); } finally { clearTimeout(slowStart); }
    appOrigin = started.origin;
    startupStatus('Opening your workspace…');
    await mainWindow.loadURL(started.url);
    keepSetupCode();
    updater?.startedFine(); // STORE-MAP-01 P3: this version works, the one it replaced can go
    if (dev && !devWatchers.length) watchForDevChanges(payload);
  } catch (error) {
    runtime = null;
    log?.write(`start failed: ${error.message}`);
    for (const line of error.logTail || []) log?.write(`  ${line}`);
    // STORE-MAP-01 P3: an update step that failed, or data from a newer Girru, gets its own page.
    const problem = startProblemOf(error.logTail || []);
    const earlier = problem?.kind === 'migration_failed' ? updater?.previous() : null;
    await showPage('failed.html', problem ? { ...failedParams(problem), ...(earlier ? { previous: earlier.version } : {}) } : { reason: error.message });
  }
}

// The window drops the one-time setup code from its address once read, so a reload (or a dev live
// reload) would ask the owner to paste a code. Until the owner exists, hand the reloaded page a fresh one.
// Local engine only: a server opened with Connect gets its code from that server.
const setupCodeKept = new WeakSet();
function keepSetupCode() {
  const contents = mainWindow?.webContents;
  if (!contents || setupCodeKept.has(contents)) return;
  setupCodeKept.add(contents);
  contents.on('did-navigate', (_event, url) => {
    if (!runtime || !appOrigin || url !== `${appOrigin}/`) return;
    const code = require('./setup-code.cjs').issueSetupCode(dataDir());
    if (code && !contents.isDestroyed()) void contents.loadURL(`${appOrigin}/#setup=${code}`);
  });
}

async function startRemote(origin) {
  appOrigin = origin;
  try { await mainWindow.loadURL(`${origin}/`); }
  catch { await showPage('failed.html', { reason: desktopText('desktop.couldNotOpen', { origin: String(origin) }), remote: '1' }); }
}

async function stopLocal() {
  const current = runtime;
  runtime = null;
  if (current) await current.stop();
  await browserRuntime?.close();
}

// A failure while choosing or preparing the workspace shows the failed page instead of leaving the start page waiting.
/** Dev mode: a saved backend file restarts the engine; a saved desktop file relaunches the app. UI files reload through Vite. */
function watchForDevChanges(payload) {
  devWatchers.push(devModule.watchSources({ dirs: [path.join(payload.backendDir, 'src')], onChange: files => {
    if (quitting || !runtime) return;
    log?.write(`dev: ${files.length} backend file(s) changed; restarting the engine`);
    const previous = runtime; runtime = null;
    void restartLocalRuntime(previous, startLocal, () => quitting).catch(error => log?.write(`dev restart failed: ${error.message}`));
  } }));
  // The app's UI server (core-ui/scripts) runs inside this process too, so its changes also relaunch.
  devWatchers.push(devModule.watchSources({ dirs: [__dirname, path.join(payload.coreUiDir, 'scripts')], onChange: () => {
    if (quitting) return;
    log?.write('dev: desktop files changed; relaunching');
    devRelaunch = true; app.quit();
  } }));
}
async function applyMode() {
  try { return await chooseMode(); }
  catch (error) {
    log = log || openLog(path.join(app.getPath('userData'), 'logs', 'backend.log'));
    log.write(`workspace start failed: ${String(error?.message || error).slice(0, 200)}`);
    return showPage('failed.html', { reason: workspaceStartReason(error) });
  }
}
async function chooseMode() {
  const settings = loadSettings(settingsDir());
  if (settings.mode === 'remote' && settings.remoteUrl) {
    await stopLocal();
    return startRemote(settings.remoteUrl);
  }
  if (!runtime) {
    if (!selectedData) {
      await showPage('starting.html', { status: 'Looking for an existing workspace…' });
      await scanData();
      let decision = discovery.decide(discovered, readSelection());
      try { const saved = JSON.parse(fs.readFileSync(path.join(settingsDir(), 'workspace.json'), 'utf8')); if (saved.newWorkspace === true && saved.dir.startsWith(path.join(settingsDir(), 'workspaces') + path.sep) && discovered.find(r => r.dir === saved.dir)?.state === 'unconfigured') decision = { kind: 'existing', dir: saved.dir }; } catch { /* no confirmed new workspace */ }
      if (decision.kind === 'new') {const allocated=require('./memory-native-control.cjs').allocateNativeControlWorkspace(settingsDir());selectedData=allocated.root;nativeControlEnrollment=allocated.proof;}
      else if (decision.kind === 'existing') selectedData = decision.dir;
      else return showPage('failed.html', { kind: decision.kind === 'unreadable' ? 'unreadable_data' : 'missing_workspace' });
      if (!readSelection()) {
        const file = path.join(settingsDir(), 'workspace.json');
        fs.writeFileSync(file + '.tmp', JSON.stringify({ dir: selectedData }), { mode: 0o600 }); fs.renameSync(file + '.tmp', file);
      }
    }
    return startLocal();
  }
}

function readSelection() { return require('./workspace-selection.cjs').readSelection(settingsDir()); }
async function scanData(extra) {
  const payload = resolvePayload({ packaged: app.isPackaged, resourcesPath: process.resourcesPath });
  const dirs = discovery.candidates({ defaultDir: path.join(settingsDir(), 'data'), home: app.getPath('home'), cwd: process.cwd(), backendDir: payload.backendDir, savedDir: readSelection(), workspaceRoot: path.join(settingsDir(), 'workspaces'), explicitDir: process.env.DPRO_DESKTOP_DATA_DIR, isolated: !!process.env.GIRRU_PROFILE_DIR || process.argv.some(a => a.startsWith('--user-data-dir=')) });
  if (extra && !dirs.includes(extra)) dirs.push(extra);
  discovered = await discovery.discover(payload.node, payload.backendDir, dirs, extra ? null : readSelection());
  fs.writeFileSync(path.join(settingsDir(), 'workspace-discovery.json'), JSON.stringify(discovered), { mode: 0o600 });
  if (Menu.getApplicationMenu()) buildMenu();
  return discovered;
}
const folderPicker = require('./folder-picker.cjs').createFolderPicker({ dialog, app });
// Only the active local workspace can open this user-driven folder chooser.
ipcMain.handle('dpro:choose-project-folders', async (event, options) => {
  if(options!==undefined&&(!options||typeof options!=='object'||Array.isArray(options)||Object.keys(options).join(',')!=='multiple'||typeof options.multiple!=='boolean'))return [];
  if (!runtime || !mainWindow || event.sender !== mainWindow.webContents || event.senderFrame !== mainWindow.webContents.mainFrame) return [];
  let origin;try {origin=new URL(event.senderFrame.url).origin;}catch{return [];}
  if (origin !== appOrigin || !appOrigin.startsWith('http://127.0.0.1:')) return [];
  return folderPicker.choose(mainWindow, { multiple: options?.multiple !== false });
});
// Content Planner: the person picks the pictures or films of a post in the system chooser.
ipcMain.handle('dpro:choose-media-files', event => fromVaultPage(event) ? folderPicker.chooseMedia(mainWindow) : []);
// VAULT-01: Touch ID for the Vault (macOS) and locking it when the computer sleeps or locks.
let vaultQuickNow = null;
const vaultQuick = () => (vaultQuickNow ??= require('./vault-quick.cjs').createVaultQuick({ root: path.join(settingsDir(), 'vault-quick'), safeStorage: electron.safeStorage, systemPreferences: electron.systemPreferences }));
function fromVaultPage(event) {
  if (!runtime || !appOrigin || !mainWindow || event.sender !== mainWindow.webContents || event.senderFrame !== mainWindow.webContents.mainFrame) return false;
  try { return appOrigin.startsWith('http://127.0.0.1:') && new URL(event.senderFrame.url).origin === appOrigin; } catch { return false; }
}
// A page of a Girru on another computer never learns where a file lives here.
ipcMain.on('dpro:own-page', event => { event.returnValue = fromVaultPage(event); });
ipcMain.handle('dpro:vault-touch-id', event => fromVaultPage(event) ? { available: vaultQuick().available(), saved: vaultQuick().has() } : { available: false, saved: false });
ipcMain.handle('dpro:vault-touch-id-save', (event, key) => fromVaultPage(event) ? vaultQuick().save(key) : false);
ipcMain.handle('dpro:vault-touch-id-forget', event => fromVaultPage(event) ? vaultQuick().forget() : false);
ipcMain.handle('dpro:vault-touch-id-unlock', (event, reason) => fromVaultPage(event) ? vaultQuick().unlock(reason) : null);
app.whenReady().then(() => {
  const sleep = () => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('dpro:vault-sleep'); };
  electron.powerMonitor.on('suspend', sleep);
  electron.powerMonitor.on('lock-screen', sleep);
});
const notificationControl = require('./desktop-notifications.cjs').createDesktopNotifications({
  Notification: electron.Notification,
  optedIn: (() => { try { return JSON.parse(fs.readFileSync(path.join(settingsDir(), 'desktop-notifications.json'), 'utf8')).requested === true; } catch { return false; } })(),
  saveOptIn: () => fs.writeFileSync(path.join(settingsDir(), 'desktop-notifications.json'), '{"requested":true}\n', { mode: 0o600 }),
});
// NOTIFY-01: a side card while the window is in the background; clicking it brings Girru forward.
ipcMain.handle('dpro:notify-card', (event, value) => {
  if (!fromVaultPage(event) || mainWindow.isFocused() || !value || typeof value !== 'object') return false;
  return notificationControl.card(value.title, value.body, value.security === true, () => { if (mainWindow && !mainWindow.isDestroyed()) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.show(); mainWindow.focus(); } });
});
// NOTIFY-01 (D8): Touch ID before a new computer joins (macOS). Without Touch ID the number pick alone decides.
ipcMain.handle('dpro:confirm-touch-id', async (event, reason) => {
  if (!fromVaultPage(event)) return { available: false, ok: false };
  let available = false;
  try { available = process.platform === 'darwin' && !!electron.systemPreferences?.canPromptTouchID?.(); } catch { available = false; }
  if (!available) return { available: false, ok: false };
  try { await electron.systemPreferences.promptTouchID(typeof reason === 'string' && reason.length > 0 && reason.length <= 80 ? reason : 'allow a new computer'); return { available: true, ok: true }; }
  catch { return { available: true, ok: false }; }
});
ipcMain.handle('dpro:notify-done', event => {
  if (!runtime || !appOrigin || !mainWindow || event.sender !== mainWindow.webContents || event.senderFrame !== mainWindow.webContents.mainFrame || mainWindow.isFocused()) return false;
  try { if (!appOrigin.startsWith('http://127.0.0.1:') || new URL(event.senderFrame.url).origin !== appOrigin) return false; } catch { return false; }
  return notificationControl.done();
});
// Native permission controls are available only on the bundled first-launch page.
const { permissionStatus, requestMicrophone, createFilePermissions, requestFullDiskRegistration } = require('./permissions.cjs');
const filePermissions = createFilePermissions({ getPath: name => app.getPath(name), fs, platform: process.platform });
async function devicePermissionStatus() { return { ...permissionStatus(electron.systemPreferences, process.platform), ...await filePermissions.check(), ...notificationControl.view() }; }
function fromPermissions(event) {
  return !!mainWindow && event.sender === mainWindow.webContents && event.senderFrame === mainWindow.webContents.mainFrame && event.senderFrame.url === pathToFileURL(path.join(PAGES, 'permissions.html')).href;
}
ipcMain.handle('dpro:permissions-status', event => fromPermissions(event) ? devicePermissionStatus() : null);
ipcMain.handle('dpro:permissions-microphone', async event => { if (!fromPermissions(event)) return null; await requestMicrophone(electron.systemPreferences, shell, process.platform); return devicePermissionStatus(); });
ipcMain.handle('dpro:permissions-files', async event => {
  if (!fromPermissions(event)) return null;
  if (filePermissions.view().folders.some(folder => folder.status === 'denied')) await shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_FilesAndFolders');
  await filePermissions.request();
  return devicePermissionStatus();
});
ipcMain.handle('dpro:permissions-notifications', event => fromPermissions(event) ? notificationControl.test() : null);
ipcMain.handle('dpro:permissions-notification-settings', event => {
  if (!fromPermissions(event)) return false;
  void shell.openExternal(process.platform === 'win32' ? 'ms-settings:notifications' : 'x-apple.systempreferences:com.apple.preference.notifications');
  return true;
});
ipcMain.handle('dpro:permissions-full-disk', async event => {
  if (!fromPermissions(event) || process.platform !== 'darwin') return null;
  const result = await requestFullDiskRegistration({ fs, home: app.getPath('home'), path, platform: process.platform });
  await shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles');
  return result;
});
ipcMain.handle('dpro:permissions-next', async event => {
  if (!fromPermissions(event) || !(await devicePermissionStatus()).files) return false;
  fs.writeFileSync(path.join(settingsDir(), 'permissions-reviewed-v3.json'), '{"reviewed":true}\n', { mode: 0o600 });
  await applyMode();
  return true;
});
const fromFailed = event => mainWindow && event.sender === mainWindow.webContents && mainWindow.webContents.getURL().split('?')[0] === pathToFileURL(path.join(PAGES, 'failed.html')).href;
ipcMain.handle('dpro:show-log-folder', event => {
  if (!fromFailed(event)) return false;
  void shell.openPath(path.join(app.getPath('userData'), 'logs'));
  return true;
});
ipcMain.handle('dpro:setup-window', (event, compact) => {
  if (!mainWindow || event.sender !== mainWindow.webContents || event.senderFrame !== mainWindow.webContents.mainFrame) return false;
  let origin = null;
  try { origin = new URL(event.senderFrame.url).origin; } catch { /* invalid frame */ }
  if (!appOrigin || !appOrigin.startsWith('http://127.0.0.1:') || origin !== appOrigin || typeof compact !== 'boolean') return false;
  setSetupWindow(compact);
  return true;
});
// SIGNIN-01: the sign-in card shows whose workspace this is (the owner's name only), on this computer's own app page.
ipcMain.handle('dpro:workspace-owner', event => {
  if (!fromAppPage(event) || !appOrigin.startsWith('http://127.0.0.1:')) return null;
  const row = discovered.find(r => r.dir === dataDir() && r.state === 'existing');
  return typeof row?.ownerName === 'string' && row.ownerName.trim() ? { name: row.ownerName.trim().slice(0, 100) } : null;
});
// A project's folder in Finder / Explorer (right-click › Show in Finder), asked for by a window of the app.
ipcMain.handle('dpro:reveal-folder', async (event, folder) => {
  const sender = BrowserWindow.fromWebContents(event.sender);
  if (!appOrigin || !sender || (sender !== mainWindow && !chatWindows.has(sender)) || event.senderFrame !== sender.webContents.mainFrame) return false;
  let origin = null;
  try { origin = new URL(event.senderFrame.url).origin; } catch { /* invalid */ }
  if (origin !== appOrigin || typeof folder !== 'string' || folder.length > 4096 || !path.isAbsolute(folder) || /[\x00-\x1f]/.test(folder)) return false;
  try { if (!fs.statSync(folder).isDirectory()) return false; } catch { return false; }
  shell.showItemInFolder(path.join(folder, '.'));
  return true;
});
// CODE-OPEN-01: one file in Finder / Explorer. The page checked it with the backend (inside a project or the data
// folder); here again: an absolute path to a regular file whose real path is the path itself (no links).
ipcMain.handle('dpro:reveal-file', async (event, file) => {
  const sender = BrowserWindow.fromWebContents(event.sender);
  if (!appOrigin || !sender || (sender !== mainWindow && !chatWindows.has(sender)) || event.senderFrame !== sender.webContents.mainFrame) return false;
  let origin = null;
  try { origin = new URL(event.senderFrame.url).origin; } catch { /* invalid */ }
  if (origin !== appOrigin || typeof file !== 'string' || file.length > 4096 || !path.isAbsolute(file) || /[\x00-\x1f]/.test(file)) return false;
  try { if (fs.realpathSync.native(file) !== path.resolve(file) || !fs.lstatSync(file).isFile()) return false; } catch { return false; }
  shell.showItemInFolder(file);
  return true;
});
// SIGNIN-01: earlier data that cannot be opened (or a saved workspace that is gone) is explained on the start page;
// a new workspace is made beside it, never over it, and only when the person asks for it there.
ipcMain.handle('dpro:failed-new-workspace', async event => {
  if (!fromFailed(event) || runtime) return { ok: false };
  const allocated=require('./memory-native-control.cjs').allocateNativeControlWorkspace(settingsDir());selectedData=allocated.root;nativeControlEnrollment=allocated.proof;
  fs.writeFileSync(path.join(settingsDir(), 'workspace.json'), JSON.stringify({ dir: selectedData, newWorkspace: true }), { mode: 0o600 });
  await startLocal(); return { ok: true };
});

// SIGNIN-01 (D5): "Connect to an existing Girru" is a sheet in the main window, not a small window of its own.
// The Girru page shows it (File menu); before the engine runs, the start page shows the same form.
function openConnect() {
  if (!mainWindow) return;
  if (appOrigin && appOrigin.startsWith('http://127.0.0.1:')) navigate('connect');
  else if (appOrigin) void dialog.showMessageBox(mainWindow, { type: 'info', message: desktopText('desktop.useGirruOnThisComputer'), detail: desktopText('desktop.fileUseGirruOnThis') });
  else if (mainWindow.webContents.getURL().split('?')[0] === pathToFileURL(path.join(PAGES, 'failed.html')).href) mainWindow.webContents.send('dpro:show-connect');
}

// Only this computer's own Girru page or the app's start page may ask; a page from another Girru never may.
const fromLocalAppPage = event => fromAppPage(event) && appOrigin.startsWith('http://127.0.0.1:');
// CONTENT-PLANNER-BROWSER-01: the browsers on this computer, and a web address opened in the chosen one.
let installedBrowsers = null;
const browsersHere = () => (installedBrowsers ??= require('./installed-browsers.cjs').createInstalledBrowsers({ app, nativeImage: require('electron').nativeImage }));
ipcMain.handle('dpro:browsers', event => fromLocalAppPage(event) ? browsersHere().list() : []);
ipcMain.handle('dpro:browser-open', (event, id, url) => fromLocalAppPage(event) ? browsersHere().open(id, url) : false);
// END CONTENT-PLANNER-BROWSER-01
const fromConnectForm = event => fromLocalAppPage(event) || fromFailed(event);

ipcMain.handle('dpro:connect', async (event, input) => {
  if (!fromConnectForm(event)) return { ok: false };
  const origin = remoteOrigin(input);
  if (!origin) return { ok: false, error: 'Use an https:// address, or http:// on this computer (127.0.0.1 or localhost).' };
  // The switch is confirmed in a native dialog that names the address, so a page cannot do it on its own.
  if (fromAppPage(event)) {
    const answer = await dialog.showMessageBox(mainWindow, { type: 'question', message: desktopText('desktop.connectTo', { origin: String(origin) }), detail: desktopText('desktop.thisClosesYourSessionOn'), buttons: [desktopText('desktop.cancel'), desktopText('desktop.connectButton')], defaultId: 0, cancelId: 0 });
    if (answer.response !== 1) return { ok: false, error: 'Not connected.' };
  }
  try { await require('./connection-check.cjs').checkConnection(origin); } catch (error) { return { ok: false, error: error.message }; }
  saveSettings(settingsDir(), { mode: 'remote', remoteUrl: origin });
  await applyMode();
  return { ok: true };
});

ipcMain.handle('dpro:use-local', async event => {
  if (!fromFailed(event)) return { ok: false };
  const settings = loadSettings(settingsDir());
  saveSettings(settingsDir(), { mode: 'local', remoteUrl: settings.remoteUrl });
  await applyMode();
  return { ok: true };
});

ipcMain.handle('dpro:retry', async event => {
  if (!(mainWindow && event.sender === mainWindow.webContents && !appOrigin)) return { ok: false };
  await applyMode();
  return { ok: true };
});

// STORE-MAP-01 P3 (FD4b): from the start page of a workspace a newer Girru wrote.
ipcMain.handle('dpro:failed-update', async event => {
  if (!fromFailed(event)) return { ok: false };
  const view = updater ? await updater.check().catch(() => null) : null;
  await shell.openExternal(view?.update?.page || 'https://github.com/Dpro-at/Girru/releases');
  return { ok: true };
});
// STORE-MAP-01 P3 (FD4a): restore the backup from before the update and open the version that made it.
ipcMain.handle('dpro:failed-restore', async event => {
  if (!fromFailed(event) || !updater?.previous()) return { ok: false };
  await showPage('starting.html', { status: 'Putting your data back…' });
  try { await stopLocal(); updater.restorePrevious(dataDir()); return { ok: true }; }
  catch (error) { log?.write(`restore failed: ${error.message}`); await showPage('failed.html', { reason: desktopText('desktop.theEarlierVersionCouldNot', { message: String(error.message) }) }); return { ok: false }; }
});
ipcMain.handle('dpro:failed-workspace', async event => {
  if (!fromFailed(event)) return { ok: false };
  await chooseWorkspace();
  return { ok: true };
});

ipcMain.handle('dpro:open-connect', event => {
  if (!fromFailed(event)) return { ok: false };
  openConnect();
  return { ok: true };
});

function navigate(destination) {
  if (mainWindow && appOrigin) mainWindow.webContents.send('dpro:navigate', destination);
}
// REPORT-01: the last 10 minutes of the backend log for a problem report (the window cleans and shows it before anything is sent).
ipcMain.handle('dpro:problem-log', event => {
  if (!fromAppPage(event)) return null;
  return { lines: recentLogLines(path.join(app.getPath('userData'), 'logs', 'backend.log')), system: `${{ darwin: 'macOS', win32: 'Windows', linux: 'Linux' }[process.platform] ?? process.platform} ${require('node:os').release()} (${process.arch})` };
});
ipcMain.handle('dpro:app-info', event => {
  if (!mainWindow || event.sender !== mainWindow.webContents || !appOrigin) return null;
  return { version: app.getVersion(), connection: loadSettings(settingsDir()).mode, memoryEncrypted: nativeControlLease ? nativeControlLease.kind === 'new-app-owned-control' : null };
});
// MACAPP-01: updates of the installed app (Settings › About and updates). Only the main
// window's own Girru page may ask; installing backs up first and replaces the app.
let updater = null;
let installerAfterQuit = null;
// WIN-UPD-01: after Girru has closed, the checked installer runs silently into the same place and opens Girru again.
app.on('will-quit', () => {
  if (!installerAfterQuit || process.platform !== 'win32') return;
  try { require('node:child_process').spawn(installerAfterQuit, ['/S', '--updated', '--force-run'], { detached: true, stdio: 'ignore', windowsHide: true }).unref(); }
  catch (error) { log?.write(`The update installer did not start: ${error.message}`); }
});
let systemTray = null;
const fromAppPage = event => !!mainWindow && !!appOrigin && event.sender === mainWindow.webContents && event.senderFrame === mainWindow.webContents.mainFrame;
// Live Wallpapers: only the main window's own Girru page chooses what runs behind the windows.
let liveWallpaper = null;
ipcMain.handle('dpro:wallpaper-set', (event, value) => fromAppPage(event) && liveWallpaper ? liveWallpaper.set(value) : null);
ipcMain.handle('dpro:wallpaper-state', event => fromAppPage(event) && liveWallpaper ? liveWallpaper.state() : null);
ipcMain.handle('dpro:open-local-model-provider', async (event, provider) => {
  if(!fromAppPage(event)||!['ollama','lmstudio'].includes(provider))return false;
  const home=app.getPath('home'),candidates=process.platform==='darwin'
    ? provider==='ollama'?['/Applications/Ollama.app',path.join(home,'Applications','Ollama.app')]:['/Applications/LM Studio.app',path.join(home,'Applications','LM Studio.app')]
    : process.platform==='win32'
      ? provider==='ollama'?[path.join(home,'AppData','Local','Programs','Ollama','ollama app.exe')]:[path.join(home,'AppData','Local','Programs','LM Studio','LM Studio.exe')]
      : [];
  for(const candidate of candidates)if(fs.existsSync(candidate)){const error=await shell.openPath(candidate);if(!error)return true;}
  await shell.openExternal(provider==='ollama'?'https://ollama.com/download':'https://lmstudio.ai/download');
  return false;
});
function startUpdater() {
  if (!app.isPackaged || updater) return;
  // QSL-01 Q8: the update signature (ML-DSA-65) is checked by the bundled Node; Electron's crypto has no ML-DSA.
  const updatePayload = resolvePayload({ packaged: app.isPackaged, resourcesPath: process.resourcesPath });
  updater = require('./app-update.cjs').createUpdater({
    currentVersion: app.getVersion(), settingsDir: settingsDir(),
    verifyUpdate: request => require('./update-signature.cjs').checkWithNode(updatePayload.node, request),
    backUp: () => runtime ? runtime.backUp() : Promise.resolve({ ok: false, error: 'Girru is not running here' }),
    relaunch: () => { app.relaunch(); app.quit(); },
    // WIN-UPD-01: Girru closes as usual (its engine stops, keys are put away), then the installer runs.
    runInstaller: file => { installerAfterQuit = file; app.quit(); },
  });
  updater.cleanOld();
  updater.onChange(view => { if (mainWindow && appOrigin) mainWindow.webContents.send('dpro:app-update', view); });
  const daily = () => { void updater.checkIfDue(); };
  setTimeout(daily, 60_000).unref?.();
  setInterval(daily, 3_600_000).unref?.();
}
/**
 * APP-UPDATE-CHAT-01: what an agent may ask about Girru's own update. "check" reads the newest release and its notes;
 * "install" runs only after the owner allowed this exact request in the chat (the engine checks that before asking),
 * and starts the same backup → checksum → install → reopen as the Update button.
 */
async function agentAppUpdate(operation, version = null) {
  if (!updater) throw new Error('update_unavailable');
  if (operation === 'check') {
    const v = await updater.check();
    return { current: v.version, error: v.error || null, update: v.update ? { version: v.update.version, publishedAt: v.update.publishedAt, notes: v.update.notes, canInstall: v.update.canInstall } : null };
  }
  if (operation === 'install') {
    const v = updater.view();
    if (!v.update) throw new Error('update_none');
    if (!v.update.canInstall) throw new Error('update_manual');
    if (v.busy) throw new Error('update_busy');
    if (v.update.version !== version) throw new Error('update_changed');
    setTimeout(() => { void updater.install(); }, 1500).unref?.(); // let the agent's answer reach the chat first
    return { started: true, version: v.update.version };
  }
  throw new Error('update_failed');
}
ipcMain.handle('dpro:app-update-state', event => fromAppPage(event) && updater ? updater.view() : null);
ipcMain.handle('dpro:app-update-check', event => fromAppPage(event) && updater ? updater.check() : null);
ipcMain.handle('dpro:app-update-install', async event => {
  if (!fromAppPage(event) || !updater || !updater.view().update) return null;
  const v = updater.view().update.version;
  const answer = await dialog.showMessageBox(mainWindow, { type: 'question', message: desktopText('desktop.backUpAndUpdateTo', { v: String(v) }), detail: process.platform === 'win32' ? desktopText('desktop.girruMakesABackupOf') : desktopText('desktop.girruMakesABackupOf2'), buttons: [desktopText('desktop.cancel'), desktopText('desktop.backUpAndUpdate')], defaultId: 1, cancelId: 0 });
  return answer.response === 1 ? updater.install() : updater.view();
});
ipcMain.handle('dpro:app-update-page', event => { if (fromAppPage(event) && updater?.view().update) void shell.openExternal(updater.view().update.page); return null; });
/**
 * TEAM-ACCESS-01: the owner's company opens as its own workspace (Mohamed, 2026-12-14). The member's own workspace
 * hands over the starter file (its server sign-in is sealed for the member's team key); a new, empty workspace is made
 * beside the others, the file goes in it, and Girru restarts there. It shows in File › Choose Workspace… like any other.
 */
ipcMain.handle('dpro:team-company-open', async (event, seed) => {
  if (!fromAppPage(event) || !seed || typeof seed !== 'object' || Array.isArray(seed) || seed.v !== 1 || seed.kind !== 'girru-team-company') return { ok: false };
  const text = JSON.stringify(seed);
  if (text.length > 32768) return { ok: false };
  const answer = await dialog.showMessageBox(mainWindow, { type: 'question', message: desktopText('desktop.openTheCompanyWorkspace'), detail: desktopText('desktop.girruRestartsInTheCompany'),
    buttons: [desktopText('desktop.openCompany'), desktopText('desktop.cancel')], defaultId: 0, cancelId: 1 });
  if (answer.response !== 0) return { ok: false };
  const allocated = require('./memory-native-control.cjs').allocateNativeControlWorkspace(settingsDir());
  fs.writeFileSync(path.join(allocated.root, 'team-company.json'), text, { mode: 0o600, flag: 'wx' });
  await stopLocal(); selectedData = allocated.root; nativeControlEnrollment = allocated.proof;
  const file = path.join(settingsDir(), 'workspace.json');
  fs.writeFileSync(file + '.tmp', JSON.stringify({ dir: selectedData, newWorkspace: true }), { mode: 0o600 }); fs.renameSync(file + '.tmp', file);
  await applyMode(); return { ok: true };
});
/** Board ST2u screens 5–6: the name menu lists the workspaces and switches with no dialog (the page asks first when work is running). */
const workspaceList = require('./workspace-list.cjs');
ipcMain.handle('dpro:workspaces', async event => {
  if (!fromAppPage(event)) return [];
  if (!discovered.some(r => r.dir === dataDir() && r.state === 'existing')) await scanData().catch(() => undefined);
  return workspaceList.forPage(workspaceList.workspaceRows(discovered, dataDir()));
});
async function switchWorkspace(id) {
  const row = workspaceList.workspaceRows(discovered, dataDir()).find(r => r.id === id);
  if (!row) return false;
  if (row.dir === dataDir() && runtime) return true;
  const done = await selectWorkspace(row.dir);
  buildMenu();
  return done;
}
ipcMain.handle('dpro:workspace-switch', async (event, id) => {
  if (!fromAppPage(event) || typeof id !== 'string' || !/^[a-f0-9]{16}$/.test(id)) return false;
  return switchWorkspace(id);
});
/** SIGNIN-01: File › Choose Workspace… — a native choice of the workspaces Girru found (or another folder); no welcome page. */
async function selectWorkspace(dir) {
  const payload = resolvePayload({ packaged: app.isPackaged, resourcesPath: process.resourcesPath });
  if ((await discovery.probe(payload.node, payload.backendDir, dir)).state !== 'existing') {
    await dialog.showMessageBox(mainWindow, { type: 'warning', message: desktopText('desktop.thatWorkspaceCouldNotBe'), detail: desktopText('desktop.noAccountWasCreatedAnd') });
    return false;
  }
  await stopLocal(); selectedData = dir;
  const file = path.join(settingsDir(), 'workspace.json');
  fs.writeFileSync(file + '.tmp', JSON.stringify({ dir }), { mode: 0o600 }); fs.renameSync(file + '.tmp', file);
  await applyMode(); return true;
}
async function chooseWorkspace() {
  await scanData();
  const owners = discovered.filter(r => r.state === 'existing');
  const label = (r, i) => `${typeof r.ownerName === 'string' && r.ownerName.trim() ? r.ownerName.trim() : `Workspace ${i + 1}`}${r.dir === dataDir() ? ' (open now)' : ''}`;
  const buttons = [...owners.map(label), 'Another folder…', 'Cancel'];
  const result = await dialog.showMessageBox(mainWindow, { type: 'question', message: desktopText('desktop.chooseAWorkspace'), detail: desktopText('desktop.switchingClosesThisSessionAnd'), buttons, defaultId: buttons.length - 1, cancelId: buttons.length - 1 });
  if (result.response === buttons.length - 1) return;
  if (result.response < owners.length) { if (owners[result.response].dir !== dataDir() || !runtime) await selectWorkspace(owners[result.response].dir); return; }
  const picked = await dialog.showOpenDialog(mainWindow, { title: desktopText('desktop.chooseTheFolderContainingAgent'), properties: ['openDirectory', 'showHiddenFiles'] });
  if (!picked.canceled && picked.filePaths[0]) { await scanData(picked.filePaths[0]); await selectWorkspace(fs.realpathSync(picked.filePaths[0])); }
}

// SIGNIN-01 (SI6–SI8): Uninstall Girru — a small window in the same design that asks, clearly, whether to keep or delete
// this computer's data. Only folders Girru made inside its own app-data folder are ever deleted; anything else is listed and kept.
function uninstallPlan() {
  const root = fs.realpathSync(settingsDir());
  const inside = dir => { try { const r = path.relative(root, fs.realpathSync(dir)); return r !== '' && !r.startsWith('..') && !path.isAbsolute(r); } catch { return false; } };
  const workspaces = [...new Set([dataDir(), ...discovered.filter(r => r.state !== 'missing').map(r => r.dir)])].filter(d => fs.existsSync(d));
  const appBundle = app.isPackaged && process.platform === 'darwin' ? path.resolve(path.dirname(process.execPath), '..', '..') : null;
  return {
    root,
    deleted: workspaces.filter(inside),
    kept: workspaces.filter(d => !inside(d)),
    app: process.platform === 'darwin' ? (appBundle && appBundle.endsWith('.app') ? appBundle : null)
      : process.platform === 'win32' ? (app.isPackaged ? path.join(path.dirname(process.execPath), 'Uninstall Girru.exe') : null)
      : (process.env.APPIMAGE || null),
  };
}
function openUninstallWindow() {
  if (uninstallWindow) return uninstallWindow.focus();
  uninstallWindow = new BrowserWindow({
    parent: mainWindow || undefined, modal: Boolean(mainWindow), width: 620, height: 600, resizable: false, minimizable: false,
    title: desktopText('desktop.uninstallWindow'), show: false,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, preload: path.join(__dirname, 'preload.cjs') },
  });
  uninstallWindow.setMenu(null);
  uninstallWindow.once('ready-to-show', () => uninstallWindow.show());
  uninstallWindow.webContents.on('will-navigate', event => event.preventDefault());
  uninstallWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  uninstallWindow.on('closed', () => { uninstallWindow = null; });
  uninstallWindow.loadFile(path.join(PAGES, 'uninstall.html'));
}
const fromUninstall = event => !!uninstallWindow && event.sender === uninstallWindow.webContents && event.senderFrame === uninstallWindow.webContents.mainFrame;
ipcMain.handle('dpro:open-uninstall', event => { if (!fromAppPage(event)) return false; openUninstallWindow(); return true; });
ipcMain.handle('dpro:uninstall-info', event => {
  if (!fromUninstall(event)) return null;
  const plan = uninstallPlan();
  const row = discovered.find(r => r.dir === dataDir() && r.state === 'existing');
  return { platform: process.platform, owner: typeof row?.ownerName === 'string' ? row.ownerName.slice(0, 100) : null, agents: Number.isSafeInteger(row?.agents) ? row.agents : null, keptFolders: plan.kept, removesApp: !!plan.app };
});
ipcMain.handle('dpro:uninstall-backup', event => {
  if (!fromUninstall(event)) return false;
  uninstallWindow.close(); navigate('settings');
  return true;
});
let uninstallAfterQuit = null;
ipcMain.handle('dpro:uninstall-run', async (event, choice) => {
  if (!fromUninstall(event) || !choice || typeof choice !== 'object' || typeof choice.deleteData !== 'boolean') return { ok: false };
  if (choice.deleteData && choice.confirm !== 'DELETE') return { ok: false, error: 'Type DELETE to confirm.' };
  const plan = uninstallPlan();
  try {
    if (choice.deleteData) {
      await stopLocal();
      for (const dir of plan.deleted) fs.rmSync(dir, { recursive: true, force: true });
      log?.write(`uninstall: deleted ${plan.deleted.length} workspace folder(s) inside the app-data folder; kept ${plan.kept.length} outside it`);
    }
    if (plan.app && process.platform === 'win32') uninstallAfterQuit = { file: plan.app, args: ['/S', ...(choice.deleteData ? ['--delete-app-data'] : [])] };
    else if (plan.app) await shell.trashItem(plan.app);
    if (choice.deleteData && process.platform !== 'win32') { uninstallAfterQuit = { removeRoot: plan.root }; }
    return { ok: true, deleted: choice.deleteData, removedApp: !!plan.app };
  } catch (error) {
    log?.write(`uninstall failed: ${error.message}`);
    return { ok: false, error: 'Girru could not finish. Nothing more was removed.' };
  }
});
ipcMain.handle('dpro:uninstall-close', event => { if (!fromUninstall(event)) return false; app.quit(); return true; });
app.on('will-quit', () => {
  if (!uninstallAfterQuit) return;
  try {
    if (uninstallAfterQuit.file) require('node:child_process').spawn(uninstallAfterQuit.file, uninstallAfterQuit.args, { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    // macOS/Linux: the rest of the app-data folder (settings, logs, keys) goes once Girru has stopped using it.
    if (uninstallAfterQuit.removeRoot) fs.rmSync(uninstallAfterQuit.removeRoot, { recursive: true, force: true });
  } catch (error) { log?.write(`uninstall after quit failed: ${error.message}`); }
});
function buildMenu() {
  const mac = process.platform === 'darwin';
  const settings = { label: desktopText('desktop.settings'), accelerator: 'CmdOrCtrl+,', click: () => navigate('settings') };
  const about = { label: desktopText('desktop.aboutGirru'), click: () => app.showAboutPanel() };
  const uninstall = { label: desktopText('desktop.uninstallGirru'), click: openUninstallWindow };
  app.setAboutPanelOptions({ applicationName: 'Girru', applicationVersion: app.getVersion() });
  const template = [
    ...(mac ? [{ label: 'Girru', submenu: [about, settings, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, uninstall, { role: 'quit' }] }] : []),
    { label: desktopText('desktop.file'), submenu: [
      { label: desktopText('desktop.chooseWorkspace'), click: chooseWorkspace },
      // Board ST2u: ⌃⌘1… (Ctrl+Alt+1… on Windows) open each workspace, mine first.
      ...workspaceList.workspaceRows(discovered, dataDir()).slice(0, 9).map((r, i) => ({
        label: r.kind === 'company' ? desktopText('desktop.ownersCompany', { name: r.name ?? '—' }) : desktopText('desktop.myWork'),
        type: 'checkbox', checked: r.open, accelerator: (mac ? 'Ctrl+Cmd+' : 'Ctrl+Alt+') + (i + 1), click: () => void switchWorkspace(r.id) })),
      { label: desktopText('desktop.useGirruOnThisComputer2'), click: async () => { saveSettings(settingsDir(), { ...loadSettings(settingsDir()), mode: 'local' }); await applyMode(); } },
      { label: desktopText('desktop.connectToAnExistingGirru'), click: openConnect },
      { type: 'separator' }, { label: desktopText('desktop.account'), click: () => navigate('account') },
      ...(!mac ? [settings, about, uninstall, { role: 'quit' }] : []),
    ] },
    { role: 'editMenu' },
    { label: desktopText('desktop.view'), submenu: [{ label: desktopText('desktop.welcomeWorkspace'), click: () => navigate('home') }, { type: 'separator' }, { role: 'reload' }, { role: 'forceReload' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }, ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' }])] },
    { role: 'windowMenu' },
    { label: desktopText('desktop.help'), submenu: [
      { label: desktopText('desktop.gettingStarted'), click: () => dialog.showMessageBox(mainWindow, { message: desktopText('desktop.gettingStartedWithGirru'), detail: desktopText('desktop.girruOpensYourWorkspaceBy') }) },
      { label: desktopText('desktop.showLogFolder'), click: () => shell.openPath(path.join(app.getPath('userData'), 'logs')) },
      { label: desktopText('desktop.versionUpdates'), click: () => navigate('about') },
      { type: 'separator' },
      { label: desktopText('desktop.reportAProblem'), accelerator: 'Alt+CmdOrCtrl+B', click: () => navigate('report') },
    ] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function boot() {
  // From source the dock shows Electron's icon; a packaged app has the Girru icon from build/.
  if (!app.isPackaged && process.platform === 'darwin') { try { app.dock?.setIcon(path.join(__dirname, '..', 'build', 'icon.png')); } catch { /* keep the default */ } }
  fs.mkdirSync(settingsDir(), { recursive: true, mode: 0o700 });
  hardenSession();
  buildMenu();
  mainWindow = createMainWindow();
  liveWallpaper = require('./live-wallpaper.cjs').createLiveWallpaper({ electron, platform: process.platform, getOrigin: () => appOrigin, onChange: value => { systemTray?.refresh?.(); if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('dpro:wallpaper-state', value); } });
  // Its windows must not keep Girru open: closing the main window closes them, and Girru quits as always.
  mainWindow.on('closed', () => liveWallpaper.stop());
  systemTray = require('./system-tray.cjs').createSystemTray({ electron, platform: process.platform, wallpaper: liveWallpaper, getWindow: () => mainWindow, navigate, checkUpdates: () => updater?.check() });
  const payload = resolvePayload({ packaged: app.isPackaged, resourcesPath: process.resourcesPath });
  nabuEditor = installNabuEditor({
    win: mainWindow, electron, getOrigin: () => appOrigin,
    resolveRuntime: codeRuntime,
    node: process.env.DPRO_DESKTOP_NODE || payload.node, dataDir: path.join(settingsDir(), 'nabu-editor'),
    onLog: line => { editorLog ||= openLog(path.join(settingsDir(), 'logs', 'editor.log')); editorLog.write(line); },
  });
  const permissions = permissionStatus(electron.systemPreferences, process.platform);
  const firstMacLaunch = process.platform === 'darwin' && (!fs.existsSync(path.join(settingsDir(), 'permissions-reviewed-v3.json')));
  // Before the first start: a start that fails after an update can offer the version it replaced (FD4a).
  startUpdater();
  if (firstMacLaunch || (process.platform === 'win32' && permissions.microphone === 'denied' && !fs.existsSync(path.join(settingsDir(), 'permissions-reviewed-v3.json')))) await showPage('permissions.html');
  else await applyMode();
}

// The app lives in one window: closing it quits (and stops the backend) on every OS.
app.on('window-all-closed', () => app.quit());

app.on('before-quit', event => {
  if (stopped) return;
  event.preventDefault();
  if (quitting) return;
  quitting = true;
  Promise.resolve(nabuEditor?.requestClose()).then(async allowed => {
    if (allowed === false) { quitting = false; return false; }
    try { await nabuEditor?.stop(); } finally {
      try { await session.defaultSession.cookies.flushStore(); session.defaultSession.flushStorageData(); }
      catch { log?.write('Session storage could not be flushed before shutdown.'); }
      // Each step runs even when an earlier one fails, so this computer's keys are always unlocked for the next start.
      try { await stopLocal(); } catch (error) { log?.write(`Local stop failed before quit: ${error.message}`); }
      for (const close of devWatchers.splice(0)) close();
      devVite?.stop(); devVite = null;
      try { await desktopDeviceCustody?.close(); } catch (error) { log?.write(`Device keys could not be released: ${error.message}`); }
      try { nativeControlAuthority?.close(); } catch { /* closing anyway */ } nativeControlAuthority=null;nativeControlRoot=null;nativeControlLease=null;
    }
    return true;
  })
    .catch(error => { quitting = false; if (log) log.write(`stop failed: ${error.message}`); editorLog?.write(`Editor shutdown failed: ${error.message}`); return false; })
    .then(allowed => { if (allowed === false) return; stopped = true; if (log) log.close(); editorLog?.close(); if (devRelaunch) app.exit(devModule.RELAUNCH_CODE); else app.quit(); });
});

app.on('web-contents-created', (_event, contents) => {
  contents.on('will-attach-webview', event => event.preventDefault());
});

for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => app.quit());
