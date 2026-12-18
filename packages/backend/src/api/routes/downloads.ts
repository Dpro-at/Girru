/**
 * App Store › Downloads (DOWNLOADS-01, boards DL1–DL4). Owner only (the `/api/downloads` prefix is an
 * owner route in the auth gate). Agents reach the list and Suggest through MCP with the owner's session;
 * the MCP server never calls add, pause, stop, forget or restore.
 *
 *   GET  /api/downloads                     { items }  (no addresses, no file paths)
 *   POST /api/downloads/:id/add             { accept? }  → { id, state }   400 accept · 409 not-ready/not-here · 507 space
 *   POST /api/downloads/:id/pause           → { id, paused }
 *   POST /api/downloads/:id/stop            → { id, stopped }
 *   POST /api/downloads/:id/forget          → { id, kept }   (Undo = restore)
 *   POST /api/downloads/restore             { kept } → { id }
 *   POST /api/downloads/:id/suggest         { why?, by? } → { id, asked }   (agents, via MCP)
 *   POST /api/downloads/:id/dismiss         → { id }
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { authorizeActiveRole } from '../../auth/route-guards.js';
import { actorOf } from '../../auth/auth-gate.js';
import { repositories } from '../../repositories/index.js';
import { requestMeta } from '../../repositories/audit.js';
import { DownloadError, type DownloadCentre } from '../../services/downloads/download-centre.js';
import { downloadCentre } from '../../services/downloads/index.js';

const OWNER_ONLY = ['owner'] as const;

const STATUS: Record<DownloadError['code'], number> = {
  unknown: 404, 'not-ready': 409, 'not-here': 409, accept: 400, space: 507, 'not-added': 409, required: 409, restore: 409,
};

function body(request: FastifyRequest): Record<string, unknown> {
  const raw = request.body;
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
}

export function downloadsRoutes(get: () => DownloadCentre = downloadCentre) {
  return async function routes(fastify: FastifyInstance) {
    const config = { access: 'owner' as const };
    const asOwner = (action: string | null, fn: (request: FastifyRequest) => Promise<unknown>) => async (request: FastifyRequest, reply: FastifyReply) => {
      if (authorizeActiveRole(request, reply, OWNER_ONLY) === null) return reply;
      reply.header('Cache-Control', 'no-store');
      try {
        const result = await fn(request);
        const actor = actorOf(request);
        if (action && actor) void repositories.audit.record(actor, {
          event_type: 'data.update', event_category: 'data_modification', severity: 'info', resource_type: 'download',
          resource_id: String((request.params as { id?: string })?.id ?? ''), action: `downloads.${action}`, success: true, metadata: {},
        }, requestMeta(request)).catch(() => undefined);
        return result;
      } catch (error) {
        if (error instanceof DownloadError) return reply.code(STATUS[error.code]).send({ error: error.message, code: error.code });
        throw error;
      }
    };
    const id = (request: FastifyRequest) => String((request.params as { id: string }).id);

    fastify.get('/api/downloads', { config }, asOwner(null, async () => ({ items: await get().list() })));
    fastify.post('/api/downloads/:id/add', { config }, asOwner('add', async (request) => get().add({ id: id(request), accept: body(request).accept === true })));
    fastify.post('/api/downloads/:id/pause', { config }, asOwner('pause', async (request) => get().pause({ id: id(request) })));
    fastify.post('/api/downloads/:id/stop', { config }, asOwner('stop', async (request) => get().stop({ id: id(request) })));
    fastify.post('/api/downloads/:id/forget', { config }, asOwner('forget', async (request) => get().forget({ id: id(request) })));
    fastify.post('/api/downloads/restore', { config }, asOwner('restore', async (request) => get().restore({ kept: String(body(request).kept ?? '') })));
    fastify.post('/api/downloads/:id/suggest', { config }, asOwner('suggest', async (request) => {
      const b = body(request);
      return get().suggest({ id: id(request), why: typeof b.why === 'string' ? b.why : '', by: typeof b.by === 'string' && b.by.trim() ? b.by : 'An agent' });
    }));
    fastify.post('/api/downloads/:id/dismiss', { config }, asOwner('dismiss', async (request) => get().dismiss({ id: id(request) })));
  };
}
