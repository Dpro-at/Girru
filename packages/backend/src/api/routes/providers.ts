/**
 * Model providers from the Store (provider kit, step 7). Owner only (auth gate prefix /api/providers).
 * A key goes in and is never given back. Turning on, agreeing and the key need the owner on this page;
 * agents only read the list (workspace control) and pick a model that is ready.
 *
 *   GET    /api/providers[?fresh=1]          the Store's companies with the owner's state
 *   GET    /api/providers/:id/logo/:file     logo.png | logo-small.png | logo-dark.png | logo-small-dark.png
 *   PUT    /api/providers/:id                { action: turn_on, version, key } | { action: change_key, key }
 *                                            | { action: on | off } | { action: agree, version } | { action: undo_remove }
 *   PUT    /api/providers/:id/favourite      { model, on }
 *   DELETE /api/providers/:id                off, and its key into the Vault's Trash (undo_remove brings both back)
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { getUserIdFromRequest } from '../../auth/jwt.js';
import { VaultError } from '../../vault/store.js';
import * as P from '../../services/store-providers.js';
import { providerLogo } from '../../services/provider-list.js';
import { handleError } from '../error-handler.js';

const ID = /^[a-z][a-z0-9-]{1,31}$/;
type R = FastifyRequest<{ Params: { id: string; file: string }; Querystring: { fresh?: string }; Body: Record<string, unknown> | undefined }>;

export async function providerRoutes(fastify: FastifyInstance) {
  const route = (method: 'GET' | 'PUT' | 'DELETE', url: string, fn: (r: R, reply: FastifyReply) => Promise<unknown>) =>
    fastify.route({ method, url, bodyLimit: 16_384, async handler(request, reply) {
      try {
        getUserIdFromRequest(request);
        const r = request as R;
        if (r.params.id !== undefined && !ID.test(r.params.id)) return reply.code(404).send({ error: 'No such company', code: 'not_found' });
        return await fn(r, reply);
      } catch (err) {
        if (err instanceof P.ProviderActionError) return reply.code(err.status).send({ error: err.message, code: err.code });
        if (err instanceof VaultError) return reply.code(err.code === 'locked' ? 423 : 409).send({ error: err.message, code: err.code === 'locked' ? 'provider_vault_locked' : err.code });
        return handleError(reply, err, 'internal', '[Providers] request failed');
      }
    } });
  const b = (r: R) => (r.body && typeof r.body === 'object' && !Array.isArray(r.body) ? r.body : {});

  route('GET', '/api/providers', (r) => P.listProviders({ fresh: r.query.fresh === '1' }));
  route('GET', '/api/providers/:id/logo/:file', async (r, reply) => {
    const png = await providerLogo(r.params.id, r.params.file);
    if (!png) return reply.code(404).send({ error: 'No logo', code: 'not_found' });
    return reply.header('Content-Type', 'image/png').header('X-Content-Type-Options', 'nosniff').header('Cache-Control', 'private, max-age=86400').send(png);
  });
  route('PUT', '/api/providers/:id', async (r, reply) => {
    const id = r.params.id, a = b(r);
    switch (a.action) {
      case 'turn_on': return { provider: await P.turnOn(id, { version: a.version, key: a.key }) };
      case 'change_key': return { provider: await P.changeKey(id, a.key) };
      case 'on': case 'off': return { provider: await P.setOn(id, a.action === 'on') };
      case 'agree': return { provider: await P.agree(id, a.version) };
      case 'undo_remove': return { provider: await P.undoRemove(id) };
      default: return reply.code(400).send({ error: 'Unknown action', code: 'bad_input' });
    }
  });
  route('PUT', '/api/providers/:id/favourite', async (r) => ({ favourites: await P.setFavourite(r.params.id, b(r).model, b(r).on === true) }));
  route('DELETE', '/api/providers/:id', async (r) => { await P.remove(r.params.id); return { removed: true }; });
}
