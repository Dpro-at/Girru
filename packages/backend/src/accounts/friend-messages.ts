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
/** Fresh checks with the account (two requests each): this many at once, then one a second. At most 280 requests in any minute, of the 600 the account allows. */
const CHECKS_AT_ONCE = 80, CHECK_EVERY_MS = 1000;
/** The channel keeps at most 16 open requests for everything; friends who do not answer may hold half of them. */
const SENDS_AT_ONCE = 8;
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
interface Checked {links: PeopleLink[]; main: MainView}
const sameScope = (a: Scope, b: Scope) => a.user === b.user && a.account === b.account;
const scopedKey = (s: Scope, person: string) => JSON.stringify([s.user, s.account, person]);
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
  /** One per friend that is being sent to, so a friend who does not answer holds up nobody else. */
  private lanes = new Map<string, Promise<void>>();
  private laneAgain = new Set<string>();
  private sends = 0;
  private sendQueue: (() => void)[] = [];
  private nextCheck: Promise<Checked> | null = null;
  private checking: Promise<unknown> | null = null;
  private checksLeft = CHECKS_AT_ONCE;
  private checksAt = Date.now();
  constructor(private deps: Deps) {}

  private get store() { return this.opened ??= this.deps.store?.() ?? new FriendStore(); }
  private async where(): Promise<Scope> { const account = await this.deps.scope(); if (!account) throw Error('account_sign_in_required'); return {user: this.deps.ownerId(), account}; }
  /** The same encrypted file also keeps the Inbox threads, under their own scope (inbox-messages.ts). */
  storage() { return this.store; }
  close() { this.opened?.close(); this.opened = null; }

  async chats() { const s = await this.where(); return {chats: this.store.chats(s), unread: this.store.unread(s)}; }
  /** `looking`: the chat is on screen now, so a new message in it needs no notice. */
  async messages(publicId: unknown, before?: unknown, looking = false) {
    const person = personId(publicId), s = await this.where();
    if (before !== undefined && (!Number.isSafeInteger(before) || Number(before) < 1)) throw Error('account_input_invalid');
    if (looking) { this.looking.set(scopedKey(s, person), Date.now() + LOOKING_MS); if (this.store.read(s, person)) await this.deps.told(person).catch(() => undefined); }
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
  /** Takes back a message that still waits. After a try it may have arrived, so the friend's copy is asked to go too. */
  async cancel(publicId: unknown, id: unknown) {
    const person = personId(publicId), message = messageId(id), s = await this.where(), row = this.store.one(s, person, 'out', message);
    if (!row || row.gone || row.state !== 'waiting') throw Error('account_inbox_not_waiting');
    this.store.remove(s, person, 'out', message, true);
    this.deliver();
    return {cancelled: true as const, mayHaveArrived: row.tries > 0};
  }
  async clear(publicId: unknown) { const person = personId(publicId), s = await this.where(); this.store.clear(s, person); await this.deps.told(person).catch(() => undefined); return {cleared: true}; }

  /** Called every few seconds while this computer is signed in. */
  tick() {
    const now = Date.now();
    if (now >= this.nextLinks) { this.nextLinks = now + LINKS_EVERY_MS; this.nextTry = now + RETRY_EVERY_MS; this.deliver(); }
    else if (now >= this.nextTry) { this.nextTry = now + RETRY_EVERY_MS; void this.where().then(s => { if (this.store.outboxPeople(s).length) this.deliver(); }).catch(() => undefined); }
  }
  deliver() {
    if (this.sending) { this.again = true; return; }
    this.sending = this.flush().catch(() => undefined).finally(() => { this.sending = null; if (this.again) { this.again = false; this.deliver(); } });
  }
  /** For tests and a clean stop: until nothing is being sent. */
  async settled() { while (this.sending || this.lanes.size) await Promise.all([this.sending, ...this.lanes.values()]); }

  /**
   * Who is a friend and which computer is the main one, asked after this call, never from an earlier answer.
   * Everyone who asks before the next check starts shares it, so many messages at once stay a few requests:
   * when the checks run short they wait for the next one, they are not refused and not answered from memory.
   */
  private checked(): Promise<Checked> { return this.nextCheck ??= this.check(); }
  private async check(): Promise<Checked> {
    await this.checking?.catch(() => undefined);
    const now = Date.now();
    this.checksLeft = Math.min(CHECKS_AT_ONCE, this.checksLeft + Math.max(0, now - this.checksAt) / CHECK_EVERY_MS) - 1;
    this.checksAt = now;
    if (this.checksLeft < 0) { const wait = Math.ceil(-this.checksLeft * CHECK_EVERY_MS); await new Promise(r => setTimeout(r, wait)); }
    this.nextCheck = null;
    const work = Promise.all([this.deps.friends(true), this.deps.main(true)]);
    this.checking = work;
    const [links, main] = await work;
    return {links, main};
  }
  /** Null when the account or the channel changed meanwhile: an empty list then does not mean that a friend is gone. */
  private async checkedFor(control: ComputerOwnerChannel, s: Scope) {
    const answer = await this.checked(), now = await this.where();
    return this.deps.control() === control && sameScope(now, s) ? answer : null;
  }

  private async flush() {
    const control = this.deps.control();
    if (!control) return;
    const s = await this.where();
    // Asked also when nothing waits: this is how every computer notices that the main one was changed.
    const known = await this.checkedFor(control, s);
    if (!known) return;
    for (const l of known.links) this.store.name(s, l.person.publicId, nameOf(l.person));
    if (!known.main.here) return;
    for (const person of this.store.outboxPeople(s)) {
      const key = scopedKey(s, person);
      if (this.lanes.has(key)) { this.laneAgain.add(key); continue; }
      this.lanes.set(key, this.sendTo(control, s, person, known).catch(() => undefined).finally(() => { this.lanes.delete(key); if (this.laneAgain.delete(key)) this.deliver(); }));
    }
  }
  /** In the order they were written; the first one that does not arrive stops the rest until the next try. */
  private async sendTo(control: ComputerOwnerChannel, s: Scope, person: string, known: Checked) {
    let fresh: Checked | null = known;
    for (const m of this.store.outbox(s, person)) {
      // Deleted, taken back or given up since the list was read.
      const open = () => { const now = this.store.one(s, person, 'out', m.id); return !!now && (m.remove ? now.gone === 2 : now.gone === 0 && now.state === 'waiting'); };
      if (!open()) continue;
      // First come, first served; an answer from before the wait is too old to send on.
      if (this.sends < SENDS_AT_ONCE) this.sends++;
      else { await new Promise<void>(r => this.sendQueue.push(r)); fresh = null; }
      try {
        // The friendship and both main computers are asked again right before each message leaves.
        const answer: Checked | null = fresh ?? await this.checkedFor(control, s);
        fresh = null;
        if (!answer?.main.here) return;
        const link = answer.links.find(l => l.person.publicId === person);
        if (!link) { this.store.stopSending(s, person); return; }
        this.store.stopObsolete(s, person, link.linkId);
        const target = mainOf(link);
        if (!target || target.presence !== 'online') return;
        if (!open()) { fresh = answer; continue; }
        this.store.tried(s, person, m.id);
        const reply = await control.request(deviceOf(target.publicKey), m.remove ? 'person.message.delete' : 'person.message.send', m.remove ? {messageId: m.id} : {messageId: m.id, text: m.text}).catch(() => null);
        if (reply?.received !== true) return;
        if (m.remove) this.store.removedThere(s, person, m.id);
        else this.store.delivered(s, person, m.id);
      } finally {
        // The place goes straight to the next one who waits.
        const next = this.sendQueue.shift();
        if (next) next(); else this.sends--;
      }
    }
  }

  /** From a friend's main computer. Nothing here starts work or reaches an agent. */
  async receive(peer: string, request: {operation: string; input: unknown}) {
    // Never from a kept answer: a removed friend or an earlier main computer must not get one more message in.
    const s = await this.where(), {links, main} = await this.checked();
    if (!sameScope(await this.where(), s)) throw Error('account_runtime_changed');
    const link = links.find(l => { const c = mainOf(l); return !!c && deviceOf(c.publicKey) === peer; });
    if (!link) throw Error('account_people_unavailable');
    if (!main.here) throw Error('account_friends_not_main');
    const input = request.input as Record<string, unknown>, person = link.person.publicId, name = nameOf(link.person);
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
    const open = (this.looking.get(scopedKey(s, person)) ?? 0) > at;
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
