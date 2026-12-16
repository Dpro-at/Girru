import http from 'node:http';
import type { FastifyInstance, FastifyRequest } from 'fastify';

/**
 * VOICE-SETTINGS-02 (Q-VOICE-MCP, Mohamed 2026-12-05): the voice library runs inside the desktop
 * app's own server, so the owner's agents (MCP) reach Settings › Voice through this route.
 * It forwards the owner's request unchanged to that server on this computer, which checks the
 * caller is the owner again and validates every action itself (same gates as the page).
 * Nothing leaves this computer: the target must be a loopback address.
 */
export const VOICE_SETTINGS_PATH = '/api/settings/voice';
/** AV7 (P59): the chat's live voice (speak, job, cancel), for the phone's live talk through the phone bridge. */
export const CHAT_VOICE_PATH = '/api/chat/voice';
const MAX_BODY = 4_200_000;
const MAX_ANSWER = 13 * 1024 * 1024;

/** The desktop app's server (the backend is started with its address as FRONTEND_URL). */
export function voiceTarget(raw = process.env.FRONTEND_URL): URL | null {
  try {
    const url = new URL(String(raw ?? ''));
    if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.pathname !== '/' || url.search || url.username) return null;
    return url;
  } catch { return null; }
}

export type Send = (url: URL, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<{ status: number; text: string }>;
/** A plain local request: exactly these headers (the desktop app's server refuses browser-only ones), no redirects. */
export const localSend: Send = (url, init) => new Promise((resolve, reject) => {
  const req = http.request({ hostname: url.hostname, port: url.port, path: url.pathname, method: init.method, agent: false, timeout: 60_000, headers: { ...init.headers, Host: url.host, ...(init.body ? { 'Content-Length': String(Buffer.byteLength(init.body)) } : {}) } }, res => {
    const parts: Buffer[] = []; let n = 0;
    res.on('data', (c: Buffer) => { n += c.length; if (n > MAX_ANSWER) req.destroy(new Error('too large')); else parts.push(c); });
    res.on('end', () => resolve({ status: res.statusCode ?? 502, text: Buffer.concat(parts).toString('utf8') }));
    res.on('error', reject);
  });
  req.on('timeout', () => req.destroy(new Error('timeout'))); req.on('error', reject); req.end(init.body);
});

export function voiceSettingsBridgeRoutes(options: { target?: () => URL | null; send?: Send } = {}) {
  const target = options.target ?? (() => voiceTarget());
  const send = options.send ?? localSend;
  return async function routes(fastify: FastifyInstance) {
    const forward = async (request: FastifyRequest, method: 'GET' | 'POST', path = VOICE_SETTINGS_PATH) => {
      const auth = request.headers.authorization;
      const base = target();
      if (!base || typeof auth !== 'string' || !/^Bearer [A-Za-z0-9._~-]{1,8192}$/.test(auth)) return { status: 503, body: { code: 'voice_unavailable' } };
      const body = method === 'POST' ? JSON.stringify(request.body ?? null) : undefined;
      if (body && Buffer.byteLength(body) > MAX_BODY) return { status: 413, body: { code: 'invalid_input' } };
      try {
        const answer = await send(new URL(path, base), {
          method, headers: { Authorization: auth, Origin: base.origin, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body,
        });
        return { status: answer.status, body: answer.text ? JSON.parse(answer.text) : {} };
      } catch { return { status: 503, body: { code: 'voice_unavailable' } }; }
    };
    fastify.get(VOICE_SETTINGS_PATH, { config: { access: 'owner' } }, async (request, reply) => {
      const r = await forward(request, 'GET'); reply.header('Cache-Control', 'no-store'); return reply.code(r.status).send(r.body);
    });
    fastify.post(VOICE_SETTINGS_PATH, { config: { access: 'owner' }, bodyLimit: MAX_BODY }, async (request, reply) => {
      const r = await forward(request, 'POST'); reply.header('Cache-Control', 'no-store'); return reply.code(r.status).send(r.body);
    });
    fastify.get(CHAT_VOICE_PATH, { config: { access: 'owner' } }, async (request, reply) => {
      const r = await forward(request, 'GET', CHAT_VOICE_PATH); reply.header('Cache-Control', 'no-store'); return reply.code(r.status).send(r.body);
    });
    fastify.post(CHAT_VOICE_PATH, { config: { access: 'owner' }, bodyLimit: MAX_BODY }, async (request, reply) => {
      const r = await forward(request, 'POST', CHAT_VOICE_PATH); reply.header('Cache-Control', 'no-store'); return reply.code(r.status).send(r.body);
    });
  };
}
