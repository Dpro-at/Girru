'use strict';
// Only the page of this computer's own Girru learns where a dropped file lives.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const read = name => fs.readFileSync(path.join(__dirname, '..', 'src', name), 'utf8');

function mediaPath(answer) {
  let app, asked = 0;
  const electron = {
    contextBridge: { exposeInMainWorld: (name, api) => { if (name === 'dproApp') app = api; } },
    ipcRenderer: { sendSync: channel => { assert.equal(channel, 'dpro:own-page'); return answer; }, invoke() {}, on() {}, send() {} },
    webUtils: { getPathForFile: () => { asked++; return '/films/a.mp4'; } },
  };
  vm.runInNewContext(read('preload.cjs'), { require: () => electron, window: { location: { protocol: 'http:' }, addEventListener() {} }, document: { addEventListener() {}, documentElement: { dataset: {}, classList: { add() {} }, setAttribute() {} } }, process, console });
  return { value: app.mediaPath({}), asked };
}
test('the own page gets the place of the file', () => assert.deepEqual(mediaPath(true), { value: '/films/a.mp4', asked: 1 }));
test('any other page gets nothing', () => { for (const no of [false, undefined, null, 'true']) assert.deepEqual(mediaPath(no), { value: '', asked: 0 }); });
test('the app decides with its strict page check', () => {
  const src = read('main.cjs'), body = /function fromVaultPage\(event\) \{[\s\S]*?\n\}/.exec(src)[0];
  assert.match(src, /ipcMain\.on\('dpro:own-page', event => \{ event\.returnValue = fromVaultPage\(event\); \}\)/);
  const check = (origin, url, frame) => { const mainFrame = { url }, webContents = { mainFrame }; return vm.runInNewContext(`${body};fromVaultPage(event)`, { runtime: {}, appOrigin: origin, mainWindow: { webContents }, event: { sender: webContents, senderFrame: frame ?? mainFrame }, URL }); };
  const own = 'http://127.0.0.1:4100', far = 'https://girru.example';
  assert.equal(check(own, `${own}/`), true); assert.equal(check(far, `${far}/`), false); assert.equal(check(own, `${far}/`), false); assert.equal(check(own, `${own}/`, { url: `${own}/` }), false);
});
