/**
 * Agent avatars (AVATAR-01, AV8–AV9). Owner only.
 *   GET  /api/agents/:id/avatar                         → status (in use, versions, forgotten)
 *   POST /api/agents/:id/avatar  { action:'add', kind, label?, name?, data? | layers? }  → 201 { version, previous, status }
 *                                { action:'use', version }    → { previous, status }
 *                                { action:'remove' }          → { previous, status }
 *                                { action:'forget', version } → { wasInUse, status }
 *                                { action:'bring_back', version } → { status }
 *   GET  /api/agents/:id/avatar/picture?version=&part=  → { version, type, data(base64) }
 */
import type { FastifyInstance } from 'fastify';
import { actorOf } from '../../auth/auth-gate.js';
import { actorOrReply, requireOwner } from '../../repositories/scope.js';
import { validAgentFileId } from '../../services/agent-files.js';
import { AvatarError, MAX_LAYER_SET_BYTES, MAX_MODEL_BYTES, addAvatar, avatarPicture, avatarStatus, bringBackAvatarVersion, forgetAvatarVersion, removeAvatar, useAvatarVersion } from '../../services/agent-avatar.js';

const KEYS: Record<string, string[]> = {
  add: ['action', 'kind', 'label', 'name', 'data', 'layers'],
  use: ['action', 'version'],
  remove: ['action'],
  forget: ['action', 'version'],
  bring_back: ['action', 'version'],
};
/** The largest upload (a 20 MB model or a 15 MB layer set) as base64 JSON, with room for the rest of the body. */
export const AVATAR_BODY_LIMIT = Math.ceil(Math.max(MAX_MODEL_BYTES, MAX_LAYER_SET_BYTES) / 3) * 4 + 64 * 1024;

export async function agentAvatarRoutes(fastify: FastifyInstance) {
  const owner = { config: { access: 'owner' as const } };
  const allowed = (request: any, reply: any) => {
    reply.header('Cache-Control', 'no-store');
    if (!actorOrReply(reply, actorOf(request), requireOwner)) return false;
    if (!validAgentFileId(request.params.id)) { reply.code(400).send({ code: 'invalid_agent' }); return false; }
    return true;
  };
  const fail = (reply: any, error: unknown) => error instanceof AvatarError
    ? reply.code(error.status).send({ code: error.code, ...(error.message !== error.code ? { message: error.message } : {}) })
    : reply.code(503).send({ code: 'avatar_unavailable' });

  fastify.get<{ Params: { id: string } }>('/api/agents/:id/avatar', owner, async (request, reply) => {
    if (!allowed(request, reply)) return reply;
    try { return await avatarStatus(request.params.id); } catch (error) { return fail(reply, error); }
  });

  fastify.post<{ Params: { id: string }; Body: Record<string, unknown> }>('/api/agents/:id/avatar', { ...owner, bodyLimit: AVATAR_BODY_LIMIT }, async (request, reply) => {
    if (!allowed(request, reply)) return reply;
    const b = request.body;
    const action = b && typeof b === 'object' && !Array.isArray(b) ? b.action : undefined;
    if (typeof action !== 'string' || !KEYS[action] || !Object.keys(b).every(k => KEYS[action].includes(k))) return reply.code(400).send({ code: 'invalid_input' });
    const id = request.params.id;
    try {
      if (action === 'add') return reply.code(201).send(await addAvatar(id, b));
      if (action === 'use') return await useAvatarVersion(id, b.version);
      if (action === 'remove') return await removeAvatar(id);
      if (action === 'forget') return await forgetAvatarVersion(id, b.version);
      return await bringBackAvatarVersion(id, b.version);
    } catch (error) { return fail(reply, error); }
  });

  fastify.get<{ Params: { id: string }; Querystring: { version?: string; part?: string } }>('/api/agents/:id/avatar/picture', owner, async (request, reply) => {
    if (!allowed(request, reply)) return reply;
    const q = request.query ?? {};
    if (!Object.keys(q).every(k => k === 'version' || k === 'part')) return reply.code(400).send({ code: 'invalid_input' });
    try { return await avatarPicture(request.params.id, q.version, q.part); } catch (error) { return fail(reply, error); }
  });
}
