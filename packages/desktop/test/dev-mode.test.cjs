'use strict';
// Desktop dev mode: off in packaged apps, debounced source watching, Vite start guard.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { devMode, watchSources, startViteServer, DEFAULT_UI_PORT, IGNORED } = require('../src/dev-mode.cjs');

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
