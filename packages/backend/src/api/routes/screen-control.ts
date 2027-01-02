/** SCREEN-SWITCH-01: the owner's switch "Agents can use apps on this Mac", its apps, and when it turns off by itself. */
import type { FastifyInstance } from 'fastify';
import { actorOf } from '../../auth/auth-gate.js';
import { actorOrReply, requireAccount } from '../../repositories/scope.js';
import { pickServerLanguage } from '../../i18n/index.js';
import { q } from '../../repositories/sql-steps.js';
import { MAC_TOOLS } from '../../tools/grants.js';
import { ENDS, askHelper, macControlSupport, saveScreenControl, screenControl, stopMacControl, type Ends, type MacApp } from '../../tools/desktop/mac-control.js';

const shown = ({ id, name, icon }: MacApp) => ({ id, name, ...(icon ? { icon } : {}) });

export async function screenControlRoutes(fastify: FastifyInstance) {
  fastify.addHook('onClose', async () => stopMacControl());
  const ownerOnly = (request: any, reply: any) => {
    const actor = actorOrReply(reply, actorOf(request), requireAccount); if (!actor) return null;
    if (!actor.userId || actor.role !== 'owner') { reply.code(403).send({ error: 'Only the owner can change this', code: 'forbidden' }); return null; }
    // Coding apps (the MCP server marks its calls) only read this; the owner changes it in the app.
    if (request.method !== 'GET' && request.headers['x-girru-memory-reader'] !== undefined) { reply.code(403).send({ error: 'The owner changes this in Girru', code: 'forbidden' }); return null; }
    return actor.userId;
  };
  const state = async (userId: string) => {
    const support = macControlSupport(), s = await screenControl(userId);
    return { support, on: s.on, ends: s.ends, apps: s.apps.map(shown), access: s.on ? (await askHelper({ cmd: 'status' })).trusted === true : null };
  };
  const installed = async (): Promise<MacApp[] | null> => { const r = await askHelper({ cmd: 'installed' }, 30_000); return r.ok ? r.apps as MacApp[] : null; };

  fastify.get('/api/me/screen-control', async (request, reply) => { const user = ownerOnly(request, reply); return user ? state(user) : reply; });
  fastify.get('/api/me/screen-control/apps', async (request, reply) => {
    if (!ownerOnly(request, reply)) return reply;
    const apps = await installed();
    return apps ? { apps: apps.map(shown) } : reply.code(503).send({ error: 'The apps on this Mac could not be read', code: 'unavailable' });
  });
  fastify.post('/api/me/screen-control/access', async (request, reply) => {
    if (!ownerOnly(request, reply)) return reply;
    const r = await askHelper({ cmd: 'request_access' });
    return r.ok ? { opened: true } : reply.code(503).send({ error: 'System Settings could not be opened', code: 'unavailable' });
  });
  fastify.put<{ Body: unknown }>('/api/me/screen-control', async (request, reply) => {
    const user = ownerOnly(request, reply); if (!user) return reply;
    const b = request.body as Record<string, unknown> | null;
    if (!b || typeof b !== 'object' || Object.keys(b).sort().join() !== 'apps,ends,on' || typeof b.on !== 'boolean' || !ENDS.includes(b.ends as Ends)
      || !Array.isArray(b.apps) || b.apps.length > 30 || b.apps.some((a) => typeof a !== 'string') || new Set(b.apps).size !== b.apps.length)
      return reply.code(400).send({ error: 'Send on, ends and apps', code: 'invalid' });
    const ids = b.apps as string[];
    if (b.on && macControlSupport() !== 'ok') return reply.code(409).send({ error: 'This works on a Mac only for now', code: 'unavailable' });
    const before = await screenControl(user);
    if (b.on && !ids.length && !before.on) return reply.code(400).send({ error: 'Choose at least one app', code: 'no_apps' });
    // Known apps keep the signature they were chosen with; a new one is read from the Mac, never from the request.
    const have = before.apps, fresh = ids.some((id) => !have.some((a) => a.id === id)) ? await installed() ?? [] : [];
    const apps = ids.map((id) => have.find((a) => a.id === id) ?? fresh.find((a) => a.id === id));
    if (apps.some((a) => !a)) return reply.code(400).send({ error: 'That app cannot be used by agents', code: 'not_offered' });
    if (new Set(apps.map((a) => a!.name)).size !== apps.length) return reply.code(400).send({ error: 'Two of these apps have the same name', code: 'same_name' });
    await saveScreenControl(user, { on: b.on, ends: b.ends as Ends, apps: apps as MacApp[], lang: pickServerLanguage(request.headers['accept-language']) });
    // A security choice: kept in the audit log (who, from, to; app ids only).
    const { repositories } = await import('../../repositories/index.js'); const { requestMeta } = await import('../../repositories/audit.js');
    void repositories.audit.record(actorOf(request)!, { event_type: 'data.update', event_category: 'data_modification', severity: 'warning', resource_type: 'screen_control', resource_id: user, action: 'screen_control.set', success: true, metadata: { from: { on: before.on, ends: before.ends, apps: before.apps.map((a) => a.id) }, to: { on: b.on, ends: b.ends, apps: ids } } }, requestMeta(request));
    if (b.on) for (const tool of MAC_TOOLS) await q.run('INSERT INTO agent_tool_grants (agent_id, tool_name, scopes, granted_by) SELECT a.id, ?, NULL, ? FROM agents_config a WHERE NOT EXISTS (SELECT 1 FROM agent_tool_grants g WHERE g.agent_id = a.id AND g.tool_name = ?)', tool, user, tool);
    return state(user);
  });
}
