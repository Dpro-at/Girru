/**
 * TEAM-FILES-01: the folders each agent may work in, and the files agents are editing now. Owner only (auth gate owner
 * tier, route access 'owner', handler role check); every change is written to the audit log.
 *
 *   GET    /api/agents/:id/paths            -> { main, own: [{name, path}], paths: [...] }   own = the projects of its chats
 *   POST   /api/agents/:id/paths            { path, access }  a folder that stays until the owner takes it away
 *   PUT    /api/agents/:id/paths/:pathId    { access }
 *   DELETE /api/agents/:id/paths/:pathId
 *   GET    /api/agent-paths                 -> { paths }   what the main agent gave to others
 *   DELETE /api/agent-paths                 "Take all back": what the main agent gave; the owner's own stay
 *   GET    /api/file-reservations           -> { files }
 *   DELETE /api/file-reservations/:id       releases one file by hand
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { actorOf } from '../../auth/auth-gate.js';
import { actorOrReply, requireOwner } from '../../repositories/scope.js';
import { q } from '../../repositories/sql-steps.js';
import { getTranslator } from '../../i18n/index.js';
import { logAudit } from '../../services/audit-logger.js';
import { AgentPathError, giveAgentPaths, listAgentPaths, setAgentPathAccess, takeAgentPath, takeBackGiven, type AgentPath } from '../../services/agent-paths.js';
import { listReservations, releaseReservation } from '../../services/file-reservations.js';

const AGENT_ID = /^[A-Za-z0-9_.:-]{1,128}$/, ROW_ID = /^[0-9a-f-]{36}$/;
const keys = (b: unknown, wanted: string) => !!b && typeof b === 'object' && !Array.isArray(b) && Object.keys(b).sort().join() === wanted;
const isAccess = (x: unknown): x is 'read' | 'edit' => x === 'read' || x === 'edit';
/** lasting = the owner added it; otherwise it ends with the named work. */
const view = (p: AgentPath) => ({ id: p.id, agentId: p.agentId, path: p.path, access: p.access, lasting: !p.sessionId && !p.cardId, task: p.task, byMain: !!p.givenByAgent });

export async function agentPathsRoutes(fastify: FastifyInstance) {
  const config = { access: 'owner' as const };
  const ownerOf = (request: FastifyRequest, reply: FastifyReply): string | null => actorOrReply(reply, actorOf(request), requireOwner)?.userId ?? null;
  const agentOf = async (id: string) => AGENT_ID.test(id) ? q.one<{ id: string; is_primary: number }>('SELECT id, is_primary FROM agents_config WHERE id = ?', id) : undefined;
  const audit = (request: FastifyRequest, owner: string, action: string, id: string, metadata: Record<string, unknown>) => logAudit({
    event_type: 'authz.permission.change', event_category: 'authorization', severity: 'info', user_id: owner, ip_address: request.ip, user_agent: request.headers['user-agent'],
    request_method: request.method, request_path: request.routeOptions?.url ?? undefined, resource_type: 'agent', resource_id: id, action, success: true, metadata });
  const none = (reply: FastifyReply) => reply.code(404).send({ error: getTranslator('en')('server-api.agentPathNotFound'), code: 'not_found' });
  const bad = (reply: FastifyReply, code = 'invalid') => reply.code(400).send({ error: getTranslator('en')('server-api.agentPathInvalid'), code });

  fastify.get<{ Params: { id: string } }>('/api/agents/:id/paths', { config }, async (request, reply) => {
    const owner = ownerOf(request, reply); if (!owner) return reply;
    const agent = await agentOf(request.params.id); if (!agent) return none(reply);
    const own = await q.all<{ name: string; folder: string }>(`SELECT DISTINCT p.name, p.folder FROM chat_projects p JOIN chat_sessions s ON s.project_id = p.id
      WHERE p.user_id = ? AND s.agent_id = ? AND s.archived_at IS NULL AND p.folder IS NOT NULL ORDER BY p.name LIMIT 50`, owner, agent.id);
    return { main: Number(agent.is_primary) === 1, own: own.map((p) => ({ name: p.name, path: p.folder })), paths: (await listAgentPaths(owner, agent.id)).map(view) };
  });

  fastify.post<{ Params: { id: string }; Body: unknown }>('/api/agents/:id/paths', { config }, async (request, reply) => {
    const owner = ownerOf(request, reply); if (!owner) return reply;
    const agent = await agentOf(request.params.id); if (!agent) return none(reply);
    const body = request.body as { path?: unknown; access?: unknown };
    if (!keys(body, 'access,path') || typeof body.path !== 'string' || !isAccess(body.access)) return bad(reply);
    if (Number(agent.is_primary) === 1) return bad(reply, 'main_agent');
    try {
      const [row] = await giveAgentPaths(owner, [{ agentId: agent.id, path: body.path, access: body.access }]);
      audit(request, owner, 'agent_paths.give', agent.id, { path: row.path, access: row.access });
      return reply.code(201).send(view(row));
    } catch (e) { if (e instanceof AgentPathError) return bad(reply, e.code); throw e; }
  });

  fastify.put<{ Params: { id: string; pathId: string }; Body: unknown }>('/api/agents/:id/paths/:pathId', { config }, async (request, reply) => {
    const owner = ownerOf(request, reply); if (!owner) return reply;
    const { id, pathId } = request.params, body = request.body as { access?: unknown };
    if (!AGENT_ID.test(id) || !ROW_ID.test(pathId)) return none(reply);
    if (!keys(body, 'access') || !isAccess(body.access)) return bad(reply);
    const before = (await listAgentPaths(owner, id)).find((p) => p.id === pathId);
    if (!before) return none(reply);
    try { if (!await setAgentPathAccess(owner, id, pathId, body.access)) return none(reply); }
    catch (e) { if (e instanceof AgentPathError) return bad(reply, e.code); throw e; }
    audit(request, owner, 'agent_paths.access', id, { path: before.path, from: before.access, to: body.access });
    return view({ ...before, access: body.access });
  });

  fastify.delete<{ Params: { id: string; pathId: string } }>('/api/agents/:id/paths/:pathId', { config }, async (request, reply) => {
    const owner = ownerOf(request, reply); if (!owner) return reply;
    const { id, pathId } = request.params;
    if (!AGENT_ID.test(id) || !ROW_ID.test(pathId)) return none(reply);
    const before = (await listAgentPaths(owner, id)).find((p) => p.id === pathId);
    if (!before || !await takeAgentPath(owner, pathId, id)) return none(reply);
    audit(request, owner, 'agent_paths.take', id, { path: before.path, access: before.access });
    return { ok: true };
  });

  fastify.get('/api/agent-paths', { config }, async (request, reply) => {
    const owner = ownerOf(request, reply); if (!owner) return reply;
    const names = new Map((await q.all<{ id: string; name: string }>('SELECT id, name FROM agents_config')).map((a) => [a.id, a.name]));
    return { paths: (await listAgentPaths(owner)).filter((p) => p.givenByAgent && names.has(p.agentId)).map((p) => ({ ...view(p), agentName: names.get(p.agentId) })) };
  });

  fastify.delete('/api/agent-paths', { config }, async (request, reply) => {
    const owner = ownerOf(request, reply); if (!owner) return reply;
    const count = await takeBackGiven(owner);
    audit(request, owner, 'agent_paths.take_all', owner, { count });
    return { ok: true };
  });

  fastify.get('/api/file-reservations', { config }, async (request, reply) => {
    const owner = ownerOf(request, reply); if (!owner) return reply;
    return { files: (await listReservations(owner)).map((r) => ({ id: r.id, path: r.path, agentId: r.agentId, agentName: r.agentName ?? '', task: r.task, takenAt: r.takenAt })) };
  });

  fastify.delete<{ Params: { id: string } }>('/api/file-reservations/:id', { config }, async (request, reply) => {
    const owner = ownerOf(request, reply); if (!owner) return reply;
    const gone = ROW_ID.test(request.params.id) ? await releaseReservation(owner, request.params.id) : null;
    if (!gone) return none(reply);
    audit(request, owner, 'file_reservation.release', gone.agentId, { path: gone.path, task: gone.task });
    return { ok: true };
  });
}
