import type { FastifyInstance } from 'fastify';
import { getUserIdFromRequest } from '../../auth/jwt.js';
import {
  notify,
  getNotificationSettings,
  saveNotificationSettings,
  computeNextFire,
  listNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  deleteNotification,
  deleteReadNotifications,
  listSchedules,
  createSchedule,
  updateSchedule,
  deleteSchedule,
  type CreateNotificationInput,
  NoticeError,
  noticeFeed,
  createNotice,
  answerNotice,
  updateNotice,
  toPublicNotice,
} from '../../services/notification-service.js';
import { actorOf } from '../../auth/auth-gate.js';

/** The JSON body as a plain object ({} for a missing or non-object body, which used to crash with a 500). */
function bodyOf<T extends object>(body: unknown): Partial<T> {
  return body && typeof body === 'object' && !Array.isArray(body) ? (body as Partial<T>) : {};
}

type NotificationBody = Omit<CreateNotificationInput, 'userId'>;
interface ScheduleBody {
  title: string; body: string; type: string;
  scheduleType: string; scheduleTime: string; scheduleDays: unknown; scheduleDate: string;
  channels: unknown;
}

// SECURITY: Use centralized JWT verification from auth/jwt.ts
function getUserId(request: any): string | null {
  try {
    return getUserIdFromRequest(request);
  } catch {
    return null;
  }
}

function rowToNotif(r: any) {
  return {
    ...toPublicNotice(r),
    id: r.id,
    userId: r.user_id,
    title: r.title,
    body: r.body,
    type: r.type,
    channel: r.channel,
    isRead: !!r.is_read,
    actionUrl: r.action_url,
    meta: r.meta ? JSON.parse(r.meta) : null,
    source: r.source || 'system',
    createdAt: r.created_at,
  };
}

function rowToSchedule(r: any) {
  return {
    id: r.id,
    userId: r.user_id,
    title: r.title,
    body: r.body,
    type: r.type,
    scheduleType: r.schedule_type,
    scheduleTime: r.schedule_time,
    scheduleDays: r.schedule_days ? JSON.parse(r.schedule_days) : null,
    scheduleDate: r.schedule_date,
    channels: JSON.parse(r.channels || '["in_app"]'),
    isActive: !!r.is_active,
    lastFiredAt: r.last_fired_at,
    nextFireAt: r.next_fire_at,
    createdAt: r.created_at,
  };
}

export async function notificationsRoutes(fastify: FastifyInstance) {
  // ── Notifications CRUD ──────────────────────────────────────────────────────

  // GET /api/notifications — list (paginated), with optional ?unread=1&source=extensionId
  fastify.get('/api/notifications', async (request: any, reply) => {
    const userId = getUserId(request);
    if (!userId) return reply.status(401).send({ error: 'Unauthorized' });

    const { unread, limit = '50', offset = '0', source } = request.query as any;

    // B2.2c: on the process driver (services/notification-service.ts)
    const { rows, unreadCount } = await listNotifications(userId, {
      unread: unread === '1', source: source || undefined, limit: parseInt(limit), offset: parseInt(offset),
    });

    return reply.send({
      success: true,
      notifications: rows.map(rowToNotif),
      unreadCount,
    });
  });

  // POST /api/notifications — create a notification manually (or via other systems)
  fastify.post<{ Body: any }>('/api/notifications', async (request, reply) => {
    const userId = getUserId(request);
    if (!userId) return reply.status(401).send({ error: 'Unauthorized' });

    const { title, body, type, channel, actionUrl, meta, source } = bodyOf<NotificationBody>(request.body);
    if (!title || typeof title !== 'string') return reply.status(400).send({ error: 'title is required' });

    const notif = await notify({ userId, title, body, type, channel, actionUrl, meta, source });
    return reply.status(201).send({ success: true, notification: notif });
  });

  // ── NOTIFY-01: cards, answers, live feed ───────────────────────────────────
  const fail = (reply: any, e: unknown) => {
    if (e instanceof NoticeError) return reply.status(e.code === 'notify_not_found' ? 404 : e.code === 'notify_rate_limited' || e.code === 'notify_too_many_questions' ? 429 : e.code === 'notify_not_open' || e.code === 'notify_not_yours' ? 409 : 400).send({ code: e.code });
    throw e;
  };

  // GET /api/notifications/feed?after=<ms>&wait=1 — every card changed after the cursor (long poll ≤ 8 s)
  fastify.get('/api/notifications/feed', async (request: any, reply) => {
    const userId = getUserId(request);
    if (!userId) return reply.status(401).send({ error: 'Unauthorized' });
    const q = request.query ?? {};
    const after = Number(q.after ?? 0);
    const out = await noticeFeed(userId, Number.isFinite(after) && after >= 0 ? after : 0, q.wait === '1' ? 8000 : 0);
    reply.header('Cache-Control', 'no-store');
    return reply.send(out);
  });

  // POST /api/notifications/cards — the owner's own Girru page sends a card (system:* sources allowed for the owner)
  fastify.post<{ Body: any }>('/api/notifications/cards', async (request, reply) => {
    const actor = actorOf(request);
    if (!actor?.userId) return reply.status(401).send({ error: 'Unauthorized' });
    const b = bodyOf<any>(request.body);
    const source = typeof b.source === 'string' ? b.source : 'system';
    if (!/^system(:[a-z][a-z0-9-]{0,40})?$/.test(source) || (actor.role !== 'owner' && source !== 'system')) return reply.status(403).send({ code: 'notify_source' });
    try {
      const notice = await createNotice({ userId: actor.userId, title: b.title, body: b.body, source, kind: b.kind, priority: b.priority, payload: b.payload, groupKey: b.groupKey }, 'owner-ui');
      return reply.status(201).send({ notice });
    } catch (e) { return fail(reply, e); }
  });

  // POST /api/notifications/agent — an agent sends a card through MCP (source agent:<id>; no security cards, no approval buttons)
  fastify.post<{ Body: any }>('/api/notifications/agent', async (request, reply) => {
    const userId = getUserId(request);
    if (!userId) return reply.status(401).send({ error: 'Unauthorized' });
    const b = bodyOf<any>(request.body);
    const agent = typeof b.agentId === 'string' && /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/.test(b.agentId) ? b.agentId : 'mcp';
    try {
      const notice = await createNotice({ userId, title: b.title, body: b.body, source: `agent:${agent}`, kind: b.kind, payload: b.payload, groupKey: b.groupKey }, 'agent');
      return reply.status(201).send({ notice });
    } catch (e) { return fail(reply, e); }
  });

  // POST /api/notifications/:id/answer — the person answers a card ({actionId} | {choiceId} | {text})
  fastify.post<{ Body: any }>('/api/notifications/:id/answer', async (request: any, reply) => {
    const userId = getUserId(request);
    if (!userId) return reply.status(401).send({ error: 'Unauthorized' });
    try { return reply.send({ notice: await answerNotice(userId, String(request.params.id), request.body, 'owner') }); }
    catch (e) { return fail(reply, e); }
  });

  // PATCH /api/notifications/:id — read state (the person) or progress / withdraw (the sender: ?as=agent:<id>)
  fastify.patch<{ Body: any }>('/api/notifications/:id', async (request: any, reply) => {
    const userId = getUserId(request);
    if (!userId) return reply.status(401).send({ error: 'Unauthorized' });
    const b = bodyOf<any>(request.body);
    const as = typeof b.as === 'string' ? b.as : null;
    if (as !== null && !/^agent:[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/.test(as)) return reply.status(400).send({ code: 'notify_source' });
    try {
      const notice = await updateNotice(userId, String(request.params.id), { read: typeof b.read === 'boolean' ? b.read : undefined, withdraw: b.withdraw === true || undefined, title: b.title, body: b.body, progress: b.progress }, as);
      return reply.send({ notice });
    } catch (e) { return fail(reply, e); }
  });

  // PATCH /api/notifications/:id/read — mark one as read
  fastify.patch('/api/notifications/:id/read', async (request: any, reply) => {
    const userId = getUserId(request);
    if (!userId) return reply.status(401).send({ error: 'Unauthorized' });

    await markNotificationRead(userId, request.params.id);

    return reply.send({ success: true });
  });

  // PATCH /api/notifications/read-all — mark all as read
  fastify.patch('/api/notifications/read-all', async (request, reply) => {
    const userId = getUserId(request);
    if (!userId) return reply.status(401).send({ error: 'Unauthorized' });

    await markAllNotificationsRead(userId);

    return reply.send({ success: true });
  });

  // DELETE /api/notifications/:id — delete one
  fastify.delete('/api/notifications/:id', async (request: any, reply) => {
    const userId = getUserId(request);
    if (!userId) return reply.status(401).send({ error: 'Unauthorized' });

    await deleteNotification(userId, request.params.id);

    return reply.send({ success: true });
  });

  // DELETE /api/notifications — delete all read notifications
  fastify.delete('/api/notifications', async (request, reply) => {
    const userId = getUserId(request);
    if (!userId) return reply.status(401).send({ error: 'Unauthorized' });

    await deleteReadNotifications(userId);

    return reply.send({ success: true });
  });

  // ── Settings ────────────────────────────────────────────────────────────────

  // GET /api/notifications/settings
  fastify.get('/api/notifications/settings', async (request, reply) => {
    const userId = getUserId(request);
    if (!userId) return reply.status(401).send({ error: 'Unauthorized' });

    const settings = await getNotificationSettings(userId);
    return reply.send({ success: true, settings });
  });

  // PUT /api/notifications/settings
  fastify.put<{ Body: any }>('/api/notifications/settings', async (request, reply) => {
    const userId = getUserId(request);
    if (!userId) return reply.status(401).send({ error: 'Unauthorized' });

    const settings = await saveNotificationSettings(userId, bodyOf<Parameters<typeof saveNotificationSettings>[1]>(request.body));
    return reply.send({ success: true, settings });
  });

  // ── Schedules ───────────────────────────────────────────────────────────────

  // GET /api/notifications/schedules
  fastify.get('/api/notifications/schedules', async (request, reply) => {
    const userId = getUserId(request);
    if (!userId) return reply.status(401).send({ error: 'Unauthorized' });

    const rows = await listSchedules(userId);

    return reply.send({ success: true, schedules: rows.map(rowToSchedule) });
  });

  // POST /api/notifications/schedules — create a schedule
  fastify.post<{ Body: any }>('/api/notifications/schedules', async (request, reply) => {
    const userId = getUserId(request);
    if (!userId) return reply.status(401).send({ error: 'Unauthorized' });

    const {
      title, body = '', type = 'reminder',
      scheduleType = 'daily', scheduleTime, scheduleDays, scheduleDate,
      channels = ['in_app'],
    } = bodyOf<ScheduleBody>(request.body);

    if (!title || !scheduleTime) {
      return reply.status(400).send({ error: 'title and scheduleTime are required' });
    }

    const nextFire = computeNextFire(
      scheduleType, scheduleTime,
      scheduleDays ? JSON.stringify(scheduleDays) : null,
      scheduleDate || null
    );

    // RETURNING: the row just written (no "newest row of this user" race)
    const created = await createSchedule({
      userId, title, body, type, scheduleType, scheduleTime,
      scheduleDays: scheduleDays ? JSON.stringify(scheduleDays) : null,
      scheduleDate: scheduleDate || null,
      channels: JSON.stringify(channels),
      nextFireAt: nextFire ? nextFire.toISOString() : null,
    });

    return reply.status(201).send({ success: true, schedule: rowToSchedule(created) });
  });

  // PATCH /api/notifications/schedules/:id — update (rename, toggle active, etc.)
  fastify.patch<{ Body: any }>('/api/notifications/schedules/:id', async (request: any, reply) => {
    const userId = getUserId(request);
    if (!userId) return reply.status(401).send({ error: 'Unauthorized' });

    const { id } = request.params;
    const {
      title, body, type, scheduleType, scheduleTime, scheduleDays, scheduleDate,
      channels, isActive,
    } = request.body;

    // One transaction: the schedule row is locked while the change is computed from it.
    const updated = await updateSchedule(userId, id, (existing) => {
      const fields: string[] = [];
      const vals: any[] = [];
      const set = (k: string, v: any) => { fields.push(`${k} = ?`); vals.push(v ?? null); };

      if (title !== undefined)        set('title', title);
      if (body !== undefined)         set('body', body);
      if (type !== undefined)         set('type', type);
      if (isActive !== undefined)     set('is_active', isActive ? 1 : 0);
      if (scheduleType !== undefined) set('schedule_type', scheduleType);
      if (scheduleTime !== undefined) set('schedule_time', scheduleTime);
      if (scheduleDays !== undefined) set('schedule_days', JSON.stringify(scheduleDays));
      if (scheduleDate !== undefined) set('schedule_date', scheduleDate);
      if (channels !== undefined)     set('channels', JSON.stringify(channels));

      // Recompute next_fire_at if timing changed
      if (scheduleType || scheduleTime || scheduleDays || scheduleDate) {
        const next = computeNextFire(
          scheduleType || existing.schedule_type,
          scheduleTime || existing.schedule_time,
          scheduleDays ? JSON.stringify(scheduleDays) : existing.schedule_days,
          scheduleDate || existing.schedule_date
        );
        set('next_fire_at', next ? next.toISOString() : null);
      }
      return { fields, vals };
    });
    if (!updated) return reply.status(404).send({ error: 'Schedule not found' });

    return reply.send({ success: true, schedule: rowToSchedule(updated) });
  });

  // DELETE /api/notifications/schedules/:id
  fastify.delete('/api/notifications/schedules/:id', async (request: any, reply) => {
    const userId = getUserId(request);
    if (!userId) return reply.status(401).send({ error: 'Unauthorized' });

    await deleteSchedule(userId, request.params.id);

    return reply.send({ success: true });
  });
}
