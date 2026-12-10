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
