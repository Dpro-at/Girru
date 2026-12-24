/**
 * Model providers from the Store (provider kit, step 7). Owner only (auth gate prefix /api/providers).
 * A key goes in and is never given back. Turning on, agreeing and the key need the owner on this page;
 * agents only read the list (workspace control) and pick a model that is ready.
 *
 *   GET    /api/providers[?fresh=1]          the Store's companies with the owner's state
 *   GET    /api/providers/:id/logo/:size     large (512) | small (96): { type, data, dark? } with the PNGs in base64
 *   PUT    /api/providers/:id                { action: turn_on, version, key } | { action: change_key, key }
 *                                            | { action: sign_in, version } | { action: sign_in_page } | { action: sign_in_finish }
 *                                            | { action: on | off } | { action: agree, version } | { action: undo_remove }
 *   GET    /api/providers/:id/sign-in        { signIn: { state: waiting | ready | failed, code } } (code: what to type on the company's page)
 *   DELETE /api/providers/:id/sign-in        stop it; nothing is kept
 *   PUT    /api/providers/:id/favourite      { model, on }
 *   DELETE /api/providers/:id                off, and its key into the Vault's Trash (undo_remove brings both back)
 */
import { getTranslator } from '../../i18n/index.js';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { getUserIdFromRequest } from '../../auth/jwt.js';
import { VaultError } from '../../vault/store.js';
import * as P from '../../services/store-providers.js';
import * as SignIn from '../../services/provider-sign-in.js';
import { providerLogo } from '../../services/provider-list.js';
import { handleError } from '../error-handler.js';

const ID = /^[a-z][a-z0-9-]{1,31}$/;
type R = FastifyRequest<{ Params: { id: string; size: string }; Querystring: { fresh?: string }; Body: Record<string, unknown> | undefined }>;

export async function providerRoutes(fastify: FastifyInstance) {
  const route = (method: 'GET' | 'PUT' | 'DELETE', url: string, fn: (r: R, reply: FastifyReply) => Promise<unknown>) =>
    fastify.route({ method, url, bodyLimit: 16_384, async handler(request, reply) {
      try {
        getUserIdFromRequest(request);
        const r = request as R;
        if (r.params.id !== undefined && !ID.test(r.params.id)) return reply.code(404).send({ error: getTranslator('en')('server-api.noSuchCompany'), code: 'not_found' });
        return await fn(r, reply);
      } catch (err) {
        if (err instanceof P.ProviderActionError) return reply.code(err.status).send({ error: err.message, code: err.code });
        if (err instanceof VaultError) return reply.code(err.code === 'locked' ? 423 : 409).send({ error: err.message, code: err.code === 'locked' ? 'provider_vault_locked' : err.code });
        return handleError(reply, err, 'internal', '[Providers] request failed');
      }
    } });
  const b = (r: R) => (r.body && typeof r.body === 'object' && !Array.isArray(r.body) ? r.body : {});

  route('GET', '/api/providers', (r) => P.listProviders({ fresh: r.query.fresh === '1' }));
  route('GET', '/api/providers/:id/logo/:size', async (r, reply) => {
    const base = r.params.size === 'large' ? 'logo' : r.params.size === 'small' ? 'logo-small' : null;
    const png = base ? await providerLogo(r.params.id, `${base}.png`) : null;
    if (!png) return reply.code(404).send({ error: getTranslator('en')('server-api.noCompanyLogo'), code: 'not_found' });
    const dark = await providerLogo(r.params.id, `${base}-dark.png`);
    return { type: 'image/png', data: png.toString('base64'), ...(dark ? { dark: dark.toString('base64') } : {}) };
  });
  route('PUT', '/api/providers/:id', async (r, reply) => {
    const id = r.params.id, a = b(r);
    switch (a.action) {
      case 'turn_on': return { provider: await P.turnOn(id, { version: a.version, key: a.key }) };
      case 'change_key': return { provider: await P.changeKey(id, a.key) };
      case 'sign_in': return { signIn: await SignIn.start(id, a.version) };
      case 'sign_in_page': return { signIn: SignIn.openPage(id) };
      case 'sign_in_finish': return { provider: await SignIn.finish(id) };
      case 'on': case 'off': return { provider: await P.setOn(id, a.action === 'on') };
      case 'agree': return { provider: await P.agree(id, a.version) };
      case 'undo_remove': return { provider: await P.undoRemove(id) };
      default: return reply.code(400).send({ error: getTranslator('en')('server-api.unknownCompanyAction'), code: 'bad_input' });
    }
  });
  route('GET', '/api/providers/:id/sign-in', async (r) => ({ signIn: SignIn.status(r.params.id) }));
  route('DELETE', '/api/providers/:id/sign-in', async (r) => { SignIn.cancel(r.params.id); return { cancelled: true }; });
  route('PUT', '/api/providers/:id/favourite', async (r) => ({ favourites: await P.setFavourite(r.params.id, b(r).model, b(r).on === true) }));
  route('DELETE', '/api/providers/:id', async (r) => { await P.remove(r.params.id); return { removed: true }; });
}
