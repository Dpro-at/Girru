'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createStartStore, fetchIcon, iconAddress, searchUrl, SUGGESTED } = require('../src/browser-start.cjs');

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'girru-start-'));
const reply = (body, type, url) => ({ ok: true, url, headers: { get: () => type }, arrayBuffer: async () => Buffer.from(body) });
const settle = () => new Promise(r => setTimeout(r, 20));

test('the start page comes with the eight suggested shortcuts, each with a built-in icon', async () => {
  const store = createStartStore({ profileDir: temp(), fetch: null });
  const v = await store.view();
  assert.deepEqual(v.shortcuts.map(s => s.name), SUGGESTED.map(s => s[0]));
  assert.ok(v.shortcuts.every(s => s.builtin && !s.icon));
  assert.equal(v.searchEngine, 'google'); assert.equal(v.showShortcuts, true);
});

test('the owner reorders, renames, removes and adds; a new site fetches its own icon once', async () => {
  const dir = temp(), calls = [];
  const fetch = async url => { calls.push(url); return url === 'https://example.org/' ? reply('<html><link rel="icon" href="/i.png"></html>', 'text/html', url) : reply('PNG', 'image/png', url); };
  const store = createStartStore({ profileDir: dir, fetch });
  const [first, second] = (await store.view()).shortcuts;
  await store.setShortcuts([{ ...second }, { ...first, name: 'Mail' }, { name: '', url: 'https://example.org/' }]);
  await settle();
  const v = await store.view();
  assert.deepEqual(v.shortcuts.map(s => s.name), ['Google Ads', 'Mail', 'Example']);
  assert.equal(v.shortcuts[1].builtin, 'gmail', 'renaming keeps the built-in icon');
  assert.equal(v.shortcuts[2].icon, 'data:image/png;base64,' + Buffer.from('PNG').toString('base64'));
  assert.deepEqual(calls, ['https://example.org/', 'https://example.org/i.png']);
  // Saved on disk, read back by a fresh store.
  const again = await createStartStore({ profileDir: dir, fetch: null }).view();
  assert.equal(again.shortcuts.length, 3); assert.ok(again.shortcuts[2].icon);
  await assert.rejects(store.setShortcuts([{ name: 'x', url: 'javascript:alert(1)' }]));
  await assert.rejects(store.setShortcuts(Array(21).fill({ name: 'x', url: 'https://a.example/' })));
});

test('icons: only small real images, from the page’s own link or /favicon.ico', async () => {
  assert.equal(iconAddress('<link rel="shortcut icon" href="https://cdn.example/f.ico">', 'https://a.example/'), 'https://cdn.example/f.ico');
  assert.equal(iconAddress('<link rel="stylesheet" href="/s.css">', 'https://a.example/x'), 'https://a.example/favicon.ico');
  assert.equal(iconAddress('<link rel="icon" href="javascript:alert(1)">', 'https://a.example/'), 'https://a.example/favicon.ico');
  assert.equal(await fetchIcon(async u => u.endsWith('/') ? reply('<p>', 'text/html', u) : reply('<html>', 'text/html', u), 'https://a.example/'), null, 'an HTML page is not an icon');
  assert.equal(await fetchIcon(async u => reply(Buffer.alloc(60 * 1024), 'image/png', u), 'https://a.example/'), null, 'too big');
  assert.equal(await fetchIcon(async () => { throw Error('offline'); }, 'https://a.example/'), null);
});

test('search engine and show shortcuts are the owner’s choice', async () => {
  const store = createStartStore({ profileDir: temp(), fetch: null });
  await store.setSettings({ searchEngine: 'duckduckgo', showShortcuts: false });
  const v = await store.view();
  assert.equal(v.searchEngine, 'duckduckgo'); assert.equal(v.showShortcuts, false);
  assert.equal(store.searchUrl('a b'), 'https://duckduckgo.com/?q=a%20b');
  assert.equal(searchUrl('brave', 'x'), 'https://search.brave.com/search?q=x');
  await assert.rejects(store.setSettings({ searchEngine: 'evil' }));
});

test('icon fetches stay on public addresses, follow at most a few checked redirects and stop past the size limit', async () => {
  const mayLoad = async u => !/127\.0\.0\.1|169\.254/.test(u);
  const redirect = to => ({ ok: false, status: 302, headers: { get: n => n === 'location' ? to : null } });
  const seen = [];
  const fetch = async u => { seen.push(u); return u === 'https://a.example/' ? redirect('http://169.254.169.254/latest') : reply('x', 'image/png', u); };
  assert.equal(await fetchIcon(fetch, 'https://a.example/', mayLoad), data('x'), 'a private redirect is never followed; /favicon.ico is used');
  assert.ok(!seen.some(u => u.includes('169.254')));
  const big = { ok: true, status: 200, headers: { get: n => n === 'content-length' ? String(10 * 1024 * 1024) : 'image/png' }, arrayBuffer: async () => { throw Error('must not read'); } };
  assert.equal(await fetchIcon(async () => big, 'https://b.example/', mayLoad), null);
});
function data(text) { return 'data:image/png;base64,' + Buffer.from(text).toString('base64'); }
