// NOTIFY-01: the page side of the one notification system. One store per session: it reads
// the cards once, then follows the live feed (a long poll, each wait under the bridge limit),
// decides which cards show at the side of the window, and keeps the person's card settings.
import type { SessionClient } from './session';
import type { Notice, NoticeSettings, NoticeAnswerInput, CardPosition } from './notifications-contract';
import { NOTICE_LIST_PATH, NOTICE_SETTINGS_PATH, NOTICE_CARDS_PATH, NOTICE_READ_ALL_PATH, noticeFeedPath } from './notifications-contract.js';

export type NoticeSnapshot = {
  loaded: boolean;
  notices: Notice[];
  /** Ids shown as side cards now, newest last. */
  stack: string[];
  settings: NoticeSettings;
  centerOpen: boolean;
  /** A card forgotten a moment ago that Undo can bring back. */
  forgetting: Notice | null;
};

export const DEFAULT_NOTICE_SETTINGS: NoticeSettings = { cardPosition: 'top-right', dndUntil: null, dndEnabled: false, dndStart: '22:00', dndEnd: '07:00', channelSound: true, mutedSources: [], touchIdJoin: true };
const FADE_MS = 6000;
const FORGET_UNDO_MS = 8000;

type Desktop = { notifyCard?: (v: { title: string; body: string; security: boolean }) => Promise<boolean> };
const desktop = (): Desktop | undefined => (typeof window === 'undefined' ? undefined : (window as unknown as { dproApp?: Desktop }).dproApp);

/** Do not disturb right now: "until" or the daily schedule (board D3: security cards still show, silently). */
export function dndActive(s: NoticeSettings, now = new Date()): boolean {
  if (s.dndUntil && Date.parse(s.dndUntil) > now.getTime()) return true;
  if (!s.dndEnabled) return false;
  const mins = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  const cur = now.getHours() * 60 + now.getMinutes(), a = mins(s.dndStart), b = mins(s.dndEnd);
  return a <= b ? cur >= a && cur < b : cur >= a || cur < b;
}

/** Cards that wait for the person: they stay at the side until answered or set aside with Later. */
export const waitsForYou = (n: Notice) => n.state === 'open' && (n.kind === 'needs-you' || n.kind === 'question');

/** Right-to-left languages mirror left and right. */
export function placeFor(position: CardPosition, rtl: boolean): CardPosition {
  if (!rtl) return position;
  return position.endsWith('-left') ? position.replace('-left', '-right') as CardPosition : position.endsWith('-right') ? position.replace('-right', '-left') as CardPosition : position;
}

function chime() {
  try {
    const Ctx = (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx(), o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(880, ctx.currentTime); o.frequency.exponentialRampToValueAtTime(1320, ctx.currentTime + 0.12);
    g.gain.setValueAtTime(0.0001, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.06, ctx.currentTime + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.35);
    o.connect(g).connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.4); o.onended = () => void ctx.close();
  } catch { /* no sound on this computer */ }
}

export type NoticeStore = ReturnType<typeof createNoticeStore>;

export function createNoticeStore(client: SessionClient) {
  let snap: NoticeSnapshot = { loaded: false, notices: [], stack: [], settings: DEFAULT_NOTICE_SETTINGS, centerOpen: false, forgetting: null };
  const listeners = new Set<() => void>();
  const seen = new Set<string>();
  const fades = new Map<string, ReturnType<typeof setTimeout>>();
  let cursor = 0, running = false, stopped = false, forgetTimer: ReturnType<typeof setTimeout> | null = null;
  const set = (next: Partial<NoticeSnapshot>) => { snap = { ...snap, ...next }; for (const l of listeners) l(); };
  const req = async (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown) => {
    const r = await client.request((body === undefined ? { method, path } : { method, path, body }) as never);
    if (r.status < 200 || r.status >= 300) throw Error((r.body as { code?: string })?.code ?? 'notice_unavailable');
    return r.body as any;
  };
  const sorted = (list: Notice[]) => [...list].sort((a, b) => (b.createdAt > a.createdAt ? 1 : b.createdAt < a.createdAt ? -1 : b.changedAt - a.changedAt));

  function scheduleFade(n: Notice) {
    if (n.kind !== 'info' && n.kind !== 'rich' && !(n.kind === 'progress' && n.payload.progress?.value === 1)) return;
    if (fades.has(n.id)) return;
    fades.set(n.id, setTimeout(() => { fades.delete(n.id); dropFromStack(n.id); }, FADE_MS));
  }
  function dropFromStack(id: string) { const t = fades.get(id); if (t) { clearTimeout(t); fades.delete(id); } if (snap.stack.includes(id)) set({ stack: snap.stack.filter(x => x !== id) }); }

  function merge(incoming: Notice[], live: boolean) {
    if (!incoming.length) return;
    const byId = new Map(snap.notices.map(n => [n.id, n]));
    let stack = [...snap.stack];
    const quiet = dndActive(snap.settings);
    let rang = false;
    for (const n of incoming) {
      const before = byId.get(n.id);
      byId.set(n.id, n);
      const fresh = !seen.has(n.id);
      seen.add(n.id);
      if (n.state !== 'open') { stack = stack.filter(x => x !== n.id); continue; }
      if (n.kind === 'progress' && n.payload.progress?.value === 1) scheduleFade(n);
      if (!fresh || n.isRead || !live) continue;
      if (quiet && n.priority !== 'security') continue;
      if (!stack.includes(n.id)) stack.push(n.id);
      scheduleFade(n);
      if (!before && !quiet && snap.settings.channelSound) rang = true;
      if (typeof document !== 'undefined' && (document.hidden || !document.hasFocus())) void desktop()?.notifyCard?.({ title: n.title, body: n.body, security: n.priority === 'security' }).catch(() => false);
    }
    if (rang) chime();
    set({ notices: sorted([...byId.values()]), stack: stack.slice(-8) });
  }

  async function loop() {
    while (!stopped) {
      try {
        const r = await req('GET', noticeFeedPath(cursor, true));
        cursor = Math.max(cursor, Number(r.cursor) || 0);
        merge(r.notices ?? [], true);
      } catch {
        // Signed out, offline or the backend restarting: wait a little and read again.
        await new Promise(done => setTimeout(done, 4000));
      }
    }
  }

  return {
    subscribe(l: () => void) { listeners.add(l); return () => listeners.delete(l); },
    getSnapshot: () => snap,
    async start() {
      if (running) return;
      running = true; stopped = false;
      try {
        const [list, s] = await Promise.all([req('GET', NOTICE_LIST_PATH), req('GET', NOTICE_SETTINGS_PATH).catch(() => ({ settings: DEFAULT_NOTICE_SETTINGS }))]);
        const notices: Notice[] = list.notices ?? [];
        for (const n of notices) seen.add(n.id);
        cursor = notices.reduce((m, n) => Math.max(m, n.changedAt), 0);
        // What waited while Girru was closed shows again: open, unread requests and questions.
        const stack = notices.filter(n => waitsForYou(n) && !n.isRead).map(n => n.id).reverse().slice(-4);
        set({ loaded: true, notices: sorted(notices), settings: s.settings ?? DEFAULT_NOTICE_SETTINGS, stack });
      } catch { set({ loaded: true }); }
      void loop();
    },
    stop() { stopped = true; running = false; },
    open(centerOpen: boolean) { set({ centerOpen }); },
    toggle() { set({ centerOpen: !snap.centerOpen }); },
    /** ✕ = Later: the card leaves the side; it stays in the notification center. */
    later(id: string) { dropFromStack(id); },
    holdFade(id: string, hold: boolean) {
      if (hold) { const t = fades.get(id); if (t) { clearTimeout(t); fades.delete(id); } return; }
      const n = snap.notices.find(x => x.id === id); if (n && snap.stack.includes(id)) scheduleFade(n);
    },
    async answer(id: string, input: NoticeAnswerInput) {
      const r = await req('POST', `/api/notifications/${encodeURIComponent(id)}/answer`, input);
      if (r.notice) merge([r.notice], false);
      return r.notice as Notice;
    },
    async markRead(id: string, read = true) {
      const r = await req('PATCH', `/api/notifications/${encodeURIComponent(id)}`, { read });
      if (r.notice) merge([r.notice], false);
    },
    async markAllRead() { await req('PATCH', NOTICE_READ_ALL_PATH); set({ notices: snap.notices.map(n => ({ ...n, isRead: true })) }); },
    /** Forget with Undo (8 s): the card leaves at once and is deleted only when Undo was not pressed. */
    forget(id: string) {
      const n = snap.notices.find(x => x.id === id); if (!n) return;
      if (forgetTimer && snap.forgetting) { clearTimeout(forgetTimer); void req('DELETE', `/api/notifications/${encodeURIComponent(snap.forgetting.id)}`).catch(() => {}); }
      dropFromStack(id);
      set({ notices: snap.notices.filter(x => x.id !== id), forgetting: n });
      forgetTimer = setTimeout(() => { forgetTimer = null; set({ forgetting: null }); void req('DELETE', `/api/notifications/${encodeURIComponent(id)}`).catch(() => {}); }, FORGET_UNDO_MS);
    },
    undoForget() {
      const n = snap.forgetting; if (!n) return;
      if (forgetTimer) clearTimeout(forgetTimer); forgetTimer = null;
      set({ notices: sorted([...snap.notices, n]), forgetting: null });
    },
    async saveSettings(change: Partial<NoticeSettings>) {
      const before = snap.settings;
      set({ settings: { ...before, ...change } });
      try { const r = await req('PUT', NOTICE_SETTINGS_PATH, change); if (r.settings) set({ settings: r.settings }); }
      catch (e) { set({ settings: before }); throw e; }
    },
    muteSource(source: string) { if (!snap.settings.mutedSources.includes(source)) return this.saveSettings({ mutedSources: [...snap.settings.mutedSources, source] }); return Promise.resolve(); },
    /** One of Girru's own pages sends a card (source system:<place>). */
    async send(card: { source?: string; kind?: Notice['kind']; priority?: Notice['priority']; title: string; body?: string; groupKey?: string; payload?: Notice['payload'] }) {
      const r = await req('POST', NOTICE_CARDS_PATH, card);
      if (r.notice) merge([r.notice], true);
      return r.notice as Notice;
    },
  };
}

const stores = new WeakMap<SessionClient, NoticeStore>();
export function noticeStoreFor(client: SessionClient): NoticeStore {
  let s = stores.get(client);
  if (!s) { s = createNoticeStore(client); stores.set(client, s); }
  return s;
}
