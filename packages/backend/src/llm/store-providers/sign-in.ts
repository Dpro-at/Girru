/**
 * Signing in to a model provider from the Store on the company's own page, instead of pasting a key.
 *
 * Every address comes from the checked manifest; a redirect counts as a refusal and the company's own
 * error text is never passed on. Girru is a public client: there is no company secret, a one-time proof
 * (PKCE) goes with each browser sign-in, and only a refused sign-in says "ended".
 */
import type { ManifestSignIn, ProviderManifest } from './manifest.js';
import { ProviderError, problemOfStatus, providerTransport } from './client.js';

export interface Tokens { access: string; /** When the access ends (ms), or null when the company names no end. */ exp: number | null; refresh: string | null }
const ANSWER_BYTES = 64 * 1024, TOKEN = /^[\x21-\x7e]{4,8000}$/;

/** The same manifest for a call with a sign-in: that always goes as a Bearer token, however the company takes its keys. */
export const asBearer = (m: ProviderManifest): ProviderManifest => ({ ...m, api: { ...m.api, auth: { type: 'bearer' } } });
const signInOf = (m: ProviderManifest): ManifestSignIn => { const s = m.api.auth.signIn; if (!s) throw new ProviderError('provider_signin_ended'); return s; };
export const scopeOf = (m: ProviderManifest): string => (m.api.auth.signIn?.scopes ?? []).join(' ');

async function post(url: string, fields: Record<string, string>, stop?: AbortSignal, timeoutMs = 15_000): Promise<{ status: number; body: Record<string, unknown> }> {
  const signal = AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(stop ? [stop] : [])]);
  try {
    const res = await providerTransport(new URL(url).hostname)(url, { method: 'POST', signal, body: new URLSearchParams(fields).toString(), headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' } });
    const parts: Uint8Array[] = []; let size = 0;
    if (res.body) for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) { size += part.length; if (size > ANSWER_BYTES) throw new ProviderError('provider_bad_answer'); parts.push(part); }
    let body: unknown; try { body = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { body = null; }
    return { status: res.status, body: body && typeof body === 'object' && !Array.isArray(body) ? body as Record<string, unknown> : {} };
  } catch (err) {
    if (err instanceof ProviderError) throw err;
    throw new ProviderError(!stop?.aborted && signal.aborted ? 'provider_timeout' : 'provider_unreachable');
  }
}
function tokensFrom(r: { status: number; body: Record<string, unknown> }, now = Date.now()): Tokens {
  if (r.status === 400 || r.status === 401) throw new ProviderError('provider_signin_ended', r.status);
  if (r.status < 200 || r.status > 299) throw new ProviderError(r.status === 403 ? 'provider_rejected' : problemOfStatus(r.status), r.status);
  const { access_token: access, refresh_token: refresh, token_type: type, expires_in: secs } = r.body;
  if (typeof access !== 'string' || !TOKEN.test(access) || (type !== undefined && String(type).toLowerCase() !== 'bearer')) throw new ProviderError('provider_bad_answer');
  if (refresh !== undefined && refresh !== null && (typeof refresh !== 'string' || !TOKEN.test(refresh))) throw new ProviderError('provider_bad_answer');
  const s = Number(secs);
  return { access, refresh: (refresh as string | null | undefined) ?? null, exp: secs !== undefined && secs !== null && Number.isFinite(s) && s > 0 ? now + Math.min(s, 3650 * 86_400) * 1000 : null };
}

export const exchangeCode = async (m: ProviderManifest, x: { code: string; codeVerifier: string; redirectUri: string }): Promise<Tokens> => {
  const s = signInOf(m);
  return tokensFrom(await post(s.tokenUrl, { grant_type: 'authorization_code', client_id: s.clientId, code: x.code, code_verifier: x.codeVerifier, redirect_uri: x.redirectUri }));
};
export const renewTokens = async (m: ProviderManifest, refresh: string): Promise<Tokens> => {
  const s = signInOf(m);
  return tokensFrom(await post(s.tokenUrl, { grant_type: 'refresh_token', client_id: s.clientId, refresh_token: refresh }));
};
/** Ends a sign-in at the company, when it offers that. Any answer counts; no connection throws. */
export async function endAtCompany(m: ProviderManifest, token: string, kind: 'refresh_token' | 'access_token'): Promise<void> {
  const s = m.api.auth.signIn;
  if (s?.revokeUrl) await post(s.revokeUrl, { token, token_type_hint: kind, client_id: s.clientId });
}

export interface DeviceStart { deviceCode: string; userCode: string; intervalMs: number; endsAt: number }
/** The device flow: a short code the owner types on the company's page (the page is the manifest's, never the answer's). */
export async function startDevice(m: ProviderManifest, stop: AbortSignal): Promise<DeviceStart> {
  const s = signInOf(m), scope = scopeOf(m);
  const r = await post(s.deviceUrl!, { client_id: s.clientId, ...(scope ? { scope } : {}) }, stop);
  if (r.status < 200 || r.status > 299) throw new ProviderError(problemOfStatus(r.status), r.status);
  const { device_code: device, user_code: user, interval, expires_in: ends } = r.body;
  if (typeof device !== 'string' || !TOKEN.test(device) || typeof user !== 'string' || !/^[A-Za-z0-9](?:[A-Za-z0-9 -]{2,18})[A-Za-z0-9]$/.test(user)) throw new ProviderError('provider_bad_answer');
  const every = Number(interval), life = Number(ends);
  return { deviceCode: device, userCode: user, intervalMs: Math.min(60, Math.max(1, Number.isFinite(every) && every > 0 ? every : 5)) * 1000, endsAt: Date.now() + Math.min(900, Number.isFinite(life) && life > 0 ? life : 900) * 1000 };
}
/** Asks until the owner allowed it on the company's page. */
export async function waitForDevice(m: ProviderManifest, d: DeviceStart, stop: AbortSignal): Promise<Tokens> {
  const s = signInOf(m);
  for (let wait = d.intervalMs; ;) {
    await new Promise<void>((done, no) => {
      const off = () => { clearTimeout(t); no(new ProviderError('provider_signin_ended')); };
      const t = setTimeout(() => { stop.removeEventListener('abort', off); done(); }, wait);
      if (stop.aborted) off(); else stop.addEventListener('abort', off, { once: true });
    });
    if (Date.now() > d.endsAt) throw new ProviderError('provider_signin_ended');
    let r: Awaited<ReturnType<typeof post>>;
    try { r = await post(s.tokenUrl, { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', client_id: s.clientId, device_code: d.deviceCode }, stop); }
    catch (err) { if (stop.aborted || !(err instanceof ProviderError) || err.code === 'provider_bad_answer') throw err; wait = Math.min(wait * 2, 60_000); continue; } // a short network gap
    if (r.status >= 400 && r.body.error === 'authorization_pending') continue;
    if (r.status >= 400 && r.body.error === 'slow_down') { wait += 5000; continue; }
    return tokensFrom(r);
  }
}
