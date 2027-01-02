import {useCallback, useEffect, useRef, useState} from 'react';
import type {SessionClient} from './session';
import {people, peopleWords} from './ComputerPeople';
import {writingBlock} from './OrbitSection';
import type {MainView} from './orbit-state';
import {tr} from './i18n';

/**
 * The Inbox adapter: the only file of the page that knows the wire contract (packages/backend/src/accounts/inbox.ts).
 * A thread is a fixed pair: who is on the other side (`peer`) and who speaks here (`as`). An agent's thread is
 * therefore never its owner's thread, and a message is only text: nothing here starts work.
 */
export type InboxKind = 'friend' | 'friend-agent' | 'device' | 'device-agent' | 'system';
export interface InboxAgent {agentId: string; name: string}
export type InboxSharedAgent = InboxAgent & {shared: boolean};
export type InboxPeer =
  | {type: 'friend'; publicId: string; name: string; agent: InboxAgent | null}
  | {type: 'device'; deviceId: string; name: string; agent: InboxAgent | null}
  | {type: 'system'};
export type InboxState = 'waiting' | 'delivered' | 'failed' | 'received';
export interface InboxMessage {id: string; direction: 'out' | 'in'; text: string; state: InboxState; at: number; /** Why it still waits, as far as the last try knows. */ held?: 'offline' | 'refused'}
export interface InboxThread {id: string; kind: InboxKind; peer: InboxPeer; /** Who speaks here; null is you personally. */ as: InboxAgent | null; readOnly: boolean; last: Pick<InboxMessage, 'text' | 'direction' | 'state' | 'at'> | null; unread: number}
/** Whom to write to: a friend, one of your computers, or one agent of either. */
export type InboxTarget = ({linkId: string} | {deviceId: string}) & {agentId?: string};
/** What another page or a notice asks the Inbox to show; `n` makes the same wish count again. */
export type InboxFocus = {n: number} & ({target: InboxTarget} | {threadId: string});

/** Whose Inbox is on screen. `n` changes with the person or the account; `focusOf` is the `n` in which the focus was asked for. */
export interface InboxOwner {client: SessionClient; visit: number; scope: string; focus: InboxFocus | null; /** Signed in to the account when it was last known; null until the account said anything. */ signed: boolean | null; n: number; focusOf: number}
/** What the account says about the sign-in. A lost connection is neither: it comes back by itself. */
export const signOf = (s: {connected?: boolean; mapping?: unknown; reconnect?: string} | null | undefined): 'in' | 'out' | undefined => !s ? undefined : s.connected ? 'in' : !s.mapping || s.reconnect === 'ended' ? 'out' : undefined;
/**
 * The page is built anew for every `n`, so no draft, form, open thread or late answer crosses over: for another person,
 * another account, and once when the sign-in ends. The first answer about the account and a lost connection are no change.
 * An account first seen while it reconnects counts as signed in, so its end still empties the page; one that ended stays out until it is in again.
 */
export function nextOwner(old: InboxOwner | null, {sign, ...now}: Pick<InboxOwner, 'client' | 'visit' | 'scope' | 'focus'> & {sign?: 'in' | 'out'}): InboxOwner {
  const signedFrom = (before: boolean | null) => sign ? sign === 'in' : before ?? (now.scope ? true : null);
  if (!old) return {...now, signed: signedFrom(null), n: 0, focusOf: 0};
  const person = old.client !== now.client || old.visit !== now.visit, account = !!old.scope && !!now.scope && old.scope !== now.scope, left = old.signed === true && sign === 'out';
  const signed = signedFrom(person || account ? null : old.signed);
  const scope = now.scope || (person ? '' : old.scope), n = person || account || left ? old.n + 1 : old.n, focusOf = old.focus === now.focus ? old.focusOf : n;
  return n === old.n && scope === old.scope && signed === old.signed && now.focus === old.focus ? old : {...now, scope, signed, n, focusOf};
}

export const INBOX_TEXT_CHARS = 4000;
const LIST_MS = 5000, IDLE_MS = 30_000, MESSAGES_MS = 2500, MAX_PAGES = 20;

export const inboxApi = {
  list: (client: SessionClient): Promise<{threads: InboxThread[]; unread: number}> => people(client, {action: 'inbox'}),
  page: (client: SessionClient, threadId: string, at: {before: number} | {looking: boolean}): Promise<{messages: InboxMessage[]; more: number | null}> => people(client, {action: 'inbox-messages', threadId, ...at}),
  /** `live` false: the other side did not answer, this is what it said last. */
  agents: (client: SessionClient, target: InboxTarget): Promise<{agents: InboxAgent[]; live?: boolean}> => people(client, {action: 'inbox-agents', ...target}),
  /** Your own agents, and which of them this one friend may see. */
  shared: (client: SessionClient, linkId: string): Promise<{agents: InboxSharedAgent[]}> => people(client, {action: 'inbox-shared', linkId}),
  /** Only after the owner pressed the button of exactly this agent. */
  shareAgent: (client: SessionClient, linkId: string, agentId: string, shared: boolean): Promise<{agents: InboxSharedAgent[]}> => people(client, {action: 'inbox-share-agent', linkId, agentId, shared, confirmed: true}),
  open: (client: SessionClient, target: InboxTarget): Promise<{thread: InboxThread}> => people(client, {action: 'inbox-open', ...target}),
  send: (client: SessionClient, threadId: string, text: string): Promise<{message: InboxMessage}> => people(client, {action: 'inbox-send', threadId, text}),
  cancel: (client: SessionClient, threadId: string, messageId: string): Promise<{cancelled: true; mayHaveArrived: boolean}> => people(client, {action: 'inbox-cancel', threadId, messageId}),
};

/** Plain words for an answer; never a code on screen. */
export function inboxWords(code: string) {
  const words: Record<string, () => string> = {
    account_inbox_thread_unavailable: () => tr('inbox.threadUnavailable'),
    account_inbox_read_only: () => tr('inbox.readOnlyText'),
    account_inbox_agent_unavailable: () => tr('inbox.agentUnavailable'),
    account_inbox_agent_not_shared: () => tr('inbox.agentNotShared'),
    account_inbox_computer_unavailable: () => tr('inbox.computerUnavailable'),
    account_inbox_not_waiting: () => tr('inbox.alreadyLeft'),
  };
  return Object.hasOwn(words, code) ? words[code]() : peopleWords(code);
}

export const isAgentThread = (t: InboxThread) => t.kind === 'friend-agent' || t.kind === 'device-agent';
/** The friend or computer behind the thread, also when one of their agents is written to. */
export const ownerName = (t: InboxThread) => t.peer.type === 'system' ? 'Girru' : t.peer.name;
export const threadName = (t: InboxThread) => t.peer.type === 'system' ? 'Girru' : t.peer.agent?.name ?? t.peer.name;
/** Who that is. An agent is always named together with its owner: its name alone proves nothing. */
export function threadRole(t: InboxThread) {
  const role = t.kind === 'friend' ? tr('inbox.friend') : t.kind === 'friend-agent' ? tr('inbox.agentOf', {name: ownerName(t)}) : t.kind === 'device' ? tr('inbox.yourComputer') : t.kind === 'device-agent' ? tr('inbox.agentOn', {name: ownerName(t)}) : tr('inbox.systemNotice');
  return t.as ? tr('inbox.roleAs', {role, agent: t.as.name}) : role;
}
export function threadMatches(t: InboxThread, query: string) {
  const q = query.trim().toLowerCase();
  return !q || [threadName(t), threadRole(t), t.last?.text ?? ''].some(s => s.toLowerCase().includes(q));
}
/** The thread a “sent you a message” notice means. Its place is still called `orbit`, with a thread's ID or the friend's Girru ID. */
export const noticeThread = (place: string, id: string) => place === 'inbox' || /^[a-f0-9]{40}$/.test(id) ? id : /^GR-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(id) ? 'friend:' + id : null;
/** A thread just opened has no message yet, so the list may not know it. */
export const withOpened = (threads: InboxThread[], opened: InboxThread | null) => opened && !threads.some(t => t.id === opened.id) ? [opened, ...threads] : threads;

export type InboxBlock = ReturnType<typeof writingBlock> | 'read-only' | 'gone';
/** Why nothing can be written here now, or null. `null` for `signedIn`, `linked` and `listed`: not known yet, so nothing is sent until it is. */
export function inboxBlock(t: InboxThread, o: {signedIn: boolean | null; main: MainView | null; /** Still your friend. */ linked: boolean | null; /** Still one of your computers. */ listed: boolean | null}): InboxBlock {
  if (t.readOnly || t.peer.type === 'system') return 'read-only';
  if (o.signedIn === null) return 'reading';
  if (!o.signedIn) return 'signed-out';
  if (t.peer.type === 'friend') return o.linked === null ? 'reading' : writingBlock({linked: o.linked, signedIn: true, main: o.main});
  return o.listed === null ? 'reading' : o.listed ? null : 'gone';
}

/** All threads; slower while the page is not shown (only its badge needs them then). `threads` is null until the first answer. */
export function useInbox(client: SessionClient, active: boolean, scope: string) {
  const [state, setState] = useState<{threads: InboxThread[] | null; unread: number; failed: boolean}>({threads: null, unread: 0, failed: false});
  const asked = useRef(0);
  const refresh = useCallback(async () => {
    const mine = ++asked.current;
    try { const r = await inboxApi.list(client); if (mine === asked.current) setState({threads: r.threads ?? [], unread: r.unread ?? 0, failed: false}); }
    catch (e) { if (mine === asked.current) setState(old => (e as Error).message === 'account_sign_in_required' ? {threads: [], unread: 0, failed: false} : {...old, failed: true}); }
  }, [client]);
  useEffect(() => { asked.current++; setState({threads: null, unread: 0, failed: false}); }, [client, scope]);
  useEffect(() => { void refresh(); const t = setInterval(() => void refresh(), active ? LIST_MS : IDLE_MS); return () => clearInterval(t); }, [refresh, active, scope]);
  return {...state, refresh};
}

/** One thread, oldest first. What is on screen counts as read only while the window is really in front. */
export function useInboxMessages(client: SessionClient, threadId: string, active: boolean) {
  const [state, setState] = useState<{messages: InboxMessage[]; more: number | null} | null>(null);
  const pages = useRef(1), asked = useRef(0);
  const refresh = useCallback(async () => {
    const mine = ++asked.current, looking = document.visibilityState === 'visible' && document.hasFocus();
    try {
      let list: InboxMessage[] = [], before: number | null = null;
      // Every shown page is read again, so a message deleted on the other side also leaves the older part.
      for (let i = 0; i < pages.current; i++) {
        const r: {messages: InboxMessage[]; more: number | null} = await inboxApi.page(client, threadId, before === null ? {looking} : {before});
        list = [...r.messages, ...list]; before = r.more;
        if (before === null) break;
      }
      if (mine === asked.current) setState({messages: list, more: before});
    } catch { /* what was shown stays */ }
  }, [client, threadId]);
  useEffect(() => { pages.current = 1; asked.current++; setState(null); }, [client, threadId]);
  useEffect(() => { if (!active) return; void refresh(); const t = setInterval(() => void refresh(), MESSAGES_MS); return () => clearInterval(t); }, [active, refresh]);
  const older = useCallback(async () => { if (pages.current < MAX_PAGES) pages.current++; await refresh(); }, [refresh]);
  return {messages: state?.messages ?? null, more: !!state?.more && pages.current < MAX_PAGES, refresh, older};
}
