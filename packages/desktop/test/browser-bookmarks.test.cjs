'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createBookmarkStore, cleanTree } = require('../src/browser-bookmarks.cjs');

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'girru-bm-'));
const reply = (body, type, url) => ({ ok: true, url, headers: { get: n => n === 'content-type' ? type : null }, arrayBuffer: async () => Buffer.from(body) });

test('the bar and Other bookmarks keep folders two levels deep, web addresses only', async () => {
  const dir = temp(), store = createBookmarkStore({ profileDir: dir, fetch: null });
  assert.deepEqual(await store.view(), { bar: [], other: [], showBar: true });
  const v = await store.setTree({ bar: [{ type: 'link', name: 'Stripe', url: 'https://docs.stripe.com/' }, { type: 'folder', name: 'Clients', children: [{ type: 'link', name: '', url: 'https://www.acme.example/ads' }, { type: 'folder', name: 'Archive', children: [{ type: 'link', name: 'Old', url: 'https://old.example/' }] }] }], other: [{ type: 'link', name: 'Wiki', url: 'https://wiki.example/' }] });
  assert.equal(v.bar[1].children[0].name, 'acme.example', 'a missing name comes from the site');
  assert.equal(v.bar[1].children[1].children[0].url, 'https://old.example/');
  assert.deepEqual((await store.list()).map(b => b.where), ['Bookmarks bar', 'Bookmarks bar › Clients', 'Bookmarks bar › Clients › Archive', 'Other bookmarks']);
  assert.equal((await createBookmarkStore({ profileDir: dir, fetch: null }).view()).bar.length, 2, 'saved on disk');
  assert.throws(() => cleanTree({ bar: [{ type: 'link', url: 'javascript:alert(1)' }] }));
  assert.throws(() => cleanTree({ bar: [{ type: 'folder', children: [{ type: 'folder', children: [{ type: 'folder', children: [] }] }] }] }), /two levels/);
  assert.throws(() => cleanTree({ bar: Array.from({ length: 501 }, (_, i) => ({ type: 'link', url: `https://a${i}.example/` })) }), /Too many/);
  await store.setShowBar(false);
  assert.equal((await store.view()).showBar, false);
});

test('each bookmarked site gets its own icon once, and keeps it when moved', async () => {
  const seen = [];
  const store = createBookmarkStore({ profileDir: temp(), fetch: async u => { seen.push(u); return u.endsWith('/') ? reply('<html>', 'text/html', u) : reply('PNG', 'image/png', u); } });
  await store.setTree({ bar: [{ type: 'link', name: 'A', url: 'https://a.example/' }] });
  await new Promise(r => setTimeout(r, 30));
  const first = (await store.view()).bar[0];
  assert.match(first.icon, /^data:image\/png;base64,/);
  await store.setTree({ bar: [], other: [{ id: first.id, type: 'link', name: 'A', url: 'https://a.example/' }] });
  assert.equal((await store.view()).other[0].icon, first.icon);
  assert.deepEqual(seen, ['https://a.example/', 'https://a.example/favicon.ico'], 'fetched once');
});
