// GIF-01: the relay's GIF search adds its key, forces rating "g", answers only ids/titles, and limits each client.
// Uses an injected fetch: nothing leaves the machine.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGifSearch } from '../src/gif.ts';

function call(handler, url, { method = 'GET', ip = '203.0.113.5', headers = {} } = {}) {
  return new Promise((resolve) => {
    const req = { url, method, headers, socket: { remoteAddress: ip } };
    const res = { status: 0, writeHead(s) { this.status = s; }, end(body) { resolve({ handled: true, status: this.status, body: body ? JSON.parse(body) : null }); } };
    if (!handler(req, res)) resolve({ handled: false });
  });
}

test('search: key added, safe rating, only ids and titles back', async () => {
  const seen = [];
  const handler = createGifSearch({ apiKey: 'SECRETKEY', fetchImpl: async (url) => { seen.push(url); return new Response(JSON.stringify({ data: [{ id: 'abcDEF123', title: 'Yay', rating: 'g', user: { name: 'x' }, images: {} }, { id: 'no good', title: 'bad' }, { id: 'pg13abcd', rating: 'pg-13' }] })); } });
  const r = await call(handler, '/v1/gif/search?q=high%0Afive');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { data: [{ id: 'abcDEF123', title: 'Yay', rating: 'g' }] });
  assert.equal(seen[0], 'https://api.giphy.com/v1/gifs/search?api_key=SECRETKEY&q=high%20five&limit=6&rating=g');
});

test('other paths pass through; bad input and upstream trouble get short answers', async () => {
  const handler = createGifSearch({ apiKey: 'K', fetchImpl: async () => new Response('x', { status: 500 }) });
  assert.deepEqual(await call(handler, '/health'), { handled: false });
  assert.equal((await call(handler, '/v1/gif/search?q=')).status, 400);
  assert.equal((await call(handler, '/v1/gif/search?q=a', { method: 'POST' })).status, 405);
  assert.equal((await call(handler, '/v1/gif/search?q=a')).status, 502);
});

test('each client has an hourly budget; the proxy header counts only when trusted', async () => {
  let t = 0;
  const ok = async () => new Response(JSON.stringify({ data: [] }));
  const handler = createGifSearch({ apiKey: 'K', perHour: 2, fetchImpl: ok, now: () => t });
  assert.equal((await call(handler, '/v1/gif/search?q=a')).status, 200);
  assert.equal((await call(handler, '/v1/gif/search?q=a')).status, 200);
  assert.equal((await call(handler, '/v1/gif/search?q=a')).status, 429);
  assert.equal((await call(handler, '/v1/gif/search?q=a', { ip: '198.51.100.7' })).status, 200);
  assert.equal((await call(handler, '/v1/gif/search?q=a', { headers: { 'x-forwarded-for': '192.0.2.1' } })).status, 429, 'header ignored when not trusted');
  t = 3600_000;
  assert.equal((await call(handler, '/v1/gif/search?q=a')).status, 200, 'budget renews after an hour');
  const proxied = createGifSearch({ apiKey: 'K', perHour: 1, trustProxy: true, fetchImpl: ok, now: () => 0 });
  assert.equal((await call(proxied, '/v1/gif/search?q=a', { headers: { 'x-forwarded-for': 'spoof-1, 192.0.2.1' } })).status, 200);
  assert.equal((await call(proxied, '/v1/gif/search?q=a', { headers: { 'x-forwarded-for': 'spoof-2, 192.0.2.1' } })).status, 429, 'a client-made first entry does not give a new budget');
  assert.equal((await call(proxied, '/v1/gif/search?q=a', { headers: { 'x-forwarded-for': '192.0.2.2' } })).status, 200);
});

test('a whole-relay hourly cap protects the shared key; odd request paths never throw', async () => {
  const ok = async () => new Response(JSON.stringify({ data: [] }));
  const handler = createGifSearch({ apiKey: 'K', perHour: 10, totalPerHour: 2, fetchImpl: ok, now: () => 0 });
  assert.equal((await call(handler, '/v1/gif/search?q=a', { ip: '192.0.2.10' })).status, 200);
  assert.equal((await call(handler, '/v1/gif/search?q=a', { ip: '192.0.2.11' })).status, 200);
  assert.equal((await call(handler, '/v1/gif/search?q=a', { ip: '192.0.2.12' })).status, 429);
  for (const odd of ['//[', 'http://[::', '/v1/gif/search?q=%E0%A4%A', '*']) assert.doesNotThrow(() => handler({ url: odd, method: 'GET', headers: {}, socket: { remoteAddress: '192.0.2.13' } }, { writeHead() {}, end() {} }));
});
