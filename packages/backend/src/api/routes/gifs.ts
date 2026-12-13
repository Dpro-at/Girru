/**
 * GIF-01 routes.
 *
 *   GET    /api/gifs/:id       -> { mime: 'image/gif', base64 } | 404   (signed-in users; the chat draws GifCard with it)
 *   GET    /api/gif/settings   -> { source: 'girru' | 'own' }            (owner; never the key)
 *   PUT    /api/gif/key        -> { key } -> { source: 'own' }          (owner; saved encrypted)
 *   DELETE /api/gif/key        -> { source: 'girru' }                   (owner)
 */
import type { FastifyInstance } from 'fastify';
import { authorizeActiveRole } from '../../auth/route-guards.js';
import { GIF_ID_RE, fetchGif, gifSource, setOwnGiphyKey } from '../../services/gif/giphy.js';

export async function gifRoutes(fastify: FastifyInstance) {
  fastify.get<{ Params: { id: string } }>('/api/gifs/:id', async (request, reply) => {
    const userId = authorizeActiveRole(request, reply, ['owner', 'admin', 'user']);
    if (userId === null) return reply;
    const id = String(request.params.id ?? '');
    if (!GIF_ID_RE.test(id)) return reply.code(400).send({ code: 'invalid_id' });
    const body = await fetchGif(id);
    if (!body) return reply.code(404).send({ code: 'not_available' });
    return reply.header('cache-control', 'private, max-age=3600').send({ mime: 'image/gif', base64: Buffer.from(body).toString('base64') });
  });

  fastify.get('/api/gif/settings', async (request, reply) => {
    const userId = authorizeActiveRole(request, reply, ['owner']);
    if (userId === null) return reply;
    return { source: await gifSource(userId) };
  });

  fastify.put<{ Body: { key?: unknown } }>('/api/gif/key', async (request, reply) => {
    const userId = authorizeActiveRole(request, reply, ['owner']);
    if (userId === null) return reply;
    const key = request.body?.key;
    if (typeof key !== 'string') return reply.code(400).send({ code: 'invalid_key' });
    try { await setOwnGiphyKey(userId, key); }
    catch (err) { if ((err as { code?: string }).code === 'invalid_key') return reply.code(400).send({ code: 'invalid_key' }); throw err; }
    return { source: 'own' };
  });

  fastify.delete('/api/gif/key', async (request, reply) => {
    const userId = authorizeActiveRole(request, reply, ['owner']);
    if (userId === null) return reply;
    await setOwnGiphyKey(userId, null);
    return { source: 'girru' };
  });
}
