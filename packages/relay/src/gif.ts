/**
 * GIF-01: `GET /v1/gif/search?q=<word>` — Girru apps search GIPHY without
 * shipping a key. The relay adds its key (GIRRU_GIPHY_KEY), always asks for
 * rating "g", and answers only `{ data: [{ id, title, rating }] }`. Nothing
 * is stored: no log of words, no cache. Each client address gets a small
 * hourly budget so one install cannot use up the shared key.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';

export interface GifSearchOptions {
  apiKey: string;
  /** Searches per client address per hour. Default 60. */
  perHour?: number;
  /** Searches per hour for the whole relay, so many addresses together cannot use up the key. Default 3000. */
  totalPerHour?: number;
  /** Take the client address from the last X-Forwarded-For entry, the one our own proxy added (only behind it). */
  trustProxy?: boolean;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

const ID = /^[A-Za-z0-9]{4,64}$/;
const HOUR = 3600_000;

export function createGifSearch(options: GifSearchOptions): (req: IncomingMessage, res: ServerResponse) => boolean {
  const perHour = options.perHour ?? 60;
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? Date.now;
  const totalPerHour = options.totalPerHour ?? 3000;
  const budget = new Map<string, { start: number; used: number }>();
  let total = { start: 0, used: 0 };

  function client(req: IncomingMessage): string {
    const forwarded = options.trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',').map((x) => x.trim()).filter(Boolean).at(-1) ?? '' : '';
    return forwarded || req.socket.remoteAddress || 'unknown';
  }
  function allow(who: string): boolean {
    const t = now();
    if (t - total.start >= HOUR) total = { start: t, used: 0 };
    if (total.used >= totalPerHour) return false;
    if (budget.size > 50_000) for (const [k, v] of budget) if (t - v.start >= HOUR) budget.delete(k);
    const b = budget.get(who);
    if (!b && budget.size >= 100_000) return false;
    if (!b || t - b.start >= HOUR) { budget.set(who, { start: t, used: 1 }); total.used++; return true; }
    if (b.used >= perHour) return false;
    b.used++; total.used++;
    return true;
  }
  function send(res: ServerResponse, status: number, body: unknown): void {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  }

  return (req, res) => {
    const raw = req.url ?? '/';
    const mark = raw.indexOf('?');
    if ((mark < 0 ? raw : raw.slice(0, mark)) !== '/v1/gif/search') return false;
    const params = new URLSearchParams(mark < 0 ? '' : raw.slice(mark + 1));
    if (req.method !== 'GET') { send(res, 405, { code: 'method' }); return true; }
    const q = (params.get('q') ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 50);
    if (!q) { send(res, 400, { code: 'query_required' }); return true; }
    if (!allow(client(req))) { send(res, 429, { code: 'limit' }); return true; }
    const target = `https://api.giphy.com/v1/gifs/search?api_key=${encodeURIComponent(options.apiKey)}&q=${encodeURIComponent(q)}&limit=6&rating=g`;
    fetchImpl(target, { signal: AbortSignal.timeout(8000) })
      .then(async (r) => {
        if (!r.ok) return send(res, 502, { code: 'upstream' });
        const json = (await r.json()) as { data?: unknown };
        const data = (Array.isArray(json.data) ? json.data : [])
          .filter((x): x is { id: string; title?: unknown; rating?: unknown } => !!x && typeof x === 'object' && typeof (x as { id?: unknown }).id === 'string' && ID.test((x as { id: string }).id))
          .filter((x) => x.rating === undefined || x.rating === 'g')
          .slice(0, 6)
          .map((x) => ({ id: x.id, title: typeof x.title === 'string' ? x.title.slice(0, 120) : '', rating: 'g' }));
        send(res, 200, { data });
      })
      .catch(() => send(res, 502, { code: 'upstream' }));
    return true;
  };
}
