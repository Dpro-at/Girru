/**
 * Chat between friends: text only, straight from one main computer to the other over the same end-to-end
 * encrypted channel the owner's own computers use. The relay passes sealed frames and stores nothing; the
 * account service only says who is a friend and which computer is their main one. What cannot be delivered
 * waits here, on the sender's computer. People only: no agent reads, writes or answers these messages.
 */
import {randomUUID} from 'node:crypto';
import type {ComputerOwnerChannel} from '../devices/control-channel.js';
import {deviceIdOf} from '../phone/protocol/encoding.js';
import {peerKey} from '../phone/protocol/e2e.js';
import type {PeopleLink} from './people-tasks.js';
import {FriendStore, type Scope} from './friend-store.js';

export const FRIEND_MESSAGE_CHARS = 4000;
const MAX_WAITING_PER_FRIEND = 200, MAX_RECEIVED_PER_MINUTE = 60, MAX_UNREAD_PER_FRIEND = 1000;
const LINKS_EVERY_MS = 60_000, RETRY_EVERY_MS = 15_000, LOOKING_MS = 8_000;
const ID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/, PUBLIC_ID = /^GR-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/;

/** `old`: the account service does not know main computers yet, so friends cannot write to each other. */
export interface MainView {state: 'set' | 'ask' | 'gone' | 'old'; here: boolean}
interface Deps {
  ownerId: () => string;
  /** The account these messages belong to; null when this computer never was in one. */
  scope: () => Promise<string | null>;
  control: () => ComputerOwnerChannel | null;
  /** The friends from the account service; also lets their computers reach this one. */
  friends: (force: boolean) => Promise<PeopleLink[]>;
  main: (force: boolean) => Promise<MainView>;
  tell: (publicId: string, name: string) => Promise<unknown>;
  told: (publicId: string) => Promise<unknown>;
  store?: () => FriendStore;
}
const nameOf = (p: PeopleLink['person']) => p.nickname ?? p.publicId;
const deviceOf = (publicKey: string) => deviceIdOf(peerKey(publicKey));
const mainOf = (link: PeopleLink) => link.computers.find(c => c.main && !c.viaGoogle);

export function messageText(value: unknown) {
  const text = typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim() : '';
  // eslint-disable-next-line no-control-regex
  if (!text || text.length > FRIEND_MESSAGE_CHARS || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text)) throw Error('account_friends_text');
  return text;
}
function personId(value: unknown) { if (typeof value !== 'string' || !PUBLIC_ID.test(value)) throw Error('account_input_invalid'); return value; }
function messageId(value: unknown) { if (typeof value !== 'string' || !ID.test(value)) throw Error('account_input_invalid'); return value; }

export class FriendMessages {
  private opened: FriendStore | null = null;
  private sending: Promise<void> | null = null;
  private again = false;
  private nextLinks = 0;
  private nextTry = 0;
  private looking = new Map<string, number>();
  constructor(private deps: Deps) {}

  private get store() { return this.opened ??= this.deps.store?.() ?? new FriendStore(); }
  private async where(): Promise<Scope> { const account = await this.deps.scope(); if (!account) throw Error('account_sign_in_required'); return {user: this.deps.ownerId(), account}; }
  close() { this.opened?.close(); this.opened = null; }

  async chats() { const s = await this.where(); return {chats: this.store.chats(s), unread: this.store.unread(s)}; }
  /** `looking`: the chat is on screen now, so a new message in it needs no notice. */
  async messages(publicId: unknown, before?: unknown, looking = false) {
    const person = personId(publicId), s = await this.where();
    if (before !== undefined && (!Number.isSafeInteger(before) || Number(before) < 1)) throw Error('account_input_invalid');
    if (looking) { this.looking.set(person, Date.now() + LOOKING_MS); if (this.store.read(s, person)) await this.deps.told(person).catch(() => undefined); }
    return this.store.messages(s, person, before as number | undefined);
  }

  /** Written here and shown at once; it leaves as soon as the friend's main computer is on. */
  async send(linkId: unknown, value: unknown) {
    const text = messageText(value), s = await this.where();
    if (!(await this.deps.main(false)).here && !(await this.deps.main(true)).here) throw Error('account_friends_not_main');
    const link = (await this.deps.friends(false)).find(l => l.linkId === linkId);
    if (!link) throw Error('account_people_unavailable');
    if (this.store.waiting(s, link.person.publicId) >= MAX_WAITING_PER_FRIEND) throw Error('account_friends_waiting_full');
    const id = randomUUID(), at = Date.now();
    this.store.add(s, {id, direction: 'out', person: link.person.publicId, name: nameOf(link.person), link: link.linkId, text, state: 'waiting', at, read: true});
    this.deliver();
    return {message: {id, direction: 'out', text, state: 'waiting', at}};
  }
  /** Delete for me, or for both (own messages only). The text here is gone at once. */
  async remove(publicId: unknown, id: unknown, mine: unknown, both: unknown) {
    const person = personId(publicId), message = messageId(id), s = await this.where();
    if (typeof mine !== 'boolean' || typeof both !== 'boolean' || both && !mine) throw Error('account_input_invalid');
    const deleted = this.store.remove(s, person, mine ? 'out' : 'in', message, both);
    if (both) this.deliver();
    return {deleted};
  }
  async clear(publicId: unknown) { const person = personId(publicId), s = await this.where(); this.store.clear(s, person); await this.deps.told(person).catch(() => undefined); return {cleared: true}; }

  /** Called every few seconds while this computer is signed in. */
  tick() {
    const now = Date.now();
    if (now >= this.nextLinks) { this.nextLinks = now + LINKS_EVERY_MS; this.nextTry = now + RETRY_EVERY_MS; this.deliver(); }
    else if (now >= this.nextTry) { this.nextTry = now + RETRY_EVERY_MS; void this.where().then(s => { if (this.store.outbox(s).length) this.deliver(); }).catch(() => undefined); }
  }
  deliver() {
    if (this.sending) { this.again = true; return; }
    this.sending = this.flush().catch(() => undefined).finally(() => { this.sending = null; if (this.again) { this.again = false; this.deliver(); } });
  }
  /** For tests and a clean stop: until nothing is being sent. */
  async settled() { while (this.sending) await this.sending; }

  private async flush() {
    const control = this.deps.control();
    if (!control) return;
    const s = await this.where();
    // Who is a friend, and which computer is their main one, is asked again right before anything leaves.
    const friends = await this.deps.friends(true), byPerson = new Map(friends.map(l => [l.person.publicId, l]));
    for (const l of friends) this.store.name(s, l.person.publicId, nameOf(l.person));
    // Asked also when nothing waits: this is how every computer notices that the main one was changed.
    const main = await this.deps.main(true), out = this.store.outbox(s);
    if (!out.length || !main.here) return;
    const perFriend = new Map<string, typeof out>();
    for (const m of out) perFriend.set(m.person, [...perFriend.get(m.person) ?? [], m]);
    await Promise.all([...perFriend].map(async ([person, messages]) => {
      const link = byPerson.get(person);
      if (!link) { this.store.stopSending(s, person); return; }
      const target = mainOf(link);
      if (!target || target.presence !== 'online') return;
      const device = deviceOf(target.publicKey);
      // In the order they were written; the first one that does not arrive stops the rest until the next try.
      for (const m of messages) {
        if (!m.remove) { const now = this.store.one(s, person, 'out', m.id); if (!now || now.gone) continue; }
        this.store.tried(s, person, m.id);
        const answer = await control.request(device, m.remove ? 'person.message.delete' : 'person.message.send', m.remove ? {messageId: m.id} : {messageId: m.id, text: m.text}).catch(() => null);
        if (answer?.received !== true) return;
        if (m.remove) this.store.removedThere(s, person, m.id);
        else this.store.delivered(s, person, m.id);
      }
    }));
  }

  /** From a friend's main computer. Nothing here starts work or reaches an agent. */
  async receive(peer: string, request: {operation: string; input: unknown}) {
    const from = (links: PeopleLink[]) => links.find(l => { const c = mainOf(l); return !!c && deviceOf(c.publicKey) === peer; });
    const link = from(await this.deps.friends(false)) ?? from(await this.deps.friends(true));
    if (!link) throw Error('account_people_unavailable');
    if (!(await this.deps.main(false)).here && !(await this.deps.main(true)).here) throw Error('account_friends_not_main');
    const input = request.input as Record<string, unknown>, s = await this.where(), person = link.person.publicId, name = nameOf(link.person);
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('account_input_invalid');
    const fields = Object.keys(input).sort().join(',');
    if (request.operation === 'person.message.delete' && fields === 'messageId') {
      const id = messageId(input.messageId);
      // A message that is not here costs a row, so it counts like a new one.
      if (!this.store.one(s, person, 'in', id) && this.store.receivedSince(s, person, Date.now() - 60_000) >= MAX_RECEIVED_PER_MINUTE) throw Error('account_people_capacity');
      this.store.name(s, person, name);
      this.store.removedByFriend(s, person, link.linkId, id);
      return {received: true};
    }
    if (request.operation !== 'person.message.send' || fields !== 'messageId,text') throw Error('account_input_invalid');
    const id = messageId(input.messageId), text = messageText(input.text), at = Date.now();
    if (this.store.one(s, person, 'in', id)) return {received: true};
    if (this.store.receivedSince(s, person, at - 60_000) >= MAX_RECEIVED_PER_MINUTE || this.store.unreadFrom(s, person) >= MAX_UNREAD_PER_FRIEND) throw Error('account_people_capacity');
    const open = (this.looking.get(person) ?? 0) > at;
    if (this.store.add(s, {id, direction: 'in', person, name, link: link.linkId, text, state: 'received', at, read: false}) && !open) await this.deps.tell(person, name).catch(() => undefined);
    return {received: true};
  }

  /** A main computer that is not the last known one is told once; it counts as known only after the owner was told. */
  async mainSeen(deviceId: string | null, tell: () => Promise<unknown>) {
    const s = await this.where(), old = this.store.note(s, 'main');
    if (!deviceId || old === deviceId) return;
    if (old !== null) await tell();
    this.store.setNote(s, 'main', deviceId);
  }
}
