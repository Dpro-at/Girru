/**
 * Report a problem (boards RP1–RP3). Any active person (owner, admin, user; not
 * guests) links their own GitHub account and sends their own reports.
 *
 *   GET  /api/problem-reports/status        -> { ready, repo, linked: { login } | null }
 *   POST /api/problem-reports/link/start    -> { code, url, expiresIn, interval }
 *   POST /api/problem-reports/link/poll     -> { state: waiting | linked | stopped, login? }
 *   POST /api/problem-reports/unlink        -> { linked: null }
 *   POST /api/problem-reports/preview  {…}  -> { previewId, repo, title, body, removed }
 *   POST /api/problem-reports/send { previewId, confirmed: true } -> { id: 'R-<n>', url }
 *   GET  /api/problem-reports/mine          -> { linked, items }
 *   GET|POST|DELETE /api/problem-reports/draft  (agents prepare; never send)
 *
 * Sending needs a preview the person saw (one-use id) and is refused to the
 * coding apps' MCP connection: agents can only prepare a draft.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { authorizeActiveRole } from '../../auth/route-guards.js';
import * as reports from '../../services/problem-reports.js';

const PEOPLE = ['owner', 'admin', 'user'] as const;
const body = (r: FastifyRequest) => (r.body && typeof r.body === 'object' && !Array.isArray(r.body) ? r.body as Record<string, unknown> : {});

export async function problemReportRoutes(app: FastifyInstance) {
  const route = (method: 'GET' | 'POST' | 'DELETE', url: string, action: (userId: string, request: FastifyRequest) => unknown) =>
    app.route({
      method, url, config: { access: 'user' as const }, bodyLimit: 262_144,
      async handler(request: FastifyRequest, reply: FastifyReply) {
        const userId = authorizeActiveRole(request, reply, PEOPLE);
        if (userId === null) return reply;
        try { return await action(userId, request); } catch (err) {
          if (err instanceof reports.ProblemReportError) return reply.code(err.status).send({ error: err.code, code: err.code });
          throw err;
        }
      },
    });
  route('GET', '/api/problem-reports/status', (u) => reports.linkStatus(u));
  route('POST', '/api/problem-reports/link/start', (u) => reports.startLink(u));
  route('POST', '/api/problem-reports/link/poll', (u) => reports.pollLink(u));
  route('POST', '/api/problem-reports/unlink', (u) => reports.unlink(u));
  route('POST', '/api/problem-reports/preview', (u, r) => reports.preview(u, reports.readInput(body(r))));
  route('POST', '/api/problem-reports/send', (u, r) => {
    if (r.headers['x-girru-memory-reader'] !== undefined) throw new reports.ProblemReportError(403, 'report_send_in_window');
    if (body(r).confirmed !== true) throw new reports.ProblemReportError(400, 'report_confirm_needed');
    return reports.send(u, body(r).previewId);
  });
  route('GET', '/api/problem-reports/mine', (u) => reports.mine(u));
  route('GET', '/api/problem-reports/draft', (u) => reports.readDraft(u));
  route('POST', '/api/problem-reports/draft', (u, r) => reports.saveDraft(u, body(r)));
  route('DELETE', '/api/problem-reports/draft', (u) => reports.dropDraft(u));
}
