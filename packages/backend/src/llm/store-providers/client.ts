/**
 * Calls to a model provider from the Store (provider kit, step 3).
 *
 * Every call goes to the address in the checked manifest and nowhere else, with the key where that
 * manifest says. A redirect counts as a refusal. The company's own error text is never read into a
 * reply or a log: it can repeat the key or the account. Only the fixed codes below leave this file.
 */
import { MODEL_NAME, type ManifestModel, type ProviderManifest } from './manifest.js';
import { pinnedFetch, type PinnedFetch } from '../../services/net/pinned-request.js';

export type ProviderProblem =
  | 'provider_key_refused' | 'provider_no_credit' | 'provider_busy' | 'provider_unavailable' | 'provider_unreachable'
  | 'provider_timeout' | 'provider_rejected' | 'provider_bad_answer' | 'provider_cut' | 'provider_signin_ended' | 'provider_vault_locked';

export class ProviderError extends Error {
  constructor(readonly code: ProviderProblem, readonly status?: number, readonly retryAfter?: number) { super(code); this.name = 'ProviderError'; }
}

export function problemOfStatus(status: number): ProviderProblem {
  if (status === 401 || status === 403) return 'provider_key_refused';
  if (status === 402) return 'provider_no_credit';
  if (status === 429) return 'provider_busy';
  return status >= 500 && status <= 599 ? 'provider_unavailable' : 'provider_rejected';
}

/** Seconds to wait from a Retry-After header (a number or a date), 1 to 3600. */
export function retryAfterSeconds(value: string | null, now = Date.now()): number | undefined {
  if (!value) return undefined;
  const s = /^\d+$/.test(value.trim()) ? Number(value) : (Date.parse(value) - now) / 1000;
  return Number.isFinite(s) && s > 0 ? Math.min(3600, Math.max(1, Math.ceil(s))) : undefined;
}

let transport: (host: string) => PinnedFetch = (host) => pinnedFetch(host);
/** Tests only: a stand-in for the network. */
export function setProviderTransportForTests(fn: ((host: string) => PinnedFetch) | null): void { transport = fn ?? ((host) => pinnedFetch(host)); }

export const providerTransport = (host: string): PinnedFetch => transport(host);
const drop = async (res: Response) => { try { await res.body?.cancel(); } catch { /* already closed */ } };

/** One request; a 2xx answer comes back open, everything else is a ProviderError. An abort is passed on as it is. */
export async function providerRequest(m: ProviderManifest, key: string, path: '/models' | '/chat/completions', body: string | undefined, signal: AbortSignal): Promise<Response> {
  if (!key || /[^\x21-\x7e]/.test(key)) throw new ProviderError('provider_key_refused');
  const auth: Record<string, string> = m.api.auth.type === 'header' ? { [m.api.auth.header!]: key } : { Authorization: `Bearer ${key}` };
  let res: Response;
  try {
    res = await transport(new URL(m.api.baseUrl).hostname)(`${m.api.baseUrl}${path}`, {
      method: body === undefined ? 'GET' : 'POST', body, signal,
      headers: { Accept: body === undefined ? 'application/json' : 'text/event-stream', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...auth },
    });
  } catch (err) {
    if (signal.aborted) throw err;
    throw new ProviderError('provider_unreachable');
  }
  if (res.status < 200 || res.status > 299 || !res.body) {
    await drop(res);
    throw new ProviderError(problemOfStatus(res.status), res.status, retryAfterSeconds(res.headers.get('retry-after')));
  }
  return res;
}

const LIST_BYTES = 4 * 1024 * 1024, MAX_MODELS = 1000;
const cleanName = (v: unknown) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 80) : '');

/** The models this key can use. Ids that Girru could not send back safely are left out. */
export async function listProviderModels(m: ProviderManifest, key: string, timeoutMs = 15_000): Promise<ManifestModel[]> {
  if (m.models.source === 'manifest') return m.models.list!;
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    const res = await providerRequest(m, key, '/models', undefined, signal);
    const parts: Uint8Array[] = [];
    let size = 0;
    for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
      size += part.length;
      if (size > LIST_BYTES) throw new ProviderError('provider_bad_answer');
      parts.push(part);
    }
    let rows: unknown;
    try { rows = JSON.parse(Buffer.concat(parts).toString('utf8'))?.data; } catch { rows = null; }
    if (!Array.isArray(rows)) throw new ProviderError('provider_bad_answer');
    const out = new Map<string, ManifestModel>();
    for (const r of rows as Array<Record<string, unknown> | null>) {
      if (out.size >= MAX_MODELS) break;
      if (typeof r?.id !== 'string' || !MODEL_NAME.test(r.id) || out.has(r.id)) continue;
      const size = r.context_length ?? r.context_window ?? r.max_model_len;
      out.set(r.id, { id: r.id, name: cleanName(r.name) || r.id, ...(Number.isInteger(size) && (size as number) >= 2048 && (size as number) <= 10_000_000 ? { contextTokens: size as number } : {}) });
    }
    return [...out.values()];
  } catch (err) {
    if (err instanceof ProviderError) throw err;
    throw new ProviderError(signal.aborted ? 'provider_timeout' : 'provider_unreachable');
  }
}

/**
 * Does the company accept this key? Some list their models to anyone, so the check is one tiny
 * message to the manifest's test model; it is stopped as soon as the company starts to answer.
 * No credit and "too many questions" both mean the key itself was accepted.
 */
export async function checkProviderKey(m: ProviderManifest, key: string, timeoutMs = 30_000): Promise<{ problem: 'provider_no_credit' | null }> {
  const stop = new AbortController();
  const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(timeoutMs)]);
  try {
    await drop(await providerRequest(m, key, '/chat/completions', JSON.stringify({ model: m.test.model, messages: [{ role: 'user', content: 'Hi' }], stream: true, max_tokens: 16 }), signal));
    return { problem: null };
  } catch (err) {
    if (!(err instanceof ProviderError)) throw new ProviderError(signal.aborted ? 'provider_timeout' : 'provider_unreachable');
    if (err.code === 'provider_no_credit') return { problem: 'provider_no_credit' };
    if (err.code === 'provider_busy') return { problem: null };
    // The test model may have been renamed: the model list then has to accept the key.
    if (err.code === 'provider_rejected' && m.models.source === 'api') { await listProviderModels(m, key); return { problem: null }; }
    throw err;
  } finally { stop.abort(); }
}

export interface OnlineModel {
  /** Sends one step's request body. */
  send(body: string, signal: AbortSignal): Promise<Response>;
}
export const onlineModel = (m: ProviderManifest, key: string): OnlineModel => ({ send: (body, signal) => providerRequest(m, key, '/chat/completions', body, signal) });
