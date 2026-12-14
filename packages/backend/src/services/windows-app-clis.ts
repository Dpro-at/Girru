/**
 * WIN-CLI-01: on Windows the Claude and Codex desktop apps keep their own CLI outside PATH.
 * Claude: %APPDATA%\Claude\claude-code\<version>\<hash>\claude.exe (kept once the app marks it .verified).
 * Codex: the OpenAI.Codex package (MSIX) ships app\resources\codex.exe; the package folder is asked from
 * Windows (Get-AppxPackage), never guessed, and the program is kept only when it starts from outside its package.
 * Both are searched after PATH, so a CLI the owner installed wins.
 */
import {execFile} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export type RunResult = {ok: boolean; stdout: string};
export type Runner = (file: string, args: readonly string[], timeoutMs: number) => Promise<RunResult>;

const run: Runner = (file, args, timeoutMs) => new Promise(resolve => {
  try {
    execFile(file, [...args], {timeout: timeoutMs, maxBuffer: 64 * 1024, windowsHide: true, shell: false},
      (error, stdout) => resolve({ok: !error, stdout: String(stdout ?? '')}));
  } catch { resolve({ok: false, stdout: ''}); }
});

const isFile = async (file: string) => { try { return (await fs.stat(file)).isFile(); } catch { return false; } };
const present = async (file: string) => { try { await fs.access(file); return true; } catch { return false; } };
const newestFirst = (a: string, b: string) => b.localeCompare(a, undefined, {numeric: true});

/** The folder holding the Claude desktop app's newest verified claude.exe, or null. */
export async function claudeDesktopCliDir(appData: string): Promise<string | null> {
  const root = path.join(appData, 'Claude', 'claude-code');
  let versions: string[];
  try { versions = (await fs.readdir(root)).sort(newestFirst); } catch { return null; }
  for (const version of versions) {
    let builds: string[];
    try { builds = (await fs.readdir(path.join(root, version))).sort(); } catch { continue; }
    for (const build of builds) {
      const dir = path.join(root, version, build);
      if (await isFile(path.join(dir, 'claude.exe')) && await present(path.join(dir, '.verified'))) return dir;
    }
  }
  return null;
}

/** A package folder Windows reported for OpenAI.Codex: absolute and inside WindowsApps. */
const CODEX_PACKAGE = /[\\/]WindowsApps[\\/]OpenAI\.Codex_[^\\/]+$/i;

/** The folder holding the Codex desktop app's codex.exe, or null when the app is missing or its CLI will not start. */
export async function codexDesktopCliDir(systemRoot: string, runner: Runner = run): Promise<string | null> {
  const powershell = path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const asked = await runner(powershell, ['-NoProfile', '-NonInteractive', '-Command',
    '(Get-AppxPackage -Name OpenAI.Codex | Sort-Object Version -Descending | Select-Object -First 1).InstallLocation'], 8000);
  const location = asked.stdout.trim();
  if (!asked.ok || !path.isAbsolute(location) || !CODEX_PACKAGE.test(location)) return null;
  const dir = path.join(location, 'app', 'resources'), exe = path.join(dir, 'codex.exe');
  if (!await isFile(exe)) return null;
  return (await runner(exe, ['--version'], 8000)).ok ? dir : null;
}

type Options = {env?: NodeJS.ProcessEnv; home?: string; runner?: Runner};
let cache: {at: number; dirs: Promise<string[]>} | null = null;
const CACHE_MS = 5 * 60_000;

/** Both desktop-app CLI folders that exist on this Windows computer (cached for a few minutes: asking Windows is slow). */
export function windowsAppCliDirs(options: Options = {}): Promise<string[]> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.dirs;
  const env = options.env ?? process.env, home = options.home ?? os.homedir();
  const appData = env.APPDATA || path.join(home, 'AppData', 'Roaming');
  const systemRoot = env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows';
  const dirs = Promise.all([claudeDesktopCliDir(appData), codexDesktopCliDir(systemRoot, options.runner)])
    .then(found => found.filter((d): d is string => !!d), () => []);
  cache = {at: Date.now(), dirs};
  return dirs;
}
export function resetWindowsAppCliCache(): void { cache = null; }

/** True for a CLI found inside a Windows desktop app's own folder: a terminal command must name its full path. */
export const windowsAppCli = (file: string) => /[\\/](claude-code|WindowsApps)[\\/]/i.test(file);
/** A PowerShell command that starts `file` (Girru's terminal on Windows is PowerShell). */
export const powershellCall = (file: string) => `& '${file.replace(/'/g, "''")}'`;
