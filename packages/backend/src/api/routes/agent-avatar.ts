/**
 * Agent avatars (AVATAR-01, AV8–AV9). Owner only.
 *   GET  /api/agents/:id/avatar                         → status (in use, versions, forgotten)
 *   POST /api/agents/:id/avatar  { action:'add', kind, label?, name?, data? | layers? }  → 201 { version, previous, status }
 *                                { action:'use', version }    → { previous, status }
 *                                { action:'remove' }          → { previous, status }
 *                                { action:'forget', version } → { wasInUse, status }
 *                                { action:'bring_back', version } → { status }
 *                                { action:'use_library', avatar }  → 201 { version, previous, status }  (AV12)
 *                                { action:'random', gender? } → { given, status }   (a new agent with no avatar)
 *                                { action:'use_random', side?, group?, set?, exclude?, replace? } → 201 { avatar, version, previous?, status }
 *                                                               (AV20 "Pick at random": from the gallery's usable avatars)
 *                                { action:'expression', expression|null, seconds? } → { expression, until } (AV11)
 *                                { action:'voice', voice, language? } → { previousVoice, previousLanguage, status }  (AV17, AV7: '' clears)
 *                                { action:'design' }          → 201 { conversation }   (AV15 "Make your own…": a new normal chat for this
 *                                                               agent with the Avatar designer skill and Codex chosen)
 *   GET  /api/agents/:id/avatar/picture?version=&part=  → { version, type, data(base64) }
 *   GET  /api/agents/:id/avatar/face  → { version, type, data(base64), crop: head|body } (the head picture for round faces)
 *   GET  /api/agents/:id/avatar/expression              → { expression, until }
 *   GET  /api/avatar-library                            → { avatars }   (the gallery, AV12; Store avatars not here yet have store: true)
 *   GET  /api/avatar-library/:avatar/cover              → { type, data(base64) }
 *   POST /api/avatar-library  { action:'import', kind, label?, name?, data? | layers? } → 201 { avatar }  (AV17 Upload…: into Yours)
 *   POST /api/avatar-library  { action:'rename', avatar, name } | { action:'forget', avatar } | { action:'restore', avatar }  (AV19, own avatars only)
 *   GET  /api/avatar-library also gives { notice: { count } } once after GenVR characters were copied in (AV19)
 *   GET  /api/agents/:id/avatar/model                   → { version, format, data(base64) }  (AV17: the GLB/VRM GenVR draws)
 */
import type { FastifyInstance } from 'fastify';
import { actorOf } from '../../auth/auth-gate.js';
import { actorOrReply, requireOwner } from '../../repositories/scope.js';
import { validAgentFileId } from '../../services/agent-files.js';
import { AvatarError, MAX_LAYER_SET_BYTES, MAX_MODEL_BYTES, addAvatar, avatarModel, avatarPicture, avatarStatus, bringBackAvatarVersion, expressionNow, forgetAvatarVersion, gestureNow, motionNow, showGesture, showMotion, removeAvatar, setAvatarView, setAvatarVoice, showExpression, useAvatarVersion } from '../../services/agent-avatar.js';
import { agentFace, forgetLibraryAvatar, genvrMovedNotice, giveRandomAvatar, importToLibrary, libraryCover, previewRig, listGallery, renameLibraryAvatar, restoreLibraryAvatar, useLibraryAvatar } from '../../services/avatar-library.js';
import { DesignError, startAvatarDesign } from '../../services/avatar-design.js';
import { useRandomAvatar } from '../../services/avatar-random.js';

const KEYS: Record<string, string[]> = {
  add: ['action', 'kind', 'label', 'name', 'data', 'layers'],
  use: ['action', 'version'],
  remove: ['action'],
  forget: ['action', 'version'],
  bring_back: ['action', 'version'],
  use_library: ['action', 'avatar'],
  random: ['action', 'gender'],
  use_random: ['action', 'side', 'group', 'set', 'exclude', 'replace'],
  expression: ['action', 'expression', 'seconds'],
  view: ['action', 'view'],
  voice: ['action', 'voice', 'language'],
  gesture: ['action', 'gesture', 'seconds'],
  motion: ['action', 'motion', 'seconds'],
  design: ['action'],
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
  const fail = (reply: any, error: unknown) => error instanceof AvatarError || error instanceof DesignError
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
      if (action === 'use_library') return reply.code(201).send(await useLibraryAvatar(id, b.avatar));
      if (action === 'use_random') return reply.code(201).send(await useRandomAvatar(id, b));
      if (action === 'random') { const r = await giveRandomAvatar(id, b.gender); return { given: r.given, status: r.status }; }
      if (action === 'expression') return showExpression(id, b.expression, b.seconds);
      if (action === 'view') return await setAvatarView(id, b.view);
      if (action === 'voice') return await setAvatarVoice(id, b.voice, b.language);
      if (action === 'gesture') return showGesture(id, b.gesture, b.seconds);
      if (action === 'motion') return showMotion(id, b.motion, b.seconds);
      if (action === 'design') { const user = actorOf(request)?.userId; if (!user) return reply.code(403).send({ code: 'forbidden' }); return reply.code(201).send({ conversation: await startAvatarDesign(user, id) }); }
      return await bringBackAvatarVersion(id, b.version);
    } catch (error) { return fail(reply, error); }
  });

  fastify.get<{ Params: { id: string }; Querystring: { version?: string; part?: string } }>('/api/agents/:id/avatar/picture', owner, async (request, reply) => {
    if (!allowed(request, reply)) return reply;
    const q = request.query ?? {};
    if (!Object.keys(q).every(k => k === 'version' || k === 'part')) return reply.code(400).send({ code: 'invalid_input' });
    try { return await avatarPicture(request.params.id, q.version, q.part); } catch (error) { return fail(reply, error); }
  });

  fastify.get<{ Params: { id: string } }>('/api/agents/:id/avatar/face', owner, async (request, reply) => {
    if (!allowed(request, reply)) return reply;
    try { return await agentFace(request.params.id); } catch (error) { return fail(reply, error); }
  });

  fastify.get<{ Params: { id: string } }>('/api/agents/:id/avatar/expression', owner, async (request, reply) => {
    if (!allowed(request, reply)) return reply;
    try { return { ...expressionNow(request.params.id), ...gestureNow(request.params.id), ...motionNow(request.params.id) }; } catch (error) { return fail(reply, error); }
  });

  const ownerOnly = (request: any, reply: any) => { reply.header('Cache-Control', 'no-store'); return !!actorOrReply(reply, actorOf(request), requireOwner); };
  fastify.get('/api/avatar-library', owner, async (request, reply) => {
    if (!ownerOnly(request, reply)) return reply;
    try { const notice = await genvrMovedNotice(); return { avatars: await listGallery(), ...(notice ? { notice } : {}) }; } catch (error) { return fail(reply, error); }
  });
  fastify.post<{ Body: Record<string, unknown> }>('/api/avatar-library', { ...owner, bodyLimit: AVATAR_BODY_LIMIT }, async (request, reply) => {
    if (!ownerOnly(request, reply)) return reply;
    const b = request.body;
    const only = (keys: string[]) => Object.keys(b).every(k => keys.includes(k));
    if (b && typeof b === 'object' && !Array.isArray(b) && ['rename', 'forget', 'restore'].includes(b.action as string)) {
      if (!only(b.action === 'rename' ? ['action', 'avatar', 'name'] : ['action', 'avatar'])) return reply.code(400).send({ code: 'invalid_input' });
      try {
        if (b.action === 'rename') return { avatar: await renameLibraryAvatar(b.avatar, b.name) };
        if (b.action === 'forget') return await forgetLibraryAvatar(b.avatar);
        return { avatar: await restoreLibraryAvatar(b.avatar) };
      } catch (error) { return fail(reply, error); }
    }
    if (!b || typeof b !== 'object' || Array.isArray(b) || b.action !== 'import' || !Object.keys(b).every(k => KEYS.add.includes(k))) return reply.code(400).send({ code: 'invalid_input' });
    try { return reply.code(201).send({ avatar: await importToLibrary(b) }); } catch (error) { return fail(reply, error); }
  });
  fastify.get<{ Params: { id: string } }>('/api/agents/:id/avatar/model', owner, async (request, reply) => {
    if (!allowed(request, reply)) return reply;
    try { return await avatarModel(request.params.id); } catch (error) { return fail(reply, error); }
  });
  fastify.get<{ Params: { avatar: string } }>('/api/avatar-library/:avatar/rig', owner, async (request, reply) => {
    if (!ownerOnly(request, reply)) return reply;
    try { return await previewRig(request.params.avatar); } catch (error) { return fail(reply, error); }
  });
  fastify.get<{ Params: { avatar: string } }>('/api/avatar-library/:avatar/cover', owner, async (request, reply) => {
    if (!ownerOnly(request, reply)) return reply;
    try { return await libraryCover(request.params.avatar); } catch (error) { return fail(reply, error); }
  });
}
