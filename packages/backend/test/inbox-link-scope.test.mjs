// Inbox threads, shared agents and waiting messages belong to one connection with a friend (linkId) and one account.
// Synthetic people, keys and a stub channel; no account service and no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { generateKeyPairSync, randomUUID } from 'node:crypto';

const { InboxMessages } = await import('../src/accounts/inbox-messages.ts');
const { FriendStore } = await import('../src/accounts/friend-store.ts');
const { deviceIdOf } = await import('../src/phone/protocol/encoding.ts');

const SARA = 'GR-AAAA-BBBB', FIRST = 'link-first', SECOND = 'link-second';
const MINE = { agentId: 'agent_mine', name: 'My helper' }, THEIRS = { agentId: 'agent_theirs', name: 'Their helper' };

function make(t) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'inbox-link-')), store = new FriendStore(folder);
  t.after(() => { store.close(); fs.rmSync(folder, { recursive: true, force: true }); });
  const key = generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey;
  const peer = deviceIdOf(key), publicKey = key.export({ type: 'spki', format: 'der' }).toString('base64url');
  const w = { account: 'a', linkId: FIRST, online: true, kept: null, sent: [], told: [], directory: [THEIRS] };
  const control = { request: async (to, operation, input) => {
    w.sent.push({ to, operation, input });
    if (w.directory === null) throw Error('computer_owner_host_unavailable');
    return operation === 'person.inbox.agents' ? { agents: w.directory } : { received: true };
  } };
  w.control = control;
  const links = () => w.linkId ? [{ linkId: w.linkId, person: { publicId: SARA, nickname: 'Sara' }, computers: [{ publicKey, presence: w.online ? 'online' : 'offline', main: true }] }] : [];
  const inbox = new InboxMessages({
    ownerId: () => 'owner', scope: async () => w.account, control: () => w.control,
    friends: async (force) => (!force && w.kept) || (w.control ? links() : []),
    main: async () => ({ state: 'set', here: true }), device: async () => null, agents: async () => [MINE],
    chat: () => ({ chats: async () => ({ chats: [], unread: 0 }) }), store: () => store,
    system: async () => ({ messages: [], more: null }),
    tell: async (threadId) => { w.told.push(threadId); }, told: async () => {},
  });
  const act = (action, more = {}) => inbox.act({ action, ...more }, !!w.control);
  return {
    w, links, act, control,
    flush: async () => { inbox.deliver(); await inbox.settled(); },
    share: (linkId) => act('inbox-share-agent', { linkId, agentId: MINE.agentId, shared: true, confirmed: true }),
    open: async (linkId, more) => (await act('inbox-open', { linkId, ...more })).thread,
    texts: async (threadId) => (await act('inbox-messages', { threadId })).messages.map((m) => [m.text, m.state]),
    find: async (threadId) => (await act('inbox')).threads.find((x) => x.id === threadId),
    visible: async () => (await inbox.receiveFriend(peer, { operation: 'person.inbox.agents', input: {} })).agents,
    say: (text, to = null, from = THEIRS) => inbox.receiveFriend(peer, { operation: 'person.inbox.send', input: { messageId: randomUUID(), text, from, to } }),
    sends: () => w.sent.filter((x) => x.operation === 'person.inbox.send').map((x) => x.input.text),
  };
}

test('an agent shared over one connection is not visible or reachable over the next one', async (t) => {
  const { w, links, act, share, visible, say } = make(t);
  await share(FIRST);
  assert.deepEqual(await visible(), [MINE]);
  assert.deepEqual(await say('hello', MINE.agentId), { received: true });
  // Removed and connected again before anything here noticed: no delivery ran in between.
  w.linkId = SECOND;
  assert.deepEqual(await visible(), []);
  assert.deepEqual(await say('still there?', MINE.agentId), { refused: 'agent' });
  assert.equal((await act('inbox-shared', { linkId: SECOND })).agents[0].shared, false);
  await assert.rejects(act('inbox-open', { linkId: SECOND, asAgentId: MINE.agentId }), /not_shared/);
  await assert.rejects(share(FIRST), /people_unavailable/);
  await share(SECOND);
  assert.deepEqual(await visible(), [MINE]);
  assert.equal(links().length, 1);
});

test('a kept list of friends does not bring an old share back', async (t) => {
  const { w, links, share, visible, flush } = make(t);
  await share(FIRST);
  await flush();
  w.kept = links();
  w.linkId = SECOND;
  assert.deepEqual(await visible(), []);
});

test('a message that waited under the old connection never leaves, also after sharing again', async (t) => {
  const { w, act, share, open, texts, flush, sends, find } = make(t);
  await share(FIRST);
  const old = await open(FIRST, { asAgentId: MINE.agentId });
  w.online = false;
  await act('inbox-send', { threadId: old.id, text: 'old one' });
  await flush();
  assert.deepEqual(await texts(old.id), [['old one', 'waiting']]);

  w.linkId = SECOND;
  w.online = true;
  await share(SECOND);
  const now = await open(SECOND, { asAgentId: MINE.agentId });
  assert.notEqual(now.id, old.id);
  assert.equal(now.readOnly, false);
  await act('inbox-send', { threadId: now.id, text: 'new one' });
  await flush();
  await flush();
  assert.deepEqual(sends(), ['new one']);
  assert.deepEqual(await texts(old.id), [['old one', 'failed']], 'still here to read');
  assert.deepEqual(await texts(now.id), [['new one', 'delivered']]);
  assert.equal((await find(old.id)).readOnly, true);
  assert.equal((await find(now.id)).readOnly, false);
  await assert.rejects(act('inbox-send', { threadId: old.id, text: 'again' }), /people_unavailable/);
});

test('what the friend writes over a new connection does not continue the old thread', async (t) => {
  const { w, act, say, texts, find } = make(t);
  await say('before');
  const [old] = (await act('inbox')).threads;
  w.linkId = SECOND;
  await say('after');
  const other = (await act('inbox')).threads.find((x) => x.id !== old.id);
  assert.deepEqual(await texts(old.id), [['before', 'received']]);
  assert.deepEqual(await texts(other.id), [['after', 'received']]);
  assert.equal((await find(old.id)).readOnly, true);
  assert.equal(other.readOnly, false);
});

test('the kept agent directory of the old connection is not offered for the new one', async (t) => {
  const { w, act } = make(t);
  assert.equal((await act('inbox-agents', { linkId: FIRST })).live, true);
  w.directory = null;
  assert.deepEqual((await act('inbox-agents', { linkId: FIRST })).agents, [THEIRS], 'the same connection keeps it');
  w.linkId = SECOND;
  assert.deepEqual(await act('inbox-agents', { linkId: SECOND }), { agents: [], at: null, live: false });
  await assert.rejects(act('inbox-open', { linkId: SECOND, agentId: THEIRS.agentId }), /agent_unavailable/);
});

test('connecting again does not reset how much a friend may send in a minute', async (t) => {
  const { w, say } = make(t);
  for (let i = 0; i < 60; i++) await say('x');
  w.linkId = SECOND;
  await assert.rejects(say('one more'), /capacity/);
});

test('signed out, a former thread is not guessed and everything can still be read', async (t) => {
  const { w, control, act, say, texts } = make(t);
  await say('hello');
  w.control = null;
  const [thread] = (await act('inbox')).threads;
  assert.equal(thread.readOnly, false);
  assert.deepEqual(await texts(thread.id), [['hello', 'received']]);
  w.control = control;
  w.linkId = null;
  assert.equal((await act('inbox')).threads[0].readOnly, true);
  assert.deepEqual(await texts(thread.id), [['hello', 'received']]);
});

test('another account has its own threads, and looking or waiting in one does not count in the other', async (t) => {
  const { w, act, share, open, say, flush } = make(t);
  await share(FIRST);
  const mine = await open(FIRST, { agentId: THEIRS.agentId });
  await act('inbox-messages', { threadId: mine.id, looking: true });
  await say('seen at once');
  assert.deepEqual(w.told, []);
  w.online = false;
  await act('inbox-send', { threadId: mine.id, text: 'waits' });
  await flush();
  assert.equal((await act('inbox-messages', { threadId: mine.id })).messages.at(-1).held, 'offline');

  w.account = 'b';
  await assert.rejects(act('inbox-messages', { threadId: mine.id }), /thread_unavailable/);
  await say('for the other account');
  const [other] = (await act('inbox')).threads;
  assert.notEqual(other.id, mine.id);
  assert.deepEqual(w.told, [other.id]);
  assert.equal((await act('inbox-messages', { threadId: other.id })).messages.length, 1);
  assert.equal((await act('inbox-shared', { linkId: FIRST })).agents[0].shared, false);
});
