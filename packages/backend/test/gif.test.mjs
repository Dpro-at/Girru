// GIF-01: GIFs in agent replies. Only the search word leaves the computer (to Girru's relay, or GIPHY with the
// owner's own key); ids are checked; pictures come only from GIPHY's media hosts; humour decides emoji and GIFs.
// Uses an injected fetch: no request leaves the machine.
// Run: node --import tsx --test test/gif.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const backendDir = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'ap-gif-'));
process.chdir(dir);
process.env.HOME = dir;
process.env.AGENT_PLAYER_DATA_DIR = join(dir, 'data');
process.env.DATABASE_PATH = join(dir, 'data', 'agent-player.db');
const quiet = { log: console.log, error: console.error, warn: console.warn };
console.log = () => {}; console.error = () => {}; console.warn = () => {};
const giphy = await import(join(backendDir, 'src/services/gif/giphy.ts'));
const { gifSearchTool } = await import(join(backendDir, 'src/tools/core/gif-search.ts'));
const { humourStyle } = await import(join(backendDir, 'src/services/personality-library-profile.ts'));
const { DEFAULT_AGENT_TOOLS } = await import(join(backendDir, 'src/tools/grants.ts'));

test.after(() => {
  Object.assign(console, quiet);
  Object.keys(giphy.gifDeps).forEach((k) => delete giphy.gifDeps[k]);
  process.chdir(backendDir);
  rmSync(dir, { recursive: true, force: true });
});

function fake(handler) {
  const calls = [];
  giphy.gifDeps.fetchImpl = async (url, init) => { calls.push(String(url)); return handler(String(url), init); };
  return calls;
}
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

test('search goes to Girru\'s relay with only the cleaned word when there is no own key', async () => {
  giphy.gifDeps.ownKey = async () => null;
  const calls = fake(() => json({ data: [{ id: 'abcDEF123', title: 'Party Time GIF by Someone', rating: 'g' }, { id: 'bad id!', title: 'x' }, { id: 'pg13only', rating: 'pg-13' }] }));
  const hits = await giphy.searchGifs('u1', '  cele\nbrate  ');
  assert.deepEqual(hits, [{ id: 'abcDEF123', title: 'Party Time' }]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0], `${giphy.GIF_RELAY_SEARCH_URL}?q=cele%20brate`);
  assert.doesNotMatch(calls[0], /api_key|u1/);
});

test('with the owner\'s own key the computer asks GIPHY directly, safe rating only', async () => {
  giphy.gifDeps.ownKey = async () => 'K'.repeat(32);
  const calls = fake(() => json({ data: [] }));
  await giphy.searchGifs('u1', 'high five');
  assert.match(calls[0], /^https:\/\/api\.giphy\.com\/v1\/gifs\/search\?api_key=K{32}&q=high%20five&limit=6&rating=g$/);
});

test('network trouble is quiet: an empty list, never an error', async () => {
  giphy.gifDeps.ownKey = async () => null;
  fake(() => { throw new Error('offline'); });
  assert.deepEqual(await giphy.searchGifs('u1', 'yay'), []);
  fake(() => json({ code: 'limit' }, 429));
  assert.deepEqual(await giphy.searchGifs('u1', 'yay'), []);
  await assert.rejects(giphy.searchGifs('u1', '   '), /query_required/);
});

test('pictures: GIPHY media only, GIF bytes only, ids checked', async () => {
  giphy.clearGifCache();
  const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 2, 3]);
  const calls = fake(() => new Response(gif, { status: 200 }));
  assert.deepEqual(await giphy.fetchGif('abcDEF123'), gif);
  assert.equal(calls[0], 'https://media.giphy.com/media/abcDEF123/200.gif');
  await giphy.fetchGif('abcDEF123');
  assert.equal(calls.length, 1, 'second view comes from memory');
  assert.equal(await giphy.fetchGif('../etc'), null);
  fake(() => new Response('<html>', { status: 200 }));
  assert.equal(await giphy.fetchGif('otherID99'), null, 'not a GIF');
  const elsewhere = new Response(gif, { status: 200 });
  Object.defineProperty(elsewhere, 'url', { value: 'https://evil.example/x.gif' });
  fake(() => elsewhere);
  assert.equal(await giphy.fetchGif('thirdID77'), null, 'redirected off GIPHY');
});

test('gif_search tool returns ids and a GifCard example; nothing found means reply without one', async () => {
  giphy.gifDeps.ownKey = async () => null;
  fake(() => json({ data: [{ id: 'abcDEF123', title: 'Yay', rating: 'g' }] }));
  const r = await gifSearchTool.execute({ query: 'celebrate' }, { workspaceDir: dir, userId: 'u1' });
  assert.equal(r.error, undefined);
  assert.match(r.content[0].text, /"type":"GifCard","props":\{"id":"abcDEF123","title":"Yay"\}/);
  fake(() => json({ data: [] }));
  const none = await gifSearchTool.execute({ query: 'celebrate' }, { workspaceDir: dir, userId: 'u1' });
  assert.match(none.content[0].text, /without one/);
  assert.equal((await gifSearchTool.execute({ query: 'x' }, { workspaceDir: dir })).error, 'no_user');
});

test('humour decides emoji and GIFs; every agent has the tool', () => {
  assert.match(humourStyle('playful'), /GIF/);
  assert.match(humourStyle('light'), /do not add GIFs/);
  assert.match(humourStyle('off'), /none/);
  assert.ok(DEFAULT_AGENT_TOOLS.includes('gif_search'));
});
