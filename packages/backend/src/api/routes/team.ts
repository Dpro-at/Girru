/** TEAM-ACCESS-01: Settings › Team and the person who opens a team link. Owner only, on this computer only. */
import type { FastifyInstance } from 'fastify';
import { actorOf } from '../../auth/auth-gate.js';
import { isLoopbackPeer } from '../../auth/setup-token.js';
import { exact } from '../../accounts/protocol.js';
import * as T from '../../team/runtime.js';

export async function teamRoutes(app: FastifyInstance) {
  const route = (method: 'GET' | 'POST', path: string, fields: string[], fn: (actor: any, body: any) => Promise<unknown>) => app.route({
    method, url: '/api/team' + path, bodyLimit: 32000, config: { access: 'owner' },
    async handler(r, reply) {
      reply.header('Cache-Control', 'no-store');
      try {
        if (!isLoopbackPeer(r.raw.socket.remoteAddress)) return reply.code(403).send({ code: 'team_local_desktop_required' });
        const body = method === 'GET' ? {} : (r.body ?? {});
        exact(body, fields, []);
        return await fn(actorOf(r)!, body);
      } catch (error) {
        const code = error instanceof Error ? error.message : '';
        return reply.code(409).send({ code: /^(team|account)_[a-z_]{1,100}$/.test(code) ? code : 'team_operation_refused' });
      }
    },
  });
  route('GET', '', [], a => T.teamView(a));
  route('POST', '/invite', ['name', 'access'], (a, b) => T.teamInvite(a, b));
  route('POST', '/link', ['inviteId'], (a, b) => T.teamLink(a, b));
  route('POST', '/cancel', ['inviteId'], (a, b) => T.teamCancel(a, b));
  route('POST', '/choices', ['inviteId'], (a, b) => T.teamChoices(a, b));
  route('POST', '/let-in', ['inviteId', 'number', 'password'], (a, b) => T.teamLetIn(a, b));
  route('POST', '/access', ['fingerprint', 'access', 'password'], (a, b) => T.teamChange(a, b));
  route('POST', '/remove', ['fingerprint', 'password'], (a, b) => T.teamRemove(a, b));
  route('POST', '/lock', [], a => T.teamLock(a));
  route('POST', '/join/open', ['link', 'password'], (a, b) => T.teamOpen(a, b));
  route('POST', '/join/state', ['inviteId', 'password'], (a, b) => T.teamJoinState(a, b));
  route('GET', '/memberships', [], a => T.teamMemberships(a));
  route('POST', '/join/seed', ['inviteId', 'password'], (a, b) => T.teamCompanySeed(a, b));
  route('GET', '/company', [], a => T.companyView(a));
  route('POST', '/leave', ['inviteId', 'confirmed'], (a, b) => T.teamLeave(a, b));
  route('POST', '/company/start', ['password'], (a, b) => T.companyStart(a, b));
}
