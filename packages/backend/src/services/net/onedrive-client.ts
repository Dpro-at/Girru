/**
 * OneDrive (Microsoft Graph) for the OneDrive backup destination (BACKUP-02 cloud
 * phase), our own code over the shared HTTP transport (net/http-client.ts) — no
 * Microsoft SDK, no new packages. The owner's app asks for ONLY the
 * `Files.ReadWrite.AppFolder` scope, so Girru can see and touch only its own app
 * folder; it can read nothing else in the account. Every path here is under that
 * app folder ("approot:/girru-offsite/<workspace>").
 *
 *  - Device-code OAuth (BYOC): a public Azure app, NO client secret. The owner
 *    enters a short code at microsoft.com/devicelogin; we poll the token endpoint
 *    until they approve, store the resulting refresh token in the credential vault,
 *    then swap it for a short-lived access token on demand (cached until it nears
 *    expiry). Tokens are never written to disk here and never logged.
 *  - Content ops: a chunked upload session, download, list and delete — all against
 *    the app folder. The destination only ever holds the AES-256-GCM ciphertext the
 *    backup archive produced.
 *
 * Every call goes through the injected transport, so a test drives all of this with
 * in-memory fakes and no socket is opened.
 */
import fs from 'node:fs';
import { Readable } from 'node:stream';
import { readText, drain, type HttpTransport } from './http-client.js';

// Consumer (personal Microsoft account) endpoints — the owner's app supports "personal Microsoft accounts".
const DEVICE_URL = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode';
const TOKEN_URL = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/token';
const GRAPH = 'https://graph.microsoft.com/v1.0';
/** offline_access is what earns the lasting refresh token; AppFolder keeps Girru to its own folder. */
export const ONEDRIVE_SCOPE = 'offline_access Files.ReadWrite.AppFolder';
/** Graph wants upload chunks in multiples of 320 KiB (except the last); ~6 MiB keeps big backups moving. */
const CHUNK = 327680 * 20;

export class OneDriveError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

const form = (fields: Record<string, string>) => new URLSearchParams(fields).toString();
const bodyOf = (buf: Buffer) => ({ body: Readable.from(buf), contentLength: buf.length });
const auth = (token: string): Record<string, string> => ({ authorization: `Bearer ${token}` });
/** The app-folder item URL for a path like ["girru-offsite","ws","x.gbk"]; each segment is URL-encoded. */
const itemUrl = (segments: string[], suffix: string) => `${GRAPH}/me/drive/special/approot:/${segments.map(encodeURIComponent).join('/')}:${suffix}`;

async function parseJson(body: Readable): Promise<Record<string, unknown>> {
  const text = await readText(body, 1 << 20);
  try { return text ? (JSON.parse(text) as Record<string, unknown>) : {}; } catch { return {}; }
}
/** A short, safe message from a Graph error body — never a token or the raw request. */
async function errorMessage(body: Readable, fallback: string): Promise<string> {
  const j = await parseJson(body);
  const e = j.error;
  const m = e && typeof e === 'object' && typeof (e as { message?: unknown }).message === 'string'
    ? (e as { message: string }).message
    : (typeof j.error_description === 'string' ? j.error_description : '');
  return (m || '').slice(0, 160) || fallback;
}
const header = (res: { headers: Record<string, string | string[] | undefined> }, name: string): string => {
  const h = res.headers[name];
  return (Array.isArray(h) ? h[0] : h) ?? '';
};

// --- device-code OAuth (BYOC, no client secret) ------------------------------

export interface DeviceStart { deviceCode: string; userCode: string; verificationUri: string; interval: number; expiresIn: number }

/** Begin the device-code flow: ask Microsoft for a user code the owner types at the verification URL. */
export async function startDeviceCode(clientId: string, scope: string, transport: HttpTransport): Promise<DeviceStart> {
  const res = await transport.send({
    method: 'POST', url: DEVICE_URL, headers: { 'content-type': 'application/x-www-form-urlencoded' },
    ...bodyOf(Buffer.from(form({ client_id: clientId, scope }))),
  });
  const j = await parseJson(res.body);
  if (res.status < 200 || res.status >= 300) throw new OneDriveError(res.status === 400 || res.status === 401 ? 401 : 502, 'Microsoft refused the sign-in — check the app id');
  const deviceCode = typeof j.device_code === 'string' ? j.device_code : '';
  const userCode = typeof j.user_code === 'string' ? j.user_code : '';
  const verificationUri = typeof j.verification_uri === 'string' ? j.verification_uri : (typeof j.verification_url === 'string' ? j.verification_url : 'https://microsoft.com/devicelogin');
  if (!deviceCode || !userCode) throw new OneDriveError(502, 'Microsoft did not start the sign-in — try again');
  return { deviceCode, userCode, verificationUri, interval: typeof j.interval === 'number' ? j.interval : 5, expiresIn: typeof j.expires_in === 'number' ? j.expires_in : 900 };
}

export interface OneDriveTokens { accessToken: string; refreshToken: string | null; scope: string | null }

const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal?.aborted) { reject(new OneDriveError(499, 'The sign-in was cancelled')); return; }
  const t = setTimeout(() => { if (signal) signal.removeEventListener('abort', onAbort); resolve(); }, ms);
  const onAbort = () => { clearTimeout(t); reject(new OneDriveError(499, 'The sign-in was cancelled')); };
  if (signal) signal.addEventListener('abort', onAbort, { once: true });
});

/** Poll the token endpoint until the owner approves (or it expires / is cancelled). Returns the refresh token. */
export async function pollDeviceToken(input: { clientId: string; deviceCode: string; interval: number; expiresIn: number; transport: HttpTransport; signal?: AbortSignal }): Promise<OneDriveTokens> {
  let wait = Math.max(1, input.interval);
  const deadline = Date.now() + Math.max(30, input.expiresIn) * 1000;
  for (;;) {
    await sleep(wait * 1000, input.signal);
    if (Date.now() > deadline) throw new OneDriveError(408, 'The sign-in expired — start Connect again');
    const res = await input.transport.send({
      method: 'POST', url: TOKEN_URL, headers: { 'content-type': 'application/x-www-form-urlencoded' },
      ...bodyOf(Buffer.from(form({ grant_type: 'urn:ietf:params:oauth:grant-type:device_code', client_id: input.clientId, device_code: input.deviceCode }))),
    });
    const j = await parseJson(res.body);
    if (res.status >= 200 && res.status < 300) {
      const refreshToken = typeof j.refresh_token === 'string' ? j.refresh_token : null;
      if (!refreshToken) throw new OneDriveError(502, 'Microsoft did not return a lasting sign-in — make sure the app allows public client flows');
      return { accessToken: typeof j.access_token === 'string' ? j.access_token : '', refreshToken, scope: typeof j.scope === 'string' ? j.scope : null };
    }
    const err = typeof j.error === 'string' ? j.error : '';
    if (err === 'authorization_pending') continue;
    if (err === 'slow_down') { wait += 5; continue; }
    throw new OneDriveError(401, err === 'expired_token' ? 'The sign-in expired — start Connect again' : 'The sign-in was not approved');
  }
}

interface Cached { token: string; expiresAt: number }
const accessCache = new Map<string, Cached>();
/** Forget cached access tokens (test hygiene; also drop one place's entry on removal). */
export function __clearOneDriveTokenCache(): void { accessCache.clear(); }

/** A valid access token for this place, refreshed from its stored refresh token and cached until it nears expiry. */
export async function onedriveAccessToken(creds: { refresh_token?: string; client_id?: string }, transport: HttpTransport): Promise<string> {
  const refresh = creds.refresh_token ?? '';
  const clientId = creds.client_id ?? '';
  if (!refresh || !clientId) throw new OneDriveError(502, 'This OneDrive place is missing its sign-in');
  const key = clientId + '\u0000' + refresh;
  const hit = accessCache.get(key);
  if (hit && hit.expiresAt > Date.now() + 60_000) return hit.token;
  const res = await transport.send({
    method: 'POST', url: TOKEN_URL, headers: { 'content-type': 'application/x-www-form-urlencoded' },
    ...bodyOf(Buffer.from(form({ grant_type: 'refresh_token', refresh_token: refresh, client_id: clientId, scope: ONEDRIVE_SCOPE }))),
  });
  const j = await parseJson(res.body);
  if (res.status < 200 || res.status >= 300) throw new OneDriveError(res.status === 400 || res.status === 401 ? 401 : 502, 'Microsoft would not refresh the sign-in — reconnect this place');
  const token = typeof j.access_token === 'string' ? j.access_token : '';
  if (!token) throw new OneDriveError(502, 'Microsoft returned no access token');
  const ttl = typeof j.expires_in === 'number' ? j.expires_in : 3600;
  accessCache.set(key, { token, expiresAt: Date.now() + ttl * 1000 });
  return token;
}

/** The signed-in account's email (or display name) for the "connected as" line. Best effort; never blocks a connect. */
export async function onedriveAccountEmail(accessToken: string, transport: HttpTransport): Promise<string | null> {
  const res = await transport.send({ method: 'GET', url: `${GRAPH}/me/drive?$select=owner`, headers: auth(accessToken) });
  if (res.status < 200 || res.status >= 300) { await drain(res.body); return null; }
  const j = await parseJson(res.body);
  const owner = j.owner as { user?: { email?: unknown; displayName?: unknown } } | undefined;
  const u = owner?.user;
  if (u && typeof u.email === 'string') return u.email;
  if (u && typeof u.displayName === 'string') return u.displayName;
  return null;
}

// --- content ops (all under the app folder this app owns) --------------------

/** Chunked upload-session upload of a local file into the app folder, replacing any same-named file. */
export async function onedriveUpload(segments: string[], localFile: string, token: string, transport: HttpTransport): Promise<void> {
  const size = fs.statSync(localFile).size;
  const init = await transport.send({
    method: 'POST', url: itemUrl(segments, '/createUploadSession'),
    headers: { ...auth(token), 'content-type': 'application/json' },
    ...bodyOf(Buffer.from(JSON.stringify({ item: { '@microsoft.graph.conflictBehavior': 'replace' } }))),
  });
  if (init.status < 200 || init.status >= 300) throw new OneDriveError(init.status === 401 ? 401 : 502, await errorMessage(init.body, 'OneDrive did not accept the backup'));
  const j = await parseJson(init.body);
  const uploadUrl = typeof j.uploadUrl === 'string' ? j.uploadUrl : '';
  if (!uploadUrl) throw new OneDriveError(502, 'OneDrive did not start the upload');
  for (let start = 0; start < size || (size === 0 && start === 0); start += CHUNK) {
    const end = Math.min(start + CHUNK, size);
    const len = end - start;
    const put = await transport.send({
      method: 'PUT', url: uploadUrl,
      headers: { 'content-type': 'application/octet-stream', 'content-range': `bytes ${start}-${Math.max(start, end - 1)}/${size}` },
      body: fs.createReadStream(localFile, { start, end: end - 1 }), contentLength: len,
    });
    const okStatus = put.status >= 200 && put.status < 300;
    await drain(put.body);
    if (!okStatus) throw new OneDriveError(put.status === 401 ? 401 : 502, 'OneDrive did not store the backup');
    if (size === 0) break;
  }
}

export async function onedriveDownload(segments: string[], localFile: string, token: string, transport: HttpTransport): Promise<void> {
  const res = await transport.send({ method: 'GET', url: itemUrl(segments, '/content'), headers: auth(token) });
  const { pipeline } = await import('node:stream/promises');
  if (res.status >= 300 && res.status < 400) {
    const loc = header(res, 'location');
    await drain(res.body);
    if (!loc) throw new OneDriveError(502, 'OneDrive could not return the backup');
    const dl = await transport.send({ method: 'GET', url: loc });
    if (dl.status < 200 || dl.status >= 300) { await drain(dl.body); throw new OneDriveError(dl.status === 404 ? 404 : 502, 'OneDrive could not return the backup'); }
    await pipeline(dl.body, fs.createWriteStream(localFile, { mode: 0o600 }));
    return;
  }
  if (res.status === 404) { await drain(res.body); throw new OneDriveError(404, 'The backup is not on OneDrive'); }
  if (res.status < 200 || res.status >= 300) { await drain(res.body); throw new OneDriveError(res.status === 401 ? 401 : 502, 'OneDrive could not return the backup'); }
  await pipeline(res.body, fs.createWriteStream(localFile, { mode: 0o600 }));
}

export async function onedriveList(dirSegments: string[], token: string, transport: HttpTransport): Promise<string[]> {
  const names: string[] = [];
  let url = itemUrl(dirSegments, '/children?$select=name&$top=200');
  for (;;) {
    const res = await transport.send({ method: 'GET', url, headers: auth(token) });
    if (res.status === 404) { await drain(res.body); return names; }
    if (res.status < 200 || res.status >= 300) { await drain(res.body); return names; }
    const j = await parseJson(res.body);
    for (const it of (Array.isArray(j.value) ? j.value : []) as Array<Record<string, unknown>>) if (it && typeof it.name === 'string') names.push(it.name);
    const next = typeof j['@odata.nextLink'] === 'string' ? j['@odata.nextLink'] : '';
    if (!next) break;
    url = next;
  }
  return names;
}

export async function onedriveDelete(segments: string[], token: string, transport: HttpTransport): Promise<void> {
  const res = await transport.send({ method: 'DELETE', url: itemUrl(segments, ''), headers: auth(token) });
  await drain(res.body);
  if (res.status === 404) return; // already gone
  if (res.status < 200 || res.status >= 300) throw new OneDriveError(502, 'OneDrive could not remove a backup');
}
