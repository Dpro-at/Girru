// PHONE-JOIN-01: the owner allows or refuses a new computer from the phone.
//  - computer.pending lists only computers that are ready, with three numbers and the key (never the code), and marks them shown;
//  - computer.decide needs a computer this phone was shown, with the same key; Allow carries the picked number;
//  - Allow runs the same Allow as the Computers card (keepAdded: pin the shown key, open the handover window;
//    approveRequest for a computer that asked to join); a wrong number stops it; Not me runs the same No;
//  - the Computers card then says which phone answered.
// Throwaway DB and keys; the account service is a stub; no network.
// Run: node --import tsx --import ../../scripts/test-temp-root.mjs --test test/phone-computer-join.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';

const backendDir = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'ap-phone-join-'));
mkdirSync(join(dir, '.data'), { recursive: true });
process.chdir(dir);
process.env.HOME = dir;
process.env.AGENT_PLAYER_CONFIG_DIR = join(dir, 'cli-config');
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
process.env.NODE_ENV = 'test';
process.env.AGENT_PLAYER_BACKGROUND = 'off';
globalThis.WebSocket = class { constructor(url) { throw new Error(`no network in this test: ${url}`); } };
globalThis.fetch = async (url) => { throw new Error(`unexpected network call in test: ${url}`); };
const quiet = () => {};
console.log = quiet; console.info = quiet; console.warn = quiet;

const { getDatabase } = await import(join(backendDir, 'src/db/database.ts'));
const db = getDatabase();
await db.initialize();
db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status, email_verified) VALUES ('pj-owner', 'pj-owner@example.test', 'pj-owner', 'x', 'owner', 'active', 1)`).run();
db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status, email_verified) VALUES ('pj-member', 'pj-member@example.test', 'pj-member', 'x', 'user', 'active', 1)`).run();

const { runCommand } = await import(join(backendDir, 'src/phone/commands.ts'));
const R = await import(join(backendDir, 'src/accounts/runtime.ts'));
const { joinNumber, joinChoices } = await import(join(backendDir, 'src/accounts/protocol.ts'));
const runtime = R.dproAccountRuntime();

const joined = { deviceId: randomUUID(), label: 'MacBook Air', osFamily: 'macos', registeredAt: Date.now() - 60_000, publicKey: 'joined-key', checkCode: 'ABCD1234EFGH' };
const asking = { deviceId: randomUUID(), label: 'Office PC', osFamily: 'windows', publicKey: 'asking-key', expiresAt: Date.now() + 300_000, code: 'pictures-code', elsewhere: false };
const elsewhere = { deviceId: randomUUID(), label: 'Other', osFamily: 'linux', publicKey: 'k', code: null, elsewhere: true };

const calls = [];
function reset(state) {
  calls.length = 0;
  runtime.client = { request: async (op, body) => { calls.push(['service', op, body]); return {}; } };
  runtime.pairingStep = async () => {};
  runtime.pairAt = Date.now();
  runtime.pairState = state;
  runtime.stoppedJoins = [];
  runtime.phoneAnswers.clear();
  runtime.approveRequest = async (_a, input) => { calls.push(['approveRequest', input]); return { approved: true }; };
  runtime.denyRequest = async (_a, input) => { calls.push(['denyRequest', input]); return { denied: true }; };
  runtime.revokeDevice = async (_a, input) => { calls.push(['revokeDevice', input]); return {}; };
  // keepAdded stays the real one: it must pin exactly the shown key and open the handover window.
  runtime.savePin = async (id, key) => { calls.push(['savePin', id, key]); };
  runtime.syncRegistry = async () => {};
  runtime.openHandover = function (id) { calls.push(['openHandover', id]); this.handoverOpen.set(id, Date.now() + 10 * 60_000); };
}

const phone = (deviceId = 'pj-phone', ownerId = 'pj-owner') => ({ deviceId, ownerId, push: () => true, now: () => Date.now() });
const code = async (p) => { try { await p; return 'ok'; } catch (e) { return e.code ?? String(e); } };

test('pending lists only ready computers, with three numbers and the key, never the code', async () => {
  reset({ self: null, requests: [asking, elsewhere, { ...asking, deviceId: randomUUID(), code: null }], addedWithCode: [joined] });
  const r = await runCommand(phone(), { type: 'computer.pending' });
  assert.deepEqual(r.computers.map(c => [c.id, c.kind, c.choices, c.publicKey]), [[asking.deviceId, 'add', joinChoices('pictures-code'), 'asking-key'], [joined.deviceId, 'joined', joinChoices('ABCD1234EFGH'), 'joined-key']]);
  assert.ok(r.computers.every(c => c.code === undefined && c.choices.length === 3), 'the phone never gets the comparison code');
  assert.equal(r.computers[0].checkCode, undefined, 'a computer that asked to join has no check code');
  assert.equal(r.computers[1].checkCode, 'ABCD1234EFGH', 'a computer that joined shows its check code on both screens');
  assert.ok(r.computers[1].choices.includes(joinNumber('ABCD1234EFGH')));
  assert.equal(r.computers[1].label, 'MacBook Air');
  assert.match(r.computers[1].at, /^\d{4}-\d\d-\d\dT/);
  assert.equal(await code(runCommand(phone(), { type: 'computer.pending', extra: 1 })), 'bad_format');
});

test('Allow on a computer that joined with Google with the right number = the card’s Allow: shown key pinned, 10-minute handover', async () => {
  reset({ self: null, requests: [], addedWithCode: [joined] });
  await runCommand(phone(), { type: 'computer.pending' });
  const r = await runCommand(phone(), { type: 'computer.decide', id: joined.deviceId, allow: true, number: joinNumber(joined.checkCode), checkCode: joined.checkCode, publicKey: joined.publicKey });
  assert.deepEqual(r, { type: 'computer.decide', id: joined.deviceId, allowed: true, label: 'MacBook Air' });
  assert.deepEqual(calls.filter(c => c[0] !== 'service'), [['savePin', joined.deviceId, 'joined-key'], ['openHandover', joined.deviceId]]);
  const until = runtime.handoverOpen.get(joined.deviceId);
  assert.ok(until > Date.now() + 9 * 60_000 && until <= Date.now() + 10 * 60_000, 'same 10-minute window as the desktop Yes');
  const pairing = await runtime.pairing();
  assert.deepEqual(pairing.fromPhone.map(a => [a.deviceId, a.allowed]), [[joined.deviceId, true]]);
  assert.equal(pairing.fromPhone[0].label, 'MacBook Air');
});

test('Allow on a computer that asked to join = approveRequest with the picked number and the shown key', async () => {
  reset({ self: null, requests: [asking], addedWithCode: [] });
  await runCommand(phone(), { type: 'computer.pending' });
  await runCommand(phone(), { type: 'computer.decide', id: asking.deviceId, allow: true, number: 42, publicKey: asking.publicKey });
  assert.deepEqual(calls, [['approveRequest', { deviceId: asking.deviceId, number: 42, publicKey: 'asking-key', confirmed: true }]]);
});

test('Not me = the card’s No: deny the request, or remove the computer that joined', async () => {
  reset({ self: null, requests: [asking], addedWithCode: [joined] });
  await runCommand(phone(), { type: 'computer.pending' });
  await runCommand(phone(), { type: 'computer.decide', id: asking.deviceId, allow: false, publicKey: asking.publicKey });
  await runCommand(phone(), { type: 'computer.decide', id: joined.deviceId, allow: false, publicKey: joined.publicKey });
  assert.deepEqual(calls, [['denyRequest', { deviceId: asking.deviceId, confirmed: true }], ['revokeDevice', { deviceId: joined.deviceId, confirmed: true }]]);
});

test('a wrong number stops it: the computer that joined is removed, nothing pinned, the card says it was stopped', async () => {
  reset({ self: null, requests: [], addedWithCode: [joined] });
  await runCommand(phone(), { type: 'computer.pending' });
  const wrong = joinChoices(joined.checkCode).find(n => n !== joinNumber(joined.checkCode));
  assert.equal(await code(runCommand(phone(), { type: 'computer.decide', id: joined.deviceId, allow: true, number: wrong, checkCode: joined.checkCode, publicKey: joined.publicKey })), 'number_wrong');
  assert.deepEqual(calls.filter(c => c[0] !== 'service'), [['revokeDevice', { deviceId: joined.deviceId, confirmed: true }]]);
  const pairing = await runtime.pairing();
  assert.equal(pairing.fromPhone.find(a => a.deviceId === joined.deviceId), undefined, 'not "removed (Not me)": the card says it was stopped');
  assert.ok(runtime.stopped().some(x => x.deviceId === joined.deviceId));
});

test('refused: not shown to this phone, changed key, gone, bad format, not the owner', async () => {
  reset({ self: null, requests: [], addedWithCode: [joined] });
  const decide = (over = {}, ctx = phone()) => runCommand(ctx, { type: 'computer.decide', id: joined.deviceId, allow: true, number: joinNumber(joined.checkCode), checkCode: joined.checkCode, publicKey: joined.publicKey, ...over });
  assert.equal(await code(decide({}, phone('pj-other-phone'))), 'not_pending', 'a phone that was not shown it');
  await runCommand(phone('pj-phone-2'), { type: 'computer.pending' });
  assert.equal(await code(decide({ code: 'ABCD1234EFGH' }, phone('pj-phone-2'))), 'bad_format', 'no other fields');
  assert.equal(await code(decide({ checkCode: undefined }, phone('pj-phone-2'))), 'bad_format', 'a computer that joined needs the check code too');
  assert.equal(await code(decide({ number: undefined }, phone('pj-phone-2'))), 'bad_format', 'Allow needs a number');
  assert.equal(await code(decide({ number: 7 }, phone('pj-phone-2'))), 'bad_format');
  assert.equal(await code(decide({ publicKey: 'other-key' }, phone('pj-phone-2'))), 'changed');
  assert.equal(await code(decide({ allow: 'yes' }, phone('pj-phone-2'))), 'bad_format');
  assert.equal(await code(decide({ id: 'not-an-id' }, phone('pj-phone-2'))), 'bad_format');
  assert.equal(await code(decide({ extra: true }, phone('pj-phone-2'))), 'bad_format');
  runtime.pairState = { self: null, requests: [], addedWithCode: [] };
  assert.equal(await code(decide({}, phone('pj-phone-2'))), 'not_pending', 'answered elsewhere or expired');
  assert.ok(!calls.some(c => c[0] === 'savePin' || c[0] === 'openHandover'), 'nothing was pinned or opened');
  await runCommand(phone('pj-member-phone', 'pj-member'), { type: 'computer.pending' }).catch(() => {});
  assert.notEqual(await code(decide({}, phone('pj-member-phone', 'pj-member'))), 'ok', 'only the owner');
});

test('an owner with a second factor allows on a computer, not from the phone; Not me still runs', async () => {
  reset({ self: null, requests: [], addedWithCode: [joined] });
  db.prepare(`INSERT INTO verification_factors (user_id, version, enabled, sealed_secret, last_counter, activated_at) VALUES ('pj-owner', 1, 1, 'x', -1, ?)`).run(Date.now());
  try {
    await runCommand(phone('pj-2fa-phone'), { type: 'computer.pending' });
    const decide = (allow) => runCommand(phone('pj-2fa-phone'), allow ? { type: 'computer.decide', id: joined.deviceId, allow, number: joinNumber(joined.checkCode), checkCode: joined.checkCode, publicKey: joined.publicKey } : { type: 'computer.decide', id: joined.deviceId, allow, publicKey: joined.publicKey });
    assert.equal(await code(decide(true)), 'verification_required');
    assert.ok(!calls.some(c => c[0] === 'savePin' || c[0] === 'openHandover'), 'nothing was pinned or opened');
    assert.equal(await code(decide(false)), 'ok');
    assert.deepEqual(calls.filter(c => c[0] === 'revokeDevice'), [['revokeDevice', { deviceId: joined.deviceId, confirmed: true }]]);
  } finally { db.prepare(`DELETE FROM verification_factors WHERE user_id = 'pj-owner'`).run(); }
});

test('signed out: the phone is told, nothing runs', async () => {
  reset({ self: null, requests: [], addedWithCode: [joined] });
  runtime.client = null;
  assert.equal(await code(runCommand(phone(), { type: 'computer.pending' })), 'computer_signed_out');
});

test('notice kind computer.join seals and opens with the computer id', async () => {
  const P = await import(join(backendDir, 'src/phone/protocol/pairing.ts'));
  const { deviceIdOf } = await import(join(backendDir, 'src/phone/protocol/encoding.ts'));
  const { generateKeyPairSync } = await import('node:crypto');
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const identity = { id: deviceIdOf(publicKey), privateKey, publicKey };
  const key = randomBytes(32);
  const env = P.sealNotice(identity, 'phone-1', key, 1, { kind: 'computer.join', title: 'A new computer wants to open your work', body: '“MacBook Air” signed in with your Google account. Was it you?', approvalId: joined.deviceId });
  const opened = P.openNotice(env, publicKey, 'phone-1', key);
  assert.equal(opened.content.kind, 'computer.join');
  assert.equal(opened.content.approvalId, joined.deviceId);
});
