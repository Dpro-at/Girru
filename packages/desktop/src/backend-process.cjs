'use strict';
/**
 * The backend as a child process of the desktop app (INSTALLER-05).
 *
 * The backend runs on the bundled plain Node runtime (not on Electron's own
 * Node), so its native modules keep the ABI they were built for. It listens on
 * 127.0.0.1 with PORT=0 (a random free port) and reports the real port over
 * the IPC channel; every request must carry the per-launch token
 * (packages/backend/src/api/launch-token.ts).
 *
 * Stop: an IPC "shutdown" message (works on every OS; SIGTERM when the
 * channel is already closed), then SIGKILL after the grace period. The backend also shuts itself
 * down when the IPC channel closes, so a crashed app leaves nothing behind.
 */
const { spawn: nodeSpawn } = require('node:child_process');
const { randomBytes } = require('node:crypto');

// Startup waits while the backend makes progress: any output line or IPC message
// restarts the quiet clock. A first start on Windows (antivirus scans every module,
// first-time database setup) can take minutes, so only a backend that stays
// silent for READY_QUIET_MS, or runs past READY_MAX_MS in total, counts as stuck.
const READY_QUIET_MS = 120_000;
const READY_MAX_MS = 15 * 60_000;
const STOP_GRACE_MS = 15_000;
const LOG_TAIL_LINES = 40;

/** 32 random bytes, base64url: 43 characters (the shape the backend accepts). */
const newLaunchToken = () => randomBytes(32).toString('base64url');

/** OS variables the backend may need (PATH for git/docker/python, home, locale, temp). Nothing else leaks in. */
const PASS_THROUGH = ['PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TMPDIR', 'TEMP', 'TMP',
  'SystemRoot', 'SYSTEMROOT', 'windir', 'WINDIR', 'ComSpec', 'COMSPEC', 'PATHEXT', 'APPDATA', 'LOCALAPPDATA', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'ProgramData', 'ProgramFiles',
  // Test runs of the app on a copy of the data: background work off, backups kept apart.
  'AGENT_PLAYER_BACKGROUND', 'GIRRU_BACKUPS_DIR',
  // Where Codex and Claude Code keep their files when moved from ~/.codex and ~/.claude (the local conversation import reads them).
  'CODEX_HOME', 'CLAUDE_CONFIG_DIR',
  // A test copy of the Girru Store (the backend accepts only https, or http on 127.0.0.1).
  'GIRRU_STORE_URL',
  // The memory switches are on by default; `=0` turns one off (backend services/memory-switches.ts).
  'GIRRU_STORE_P2', 'GIRRU_STORE_P2B', 'GIRRU_STORE_P3', 'GIRRU_STORE_P4', 'GIRRU_STORE_P5', 'GIRRU_STORE_P6',
  'GIRRU_STORE_P7', 'GIRRU_STORE_P8', 'GIRRU_STORE_P9', 'GIRRU_STORE_P9B', 'GIRRU_MEMORY_HELPER', 'GIRRU_DOC_INDEX', 'GIRRU_REPO_TRUST',
  // On by default; `=0` turns off one memory written into every coding app (memory/bridge/app-memory-switch.ts).
  'GIRRU_MEM_UNIFY'];

const DESKTOP_VERSION = (() => { try { const v = require('../package.json').version; return typeof v === 'string' && /^[A-Za-z0-9.+_-]{1,40}$/.test(v) ? v : '1'; } catch { return '1'; } })();
function backendEnv({ base = process.env, dataDir, token, allowedOrigin, extra = {} }) {
  const env = {};
  for (const key of PASS_THROUGH) if (typeof base[key] === 'string') env[key] = base[key];
  return {
    ...env,
    NODE_ENV: 'production',
    // Trust the certificates the computer trusts (Windows store, macOS keychain), like a browser does,
    // so HTTPS still works behind antivirus web shields and company proxies.
    NODE_USE_SYSTEM_CA: '1',
    HOST: '127.0.0.1',
    PORT: '0',
    AGENT_PLAYER_DATA_DIR: dataDir,
    AGENT_PLAYER_LAUNCH_TOKEN: token,
    ALLOWED_ORIGINS: allowedOrigin,
    FRONTEND_URL: allowedOrigin,
    // The version this computer shows to your other computers (Dpro account device list).
    GIRRU_APP_VERSION: DESKTOP_VERSION,
    ...extra,
  };
}

/** Replace every secret value with a marker before a line reaches a log. */
function redactor(secrets) {
  const list = secrets.filter(s => typeof s === 'string' && s.length >= 8);
  return line => list.reduce((out, s) => out.split(s).join('[redacted]'), line);
}

/**
 * Start the backend; resolves once it listens.
 * options: node (path of the bundled Node), args (e.g. ['--import', <tsx loader>, 'src/api/server.ts']),
 * cwd, env (from backendEnv), secrets (values to redact), onLog(line), onExit({ code, signal }) after ready,
 * spawn (tests), readyTimeoutMs (longest silence while starting), readyMaxMs (longest start in total).
 */
function startBackend({ node, args, cwd, env, secrets = [], onLog = () => {}, onExit = () => {}, spawn = nodeSpawn, readyTimeoutMs = READY_QUIET_MS, readyMaxMs = READY_MAX_MS, signal, deviceCustody, appUpdate, memoryOwnerFactory, memoryControlBootstrap, secretsKey }) {
  const redact = redactor([env.AGENT_PLAYER_LAUNCH_TOKEN, ...secrets]);
  const tail = [];
  let progress = () => {};
  const log = line => {
    progress();
    const clean = redact(line);
    tail.push(clean);
    if (tail.length > LOG_TAIL_LINES) tail.shift();
    onLog(clean);
  };
  const child = spawn(node, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe', 'ipc'], windowsHide: true, detached: false });
  for (const stream of [child.stdout, child.stderr]) {
    if (!stream) continue;
    let rest = '';
    stream.setEncoding('utf8');
    stream.on('data', chunk => {
      const parts = (rest + chunk).split(/\r?\n/);
      rest = parts.pop();
      for (const line of parts) log(line);
    });
    stream.on('end', () => { if (rest) log(rest); rest = ''; });
  }
  // QSL-01 Q3: the backend asks once, at start, for the keychain key of its root secrets.
  let secretsKeyAsked=false;
  child.on('message',async message=>{
    if(!message||message.type!=='secrets-key-request'||secretsKeyAsked)return;
    secretsKeyAsked=true;
    let key=null;
    try{key=secretsKey?await secretsKey():null;}catch(error){onLog(`[Secrets] keychain key unavailable (${/^secrets_[a-z_]+$/.test(error?.message??'')?error.message:'secrets_custody_refused'})`);}
    if(child.connected)child.send({type:'secrets-key-response',key:key?key.toString('base64'):null});
    key?.fill(0);
  });
  let custodyPending=0,custodyLastId=0;
  // APP-UPDATE-CHAT-01: an agent asks the app about its own update. Two operations only; the app decides the rest.
  let updateLastId=0,updatePending=false;
  child.on('message',async message=>{
    if(!appUpdate||!message||message.type!=='app-update-request')return;
    if(!Number.isSafeInteger(message.id)||message.id<=updateLastId||updatePending||!['check','install'].includes(message.operation))return;
    updateLastId=message.id;updatePending=true;
    const version=typeof message.version==='string'&&/^\d+\.\d+\.\d+$/.test(message.version)?message.version:null;
    try{const result=await appUpdate(message.operation,version);if(child.connected)child.send({type:'app-update-response',id:message.id,result});}
    catch(error){if(child.connected)child.send({type:'app-update-response',id:message.id,error:/^update_[a-z_]+$/.test(error?.message??'')?error.message:'update_failed'});}
    finally{updatePending=false;}
  });
  child.on('message',async message=>{if(!deviceCustody||!message||message.type!=='device-custody-request')return;if(!Number.isSafeInteger(message.id)||message.id<=custodyLastId||custodyPending>=8||typeof message.operation!=='string'||JSON.stringify(message).length>270000)return;custodyLastId=message.id;custodyPending++;try{const result=await deviceCustody(message.operation,message.input);if(child.connected)child.send({type:'device-custody-response',id:message.id,result});}catch(error){if(child.connected)child.send({type:'device-custody-response',id:message.id,error:/^device_[a-z_]+$/.test(error?.message??'')?error.message:'device_custody_refused'});}finally{custodyPending--;}});
  let exited = false;
  let timedOut = false;
  const exitedPromise = new Promise(resolve => child.once('exit', (code, signal) => { exited = true; resolve({ code, signal }); }));
  let controlReady=false;
  child.on('message',message=>{if(message?.type!=='memory-control-ready')return;if(controlReady||message.v!==1||Object.keys(message).sort().join()!=='type,v'||typeof memoryControlBootstrap!=='function'){child.kill();return;}controlReady=true;void Promise.resolve().then(()=>memoryControlBootstrap()).then(plan=>{if(!child.connected||exited)throw new Error('memory_control_bootstrap_unavailable');child.send({v:1,type:'memory-control-bootstrap',plan});}).catch(()=>child.kill());});
  let memoryOwner=null,ownerReady=false;
  const ownerBinding={launchId:newLaunchToken(),epoch:newLaunchToken()};
  if(memoryOwnerFactory!==undefined){
    if(typeof memoryOwnerFactory!=='function'){child.kill();throw new Error('memory_owner_channel_unavailable');}
    memoryOwner=memoryOwnerFactory({binding:ownerBinding,send:message=>new Promise((resolve,reject)=>{if(!child.connected)return reject(new Error('memory_owner_channel_unavailable'));child.send(message,error=>error?reject(error):resolve());}),childIsCurrent:()=>!exited&&child.connected,stopChild:()=>stopChild(child,()=>exited,exitedPromise,STOP_GRACE_MS)});
    if(!memoryOwner||typeof memoryOwner.handleMessage!=='function'||typeof memoryOwner.close!=='function'){child.kill();throw new Error('memory_owner_channel_unavailable');}
    child.on('message',message=>{
      if(message?.type==='memory-owner-ready'){
        if(ownerReady||message.v!==1||Object.keys(message).sort().join()!=='type,v'){void memoryOwner.close();return;}
        ownerReady=true;child.send({v:1,type:'memory-owner-bootstrap',binding:ownerBinding});return;
      }
      if(['memory-owner-channel','memory-background-epoch-revoke'].includes(message?.type))void memoryOwner.handleMessage(message).catch(()=>memoryOwner.close());
    });
    child.once('exit',()=>{void memoryOwner.close();});
  }


  return new Promise((resolve, reject) => {
    let ready = false, failed = false;
    const cancel = () => { timedOut = true; stopChild(child, () => exited, exitedPromise, 2000).then(() => fail('Startup cancelled.', 'STARTUP_CANCELLED')); };
    const fail = (message, code) => {
      if (failed) return;
      failed = true;
      clearTimeout(timer); clearTimeout(maxTimer); progress = () => {};
      signal?.removeEventListener('abort', cancel);
      const error = new Error(message);
      error.logTail = tail.slice();
      if (code) error.code = code;
      reject(error);
    };
    const giveUp = () => {
      if (ready || timedOut || failed) return;
      timedOut = true;
      clearTimeout(timer); clearTimeout(maxTimer); progress = () => {};
      // Finish cleanup before allowing a retry to touch the same workspace.
      stopChild(child, () => exited, exitedPromise, 2000).then(() => fail('The backend did not start in time.', 'STARTUP_TIMEOUT'));
    };
    let timer = setTimeout(giveUp, readyTimeoutMs);
    const maxTimer = setTimeout(giveUp, Math.max(readyMaxMs, readyTimeoutMs));
    progress = () => { if (ready || timedOut || failed) return; clearTimeout(timer); timer = setTimeout(giveUp, readyTimeoutMs); };
    child.on('message', () => progress());
    signal?.addEventListener('abort', cancel, { once: true });
    if (signal?.aborted) cancel();
    child.once('error', error => { if (!ready) fail(`The backend could not be started (${error.code || 'error'}).`); });
    child.on('message', message => {
      if (ready || failed || timedOut || signal?.aborted || !message || message.type !== 'listening' || !Number.isInteger(message.port) || message.port < 1 || message.port > 65535) return;
      if (message.host !== undefined && message.host !== '127.0.0.1') {
        fail('The backend is not bound to 127.0.0.1.');
        stopChild(child, () => exited, exitedPromise, 2000);
        return;
      }
      ready = true;
      signal?.removeEventListener('abort', cancel);
      clearTimeout(timer); clearTimeout(maxTimer); progress = () => {};
      let stopping = false;
      exitedPromise.then(result => { if (!stopping) onExit(result); });
      resolve({
        port: message.port,
        pid: child.pid,
        exited: exitedPromise,
        get running() { return !exited; },
        logTail: () => tail.slice(),
        stop: (graceMs = STOP_GRACE_MS) => { stopping = true; return stopChild(child, () => exited, exitedPromise, graceMs); },
        // MACAPP-01: one question over the private channel (e.g. a backup before an update); resolves with the answer of replyType.
        ask: (message, replyType, timeoutMs = 600000) => new Promise((done, fail_) => {
          if (exited || !child.connected) return fail_(new Error('The backend is not running.'));
          const onMessage = m => { if (m && m.type === replyType) { clearTimeout(t); child.off('message', onMessage); done(m); } };
          const t = setTimeout(() => { child.off('message', onMessage); fail_(new Error('The backend did not answer in time.')); }, timeoutMs);
          child.on('message', onMessage);
          try { child.send(message); } catch (error) { clearTimeout(t); child.off('message', onMessage); fail_(error); }
        }),
      });
    });
    exitedPromise.then(({ code, signal }) => { if (!ready && !timedOut) fail(`The backend stopped while starting (${signal || `exit code ${code}`}).`); });
  });
}

/** Ask politely (IPC, else SIGTERM), force after graceMs. Resolves with { code, signal, forced }. */
async function stopChild(child, isExited, exitedPromise, graceMs) {
  if (isExited()) return { ...(await exitedPromise), forced: false };
  let asked = false;
  try { if (child.connected) { child.send({ type: 'shutdown' }); asked = true; } } catch { /* channel already closed */ }
  if (!asked && process.platform !== 'win32') { try { child.kill('SIGTERM'); } catch { /* already gone */ } }
  let timer;
  const forced = await Promise.race([
    exitedPromise.then(() => false),
    new Promise(resolve => { timer = setTimeout(() => resolve(true), graceMs); }),
  ]);
  clearTimeout(timer);
  if (forced) { try { child.kill('SIGKILL'); } catch { /* already gone */ } }
  return { ...(await exitedPromise), forced };
}

module.exports = { startBackend, backendEnv, newLaunchToken, redactor, READY_QUIET_MS, READY_MAX_MS, STOP_GRACE_MS };
