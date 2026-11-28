/**
 * Dropbox REST for the Dropbox backup destination (BACKUP-02 cloud phase), our own
 * code over the shared HTTP transport (net/http-client.ts) — no Dropbox SDK, no new
 * packages. The owner's app is a scoped "App folder" app, so every path here is
 * relative to that app folder and Girru can touch nothing else in the account.
 *
 *  - Secret-less OAuth: exchange the loopback code (PKCE) for a refresh token, and
 *    later swap the refresh token for a short-lived access token on demand. The
 *    access token is cached in memory until just before it expires; tokens are
 *    never written to disk here (the refresh token lives in the credential vault)
 *    and never logged.
 *  - Content ops: upload (single shot, or a chunked upload session for a large
 *    archive), download (streamed to a local file), list, delete. The destination
 *    only ever holds the AES-256-GCM ciphertext the backup archive produced.
 *
 * Every call goes through the injected transport, so a test drives all of this with
 * in-memory fakes and no socket is opened.
 */
import fs from 'node:fs';
import { Readable } from 'node:stream';
import { readText, drain, type HttpTransport } from './http-client.js';

const TOKEN_URL = 'https://api.dropboxapi.com/oauth2/token';
const RPC = 'https://api.dropboxapi.com/2';
const CONTENT = 'https://content.dropboxapi.com/2';
/** Dropbox single-shot upload tops out at 150 MB; above this we use an upload session. */
const SINGLE_MAX = 140 * 1024 * 1024;
const CHUNK = 8 * 1024 * 1024;

export class DropboxError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export interface DropboxTokens { accessToken: string; refreshToken: string | null; scope: string | null; expiresIn: number | null }

const form = (fields: Record<string, string>) => new URLSearchParams(fields).toString();
/** JSON for a Dropbox-API-Arg header: only ASCII may travel in an HTTP header, so escape the rest. */
const apiArg = (o: unknown) => JSON.stringify(o).replace(/[\u007f-￿]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
const bodyOf = (buf: Buffer) => ({ body: Readable.from(buf), contentLength: buf.length });

async function parseJson(body: Readable): Promise<Record<string, unknown>> {
  const text = await readText(body, 1 << 20);
  try { return text ? (JSON.parse(text) as Record<string, unknown>) : {}; } catch { return {}; }
}
/** A short, safe message from a Dropbox error body (its `error_summary`), never the raw token or arg. */
async function errorMessage(body: Readable, fallback: string): Promise<string> {
  const j = await parseJson(body);
  const s = typeof j.error_summary === 'string' ? j.error_summary : '';
  return (s ? s.replace(/[.\/].*$/, '') : '') || fallback;
}

// --- OAuth: exchange the loopback code, refresh the access token -------------

export async function exchangeDropboxCode(input: { clientId: string; code: string; codeVerifier: string; redirectUri: string; transport: HttpTransport }): Promise<DropboxTokens> {
  const res = await input.transport.send({
    method: 'POST', url: TOKEN_URL, headers: { 'content-type': 'application/x-www-form-urlencoded' },
    ...bodyOf(Buffer.from(form({ grant_type: 'authorization_code', code: input.code, code_verifier: input.codeVerifier, client_id: input.clientId, redirect_uri: input.redirectUri }))),
  });
  const j = await parseJson(res.body);
  if (res.status < 200 || res.status >= 300) throw new DropboxError(res.status === 400 || res.status === 401 ? 401 : 502, 'Dropbox refused the sign-in');
  const refreshToken = typeof j.refresh_token === 'string' ? j.refresh_token : null;
  if (!refreshToken) throw new DropboxError(502, 'Dropbox did not return a lasting sign-in — make sure the app asks for offline access');
  return { accessToken: typeof j.access_token === 'string' ? j.access_token : '', refreshToken, scope: typeof j.scope === 'string' ? j.scope : null, expiresIn: typeof j.expires_in === 'number' ? j.expires_in : null };
}

interface Cached { token: string; expiresAt: number }
const accessCache = new Map<string, Cached>();
/** Forget cached access tokens (test hygiene; also drop one place's entry on removal). */
export function __clearDropboxTokenCache(): void { accessCache.clear(); }

/** A valid access token for this place, refreshed from its stored refresh token and cached until it nears expiry. */
export async function dropboxAccessToken(creds: { refresh_token?: string; client_id?: string }, transport: HttpTransport): Promise<string> {
  const refresh = creds.refresh_token ?? '';
  const clientId = creds.client_id ?? '';
  if (!refresh || !clientId) throw new DropboxError(502, 'This Dropbox place is missing its sign-in');
  const key = clientId + '\u0000' + refresh;
  const hit = accessCache.get(key);
  if (hit && hit.expiresAt > Date.now() + 60_000) return hit.token;
  const res = await transport.send({
    method: 'POST', url: TOKEN_URL, headers: { 'content-type': 'application/x-www-form-urlencoded' },
    ...bodyOf(Buffer.from(form({ grant_type: 'refresh_token', refresh_token: refresh, client_id: clientId }))),
  });
  const j = await parseJson(res.body);
  if (res.status < 200 || res.status >= 300) throw new DropboxError(res.status === 400 || res.status === 401 ? 401 : 502, 'Dropbox would not refresh the sign-in — reconnect this place');
  const token = typeof j.access_token === 'string' ? j.access_token : '';
  if (!token) throw new DropboxError(502, 'Dropbox returned no access token');
  const ttl = typeof j.expires_in === 'number' ? j.expires_in : 14_400;
  accessCache.set(key, { token, expiresAt: Date.now() + ttl * 1000 });
  return token;
}

/** The signed-in account's email, for the "connected as" line. Best effort; never blocks a connect. */
export async function dropboxAccountEmail(accessToken: string, transport: HttpTransport): Promise<string | null> {
  const res = await transport.send({ method: 'POST', url: `${RPC}/users/get_current_account`, headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' }, ...bodyOf(Buffer.from('null')) });
  if (res.status < 200 || res.status >= 300) { await drain(res.body); return null; }
  const j = await parseJson(res.body);
  return typeof j.email === 'string' ? j.email : null;
}

// --- content: upload / download / list / delete ------------------------------

function contentHeaders(accessToken: string, arg: unknown): Record<string, string> {
  return { authorization: `Bearer ${accessToken}`, 'Dropbox-API-Arg': apiArg(arg), 'content-type': 'application/octet-stream' };
}
async function rpc(path: string, accessToken: string, arg: unknown, transport: HttpTransport) {
  const buf = Buffer.from(JSON.stringify(arg));
  return transport.send({ method: 'POST', url: `${RPC}${path}`, headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' }, ...bodyOf(buf) });
}

export async function dropboxUpload(remotePath: string, localFile: string, accessToken: string, transport: HttpTransport): Promise<void> {
  const size = fs.statSync(localFile).size;
  if (size <= SINGLE_MAX) {
    const res = await transport.send({ method: 'POST', url: `${CONTENT}/files/upload`, headers: contentHeaders(accessToken, { path: remotePath, mode: 'overwrite', mute: true }), body: fs.createReadStream(localFile), contentLength: size });
    if (res.status < 200 || res.status >= 300) throw new DropboxError(res.status === 401 ? 401 : 502, await errorMessage(res.body, 'Dropbox did not accept the backup'));
    await drain(res.body);
    return;
  }
  await uploadSession(remotePath, localFile, size, accessToken, transport);
}

/** A chunked upload session for an archive larger than the single-shot limit. */
async function uploadSession(remotePath: string, localFile: string, size: number, accessToken: string, transport: HttpTransport): Promise<void> {
  const fd = fs.openSync(localFile, 'r');
  try {
    let offset = 0;
    const first = readChunk(fd, offset, Math.min(CHUNK, size));
    const startRes = await transport.send({ method: 'POST', url: `${CONTENT}/files/upload_session/start`, headers: contentHeaders(accessToken, { close: false }), ...bodyOf(first) });
    if (startRes.status < 200 || startRes.status >= 300) throw new DropboxError(502, await errorMessage(startRes.body, 'Dropbox did not start the upload'));
    const sessionId = String((await parseJson(startRes.body)).session_id ?? '');
    if (!sessionId) throw new DropboxError(502, 'Dropbox did not start the upload');
    offset += first.length;
    while (size - offset > CHUNK) {
      const chunk = readChunk(fd, offset, CHUNK);
      const res = await transport.send({ method: 'POST', url: `${CONTENT}/files/upload_session/append_v2`, headers: contentHeaders(accessToken, { cursor: { session_id: sessionId, offset }, close: false }), ...bodyOf(chunk) });
      if (res.status < 200 || res.status >= 300) throw new DropboxError(502, await errorMessage(res.body, 'Dropbox dropped the upload partway'));
      await drain(res.body);
      offset += chunk.length;
    }
    const last = readChunk(fd, offset, size - offset);
    const finishRes = await transport.send({ method: 'POST', url: `${CONTENT}/files/upload_session/finish`, headers: contentHeaders(accessToken, { cursor: { session_id: sessionId, offset }, commit: { path: remotePath, mode: 'overwrite', mute: true } }), ...bodyOf(last) });
    if (finishRes.status < 200 || finishRes.status >= 300) throw new DropboxError(502, await errorMessage(finishRes.body, 'Dropbox could not finish the upload'));
    await drain(finishRes.body);
  } finally { fs.closeSync(fd); }
}
function readChunk(fd: number, offset: number, length: number): Buffer {
  const buf = Buffer.allocUnsafe(length);
  let read = 0;
  while (read < length) { const n = fs.readSync(fd, buf, read, length - read, offset + read); if (n === 0) break; read += n; }
  return read === length ? buf : buf.subarray(0, read);
}

export async function dropboxDownload(remotePath: string, localFile: string, accessToken: string, transport: HttpTransport): Promise<void> {
  const res = await transport.send({ method: 'POST', url: `${CONTENT}/files/download`, headers: { authorization: `Bearer ${accessToken}`, 'Dropbox-API-Arg': apiArg({ path: remotePath }) } });
  if (res.status === 409) { await drain(res.body); throw new DropboxError(404, 'The backup is not on Dropbox'); }
  if (res.status < 200 || res.status >= 300) throw new DropboxError(res.status === 401 ? 401 : 502, await errorMessage(res.body, 'Dropbox could not return the backup'));
  const { pipeline } = await import('node:stream/promises');
  await pipeline(res.body, fs.createWriteStream(localFile, { mode: 0o600 }));
}

export async function dropboxList(remoteDir: string, accessToken: string, transport: HttpTransport): Promise<string[]> {
  const names: string[] = [];
  let res = await rpc('/files/list_folder', accessToken, { path: remoteDir, recursive: false, limit: 2000 }, transport);
  if (res.status === 409) { await drain(res.body); return []; } // folder not there yet
  if (res.status < 200 || res.status >= 300) { await drain(res.body); return []; }
  for (;;) {
    const j = await parseJson(res.body);
    for (const e of (Array.isArray(j.entries) ? j.entries : []) as Array<Record<string, unknown>>) {
      if (e['.tag'] === 'file' && typeof e.name === 'string') names.push(e.name);
    }
    if (j.has_more !== true || typeof j.cursor !== 'string') break;
    res = await rpc('/files/list_folder/continue', accessToken, { cursor: j.cursor }, transport);
    if (res.status < 200 || res.status >= 300) { await drain(res.body); break; }
  }
  return names;
}

export async function dropboxDelete(remotePath: string, accessToken: string, transport: HttpTransport): Promise<void> {
  const res = await rpc('/files/delete_v2', accessToken, { path: remotePath }, transport);
  await drain(res.body);
  if (res.status === 409) return; // already gone
  if (res.status < 200 || res.status >= 300) throw new DropboxError(502, 'Dropbox could not remove a backup');
}
