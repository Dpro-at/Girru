// Friends' messages go out and come in only under the friendship and the main computers of this very moment.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { generateKeyPairSync, randomUUID } from 'node:crypto';

const { FriendMessages } = await import('../src/accounts/friend-messages.ts');
const { FriendStore } = await import('../src/accounts/friend-store.ts');
const { deviceIdOf } = await import('../src/phone/protocol/encoding.ts');

const SARA = 'GR-AAAA-BBBB';
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function computer() {
  const key = generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey;
  return { id: deviceIdOf(key), publicKey: key.export({ type: 'spki', format: 'der' }).toString('base64url') };
}
function friend(publicId, linkId, device, presence = 'online') {
  return { linkId, person: { publicId, nickname: publicId }, computers: [{ publicKey: device.publicKey, presence, main: true }] };
}

/** `w` is what the account service and the channel would say now; the kept answers are what a cache would still say. */
function make(t, links) {
  const store = new FriendStore(fs.mkdtempSync(path.join(os.tmpdir(), 'friend-delivery-')));
  t.after(() => store.close());
  const w = { account: 'a', links, main: { state: 'set', here: true }, keptLinks: null, keptMain: null, sent: [], told: 0, asked: 0, reply: async () => ({ received: true }), onAsk: null };
  w.control = { request: async (device, operation, input) => { w.sent.push({ device, operation, ...input }); return w.reply(device, operation, input); } };
  const f = new FriendMessages({
    ownerId: () => 'o', scope: async () => w.account, control: () => w.control,
    friends: async (force) => { if (!force && w.keptLinks) return w.keptLinks; if (force) w.asked++; await w.onAsk?.(); return w.links; },
    main: async (force) => (!force && w.keptMain ? w.keptMain : w.main),
    tell: async () => { w.told++; }, told: async () => {}, store: () => store,
  });
  const scope = (account = 'a') => ({ user: 'o', account });
  const queue = (person, link, text = 'hi', account = 'a') => {
    const id = randomUUID();
    store.add(scope(account), { id, direction: 'out', person, name: person, link, text, state: 'waiting', at: Date.now(), read: true });
    return id;
  };
  const flush = async () => { f.deliver(); await f.settled(); };
  const state = (person, id, account) => store.one(scope(account), person, 'out', id);
  const say = (device, operation = 'person.message.send', input = { messageId: randomUUID(), text: 'hi' }) => f.receive(device.id, { operation, input });
  return { f, store, w, scope, queue, flush, state, say };
}

test('a message from an earlier friendship with the same person fails; one from this friendship leaves', async (t) => {
  const { w, queue, flush, state } = make(t, [friend(SARA, 'new', computer())]);
  const old = queue(SARA, 'old'), now = queue(SARA, 'new');
  await flush();
  assert.deepEqual(w.sent.map((m) => m.messageId), [now]);
  assert.equal(state(SARA, old).state, 'failed');
  assert.equal(state(SARA, old).tries, 0);
  assert.equal(state(SARA, now).state, 'delivered');
});

test('an obsolete message fails also while the friend is off', async (t) => {
  const { w, queue, flush, state } = make(t, [friend(SARA, 'new', computer(), 'offline')]);
  const old = queue(SARA, 'old'), now = queue(SARA, 'new');
  await flush();
  assert.equal(w.sent.length, 0);
  assert.equal(state(SARA, old).state, 'failed');
  assert.equal(state(SARA, now).state, 'waiting');
});

test('a friendship that changes between two messages stops the second one', async (t) => {
  const device = computer(), { w, queue, flush, state } = make(t, [friend(SARA, 'one', device)]);
  const first = queue(SARA, 'one'), second = queue(SARA, 'one');
  w.reply = async () => { w.links = [friend(SARA, 'two', device)]; return { received: true }; };
  await flush();
  assert.deepEqual(w.sent.map((m) => m.messageId), [first]);
  assert.equal(state(SARA, second).state, 'failed');
});

test('a deletion still reaches the same person under a new friendship, and ends when there is none', async (t) => {
  const { store, scope, w, queue, flush, state } = make(t, [friend(SARA, 'new', computer())]);
  const one = queue(SARA, 'old'), two = queue(SARA, 'old');
  for (const id of [one, two]) store.delivered(scope(), SARA, id);
  store.remove(scope(), SARA, 'out', one, true);
  await flush();
  assert.deepEqual(w.sent.map((m) => [m.operation, m.messageId]), [['person.message.delete', one]]);
  assert.equal(state(SARA, one).gone, 1);
  store.remove(scope(), SARA, 'out', two, true);
  w.links = [];
  await flush();
  assert.equal(w.sent.length, 1);
  assert.equal(state(SARA, two).gone, 1);
});

test('no answer from the account, a changed channel or a changed account is not a removed friend', async (t) => {
  const { w, queue, flush, state } = make(t, [friend(SARA, 'l', computer())]);
  const id = queue(SARA, 'l'), links = w.links, control = w.control;
  w.onAsk = async () => { throw Error('account_unreachable'); };
  await flush();
  assert.equal(state(SARA, id).state, 'waiting');
  w.links = [];
  w.onAsk = async () => { w.control = { ...control }; };
  await flush();
  assert.equal(state(SARA, id).state, 'waiting');
  w.onAsk = async () => { w.account = 'b'; };
  await flush();
  assert.equal(state(SARA, id).state, 'waiting');
  Object.assign(w, { account: 'a', links, control, onAsk: null });
  await flush();
  assert.equal(state(SARA, id).state, 'delivered');
  w.links = [];
  const gone = queue(SARA, 'l');
  await flush();
  assert.equal(state(SARA, gone).state, 'failed', 'a real answer without the friend is a removal');
});

test('looking at a chat in one account does not silence the same person in another account', async (t) => {
  const device = computer(), { f, w, say } = make(t, [friend(SARA, 'l', device)]);
  await f.messages(SARA, undefined, true);
  await say(device);
  assert.equal(w.told, 0);
  w.account = 'b';
  await say(device);
  assert.equal(w.told, 1);
  assert.equal((await f.chats()).unread, 1);
});

test('a kept answer lets nobody in: removed friend, their old main computer, this old main computer', async (t) => {
  const device = computer(), { w, say } = make(t, [friend(SARA, 'l', device)]);
  w.keptLinks = w.links;
  w.keptMain = w.main;
  await say(device);
  w.links = [];
  await assert.rejects(() => say(device), /account_people_unavailable/);
  w.links = [friend(SARA, 'l', computer())];
  await assert.rejects(() => say(device), /account_people_unavailable/);
  w.links = w.keptLinks;
  w.main = { state: 'set', here: false };
  await assert.rejects(() => say(device), /account_friends_not_main/);
  await assert.rejects(() => say(device, 'person.message.delete', { messageId: randomUUID() }), /account_friends_not_main/);
});

test('messages that arrive together share a check, but never one that started before them', async (t) => {
  const device = computer(), { w, say } = make(t, [friend(SARA, 'l', device)]);
  await Promise.all(Array.from({ length: 20 }, () => say(device)));
  assert.equal(w.asked, 1);
  let release;
  const held = new Promise((resolve) => { release = resolve; }), before = w.links;
  let asks = 0;
  // The first check already read the old list; the friend is removed while that answer is on its way.
  w.onAsk = async () => { if (++asks === 1) { await held; w.links = before; } else w.links = []; };
  const early = say(device);
  await wait(20);
  const late = assert.rejects(say(device), /account_people_unavailable/);
  release();
  await early;
  await late;
  assert.equal(asks, 2);
});

test('a burst of checks is slowed down, not refused', async (t) => {
  const device = computer(), { w, say } = make(t, [friend(SARA, 'l', device)]), id = randomUUID();
  // The same message again and again: it costs no row, only a check.
  const again = () => say(device, 'person.message.send', { messageId: id, text: 'hi' });
  const start = Date.now();
  for (let i = 0; i < 82; i++) assert.deepEqual(await again(), { received: true });
  const seconds = (Date.now() - start) / 1000;
  assert.equal(w.asked, 82);
  assert.ok(82 <= 80 + seconds + 0.1, `82 checks took only ${seconds} s`);
});

test('friends who are off with full queues do not keep others from getting theirs', async (t) => {
  const off = ['GR-CCCC-2222', 'GR-CCCC-3333', 'GR-CCCC-4444'];
  const { w, queue, flush, state } = make(t, [...off.map((p) => friend(p, p, computer(), 'offline')), friend(SARA, 'l', computer())]);
  for (const person of off) for (let i = 0; i < 200; i++) queue(person, person);
  const id = queue(SARA, 'l');
  await flush();
  assert.deepEqual(w.sent.map((m) => m.messageId), [id]);
  assert.equal(state(SARA, id).state, 'delivered');
});

test('a friend who never answers does not hold up later messages to others', async (t) => {
  const SILENT = 'GR-CCCC-2222', silent = computer(), { f, w, queue, state } = make(t, [friend(SILENT, 's', silent), friend(SARA, 'l', computer())]);
  let giveUp;
  const silence = new Promise((resolve) => { giveUp = resolve; });
  w.reply = (device) => (device === silent.id ? silence : Promise.resolve({ received: true }));
  const stuck = queue(SILENT, 's');
  f.deliver();
  await wait(50);
  const id = queue(SARA, 'l');
  f.deliver();
  await wait(50);
  assert.equal(state(SARA, id).state, 'delivered');
  assert.equal(w.sent.filter((m) => m.device === silent.id).length, 1, 'never sent twice at the same time');
  w.reply = async () => ({ received: true });
  giveUp(null);
  await f.settled();
  assert.equal(state(SILENT, stuck).state, 'delivered', 'the delivery asked for meanwhile tries again');
});

test('many silent friends at once: everyone else still gets a turn', async (t) => {
  const letters = 'ABCDEFGHJK', silent = [...letters].map((c) => ({ person: `GR-CCCC-222${c}`, device: computer() }));
  // Sorted last, so the silent ones have every place first.
  const LAST = 'GR-ZZZZ-9999', { f, w, queue, state } = make(t, [...silent.map((x) => friend(x.person, x.person, x.device)), friend(LAST, 'l', computer())]);
  const ids = new Set(silent.map((x) => x.device.id));
  w.reply = async (device) => { if (!ids.has(device)) return { received: true }; await wait(30); return null; };
  for (const x of silent) queue(x.person, x.person);
  const id = queue(LAST, 'l');
  f.deliver();
  await f.settled();
  assert.equal(state(LAST, id).state, 'delivered');
  for (const x of silent) assert.equal(w.sent.filter((m) => m.device === x.device.id).length, 1);
});
