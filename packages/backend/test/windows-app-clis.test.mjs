// WIN-CLI-01: on Windows, Claude and Codex are found inside their desktop apps, and an npm shim alone
// is never shown as ready (chat starts only claude.exe / codex.exe).
// Run: node --import tsx --test test/windows-app-clis.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const dir = mkdtempSync(join(tmpdir(), 'ap-win-clis-'));
process.env.HOME = dir;
process.env.USERPROFILE = dir;
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only

const { claudeDesktopCliDir, codexDesktopCliDir, windowsAppCliDirs, resetWindowsAppCliCache, windowsAppCli, powershellCall } = await import('../src/services/windows-app-clis.ts');
const { aiTools } = await import('../src/onboarding/first-run.ts');

const file = (...parts) => { const f = join(...parts); mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, ''); return f; };
test.after(() => rmSync(dir, { recursive: true, force: true }));

test('the Claude desktop app: the newest version with a verified claude.exe', async () => {
  const appData = join(dir, 'claude-app');
  const root = join(appData, 'Claude', 'claude-code');
  file(root, '2.1.9', 'aaa', 'claude.exe'); file(root, '2.1.9', 'aaa', '.verified');
  file(root, '2.1.345', 'bbb', 'claude.exe'); // not verified yet: skipped
  file(root, '2.1.345', 'ccc', 'claude.exe'); file(root, '2.1.345', 'ccc', '.verified');
  assert.equal(await claudeDesktopCliDir(appData), join(root, '2.1.345', 'ccc'));
  assert.equal(await claudeDesktopCliDir(join(dir, 'no-app')), null);
});

test('the Codex desktop app: the package Windows reports, kept only when its CLI starts', async () => {
  const pkg = join(dir, 'Program Files', 'WindowsApps', 'OpenAI.Codex_26.1.0.0_x64__2p2nqsd0c76g0');
  const resources = join(pkg, 'app', 'resources');
  file(resources, 'codex.exe');
  const calls = [];
  const runner = (answers) => async (f, args) => { calls.push([f, ...args]); return answers(f, args); };
  const found = runner(f => f.endsWith('powershell.exe') ? { ok: true, stdout: pkg + '\r\n' } : { ok: true, stdout: 'codex-cli 0.177.4' });
  assert.equal(await codexDesktopCliDir('C:\\Windows', found), resources);
  assert.match(calls[0][0], /System32[\\/]WindowsPowerShell[\\/]v1\.0[\\/]powershell\.exe$/);
  assert.ok(calls[0].some(a => /Get-AppxPackage -Name OpenAI\.Codex/.test(a)));
  assert.deepEqual(calls[1].slice(1), ['--version']);
  // It does not start from outside its package: not used.
  assert.equal(await codexDesktopCliDir('C:\\Windows', runner(f => f.endsWith('powershell.exe') ? { ok: true, stdout: pkg } : { ok: false, stdout: '' })), null);
  // Not installed, or a folder outside WindowsApps: not used.
  assert.equal(await codexDesktopCliDir('C:\\Windows', runner(() => ({ ok: true, stdout: '' }))), null);
  assert.equal(await codexDesktopCliDir('C:\\Windows', runner(() => ({ ok: true, stdout: join(dir, 'elsewhere', 'OpenAI.Codex_1') }))), null);
  assert.equal(await codexDesktopCliDir('C:\\Windows', runner(() => ({ ok: false, stdout: pkg }))), null);
});

test('both app folders are listed together and asked once', async () => {
  resetWindowsAppCliCache();
  const appData = join(dir, 'claude-app');
  let asked = 0;
  const runner = async () => { asked++; return { ok: false, stdout: '' }; };
  const dirs = await windowsAppCliDirs({ env: { APPDATA: appData, SystemRoot: 'C:\\Windows' }, home: dir, runner });
  assert.deepEqual(dirs, [join(appData, 'Claude', 'claude-code', '2.1.345', 'ccc')]);
  await windowsAppCliDirs({ env: { APPDATA: appData }, home: dir, runner });
  assert.equal(asked, 1);
  resetWindowsAppCliCache();
});

test('setup on Windows: an npm shim alone is not shown as ready', async () => {
  const home = join(dir, 'shim-home'), npm = join(home, 'AppData', 'Roaming', 'npm');
  file(npm, 'claude.cmd'); file(npm, 'claude.ps1'); file(npm, 'codex.cmd'); file(npm, 'npm.cmd');
  file(home, '.claude', '.credentials.json'); file(home, '.codex', 'auth.json');
  const tools = await aiTools({ home, platform: 'win32', dirs: [npm], claudeStatus: async () => true });
  const claude = tools.find(t => t.id === 'claude'), codex = tools.find(t => t.id === 'codex');
  assert.equal(claude.installed, false); assert.equal(claude.signedIn, false);
  assert.equal(claude.needs, 'native'); assert.equal(claude.install, 'irm https://claude.ai/install.ps1 | iex');
  assert.equal(codex.installed, false); assert.equal(codex.signedIn, false);
  assert.equal(codex.needs, 'app'); assert.equal(codex.install, null);
});

test('setup on Windows: the desktop apps\' CLIs are ready and signed in with their full path', async () => {
  const home = join(dir, 'app-home');
  const claudeDir = join(home, 'AppData', 'Roaming', 'Claude', 'claude-code', '2.1.345', 'a93061786b48');
  const codexDir = join(home, 'Program Files', 'WindowsApps', 'OpenAI.Codex_26.1.0.0_x64__id', 'app', 'resources');
  file(claudeDir, 'claude.exe'); file(codexDir, 'codex.exe');
  file(home, '.claude', '.credentials.json'); file(home, '.codex', 'auth.json');
  const tools = await aiTools({ home, platform: 'win32', dirs: [claudeDir, codexDir], claudeStatus: async () => null });
  const claude = tools.find(t => t.id === 'claude'), codex = tools.find(t => t.id === 'codex');
  assert.equal(claude.installed, true); assert.equal(claude.signedIn, true); assert.equal(claude.needs, undefined);
  assert.equal(claude.signIn, powershellCall(join(claudeDir, 'claude.exe')));
  assert.equal(codex.installed, true); assert.equal(codex.signedIn, true);
  assert.equal(codex.signIn, `${powershellCall(join(codexDir, 'codex.exe'))} login`);
});

test('PowerShell calls quote the path; app CLIs are recognised by their folder', () => {
  assert.equal(powershellCall("C:\\Users\\o'neil\\claude.exe"), "& 'C:\\Users\\o''neil\\claude.exe'");
  assert.equal(windowsAppCli('C:\\Users\\a\\AppData\\Roaming\\Claude\\claude-code\\2.1.345\\x\\claude.exe'), true);
  assert.equal(windowsAppCli('C:\\Program Files\\WindowsApps\\OpenAI.Codex_1\\app\\resources\\codex.exe'), true);
  assert.equal(windowsAppCli('C:\\Users\\a\\.local\\bin\\claude.exe'), false);
});
