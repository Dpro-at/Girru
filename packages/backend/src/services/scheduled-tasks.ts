/**
 * AGENT-SCHEDULE-01: "every Thursday at 9, do …". One service for the Runs page, coding apps and the agent in the
 * owner's chat: a repeating task is a board card with its instructions and a card schedule (RUNS-01, board RN6).
 */
import { q } from '../repositories/sql-steps.js';
import { listBoards, createCard, BoardError } from './task-board.js';
import { setCardSchedule, getCardSchedule, deleteCardSchedule, type CardSchedule } from './card-schedules.js';
import { listSchedules as listReminders, updateSchedule as updateReminder, deleteSchedule as deleteReminder, computeNextFire } from './notification-service.js';

const AT = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const DAY_NAMES: readonly string[] = DAYS;
const bad = (status: 400 | 409, message: string) => new BoardError(status, 'invalid_board', message);

export interface NewScheduledTask { instructions: unknown; agentId?: unknown; every: unknown; at: unknown; weekday?: unknown; notify?: unknown; newChat?: unknown; model?: unknown; thinking?: unknown; projectId?: unknown }

/** Makes the card and its schedule; `reportChat` is the chat every run writes its result in. */
export async function scheduleTask(ownerId: string, b: NewScheduledTask, reportChat: string | null = null): Promise<{ id: string; boardId: string; cardId: string; schedule: CardSchedule }> {
  const instructions = typeof b.instructions === 'string' ? b.instructions.trim() : '';
  if (!instructions || instructions.length > 5000) throw bad(400, 'instructions are 1-5000 characters');
  // Checked before a card is made (a wrong time must not leave a card behind).
  if (!['hourly', 'daily', 'weekly'].includes(String(b.every)) || typeof b.at !== 'string' || !AT.test(b.at)) throw bad(400, 'every (hourly, daily, weekly) and at (like 09:00) are needed');
  const agentId = typeof b.agentId === 'string' ? b.agentId : (await q.one<{ id: string }>('SELECT id FROM agents_config WHERE is_primary = 1 ORDER BY id LIMIT 1'))?.id ?? null;
  // The company board (made on first use, like the Board does).
  const board = (await listBoards(ownerId))[0];
  const column = board ? await q.one<{ id: string }>('SELECT id FROM board_columns WHERE board_id = ? ORDER BY position LIMIT 1', board.id) : null;
  if (!board || !column) throw bad(409, 'The board has no column to put the task in');
  const firstLine = instructions.split('\n').map((l) => l.trim()).find(Boolean) ?? instructions;
  const title = firstLine.length > 80 ? `${firstLine.slice(0, 79).trimEnd()}…` : firstLine;
  const opt = Object.fromEntries((['weekday', 'model', 'thinking', 'projectId'] as const).filter((k) => b[k] !== undefined).map((k) => [k, b[k]]));
  const card = await createCard(ownerId, board.id, { columnId: column.id, title, description: instructions, ...(agentId ? { agents: [agentId] } : {}) });
  try {
    const schedule = await setCardSchedule(ownerId, board.id, card.id, { every: b.every, at: b.at, ...opt, agentId, notify: b.notify ?? 'important', newChat: b.newChat ?? true });
    if (reportChat) await q.run('UPDATE card_schedules SET report_chat = ? WHERE card_id = ?', reportChat, card.id);
    return { id: `cardsch:${card.id}`, boardId: board.id, cardId: card.id, schedule: schedule! };
  } catch (err) { await q.run('DELETE FROM board_cards WHERE id = ?', card.id).catch(() => undefined); throw err; }
}

export interface OwnedSchedule { id: string; title: string; when: string; paused: boolean; next: string | null; kind: 'task' | 'reminder' }
export const whenText = (every: string, at: string, weekday: number | null) => every === 'hourly' ? `every hour at minute ${at.slice(3)}` : every === 'weekly' ? `every ${DAYS[Number(weekday ?? 0)]} at ${at}` : `every day at ${at}`;
const reminderWhen = (r: any): string => {
  const days: number[] = r.schedule_days ? JSON.parse(r.schedule_days) : [];
  return r.schedule_type === 'once' ? `once, ${r.schedule_date} at ${r.schedule_time}` : r.schedule_type === 'weekly' ? `every ${days.map((d) => DAYS[d]).join(' and ') || 'week'} at ${r.schedule_time}` : `${r.schedule_type === 'daily' ? 'every day' : `on ${r.schedule_type}`} at ${r.schedule_time}`;
};
/** The owner's repeating tasks and open reminders. */
export async function ownedSchedules(ownerId: string): Promise<OwnedSchedule[]> {
  const cards = await q.all<any>('SELECT s.card_id, s.every, s.at_time, s.weekday, s.paused, s.next_run, c.title FROM card_schedules s JOIN board_cards c ON c.id = s.card_id WHERE s.user_id = ? AND c.archived = 0 ORDER BY s.next_run', ownerId);
  const reminders = (await listReminders(ownerId)).filter((r) => Number(r.is_active) || r.schedule_type !== 'once');
  return [...cards.map((c) => ({ id: `task:${c.card_id}`, title: c.title, when: whenText(c.every, c.at_time, c.weekday), paused: !!Number(c.paused), next: Number(c.paused) ? null : c.next_run, kind: 'task' as const })),
    ...reminders.map((r) => ({ id: `reminder:${r.id}`, title: r.title, when: reminderWhen(r), paused: !Number(r.is_active), next: Number(r.is_active) ? r.next_fire_at : null, kind: 'reminder' as const }))];
}

export interface ScheduleChange { every?: unknown; at?: unknown; weekday?: unknown; paused?: boolean; stop?: boolean }
/** Pause, resume, another time, or stop repeating (the card stays on the board; a stopped reminder is gone). null = not found. */
export async function changeSchedule(ownerId: string, id: string, change: ScheduleChange): Promise<OwnedSchedule | 'stopped' | null> {
  const m = /^(task|reminder):([A-Za-z0-9_.-]{1,128})$/.exec(id);
  const old = m && (await ownedSchedules(ownerId)).find((s) => s.id === id);
  if (!m || !old) return null;
  if (change.at !== undefined && (typeof change.at !== 'string' || !AT.test(change.at))) throw bad(400, 'at must be a time like 09:00');
  if (m[1] === 'task') {
    const boardId = (await q.one<{ board_id: string }>('SELECT board_id FROM board_cards WHERE id = ?', m[2]))!.board_id;
    if (change.stop) { await deleteCardSchedule(ownerId, boardId, m[2]); return 'stopped'; }
    const s = (await getCardSchedule(ownerId, boardId, m[2]))!, every = change.every ?? s.every;
    await setCardSchedule(ownerId, boardId, m[2], { every, at: change.at ?? s.at, ...(every === 'weekly' ? { weekday: change.weekday ?? s.weekday ?? 0 } : {}), agentId: s.agentId, model: s.model, paused: change.paused ?? s.paused });
  } else {
    if (change.stop) { await deleteReminder(ownerId, m[2]); return 'stopped'; }
    if (change.every !== undefined && !['daily', 'weekly'].includes(String(change.every))) throw bad(400, 'a reminder repeats daily or weekly');
    if (change.weekday !== undefined && !(Number.isInteger(change.weekday) && Number(change.weekday) >= 0 && Number(change.weekday) <= 6)) throw bad(400, 'weekday must be 0 (Sunday) to 6');
    await updateReminder(ownerId, m[2], (r) => {
      const type = String(change.every ?? (change.weekday !== undefined ? 'weekly' : r.schedule_type)), at = String(change.at ?? r.schedule_time);
      const days = change.weekday !== undefined ? JSON.stringify([change.weekday]) : r.schedule_days ?? (type === 'weekly' ? JSON.stringify([new Date().getDay()]) : null);
      const active = change.paused === undefined ? Number(r.is_active) : change.paused ? 0 : 1, next = computeNextFire(type as never, at, days, r.schedule_date, new Date());
      if (active && !next) throw bad(400, 'that time is already over');
      return { fields: ['schedule_type = ?', 'schedule_time = ?', 'schedule_days = ?', 'is_active = ?', 'next_fire_at = ?'], vals: [type, at, days, active, next?.toISOString() ?? null] };
    });
  }
  return (await ownedSchedules(ownerId)).find((s) => s.id === id) ?? null;
}
