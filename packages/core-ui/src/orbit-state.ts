import {useCallback, useEffect, useRef, useState} from 'react';
import type {SessionClient} from './session';
import {people, type LinkedPerson, type PersonTask} from './ComputerPeople';

/** Messages with friends. They are on this computer only, so they are read here also while signed out. */
export interface FriendChat {person: {publicId: string; name: string}; last: {text: string; direction: 'out' | 'in'; state: MessageState; at: number}; unread: number}
export type MessageState = 'waiting' | 'delivered' | 'failed' | 'received';
export interface FriendMessage {id: string; direction: 'out' | 'in'; text: string; state: MessageState; at: number}
/** `old`: the account service does not know main computers yet, so friends cannot write to each other. */
export interface MainView {state: 'set' | 'ask' | 'gone' | 'old'; here: boolean; deviceId?: string | null; computers?: string[]; second?: 'code' | 'password' | null}

const CHATS_MS = 5000, IDLE_MS = 30_000, MESSAGES_MS = 2500, MAX_PAGES = 20;

/** The chats and how many messages are new; slower while the page is not shown (only its badge needs them then). */
export function useFriendChats(client: SessionClient, active: boolean, scope: string) {
  const [chats, setChats] = useState<FriendChat[]>([]);
  const refresh = useCallback(async () => {
    const r = await people(client, {action: 'chats'}).catch((e: Error) => e.message === 'account_sign_in_required' ? {chats: []} : null);
    if (r) setChats(r.chats ?? []);
  }, [client]);
  useEffect(() => { setChats([]); }, [client, scope]);
  useEffect(() => { void refresh(); const t = setInterval(() => void refresh(), active ? CHATS_MS : IDLE_MS); return () => clearInterval(t); }, [refresh, active, scope]);
  return {chats, unread: chats.reduce((n, c) => n + c.unread, 0), refresh};
}

/** Which of your computers is the main one. Null until the account answered. */
export function useMainComputer(client: SessionClient, active: boolean, ready: boolean, scope: string) {
  const [main, setMain] = useState<MainView | null>(null);
  const refresh = useCallback(async () => { const r = await people(client, {action: 'main'}).catch(() => null); if (r) setMain(r as MainView); }, [client]);
  useEffect(() => { setMain(null); }, [client, scope]);
  useEffect(() => { if (!active || !ready) return; void refresh(); const t = setInterval(() => void refresh(), 15_000); return () => clearInterval(t); }, [active, ready, refresh, scope]);
  return {main, refresh, set: setMain};
}

/** One chat, newest part first read; what is on screen counts as read only while the window is really in front. */
export function useFriendMessages(client: SessionClient, publicId: string | null, active: boolean) {
  const [state, setState] = useState<{person: string; messages: FriendMessage[]; more: number | null} | null>(null);
  const pages = useRef(1), asked = useRef(0);
  const refresh = useCallback(async () => {
    if (!publicId) return;
    const mine = ++asked.current, looking = document.visibilityState === 'visible' && document.hasFocus();
    try {
      let list: FriendMessage[] = [], before: number | null = null;
      // Every shown page is read again, so a message the friend deleted also leaves the older part.
      for (let i = 0; i < pages.current; i++) {
        const r: {messages: FriendMessage[]; more: number | null} = await people(client, {action: 'messages', publicId, ...(before === null ? {looking} : {before})});
        list = [...r.messages, ...list]; before = r.more;
        if (before === null) break;
      }
      if (mine === asked.current) setState({person: publicId, messages: list, more: before});
    } catch { /* what was shown stays */ }
  }, [client, publicId]);
  useEffect(() => { pages.current = 1; asked.current++; setState(null); }, [client, publicId]);
  useEffect(() => { if (!active || !publicId) return; void refresh(); const t = setInterval(() => void refresh(), MESSAGES_MS); return () => clearInterval(t); }, [active, publicId, refresh]);
  const older = useCallback(async () => { if (pages.current < MAX_PAGES) pages.current++; await refresh(); }, [refresh]);
  const shown = state?.person === publicId ? state : null;
  return {messages: shown?.messages ?? null, more: !!shown?.more && pages.current < MAX_PAGES, refresh, older};
}

/** Everyone in the sidebar: friends, the last written first, then people who are not connected any more but whose chat is still here. */
export function friendRows(folk: LinkedPerson[], chats: FriendChat[], known: boolean) {
  const byId = new Map(chats.map(c => [c.person.publicId, c]));
  const friends = folk.map(link => ({publicId: link.person.publicId, name: link.person.nickname ?? link.person.publicId, link: link as LinkedPerson | null, chat: byId.get(link.person.publicId) ?? null}));
  const linked = new Set(friends.map(f => f.publicId));
  const rest = chats.filter(c => !linked.has(c.person.publicId)).map(c => ({publicId: c.person.publicId, name: c.person.name, link: null as LinkedPerson | null, chat: c as FriendChat | null}));
  friends.sort((a, b) => (b.chat?.last.at ?? b.link?.linkedAt ?? 0) - (a.chat?.last.at ?? a.link?.linkedAt ?? 0));
  // Without an answer from the account nobody knows who is still connected: all are shown as friends.
  return known ? {friends, former: rest} : {friends: [...friends, ...rest], former: []};
}
export type FriendRow = ReturnType<typeof friendRows>['friends'][number];

/** Messages and tasks of one friend in the order they happened. */
export function chatStream(messages: FriendMessage[], tasks: PersonTask[]) {
  return [...messages.map(message => ({at: message.at, key: message.direction + message.id, message, task: null})), ...tasks.map(task => ({at: task.createdAt, key: 'task' + task.direction + task.id, message: null, task}))].sort((a, b) => a.at - b.at);
}
