// PUSH-01: the relay hands a sealed notice to Apple or Google for a phone that is away, keeps
// nothing, and says when a token is dead. Fake Apple (HTTP/2) and Google (HTTP) servers on 127.0.0.1.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer as createH2 } from 'node:http2';
import { createServer } from 'node:http';
import { generateKeyPairSync, verify } from 'node:crypto';
import { createRelay } from '../src/relay.ts';
import { createPushSender } from '../src/push.ts';
import { connect } from './helpers.mjs';

const TOKEN = 'ab'.repeat(32);
const NOTICE = 'g1.ntf.eyJmcm9tIjoiYyJ9.c2ln';

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}

async function fakeApple(answer = () => [200, '']) {
  const seen = [];
  const server = createH2();
  server.on('stream', (stream, headers) => {
    let body = '';
    stream.setEncoding('utf8');
    stream.on('data', (c) => { body += c; });
    stream.on('end', () => {
      seen.push({ headers, body: JSON.parse(body) });
      const [status, text] = answer(headers);
      stream.respond({ ':status': status, 'content-type': 'application/json' });
      stream.end(text);
    });
  });
  const port = await listen(server);
  return { seen, url: `http://127.0.0.1:${port}`, close: () => new Promise((r) => server.close(r)) };
}

async function start(push, options = {}) {
  const relay = createRelay({ port: 0, ...options }, [], push);
  const { port } = await relay.listen();
  return { relay, url: `ws://127.0.0.1:${port}/v1` };
}

const apnsKey = () => generateKeyPairSync('ec', { namedCurve: 'P-256' });

test('APNs: the sealed notice goes out with a signed token, a neutral alert and nothing else', async () => {
  const apple = await fakeApple();
  const { privateKey, publicKey } = apnsKey();
  const push = createPushSender({ apns: { keyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }), keyId: 'KEY0000001', teamId: 'TEAM000001', topic: 'dev.girru.app', liveHost: apple.url, devHost: apple.url } });
  const { relay, url } = await start(push);
  try {
    const computer = await connect(url);
    computer.sendFrame({ t: 'push', via: 'apns', token: TOKEN, env: NOTICE, ref: 'p1' });
    const answer = await computer.next((f) => f.t === 'pushed');
    assert.deepEqual(answer, { t: 'pushed', result: 'ok', ref: 'p1' });
    const [req] = apple.seen;
    assert.equal(req.headers[':path'], `/3/device/${TOKEN}`);
    assert.equal(req.headers['apns-topic'], 'dev.girru.app');
    assert.equal(req.headers['apns-push-type'], 'alert');
    assert.equal(req.body.g, NOTICE);
    assert.equal(req.body.aps['mutable-content'], 1);
    assert.doesNotMatch(JSON.stringify(req.body.aps), /ntf/, 'Apple sees only the neutral line');
    // The bearer token is a valid ES256 JWT by the configured key.
    const [h, c, s] = req.headers.authorization.replace(/^bearer /, '').split('.');
    assert.deepEqual(JSON.parse(Buffer.from(h, 'base64url')), { alg: 'ES256', kid: 'KEY0000001' });
    assert.equal(JSON.parse(Buffer.from(c, 'base64url')).iss, 'TEAM000001');
    assert.ok(verify('sha256', Buffer.from(`${h}.${c}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')));
  } finally { await relay.close(); await apple.close(); }
});

test('APNs: a dead token is reported as gone so the computer forgets it', async () => {
  const apple = await fakeApple(() => [410, JSON.stringify({ reason: 'Unregistered' })]);
  const { privateKey } = apnsKey();
  const push = createPushSender({ apns: { keyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }), keyId: 'KEY0000001', teamId: 'TEAM000001', topic: 'dev.girru.app', liveHost: apple.url, devHost: apple.url } });
  const { relay, url } = await start(push);
  try {
    const computer = await connect(url);
    computer.sendFrame({ t: 'push', via: 'apns-dev', token: TOKEN, env: NOTICE });
    assert.equal((await computer.next((f) => f.t === 'pushed')).result, 'gone');
  } finally { await relay.close(); await apple.close(); }
});

test('FCM: a data-only message with the notice; the service-account token is fetched once', async () => {
  const seen = [];
  let tokenCalls = 0;
  const google = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      if (req.url === '/token') { tokenCalls++; res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ access_token: 'at-1', expires_in: 3600 })); }
      seen.push({ auth: req.headers.authorization, body: JSON.parse(body) });
      res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}');
    });
  });
  const port = await listen(google);
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const account = JSON.stringify({ client_email: 'relay@example.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }), project_id: 'girru-test' });
  const push = createPushSender({ fcm: { serviceAccountJson: account, tokenUrl: `http://127.0.0.1:${port}/token`, sendUrl: `http://127.0.0.1:${port}/send` } });
  const { relay, url } = await start(push);
  try {
    const computer = await connect(url);
    const fcmToken = 'fcm:' + 'x'.repeat(40);
    for (const ref of ['a', 'b']) {
      computer.sendFrame({ t: 'push', via: 'fcm', token: fcmToken, env: NOTICE, ref });
      assert.equal((await computer.next((f) => f.t === 'pushed' && f.ref === ref)).result, 'ok');
    }
    assert.equal(tokenCalls, 1);
    assert.equal(seen[0].auth, 'Bearer at-1');
    assert.deepEqual(seen[0].body.message.data, { g: NOTICE });
    assert.equal(seen[0].body.message.notification, undefined, 'no visible text for Google');
  } finally { await relay.close(); await new Promise((r) => google.close(r)); }
});

test('push is refused when off, malformed, not a notice, or flooded', async () => {
  const off = await start(null);
  try {
    const c = await connect(off.url);
    c.sendFrame({ t: 'push', via: 'apns', token: TOKEN, env: NOTICE });
    assert.equal((await c.next((f) => f.t === 'pushed')).result, 'off');
  } finally { await off.relay.close(); }

  let calls = 0;
  const { relay, url } = await start(async () => { calls++; return 'ok'; }, { pushesPerMinute: 2 });
  try {
    const c = await connect(url);
    for (const bad of [
      { t: 'push', via: 'mail', token: TOKEN, env: NOTICE },
      { t: 'push', via: 'apns', token: 'not-hex', env: NOTICE },
      { t: 'push', via: 'apns', token: TOKEN, env: 'g1.msg.abc.def' },
      { t: 'push', via: 'apns', token: TOKEN, env: 'g1.ntf.' + 'a'.repeat(3500) },
    ]) {
      c.sendFrame(bad);
      assert.equal((await c.next((f) => f.t === 'error')).t, 'error');
    }
    for (let i = 0; i < 2; i++) { c.sendFrame({ t: 'push', via: 'apns', token: TOKEN, env: NOTICE }); await c.next((f) => f.t === 'pushed'); }
    c.sendFrame({ t: 'push', via: 'apns', token: TOKEN, env: NOTICE });
    assert.equal((await c.next((f) => f.t === 'error')).code, 'rate_limited');
    assert.equal(calls, 2);
  } finally { await relay.close(); }
});
