// Board MH-I (approved 2026-11-30): the memory helper installs Ollama on the owner's click.
// Only from ollama.com over HTTPS; nothing runs before the signature check; Linux gets the
// official command for Girru's terminal. No network, no real install: fetch and programs are stubbed.
// Run: node --import tsx --test test/memory-runtime-install.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const I = await import(pathToFileURL(join(process.cwd(), 'src/memory/runtime-install.ts')).href);
const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ap-rt-install-')));
test.after(() => rmSync(dir, { recursive: true, force: true }));

const zipBytes = Buffer.from('fake zip bytes');
const okFetch = (calls) => async (url, init) => { calls.push({ url, redirect: init?.redirect });
  if (url === I.MAC_URL) return new Response(null, { status: 302, headers: { location: 'https://github.com/ollama/ollama/releases/download/v0/Ollama-darwin.zip' } });
  return new Response(zipBytes, { status: 200, headers: { 'content-length': String(zipBytes.length) } }); };
/** Stub programs: ditto unzips into a fake Ollama.app (or copies it), codesign / spctl answer `sig`. */
const programs = (log, sig = 0) => async (file, args) => { log.push([file.split('/').pop(), ...args.slice(0, 2)]);
  if (file.endsWith('ditto') && args[0] === '-x') { mkdirSync(join(args[3], 'Ollama.app', 'Contents', 'Resources'), { recursive: true }); writeFileSync(join(args[3], 'Ollama.app', 'Contents', 'Resources', 'ollama'), 'bin'); return { code: 0, stdout: '', stderr: '' }; }
  if (file.endsWith('ditto')) { mkdirSync(args[1], { recursive: true }); return { code: 0, stdout: '', stderr: '' }; }
  if (file.endsWith('codesign') || file.endsWith('spctl')) return { code: sig, stdout: '', stderr: '' };
  return { code: 1, stdout: '', stderr: '' }; };

test('macOS: downloads from ollama.com (HTTPS redirect), checks the signature, installs into the user Applications, then the helper goes on', async () => {
  const calls = [], log = []; let after = 0;
  const home = join(dir, 'home-ok'); mkdirSync(home, { recursive: true });
  I.resetRuntimeInstall();
  I.setRuntimeInstallDeps({ platform: 'darwin', fetch: okFetch(calls), tmpDir: () => dir, home: () => home, run: programs(log), afterInstall: () => after++ });
  assert.equal(I.installRuntime().phase, 'downloading');
  await I.runtimeInstallIdle();
  const s = I.runtimeInstallStatus();
  assert.equal(s.phase, 'done', JSON.stringify(s));
  assert.equal(after, 1);
  assert.equal(calls[0].url, I.MAC_URL); assert.equal(calls[0].redirect, 'manual');
  assert.match(calls[1].url, /^https:\/\/github\.com\//);
  assert.deepEqual(log.map((l) => l[0]), ['ditto', 'codesign', 'spctl', 'ditto'], 'unzip, check twice, then copy');
  assert.ok(existsSync(join(home, 'Applications', 'Ollama.app')));
});

test('a failed signature check installs nothing and says so; an http redirect is refused', async () => {
  const home = join(dir, 'home-bad'); mkdirSync(home, { recursive: true }); let after = 0;
  I.resetRuntimeInstall();
  I.setRuntimeInstallDeps({ platform: 'darwin', fetch: okFetch([]), tmpDir: () => dir, home: () => home, run: programs([], 1), afterInstall: () => after++ });
  I.installRuntime(); await I.runtimeInstallIdle();
  assert.equal(I.runtimeInstallStatus().phase, 'failed'); assert.equal(I.runtimeInstallStatus().error, 'signature');
  assert.equal(existsSync(join(home, 'Applications', 'Ollama.app')), false); assert.equal(after, 0);

  I.resetRuntimeInstall();
  I.setRuntimeInstallDeps({ platform: 'darwin', fetch: async () => new Response(null, { status: 302, headers: { location: 'http://evil.test/x.zip' } }), tmpDir: () => dir, home: () => home, run: programs([]), afterInstall: () => after++ });
  I.installRuntime(); await I.runtimeInstallIdle();
  assert.equal(I.runtimeInstallStatus().error, 'not_https'); assert.equal(after, 0);
});

test('Windows: the installer runs only with a valid signature that names Ollama', async () => {
  for (const [answer, want] of [['Valid|CN=Ollama Inc.', 'done'], ['NotSigned|', 'failed'], ['Valid|CN=Someone Else', 'failed']]) {
    const ran = []; I.resetRuntimeInstall();
    I.setRuntimeInstallDeps({ platform: 'win32', fetch: okFetch([]), tmpDir: () => dir, home: () => dir, afterInstall: () => {},
      run: async (file, args) => { ran.push(file.split(/[\\/]/).pop()); return file === 'powershell.exe' ? { code: 0, stdout: answer, stderr: '' } : { code: 0, stdout: '', stderr: '' }; } });
    I.installRuntime(); await I.runtimeInstallIdle();
    assert.equal(I.runtimeInstallStatus().phase, want, answer);
    assert.equal(ran.includes('OllamaSetup.exe'), want === 'done', 'the installer runs only after a good check');
  }
});

test('Linux: the official command for Girru\'s terminal, never run by Girru; other systems are not supported', () => {
  let fetched = 0; I.resetRuntimeInstall();
  I.setRuntimeInstallDeps({ platform: 'linux', fetch: async () => { fetched++; return new Response(''); } });
  const s = I.installRuntime();
  assert.equal(s.phase, 'terminal'); assert.equal(s.command, I.LINUX_COMMAND); assert.equal(fetched, 0);
  I.resetRuntimeInstall(); I.setRuntimeInstallDeps({ platform: 'freebsd' });
  assert.equal(I.installRuntime().error, 'unsupported');
  I.setRuntimeInstallDeps(null);
});
