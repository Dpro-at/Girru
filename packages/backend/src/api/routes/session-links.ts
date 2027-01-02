/**
 * SESSION-TASK-LINK-01: a conversation of a coding app outside Girru linked to a board card. Owner only and only on
 * this computer, like reading those conversations; agents have no tool for it. Answers never hold conversation text.
 *
 *   GET    /api/session-links/tasks                          -> { tasks } (the owner's open tasks)
 *   GET    /api/session-links/sessions/:id                   -> { rev, task | null }
 *   PUT    /api/session-links/sessions/:id { task, rev }     task: { boardId, cardId } | null -> { rev, task }
 *   GET    /api/session-links/cards/:boardId/:cardId         -> { sessions }
 *   POST   /api/session-links/cards/:boardId/:cardId/unlink { sessionId, rev } -> { rev }
 *
 * 404 not_found; 409 task_closed, or link_changed when the link is not the one the owner saw (nothing was written).
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { actorOf } from '../../auth/auth-gate.js';
import { repositories } from '../../repositories/index.js';
import type { Actor } from '../../repositories/actor.js';
import { requestMeta } from '../../repositories/audit.js';
import { actorOrReply, requireOwner } from '../../repositories/scope.js';
import { syncAllTasks } from '../../services/task-file.js';
import { cardSessions, linkableTasks, sessionLink, setSessionLink, unlinkFromCard, type LinkRefusal } from '../../services/session-links.js';
import { isLoopbackPeer } from './terminal.js';

const SESSION = /^[0-9a-f]{32}$/, ID = /^[A-Za-z0-9_-]{1,64}$/, REV = /^[0-9a-f-]{36}$/;
const record = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const exactly = (x: Record<string, unknown>, keys: string[]) => Object.keys(x).length === keys.length && keys.every((k) => k in x);

export async function sessionLinkRoutes(fastify: FastifyInstance) {
  const config = { access: 'owner' as const };
  const localOwner = (request: FastifyRequest, reply: FastifyReply): Actor | null => {
    const owner = actorOrReply(reply, actorOf(request), requireOwner);
    if (!owner) return null;
    if (!isLoopbackPeer(request)) { reply.code(403).send({ code: 'not_loopback' }); return null; }
    return owner;
  };
  const invalid = (reply: FastifyReply) => reply.code(400).send({ code: 'invalid_input' });
  const refuse = (reply: FastifyReply, code: LinkRefusal) => reply.code(code === 'not_found' ? 404 : 409).send({ code });
  const audit = (request: FastifyRequest, owner: Actor, sessionId: string, action: string, metadata: Record<string, unknown>) =>
    void repositories.audit.record(owner, { event_type: 'data.update', event_category: 'data_modification', severity: 'info', resource_type: 'session_link', resource_id: sessionId, action, success: true, metadata }, requestMeta(request));

  fastify.get('/api/session-links/tasks', { config }, async (request, reply) => {
    const owner = localOwner(request, reply); if (!owner) return reply;
    await syncAllTasks().catch(() => undefined);
    return { tasks: await linkableTasks(owner.userId!) };
  });
  fastify.get<{ Params: { id: string } }>('/api/session-links/sessions/:id', { config }, async (request, reply) => {
    const owner = localOwner(request, reply); if (!owner) return reply;
    if (!SESSION.test(request.params.id)) return invalid(reply);
    return sessionLink(owner.userId!, request.params.id);
  });
  fastify.put<{ Params: { id: string } }>('/api/session-links/sessions/:id', { config }, async (request, reply) => {
    const owner = localOwner(request, reply); if (!owner) return reply;
    const { id } = request.params, b = request.body;
    if (!SESSION.test(id) || !record(b) || !exactly(b, ['task', 'rev']) || !(b.rev === null || (typeof b.rev === 'string' && REV.test(b.rev)))) return invalid(reply);
    const t = b.task;
    if (t !== null && !(record(t) && exactly(t, ['boardId', 'cardId']) && typeof t.boardId === 'string' && ID.test(t.boardId) && typeof t.cardId === 'string' && ID.test(t.cardId))) return invalid(reply);
    const out = await setSessionLink(owner.userId!, id, t as { boardId: string; cardId: string } | null, b.rev as string | null);
    if ('refused' in out) return refuse(reply, out.refused);
    audit(request, owner, id, out.task ? 'session_link.set' : 'session_link.remove', { cardId: out.task?.cardId ?? null });
    return out;
  });
  fastify.get<{ Params: { boardId: string; cardId: string } }>('/api/session-links/cards/:boardId/:cardId', { config }, async (request, reply) => {
    const owner = localOwner(request, reply); if (!owner) return reply;
    const { boardId, cardId } = request.params;
    if (!ID.test(boardId) || !ID.test(cardId)) return refuse(reply, 'not_found');
    const sessions = await cardSessions(owner.userId!, boardId, cardId);
    return sessions ? { sessions } : refuse(reply, 'not_found');
  });
  fastify.post<{ Params: { boardId: string; cardId: string } }>('/api/session-links/cards/:boardId/:cardId/unlink', { config }, async (request, reply) => {
    const owner = localOwner(request, reply); if (!owner) return reply;
    const { boardId, cardId } = request.params, b = request.body;
    if (!ID.test(boardId) || !ID.test(cardId)) return refuse(reply, 'not_found');
    if (!record(b) || !exactly(b, ['sessionId', 'rev']) || typeof b.sessionId !== 'string' || !SESSION.test(b.sessionId) || typeof b.rev !== 'string' || !REV.test(b.rev)) return invalid(reply);
    const out = await unlinkFromCard(owner.userId!, boardId, cardId, b.sessionId, b.rev);
    if ('refused' in out) return refuse(reply, out.refused);
    audit(request, owner, b.sessionId, 'session_link.remove', { cardId });
    return out;
  });
}
