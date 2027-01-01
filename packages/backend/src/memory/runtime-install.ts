/**
 * Memory helper installs Ollama (board MH-I, approved by Mohamed 2026-11-30): when the
 * memory helper reports "runtime_missing", the owner presses Install (Setup › Your AI
 * tools, the footer pill's card, or Memory › Memory helper) and Girru installs Ollama,
 * the free program that runs the search model on this computer. The memory helper job
 * then starts it (bound to 127.0.0.1) and downloads the search model by itself.
 *
 * Rules:
 *  - Only after the owner's click (owner-only route); agents can never start it (no tool).
 *  - Only from ollama.com over HTTPS (redirects only to HTTPS); a size cap; a stalled
 *    download stops.
 *  - Nothing runs before its signature is checked:
 *      macOS    the downloaded Ollama.app must pass `codesign --verify --deep --strict`
 *               and Gatekeeper (`spctl --assess --type execute`: Developer ID, notarized).
 *               Then it is moved to the user's own Applications folder (no password).
 *      Windows  the installer must have a valid Authenticode signature whose signer
 *               names Ollama; it then installs for this user only, silently.
 *      Linux    installing needs the owner's password: Girru returns the official
 *               command for its own terminal (the owner presses Enter), never runs it.
 *    A failed check deletes the download and says so.
 *  - The state holds a phase, byte counts and a code; no paths, no tool output.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export type InstallPhase = 'idle' | 'downloading' | 'verifying' | 'installing' | 'done' | 'failed' | 'terminal';
export type InstallError = 'network' | 'stalled' | 'disk_full' | 'too_large' | 'signature' | 'install' | 'unsupported' | 'not_https';
export interface InstallState {
  phase: InstallPhase;
  completedBytes: number;
  sizeBytes: number | null;
  error?: InstallError;
  /** Linux: the command typed into Girru's terminal for the owner to run. */
  command?: string;
  updatedAt: string;
}

export const MAC_URL = 'https://ollama.com/download/Ollama-darwin.zip';
export const WINDOWS_URL = 'https://ollama.com/download/OllamaSetup.exe';
export const LINUX_COMMAND = 'curl -fsSL https://ollama.com/install.sh | sh';
/** The largest download accepted (the app is a few hundred MB). */
export const MAX_DOWNLOAD_BYTES = 2 * 1024 * 1024 * 1024;
const STALL_MS = 60_000;

export interface RunResult { code: number; stdout: string; stderr: string }
export interface InstallDeps {
  platform: NodeJS.Platform;
  fetch: typeof fetch;
  tmpDir: () => string;
  home: () => string;
  /** Runs a program with arguments (never a shell string). */
  run: (file: string, args: readonly string[], timeoutMs?: number) => Promise<RunResult>;
  /** Called after a successful install: the memory helper job starts the runtime and gets the model. */
  afterInstall: () => void;
}

const runFile = (file: string, args: readonly string[], timeoutMs = 10 * 60_000): Promise<RunResult> => new Promise((resolve) => {
  execFile(file, [...args], { timeout: timeoutMs, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
    const code = err ? (typeof (err as NodeJS.ErrnoException & { code?: unknown }).code === 'number' ? Number((err as { code: number }).code) : 1) : 0;
    resolve({ code, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') });
  });
});

const defaultDeps: InstallDeps = {
  platform: process.platform,
  fetch: (...a) => fetch(...a),
  tmpDir: () => os.tmpdir(),
  home: () => os.homedir(),
  run: runFile,
  afterInstall: () => { void import('./helper.js').then((m) => m.retryMemoryHelper()).catch(() => undefined); },
};
let deps: InstallDeps = defaultDeps;
/** Tests: replace the outside parts; `null` restores the real ones. */
export function setRuntimeInstallDeps(partial: Partial<InstallDeps> | null): void { deps = partial ? { ...defaultDeps, ...partial } : defaultDeps; }

let state: InstallState = { phase: 'idle', completedBytes: 0, sizeBytes: null, updatedAt: new Date(0).toISOString() };
let running: Promise<InstallState> | null = null;
const set = (patch: Partial<InstallState>) => { state = { ...state, ...patch, updatedAt: new Date().toISOString() }; };

export function runtimeInstallStatus(): InstallState { return { ...state }; }
/** Tests. */
export function resetRuntimeInstall(): void { state = { phase: 'idle', completedBytes: 0, sizeBytes: null, updatedAt: new Date(0).toISOString() }; running = null; }

/** Where the Mac app goes: the user's own Applications folder (no password needed). */
export const macAppsDir = (home: string) => path.join(home, 'Applications');
/** Where the Windows installer puts Ollama for this user. */
export const windowsOllamaExe = (localAppData: string) => path.join(localAppData, 'Programs', 'Ollama', 'ollama.exe');

class InstallFailure extends Error { constructor(readonly code: InstallError) { super(code); } }

/** Downloads `url` (HTTPS only, redirects only to HTTPS) to `file`, with progress and a size cap. */
async function download(url: string, file: string): Promise<void> {
  let current = url;
  let res: Response | null = null;
  for (let hop = 0; hop < 5; hop++) {
    if (!/^https:\/\//i.test(current)) throw new InstallFailure('not_https');
    try { res = await deps.fetch(current, { redirect: 'manual' }); } catch { throw new InstallFailure('network'); }
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { current = new URL(res.headers.get('location')!, current).toString(); continue; }
    break;
  }
  if (!res || !res.ok || !res.body) throw new InstallFailure('network');
  const total = Number(res.headers.get('content-length')) || null;
  if (total && total > MAX_DOWNLOAD_BYTES) throw new InstallFailure('too_large');
  set({ phase: 'downloading', completedBytes: 0, sizeBytes: total });
  let done = 0;
  let last = Date.now();
  const body = Readable.fromWeb(res.body as never);
  const stallTimer = setInterval(() => { if (Date.now() - last > STALL_MS) body.destroy(new InstallFailure('stalled')); }, 5_000);
  stallTimer.unref?.();
  body.on('data', (chunk: Buffer) => {
    done += chunk.length; last = Date.now();
    if (done > MAX_DOWNLOAD_BYTES) body.destroy(new InstallFailure('too_large'));
    set({ completedBytes: done });
  });
  try { await pipeline(body, fs.createWriteStream(file, { mode: 0o600 })); }
  catch (err) {
    if (err instanceof InstallFailure) throw err;
    throw new InstallFailure((err as NodeJS.ErrnoException)?.code === 'ENOSPC' ? 'disk_full' : 'network');
  } finally { clearInterval(stallTimer); }
}

async function installMac(work: string): Promise<void> {
  const zip = path.join(work, 'Ollama-darwin.zip');
  await download(MAC_URL, zip);
  set({ phase: 'verifying' });
  const out = path.join(work, 'unzipped');
  if ((await deps.run('/usr/bin/ditto', ['-x', '-k', zip, out])).code !== 0) throw new InstallFailure('install');
  const app = path.join(out, 'Ollama.app');
  if (!fs.existsSync(path.join(app, 'Contents', 'Resources', 'ollama'))) throw new InstallFailure('signature');
  if ((await deps.run('/usr/bin/codesign', ['--verify', '--deep', '--strict', app])).code !== 0) throw new InstallFailure('signature');
  if ((await deps.run('/usr/sbin/spctl', ['--assess', '--type', 'execute', app])).code !== 0) throw new InstallFailure('signature');
  set({ phase: 'installing' });
  const dest = macAppsDir(deps.home());
  fs.mkdirSync(dest, { recursive: true });
  const target = path.join(dest, 'Ollama.app');
  if (fs.existsSync(target)) throw new InstallFailure('install'); // never over an app that is already there
  if ((await deps.run('/usr/bin/ditto', [app, target])).code !== 0) throw new InstallFailure('install');
}

async function installWindows(work: string): Promise<void> {
  const exe = path.join(work, 'OllamaSetup.exe');
  await download(WINDOWS_URL, exe);
  set({ phase: 'verifying' });
  const ps = await deps.run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    `$s = Get-AuthenticodeSignature -LiteralPath '${exe.replace(/'/g, "''")}'; "$($s.Status)|$($s.SignerCertificate.Subject)"`]);
  const [status, subject = ''] = ps.stdout.trim().split('|');
  if (ps.code !== 0 || status !== 'Valid' || !/ollama/i.test(subject)) throw new InstallFailure('signature');
  set({ phase: 'installing' });
  if ((await deps.run(exe, ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/SP-'], 15 * 60_000)).code !== 0) throw new InstallFailure('install');
}

/** Can Girru install it itself here? On Linux the owner's password is needed (terminal). */
export function runtimeInstallable(): boolean { return deps.platform === 'darwin' || deps.platform === 'win32'; }

/** Starts the install (once at a time) and returns at once with the state; the UI reads progress from the helper view. */
export function installRuntime(): InstallState {
  if (running) return runtimeInstallStatus();
  if (deps.platform === 'linux') { set({ phase: 'terminal', command: LINUX_COMMAND, error: undefined }); return runtimeInstallStatus(); }
  if (deps.platform !== 'darwin' && deps.platform !== 'win32') { set({ phase: 'failed', error: 'unsupported' }); return runtimeInstallStatus(); }
  set({ phase: 'downloading', completedBytes: 0, sizeBytes: null, error: undefined, command: undefined });
  running = (async () => {
    const work = fs.mkdtempSync(path.join(deps.tmpDir(), 'girru-ollama-'));
    try {
      if (deps.platform === 'darwin') await installMac(work); else await installWindows(work);
      set({ phase: 'done', error: undefined });
      deps.afterInstall();
    } catch (err) {
      set({ phase: 'failed', error: err instanceof InstallFailure ? err.code : 'install' });
    } finally {
      fs.rmSync(work, { recursive: true, force: true });
      running = null;
    }
    return runtimeInstallStatus();
  })();
  return runtimeInstallStatus();
}

/** Tests: wait for the running install. */
export async function runtimeInstallIdle(): Promise<void> { if (running) await running; }
