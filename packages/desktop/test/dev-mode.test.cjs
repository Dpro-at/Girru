'use strict';
// Desktop dev mode: off in packaged apps, debounced source watching, Vite start guard.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { devMode, watchSources, startViteServer, copyRealProfile, installedProfile, DEFAULT_UI_PORT, IGNORED } = require('../src/dev-mode.cjs');

test('dev mode is only for the app run from source and asks for a valid port', () => {
  assert.equal(devMode({ packaged: true, env: { GIRRU_DESKTOP_DEV: '1' } }), null, 'a packaged app never turns it on');
  assert.equal(devMode({ packaged: false, env: {} }), null);
  assert.deepEqual(devMode({ packaged: false, env: { GIRRU_DESKTOP_DEV: '1' } }), { uiPort: DEFAULT_UI_PORT });
  assert.deepEqual(devMode({ packaged: false, env: { GIRRU_DESKTOP_DEV: '1', GIRRU_DEV_UI_PORT: '45000' } }), { uiPort: 45000 });
  for (const bad of ['80', 'abc', '65535']) assert.throws(() => devMode({ packaged: false, env: { GIRRU_DESKTOP_DEV: '1', GIRRU_DEV_UI_PORT: bad } }));
});

test('a burst of saves calls back once, and build output or data files never trigger it', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'girru-dev-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const calls = [];
  const close = watchSources({ dirs: [dir], debounceMs: 150, onChange: files => calls.push(files) });
  t.after(close);
  await new Promise(r => setTimeout(r, 100));
  fs.writeFileSync(path.join(dir, 'a.ts'), '1'); fs.writeFileSync(path.join(dir, 'b.ts'), '2');
  await new Promise(r => setTimeout(r, 600));
  assert.equal(calls.length, 1);
  assert.ok(calls[0].some(f => f.endsWith('a.ts')) && calls[0].some(f => f.endsWith('b.ts')));
  for (const name of ['node_modules/x.js', 'dist/app.js', '.data/agent-player.db', 'server.log', 'test/a.test.mjs']) assert.ok(IGNORED.test(name), name);
  assert.ok(!IGNORED.test('src/api/server.ts'));
});

test('the live UI server refuses a port that is already taken', async t => {
  const busy = http.createServer((_q, s) => s.end('x'));
  await new Promise(r => busy.listen(0, '127.0.0.1', r)); t.after(() => busy.close());
  await assert.rejects(startViteServer({ coreUiDir: os.tmpdir(), port: busy.address().port }), /already in use/);
});

test('dev mode on real data works on a copy and points it at its own workspace', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'girru-real-copy-'));
  try {
    const source = path.join(root, 'Dpro'), target = path.join(root, 'copy');
    const ws = path.join(source, 'workspaces', 'w1');
    fs.mkdirSync(path.join(ws, '.data'), { recursive: true });
    fs.writeFileSync(path.join(ws, '.data', 'db.sqlite'), 'original');
    fs.mkdirSync(path.join(source, 'Cache')); fs.writeFileSync(path.join(source, 'Cache', 'x'), 'cache');
    fs.writeFileSync(path.join(source, 'workspace.json'), JSON.stringify({ dir: ws, newWorkspace: true }));
    fs.writeFileSync(path.join(source, 'workspace-discovery.json'), JSON.stringify([{ dir: ws }]));
    fs.mkdirSync(path.join(source, 'device-custody')); fs.writeFileSync(path.join(source, 'device-custody', 'device-vault.bin'), 'keys and account connection');
    fs.mkdirSync(path.join(source, 'device-witness-metadata')); fs.writeFileSync(path.join(source, 'device-witness-metadata', 'anchor'), 'witness');

    assert.deepEqual(copyRealProfile({ source, target }), { copied: true });
    const saved = JSON.parse(fs.readFileSync(path.join(target, 'workspace.json'), 'utf8'));
    assert.equal(saved.dir, path.join(target, 'workspaces', 'w1'), 'the copy opens its own workspace, never the original');
    assert.equal(saved.newWorkspace, true);
    assert.equal(fs.readFileSync(path.join(saved.dir, '.data', 'db.sqlite'), 'utf8'), 'original');
    assert.equal(fs.existsSync(path.join(target, 'Cache')), false, 'caches are left out');
    assert.equal(fs.existsSync(path.join(target, 'workspace-discovery.json')), false, 'the saved list naming the original is left out');
    assert.equal(fs.existsSync(path.join(target, 'device-custody')), false, 'the computer keys and account connection stay with the installed app');
    assert.equal(fs.existsSync(path.join(target, 'device-witness-metadata')), false, 'the computer witness stays with the installed app');
    assert.equal(fs.readFileSync(path.join(source, 'device-custody', 'device-vault.bin'), 'utf8'), 'keys and account connection', 'the original vault is untouched');

    fs.writeFileSync(path.join(saved.dir, '.data', 'db.sqlite'), 'changed in dev');
    assert.deepEqual(copyRealProfile({ source, target }), { copied: false }, 'the copy is kept between runs');
    assert.equal(fs.readFileSync(path.join(ws, '.data', 'db.sqlite'), 'utf8'), 'original', 'the original is never changed');
    assert.deepEqual(copyRealProfile({ source, target, refresh: true }), { copied: true });
    assert.equal(fs.readFileSync(path.join(target, 'workspaces', 'w1', '.data', 'db.sqlite'), 'utf8'), 'original', 'refresh copies the data again');

    fs.symlinkSync('host-123', path.join(source, 'SingletonLock'));
    assert.throws(() => copyRealProfile({ source, target, refresh: true }), /Quit the installed Girru first/);
    fs.rmSync(path.join(source, 'SingletonLock'));
    assert.throws(() => copyRealProfile({ source, target: path.join(source, 'inside') }), /folder of its own/);
    fs.writeFileSync(path.join(source, 'workspace.json'), JSON.stringify({ dir: path.join(root, 'elsewhere') }));
    assert.throws(() => copyRealProfile({ source, target, refresh: true }), /outside its own folder/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('the installed profile folder follows each system', () => {
  assert.equal(installedProfile({ platform: 'darwin', env: {}, home: '/Users/a' }), '/Users/a/Library/Application Support/Dpro');
  assert.equal(installedProfile({ platform: 'linux', env: {}, home: '/home/a' }), '/home/a/.config/Dpro');
  assert.equal(installedProfile({ platform: 'darwin', env: { GIRRU_REAL_PROFILE: '/tmp/p' }, home: '/Users/a' }), '/tmp/p');
});
