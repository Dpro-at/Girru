/**
 * The Inbox (contract: inbox.ts): the friends chat as it is, messages between the owner's own computers, threads
 * with and as agents, and Girru's own notices, in one list.
 *
 * The personal chat with a friend stays in friend-messages.ts and is only listed here. Everything else is kept in
 * the same encrypted file under its own scope, and travels over the same end-to-end encrypted owner channel.
 * A thread is bound to one connection with a friend, or to one computer and its key: what cannot be delivered waits
 * here for exactly that one and never goes anywhere else. Being friends again is another connection: the old threads
 * can still be read, but nothing in them is sent and no agent stays shared. Nothing in this file starts a run, calls
 * a model or hands text to an agent.
 */
import {createHash, randomUUID} from 'node:crypto';
import type {ComputerOwnerChannel} from '../devices/control-channel.js';
import {deviceIdOf} from '../phone/protocol/encoding.js';
import {peerKey} from '../phone/protocol/e2e.js';
import {messageText, type FriendMessages, type MainView} from './friend-messages.js';
import type {FriendStore, Scope} from './friend-store.js';
import {INBOX_AGENTS, INBOX_DELETE, INBOX_SEND, INBOX_SYSTEM_THREAD, type InboxAgent, type InboxAgents, type InboxCancelled, type InboxHeld, type InboxList, type InboxPage, type InboxShared, type InboxThread, type InboxWireAnswer} from './inbox.js';
import type {PeopleLink} from './people-tasks.js';

const MAX_WAITING = 200, MAX_UNREAD = 1000, MAX_THREADS = 50, MAX_AGENTS = 100;
const RECEIVED_PER_MINUTE = {friend: 60, device: 300};
const RETRY_EVERY_MS = 15_000, LOOKING_MS = 8_000, AT_ONCE = 4;
/** How old the list of friends may be when something is sent or received, and how long the page waits for it. */
const FRIENDS_FRESH_MS = 1_000, FRIENDS_WAIT_MS = 1_500;
const ID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/, THREAD = /^[a-f0-9]{40}$/, AGENT = /^[A-Za-z0-9_.:-]{1,128}$/;
const FRIEND_THREAD = 'friend:';

/** An own computer that is approved and trusted right now. */
export interface InboxDevice {deviceId: string; label: string; publicKey: string; online: boolean}
interface Deps {
  ownerId: () => string;
  scope: () => Promise<string | null>;
  control: () => ComputerOwnerChannel | null;
  friends: (force: boolean) => Promise<PeopleLink[]>;
  main: (force: boolean) => Promise<MainView>;
  /** Null only when the account said it is not one (any more); throws when that is not known. */
  device: (deviceId: string, force: boolean) => Promise<InboxDevice | null>;
  /** The agents on this computer. */
  agents: () => Promise<InboxAgent[]>;
  chat: () => Pick<FriendMessages, 'chats' | 'messages' | 'send' | 'remove' | 'cancel' | 'clear'>;
  store: () => FriendStore;
  system: (before?: number, limit?: number) => Promise<InboxPage>;
  tell: (threadId: string, name: string) => Promise<unknown>;
  told: (threadId: string) => Promise<unknown>;
}
/** Who is on the other side, without the agent. `link` is the connection with a friend and `peer` the key of an own computer: another one is another thread. */
type Party = {type: 'friend'; id: string; link: string; name: string} | {type: 'device'; id: string; peer: string; name: string};
interface Thread {id: string; party: Party; agent: InboxAgent | null; as: InboxAgent | null}
/** `no`: 'gone' ends the thread's sending, 'agent' only what speaks as that agent. */
type Way = {no: 'gone' | 'agent'} | {peer: string | null; /** The friendship this goes under; '' for an own computer. */ link: string};

const deviceOf = (publicKey: string) => deviceIdOf(peerKey(publicKey));
const friendName = (l: PeopleLink) => l.person.nickname ?? l.person.publicId;
const mainOf = (l: PeopleLink) => l.computers.find(c => c.main && !c.viaGoogle);
const friendParty = (l: PeopleLink): Party => ({type: 'friend', id: l.person.publicId, link: l.linkId, name: friendName(l)});
const partyKey = (p: Party) => p.type === 'friend' ? `f:${p.id}:${p.link}` : `d:${p.id}:${p.peer}`;
/** For the limits: a friend stays the same person over all connections, so connecting again does not reset them. */
const limitKey = (p: Party) => p.type === 'friend' ? `f:${p.id}` : partyKey(p);
const shareKey = (publicId: string, linkId: string, agentId: string) => `share:${publicId}:${linkId}:${agentId}`;
const scopeKey = (s: Scope) => JSON.stringify([s.user, s.account]);
const stateKey = (s: Scope, threadId: string) => JSON.stringify([s.user, s.account, threadId]);
const invalid = () => Error('account_input_invalid');
/** One line, and nothing that turns or hides letters: a name must read the same as it is. */
function plainName(value: unknown, fallback: string) {
  const text = typeof value === 'string' ? value.replace(/[\p{Cc}\p{Zl}\p{Zp}\u061c\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/gu, ' ').replace(/\s+/g, ' ').trim() : '';
  return [...text].slice(0, 64).join('').trim() || fallback;
}
function agentId(value: unknown) { if (typeof value !== 'string' || !AGENT.test(value)) throw invalid(); return value; }
function messageId(value: unknown) { if (typeof value !== 'string' || !ID.test(value)) throw invalid(); return value; }
function fields(value: unknown, wanted: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).sort().join(',') !== wanted) throw invalid();
  return value as Record<string, unknown>;
}
function readAgent(value: unknown): InboxAgent { const a = fields(value, 'agentId,name'); return {agentId: agentId(a.agentId), name: plainName(a.name, 'Agent')}; }
/** The account is part of the ID, so a thread or its notice is never taken for one of another account. */
function threadOf(s: Scope, party: Party, agent: InboxAgent | null, as: InboxAgent | null): Thread {
  return {id: createHash('sha256').update(JSON.stringify([s.user, s.account, partyKey(party), agent?.agentId ?? null, as?.agentId ?? null])).digest('hex').slice(0, 40), party, agent, as};
}
/** Who wrote, for a notice: an agent never without its owner. */
const writer = (t: Thread) => t.agent ? `${[...t.agent.name].slice(0, 36).join('')} (${[...t.party.name].slice(0, 36).join('')})` : t.party.name;

export class InboxMessages {
  private sending: Promise<void> | null = null;
  private again = false;
  private nextTry = 0;
  /** Both by stateKey: user, account and thread. */
  private looking = new Map<string, number>();
  private held = new Map<string, InboxHeld>();
  private asked: {control: ComputerOwnerChannel; at: number} | null = null;
  /** The connections of the last list of friends that was really received, and for which account. */
  private known: {scope: string; links: Set<string>} | null = null;
  constructor(private deps: Deps) {}

  private get store() { return this.deps.store(); }
  private async where(): Promise<Scope> { const account = await this.deps.scope(); if (!account) throw Error('account_sign_in_required'); return {user: this.deps.ownerId(), account: account + '#inbox'}; }
  /** After waiting for something: what came back may only be used when this is still the same account. */
  private async still(s: Scope) { if (scopeKey(await this.where()) !== scopeKey(s)) throw Error('account_runtime_changed'); }
  /**
   * The friends of this account. `fresh`: asked from the account service, at most once a second; a change made on
   * this computer counts at once either way.
   */
  private async friends(s: Scope, fresh = false): Promise<PeopleLink[]> {
    const control = this.deps.control(), asked = this.asked, ask = fresh && !(asked && asked.control === control && Date.now() - asked.at < FRIENDS_FRESH_MS);
    const links = await this.deps.friends(ask);
    await this.still(s);
    // Signing out empties the list of friends; that does not mean they are gone.
    if (!control || control !== this.deps.control()) throw Error('account_sign_in_required');
    if (ask) this.asked = {control, at: Date.now()};
    this.known = {scope: scopeKey(s), links: new Set(links.map(l => l.linkId))};
    return links;
  }
  /** Which connections are current, as far as it is known; reading never fails or waits long because of it. */
  private async currentLinks(s: Scope): Promise<Set<string> | null> {
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([this.friends(s).catch(() => undefined), new Promise(done => { timer = setTimeout(done, FRIENDS_WAIT_MS); })]);
    clearTimeout(timer);
    return this.known?.scope === scopeKey(s) ? this.known.links : null;
  }

  /** The page's actions; only the signed-in owner of this computer gets here. */
  async act(input: Record<string, unknown>, signedIn: boolean): Promise<unknown> {
    switch (input.action) {
      case 'inbox': return this.list();
      case 'inbox-messages': return this.messages(input.threadId, input.before, input.looking === true);
      case 'inbox-cancel': return this.cancel(input.threadId, input.messageId);
      case 'inbox-delete': return this.remove(input.threadId, input.messageId, input.mine, input.both);
      case 'inbox-clear': if (input.confirmed !== true) throw invalid(); return this.clear(input.threadId);
    }
    if (!signedIn) throw Error('account_sign_in_required');
    switch (input.action) {
      case 'inbox-agents': return this.agentsOf(await this.party(input));
      case 'inbox-open': return this.openThread(input);
      case 'inbox-send': return this.send(input.threadId, input.text);
      case 'inbox-shared': return this.shared(input.linkId);
      case 'inbox-share-agent': if (input.confirmed !== true) throw invalid(); return this.share(input.linkId, input.agentId, input.shared);
      default: throw invalid();
    }
  }

  // ── Reading ───────────────────────────────────────────────────────────────

  private threads(s: Scope) { return this.store.notes(s, 'thread:').map(n => ({id: n.key.slice(7), ...JSON.parse(n.value)}) as Thread); }
  private thread(s: Scope, id: unknown): Thread {
    if (typeof id !== 'string' || !THREAD.test(id)) throw invalid();
    const note = this.store.note(s, 'thread:' + id);
    if (!note) throw Error('account_inbox_thread_unavailable');
    return {id, ...JSON.parse(note)};
  }
  /** Names may change, who it is may not: that is the thread's ID. */
  private save(s: Scope, t: Thread) {
    const value = JSON.stringify({party: t.party, agent: t.agent, as: t.as}), key = 'thread:' + t.id;
    if (this.store.note(s, key) !== value) this.store.setNote(s, key, value);
  }
  /** A thread of a former connection can only be read. */
  private view(t: Thread, links: Set<string> | null, line?: {last: InboxThread['last']; unread: number}): InboxThread {
    const {party, agent} = t;
    return {
      id: t.id, kind: agent ? `${party.type}-agent` : party.type, as: t.as, readOnly: party.type === 'friend' && !!links && !links.has(party.link), last: line?.last ?? null, unread: line?.unread ?? 0,
      peer: party.type === 'friend' ? {type: 'friend', publicId: party.id, name: party.name, agent} : {type: 'device', deviceId: party.id, name: party.name, agent},
    };
  }
  private friendView(person: {publicId: string; name: string}, line?: {last: InboxThread['last']; unread: number}): InboxThread {
    return {id: FRIEND_THREAD + person.publicId, kind: 'friend', peer: {type: 'friend', ...person, agent: null}, as: null, readOnly: false, last: line?.last ?? null, unread: line?.unread ?? 0};
  }

  async list(): Promise<InboxList> {
    const s = await this.where(), known = new Map(this.threads(s).map(t => [t.id, t]));
    const personal = await this.deps.chat().chats(), notice = (await this.deps.system(undefined, 1)).messages.at(-1);
    const threads = personal.chats.map(c => this.friendView(c.person, c));
    const links = [...known.values()].some(t => t.party.type === 'friend') ? await this.currentLinks(s) : null;
    await this.still(s);
    for (const c of this.store.chats(s)) { const t = known.get(c.person.publicId); if (t) threads.push(this.view(t, links, c)); }
    if (notice) threads.push({id: INBOX_SYSTEM_THREAD, kind: 'system', peer: {type: 'system'}, as: null, readOnly: true, last: {text: notice.text.replace(/\s+/g, ' ').slice(0, 120), direction: 'in', state: 'received', at: notice.at}, unread: 0});
    return {threads: threads.sort((a, b) => (b.last?.at ?? 0) - (a.last?.at ?? 0)), unread: personal.unread + this.store.unread(s)};
  }

  async messages(threadId: unknown, before?: unknown, looking = false): Promise<InboxPage> {
    if (before !== undefined && (!Number.isSafeInteger(before) || Number(before) < 1)) throw invalid();
    if (threadId === INBOX_SYSTEM_THREAD) return this.deps.system(before as number | undefined);
    const friend = this.friendIn(threadId);
    if (friend) return this.deps.chat().messages(friend, before, looking);
    const s = await this.where(), t = this.thread(s, threadId);
    if (looking) { this.looking.set(stateKey(s, t.id), Date.now() + LOOKING_MS); if (this.store.read(s, t.id)) await this.deps.told(t.id).catch(() => undefined); }
    const page = this.store.messages(s, t.id, before as number | undefined), held = this.held.get(stateKey(s, t.id));
    return {more: page.more, messages: page.messages.map(m => held && m.state === 'waiting' ? {...m, held} : m)};
  }
  /** The friend's ID when this is the personal chat, which friend-messages.ts keeps. */
  private friendIn(threadId: unknown) { return typeof threadId === 'string' && threadId.startsWith(FRIEND_THREAD) ? threadId.slice(FRIEND_THREAD.length) : null; }
  private writable(threadId: unknown) { if (threadId === INBOX_SYSTEM_THREAD) throw Error('account_inbox_read_only'); }

  // ── Agents ────────────────────────────────────────────────────────────────

  private async ownAgents(): Promise<InboxAgent[]> { return (await this.deps.agents()).filter(a => AGENT.test(a.agentId)).map(a => ({agentId: a.agentId, name: plainName(a.name, 'Agent')})); }
  /** May this party see this own agent? Every one for the owner's own computers, only the ones shared over this connection for a friend. */
  private isShared(s: Scope, party: Party, id: string) { return party.type === 'device' || this.store.note(s, shareKey(party.id, party.link, id)) !== null; }
  private async ownAgent(s: Scope, party: Party, id: string) {
    const agent = (await this.ownAgents()).find(a => a.agentId === id);
    if (!agent) throw Error('account_inbox_agent_unavailable');
    if (!this.isShared(s, party, id)) throw Error('account_inbox_agent_not_shared');
    return agent;
  }

  async shared(linkId: unknown): Promise<InboxShared> {
    const s = await this.where(), party = friendParty(await this.link(s, linkId));
    return {agents: (await this.ownAgents()).map(a => ({...a, shared: this.isShared(s, party, a.agentId)}))};
  }
  async share(linkId: unknown, id: unknown, shared: unknown) {
    const s = await this.where(), agent = agentId(id), link = await this.link(s, linkId), key = shareKey(link.person.publicId, link.linkId, agent);
    if (typeof shared !== 'boolean') throw invalid();
    if (!shared) this.store.removeNote(s, key);
    else if ((await this.ownAgents()).some(a => a.agentId === agent)) this.store.setNote(s, key, '1');
    else throw Error('account_inbox_agent_unavailable');
    this.deliver();
    return this.shared(linkId);
  }

  private async link(s: Scope, linkId: unknown) {
    if (typeof linkId !== 'string') throw invalid();
    const link = (await this.friends(s)).find(l => l.linkId === linkId);
    if (!link) throw Error('account_people_unavailable');
    return link;
  }
  private async party(input: Record<string, unknown>): Promise<Party> {
    if ((input.linkId === undefined) === (input.deviceId === undefined)) throw invalid();
    if (input.linkId !== undefined) return friendParty(await this.link(await this.where(), input.linkId));
    if (typeof input.deviceId !== 'string') throw invalid();
    const d = await this.deps.device(input.deviceId, true);
    if (!d) throw Error('account_inbox_computer_unavailable');
    return {type: 'device', id: d.deviceId, peer: deviceOf(d.publicKey), name: plainName(d.label, 'Computer')};
  }

  /** Asked from that computer itself: nobody else can say which agents are there. */
  async agentsOf(party: Party): Promise<InboxAgents> {
    const s = await this.where(), key = 'agents:' + partyKey(party), control = this.deps.control();
    const way = await this.way(s, threadOf(s, party, null, null), false).catch(() => null);
    if (control && control === this.deps.control() && way && 'peer' in way && way.peer) {
      const answer = await control.request(way.peer, (party.type === 'friend' ? 'person.' : '') + INBOX_AGENTS, {}).catch(() => null);
      await this.still(s);
      if (Array.isArray(answer?.agents) && answer.agents.length <= MAX_AGENTS) {
        try {
          const kept = {agents: (answer.agents as unknown[]).map(readAgent), at: Date.now()};
          this.store.setNote(s, key, JSON.stringify(kept));
          return {...kept, live: true};
        } catch { /* not a list of agents: as if it had not answered */ }
      }
    }
    const old = this.store.note(s, key);
    return old ? {...JSON.parse(old), live: false} : {agents: [], at: null, live: false};
  }

  async openThread(input: Record<string, unknown>): Promise<{thread: InboxThread}> {
    const to = input.agentId === undefined ? null : agentId(input.agentId), from = input.asAgentId === undefined ? null : agentId(input.asAgentId);
    const s = await this.where(), party = await this.party(input);
    if (party.type === 'friend' && !to && !from) return {thread: this.friendView({publicId: party.id, name: party.name}, (await this.deps.chat().chats()).chats.find(c => c.person.publicId === party.id))};
    const as = from ? await this.ownAgent(s, party, from) : null;
    const agent = to ? (await this.agentsOf(party)).agents.find(a => a.agentId === to) : null;
    if (agent === undefined) throw Error('account_inbox_agent_unavailable');
    await this.still(s);
    const t = threadOf(s, party, agent, as);
    this.save(s, t);
    return {thread: this.view(t, this.known?.scope === scopeKey(s) ? this.known.links : null, this.store.chats(s).find(c => c.person.publicId === t.id))};
  }

  // ── Writing ───────────────────────────────────────────────────────────────

  async send(threadId: unknown, value: unknown) {
    this.writable(threadId);
    const text = messageText(value), friend = this.friendIn(threadId);
    if (friend) {
      const link = (await this.deps.friends(false)).find(l => l.person.publicId === friend);
      if (!link) throw Error('account_people_unavailable');
      return this.deps.chat().send(link.linkId, text);
    }
    const s = await this.where(), t = this.thread(s, threadId), way = await this.way(s, t, false);
    if ('no' in way) throw Error(way.no === 'agent' ? 'account_inbox_agent_unavailable' : t.party.type === 'friend' ? 'account_people_unavailable' : 'account_inbox_computer_unavailable');
    if (this.store.waiting(s, t.id) >= MAX_WAITING) throw Error('account_friends_waiting_full');
    const id = randomUUID(), at = Date.now();
    this.store.add(s, {id, direction: 'out', person: t.id, name: writer(t), link: way.link, text, state: 'waiting', at, read: true});
    this.deliver();
    return {message: {id, direction: 'out', text, state: 'waiting', at}};
  }
  async cancel(threadId: unknown, id: unknown): Promise<InboxCancelled> {
    this.writable(threadId);
    const friend = this.friendIn(threadId), message = messageId(id);
    if (friend) return this.deps.chat().cancel(friend, message);
    const s = await this.where(), t = this.thread(s, threadId), row = this.store.one(s, t.id, 'out', message);
    if (!row || row.gone || row.state !== 'waiting') throw Error('account_inbox_not_waiting');
    this.store.remove(s, t.id, 'out', message, true);
    this.deliver();
    return {cancelled: true, mayHaveArrived: row.tries > 0};
  }
  async remove(threadId: unknown, id: unknown, mine: unknown, both: unknown) {
    this.writable(threadId);
    const friend = this.friendIn(threadId), message = messageId(id);
    if (friend) return this.deps.chat().remove(friend, message, mine, both);
    if (typeof mine !== 'boolean' || typeof both !== 'boolean' || both && !mine) throw invalid();
    const s = await this.where(), t = this.thread(s, threadId), deleted = this.store.remove(s, t.id, mine ? 'out' : 'in', message, both);
    if (both) this.deliver();
    return {deleted};
  }
  async clear(threadId: unknown) {
    this.writable(threadId);
    const friend = this.friendIn(threadId);
    if (friend) return this.deps.chat().clear(friend);
    const s = await this.where(), t = this.thread(s, threadId);
    this.store.clear(s, t.id);
    await this.deps.told(t.id).catch(() => undefined);
    return {cleared: true};
  }

  /** May this thread still be written in, and where exactly does it go? Asked again before every message that leaves. */
  private async way(s: Scope, t: Thread, force: boolean): Promise<Way> {
    const {party} = t, control = this.deps.control();
    let peer: string | null, linkId = '';
    if (party.type === 'friend') {
      // The same person over another connection is not the one this was written to.
      const link = (await this.friends(s, true)).find(l => l.linkId === party.link && l.person.publicId === party.id);
      if (!link) return {no: 'gone'};
      if (!(await this.deps.main(false)).here && !(await this.deps.main(true)).here) throw Error('account_friends_not_main');
      const target = mainOf(link);
      linkId = link.linkId;
      peer = target?.presence === 'online' ? deviceOf(target.publicKey) : null;
    } else {
      const d = await this.deps.device(party.id, force);
      // The same computer with another key is not the one this was written to.
      if (!d || deviceOf(d.publicKey) !== party.peer) return {no: 'gone'};
      peer = d.online ? party.peer : null;
    }
    const agents = t.as ? await this.ownAgents() : [];
    await this.still(s);
    if (control !== this.deps.control()) throw Error('account_runtime_changed');
    if (t.as && (!agents.some(a => a.agentId === t.as!.agentId) || !this.isShared(s, party, t.as.agentId))) return {no: 'agent'};
    return {peer, link: linkId};
  }

  /** Called every few seconds while this computer is signed in. */
  tick() {
    const now = Date.now();
    if (now < this.nextTry) return;
    this.nextTry = now + RETRY_EVERY_MS;
    void this.where().then(s => { if (this.store.outboxPeople(s).length || this.store.notes(s, 'share:').length) this.deliver(); }).catch(() => undefined);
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
    await this.forgetRemoved(s, control).catch(() => undefined);
    const waiting = new Set(this.store.outboxPeople(s)), parties = new Map<string, Thread[]>();
    for (const t of this.threads(s)) if (waiting.has(t.id)) parties.set(partyKey(t.party), [...parties.get(partyKey(t.party)) ?? [], t]);
    const all = [...parties.values()];
    // The channel has few places and is shared with everything else the computers ask each other.
    for (let i = 0; i < all.length; i += AT_ONCE) await Promise.all(all.slice(i, i + AT_ONCE).map(threads => this.sendTo(control, s, threads).catch(() => undefined)));
  }
  /** A friend who was removed loses the agents too: being friends again starts without them. */
  private async forgetRemoved(s: Scope, control: ComputerOwnerChannel) {
    const shares = this.store.notes(s, 'share:');
    if (!shares.length) return;
    const current = (await this.friends(s)).map(l => shareKey(l.person.publicId, l.linkId, ''));
    if (this.deps.control() !== control) return;
    for (const n of shares) if (!current.some(prefix => n.key.startsWith(prefix))) this.store.removeNote(s, n.key);
  }
  /** Everything for one friend or computer, each thread in the order it was written. */
  private async sendTo(control: ComputerOwnerChannel, s: Scope, threads: Thread[]) {
    const prefix = threads[0].party.type === 'friend' ? 'person.' : '';
    const hold = (x: Thread, why: InboxHeld) => this.held.set(stateKey(s, x.id), why);
    let first = true;
    for (const t of threads) for (const m of this.store.outbox(s, t.id)) {
      const way = await this.way(s, t, first);
      first = false;
      if (this.deps.control() !== control) return;
      if ('no' in way && way.no === 'gone') { this.store.stopSending(s, t.id); this.held.delete(stateKey(s, t.id)); break; }
      let peer = 'peer' in way ? way.peer : null;
      // Written under an earlier friendship with the same person: not sent under this one.
      if ('peer' in way) this.store.stopObsolete(s, t.id, way.link);
      if ('no' in way) {
        if (!m.remove) { this.store.failed(s, t.id, m.id); continue; }
        // The agent is no longer there, but a deletion of what it wrote still has to go.
        const plain = await this.way(s, {...t, as: null}, false);
        peer = 'peer' in plain ? plain.peer : null;
        if (this.deps.control() !== control) return;
      }
      if (!peer) { for (const x of threads) hold(x, 'offline'); return; }
      // Cancelled or deleted while this was being asked.
      if (!m.remove) { const now = this.store.one(s, t.id, 'out', m.id); if (!now || now.gone || now.state !== 'waiting') continue; }
      this.store.tried(s, t.id, m.id);
      let refused = false;
      const answer = await control.request(peer, prefix + (m.remove ? INBOX_DELETE : INBOX_SEND), m.remove ? {messageId: m.id} : {messageId: m.id, text: m.text, from: t.as, to: t.agent?.agentId ?? null})
        .catch((error: unknown) => { refused = error instanceof Error && error.message === 'computer_owner_request_refused'; return null; });
      if (answer?.received === true) {
        this.held.delete(stateKey(s, t.id));
        if (m.remove) this.store.removedThere(s, t.id, m.id); else this.store.delivered(s, t.id, m.id);
      } else if (answer?.refused === 'agent' && !m.remove) this.store.failed(s, t.id, m.id);
      else if (refused || answer) { hold(t, 'refused'); break; }
      else { for (const x of threads) hold(x, 'offline'); return; }
    }
  }

  // ── Receiving ─────────────────────────────────────────────────────────────

  /** From a friend's main computer, to this owner's main computer. */
  async receiveFriend(peer: string, request: {operation: string; input: unknown}) {
    // Which connection it is decides what may be seen and where it is kept: never an old list for that.
    const s = await this.where(), link = (await this.friends(s, true)).find(l => { const c = mainOf(l); return !!c && deviceOf(c.publicKey) === peer; });
    if (!link) throw Error('account_people_unavailable');
    if (!(await this.deps.main(false)).here && !(await this.deps.main(true)).here) throw Error('account_friends_not_main');
    return this.receive(s, friendParty(link), request.operation.replace(/^person\./, ''), request.input);
  }
  /** From an own computer; the caller already checked that it is approved and trusted. */
  async receiveDevice(from: {deviceId: string; label: string; publicKey: string}, request: {operation: string; input: unknown}) {
    return this.receive(await this.where(), {type: 'device', id: from.deviceId, peer: deviceOf(from.publicKey), name: plainName(from.label, 'Computer')}, request.operation, request.input);
  }

  /** Who it comes from is only ever `party`, the computer that authenticated, never something in the message. */
  private async receive(s: Scope, party: Party, operation: string, input: unknown): Promise<InboxWireAnswer | {agents: InboxAgent[]}> {
    const agents = await this.ownAgents(), visible = (id: string) => agents.find(a => a.agentId === id && this.isShared(s, party, id));
    // Another account signed in while this was being asked: it is not theirs.
    await this.still(s);
    if (operation === INBOX_AGENTS) { fields(input, ''); return {agents: agents.filter(a => visible(a.agentId)).slice(0, MAX_AGENTS)}; }
    // Nothing is waited for from here to the stored message, so a deletion cannot slip in between.
    const counted = this.threads(s).filter(t => limitKey(t.party) === limitKey(party)), own = counted.filter(t => partyKey(t.party) === partyKey(party)), lost = 'gone:' + limitKey(party), since = Date.now() - 60_000;
    const full = () => counted.reduce((n, t) => n + this.store.receivedSince(s, t.id, since), this.store.receivedSince(s, lost, since)) >= RECEIVED_PER_MINUTE[party.type];
    if (operation === INBOX_DELETE) {
      const id = messageId(fields(input, 'messageId').messageId), t = own.find(x => this.store.one(s, x.id, 'in', id));
      if (t) this.store.remove(s, t.id, 'in', id, false);
      // Not here yet: its ID is kept, so a late copy stays away. That costs a row, so it counts like a message.
      else if (!this.store.one(s, lost, 'in', id)) { if (full()) throw Error('account_people_capacity'); this.store.removedByFriend(s, lost, '', id); }
      return {received: true};
    }
    if (operation !== INBOX_SEND) throw invalid();
    const body = fields(input, 'from,messageId,text,to'), id = messageId(body.messageId), text = messageText(body.text);
    const from = body.from === null ? null : readAgent(body.from), to = body.to === null ? null : agentId(body.to);
    // The personal chat between friends has its own way in and its own rules.
    if (party.type === 'friend' && !from && !to) throw invalid();
    if (this.store.one(s, lost, 'in', id) || own.some(t => this.store.one(s, t.id, 'in', id))) return {received: true};
    const as = to ? visible(to) : null;
    if (as === undefined) return {refused: 'agent'};
    const t = threadOf(s, party, from, as), isNew = !own.some(x => x.id === t.id);
    if (isNew && counted.length >= MAX_THREADS || full() || this.store.unreadFrom(s, t.id) >= MAX_UNREAD) throw Error('account_people_capacity');
    this.save(s, t);
    const at = Date.now(), added = this.store.add(s, {id, direction: 'in', person: t.id, name: writer(t), link: party.type === 'friend' ? party.link : '', text, state: 'received', at, read: false});
    if (added && (this.looking.get(stateKey(s, t.id)) ?? 0) <= at) await this.deps.tell(t.id, writer(t)).catch(() => undefined);
    return {received: true};
  }
}
