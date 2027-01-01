/**
 * create_reminder: "remind me tomorrow at 9 to call my brother", "every Thursday at 10 …".
 * AGENT-SCHEDULE-01: always for the person the agent works for (never an id from the model); when its time comes the
 * reminder shows as a card and as a message in the chat it was asked in.
 */
import type { Tool, ToolResult } from '../types.js';
import { computeNextFire, createSchedule } from '../../services/notification-service.js';
import { randomUUID } from 'crypto';

const TYPES = ['once', 'daily', 'weekly', 'weekdays', 'weekends'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const fail = (text: string): ToolResult => ({ content: [{ type: 'text', text }], error: text });

export const createReminderTool: Tool = {
  name: 'create_reminder',
  description: 'Remind the owner of something at a time: once, or again every day, on weekdays, on weekends, or on chosen days of the week. Use it when the owner only wants to be told. When the owner wants the work itself done each time, use schedule_task instead. The reminder shows as a card in Girru and as a message in this chat. Times are this computer\'s local time.',
  input_schema: {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'What to remind of, in the owner\'s language, e.g. "Call your brother"' },
      body: { type: 'string', description: 'Optional: more words shown with it' },
      schedule_type: { type: 'string', enum: TYPES, description: 'once needs schedule_date; weekly needs schedule_days' },
      schedule_time: { type: 'string', description: 'HH:MM, 24 hours, e.g. "09:00"' },
      schedule_date: { type: 'string', description: 'Only for once: YYYY-MM-DD' },
      schedule_days: { type: 'array', items: { type: 'number' }, description: 'Only for weekly: 0 = Sunday to 6 = Saturday, e.g. [4] for every Thursday' },
    },
    required: ['title', 'schedule_type', 'schedule_time'],
  },
  async execute(params, context): Promise<ToolResult> {
    const p = params as Record<string, unknown>, userId = context?.accessOwnerId ?? context?.userId;
    if (!userId || context?.toolPolicy) return fail('Not set: a reminder is only for the person this chat belongs to.');
    const title = typeof p.title === 'string' ? p.title.trim().slice(0, 200) : '', body = typeof p.body === 'string' ? p.body.trim().slice(0, 1000) : '';
    const type = String(p.schedule_type), time = String(p.schedule_time ?? '');
    if (!title) return fail('Not set: title is required.');
    if (!TYPES.includes(type)) return fail(`Not set: schedule_type must be one of ${TYPES.join(', ')}.`);
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return fail('Not set: schedule_time must be HH:MM (24 hours).');
    const date = type === 'once' ? String(p.schedule_date ?? '') : null;
    if (date !== null && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00`)))) return fail('Not set: once needs schedule_date as YYYY-MM-DD.');
    const days = type === 'weekly' ? (Array.isArray(p.schedule_days) ? [...new Set(p.schedule_days)] : []) : null;
    if (days && (!days.length || !days.every((d) => Number.isInteger(d) && Number(d) >= 0 && Number(d) <= 6))) return fail('Not set: weekly needs schedule_days, 0 (Sunday) to 6 (Saturday).');
    const next = computeNextFire(type, time, days ? JSON.stringify(days) : null, date, new Date());
    if (!next) return fail('Not set: that time is already over.');
    const id = randomUUID();
    await createSchedule({ id, userId, title, body, type: 'reminder', scheduleType: type, scheduleTime: time, scheduleDate: date, scheduleDays: days ? JSON.stringify(days) : null,
      channels: JSON.stringify(['in_app']), nextFireAt: next.toISOString(), reportChat: context?.sessionId ?? null });
    const when = type === 'once' ? `on ${date} at ${time}` : type === 'weekly' ? `every ${days!.map((d) => DAYS[Number(d)]).join(' and ')} at ${time}` : `${type === 'daily' ? 'every day' : `on ${type}`} at ${time}`;
    return { content: [{ type: 'text', text: `Reminder set: "${title}", ${when}. Next: ${DAYS[next.getDay()]} ${next.toLocaleString('sv-SE').slice(0, 16)}. Id reminder:${id}. It shows while Girru is open on this computer.` }], details: { reminderId: id, nextFireAt: next.toISOString(), scheduleType: type } };
  },
};
