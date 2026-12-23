/**
 * One https request with a streamed answer, bound to one host (provider kit, step 3).
 *
 * The same address rules as safe-fetch.ts: https on the default port, the exact host only, every
 * DNS answer must be public, and the connection goes to the address that was checked. A redirect
 * is never followed: it comes back as its own status, so a key cannot travel to another place.
 */
import https from 'node:https';
import { Readable } from 'node:stream';
import { lookup } from 'node:dns/promises';
import { checkUrl, isBlockedAddress, SafeFetchError, type LookupFn } from './safe-fetch.js';

export interface PinnedInit { method: 'GET' | 'POST'; headers: Record<string, string>; body?: string; signal: AbortSignal }
export type PinnedFetch = (url: string, init: PinnedInit) => Promise<Response>;

const systemLookup: LookupFn = async (host) => lookup(host, { all: true, verbatim: true });

export function pinnedFetch(allowedHost: string, find: LookupFn = systemLookup): PinnedFetch {
  return async (raw, init) => {
    const url = checkUrl(raw, [allowedHost]);
    init.signal.throwIfAborted();
    const found = await find(url.hostname);
    if (!found.length || found.some((a) => isBlockedAddress(a.address))) throw new SafeFetchError('Address is not public', 'blocked_address');
    init.signal.throwIfAborted();
    const { address, family } = found[0];
    return new Promise<Response>((resolve, reject) => {
      const body = init.body === undefined ? undefined : Buffer.from(init.body, 'utf8');
      const req = https.request({
        protocol: 'https:', hostname: url.hostname, port: 443, path: url.pathname + url.search, method: init.method, signal: init.signal, agent: false,
        headers: { 'User-Agent': 'Girru', ...init.headers, ...(body ? { 'Content-Length': String(body.length) } : {}) },
        lookup: ((_h: string, o: { all?: boolean }, cb: (...a: unknown[]) => void) => (o?.all ? cb(null, [{ address, family }]) : cb(null, address, family))) as never,
      }, (res) => {
        const status = res.statusCode ?? 0;
        if (status < 200 || status > 599) { res.destroy(); reject(new SafeFetchError('Unexpected answer', 'bad_status')); return; }
        const headers = new Headers();
        for (const name of ['content-type', 'retry-after']) { const v = res.headers[name]; if (typeof v === 'string') headers.set(name, v); }
        const empty = status === 204 || status === 205 || status === 304;
        if (empty) res.resume();
        resolve(new Response(empty ? null : Readable.toWeb(res) as ReadableStream<Uint8Array>, { status, headers }));
      });
      req.on('error', reject);
      req.end(body);
    });
  };
}
