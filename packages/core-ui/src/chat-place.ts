/**
 * CHAT-MODES-01: what the chat sidebar shows (Recents, Projects, Meetings, Scheduled, Bot) and the chats opened in
 * this window, in order, for Back and Forward in the title bar. One small store the title bar and the sidebar share.
 */
/** BOT-CHAT-01: 'bots' = the owner's one to one chats, listed by agent. */
export type ChatPlace = 'recents' | 'projects' | 'meetings' | 'scheduled' | 'bots';
type State = Readonly<{ place: ChatPlace; history: readonly string[]; at: number }>;

let state: State = { place: 'recents', history: [], at: -1 };
const listeners = new Set<() => void>();
const publish = (next: Partial<State>) => { state = { ...state, ...next }; listeners.forEach(fn => fn()); };

/** At most this many opened chats are remembered for Back. */
const MAX_HISTORY = 100;

export const chatPlace = {
  getSnapshot: (): State => state,
  subscribe: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
  set(place: ChatPlace) { if (place !== state.place) publish({ place }); },
  /** A chat was opened: it becomes the newest step (a chat opened after Back drops the steps after it). */
  visited(id: string | null) {
    if (!id || state.history[state.at] === id) return;
    const history = [...state.history.slice(0, state.at + 1), id].slice(-MAX_HISTORY);
    publish({ history, at: history.length - 1 });
  },
  canBack: () => state.at > 0,
  canForward: () => state.at >= 0 && state.at < state.history.length - 1,
  /** The chat to open for Back (-1) or Forward (+1), or null. */
  step(by: -1 | 1): string | null {
    const at = state.at + by;
    if (at < 0 || at >= state.history.length) return null;
    publish({ at });
    return state.history[at];
  },
  /** Tests only: a fresh store. */
  reset() { state = { place: 'recents', history: [], at: -1 }; listeners.forEach(fn => fn()); },
};
