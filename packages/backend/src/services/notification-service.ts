import { schedulesRunHere } from './online/schedules.js';
import { safeConsole } from './safe-error-log.js';
/**
 * Notification Service
 *
 * Central dispatcher for all in-app notifications.
 * Stores every notification in the DB, then forwards to each
 * enabled channel (email, push, whatsapp, sound) based on user settings.
 *
 * Architecture:
 *  notify() → DB insert (always) → channel dispatchers (optional)
 *
 * Extending for new channels:
 *  1. Add column to notification_settings (migration)
 *  2. Add dispatcher function here
 *  3. Call it in notify() when enabled
 *
 * B2.2c: notifications, notification_settings and notification_schedules are
 * on the process driver (SQL steps). A notification is inserted with
 * RETURNING (one statement: the row returned is the row written, also with
 * concurrent writers). A due schedule is claimed with a conditional UPDATE
 * on its next_fire_at, in the same transaction as the notifications it
 * creates, so several processes never fire the same schedule twice and a
 * failed insert leaves the schedule due. External channels are dispatched
 * after the commit.
 */

import type { Dialect } from '../db/pg/dialect.js';
import { all, dialect, one, run, sql, type Step } from '../repositories/sql-steps.js';
import { forUpdate } from '../db/pg/dialect.js';

// ── Types ─────────────────────────────────────────────────────────────────────

export type NotificationType =
  | 'info'
  | 'success'
  | 'warning'
  | 'error'
  | 'agent'
  | 'system'
  | 'reminder';

export type NotificationChannel =
  | 'in_app'
  | 'email'
  | 'push'
  | 'whatsapp'
  | 'sound';

export interface CreateNotificationInput {
  userId: string;
  title: string;
  body?: string;
  type?: NotificationType;
  channel?: NotificationChannel;
  actionUrl?: string;
  meta?: Record<string, unknown>;
  source?: string; // extensionId or 'system'
  /** NOTIFY-01 card shape (all optional: a plain notify() stays an info card). */
  kind?: NoticeKind;
  priority?: NoticePriority;
  payload?: NoticePayload;
  /** One open card per sender thing: a second notify() with the same key updates it. */
  groupKey?: string;
}

// ── NOTIFY-01: one notification system (cards, answers, live feed) ──────────

export const NOTICE_KINDS = ['info', 'needs-you', 'question', 'progress', 'rich', 'pointer'] as const;
export type NoticeKind = typeof NOTICE_KINDS[number];
export const NOTICE_PRIORITIES = ['normal', 'high', 'security'] as const;
export type NoticePriority = typeof NOTICE_PRIORITIES[number];
export const NOTICE_STATES = ['open', 'answered', 'expired', 'withdrawn'] as const;
export type NoticeState = typeof NOTICE_STATES[number];
export const CARD_POSITIONS = ['top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right'] as const;
export type CardPosition = typeof CARD_POSITIONS[number];
/** Named places a pointer card may point at (never a free position). */
export const POINT_TARGETS = /^(footer|sidebar|toolbar):[a-z][a-z0-9-]{0,40}$/;

export interface NoticeAction { id: string; label: string; style?: 'primary' | 'normal' | 'danger' }
export interface NoticePayload {
  actions?: NoticeAction[];
  question?: { choices?: Array<{ id: string; label: string }>; text?: { placeholder?: string; max?: number } };
  progress?: { value: number | null; label?: string };
  /** Display renderer spec (schemaVersion 1); rendered read-only by the page. */
  display?: unknown;
  pointTo?: string;
  open?: { place: string; id?: string };
  expiresAt?: string;
}
export interface NoticeAnswer { actionId?: string; choiceId?: string; text?: string; by: string; at: string }

/** Who is creating the notification: decides which sources and kinds are allowed. */
export type NoticeOrigin = 'system' | 'owner-ui' | 'app' | 'agent';

export class NoticeError extends Error {
  constructor(public code: string) { super(code); }
}

const ID = /^[A-Za-z0-9_.:-]{1,64}$/;
const text = (v: unknown, max: number) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;

/** The JSON bytes a display spec may take in a card (the renderer has its own limits too). */
const DISPLAY_MAX = 32_000;

/**
 * Check and clean a card's shape. Throws NoticeError with a plain code.
 * Rules (board NT6): ≤ 3 actions with ≤ 1 primary, ≤ 6 choices, typed answers ≤ 500,
 * "security" only from Girru itself, agents send info / question / progress / rich only.
 */
export function cleanNotice(input: { kind?: unknown; priority?: unknown; payload?: unknown; title?: unknown; body?: unknown; groupKey?: unknown }, origin: NoticeOrigin): { kind: NoticeKind; priority: NoticePriority; payload: NoticePayload; groupKey: string | null } {
  const kind = (input.kind ?? 'info') as NoticeKind;
  if (!NOTICE_KINDS.includes(kind)) throw new NoticeError('notify_kind');
  const priority = (input.priority ?? 'normal') as NoticePriority;
  if (!NOTICE_PRIORITIES.includes(priority)) throw new NoticeError('notify_priority');
  if (priority === 'security' && origin !== 'system' && origin !== 'owner-ui') throw new NoticeError('notify_security_only_girru');
  if (origin === 'agent' && !['info', 'question', 'progress', 'rich'].includes(kind)) throw new NoticeError('notify_kind_not_for_agents');
  if (!text(input.title, 120)) throw new NoticeError('notify_title');
  if (input.body !== undefined && input.body !== null && (typeof input.body !== 'string' || input.body.length > 300)) throw new NoticeError('notify_body');
  const groupKey = input.groupKey === undefined || input.groupKey === null ? null : String(input.groupKey);
  if (groupKey !== null && !ID.test(groupKey)) throw new NoticeError('notify_group_key');
  const raw = input.payload ?? {};
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new NoticeError('notify_payload');
  const p = raw as Record<string, unknown>;
  const allowed = ['actions', 'question', 'progress', 'display', 'pointTo', 'open', 'expiresAt'];
  if (Object.keys(p).some(k => !allowed.includes(k))) throw new NoticeError('notify_payload');
  const out: NoticePayload = {};
  if (p.actions !== undefined) {
    if (!Array.isArray(p.actions) || p.actions.length > 3) throw new NoticeError('notify_actions');
    out.actions = p.actions.map((a: any) => {
      if (!a || typeof a !== 'object' || !ID.test(String(a.id)) || !text(a.label, 24)) throw new NoticeError('notify_actions');
      const style = a.style ?? 'normal';
      if (!['primary', 'normal', 'danger'].includes(style)) throw new NoticeError('notify_actions');
      return { id: String(a.id), label: String(a.label), style };
    });
    if (out.actions.filter(a => a.style === 'primary').length > 1) throw new NoticeError('notify_one_primary');
    if (new Set(out.actions.map(a => a.id)).size !== out.actions.length) throw new NoticeError('notify_actions');
  }
  if (p.question !== undefined) {
    const q = p.question as any;
    if (!q || typeof q !== 'object' || Array.isArray(q)) throw new NoticeError('notify_question');
    out.question = {};
    if (q.choices !== undefined) {
      if (!Array.isArray(q.choices) || q.choices.length < 1 || q.choices.length > 6) throw new NoticeError('notify_question');
      out.question.choices = q.choices.map((c: any) => {
        if (!c || !ID.test(String(c.id)) || !text(c.label, 40)) throw new NoticeError('notify_question');
        return { id: String(c.id), label: String(c.label) };
      });
    }
    if (q.text !== undefined) {
      const t = q.text ?? {};
      const max = t.max === undefined ? 500 : Number(t.max);
      if (!Number.isInteger(max) || max < 1 || max > 500) throw new NoticeError('notify_question');
      if (t.placeholder !== undefined && !text(t.placeholder, 80)) throw new NoticeError('notify_question');
      out.question.text = { max, ...(t.placeholder ? { placeholder: String(t.placeholder) } : {}) };
    }
    if (!out.question.choices && !out.question.text) throw new NoticeError('notify_question');
  }
  if (kind === 'question' && !out.question) throw new NoticeError('notify_question');
  if (kind === 'needs-you' && !out.actions?.length) throw new NoticeError('notify_actions');
  if (p.progress !== undefined) {
    const g = p.progress as any;
    if (!g || typeof g !== 'object' || !(g.value === null || (typeof g.value === 'number' && g.value >= 0 && g.value <= 1))) throw new NoticeError('notify_progress');
    if (g.label !== undefined && !text(g.label, 80)) throw new NoticeError('notify_progress');
    out.progress = { value: g.value, ...(g.label ? { label: String(g.label) } : {}) };
  }
  if (kind === 'progress' && !out.progress) throw new NoticeError('notify_progress');
  if (p.display !== undefined) {
    let size = 0;
    try { size = JSON.stringify(p.display).length; } catch { throw new NoticeError('notify_display'); }
    if (!p.display || typeof p.display !== 'object' || size > DISPLAY_MAX) throw new NoticeError('notify_display');
    out.display = JSON.parse(JSON.stringify(p.display));
  }
  if (kind === 'rich' && out.display === undefined) throw new NoticeError('notify_display');
  if (p.pointTo !== undefined) {
    if (typeof p.pointTo !== 'string' || !POINT_TARGETS.test(p.pointTo)) throw new NoticeError('notify_point_to');
    out.pointTo = p.pointTo;
  }
  if (kind === 'pointer' && !out.pointTo) throw new NoticeError('notify_point_to');
  if (p.open !== undefined) {
    const o = p.open as any;
    if (!o || typeof o !== 'object' || !/^[a-z][a-z0-9-]{0,40}$/.test(String(o.place)) || (o.id !== undefined && !/^[A-Za-z0-9_.:-]{1,128}$/.test(String(o.id)))) throw new NoticeError('notify_open');
    out.open = { place: String(o.place), ...(o.id !== undefined ? { id: String(o.id) } : {}) };
  }
  if (p.expiresAt !== undefined) {
    if (typeof p.expiresAt !== 'string' || Number.isNaN(Date.parse(p.expiresAt))) throw new NoticeError('notify_expires');
    out.expiresAt = new Date(p.expiresAt).toISOString();
  }
  return { kind, priority, payload: out, groupKey };
}

/** Check an answer against the card it answers. */
export function cleanAnswer(payload: NoticePayload, answer: unknown): { actionId?: string; choiceId?: string; text?: string } {
  if (!answer || typeof answer !== 'object' || Array.isArray(answer)) throw new NoticeError('notify_answer');
  const a = answer as Record<string, unknown>;
  const keys = Object.keys(a);
  if (keys.length !== 1) throw new NoticeError('notify_answer');
  if (keys[0] === 'actionId' && payload.actions?.some(x => x.id === a.actionId)) return { actionId: String(a.actionId) };
  if (keys[0] === 'choiceId' && payload.question?.choices?.some(x => x.id === a.choiceId)) return { choiceId: String(a.choiceId) };
  if (keys[0] === 'text' && payload.question?.text && text(a.text, payload.question.text.max ?? 500)) return { text: String(a.text).trim() };
  throw new NoticeError('notify_answer');
}

// Live feed: every write stamps changed_at (ms, strictly growing in this process) and wakes waiters.
let lastStamp = 0;
function stamp(): number { lastStamp = Math.max(Date.now(), lastStamp + 1); return lastStamp; }
const waiters = new Map<string, Set<() => void>>();
function wake(userId: string): void {
  const set = waiters.get(userId);
  if (!set) return;
  waiters.delete(userId);
  for (const fn of set) fn();
}

/** Answer handlers by source prefix ("system:computers", "app:trading", "agent:"). */
type AnswerHandler = (notice: PublicNotice, answer: NoticeAnswer) => void | Promise<void>;
const answerHandlers = new Map<string, AnswerHandler>();
export function onNotificationAnswer(sourcePrefix: string, handler: AnswerHandler): () => void {
  answerHandlers.set(sourcePrefix, handler);
  return () => { if (answerHandlers.get(sourcePrefix) === handler) answerHandlers.delete(sourcePrefix); };
}

/** The shape every page, app and agent sees. */
export interface PublicNotice {
  id: string; title: string; body: string; type: string; source: string;
  kind: NoticeKind; priority: NoticePriority; state: NoticeState;
  isRead: boolean; payload: NoticePayload; groupKey: string | null;
  answer: NoticeAnswer | null; actionUrl: string | null; meta: unknown;
  createdAt: string; changedAt: number;
}

function parseJson<T>(v: unknown, fallback: T): T {
  if (typeof v !== 'string' || !v) return fallback;
  try { return JSON.parse(v) as T; } catch { return fallback; }
}

export function toPublicNotice(r: any): PublicNotice {
  const payload = parseJson<NoticePayload>(r.payload, {});
  let state = (NOTICE_STATES.includes(r.state) ? r.state : 'open') as NoticeState;
  if (state === 'open' && payload.expiresAt && Date.parse(payload.expiresAt) < Date.now()) state = 'expired';
  return {
    id: r.id, title: r.title, body: r.body ?? '', type: r.type ?? 'info', source: r.source || 'system',
    kind: (NOTICE_KINDS.includes(r.kind) ? r.kind : 'info') as NoticeKind,
    priority: (NOTICE_PRIORITIES.includes(r.priority) ? r.priority : 'normal') as NoticePriority,
    state, isRead: !!r.is_read, payload, groupKey: r.group_key ?? null,
    answer: parseJson<NoticeAnswer | null>(r.answer, null), actionUrl: r.action_url ?? null,
    meta: parseJson<unknown>(r.meta, null),
    createdAt: typeof r.created_at === 'string' ? r.created_at : new Date(r.created_at ?? Date.now()).toISOString(),
    changedAt: Number(r.changed_at ?? 0),
  };
}

const AGENT_PER_MINUTE = 10, AGENT_OPEN_QUESTIONS = 3;
const agentSent = new Map<string, number[]>();

/**
 * Create a card (or update the open card with the same source + groupKey).
 * Muted sources are stored as read, so they wait in the center without a card;
 * security cards are never muted.
 */
export async function createNotice(input: CreateNotificationInput & { source: string }, origin: NoticeOrigin): Promise<PublicNotice> {
  const shape = cleanNotice({ ...input, groupKey: input.groupKey }, origin);
  if (!/^(system|system:[a-z][a-z0-9-]{0,40}|app:[a-z0-9][a-z0-9_.-]{0,63}|agent:[A-Za-z0-9_.-]{1,128}|[a-z0-9][a-z0-9_.-]{0,63})$/.test(input.source)) throw new NoticeError('notify_source');
  if (origin === 'agent') {
    const now = Date.now();
    const recent = (agentSent.get(input.source) ?? []).filter(t => now - t < 60_000);
    if (recent.length >= AGENT_PER_MINUTE) throw new NoticeError('notify_rate_limited');
    if (shape.kind === 'question') {
      const open = await sql().read(one<{ c: number }>(`SELECT COUNT(*) as c FROM notifications WHERE user_id = ? AND source = ? AND kind = 'question' AND state = 'open'`, input.userId, input.source));
      if ((open?.c ?? 0) >= AGENT_OPEN_QUESTIONS) throw new NoticeError('notify_too_many_questions');
    }
    recent.push(now); agentSent.set(input.source, recent);
  }
  const settings = await getNotificationSettings(input.userId);
  const quiet = shape.priority !== 'security' && settings.mutedSources.some(s => input.source === s || input.source.startsWith(s + ':'));
  const row = await sql().tx(() => (function* () {
    const d = yield* dialect();
    if (shape.groupKey) {
      const open = yield* one(`SELECT * FROM notifications WHERE user_id = ? AND source = ? AND group_key = ? AND state = 'open'${forUpdate(d)}`, input.userId, input.source, shape.groupKey);
      if (open) {
        yield* run(`UPDATE notifications SET title = ?, body = ?, kind = ?, priority = ?, payload = ?, changed_at = ? WHERE id = ?`,
          input.title, input.body ?? '', shape.kind, shape.priority, JSON.stringify(shape.payload), stamp(), open.id);
        return yield* one('SELECT * FROM notifications WHERE id = ?', open.id);
      }
    }
    return yield* one(`
      INSERT INTO notifications (user_id, title, body, type, channel, action_url, meta, source, kind, priority, payload, group_key, is_read, changed_at)
      VALUES (?, ?, ?, ?, 'in_app', ?, ?, ?, ?, ?, ?, ?, ?, ?)
      RETURNING *
    `, input.userId, input.title, input.body ?? '', input.type ?? (shape.priority === 'security' ? 'warning' : 'info'), input.actionUrl ?? null,
      input.meta ? JSON.stringify(input.meta) : null, input.source, shape.kind, shape.priority, JSON.stringify(shape.payload), shape.groupKey, quiet ? 1 : 0, stamp());
  })());
  wake(input.userId);
  return toPublicNotice(row);
}

/** The person answers a card. The sender's handler gets it; the answer is kept on the card. */
export async function answerNotice(userId: string, id: string, raw: unknown, by: string): Promise<PublicNotice> {
  const row = await sql().tx(() => (function* () {
    const d = yield* dialect();
    const r = yield* one(`SELECT * FROM notifications WHERE id = ? AND user_id = ?${forUpdate(d)}`, id, userId);
    if (!r) throw new NoticeError('notify_not_found');
    const notice = toPublicNotice(r);
    if (notice.state !== 'open') throw new NoticeError('notify_not_open');
    const answer: NoticeAnswer = { ...cleanAnswer(notice.payload, raw), by, at: new Date().toISOString() };
    yield* run(`UPDATE notifications SET state = 'answered', answer = ?, answered_at = ?, is_read = 1, changed_at = ? WHERE id = ?`, JSON.stringify(answer), answer.at, stamp(), id);
    return yield* one('SELECT * FROM notifications WHERE id = ?', id);
  })());
  wake(userId);
  const notice = toPublicNotice(row);
  const handler = [...answerHandlers.entries()].filter(([p]) => notice.source === p || notice.source.startsWith(p.endsWith(':') ? p : p + ':')).sort((a, b) => b[0].length - a[0].length)[0]?.[1];
  if (handler && notice.answer) { try { await handler(notice, notice.answer); } catch (e) { safeConsole.warn('[Notification] answer handler failed', e instanceof Error ? e.message : ''); } }
  return notice;
}

/**
 * Change a card: read state (the person), or progress / title / body / withdraw (the sender only).
 * `source` null = the owner's own page acting as the person.
 */
export async function updateNotice(userId: string, id: string, change: { read?: boolean; withdraw?: boolean; title?: string; body?: string; progress?: { value: number | null; label?: string } }, source: string | null): Promise<PublicNotice> {
  const row = await sql().tx(() => (function* () {
    const d = yield* dialect();
    const r = yield* one(`SELECT * FROM notifications WHERE id = ? AND user_id = ?${forUpdate(d)}`, id, userId);
    if (!r) throw new NoticeError('notify_not_found');
    const sets: string[] = [], vals: Array<string | number | null> = [];
    if (change.read !== undefined) { sets.push('is_read = ?'); vals.push(change.read ? 1 : 0); }
    const senderChange = change.withdraw || change.title !== undefined || change.body !== undefined || change.progress !== undefined;
    if (senderChange) {
      if (source !== null && (r.source || 'system') !== source) throw new NoticeError('notify_not_yours');
      if (change.withdraw) { sets.push(`state = 'withdrawn'`, 'is_read = 1'); }
      if (change.title !== undefined) { if (!text(change.title, 120)) throw new NoticeError('notify_title'); sets.push('title = ?'); vals.push(change.title); }
      if (change.body !== undefined) { if (typeof change.body !== 'string' || change.body.length > 300) throw new NoticeError('notify_body'); sets.push('body = ?'); vals.push(change.body); }
      if (change.progress !== undefined) {
        const payload = parseJson<NoticePayload>(r.payload, {});
        const next = cleanNotice({ kind: 'progress', title: 'x', payload: { progress: change.progress } }, 'system').payload.progress;
        sets.push('payload = ?'); vals.push(JSON.stringify({ ...payload, progress: next }));
      }
    }
    if (!sets.length) return r;
    sets.push('changed_at = ?'); vals.push(stamp());
    yield* run(`UPDATE notifications SET ${sets.join(', ')} WHERE id = ?`, ...vals, id);
    return yield* one('SELECT * FROM notifications WHERE id = ?', id);
  })());
  wake(userId);
  return toPublicNotice(row);
}

/** Withdraw the open card a sender made for one thing (e.g. a join request answered elsewhere). */
export async function withdrawNoticeGroup(userId: string, source: string, groupKey: string): Promise<boolean> {
  const res = await sql().read(run(`UPDATE notifications SET state = 'withdrawn', is_read = 1, changed_at = ? WHERE user_id = ? AND source = ? AND group_key = ? AND state = 'open'`, stamp(), userId, source, groupKey));
  if (res.changes) wake(userId);
  return res.changes > 0;
}

let lastCleanup = 0;
/** Read cards older than 30 days leave by themselves (board D6). At most once an hour. */
async function cleanupOld(): Promise<void> {
  if (Date.now() - lastCleanup < 3_600_000) return;
  lastCleanup = Date.now();
  const cutoff = new Date(Date.now() - 30 * 86_400_000);
  await sql().read((function* () {
    const d = yield* dialect();
    yield* run(`DELETE FROM notifications WHERE is_read = 1 AND state <> 'open' AND created_at < ${tsArg(d)}`, d === 'postgres' ? cutoff.toISOString() : cutoff.toISOString().replace('T', ' ').slice(0, 19));
  })()).catch(() => undefined);
}

/**
 * The live feed: every card changed after `after` (ms). With `waitMs` it waits for a
 * change first (long poll, so the page needs no event stream through the local bridge).
 */
export async function noticeFeed(userId: string, after: number, waitMs = 0): Promise<{ notices: PublicNotice[]; cursor: number }> {
  void cleanupOld();
  const read = () => sql().read(all(`SELECT * FROM notifications WHERE user_id = ? AND changed_at > ? ORDER BY changed_at ASC LIMIT 200`, userId, after));
  let rows = await read();
  if (!rows.length && waitMs > 0) {
    await new Promise<void>(resolve => {
      const set = waiters.get(userId) ?? new Set<() => void>();
      const done = () => { clearTimeout(t); set.delete(done); resolve(); };
      const t = setTimeout(done, waitMs);
      t.unref?.();
      set.add(done); waiters.set(userId, set);
    });
    rows = await read();
  }
  const notices = rows.map(toPublicNotice);
  return { notices, cursor: notices.length ? Math.max(after, ...notices.map(n => n.changedAt)) : Math.max(after, 0) };
}

/** Is do not disturb on right now (schedule or "until")? Security cards still show (board D3). */
export function dndNow(settings: NotificationSettings, now = new Date()): boolean {
  if (settings.dndUntil && Date.parse(settings.dndUntil) > now.getTime()) return true;
  return isDndActive(settings, now);
}

export interface Notification {
  id: string;
  userId: string;
  title: string;
  body: string;
  type: NotificationType;
  channel: NotificationChannel;
  isRead: boolean;
  actionUrl: string | null;
  meta: string | null;
  source: string;
  createdAt: string;
}

export interface NotificationSettings {
  userId: string;
  channelInApp: boolean;
  channelEmail: boolean;
  channelPush: boolean;
  channelWhatsapp: boolean;
  channelSound: boolean;
  emailAddress: string | null;
  emailDigest: string;
  whatsappPhone: string | null;
  dndEnabled: boolean;
  dndStart: string;
  dndEnd: string;
  notifyTaskComplete: boolean;
  notifyAgentError: boolean;
  notifySkillExec: boolean;
  notifyWorkflow: boolean;
  notifySecurity: boolean;
  notifySystem: boolean;
  pushSubscription: string | null;
  /** NOTIFY-01 */
  cardPosition: CardPosition;
  dndUntil: string | null;
  mutedSources: string[];
  touchIdJoin: boolean;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function rowToSettings(row: any): NotificationSettings {
  return {
    userId: row.user_id,
    channelInApp: !!row.channel_in_app,
    channelEmail: !!row.channel_email,
    channelPush: !!row.channel_push,
    channelWhatsapp: !!row.channel_whatsapp,
    channelSound: !!row.channel_sound,
    emailAddress: row.email_address,
    emailDigest: row.email_digest,
    whatsappPhone: row.whatsapp_phone,
    dndEnabled: !!row.dnd_enabled,
    dndStart: row.dnd_start,
    dndEnd: row.dnd_end,
    notifyTaskComplete: !!row.notify_task_complete,
    notifyAgentError: !!row.notify_agent_error,
    notifySkillExec: !!row.notify_skill_exec,
    notifyWorkflow: !!row.notify_workflow,
    notifySecurity: !!row.notify_security,
    notifySystem: !!row.notify_system,
    pushSubscription: row.push_subscription,
    cardPosition: (CARD_POSITIONS as readonly string[]).includes(row.card_position) ? row.card_position : 'top-right',
    dndUntil: row.dnd_until ?? null,
    mutedSources: (() => { try { const v = JSON.parse(row.muted_sources ?? '[]'); return Array.isArray(v) ? v.filter((s: unknown) => typeof s === 'string').slice(0, 200) : []; } catch { return []; } })(),
    touchIdJoin: row.touch_id_join === undefined || row.touch_id_join === null ? true : !!row.touch_id_join,
  };
}

/** Returns true if current time is within the DND window */
function isDndActive(settings: NotificationSettings, now = new Date()): boolean {
  if (!settings.dndEnabled) return false;
  const pad = (n: number) => String(n).padStart(2, '0');
  const current = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const start = settings.dndStart;
  const end = settings.dndEnd;
  if (start <= end) {
    return current >= start && current < end;
  } else {
    // Overnight window e.g. 22:00 – 08:00
    return current >= start || current < end;
  }
}

// ── Settings CRUD ─────────────────────────────────────────────────────────────

/** A bound ISO time compared with a DATETIME (SQLite text) / timestamptz column. */
function tsArg(d: Dialect): string {
  return d === 'postgres' ? '(?)::timestamptz' : '?';
}

function* settingsStep(userId: string): Step<NotificationSettings> {
  let row = yield* one('SELECT * FROM notification_settings WHERE user_id = ?', userId);
  if (!row) {
    // Auto-create defaults (a concurrent creator wins the unique user_id; read again).
    yield* run('INSERT INTO notification_settings (user_id) VALUES (?) ON CONFLICT (user_id) DO NOTHING', userId);
    row = yield* one('SELECT * FROM notification_settings WHERE user_id = ?', userId);
  }
  return rowToSettings(row);
}

export function getNotificationSettings(userId: string): Promise<NotificationSettings> {
  return sql().tx(() => settingsStep(userId));
}

function* saveSettingsStep(userId: string, updates: Partial<Omit<NotificationSettings, 'userId'>>): Step<NotificationSettings> {
  // Ensure row exists
  yield* settingsStep(userId);

  const fields: string[] = [];
  const vals: Array<string | number | null> = [];

  const col = (key: string, val: any) => { fields.push(`${key} = ?`); vals.push(val ?? null); };

  if (updates.channelInApp !== undefined)    col('channel_in_app',      updates.channelInApp ? 1 : 0);
  if (updates.channelEmail !== undefined)    col('channel_email',       updates.channelEmail ? 1 : 0);
  if (updates.channelPush !== undefined)     col('channel_push',        updates.channelPush ? 1 : 0);
  if (updates.channelWhatsapp !== undefined) col('channel_whatsapp',    updates.channelWhatsapp ? 1 : 0);
  if (updates.channelSound !== undefined)    col('channel_sound',       updates.channelSound ? 1 : 0);
  if (updates.emailAddress !== undefined)    col('email_address',       updates.emailAddress);
  if (updates.emailDigest !== undefined)     col('email_digest',        updates.emailDigest);
  if (updates.whatsappPhone !== undefined)   col('whatsapp_phone',      updates.whatsappPhone);
  if (updates.dndEnabled !== undefined)      col('dnd_enabled',         updates.dndEnabled ? 1 : 0);
  if (updates.dndStart !== undefined)        col('dnd_start',           updates.dndStart);
  if (updates.dndEnd !== undefined)          col('dnd_end',             updates.dndEnd);
  if (updates.notifyTaskComplete !== undefined) col('notify_task_complete', updates.notifyTaskComplete ? 1 : 0);
  if (updates.notifyAgentError !== undefined)   col('notify_agent_error',   updates.notifyAgentError ? 1 : 0);
  if (updates.notifySkillExec !== undefined)    col('notify_skill_exec',    updates.notifySkillExec ? 1 : 0);
  if (updates.notifyWorkflow !== undefined)     col('notify_workflow',       updates.notifyWorkflow ? 1 : 0);
  if (updates.notifySecurity !== undefined)     col('notify_security',       updates.notifySecurity ? 1 : 0);
  if (updates.notifySystem !== undefined)       col('notify_system',         updates.notifySystem ? 1 : 0);
  if (updates.pushSubscription !== undefined)   col('push_subscription',     updates.pushSubscription);
  if (updates.cardPosition !== undefined && (CARD_POSITIONS as readonly string[]).includes(updates.cardPosition)) col('card_position', updates.cardPosition);
  if (updates.dndUntil !== undefined)           col('dnd_until',             updates.dndUntil === null || Number.isNaN(Date.parse(updates.dndUntil)) ? null : new Date(updates.dndUntil).toISOString());
  if (updates.mutedSources !== undefined && Array.isArray(updates.mutedSources)) col('muted_sources', JSON.stringify(updates.mutedSources.filter(s => typeof s === 'string' && s.length <= 140).slice(0, 200)));
  if (updates.touchIdJoin !== undefined)        col('touch_id_join',         updates.touchIdJoin ? 1 : 0);

  if (fields.length > 0) {
    fields.push('updated_at = CURRENT_TIMESTAMP');
    vals.push(userId);
    yield* run(`UPDATE notification_settings SET ${fields.join(', ')} WHERE user_id = ?`, ...vals);
  }

  return yield* settingsStep(userId);
}

export function saveNotificationSettings(
  userId: string,
  updates: Partial<Omit<NotificationSettings, 'userId'>>
): Promise<NotificationSettings> {
  return sql().tx(() => saveSettingsStep(userId, updates));
}

// ── Core notify() ─────────────────────────────────────────────────────────────

function rowToNotification(created: any): Notification {
  return {
    id: created.id,
    userId: created.user_id,
    title: created.title,
    body: created.body,
    type: created.type,
    channel: created.channel,
    isRead: !!created.is_read,
    actionUrl: created.action_url,
    meta: created.meta,
    source: created.source || 'system',
    createdAt: created.created_at,
  };
}

/** Insert one notification and return its row (SQL step). */
function* insertNotificationStep(input: CreateNotificationInput): Step<any> {
  const {
    userId,
    title,
    body = '',
    type = 'info',
    channel = 'in_app',
    actionUrl,
    meta,
    source = 'system',
    payload,
  } = input;
  return yield* one(`
    INSERT INTO notifications (user_id, title, body, type, channel, action_url, meta, source, payload, changed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    RETURNING *
  `, userId, title, body, type, channel, actionUrl ?? null, meta ? JSON.stringify(meta) : null, source, payload ? JSON.stringify(payload) : null, stamp());
}

/** Forward to the user's external channels (after the notification is stored). */
async function dispatchExternal(userId: string, title: string, body: string): Promise<void> {
  try {
    const settings = await getNotificationSettings(userId);
    const dnd = isDndActive(settings);

    if (!dnd) {
      if (settings.channelEmail && settings.emailAddress) {
        dispatchEmail(settings.emailAddress, title, body).catch(() => {});
      }
      if (settings.channelPush && settings.pushSubscription) {
        dispatchPush(settings.pushSubscription, title, body).catch(() => {});
      }
      if (settings.channelWhatsapp && settings.whatsappPhone) {
        dispatchWhatsApp(settings.whatsappPhone, title, body).catch(() => {});
      }
    }
  } catch {
    // Non-fatal — in-app notification already saved
  }
}

/**
 * Create a notification and dispatch to all enabled channels.
 * Always stores in DB (in_app). Respects DND for external channels.
 */
export async function notify(input: CreateNotificationInput): Promise<Notification> {
  const created = await sql().read(insertNotificationStep(input));
  wake(input.userId);
  await dispatchExternal(input.userId, input.title, input.body ?? '');
  return rowToNotification(created);
}

// ── Notifications list / read / delete (routes) ──────────────────────────────

export interface ListNotificationsOptions { unread?: boolean; source?: string; limit: number; offset: number }

export function listNotifications(userId: string, opts: ListNotificationsOptions): Promise<{ rows: any[]; unreadCount: number }> {
  return sql().read((function* () {
    let q = 'SELECT * FROM notifications WHERE user_id = ?';
    const params: Array<string | number> = [userId];
    if (opts.unread) { q += ' AND is_read = 0'; }
    if (opts.source) { q += ' AND source = ?'; params.push(opts.source); }
    q += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
    params.push(opts.limit, opts.offset);
    const rows = yield* all(q, ...params);
    const unread = yield* one<{ c: number }>('SELECT COUNT(*) as c FROM notifications WHERE user_id = ? AND is_read = 0', userId);
    return { rows, unreadCount: unread?.c ?? 0 };
  })());
}

export async function markNotificationRead(userId: string, id: string): Promise<void> {
  await sql().read(run('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?', id, userId));
}

export async function markAllNotificationsRead(userId: string): Promise<void> {
  await sql().read(run('UPDATE notifications SET is_read = 1 WHERE user_id = ?', userId));
}

export async function deleteNotification(userId: string, id: string): Promise<void> {
  await sql().read(run('DELETE FROM notifications WHERE id = ? AND user_id = ?', id, userId));
}

export async function deleteReadNotifications(userId: string): Promise<void> {
  await sql().read(run('DELETE FROM notifications WHERE user_id = ? AND is_read = 1', userId));
}

/** Counts per type of the notifications an extension (source) created (extension SDK). */
export async function notificationStatsBySource(source: string): Promise<{ total: number; unread: number; byType: Record<string, number> }> {
  const stats = await sql().read(all<{ type: string; count: number; unread_count: number | null }>(`
    SELECT
      type,
      COUNT(*) as count,
      SUM(CASE WHEN is_read = 0 THEN 1 ELSE 0 END) as unread_count
    FROM notifications
    WHERE source = ?
    GROUP BY type
  `, source));
  const byType: Record<string, number> = {};
  let total = 0;
  let unread = 0;
  for (const row of stats) {
    byType[row.type] = row.count;
    total += row.count;
    unread += Number(row.unread_count || 0);
  }
  return { total, unread, byType };
}

// ── Schedules (routes, create_reminder tool) ─────────────────────────────────

export interface ScheduleInput {
  id?: string;
  userId: string;
  title: string;
  body: string;
  type: string;
  scheduleType: string;
  scheduleTime: string;
  scheduleDays: string | null;
  scheduleDate: string | null;
  channels: string;
  nextFireAt: string | null;
  /** AGENT-SCHEDULE-01: the chat the owner asked in; the reminder is written there too. */
  reportChat?: string | null;
}

/** Insert a schedule and return its row (RETURNING: the row just written). */
export function createSchedule(input: ScheduleInput): Promise<any> {
  const cols = ['user_id', 'title', 'body', 'type', 'schedule_type', 'schedule_time', 'schedule_days', 'schedule_date', 'channels', 'next_fire_at'];
  const vals: Array<string | null> = [input.userId, input.title, input.body, input.type, input.scheduleType, input.scheduleTime,
    input.scheduleDays, input.scheduleDate, input.channels, input.nextFireAt];
  if (input.id) { cols.unshift('id'); vals.unshift(input.id); }
  if (input.reportChat) { cols.push('report_chat'); vals.push(input.reportChat); }
  return sql().read(one(`
    INSERT INTO notification_schedules (${cols.join(', ')})
    VALUES (${cols.map(() => '?').join(', ')})
    RETURNING *
  `, ...vals));
}

export function listSchedules(userId: string): Promise<any[]> {
  return sql().read(all('SELECT * FROM notification_schedules WHERE user_id = ? ORDER BY created_at DESC', userId));
}

/**
 * Change a schedule (one transaction: the row is locked, `change` computes
 * the SET list from it). null when the user has no such schedule.
 */
export function updateSchedule(
  userId: string,
  id: string,
  change: (existing: any) => { fields: string[]; vals: Array<string | number | null> },
): Promise<any | null> {
  return sql().tx(() => (function* () {
    const d = yield* dialect();
    const existing = yield* one(`SELECT * FROM notification_schedules WHERE id = ? AND user_id = ?${forUpdate(d)}`, id, userId);
    if (!existing) return null;
    const { fields, vals } = change(existing);
    if (fields.length > 0) {
      yield* run(`UPDATE notification_schedules SET ${fields.join(', ')} WHERE id = ?`, ...vals, id);
    }
    return yield* one('SELECT * FROM notification_schedules WHERE id = ?', id);
  })());
}

export async function deleteSchedule(userId: string, id: string): Promise<void> {
  await sql().read(run('DELETE FROM notification_schedules WHERE id = ? AND user_id = ?', id, userId));
}

// ── Channel Dispatchers ────────────────────────────────────────────────────────
// Each returns a Promise so they can be awaited or fire-and-forget.
// Replace stub implementations with real integrations as needed.

async function dispatchEmail(
  to: string,
  title: string,
  body: string
): Promise<void> {
  // TODO: integrate nodemailer / SendGrid / SES
  // Example with nodemailer:
  // const transporter = nodemailer.createTransport({ ... });
  // await transporter.sendMail({ from, to, subject: title, text: body });
  safeConsole.log(`[Notification] Email → ${to}: ${title}`);
}

async function dispatchPush(
  subscriptionJson: string,
  title: string,
  body: string
): Promise<void> {
  // TODO: integrate web-push library
  // const subscription = JSON.parse(subscriptionJson);
  // await webpush.sendNotification(subscription, JSON.stringify({ title, body }));
  safeConsole.log(`[Notification] Push → ${subscriptionJson.slice(0, 30)}: ${title}`);
}

async function dispatchWhatsApp(
  phone: string,
  title: string,
  body: string
): Promise<void> {
  // TODO: integrate Twilio / WhatsApp Business API / wwebjs
  // await twilioClient.messages.create({ body: `${title}: ${body}`, from: 'whatsapp:+...', to: `whatsapp:${phone}` });
  safeConsole.log(`[Notification] WhatsApp → ${phone}: ${title}`);
}

// ── Schedule Engine ───────────────────────────────────────────────────────────

/** Compute the next Date a schedule should fire, from a given "after" point */
export function computeNextFire(
  scheduleType: string,
  scheduleTime: string,
  scheduleDays: string | null,
  scheduleDate: string | null,
  after: Date = new Date()
): Date | null {
  const [hStr, mStr] = scheduleTime.split(':');
  const h = parseInt(hStr, 10);
  const m = parseInt(mStr, 10);

  const candidate = new Date(after);
  candidate.setSeconds(0, 0);
  candidate.setHours(h, m);

  // Advance past "after" if needed
  if (candidate <= after) {
    candidate.setDate(candidate.getDate() + 1);
  }

  if (scheduleType === 'once') {
    if (!scheduleDate) return null;
    const target = new Date(`${scheduleDate}T${scheduleTime}:00`);
    return target > after ? target : null;
  }

  if (scheduleType === 'daily') {
    return candidate;
  }

  if (scheduleType === 'weekdays') {
    while (candidate.getDay() === 0 || candidate.getDay() === 6) {
      candidate.setDate(candidate.getDate() + 1);
    }
    return candidate;
  }

  if (scheduleType === 'weekends') {
    while (candidate.getDay() !== 0 && candidate.getDay() !== 6) {
      candidate.setDate(candidate.getDate() + 1);
    }
    return candidate;
  }

  if (scheduleType === 'weekly' || scheduleType === 'custom') {
    const days: number[] = scheduleDays ? JSON.parse(scheduleDays) : [1];
    let tries = 0;
    while (!days.includes(candidate.getDay()) && tries < 8) {
      candidate.setDate(candidate.getDate() + 1);
      tries++;
    }
    return tries < 8 ? candidate : null;
  }

  return candidate;
}

/**
 * Fire one due schedule (one transaction): claim it with a conditional
 * UPDATE on the next_fire_at that was read (another process that already
 * fired it moved next_fire_at, so this claim changes nothing), then insert
 * its notifications. Returns the notifications created (none when another
 * process had it).
 */
function* fireScheduleStep(sched: any, now: Date): Step<any[]> {
  const d = yield* dialect();
  const next = computeNextFire(sched.schedule_type, sched.schedule_time, sched.schedule_days, sched.schedule_date, now);
  const done = sched.schedule_type === 'once' || !next;
  const claimed = done
    // One-time or exhausted — deactivate
    ? yield* run(`UPDATE notification_schedules SET is_active = 0, last_fired_at = CURRENT_TIMESTAMP
                  WHERE id = ? AND is_active = 1 AND next_fire_at = ${tsArg(d)}`, sched.id, sched.next_fire_at)
    : yield* run(`UPDATE notification_schedules SET last_fired_at = CURRENT_TIMESTAMP, next_fire_at = ?
                  WHERE id = ? AND is_active = 1 AND next_fire_at = ${tsArg(d)}`, next!.toISOString(), sched.id, sched.next_fire_at);
  if (claimed.changes !== 1) return [];
  // Create the in-app notification
  const channels: string[] = JSON.parse(sched.channels || '["in_app"]');
  const created: any[] = [];
  for (const ch of channels) {
    created.push(yield* insertNotificationStep({
      userId: sched.user_id,
      title: sched.title,
      body: sched.body,
      type: sched.type,
      channel: ch as NotificationChannel,
      ...(sched.report_chat ? { payload: { open: { place: 'chat', id: sched.report_chat } } } : {}),
    }));
  }
  return created;
}

/** Called by the cron runner — fires any overdue schedules */
export async function processScheduledNotifications(): Promise<void> {
  if (!schedulesRunHere()) return; // another computer fires them; the notice itself goes online
  const runner = sql();
  const now = new Date();
  const due = await runner.read((function* () {
    const d = yield* dialect();
    return yield* all(`
      SELECT * FROM notification_schedules
      WHERE is_active = 1
        AND next_fire_at IS NOT NULL
        AND next_fire_at <= ${tsArg(d)}
    `, now.toISOString());
  })());

  for (const sched of due) {
    const created = await runner.tx(() => fireScheduleStep(sched, new Date()));
    for (const n of created) await dispatchExternal(n.user_id, n.title, n.body ?? '');
    for (const n of created) wake(n.user_id);
    // AGENT-SCHEDULE-01: the reminder also stands in the chat it was asked in, so the owner can answer it there.
    if (created.length && sched.report_chat) {
      const { postNews } = await import('./chat-news.js');
      await postNews({ userId: sched.user_id, conversationId: sched.report_chat, part: { from: 'reminder', code: 'due', title: String(sched.title).slice(0, 200) }, text: sched.body || sched.title }).catch(() => false);
    }
  }
}
