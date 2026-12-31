// DOWNLOADS-01: App Store › Downloads — wire contract, groups and the place (boards DL1–DL3).
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('../node_modules/react');
const { renderToStaticMarkup } = require('../node_modules/react-dom/server');
const { allowedRequest } = require('../src/session.ts');
const { DOWNLOADS_PATH, DOWNLOADS_RESTORE_PATH, downloadActionPath, downloadsResponse, downloadRow } = require('../src/downloads-contract.js');
const { DownloadsPlace, downloadGroups, needsYou, rowLine, sizeWords } = require('../src/DownloadsPlace.tsx');

const row = (over = {}) => downloadRow({
  id: 'android-phone', name: 'Android phone for agents', publisher: 'Google', summary: 'Android tools and one phone system.', group: 'phones',
  licence: { id: 'android-sdk', words: 'Google terms in plain words.', terms: 'https://developer.android.com/studio/terms', accept: true },
  size: 3.1 * 1024 ** 3, state: 'available', usedBy: ['Computers'], ...over,
});

test('the window may read and act, never suggest; bodies are checked', () => {
  assert.equal(allowedRequest('GET', DOWNLOADS_PATH), true);
  assert.equal(allowedRequest('POST', downloadActionPath('android-phone', 'add'), { accept: true }), true);
  assert.equal(allowedRequest('POST', downloadActionPath('android-phone', 'add')), true);
  for (const a of ['pause', 'stop', 'forget', 'dismiss']) assert.equal(allowedRequest('POST', downloadActionPath('android-phone', a)), true, a);
  assert.equal(allowedRequest('POST', DOWNLOADS_RESTORE_PATH, { kept: 'android-phone-1797600000000' }), true);
  assert.equal(allowedRequest('POST', '/api/downloads/android-phone/suggest', { why: 'x' }), false);
  assert.equal(allowedRequest('POST', downloadActionPath('android-phone', 'add'), { accept: 'yes' }), false);
  assert.equal(allowedRequest('POST', downloadActionPath('android-phone', 'add'), { accept: true, url: 'https://x' }), false);
  assert.equal(allowedRequest('POST', '/api/downloads/../x/add'), false);
  assert.equal(allowedRequest('POST', DOWNLOADS_RESTORE_PATH, { kept: '../x' }), false);
  assert.equal(allowedRequest('DELETE', DOWNLOADS_PATH), false);
  assert.throws(() => downloadActionPath('../x', 'add'));
});

test('replies keep names, words and sizes; addresses and paths are dropped', () => {
  const out = downloadsResponse(DOWNLOADS_PATH, 200, { items: [{ ...row(), file: { url: 'https://dl.example/x.zip' }, folder: '/Users/x', licence: { words: 'w', terms: 'javascript:alert(1)' } }] });
  assert.equal(out.items.length, 1);
  assert.doesNotMatch(JSON.stringify(out), /dl\.example|\/Users|javascript/);
  assert.deepEqual(downloadsResponse(DOWNLOADS_PATH, 507, { code: 'space', error: 'Not enough space: 4 GB' }), { code: 'space' });
  assert.deepEqual(downloadsResponse(DOWNLOADS_PATH, 500, { code: 'weird' }), { code: 'unavailable' });
});

test('groups: Needs you, Downloading, On this computer, Can be downloaded', () => {
  const rows = [
    row({ id: 'asked-one', suggested: { by: 'Tester', why: 'To test the app on Android', at: '2026-12-18T10:00:00Z' } }),
    row({ id: 'going-one', state: 'downloading', received: 1024 ** 3 }),
    row({ id: 'paused-one', state: 'paused', received: 10 }),
    row({ id: 'here-one', state: 'added', group: 'pictures', size: 38 * 1024 ** 2 }),
    row({ id: 'later-one', state: 'checking', size: null }),
  ];
  assert.deepEqual(downloadGroups(rows).map(g => [g.key, g.rows.map(r => r.id)]), [
    ['needs', ['asked-one']], ['moving', ['going-one', 'paused-one']], ['here', ['here-one']], ['unavailable', ['later-one']],
  ]);
  assert.equal(needsYou(rows).length, 1);
  assert.equal(rowLine(rows[1]), 'Downloading · 32% of 3.1 GB');
  assert.equal(rowLine(rows[3]), 'Google · 38 MB');
  assert.equal(rowLine(rows[4]), 'Not ready yet: we are still checking it');
  assert.equal(sizeWords(512 * 1024), '1 MB');
});

test('the place: one main button, licence in plain words, the agent who asked', () => {
  const client = { request: async () => ({ status: 200, body: {} }) };
  const rows = [row({ suggested: { by: 'Tester', why: 'To test the app on Android', at: null } }), row({ id: 'team-pictures', name: 'Girru team pictures', publisher: 'Girru', group: 'pictures', state: 'added', size: 38 * 1024 ** 2, licence: { words: 'Ours.' } })];
  const html = renderToStaticMarkup(React.createElement(DownloadsPlace, { client, rows, failed: false, reload: () => {}, say: () => {}, onMenu: () => {} }));
  for (const words of ['Needs you', 'On this computer', 'Review', 'Tester suggests it', 'To test the app on Android', 'Google terms in plain words.', 'Download · 3.1 GB', 'Not now', 'Read the publisher&#x27;s terms']) assert.ok(html.includes(words), words);
  assert.equal((html.match(/class="primary"/g) || []).length, 1);
  assert.doesNotMatch(html, /border-inline-start|border-left/);
});

test('the place while reading and when it cannot read', () => {
  const client = { request: async () => ({ status: 200, body: {} }) };
  const reading = renderToStaticMarkup(React.createElement(DownloadsPlace, { client, rows: null, failed: false, reload: () => {}, say: () => {}, onMenu: () => {} }));
  assert.match(reading, /Reading Downloads/);
  const failed = renderToStaticMarkup(React.createElement(DownloadsPlace, { client, rows: null, failed: true, reload: () => {}, say: () => {}, onMenu: () => {} }));
  assert.match(failed, /could not be read/);
});

test('DOWNLOADS-01: the Apple-chip voice engines use a complete Downloads copy only', async () => {
  const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os');
  const { APPLE_VOICE_MODELS, downloadedModel } = require('../scripts/apple-voice-models.cjs');
  const data = await fs.mkdtemp(path.join(os.tmpdir(), 'apple-voice-')), env = { AGENT_PLAYER_DATA_DIR: data };
  const m = APPLE_VOICE_MODELS.find(x => x.id === 'chatterbox-multilingual-v3'), kept = path.join(data, 'downloads', 'voice-' + m.id);
  for (const f of m.files) { const file = path.join(kept, 'files', f.path); await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, ''); await fs.truncate(file, f.size); }
  assert.equal(await downloadedModel(m.id, env), null, 'no item.json: not kept by Downloads');
  await fs.writeFile(path.join(kept, 'item.json'), JSON.stringify({ revision: 'other' }));
  assert.equal(await downloadedModel(m.id, env), null, 'another revision');
  await fs.writeFile(path.join(kept, 'item.json'), JSON.stringify({ revision: m.revision }));
  assert.deepEqual(await downloadedModel(m.id, env), { [m.repo]: path.join(kept, 'files'), 'mlx-community/S3TokenizerV2': path.join(kept, 'files', 's3-tokenizer') });
  await fs.truncate(path.join(kept, 'files', 'config.json'), 1);
  assert.equal(await downloadedModel(m.id, env), null, 'a file of another size');
  await fs.rm(data, { recursive: true, force: true });
});

test('characters have a direct download action that becomes Preview when installed', () => {
  const render = state => renderToStaticMarkup(React.createElement(DownloadsPlace, {
    rows: [row({ id: 'girru-characters-2d', group: 'characters', state, size: 38807522 })],
    initialFilter: 'characters', onAvatars() {},
  }));
  assert.match(render('available'), /dl-get[^>]*>Download · 37 MB/);
  assert.match(render('added'), /dl-get[^>]*>Preview characters/);
  assert.doesNotMatch(render('added'), /Download · 37 MB/);
  const set = state => renderToStaticMarkup(React.createElement(DownloadsPlace, {
    rows: [row({ id: 'avatar-set-midnight', name: 'Midnight', group: 'characters', managed: true, state, size: 53 * 1024 ** 2 })], initialFilter: 'characters', onAvatars() {},
  }));
  assert.match(set('available'), /dl-get[^>]*>Download · 53 MB/, 'an avatar set uses the same button');
  assert.match(set('added'), /dl-get[^>]*>Preview characters/);
});

test('device panel shows the download disk separately from RAM and guards low space', () => {
  const view = downloadsResponse(DOWNLOADS_PATH, 200, {
    device: { platform: 'darwin', arch: 'arm64', cpu: 'Apple M6', ram: 32 * 1024 ** 3, free: 0, serial: 'private' },
    items: [row({ needed: 250 * 1024 ** 2, platforms: ['darwin-arm64', 'unknown'] })],
  });
  assert.equal(view.device.serial, undefined);
  assert.deepEqual(view.items[0].platforms, ['darwin-arm64']);
  const html = free => renderToStaticMarkup(React.createElement(DownloadsPlace, { rows: view.items, device: { ...view.device, free } }));
  assert.match(html(0), /Apple M6/);
  assert.match(html(0), /32 GiB/);
  assert.match(html(0), /Free up at least 250 MiB/);
  assert.doesNotMatch(html(0), /Download ·/);
  assert.match(html(null), /Unknown/);
  assert.match(html(250 * 1024 ** 2), /Download ·/);
});

test('footer and Downloads show the same character and memory transfer progress', () => {
  const { DownloadsFooterStatus } = require('../src/DownloadsPlace.tsx');
  const rows = [row({ id: 'girru-characters-2d', name: 'Girru 2D characters', group: 'characters', state: 'downloading', size: 400, received: 200 }),
    row({ id: 'memory-helper', name: 'Memory helper model', group: 'girru', managed: true, state: 'downloading', size: 600, received: 300 })];
  const render = items => renderToStaticMarkup(React.createElement(DownloadsFooterStatus, { rows: items, compact: true, onOpen() {} }));
  assert.match(render(rows), /<span>50%<\/span>/);
  assert.match(render(rows), /Girru 2D characters/);
  assert.match(render(rows), /Memory helper model/);
  const page = renderToStaticMarkup(React.createElement(DownloadsPlace, { rows }));
  assert.equal((page.match(/<progress/g) ?? []).length, 2);
  assert.equal(render(rows.map(r => ({ ...r, state: 'added' }))), '');
});
