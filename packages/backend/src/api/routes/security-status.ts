/**
 * Security status (QSL-01 Q11). Owner only (auth gate prefix /api/security/status).
 *
 *   GET  /api/security/status[?details=1]   one plain row per protection (details: standards by name)
 *   POST /api/security/status/check         runs the local self-check now, then answers like GET
 *
 * Read only: nothing here changes a protection; each fix lives in its own Settings place.
 * The MCP tool security_status reads the same answer.
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { getUserIdFromRequest } from '../../auth/jwt.js';
import { actorOf } from '../../auth/auth-gate.js';
import { handleError } from '../error-handler.js';
import { computerApplication } from '../../devices/application.js';
import { listDevices } from '../../phone/store.js';
import { checkNow, securityStatus, type LinkFacts } from '../../security/status.js';

async function linkFacts(request: FastifyRequest, ownerId: string): Promise<LinkFacts> {
  let computers: LinkFacts['computers'] = [];
  try {
    const c = computerApplication()?.coordinator;
    const actor = actorOf(request);
    if (c && actor) {
      const view = await c.view(actor) as { devices?: Array<{ id: string; name: string; state?: string }> };
      computers = (view.devices ?? []).filter((d) => d.state !== 'revoked').map((d) => ({ id: d.id, name: d.name }));
    }
  } catch { /* no computer group on this profile */ }
  let phones: LinkFacts['phones'] = [];
  try { phones = (await listDevices(ownerId)).map((p) => ({ id: p.id, name: p.name })); } catch { /* no phones */ }
  return { computers, phones };
}

export async function securityStatusRoutes(fastify: FastifyInstance) {
  type Q = FastifyRequest<{ Querystring: { details?: string } }>;
  fastify.get('/api/security/status', async (request: Q, reply) => {
    try {
      const owner = getUserIdFromRequest(request);
      return securityStatus(await linkFacts(request, owner), { details: request.query?.details === '1' || request.query?.details === 'true' });
    } catch (err) { return handleError(reply, err, 'internal', '[Security] status failed'); }
  });
  fastify.post('/api/security/status/check', async (request: Q, reply) => {
    try {
      const owner = getUserIdFromRequest(request);
      checkNow();
      return securityStatus(await linkFacts(request, owner), { details: request.query?.details === '1' || request.query?.details === 'true' });
    } catch (err) { return handleError(reply, err, 'internal', '[Security] check failed'); }
  });
}
