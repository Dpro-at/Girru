// QSL-01 Q6: suite g2 for computer↔computer links (hybrid ECDH P-256 + ML-KEM-768).
// Protocol tests (g2↔g2, suite bound in signatures and transcript, tampering refused) and
// transport tests (opens g2 only with GIRRU_LINK_G2=on, answers g2 always, refuses g1 from a
// peer that has spoken g2, what goes to the relay is only ciphertext). Throwaway keys and
// folders; no network.
// Run: node --import tsx --test test/qsl-link-g2.test.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'ap-q6-'));
process.env.AGENT_PLAYER_DATA_DIR = join(dir, '.data');
delete process.env.GIRRU_LINK_G2;
after(() => rmSync(dir, { recursive: true, force: true }));

const E = await import('../src/phone/protocol/e2e.ts');
const { ComputerTransport } = await import('../src/devices/transport.ts');
const { createIdentity, publicKeyText, ProtocolError } = E;

const g2Pair = (a, b) => {
  const first = E.startHandshakeG2(a, b.id);
  const answer = E.answerHandshakeG2(b, a.publicKey, first.env);
  return { first, answer, sender: E.finishHandshakeG2(first.pending, b.publicKey, answer.env), receiver: answer.session };
};
const reason = (r) => (e) => e instanceof ProtocolError && e.reason === r;
const parts = (env) => env.split('.');
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const json = (p) => JSON.parse(Buffer.from(p, 'base64url').toString('utf8'));

test('g2 ↔ g2: both sides derive one session; messages are g2.msg and open only there', () => {
  const a = createIdentity(), b = createIdentity();
  const { first, answer, sender, receiver } = g2Pair(a, b);
  assert.match(first.env, /^g2\.hs1\./); assert.match(answer.env, /^g2\.hs2\./);
  assert.equal(json(parts(first.env)[2]).suite, 'g2');
  assert.equal(Buffer.from(json(parts(first.env)[2]).kem, 'base64url').length, 1184, 'ML-KEM-768 public key in the hello');
  assert.equal(Buffer.from(json(parts(answer.env)[2]).kemct, 'base64url').length, 1088, 'ML-KEM-768 ciphertext in the reply');
  assert.equal(sender.id, receiver.id); assert.equal(sender.suite, 'g2');
  assert.deepEqual(sender.sendKey, receiver.recvKey); assert.deepEqual(sender.recvKey, receiver.sendKey);
  const env = E.seal(sender, 'hello over g2');
  assert.match(env, /^g2\.msg\./);
  assert.equal(E.open(receiver, env).toString(), 'hello over g2');
  // A g1 session never opens a g2 message, and a g2 message relabelled g1 does not open either.
  assert.throws(() => E.open(receiver, env.replace(/^g2\./, 'g1.')), reason('bad_format'));
  // The g2 keys differ from what a g1 handshake over the same ECDH alone would give.
  const g1 = E.answerHandshake(b, a.publicKey, E.startHandshake(a, b.id).env).session;
  assert.notDeepEqual(g1.sendKey, receiver.sendKey);
});

test('the suite is bound: a g2 hello sent as g1 (or the other way) fails its signature', () => {
  const a = createIdentity(), b = createIdentity();
  const first = E.startHandshakeG2(a, b.id);
  assert.throws(() => E.answerHandshake(b, a.publicKey, first.env.replace(/^g2\./, 'g1.')), reason('bad_signature'));
  const g1 = E.startHandshake(a, b.id);
  assert.throws(() => E.answerHandshakeG2(b, a.publicKey, g1.env.replace(/^g1\./, 'g2.')), reason('bad_signature'));
});

test('changed handshake parts are refused; an answer for another hello does not finish', () => {
  const a = createIdentity(), b = createIdentity();
  const first = E.startHandshakeG2(a, b.id);
  const [s, k, p, sig] = parts(first.env);
  const hello = json(p);
  const other = E.startHandshakeG2(a, b.id);
  // Another ML-KEM key swapped in: the signature no longer matches.
  const swapped = `${s}.${k}.${b64({ ...hello, kem: json(parts(other.env)[2]).kem })}.${sig}`;
  assert.throws(() => E.answerHandshakeG2(b, a.publicKey, swapped), reason('bad_signature'));
  const answer = E.answerHandshakeG2(b, a.publicKey, first.env);
  const [s2, k2, p2, sig2] = parts(answer.env);
  const reply = json(p2);
  const ct = Buffer.from(reply.kemct, 'base64url'); ct[5] ^= 1;
  assert.throws(() => E.finishHandshakeG2(first.pending, b.publicKey, `${s2}.${k2}.${b64({ ...reply, kemct: ct.toString('base64url') })}.${sig2}`), reason('bad_signature'));
  assert.throws(() => E.finishHandshakeG2(other.pending, b.publicKey, answer.env), reason('bad_format'));
  // A stranger's key cannot answer.
  const c = createIdentity();
  assert.throws(() => E.finishHandshakeG2(first.pending, c.publicKey, answer.env), reason('bad_signature'));
});

function transport(identity, peer) {
  const membership = { identity, workspace: 'synthetic-workspace', current: async () => ({ epoch: 1 }), authority: { testOnly: false, permitRelay: () => true, fresh: () => true }, repo: { peers: async () => [], peer: async () => ({ peer_id: peer.id, public_key: publicKeyText(peer.publicKey), revoked: 0, epoch: 1 }) }, direct: async () => null, joiningHosts: () => [], pairingMailboxes: () => [] };
  const value = new ComputerTransport(membership, 'ws://127.0.0.1:1', async () => {}, undefined, async () => 1);
  value.wanted = true;
  return value;
}

test('transport: g2 only with the switch; once a peer spoke g2, its g1 hello is refused; the relay carries only ciphertext', async () => {
  const a = createIdentity(), b = createIdentity();
  const wire = [];
  const toB = [], toA = [];
  const routeA = { key: 'relay', path: 'relay', send: (_p, env) => { wire.push(env); toB.push(env); return true; } };
  const routeB = { key: 'relay', path: 'relay', send: (_p, env) => { wire.push(env); toA.push(env); return true; } };
  // Off (default): a g1 hello.
  let left = transport(a, b), right = transport(b, a);
  try {
    await left.connectOn(b.id, routeA);
    assert.match(toB.shift(), /^g1\.hs1\./);
  } finally { left.stop(); right.stop(); }
  process.env.GIRRU_LINK_G2 = 'on';
  try {
    left = transport(a, b); right = transport(b, a);
    await left.connectOn(b.id, routeA);
    const hs1 = toB.shift(); assert.match(hs1, /^g2\.hs1\./);
    await right.frame({ t: 'msg', from: a.id, env: hs1 }, routeB);
    const hs2 = toA.shift(); assert.match(hs2, /^g2\.hs2\./);
    await left.frame({ t: 'msg', from: b.id, env: hs2 }, routeA);
    const ls = left.sessions.get('relay|' + b.id), rs = right.sessions.get('relay|' + a.id);
    assert.equal(ls.id, rs.id); assert.equal(ls.suite, 'g2'); assert.equal(rs.suite, 'g2');
    // Kept for later starts.
    const file = join(dir, '.data', 'devices', 'link-suites.json');
    assert.ok(existsSync(file)); assert.ok(JSON.parse(readFileSync(file, 'utf8')).g2.includes(a.id));
    // A g1 hello from the same peer is now a downgrade.
    await assert.rejects(right.frame({ t: 'msg', from: a.id, env: E.startHandshake(a, b.id).env }, routeB), /computer_downgrade_refused/);
    // A fresh process remembers it too.
    const again = transport(b, a);
    try { await assert.rejects(again.frame({ t: 'msg', from: a.id, env: E.startHandshake(a, b.id).env }, routeB), /computer_downgrade_refused/); } finally { again.stop(); }
    // A g1 answer to a g2 hello is refused.
    await left.connectOn(b.id, routeA, true);
    toB.length = 0;
    await assert.rejects(left.frame({ t: 'msg', from: b.id, env: E.answerHandshake(b, a.publicKey, E.startHandshake(a, b.id).env).env }, routeA), /computer_handshake_suite_mismatch|computer_unsolicited_handshake/);
    // What reaches the relay: suite.kind.base64url.base64url only; no message text.
    const secret = 'synthetic-control-body-q6';
    wire.push(E.seal(ls, secret));
    for (const env of wire) {
      assert.match(env, /^g[12]\.(hs1|hs2|msg)\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
      assert.ok(!env.includes(secret));
      assert.ok(!Buffer.from(env.split('.')[3], 'base64url').toString('latin1').includes(secret));
    }
  } finally { delete process.env.GIRRU_LINK_G2; left.stop(); right.stop(); }
});

test('switch off on the answering side: a g2 hello is still answered, but no lock is kept', async () => {
  const a = createIdentity(), b = createIdentity();
  const toA = [];
  const right = transport(b, a);
  try {
    await right.frame({ t: 'msg', from: a.id, env: E.startHandshakeG2(a, b.id).env }, { key: 'relay', path: 'relay', send: (_p, env) => { toA.push(env); return true; } });
    assert.match(toA[0], /^g2\.hs2\./);
    assert.ok(!right.g2Peers.has(a.id));
    await right.frame({ t: 'msg', from: a.id, env: E.startHandshake(a, b.id).env }, { key: 'relay', path: 'relay', send: (_p, env) => { toA.push(env); return true; } });
    assert.match(toA[1], /^g1\.hs2\./, 'an older-suite hello still works while the owner has not turned g2 on');
  } finally { right.stop(); }
});

// Mohamed, 2026-12-10: g2 on from the start for new profiles; older g1 computers keep working.
const defaultsFile = () => join(dir, '.data', 'profile-defaults.json');
const relayTo = (box) => ({ key: 'relay', path: 'relay', send: (_p, env) => { box.push(env); return true; } });
/** A computer on an older Girru: it never opens g2 and, as that code did, answers anything it cannot read with its own g1 hello. */
function olderComputer(identity, peer) {
  const t = transport(identity, peer);
  t.opensG2 = () => false;
  const frame = t.frame.bind(t);
  t.frame = async (f, route) => { if (typeof f.env === 'string' && f.env.startsWith('g2.')) { await t.connectOn(f.from, route); return; } return frame(f, route); };
  return t;
}
const pairOrdered = (lower) => { for (;;) { const a = createIdentity(), b = createIdentity(); if ((a.id < b.id) === lower) return [a, b]; } };

test('new profile: g2 without any switch; GIRRU_LINK_G2=off keeps g1', async () => {
  const { writeFileSync, mkdirSync } = await import('node:fs');
  mkdirSync(join(dir, '.data'), { recursive: true });
  writeFileSync(defaultsFile(), JSON.stringify({ v: 1, linkG2: true }));
  const a = createIdentity(), b = createIdentity(), toB = [];
  let left = transport(a, b);
  try { await left.connectOn(b.id, relayTo(toB)); assert.match(toB.shift(), /^g2\.hs1\./); } finally { left.stop(); }
  process.env.GIRRU_LINK_G2 = 'off';
  left = transport(a, b);
  try { await left.connectOn(b.id, relayTo(toB)); assert.match(toB.shift(), /^g1\.hs1\./); } finally { delete process.env.GIRRU_LINK_G2; left.stop(); rmSync(defaultsFile()); }
});

for (const lower of [true, false]) test(`g2 ↔ older g1 computer (${lower ? 'lower' : 'higher'} id opens): a g1 session, no lock; g2 again later`, async () => {
  process.env.GIRRU_LINK_G2 = 'on';
  const [a, b] = pairOrdered(lower), toA = [], toB = [];
  const left = transport(a, b), right = olderComputer(b, a);
  try {
    await left.connectOn(b.id, relayTo(toB));
    assert.match(toB[0], /^g2\.hs1\./);
    await right.frame({ t: 'msg', from: a.id, env: toB.shift() }, relayTo(toA));
    const hello = toA.shift(); assert.match(hello, /^g1\.hs1\./, 'the older computer answers with its own g1 hello');
    await left.frame({ t: 'msg', from: b.id, env: hello }, relayTo(toB));
    const reply = toB.shift(); assert.match(reply, /^g1\.hs2\./);
    await right.frame({ t: 'msg', from: a.id, env: reply }, relayTo(toA));
    const ls = left.sessions.get('relay|' + b.id), rs = right.sessions.get('relay|' + a.id);
    assert.ok(ls && rs); assert.equal(ls.id, rs.id); assert.notEqual(ls.suite, 'g2');
    assert.equal(E.open(rs, E.seal(ls, 'to the older computer')).toString(), 'to the older computer');
    assert.ok(!left.g2Peers.has(b.id), 'never spoke g2: no downgrade lock');
    // The next hello to it is g1 for a while, then g2 is tried again.
    await left.connectOn(b.id, relayTo(toB), true); assert.match(toB.shift(), /^g1\.hs1\./);
    left.g1Only.set(b.id, Date.now() - 1); left.handshakes.clear(); left.probes.clear();
    await left.connectOn(b.id, relayTo(toB), true); assert.match(toB.shift(), /^g2\.hs1\./);
  } finally { delete process.env.GIRRU_LINK_G2; left.stop(); right.stop(); }
});

test('a g2 hello that is never answered: after three tries g1 is opened; a peer that spoke g2 never falls back', async () => {
  process.env.GIRRU_LINK_G2 = 'on';
  const a = createIdentity(), b = createIdentity(), c = createIdentity(), toB = [];
  const left = transport(a, b);
  const expire = (peer) => { left.handshakes.get('relay|' + peer).at -= 10_000; };
  try {
    for (let i = 0; i < 3; i++) { await left.connectOn(b.id, relayTo(toB)); assert.match(toB.shift(), /^g2\.hs1\./); expire(b.id); }
    await left.connectOn(b.id, relayTo(toB)); assert.match(toB.shift(), /^g1\.hs1\./, 'older peer that ignores g2');
    // The downgrade lock stays per peer: a peer that has spoken g2 keeps getting g2, and its g1 hello is refused.
    const other = transport(a, c);
    try {
      other.g2Peers.add(c.id);
      for (let i = 0; i < 4; i++) { await other.connectOn(c.id, relayTo(toB)); assert.match(toB.shift(), /^g2\.hs1\./); other.handshakes.get('relay|' + c.id).at -= 10_000; }
      await assert.rejects(other.frame({ t: 'msg', from: c.id, env: E.startHandshake(c, a.id).env }, relayTo(toB)), /computer_downgrade_refused/);
    } finally { other.stop(); }
  } finally { delete process.env.GIRRU_LINK_G2; left.stop(); }
});

test('a g1 hello with a bad signature does not cancel the g2 hello or mark the peer older', async () => {
  process.env.GIRRU_LINK_G2 = 'on';
  const a = createIdentity(), b = createIdentity(), stranger = createIdentity(), toB = [];
  const left = transport(a, b);
  try {
    await left.connectOn(b.id, relayTo(toB)); assert.match(toB.shift(), /^g2\.hs1\./);
    // Signed by someone else's key but claiming to come from b.
    await assert.rejects(left.frame({ t: 'msg', from: b.id, env: E.startHandshake(stranger, a.id).env }, relayTo(toB)));
    assert.ok(!left.g1Only.has(b.id), 'not treated as an older computer');
    assert.equal(left.handshakes.get('relay|' + b.id)?.pending.suite, 'g2', 'the g2 hello is still waiting');
  } finally { delete process.env.GIRRU_LINK_G2; left.stop(); }
});
