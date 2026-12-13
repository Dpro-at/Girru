// QSL-01 Q6b: group documents (owner-membership snapshots, account membership, witness requests and
// answers) carry an ML-DSA-65 signature next to P-256; both must verify; per signing key, once a
// document was dual-signed a P-256-only one is refused. Throwaway keys and folders; no network.
// Run: node --import tsx --test test/qsl-group-signatures.test.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const dir = mkdtempSync(join(tmpdir(), 'ap-q6b-'));
process.env.AGENT_PLAYER_DATA_DIR = join(dir, '.data');
after(() => rmSync(dir, { recursive: true, force: true }));

const E = await import('../src/phone/protocol/e2e.ts');
const G = await import('../src/devices/group-signature.ts');
const { DeviceWitnessHost, createPinnedWitnessClient } = await import('../src/devices/witness.ts');
const seed = () => randomBytes(32).toString('base64url');
const signer = (dual = true) => ({ ...E.createIdentity(), pq: dual ? G.groupPqKey(seed()) : null });
const text = (id) => E.publicKeyText(id.publicKey);
let ctr = 0;
const doc = (from, to, body = { version: 1, generation: 1 }) => G.addGroupSignature(E.signCommand(from, to.id, ++ctr, JSON.stringify(body)), from);
/** What authority.refresh does: P-256 against the pinned authority key, then the ML-DSA part. */
function check(signed, authority, recipient) {
  const v = new E.CommandVerifier(recipient.id);
  v.addDevice(E.peerKey(text(authority)), { lifetimeDays: null });
  if (!v.verify(signed).ok) throw Error('computer_membership_signature_invalid');
  return G.checkGroupSignature(signed, text(authority));
}
const flip = (b64) => { const b = Buffer.from(b64, 'base64url'); b[b.length >> 1] ^= 1; return b.toString('base64url'); };

test('a dual-signed document is accepted and pins the ML-DSA key of that group key', () => {
  const host = signer(), me = E.createIdentity();
  const signed = doc(host, me);
  assert.equal(Buffer.from(signed.pq.sig, 'base64url').length, 3309, 'ML-DSA-65 signature');
  assert.equal(check(signed, host, me), 'dual');
  const locks = JSON.parse(readFileSync(join(dir, '.data', 'devices', 'group-signatures.json'), 'utf8')).locks;
  assert.equal(Object.keys(locks).length, 1);
  assert.equal(check(doc(host, me), host, me), 'dual', 'the next one too');
});

test('either signature changed, or the document changed: refused', () => {
  const host = signer(), me = E.createIdentity();
  check(doc(host, me), host, me);
  const good = doc(host, me);
  assert.throws(() => check({ ...good, sig: flip(good.sig) }, host, me), /computer_membership_signature_invalid|computer_group_signature_invalid/);
  assert.throws(() => check({ ...good, pq: { ...good.pq, sig: flip(good.pq.sig) } }, host, me), /computer_group_signature_invalid/);
  assert.throws(() => check({ ...good, body: good.body.replace('"generation":1', '"generation":2') }, host, me), /computer_membership_signature_invalid/);
  // Another ML-DSA key with a valid signature of its own: not the pinned one.
  const other = G.groupPqKey(seed());
  assert.throws(() => check(G.addGroupSignature({ ...good, pq: undefined }, { pq: other }), host, me), /computer_group_signature_key_changed/);
  assert.throws(() => check({ ...good, pq: { ...good.pq, extra: 1 } }, host, me), /computer_group_signature_invalid/);
  assert.throws(() => check({ ...good, pq: { key: E.publicKeyText(E.createIdentity().publicKey), sig: good.pq.sig } }, host, me), /computer_group_signature_invalid|key_changed/);
});

test('after the lock, a P-256-only document from that group key is refused; other groups are not affected', () => {
  const host = signer(), me = E.createIdentity();
  check(doc(host, me), host, me);
  const plain = E.signCommand(host, me.id, ++ctr, JSON.stringify({ version: 1 }));
  assert.throws(() => check(plain, host, me), /computer_group_signature_downgrade/);
  const { pq, ...stripped } = doc(host, me);
  assert.throws(() => check(stripped, host, me), /computer_group_signature_downgrade/);
  const otherGroup = signer(false);
  assert.equal(check(doc(otherGroup, me), otherGroup, me), 'p256');
});

test('a computer outside the group, without the group key, is refused even with both signatures', () => {
  const host = signer(), me = E.createIdentity(), outsider = signer();
  check(doc(host, me), host, me);
  const forged = doc(outsider, me);
  assert.throws(() => check({ ...forged, device: host.id }, host, me), /computer_membership_signature_invalid/);
  assert.throws(() => check(forged, host, me), /computer_membership_signature_invalid/);
});

test('an older computer that never dual-signed still works', () => {
  const oldHost = signer(false), me = E.createIdentity();
  for (let i = 0; i < 3; i++) assert.equal(check(doc(oldHost, me), oldHost, me), 'p256');
  // And a newer document read by an older verifier: the extra field is ignored by the P-256 check.
  const host = signer(), v = new E.CommandVerifier(me.id);
  v.addDevice(E.peerKey(text(host)), { lifetimeDays: null });
  assert.equal(v.verify(doc(host, me)).ok, true);
});

function witness(hostKey) {
  const states = new Map(); let seq = 0;
  const store = { read: async (d) => states.get(d) ?? null, compareAndAdvance: async (d, _e, n) => { states.set(d, n); }, nextSequence: async () => ++seq };
  return new DeviceWitnessHost(hostKey, store);
}
const clientFor = (id, host, hostKey, start = 0) => { let n = start; return createPinnedWitnessClient(id, text(hostKey), (c) => host.handle(c), async () => ++n); };

test('witness: requests and answers dual-signed; a downgrade either way is refused; older ends still work', async () => {
  const wKey = signer(), host = witness(wKey), device = signer();
  host.authorize(text(device));
  const client = clientFor(device, host, wKey);
  const a = await client.read(device.id, 'n1');
  assert.deepEqual(a.anchor, { generation: 0, sequence: 0 });
  await client.advance(device.id, { generation: 1, sequence: 1, membershipHash: 'a'.repeat(64) }, a.anchor, 'n2');
  // The witness now answers without ML-DSA (a replaced or older witness with the same P-256 key): refused.
  const downgraded = witness({ ...wKey, pq: null });
  downgraded.authorize(text(device));
  await assert.rejects(clientFor(device, downgraded, wKey).read(device.id, 'n3'), /computer_group_signature_downgrade/);
  // The device sends a P-256-only request after it had dual-signed: refused by the witness.
  await assert.rejects(clientFor({ ...device, pq: null }, host, wKey, 100).read(device.id, 'n4'), /computer_group_signature_downgrade/);
  // A computer the witness does not know is refused.
  await assert.rejects(clientFor(signer(), host, wKey).read(device.id, 'n5'), /computer_witness_proof_invalid|computer_witness_identity_changed/);
  // Older device and older witness (no ML-DSA keys at all) keep working with a newer other end.
  const oldDevice = signer(false); host.authorize(text(oldDevice));
  assert.deepEqual((await clientFor(oldDevice, host, wKey).read(oldDevice.id, 'n6')).anchor, { generation: 0, sequence: 0 });
  const oldKey = signer(false), oldWitness = witness(oldKey); oldWitness.authorize(text(device));
  assert.deepEqual((await clientFor(device, oldWitness, oldKey).read(device.id, 'n7')).anchor, { generation: 0, sequence: 0 });
});

test('a seed that is not 32 bytes is refused; no seed means P-256 only', () => {
  assert.equal(G.groupPqKey(undefined), null);
  assert.throws(() => G.groupPqKey('short'), /computer_group_pq_seed_invalid/);
  const a = G.groupPqKey('A'.repeat(43)), b = G.groupPqKey('A'.repeat(43));
  assert.equal(a.text, b.text, 'the same seed gives the same key after a restart');
});

test('pinned at setup: the confirmed ML-DSA key is locked before any document; a P-256-only or other-key document is refused', () => {
  const a = signer(), b = signer(), other = signer();
  G.pinGroupKey(text(a), { fingerprint: G.groupPqFingerprint(a.pq.text) }); // as from an owner invitation
  G.pinGroupKey(text(a), { text: a.pq.text }); // the same key again: nothing changes
  assert.throws(() => G.pinGroupKey(text(a), { text: other.pq.text }), /computer_group_signature_key_changed/);
  const plain = E.signCommand(a, b.id, ++ctr, JSON.stringify({ version: 1 }));
  assert.throws(() => G.checkGroupSignature(plain, text(a)), /computer_group_signature_downgrade/, 'no first-use window: already pinned');
  const swapped = G.addGroupSignature(E.signCommand(a, b.id, ++ctr, JSON.stringify({ version: 1 })), { ...a, pq: other.pq });
  assert.throws(() => G.checkGroupSignature(swapped, text(a)), /computer_group_signature_key_changed/);
  assert.equal(G.checkGroupSignature(doc(a, b), text(a)), 'dual');
  assert.throws(() => G.pinGroupKey(text(b), { fingerprint: 'not-a-hash' }), /computer_group_signature_invalid/);
  assert.throws(() => G.pinGroupKey(text(b), { text: text(b) }), /computer_group_signature_invalid/, 'a P-256 key is not an ML-DSA key');
});
