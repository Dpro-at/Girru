/**
 * Google Drive REST for the Drive backup destination (BACKUP-02 cloud phase), our
 * own code over the shared HTTP transport (net/http-client.ts) — no Google SDK, no
 * new packages. The owner's app asks for ONLY the `drive.file` scope, so Girru can
 * see and touch only the files it creates itself; it can read nothing else in the
 * account. Every path here is a folder the app made ("girru-offsite/<workspace>").
 *
 *  - Secret-less-ish OAuth: a Google "Desktop app" client has a client_id and a
 *    client_secret that is NOT confidential for an installed app, but the token
 *    endpoint still expects it. We exchange the loopback PKCE code for a refresh
 *    token, then swap the refresh token for a short-lived access token on demand
 *    (cached in memory until it nears expiry). Tokens are never written to disk
 *    here (the refresh token + app id + app secret live in the credential vault)
 *    and never logged.
 *  - Content ops: a resumable upload (files.create / update), download, list and
 *    delete — all scoped to the files this app created. The destination only ever
 *    holds the AES-256-GCM ciphertext the backup archive produced.
 *
 * Every call goes through the injected transport, so a test drives all of this with
 * in-memory fakes and no socket is opened.
 */
import fs from 'node:fs';
import { Readable } from 'node:stream';
import { readText, drain, type HttpTransport } from './http-client.js';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const FOLDER_MIME = 'application/vnd.google-apps.folder';

export class DriveError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export interface DriveTokens { accessToken: string; refreshToken: string | null; scope: string | null; expiresIn: number | null }

const form = (fields: Record<string, string>) => new URLSearchParams(fields).toString();
const bodyOf = (buf: Buffer) => ({ body: Readable.from(buf), contentLength: buf.length });
const auth = (token: string): Record<string, string> => ({ authorization: `Bearer ${token}` });
/** A value inside a Drive `q` search, single-quoted with inner quotes/backslashes escaped. */
const gq = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

async function parseJson(body: Readable): Promise<Record<string, unknown>> {
  const text = await readText(body, 1 << 20);
  try { return text ? (JSON.parse(text) as Record<string, unknown>) : {}; } catch { return {}; }
}
/** A short, safe message from a Google error body, never the raw token or query. */
async function errorMessage(body: Readable, fallback: string): Promise<string> {
  const j = await parseJson(body);
  const e = j.error;
  const m = e && typeof e === 'object' && typeof (e as { message?: unknown }).message === 'string'
    ? (e as { message: string }).message
    : (typeof j.error_description === 'string' ? j.error_description : '');
  return (m || '').slice(0, 160) || fallback;
}

// --- OAuth: exchange the loopback code, refresh the access token -------------

export async function exchangeDriveCode(input: { clientId: string; clientSecret: string; code: string; codeVerifier: string; redirectUri: string; transport: HttpTransport }): Promise<DriveTokens> {
  const res = await input.transport.send({
    method: 'POST', url: TOKEN_URL, headers: { 'content-type': 'application/x-www-form-urlencoded' },
    ...bodyOf(Buffer.from(form({ grant_type: 'authorization_code', code: input.code, code_verifier: input.codeVerifier, client_id: input.clientId, client_secret: input.clientSecret, redirect_uri: input.redirectUri }))),
  });
  const j = await parseJson(res.body);
  if (res.status < 200 || res.status >= 300) throw new DriveError(res.status === 400 || res.status === 401 ? 401 : 502, 'Google refused the sign-in');
  const refreshToken = typeof j.refresh_token === 'string' ? j.refresh_token : null;
  if (!refreshToken) throw new DriveError(502, 'Google did not return a lasting sign-in — make sure the app asks for offline access');
  return { accessToken: typeof j.access_token === 'string' ? j.access_token : '', refreshToken, scope: typeof j.scope === 'string' ? j.scope : null, expiresIn: typeof j.expires_in === 'number' ? j.expires_in : null };
}

interface Cached { token: string; expiresAt: number }
const accessCache = new Map<string, Cached>();
/** Forget cached access tokens (test hygiene; also drop one place's entry on removal). */
export function __clearDriveTokenCache(): void { accessCache.clear(); }

/** A valid access token for this place, refreshed from its stored refresh token and cached until it nears expiry. */
export async function driveAccessToken(creds: { refresh_token?: string; client_id?: string; client_secret?: string }, transport: HttpTransport): Promise<string> {
  const refresh = creds.refresh_token ?? '';
  const clientId = creds.client_id ?? '';
  const clientSecret = creds.client_secret ?? '';
  if (!refresh || !clientId) throw new DriveError(502, 'This Google Drive place is missing its sign-in');
  const key = clientId + '\u0000' + refresh;
  const hit = accessCache.get(key);
  if (hit && hit.expiresAt > Date.now() + 60_000) return hit.token;
  const res = await transport.send({
    method: 'POST', url: TOKEN_URL, headers: { 'content-type': 'application/x-www-form-urlencoded' },
    ...bodyOf(Buffer.from(form({ grant_type: 'refresh_token', refresh_token: refresh, client_id: clientId, ...(clientSecret ? { client_secret: clientSecret } : {}) }))),
  });
  const j = await parseJson(res.body);
  if (res.status < 200 || res.status >= 300) throw new DriveError(res.status === 400 || res.status === 401 ? 401 : 502, 'Google would not refresh the sign-in — reconnect this place');
  const token = typeof j.access_token === 'string' ? j.access_token : '';
  if (!token) throw new DriveError(502, 'Google returned no access token');
  const ttl = typeof j.expires_in === 'number' ? j.expires_in : 3600;
  accessCache.set(key, { token, expiresAt: Date.now() + ttl * 1000 });
  return token;
}

/** The signed-in account's email, for the "connected as" line. Best effort (drive.file allows about.get); never blocks a connect. */
export async function driveAccountEmail(accessToken: string, transport: HttpTransport): Promise<string | null> {
  const res = await transport.send({ method: 'GET', url: `${API}/about?fields=user(emailAddress)`, headers: auth(accessToken) });
  if (res.status < 200 || res.status >= 300) { await drain(res.body); return null; }
  const j = await parseJson(res.body);
  const u = j.user;
  return u && typeof u === 'object' && typeof (u as { emailAddress?: unknown }).emailAddress === 'string' ? (u as { emailAddress: string }).emailAddress : null;
}

// --- folders / files (all scoped to files this app created) ------------------

/** The one child (folder or non-folder) of `parentId` named `name`, or null. */
async function findChild(parentId: string, name: string, folder: boolean, token: string, transport: HttpTransport): Promise<string | null> {
  const clauses = [`name=${gq(name)}`, `${gq(parentId)} in parents`, 'trashed=false', folder ? `mimeType=${gq(FOLDER_MIME)}` : `mimeType!=${gq(FOLDER_MIME)}`];
  const url = `${API}/files?q=${encodeURIComponent(clauses.join(' and '))}&spaces=drive&fields=${encodeURIComponent('files(id,name)')}&pageSize=10`;
  const res = await transport.send({ method: 'GET', url, headers: auth(token) });
  if (res.status < 200 || res.status >= 300) throw new DriveError(res.status === 401 ? 401 : 502, await errorMessage(res.body, 'Google Drive could not be read'));
  const j = await parseJson(res.body);
  const files = (Array.isArray(j.files) ? j.files : []) as Array<Record<string, unknown>>;
  const pick = files.find((f) => f && f.name === name) ?? files[0];
  return pick && typeof pick.id === 'string' ? pick.id : null;
}

async function createFolder(parentId: string, name: string, token: string, transport: HttpTransport): Promise<string> {
  const meta = JSON.stringify({ name, mimeType: FOLDER_MIME, parents: [parentId] });
  const res = await transport.send({ method: 'POST', url: `${API}/files?fields=id`, headers: { ...auth(token), 'content-type': 'application/json' }, ...bodyOf(Buffer.from(meta)) });
  if (res.status < 200 || res.status >= 300) throw new DriveError(res.status === 401 ? 401 : 502, await errorMessage(res.body, 'Google Drive could not make its folder'));
  const j = await parseJson(res.body);
  if (typeof j.id !== 'string') throw new DriveError(502, 'Google Drive could not make its folder');
  return j.id;
}

/** Find (or, with create, make) the nested folder path from My Drive root; returns the leaf folder id. */
export async function driveResolveDir(segments: string[], token: string, transport: HttpTransport, create: boolean): Promise<string> {
  let parent = 'root';
  for (const seg of segments) {
    let id = await findChild(parent, seg, true, token, transport);
    if (!id) { if (!create) throw new DriveError(404, 'The backup folder is not on Drive'); id = await createFolder(parent, seg, token, transport); }
    parent = id;
  }
  return parent;
}

export async function driveFindFile(parentId: string, name: string, token: string, transport: HttpTransport): Promise<string | null> {
  return findChild(parentId, name, false, token, transport);
}

/** Resumable upload of a local file into the app folder, overwriting any same-named file. */
export async function driveUpload(parentId: string, name: string, localFile: string, token: string, transport: HttpTransport): Promise<void> {
  const size = fs.statSync(localFile).size;
  const existing = await driveFindFile(parentId, name, token, transport);
  const metadata = existing ? JSON.stringify({ name }) : JSON.stringify({ name, parents: [parentId] });
  const initUrl = existing ? `${UPLOAD}/${existing}?uploadType=resumable` : `${UPLOAD}?uploadType=resumable`;
  const init = await transport.send({
    method: existing ? 'PATCH' : 'POST', url: initUrl,
    headers: { ...auth(token), 'content-type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': 'application/octet-stream', 'X-Upload-Content-Length': String(size) },
    ...bodyOf(Buffer.from(metadata)),
  });
  if (init.status < 200 || init.status >= 300) throw new DriveError(init.status === 401 ? 401 : 502, await errorMessage(init.body, 'Google Drive did not accept the backup'));
  const loc = init.headers['location'];
  const session = Array.isArray(loc) ? loc[0] : loc;
  await drain(init.body);
  if (!session) throw new DriveError(502, 'Google Drive did not start the upload');
  const put = await transport.send({ method: 'PUT', url: session, headers: { 'content-type': 'application/octet-stream' }, body: fs.createReadStream(localFile), contentLength: size });
  if (put.status < 200 || put.status >= 300) throw new DriveError(put.status === 401 ? 401 : 502, await errorMessage(put.body, 'Google Drive did not store the backup'));
  await drain(put.body);
}

export async function driveDownload(parentId: string, name: string, localFile: string, token: string, transport: HttpTransport): Promise<void> {
  const id = await driveFindFile(parentId, name, token, transport);
  if (!id) throw new DriveError(404, 'The backup is not on Drive');
  const res = await transport.send({ method: 'GET', url: `${API}/files/${id}?alt=media`, headers: auth(token) });
  if (res.status === 404) { await drain(res.body); throw new DriveError(404, 'The backup is not on Drive'); }
  if (res.status < 200 || res.status >= 300) throw new DriveError(res.status === 401 ? 401 : 502, await errorMessage(res.body, 'Google Drive could not return the backup'));
  const { pipeline } = await import('node:stream/promises');
  await pipeline(res.body, fs.createWriteStream(localFile, { mode: 0o600 }));
}

export async function driveList(parentId: string, token: string, transport: HttpTransport): Promise<string[]> {
  const names: string[] = [];
  let pageToken = '';
  for (;;) {
    const clauses = [`${gq(parentId)} in parents`, 'trashed=false', `mimeType!=${gq(FOLDER_MIME)}`];
    let url = `${API}/files?q=${encodeURIComponent(clauses.join(' and '))}&spaces=drive&fields=${encodeURIComponent('nextPageToken,files(name)')}&pageSize=1000`;
    if (pageToken) url += `&pageToken=${encodeURIComponent(pageToken)}`;
    const res = await transport.send({ method: 'GET', url, headers: auth(token) });
    if (res.status < 200 || res.status >= 300) { await drain(res.body); return names; }
    const j = await parseJson(res.body);
    for (const f of (Array.isArray(j.files) ? j.files : []) as Array<Record<string, unknown>>) if (f && typeof f.name === 'string') names.push(f.name);
    pageToken = typeof j.nextPageToken === 'string' ? j.nextPageToken : '';
    if (!pageToken) break;
  }
  return names;
}

export async function driveDelete(parentId: string, name: string, token: string, transport: HttpTransport): Promise<void> {
  const id = await driveFindFile(parentId, name, token, transport);
  if (!id) return; // already gone
  const res = await transport.send({ method: 'DELETE', url: `${API}/files/${id}`, headers: auth(token) });
  await drain(res.body);
  if (res.status === 404) return;
  if (res.status < 200 || res.status >= 300) throw new DriveError(502, 'Google Drive could not remove a backup');
}
