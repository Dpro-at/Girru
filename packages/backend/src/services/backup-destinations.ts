/**
 * Off-site backup destinations (BACKUP-02, slices 3–4). The owner names one or
 * more places their encrypted backups are copied to — an external drive or a
 * NAS folder, an SFTP server, a WebDAV share, or S3-compatible object storage.
 * The cloud providers (Drive / Dropbox / OneDrive) slot into the same adapter
 * shape later, once the Girru Connect sign-in broker exists. Every destination
 * receives only the encrypted blob from backup-archive.ts, so the place never
 * sees the owner's data, keys, or any secret in clear (D2, D6: the local folder
 * stays the always-on baseline; these are extra copies).
 *
 *  - The list of places (labels + non-secret settings) lives in app_settings;
 *    any secret a place needs (an SFTP password or key, a WebDAV password, an
 *    S3 secret key) goes in the existing credential vault, referenced by id —
 *    never written into the destinations list or returned to the page.
 *  - A push encrypts the chosen backup once, uploads the blob + its sidecar,
 *    then reads the blob back and checks its hash (remote verify): proof the
 *    place kept the exact ciphertext. Per-place status (last ok, last error,
 *    last verify) is kept in a small state file.
 *  - Retention on the place mirrors the local backups: a blob whose backup no
 *    longer exists locally is removed from the place too.
 *
 * The network transports (HTTP for WebDAV/S3, SFTP over ssh2) live behind one
 * seam, so a test swaps in in-memory fakes and no socket is ever opened.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { createHash, randomBytes } from 'node:crypto';
import { v4 as uuidv4 } from 'uuid';
import { pipeline } from 'node:stream/promises';
import { dataRoot, realish } from '../config/data-root.js';
import { BackupError, backupStatus, getBackup, workspaceName, workspaceBackupsDir, adoptBroughtBackup } from './backups.js';
import { encryptBackupArchive, decryptBackupArchive, readArchiveMeta } from './backup-archive.js';
import { thisComputerLabel } from '../accounts/this-computer.js';
import { getCredentialVault } from '../encryption/credential-vault.js';
import { nodeHttpTransport, readText, drain, type HttpTransport } from './net/http-client.js';
import { ssh2SftpTransport, type SftpTransport } from './net/sftp-client.js';
import { localFolder, sftpFolder, type OnlineFolder } from './online/folder.js';
import { makeGirruUser, serverPower, type ServerPower } from './online/server-user.js';
import { signS3, encodePath, rfc3986, EMPTY_SHA256, UNSIGNED_PAYLOAD } from './net/s3-sigv4.js';
import { dropboxAccessToken, dropboxUpload, dropboxDownload, dropboxList, dropboxDelete, __clearDropboxTokenCache } from './net/dropbox-client.js';
import { driveAccessToken, driveResolveDir, driveUpload, driveDownload, driveList, driveDelete, __clearDriveTokenCache } from './net/drive-client.js';
import { onedriveAccessToken, onedriveUpload, onedriveDownload, onedriveList, onedriveDelete, __clearOneDriveTokenCache } from './net/onedrive-client.js';

export type DestinationType = 'folder' | 'sftp' | 'webdav' | 's3' | 'gdrive' | 'dropbox' | 'onedrive';
/** Self-hosted types the owner can add today; others are shown as "coming" and never faked. */
export const AVAILABLE_TYPES: readonly DestinationType[] = ['folder', 'sftp', 'webdav', 's3'];
/** Direct places still to build (none left). */
export const COMING_TYPES: readonly DestinationType[] = [];
/** Cloud places the owner can connect today (bring-your-own-credentials, secret-less OAuth; the token lives only on the computer). */
export const CLOUD_AVAILABLE_TYPES: readonly DestinationType[] = ['dropbox', 'gdrive', 'onedrive'];
/** Cloud places still to build (none left). */
export const CLOUD_TYPES: readonly DestinationType[] = [];
const ALL_TYPES: readonly DestinationType[] = ['folder', 'sftp', 'webdav', 's3', 'gdrive', 'dropbox', 'onedrive'];

export interface DestinationStatus {
  lastPushAt: string | null;
  lastOkAt: string | null;
  lastError: string | null;
  lastErrorAt: string | null;
  lastVerifiedAt: string | null;
  backups: number;
}
export interface Destination {
  id: string;
  type: DestinationType;
  label: string;
  /** Non-secret settings only (a folder path, an S3 bucket/region). Secrets live in the vault. */
  config: Record<string, string>;
  credentialId: string | null;
  enabled: boolean;
  createdAt: string;
  /** SYNC-BACKUP-01: this place also syncs the whole workspace between the owner's computers (at most one place). */
  sync?: boolean;
}
export interface DestinationView extends Destination { status: DestinationStatus }

const DEST_KEY = 'backups.destinations';
const STATE_FILE = 'backup-destinations-state.json';
const APP_SETTINGS_SQL = 'CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL)';
const ID_RE = /^[0-9a-f-]{36}$/i;
const REMOTE_DIR = 'girru-offsite';
/** SYNC-BACKUP-01: the one folder every computer of the owner reads and writes on a sync place. */
export const SYNC_DIR = 'girru-sync';
/** A backup blob or its sidecar; the only names a place ever holds (plus a throwaway probe). */
const NAME_RE = /^[0-9]{8}-[0-9]{6}-[a-z-]+\.gbk(\.meta\.json)?$/;
/** SB3a: the one other name a sync place holds: which computer is working now. */
export const ACTIVE_FILE = 'girru-active.json';
function assertName(name: string): string {
  if (!NAME_RE.test(name) && !name.startsWith('.probe-') && name !== ACTIVE_FILE) throw new BackupError(400, 'invalid_name', 'Bad backup name');
  return name;
}

// --- the network transports, behind one swappable seam -----------------------

interface RemoteTransports { http: HttpTransport; sftp: SftpTransport }
let TRANSPORTS: RemoteTransports = { http: nodeHttpTransport, sftp: ssh2SftpTransport };
/** Test seam: replace the real network transports with in-memory fakes. Not used in production. */
export function __setRemoteTransports(t: Partial<RemoteTransports>): void { TRANSPORTS = { ...TRANSPORTS, ...t }; }

const emptyStatus = (): DestinationStatus => ({ lastPushAt: null, lastOkAt: null, lastError: null, lastErrorAt: null, lastVerifiedAt: null, backups: 0 });
const readJson = <T>(file: string): T | null => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) as T; } catch { return null; } };
function writePrivate(file: string, data: unknown) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, file);
}
const inside = (child: string, parent: string) => { const r = path.relative(parent, child); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };

// --- the credential vault (secrets a remote place needs) ---------------------

async function vault() { const v = getCredentialVault(); if (!v.rows) await v.initialize(); return v; }
async function storeSecret(ownerId: string, destId: string, secret: Record<string, string>): Promise<string> {
  const v = await vault();
  const cred = await v.store({ name: `backup-destination:${destId}`, type: 'secret', data: secret, service: 'backup-destination', ownerId: ownerId || 'girru-backups', ownerType: ownerId ? 'user' : 'system' });
  return cred.id;
}
/**
 * Keep a cloud place's OAuth sign-in (a refresh token + the owner's own app id) in
 * the vault and hand back only its id, so the Connect flow (cloud-connect.ts) never
 * puts a token in a response. The id becomes the destination's credentialId when the
 * owner adds the place; until then it is an unattached connection the owner can use.
 */
export async function storeCloudConnection(ownerId: string, provider: string, token: { refresh_token: string; client_id: string; scope: string; client_secret?: string }): Promise<string> {
  if (!token.refresh_token || !token.client_id) throw new BackupError(502, 'no_token', 'The sign-in could not be saved');
  const v = await vault();
  const data: Record<string, string> = { refresh_token: token.refresh_token, client_id: token.client_id, scope: token.scope };
  if (token.client_secret) data.client_secret = token.client_secret; // some providers (Google Desktop app) need a non-confidential secret to refresh
  const cred = await v.store({ name: `backup-connection:${provider}:${uuidv4()}`, type: 'oauth_token', data, service: 'backup-destination', ownerId: ownerId || 'girru-backups', ownerType: ownerId ? 'user' : 'system' });
  return cred.id;
}
async function credsFor(dest: Destination): Promise<Record<string, string>> {
  if (!dest.credentialId) return {};
  try { const got = await (await vault()).retrieve(dest.credentialId); return (got?.data ?? {}) as Record<string, string>; }
  catch { throw new BackupError(502, 'no_credentials', 'This place’s sign-in could not be read'); }
}
async function forgetSecret(credentialId: string | null) {
  if (!credentialId) return;
  try { await (await vault()).delete(credentialId); } catch { /* best effort */ }
}

// --- the list of places (app_settings) ---------------------------------------

async function loadDestinations(): Promise<Destination[]> {
  const { q } = await import('../repositories/sql-steps.js');
  const row = await q.one<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', DEST_KEY).catch(() => null);
  const list = row ? readJsonString(row.value) : [];
  return list.filter(isDestination);
}
function readJsonString(s: string): unknown[] { try { const v = JSON.parse(s); return Array.isArray(v) ? v : []; } catch { return []; } }
function isDestination(d: unknown): d is Destination {
  const o = d as Partial<Destination> | null;
  return !!o && typeof o.id === 'string' && typeof o.type === 'string' && ALL_TYPES.includes(o.type as DestinationType)
    && typeof o.label === 'string' && typeof o.config === 'object' && o.config !== null && typeof o.createdAt === 'string';
}
async function saveDestinations(list: Destination[]): Promise<void> {
  const { q } = await import('../repositories/sql-steps.js');
  await q.run(APP_SETTINGS_SQL);
  await q.run('INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at', DEST_KEY, JSON.stringify(list), Date.now());
}

// --- per-place status (state file) -------------------------------------------

const stateFile = () => path.join(dataRoot(), STATE_FILE);
/** The state map has no prototype, so no id (such as "__proto__") can reach shared object behaviour. */
const readState = (): Record<string, DestinationStatus> => Object.assign(Object.create(null) as Record<string, DestinationStatus>, readJson<Record<string, DestinationStatus>>(stateFile()) ?? {});
/** Only ids shaped like the ones Girru makes are used as keys. */
const SAFE_ID = /^[A-Za-z0-9_-]{1,80}$/;
function patchStatus(id: string, p: Partial<DestinationStatus>) {
  if (!SAFE_ID.test(id)) return;
  try { const s = readState(); const prev = Object.hasOwn(s, id) ? s[id] : undefined; s[id] = { ...emptyStatus(), ...prev, ...p }; writePrivate(stateFile(), s); } catch { /* the copy itself matters more */ }
}
const statusOf = (id: string): DestinationStatus => { const s = readState(); return SAFE_ID.test(id) && Object.hasOwn(s, id) ? s[id] : emptyStatus(); };

// --- adapters ----------------------------------------------------------------

/** One place Girru can copy an encrypted blob to and read it back for verification. */
interface Adapter {
  readonly type: DestinationType;
  /** Make the place ready (create the base folder, prove it is writable). */
  ensure(dest: Destination): Promise<void>;
  put(dest: Destination, name: string, localFile: string): Promise<void>;
  get(dest: Destination, name: string, localFile: string): Promise<void>;
  list(dest: Destination): Promise<string[]>;
  remove(dest: Destination, name: string): Promise<void>;
}

/** Create a file that must not already exist and must not be a symlink, and write `write` through it. */
const O_SAFE = fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | (fs.constants.O_NOFOLLOW ?? 0);
async function writeNew(file: string, write: (fd: number) => Promise<void> | void): Promise<void> {
  const fd = fs.openSync(file, O_SAFE, 0o600);
  try { await write(fd); } finally { fs.closeSync(fd); }
}

/** A folder on this computer, an external drive or a mounted NAS share. */
const folderAdapter: Adapter = {
  type: 'folder',
  async ensure(dest) {
    const base = folderBase(dest);
    fs.mkdirSync(base, { recursive: true, mode: 0o700 });
    assertRealBase(dest, base);
    // Prove it is writable with a throwaway probe that can neither clobber nor follow a planted link.
    const probe = path.join(base, `.probe-${randomBytes(8).toString('hex')}`);
    try { await writeNew(probe, (fd) => { fs.writeSync(fd, 'ok'); }); } finally { fs.rmSync(probe, { force: true }); }
  },
  async put(dest, name, localFile) {
    const target = folderTarget(dest, name);
    fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
    const tmp = `${target}.uploading-${randomBytes(8).toString('hex')}`;
    try {
      await writeNew(tmp, (fd) => pipeline(fs.createReadStream(localFile), fs.createWriteStream(tmp, { fd, autoClose: false })));
      fs.renameSync(tmp, target); // rename does not follow the final component: a link at `target` is replaced, not written through
    } catch (err) { fs.rmSync(tmp, { force: true }); throw err; }
  },
  async get(dest, name, localFile) {
    // O_NOFOLLOW: a link planted at the stored name is refused rather than read through.
    const src = folderTarget(dest, name);
    const fd = fs.openSync(src, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
    try { await pipeline(fs.createReadStream(src, { fd, autoClose: false }), fs.createWriteStream(localFile, { mode: 0o600 })); } finally { fs.closeSync(fd); }
  },
  async list(dest) { try { return fs.readdirSync(folderBase(dest)); } catch { return []; } },
  async remove(dest, name) { fs.rmSync(folderTarget(dest, name), { force: true }); },
};

/** The place's backup folder must be a real directory under the chosen folder, never reached through a symlink. */
function assertRealBase(dest: Destination, base: string): void {
  const folder = dest.config.folder;
  try {
    const expected = path.join(fs.realpathSync(folder), REMOTE_DIR, placeFolder(dest));
    if (fs.realpathSync(base) !== expected) throw new BackupError(400, 'invalid_destination', 'The backup folder on the place is not where it should be');
  } catch (err) {
    if (err instanceof BackupError) throw err;
    throw new BackupError(400, 'invalid_destination', 'The backup folder on the place could not be opened');
  }
}

/** The folder a place writes into: <chosen folder>/girru-offsite/<workspace> (or …/girru-sync on the sync place). One workspace never mixes with another. */
function folderBase(dest: Destination): string {
  const folder = dest.config.folder;
  if (!folder) throw new BackupError(400, 'invalid_destination', 'This place has no folder');
  return path.join(folder, REMOTE_DIR, placeFolder(dest));
}
function folderTarget(dest: Destination, name: string): string {
  assertName(name);
  const base = folderBase(dest);
  const target = path.join(base, name);
  if (!inside(target, base)) throw new BackupError(400, 'invalid_name', 'Bad backup name');
  return target;
}

// --- remote helpers (shared by the HTTP and SFTP adapters) -------------------

/** The path segments every remote place nests its blobs under. */
const remoteParts = (dest: Destination): string[] => [REMOTE_DIR, placeFolder(dest)];
/** This computer's own folder, or the shared sync folder when the place syncs (SYNC-BACKUP-01). */
function placeFolder(dest: Destination): string { return dest.sync ? SYNC_DIR : workspaceName(); }

/** Prove a remote place is writable: put a throwaway probe and remove it. */
async function remoteProbe(adapter: Adapter, dest: Destination): Promise<void> {
  const name = `.probe-${randomBytes(8).toString('hex')}`;
  const tmp = path.join(os.tmpdir(), `girru-probe-${randomBytes(6).toString('hex')}`);
  fs.writeFileSync(tmp, 'ok', { mode: 0o600 });
  try { await adapter.put(dest, name, tmp); await adapter.remove(dest, name); } finally { fs.rmSync(tmp, { force: true }); }
}
async function saveStreamTo(body: Readable, localFile: string): Promise<void> {
  await pipeline(body, fs.createWriteStream(localFile, { mode: 0o600 }));
}

// --- WebDAV adapter (our own HTTP, https enforced off loopback) --------------

function webdavAuth(dest: Destination, creds: Record<string, string>): Record<string, string> {
  const user = dest.config.username ?? '';
  const pass = creds.password ?? '';
  return user || pass ? { authorization: 'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64') } : {};
}
const trimSlash = (s: string) => s.replace(/\/+$/, '');
function webdavBaseUrl(dest: Destination): string {
  let u = trimSlash(dest.config.url);
  for (const s of remoteParts(dest)) u += '/' + encodeURIComponent(s);
  return u;
}
function webdavObjUrl(dest: Destination, name: string): string { return webdavBaseUrl(dest) + '/' + encodeURIComponent(assertName(name)); }
async function webdavSend(dest: Destination, method: string, url: string, opts: { bodyFile?: string; bodyText?: string; headers?: Record<string, string> } = {}) {
  const creds = await credsFor(dest);
  const headers = { ...webdavAuth(dest, creds), ...(opts.headers ?? {}) };
  let body: Readable | undefined; let contentLength: number | undefined;
  if (opts.bodyFile) { body = fs.createReadStream(opts.bodyFile); contentLength = fs.statSync(opts.bodyFile).size; }
  else if (opts.bodyText != null) { body = Readable.from(Buffer.from(opts.bodyText)); contentLength = Buffer.byteLength(opts.bodyText); }
  return TRANSPORTS.http.send({ method, url, headers, body, contentLength });
}
const ok2xx = (s: number) => s >= 200 && s < 300;

const webdavAdapter: Adapter = {
  type: 'webdav',
  async ensure(dest) {
    // Create girru-offsite and the workspace collection, parents first.
    let u = trimSlash(dest.config.url);
    for (const s of remoteParts(dest)) {
      u += '/' + encodeURIComponent(s);
      const res = await webdavSend(dest, 'MKCOL', u);
      await drain(res.body);
      if (!ok2xx(res.status) && res.status !== 405 && res.status !== 301) {
        throw new BackupError(res.status === 401 ? 401 : 502, 'place_error', `The WebDAV place refused to make its folder (${res.status})`);
      }
    }
    await remoteProbe(webdavAdapter, dest);
  },
  async put(dest, name, localFile) {
    const res = await webdavSend(dest, 'PUT', webdavObjUrl(dest, name), { bodyFile: localFile });
    await drain(res.body);
    if (!ok2xx(res.status)) throw new BackupError(502, 'place_error', `The WebDAV place did not accept the backup (${res.status})`);
  },
  async get(dest, name, localFile) {
    const res = await webdavSend(dest, 'GET', webdavObjUrl(dest, name));
    if (res.status === 404) { await drain(res.body); throw new BackupError(404, 'not_on_place', 'The backup is not on the place'); }
    if (!ok2xx(res.status)) { await drain(res.body); throw new BackupError(502, 'place_error', `The WebDAV place could not return the backup (${res.status})`); }
    await saveStreamTo(res.body, localFile);
  },
  async list(dest) {
    const res = await webdavSend(dest, 'PROPFIND', webdavBaseUrl(dest) + '/', { bodyText: '<?xml version="1.0"?><propfind xmlns="DAV:"><prop><resourcetype/></prop></propfind>', headers: { depth: '1', 'content-type': 'application/xml' } });
    if (!ok2xx(res.status)) { await drain(res.body); return []; }
    const xml = await readText(res.body, 1 << 20);
    const hrefs = [...xml.matchAll(/<[^>]*href>([^<]+)<\/[^>]*href>/gi)].map((m) => m[1]);
    const names = hrefs.map((h) => { let d = h; try { d = decodeURIComponent(h); } catch { /* keep raw */ } return trimSlash(d).split('/').pop() ?? ''; });
    return names.filter((n) => NAME_RE.test(n));
  },
  async remove(dest, name) {
    const res = await webdavSend(dest, 'DELETE', webdavObjUrl(dest, name));
    await drain(res.body);
    if (!ok2xx(res.status) && res.status !== 404) throw new BackupError(502, 'place_error', `The WebDAV place could not remove a backup (${res.status})`);
  },
};

// --- S3-compatible adapter (our own SigV4, path-style) -----------------------

function s3Prefix(dest: Destination): string {
  const p = dest.config.prefix ? dest.config.prefix.replace(/^\/+|\/+$/g, '') + '/' : '';
  return `${p}${REMOTE_DIR}/${placeFolder(dest)}/`;
}
const s3Key = (dest: Destination, name: string) => s3Prefix(dest) + assertName(name);
async function s3Send(dest: Destination, method: string, opts: { key?: string; query?: Record<string, string>; payloadSha256: string; bodyFile?: string }) {
  const u = new URL(dest.config.endpoint);
  const bucket = dest.config.bucket;
  const creds = await credsFor(dest);
  const canonicalUri = '/' + encodePath(opts.key != null ? `${bucket}/${opts.key}` : bucket);
  const signed = signS3({ method, host: u.host, canonicalUri, query: opts.query, region: dest.config.region || 'us-east-1', accessKeyId: dest.config.accessKeyId, secretAccessKey: creds.secretAccessKey ?? '', payloadSha256: opts.payloadSha256 });
  let url = `${u.protocol}//${u.host}${canonicalUri}`;
  if (opts.query && Object.keys(opts.query).length) url += '?' + Object.keys(opts.query).sort().map((k) => `${rfc3986(k)}=${rfc3986(opts.query![k])}`).join('&');
  let body: Readable | undefined; let contentLength: number | undefined;
  if (opts.bodyFile) { body = fs.createReadStream(opts.bodyFile); contentLength = fs.statSync(opts.bodyFile).size; }
  return TRANSPORTS.http.send({ method, url, headers: signed, body, contentLength });
}
const s3AuthMsg = (s: number) => s === 403 || s === 401 ? 'The S3 place refused the sign-in' : `The S3 place returned an error (${s})`;

const s3Adapter: Adapter = {
  type: 's3',
  async ensure(dest) { await remoteProbe(s3Adapter, dest); },
  async put(dest, name, localFile) {
    const res = await s3Send(dest, 'PUT', { key: s3Key(dest, name), payloadSha256: UNSIGNED_PAYLOAD, bodyFile: localFile });
    await drain(res.body);
    if (!ok2xx(res.status)) throw new BackupError(res.status === 403 ? 403 : 502, 'place_error', s3AuthMsg(res.status));
  },
  async get(dest, name, localFile) {
    const res = await s3Send(dest, 'GET', { key: s3Key(dest, name), payloadSha256: EMPTY_SHA256 });
    if (res.status === 404) { await drain(res.body); throw new BackupError(404, 'not_on_place', 'The backup is not on the place'); }
    if (!ok2xx(res.status)) { await drain(res.body); throw new BackupError(502, 'place_error', s3AuthMsg(res.status)); }
    await saveStreamTo(res.body, localFile);
  },
  async list(dest) {
    const res = await s3Send(dest, 'GET', { query: { 'list-type': '2', prefix: s3Prefix(dest) }, payloadSha256: EMPTY_SHA256 });
    if (!ok2xx(res.status)) { await drain(res.body); return []; }
    const xml = await readText(res.body, 1 << 20);
    const keys = [...xml.matchAll(/<Key>([^<]+)<\/Key>/gi)].map((m) => m[1]);
    const names = keys.map((k) => { let d = k; try { d = decodeURIComponent(k); } catch { /* keep raw */ } return d.split('/').pop() ?? ''; });
    return names.filter((n) => NAME_RE.test(n));
  },
  async remove(dest, name) {
    const res = await s3Send(dest, 'DELETE', { key: s3Key(dest, name), payloadSha256: EMPTY_SHA256 });
    await drain(res.body);
    if (!ok2xx(res.status) && res.status !== 404) throw new BackupError(502, 'place_error', s3AuthMsg(res.status));
  },
};

// --- SFTP adapter (ssh2, host-key pinned) ------------------------------------

function sftpRemoteDir(dest: Destination): string {
  const root = dest.config.path === '/' ? '/' : trimSlash(dest.config.path ?? '');
  return (root ? root.replace(/\/?$/, '/') : '') + remoteParts(dest).join('/');
}
const sftpRemotePath = (dest: Destination, name: string) => sftpRemoteDir(dest) + '/' + assertName(name);
async function sftpConnect(dest: Destination) {
  const creds = await credsFor(dest);
  const { session, hostKey } = await TRANSPORTS.sftp.connect({
    host: dest.config.host, port: Number(dest.config.port || 22), username: dest.config.username,
    ...(creds.password ? { password: creds.password } : {}),
    ...(creds.privateKey ? { privateKey: creds.privateKey } : {}),
    ...(creds.passphrase ? { passphrase: creds.passphrase } : {}),
    ...(dest.config.hostKeyHash ? { pinnedHostKey: dest.config.hostKeyHash } : {}),
  }).catch((e: unknown) => { throw new BackupError(502, 'unreachable', e instanceof Error ? e.message.slice(0, 160) : 'The SFTP place could not be reached'); });
  // First connection: pin the host key so a later swap is refused.
  if (!dest.config.hostKeyHash && hostKey) dest.config.hostKeyHash = hostKey;
  return session;
}

const sftpAdapter: Adapter = {
  type: 'sftp',
  async ensure(dest) {
    const s = await sftpConnect(dest);
    try { await s.mkdirp(sftpRemoteDir(dest)); } finally { await s.close(); }
    await remoteProbe(sftpAdapter, dest);
  },
  async put(dest, name, localFile) {
    const s = await sftpConnect(dest);
    try { await s.mkdirp(sftpRemoteDir(dest)); await s.put(sftpRemotePath(dest, name), localFile); }
    catch (e) { throw new BackupError(502, 'place_error', e instanceof Error ? e.message.slice(0, 160) : 'The SFTP place did not accept the backup'); }
    finally { await s.close(); }
  },
  async get(dest, name, localFile) {
    const s = await sftpConnect(dest);
    try { await s.get(sftpRemotePath(dest, name), localFile); }
    catch (e) { throw new BackupError(404, 'not_on_place', e instanceof Error ? e.message.slice(0, 160) : 'The backup is not on the place'); }
    finally { await s.close(); }
  },
  async list(dest) {
    const s = await sftpConnect(dest);
    try { return (await s.list(sftpRemoteDir(dest))).filter((n) => NAME_RE.test(n)); }
    catch { return []; }
    finally { await s.close(); }
  },
  async remove(dest, name) {
    const s = await sftpConnect(dest);
    try { await s.remove(sftpRemotePath(dest, name)); } catch { /* already gone */ } finally { await s.close(); }
  },
};

// --- REMOTE-DB-01: the online workspace folder on a place ----------------------

/** The folder the online workspace keeps on the owner's server (next to the backups, never inside them). */
export const ONLINE_DIR = 'girru-online';
/** Place kinds that can keep the workspace online: the owner's own server over SFTP, or a mounted folder. */
export const ONLINE_TYPES: readonly DestinationType[] = ['sftp', 'folder'];

/** Open the online folder on one of the owner's places for a round of file steps. Close it when done. */
export async function openOnlineFolder(placeId: string): Promise<OnlineFolder> {
  if (!ID_RE.test(placeId)) throw new BackupError(404, 'not_found', 'Place not found');
  const list = await loadDestinations();
  const dest = list.find((d) => d.id === placeId);
  if (!dest) throw new BackupError(404, 'not_found', 'Place not found');
  const pinnedBefore = dest.config.hostKeyHash;
  const folder = await openOnlineFolderOn(dest);
  if (!pinnedBefore && dest.config.hostKeyHash) await saveDestinations(list);
  return folder;
}

/**
 * Open the online folder on a server given as a place (it need not be in the
 * Backups list: the online workspace keeps its own copy of the sign-in). A first
 * connection pins the server's key into dest.config.hostKeyHash; the caller saves it.
 */
export async function openOnlineFolderOn(dest: Destination): Promise<OnlineFolder> {
  if (!ONLINE_TYPES.includes(dest.type)) throw new BackupError(400, 'online_place_kind', 'Only your own server (SFTP) or a folder can keep your work online');
  if (dest.type === 'folder') {
    if (!dest.config.folder) throw new BackupError(400, 'invalid_destination', 'This place has no folder');
    const root = path.join(fs.realpathSync(dest.config.folder), ONLINE_DIR);
    fs.mkdirSync(root, { recursive: true, mode: 0o700 });
    return localFolder(root);
  }
  const session = await sftpConnect(dest);
  return sftpFolder(session, onlineRemoteRoot(dest));
}

/** REMOTE-DB-01 join: the place the online workspace uses, to hand it to the owner's new computer. */
export async function onlinePlace(placeId: string): Promise<Destination> {
  const dest = (await loadDestinations()).find((d) => d.id === placeId);
  if (!dest || !ONLINE_TYPES.includes(dest.type)) throw new BackupError(404, 'not_found', 'Place not found');
  return dest;
}

/**
 * REMOTE-DB-01 join: keep the owner's server (handed over by their other computer) as a
 * place on this computer, its sign-in in this computer's vault. The place keeps the id
 * it has on the other computer; an older copy of it here is replaced.
 */
export async function adoptOnlinePlace(ownerId: string, place: Pick<Destination, 'id' | 'type' | 'label' | 'config'>, secret: Record<string, string>): Promise<string> {
  if (!ID_RE.test(place.id) || !ONLINE_TYPES.includes(place.type)) throw new BackupError(400, 'invalid_destination', 'This place cannot keep your work online');
  const list = await loadDestinations();
  const old = list.find((d) => d.id === place.id);
  const credentialId = Object.keys(secret).length ? await storeSecret(ownerId, place.id, secret) : null;
  const next: Destination = { id: place.id, type: place.type, label: place.label, config: { ...place.config }, credentialId, enabled: true, createdAt: new Date().toISOString() };
  try { await saveDestinations([...list.filter((d) => d.id !== place.id), next]); }
  catch (e) { await forgetSecret(credentialId); throw e; }
  if (old) await forgetSecret(old.credentialId);
  return place.id;
}

/**
 * DB2 step 1 → 2: sign in, make the online folder if needed, write and remove a probe
 * file there, and say whether this sign-in can do everything on the server.
 */
export async function checkOnlinePlace(placeId: string): Promise<{ label: string; where: string; power: ServerPower }> {
  const dest = await onlinePlace(placeId);
  const folder = await openOnlineFolder(placeId);
  try {
    const probe = `full/probe-${randomBytes(4).toString('hex')}.tmp`;
    await folder.put(probe, Buffer.from('girru'));
    await folder.remove(probe);
  } catch (e) {
    throw new BackupError(400, 'online_cannot_write', `Girru cannot write in the folder on ${dest.config.host ?? dest.label}${e instanceof Error ? ': ' + e.message.slice(0, 120) : ''}`);
  } finally { await folder.close().catch(() => undefined); }
  const power = await serverPowerOn(dest).catch(() => 'limited' as const);
  const where = dest.type === 'sftp' ? `${dest.config.username ? dest.config.username + '@' : ''}${dest.config.host ?? ''}` : (dest.config.folder ?? dest.label);
  return { label: dest.label, where, power };
}

/** DB2 "Give Girru its own user": make it, then keep it as a place of its own (the strong sign-in's place stays as it is). */
export async function makeOnlineUserPlace(placeId: string, ownerId: string): Promise<{ placeId: string }> {
  const dest = await onlinePlace(placeId);
  const made = await makeGirruUserOn(dest, ownerId);
  const next: Destination = { ...made, id: uuidv4(), label: `${dest.label} · Girru user`, enabled: true, createdAt: new Date().toISOString(), sync: false };
  const list = await loadDestinations();
  try { await saveDestinations([...list, next]); } catch (e) { await forgetSecret(next.credentialId); throw e; }
  return { placeId: next.id };
}

/** REMOTE-DB-01: the online key lives in this computer's vault, like a place's sign-in. */
export async function storeOnlineKey(ownerId: string, key: Buffer): Promise<string> {
  const v = await vault();
  const cred = await v.store({ name: 'online-workspace:key', type: 'secret', data: { key: key.toString('base64') }, service: 'online-workspace', ownerId: ownerId || 'girru-online', ownerType: ownerId ? 'user' : 'system' });
  return cred.id;
}
export async function readOnlineKey(credentialId: string): Promise<Buffer> {
  const got = await (await vault()).retrieve(credentialId).catch(() => null);
  const b64 = got?.data?.key;
  const key = typeof b64 === 'string' ? Buffer.from(b64, 'base64') : Buffer.alloc(0);
  if (key.length !== 32) throw new BackupError(502, 'online_key_missing', 'The key for your online work could not be read on this computer');
  return key;
}
export async function forgetOnlineKey(credentialId: string): Promise<void> { await forgetSecret(credentialId); }

/** Same base as the backups on this place (sftpRemoteDir): '/' is the server root, a relative path starts at home. */
function onlineRemoteRoot(dest: Destination): string {
  const root = dest.config.path === '/' ? '/' : trimSlash(dest.config.path ?? '');
  return (root ? root.replace(/\/?$/, '/') : '') + ONLINE_DIR;
}

/** DB2: can this server sign-in do everything there (root or sudo)? Only asks; changes nothing. */
export async function serverPowerOn(dest: Destination): Promise<ServerPower> {
  if (dest.type !== 'sftp') return 'limited';
  const session = await sftpConnect(dest);
  try { return await serverPower(session); } finally { await session.close(); }
}

/**
 * DB2 "Give Girru its own user": make girru-online on the server (home = the online
 * folder), check that the new key signs in and can list the folder, and return the
 * server with only that new sign-in. The strong sign-in it was made with is not kept
 * by the online workspace (a Backups place that uses it is left as it is).
 */
export async function makeGirruUserOn(dest: Destination, ownerId: string): Promise<Destination> {
  if (dest.type !== 'sftp') throw new BackupError(400, 'online_place_kind', 'Only a server reached over SFTP can get its own Girru user');
  const session = await sftpConnect(dest);
  let made: { username: string; privateKey: string; folder: string };
  try {
    const power = await serverPower(session);
    let folder = onlineRemoteRoot(dest);
    if (!folder.startsWith('/')) {
      const home = (await session.exec?.('pwd'))?.out.trim() ?? '';
      if (!home.startsWith('/')) throw new BackupError(400, 'online_folder', 'Choose a full folder path, for example /srv/girru-online');
      folder = home.replace(/\/+$/, '') + '/' + folder;
    }
    made = await makeGirruUser(session, folder, power).catch((e: unknown) => {
      const code = e instanceof Error ? e.message.split(':')[0] : 'server_user_failed';
      throw new BackupError(400, code, e instanceof Error ? e.message.slice(0, 200) : 'Girru could not make its own user');
    });
  } finally { await session.close(); }
  const parent = made.folder.slice(0, made.folder.lastIndexOf('/')) || '/';
  const credentialId = await storeSecret(ownerId, `online-${dest.id}`, { privateKey: made.privateKey });
  const next: Destination = { ...dest, config: { ...dest.config, username: made.username, path: parent }, credentialId };
  try {
    const s = await sftpConnect(next);
    try { await s.list(onlineRemoteRoot(next)); } finally { await s.close(); }
  } catch (e) {
    await forgetSecret(credentialId);
    throw new BackupError(502, 'server_user_cannot_sign_in', e instanceof Error ? e.message.slice(0, 160) : 'The new Girru user could not sign in');
  }
  return next;
}

// --- Dropbox adapter (bring-your-own-credentials, secret-less OAuth) ---------
// The owner's app is a scoped "App folder" app, so every path is relative to that
// folder (which starts at "/") and Girru can touch nothing else in the account. The
// refresh token + app id live in the vault; an access token is refreshed on demand.

/** The folder a Dropbox place nests its blobs under, inside the app folder root. */
const dropboxDir = (dest: Destination): string => '/' + remoteParts(dest).join('/');
const dropboxPath = (dest: Destination, name: string): string => dropboxDir(dest) + '/' + assertName(name);
async function dropboxToken(dest: Destination): Promise<string> {
  const creds = await credsFor(dest);
  try { return await dropboxAccessToken(creds, TRANSPORTS.http); }
  catch (e) { throw new BackupError(502, 'no_credentials', e instanceof Error ? e.message.slice(0, 160) : 'This Dropbox place could not sign in'); }
}
const dropboxAdapter: Adapter = {
  type: 'dropbox',
  async ensure(dest) { await remoteProbe(dropboxAdapter, dest); },
  async put(dest, name, localFile) {
    const tok = await dropboxToken(dest);
    try { await dropboxUpload(dropboxPath(dest, name), localFile, tok, TRANSPORTS.http); }
    catch (e) { throw asPlaceError(e, 'Dropbox did not accept the backup'); }
  },
  async get(dest, name, localFile) {
    const tok = await dropboxToken(dest);
    try { await dropboxDownload(dropboxPath(dest, name), localFile, tok, TRANSPORTS.http); }
    catch (e) { throw asPlaceError(e, 'The backup is not on Dropbox'); }
  },
  async list(dest) {
    const tok = await dropboxToken(dest);
    try { return (await dropboxList(dropboxDir(dest), tok, TRANSPORTS.http)).filter((n) => NAME_RE.test(n)); }
    catch { return []; }
  },
  async remove(dest, name) {
    const tok = await dropboxToken(dest);
    try { await dropboxDelete(dropboxPath(dest, name), tok, TRANSPORTS.http); } catch { /* already gone */ }
  },
};
/** Carry a known HTTP status from the Dropbox client onto a BackupError, else a generic place error. */
function asPlaceError(e: unknown, fallback: string): BackupError {
  if (e instanceof BackupError) return e;
  const status = (e as { status?: number } | null)?.status;
  const msg = e instanceof Error ? e.message.slice(0, 160) : fallback;
  if (status === 404) return new BackupError(404, 'not_on_place', msg);
  if (status === 401) return new BackupError(401, 'place_error', msg);
  return new BackupError(502, 'place_error', msg || fallback);
}

// --- Google Drive adapter (bring-your-own-credentials, drive.file scope only) ----
// The owner's app asks for ONLY drive.file, so Girru sees and touches only the files
// it creates. Blobs are nested in a folder it makes ("girru-offsite/<workspace>");
// the refresh token + app id + app secret live in the vault, an access token is
// refreshed on demand. Drive is a store of file IDs, so names are resolved to ids.

async function driveToken(dest: Destination): Promise<string> {
  const creds = await credsFor(dest);
  try { return await driveAccessToken(creds, TRANSPORTS.http); }
  catch (e) { throw new BackupError(502, 'no_credentials', e instanceof Error ? e.message.slice(0, 160) : 'This Google Drive place could not sign in'); }
}
/** The app folder's id, found-or-made from the workspace path; cached on the place so one push resolves it once. */
async function driveDirId(dest: Destination, token: string): Promise<string> {
  const cache = dest.sync ? 'driveSyncFolderId' : 'driveFolderId';
  if (dest.config[cache]) return dest.config[cache];
  const id = await driveResolveDir(remoteParts(dest), token, TRANSPORTS.http, true);
  dest.config[cache] = id;
  return id;
}
const driveAdapter: Adapter = {
  type: 'gdrive',
  async ensure(dest) { await remoteProbe(driveAdapter, dest); },
  async put(dest, name, localFile) {
    const tok = await driveToken(dest); const dir = await driveDirId(dest, tok);
    try { await driveUpload(dir, assertName(name), localFile, tok, TRANSPORTS.http); }
    catch (e) { throw asPlaceError(e, 'Google Drive did not accept the backup'); }
  },
  async get(dest, name, localFile) {
    const tok = await driveToken(dest); const dir = await driveDirId(dest, tok);
    try { await driveDownload(dir, assertName(name), localFile, tok, TRANSPORTS.http); }
    catch (e) { throw asPlaceError(e, 'The backup is not on Drive'); }
  },
  async list(dest) {
    const tok = await driveToken(dest); const dir = await driveDirId(dest, tok);
    try { return (await driveList(dir, tok, TRANSPORTS.http)).filter((n) => NAME_RE.test(n)); }
    catch { return []; }
  },
  async remove(dest, name) {
    const tok = await driveToken(dest); const dir = await driveDirId(dest, tok);
    try { await driveDelete(dir, assertName(name), tok, TRANSPORTS.http); } catch { /* already gone */ }
  },
};

// --- OneDrive adapter (Microsoft Graph, device-code BYOC, AppFolder scope) ---
// The app folder Girru owns; names are addressed by path, so no folder ids to resolve.

async function onedriveToken(dest: Destination): Promise<string> {
  const creds = await credsFor(dest);
  try { return await onedriveAccessToken(creds, TRANSPORTS.http); }
  catch (e) { throw new BackupError(502, 'no_credentials', e instanceof Error ? e.message.slice(0, 160) : 'This OneDrive place could not sign in'); }
}
/** The app-folder path segments for one blob, e.g. ["girru-offsite", "<workspace>", "<name>"]. */
const onedriveParts = (dest: Destination, name: string): string[] => [...remoteParts(dest), assertName(name)];
const onedriveAdapter: Adapter = {
  type: 'onedrive',
  async ensure(dest) { await remoteProbe(onedriveAdapter, dest); },
  async put(dest, name, localFile) {
    const tok = await onedriveToken(dest);
    try { await onedriveUpload(onedriveParts(dest, name), localFile, tok, TRANSPORTS.http); }
    catch (e) { throw asPlaceError(e, 'OneDrive did not accept the backup'); }
  },
  async get(dest, name, localFile) {
    const tok = await onedriveToken(dest);
    try { await onedriveDownload(onedriveParts(dest, name), localFile, tok, TRANSPORTS.http); }
    catch (e) { throw asPlaceError(e, 'The backup is not on OneDrive'); }
  },
  async list(dest) {
    const tok = await onedriveToken(dest);
    try { return (await onedriveList(remoteParts(dest), tok, TRANSPORTS.http)).filter((n) => NAME_RE.test(n)); }
    catch { return []; }
  },
  async remove(dest, name) {
    const tok = await onedriveToken(dest);
    try { await onedriveDelete(onedriveParts(dest, name), tok, TRANSPORTS.http); } catch { /* already gone */ }
  },
};

const ADAPTERS: Record<string, Adapter> = { folder: folderAdapter, sftp: sftpAdapter, webdav: webdavAdapter, s3: s3Adapter, dropbox: dropboxAdapter, gdrive: driveAdapter, onedrive: onedriveAdapter };
function adapterFor(dest: Destination): Adapter {
  const a = ADAPTERS[dest.type];
  if (!a) throw new BackupError(400, 'type_not_ready', `Backups to ${dest.type} are not available yet`);
  return a;
}

// --- validation for a new place ----------------------------------------------

const reqStr = (v: unknown, field: string, max: number): string => {
  if (typeof v !== 'string' || !v.trim() || v.length > max) throw new BackupError(400, `invalid_${field}`, `Fill in the ${field}`);
  return v.trim();
};
const optStr = (v: unknown, field: string, max: number): string => {
  if (v === undefined || v === null || v === '') return '';
  if (typeof v !== 'string' || v.length > max) throw new BackupError(400, `invalid_${field}`, `The ${field} is not valid`);
  return v.trim();
};
const optSecret = (v: unknown, max: number, field: string): string => {
  if (v === undefined || v === null || v === '') return '';
  if (typeof v !== 'string' || v.length > max) throw new BackupError(400, `invalid_${field}`, `The ${field} is not valid`);
  return v;
};
function cleanPort(v: unknown): number {
  if (v === undefined || v === null || v === '') return 22;
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 65535) throw new BackupError(400, 'invalid_port', 'The port must be between 1 and 65535');
  return n;
}
/** Only https, except to a loopback host, so a place’s sign-in is never sent in the clear. */
function requireSecureUrl(raw: string, field: string): URL {
  let u: URL;
  try { u = new URL(raw); } catch { throw new BackupError(400, `invalid_${field}`, 'The address is not a valid URL'); }
  const h = u.hostname;
  const loopback = h === '127.0.0.1' || h === '::1' || h === 'localhost' || h.endsWith('.localhost');
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && loopback)) throw new BackupError(400, 'insecure', 'Use an https address so your sign-in is protected');
  return u;
}

interface Built { config: Record<string, string>; secret: Record<string, string> | null; dupKey: string; existingCredentialId?: string }
/** A vault credential id, as the vault mints them (`cred_<uuid>`). */
const CRED_ID_RE = /^cred_[0-9a-f-]{36}$/i;

function cleanFolderInput(input: Record<string, unknown>): Built {
  const folder = cleanFolder(input.folder);
  return { config: { folder }, secret: null, dupKey: folder };
}
function cleanFolder(input: unknown): string {
  if (typeof input !== 'string' || !input.trim() || input.length > 1024) throw new BackupError(400, 'invalid_folder', 'Choose a folder');
  const raw = input.trim().replace(/^~(?=$|\/)/, os.homedir());
  if (!path.isAbsolute(raw)) throw new BackupError(400, 'invalid_folder', 'The folder must be a full path');
  const folder = path.resolve(realish(path.resolve(raw)));
  // A place is encrypted, so a cloud-synced folder is allowed; only the data folder is off limits.
  const data = path.resolve(realish(dataRoot()));
  if (inside(folder, data) || inside(data, folder)) throw new BackupError(400, 'invalid_folder', 'Backups must be kept outside the data folder');
  return folder;
}
/** A full path ("/srv/backups") is kept as typed; a bare name ("backups") is inside the user's home folder. */
function cleanSftpPath(input: unknown): string {
  const typed = optStr(input, 'path', 1024).replace(/\/{2,}/g, '/');
  const dir = typed === '/' ? '/' : typed.replace(/\/+$/, '');
  if (/(^|\/)\.\.(\/|$)/.test(dir)) throw new BackupError(400, 'invalid_path', 'The folder is not valid');
  return dir;
}
function cleanS3Prefix(input: unknown): string {
  const prefix = optStr(input, 'prefix', 512).replace(/^\/+|\/+$/g, '');
  if (/(^|\/)\.\.(\/|$)/.test(prefix)) throw new BackupError(400, 'invalid_prefix', 'The prefix is not valid');
  return prefix;
}
function cleanSftpInput(o: Record<string, unknown>): Built {
  const host = reqStr(o.host, 'host', 255);
  if (/\s/.test(host)) throw new BackupError(400, 'invalid_host', 'The host is not valid');
  const port = cleanPort(o.port);
  const username = reqStr(o.username, 'username', 128);
  const dir = cleanSftpPath(o.path);
  const password = optSecret(o.password, 1024, 'password');
  const privateKey = optSecret(o.privateKey, 1 << 14, 'privateKey');
  const passphrase = optSecret(o.passphrase, 1024, 'passphrase');
  if (!password && !privateKey) throw new BackupError(400, 'no_secret', 'Give a password or a private key');
  const secret: Record<string, string> = {};
  if (password) secret.password = password;
  if (privateKey) secret.privateKey = privateKey;
  if (passphrase) secret.passphrase = passphrase;
  return { config: { host, port: String(port), username, ...(dir ? { path: dir } : {}) }, secret, dupKey: `${username}@${host}:${port}/${dir}` };
}
function cleanWebdavInput(o: Record<string, unknown>): Built {
  const u = requireSecureUrl(reqStr(o.url, 'url', 1024), 'url');
  const username = reqStr(o.username, 'username', 128);
  const password = optSecret(o.password, 1024, 'password');
  if (!password) throw new BackupError(400, 'no_secret', 'Give the password');
  const url = trimSlash(u.toString());
  return { config: { url, username }, secret: { password }, dupKey: url };
}
function cleanS3Input(o: Record<string, unknown>): Built {
  let ep = reqStr(o.endpoint, 'endpoint', 1024);
  if (!/^https?:\/\//i.test(ep)) ep = 'https://' + ep;
  const u = requireSecureUrl(ep, 'endpoint');
  const region = optStr(o.region, 'region', 64) || 'us-east-1';
  if (!/^[a-z0-9-]+$/i.test(region)) throw new BackupError(400, 'invalid_region', 'The region is not valid');
  const bucket = reqStr(o.bucket, 'bucket', 63);
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/i.test(bucket)) throw new BackupError(400, 'invalid_bucket', 'The bucket name is not valid');
  const prefix = cleanS3Prefix(o.prefix);
  const accessKeyId = reqStr(o.accessKeyId, 'accessKeyId', 128);
  const secretAccessKey = optSecret(o.secretAccessKey, 1024, 'secretAccessKey');
  if (!secretAccessKey) throw new BackupError(400, 'no_secret', 'Give the secret key');
  return { config: { endpoint: u.origin, region, bucket, ...(prefix ? { prefix } : {}), accessKeyId }, secret: { secretAccessKey }, dupKey: `${u.origin}/${bucket}/${prefix}` };
}

/** A cloud place (Dropbox, Google Drive) carries no pasted secret: its sign-in was made by the Connect flow and already sits in the vault, referenced by connectionId. */
function cleanConnectionInput(o: Record<string, unknown>): Built {
  const connectionId = reqStr(o.connectionId, 'connection', 64);
  if (!CRED_ID_RE.test(connectionId)) throw new BackupError(400, 'invalid_connection', 'Connect the cloud place first');
  const account = optStr(o.account, 'account', 256);
  return { config: { ...(account ? { account } : {}) }, secret: null, existingCredentialId: connectionId, dupKey: connectionId };
}

function buildInput(type: DestinationType, o: Record<string, unknown>): Built {
  switch (type) {
    case 'folder': return cleanFolderInput(o);
    case 'sftp': return cleanSftpInput(o);
    case 'webdav': return cleanWebdavInput(o);
    case 's3': return cleanS3Input(o);
    case 'dropbox': return cleanConnectionInput(o);
    case 'gdrive': return cleanConnectionInput(o);
    case 'onedrive': return cleanConnectionInput(o);
    default: throw new BackupError(400, 'invalid_type', 'Unknown place');
  }
}
/** The same key the input builders compute, from a stored place, to catch duplicates. */
function dupKeyOf(d: Destination): string {
  const c = d.config;
  switch (d.type) {
    case 'folder': return c.folder ?? '';
    case 'sftp': return `${c.username}@${c.host}:${c.port || 22}${c.path?.startsWith('/') ? '' : '/'}${(c.path ?? '')}`;
    case 'webdav': return trimSlash(c.url ?? '');
    case 's3': return `${c.endpoint}/${c.bucket}/${c.prefix ?? ''}`;
    case 'dropbox': return d.credentialId ?? d.id;
    case 'gdrive': return d.credentialId ?? d.id;
    case 'onedrive': return d.credentialId ?? d.id;
    default: return d.id;
  }
}
const DEFAULT_LABEL: Record<string, string> = { folder: 'External folder', sftp: 'SFTP server', webdav: 'WebDAV', s3: 'S3 storage', dropbox: 'Dropbox', gdrive: 'Google Drive', onedrive: 'OneDrive' };

// --- the owner's actions -----------------------------------------------------

export async function listDestinations(): Promise<DestinationView[]> {
  const list = await loadDestinations();
  return list.map((d) => ({ ...d, status: statusOf(d.id) }));
}

/** The kind the owner may add today, or the right refusal for a coming / cloud / unknown one. */
function resolveKind(type: unknown): DestinationType {
  if (typeof type === 'string' && (AVAILABLE_TYPES as readonly string[]).includes(type)) return type as DestinationType;
  if (typeof type === 'string' && (CLOUD_AVAILABLE_TYPES as readonly string[]).includes(type)) return type as DestinationType;
  if (typeof type === 'string' && (CLOUD_TYPES as readonly string[]).includes(type)) throw new BackupError(400, 'needs_connect', 'That cloud place arrives with Girru Connect — coming soon');
  if (typeof type === 'string' && (COMING_TYPES as readonly string[]).includes(type)) throw new BackupError(400, 'type_not_ready', `Backups to ${type} are coming soon`);
  throw new BackupError(400, 'invalid_type', 'Unknown place');
}

export async function addDestination(input: unknown, ownerId = ''): Promise<DestinationView> {
  const o = (input ?? {}) as Record<string, unknown>;
  const kind = resolveKind(o.type);
  const label = typeof o.label === 'string' && o.label.trim() ? o.label.trim().slice(0, 120) : (DEFAULT_LABEL[kind] ?? 'Backup place');
  const built = buildInput(kind, o);

  const list = await loadDestinations();
  if (list.some((d) => d.type === kind && dupKeyOf(d) === built.dupKey)) throw new BackupError(409, 'exists', 'That place is already added');

  const id = uuidv4();
  // A cloud place reuses the sign-in the Connect flow already stored (existingCredentialId);
  // the others store the pasted secret now. Only a secret we create here is forgotten on failure.
  const credentialId = built.existingCredentialId ?? (built.secret && Object.keys(built.secret).length ? await storeSecret(ownerId, id, built.secret) : null);
  const dest: Destination = { id, type: kind, label, config: built.config, credentialId, enabled: true, createdAt: new Date().toISOString() };
  // Prove it works before saving it, so a broken place is never added. ensure may
  // record the SFTP host key fingerprint into dest.config so it is pinned from now on.
  try { await adapterFor(dest).ensure(dest); }
  catch (err) { if (!built.existingCredentialId) await forgetSecret(credentialId); throw err; }
  list.push(dest);
  await saveDestinations(list);
  return { ...dest, status: emptyStatus() };
}

export async function removeDestination(id: string): Promise<void> {
  if (!ID_RE.test(id)) throw new BackupError(404, 'not_found', 'Place not found');
  const list = await loadDestinations();
  const found = list.find((d) => d.id === id);
  if (!found) throw new BackupError(404, 'not_found', 'Place not found');
  await saveDestinations(list.filter((d) => d.id !== id));
  // Leave the owner's backups where they are; only forget the place, its secret and its status.
  await forgetSecret(found.credentialId);
  if (found.type === 'dropbox') __clearDropboxTokenCache(); // drop any cached access token for the gone sign-in
  if (found.type === 'gdrive') __clearDriveTokenCache();
  if (found.type === 'onedrive') __clearOneDriveTokenCache();

  try { const s = readState(); if (SAFE_ID.test(id) && Object.hasOwn(s, id)) { delete s[id]; writePrivate(stateFile(), s); } } catch { /* best effort */ }
}

/**
 * Change where a place keeps backups: the folder on an SFTP server (a full path or one inside
 * the user's home), the folder in an S3 bucket, the WebDAV address (same server only, so the
 * saved sign-in never goes to another host) or the drive/NAS folder. The new folder is reached
 * and checked before it is saved; backups already at the old folder stay there. The sync place
 * keeps its folder (the other computers read it), so Sync is turned off first.
 */
export async function setDestinationFolder(id: string, input: unknown): Promise<DestinationView> {
  if (typeof input !== 'string' || input.length > 1024) throw new BackupError(400, 'invalid_folder', 'Give the folder');
  const list = await loadDestinations();
  const dest = list.find((d) => d.id === id);
  if (!ID_RE.test(id) || !dest) throw new BackupError(404, 'not_found', 'Place not found');
  if (dest.sync) throw new BackupError(409, 'sync_place', 'This place syncs your computers; turn Sync off before changing its folder');
  const config = { ...dest.config };
  if (dest.type === 'sftp') { const dir = cleanSftpPath(input); if (dir) config.path = dir; else delete config.path; }
  else if (dest.type === 's3') { const prefix = cleanS3Prefix(input); if (prefix) config.prefix = prefix; else delete config.prefix; }
  else if (dest.type === 'folder') config.folder = cleanFolder(input);
  else if (dest.type === 'webdav') {
    const u = requireSecureUrl(reqStr(input, 'url', 1024), 'url');
    if (u.origin !== new URL(dest.config.url).origin) throw new BackupError(400, 'other_server', 'The address must stay on the same server; add a new place for another server');
    config.url = trimSlash(u.toString());
  } else throw new BackupError(400, 'no_folder', 'This place keeps backups in its own app folder');
  const next: Destination = { ...dest, config };
  if (list.some((d) => d.id !== id && d.type === next.type && dupKeyOf(d) === dupKeyOf(next))) throw new BackupError(409, 'exists', 'That place is already added');
  await adapterFor(next).ensure(next);
  await saveDestinations(list.map((d) => (d.id === id ? next : d)));
  patchStatus(id, { lastError: null, lastErrorAt: null });
  return { ...next, status: statusOf(id) };
}

async function getDestination(id: string): Promise<Destination> {
  if (!ID_RE.test(id)) throw new BackupError(404, 'not_found', 'Place not found');
  const d = (await loadDestinations()).find((x) => x.id === id);
  if (!d) throw new BackupError(404, 'not_found', 'Place not found');
  return d;
}

/** Check a place is reachable and writable right now, without sending a backup. */
export async function testDestination(id: string): Promise<{ ok: true }> {
  const dest = await getDestination(id);
  try { await adapterFor(dest).ensure(dest); patchStatus(id, { lastError: null, lastErrorAt: null }); return { ok: true }; }
  catch (err) { const msg = err instanceof Error ? err.message.slice(0, 200) : 'The place could not be reached'; patchStatus(id, { lastError: msg, lastErrorAt: new Date().toISOString() }); throw err instanceof BackupError ? err : new BackupError(502, 'unreachable', msg); }
}

/**
 * Check a place from a config the owner is still filling in, before it is added:
 * validate it, reach it (adapter.ensure), and report back — but never save the
 * place, and never keep its secret (a temporary vault entry is removed at the end).
 */
export async function testDestinationConfig(input: unknown, ownerId = ''): Promise<{ ok: true }> {
  const o = (input ?? {}) as Record<string, unknown>;
  const kind = resolveKind(o.type);
  const built = buildInput(kind, o);
  const id = uuidv4();
  const credentialId = built.existingCredentialId ?? (built.secret && Object.keys(built.secret).length ? await storeSecret(ownerId, id, built.secret) : null);
  const dest: Destination = { id, type: kind, label: 'test', config: built.config, credentialId, enabled: true, createdAt: new Date().toISOString() };
  try { await adapterFor(dest).ensure(dest); return { ok: true }; }
  catch (err) { throw err instanceof BackupError ? err : new BackupError(502, 'unreachable', err instanceof Error ? err.message.slice(0, 200) : 'The place could not be reached'); }
  // Only a throwaway secret we created for this test is removed; a cloud connection the owner made stays for Add.
  finally { if (!built.existingCredentialId) await forgetSecret(credentialId); }
}

/**
 * Encrypt the chosen backup (or the newest checked one) and copy it to one place,
 * then read it back and check its hash. The place only ever holds ciphertext.
 */
export async function pushToDestination(id: string, backupId?: string): Promise<DestinationView> {
  const dest = await getDestination(id);
  const adapter = adapterFor(dest);
  const target = resolveBackup(backupId);
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'girru-offsite-'));
  patchStatus(id, { lastPushAt: new Date().toISOString() });
  try {
    const blob = path.join(staging, `${target.id}.gbk`);
    const meta = await encryptBackupArchive(target.id, target.dir, blob);
    addOrigin(`${blob}.meta.json`);
    await adapter.ensure(dest);
    await adapter.put(dest, `${target.id}.gbk`, blob);
    await adapter.put(dest, `${target.id}.gbk.meta.json`, `${blob}.meta.json`);
    // Remote verify: read the blob back and confirm the stored bytes are exactly ours.
    const check = path.join(staging, 'verify.gbk');
    await adapter.get(dest, `${target.id}.gbk`, check);
    const got = await fileSha256(check);
    if (got !== meta.cipherSha256) throw new BackupError(502, 'verify_failed', 'The place did not store the backup correctly');
    const kept = dest.sync ? await syncRetention(dest, adapter) : await mirrorRetention(dest, adapter);
    patchStatus(id, { lastOkAt: new Date().toISOString(), lastVerifiedAt: new Date().toISOString(), lastError: null, lastErrorAt: null, backups: kept });
  } catch (err) {
    const msg = err instanceof Error ? err.message.slice(0, 200) : 'The backup could not be sent';
    patchStatus(id, { lastError: msg, lastErrorAt: new Date().toISOString() });
    throw err instanceof BackupError ? err : new BackupError(502, 'push_failed', msg);
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
  return { ...dest, status: statusOf(id) };
}

/** A place keeps the same backups the computer keeps: remove blobs whose backup is gone locally. */
async function mirrorRetention(dest: Destination, adapter: Adapter): Promise<number> {
  const local = new Set(listLocalBackupIds());
  const names = await adapter.list(dest);
  const ids = new Set<string>();
  for (const name of names) {
    const m = /^([0-9]{8}-[0-9]{6}-[a-z-]+)\.gbk$/.exec(name);
    if (!m) continue;
    ids.add(m[1]);
    if (!local.has(m[1])) {
      await adapter.remove(dest, name).catch(() => undefined);
      await adapter.remove(dest, `${name}.meta.json`).catch(() => undefined);
      ids.delete(m[1]);
    }
  }
  return ids.size;
}

/** SYNC-BACKUP-01: how many backups the shared sync folder keeps, from every computer together. */
export const SYNC_KEEP = 10;
/**
 * The sync folder holds every computer's backups, so a computer must never remove
 * another's backup only because it is not local: keep the newest SYNC_KEEP, oldest go.
 */
async function syncRetention(dest: Destination, adapter: Adapter): Promise<number> {
  const ids = (await adapter.list(dest)).map((n) => /^([0-9]{8}-[0-9]{6}-[a-z-]+)\.gbk$/.exec(n)?.[1]).filter((x): x is string => !!x).sort().reverse();
  for (const old of ids.slice(SYNC_KEEP)) {
    await adapter.remove(dest, `${old}.gbk`).catch(() => undefined);
    await adapter.remove(dest, `${old}.gbk.meta.json`).catch(() => undefined);
  }
  return Math.min(ids.length, SYNC_KEEP);
}

/** Which computer sent a backup: shown as "synced … from Mac Studio". Not secret, not trusted for anything else. */
export interface BackupOrigin { computer: string; instance: string }
function thisInstance(): string {
  try { const id = (JSON.parse(fs.readFileSync(path.join(dataRoot(), 'instance.json'), 'utf8')) as { id?: unknown }).id; return typeof id === 'string' && /^[0-9a-f-]{8,}$/i.test(id) ? id.slice(0, 8) : 'local'; } catch { return 'local'; }
}
export function thisOrigin(): BackupOrigin { return { computer: thisComputerLabel().slice(0, 80), instance: thisInstance() }; }
function addOrigin(metaFile: string): void {
  const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8')) as Record<string, unknown>;
  writePrivate(metaFile, { ...meta, origin: thisOrigin() });
}
function cleanOrigin(o: unknown): BackupOrigin | null {
  const r = o as Partial<BackupOrigin> | null;
  if (!r || typeof r.computer !== 'string' || typeof r.instance !== 'string') return null;
  const computer = r.computer.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 80);
  return computer && /^[0-9a-z-]{1,40}$/i.test(r.instance) ? { computer, instance: r.instance } : null;
}

// --- sync (SYNC-BACKUP-01) -----------------------------------------------------

/** The place that syncs, if one does. */
export async function syncDestination(): Promise<Destination | null> {
  return (await loadDestinations()).find((d) => d.sync === true) ?? null;
}

/**
 * Turn sync on for one place (and off on every other: only one place syncs), or
 * off for it. Returns the place that synced before, for Undo.
 */
export async function setSyncDestination(placeId: string, on: boolean): Promise<{ syncId: string | null; previous: string | null }> {
  if (!ID_RE.test(placeId)) throw new BackupError(404, 'not_found', 'Place not found');
  const list = await loadDestinations();
  if (!list.some((d) => d.id === placeId)) throw new BackupError(404, 'not_found', 'Place not found');
  const previous = list.find((d) => d.sync === true)?.id ?? null;
  // Turning it off on a place that does not sync changes nothing.
  const id = on ? placeId : previous === placeId ? null : previous;
  for (const d of list) { if (d.id === id) d.sync = true; else delete d.sync; }
  if (id !== null) {
    // Make sure the shared folder can be made before saying yes.
    const dest = list.find((d) => d.id === id)!;
    await adapterFor(dest).ensure(dest);
  }
  await saveDestinations(list);
  return { syncId: id, previous };
}

export interface PlaceBackup { id: string; createdAt: string; origin: BackupOrigin | null }
/** The backups on the sync place, newest first, each with the computer that sent it. */
export async function listSyncBackups(dest: Destination): Promise<PlaceBackup[]> {
  const adapter = adapterFor(dest);
  const ids = (await adapter.list(dest)).map((n) => /^([0-9]{8}-[0-9]{6}-[a-z-]+)\.gbk$/.exec(n)?.[1]).filter((x): x is string => !!x && LOCAL_ID.test(x));
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'girru-sync-list-'));
  const out: PlaceBackup[] = [];
  try {
    for (const id of ids) {
      const file = path.join(staging, `${id}.meta.json`);
      try {
        await adapter.get(dest, `${id}.gbk.meta.json`, file);
        const meta = readArchiveMeta(file);
        if (meta.id !== id) continue;
        out.push({ id, createdAt: meta.createdAt, origin: cleanOrigin((meta as unknown as { origin?: unknown }).origin) });
      } catch { /* a half-sent or foreign file is skipped */ }
    }
  } finally { fs.rmSync(staging, { recursive: true, force: true }); }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
const LOCAL_ID = /^\d{8}-\d{6}-(daily|manual|before-update|before-restore)$/;

/**
 * Bring one backup from the sync place into this computer's backups: download,
 * decrypt (the seal proves it was made with this owner's key), check every part
 * and sign it for this workspace. Nothing in the data folder changes here.
 */
/**
 * SB3a: which computer works on the owner's Girru now. A hint for the owner's own
 * computers, not a lock or a secret: it holds a computer name and times only.
 */
export interface ActiveMarker { computer: string; instance: string; at: string; lastSyncAt: string | null; released: boolean }
export async function readActive(dest: Destination): Promise<ActiveMarker | null> {
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'girru-sync-active-'));
  try {
    const file = path.join(staging, ACTIVE_FILE);
    try { await adapterFor(dest).get(dest, ACTIVE_FILE, file); } catch { return null; }
    // One open file: size checked on it, then at most 4 KB read from it (no check-then-read race, no large read).
    const fd = fs.openSync(file, 'r');
    let raw: Buffer;
    try {
      if (fs.fstatSync(fd).size > 4096) return null;
      const buf = Buffer.alloc(4097);
      const n = fs.readSync(fd, buf, 0, 4097, 0);
      if (n > 4096) return null;
      raw = buf.subarray(0, n);
    } finally { fs.closeSync(fd); }
    const v = JSON.parse(raw.toString('utf8')) as Partial<ActiveMarker>;
    if (typeof v.computer !== 'string' || typeof v.instance !== 'string' || typeof v.at !== 'string' || Number.isNaN(Date.parse(v.at))) return null;
    return { computer: v.computer.slice(0, 80), instance: v.instance.slice(0, 64), at: v.at, lastSyncAt: typeof v.lastSyncAt === 'string' && !Number.isNaN(Date.parse(v.lastSyncAt)) ? v.lastSyncAt : null, released: v.released === true };
  } catch { return null; } finally { fs.rmSync(staging, { recursive: true, force: true }); }
}
export async function writeActive(dest: Destination, released: boolean, lastSyncAt: string | null): Promise<void> {
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'girru-sync-active-'));
  try {
    const file = path.join(staging, ACTIVE_FILE);
    const me = thisOrigin();
    fs.writeFileSync(file, JSON.stringify({ computer: me.computer, instance: me.instance, at: new Date().toISOString(), lastSyncAt, released }), { mode: 0o600 });
    await adapterFor(dest).put(dest, ACTIVE_FILE, file);
  } finally { fs.rmSync(staging, { recursive: true, force: true }); }
}

/** SYNC-BACKUP-01 SB2: which of the owner's keys sealed a backup on the place (read from the label; only used to pick the key to hand over). */
export async function placeKeyId(dest: Destination, backupId: string): Promise<string> {
  if (!LOCAL_ID.test(backupId)) throw new BackupError(400, 'invalid_name', 'Bad backup name');
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'girru-sync-meta-'));
  try {
    const file = path.join(staging, 'meta.json');
    await adapterFor(dest).get(dest, `${backupId}.gbk.meta.json`, file);
    return readArchiveMeta(file).keyId;
  } finally { fs.rmSync(staging, { recursive: true, force: true }); }
}

/** SB2: the place's sign-in, only to hand it to the owner's own new computer over the sealed computer link. */
export async function placeSignIn(dest: Destination): Promise<Record<string, string>> { return credsFor(dest); }

/** SB2: use a place on this computer for one step without saving it: its sign-in is kept only for that step. */
export async function withPlaceSignIn<T>(ownerId: string, dest: Destination, secret: Record<string, string>, fn: (d: Destination) => Promise<T>): Promise<T> {
  const credentialId = Object.keys(secret).length ? await storeSecret(ownerId, dest.id, secret) : null;
  try { return await fn({ ...dest, credentialId }); } finally { await forgetSecret(credentialId); }
}

export async function bringFromPlace(dest: Destination, backupId: string, keys?: { getKey(id: string): Promise<Buffer> }): Promise<void> {
  if (!LOCAL_ID.test(backupId)) throw new BackupError(400, 'invalid_name', 'Bad backup name');
  const target = path.join(workspaceBackupsDir(), backupId);
  if (fs.existsSync(target)) return; // already here (this computer sent it, or brought it before)
  const adapter = adapterFor(dest);
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'girru-sync-bring-'));
  try {
    const blob = path.join(staging, `${backupId}.gbk`);
    await adapter.get(dest, `${backupId}.gbk`, blob);
    await adapter.get(dest, `${backupId}.gbk.meta.json`, `${blob}.meta.json`);
    const meta = readArchiveMeta(`${blob}.meta.json`);
    fs.mkdirSync(workspaceBackupsDir(), { recursive: true, mode: 0o700 });
    try { await decryptBackupArchive(blob, meta, target, keys as Parameters<typeof decryptBackupArchive>[3], backupId); }
    catch (err) { throw new BackupError(409, 'cannot_open', err instanceof Error && /key/i.test(err.message) ? 'This computer does not have the key for that backup yet' : 'The backup on the place could not be opened'); }
    try { await adoptBroughtBackup(backupId); }
    catch (err) { fs.rmSync(target, { recursive: true, force: true }); throw err; }
  } finally { fs.rmSync(staging, { recursive: true, force: true }); }
}

function listLocalBackupIds(): string[] {
  const s = backupStatus();
  return 'backups' in s ? s.backups.map((b) => b.id) : [];
}

/** The backup to send: the one asked for, else the newest that passed its check. */
function resolveBackup(backupId?: string): { id: string; dir: string } {
  if (backupId) { const b = getBackup(backupId); if (!b.checked) throw new BackupError(409, 'not_checked', 'This backup did not pass its check'); return { id: b.id, dir: b.dir }; }
  const s = backupStatus();
  const newest = 'backups' in s ? s.backups.find((b) => b.checked) : undefined;
  if (!newest) throw new BackupError(409, 'no_backup', 'There is no checked backup to send yet');
  return { id: newest.id, dir: getBackup(newest.id).dir };
}

async function fileSha256(file: string): Promise<string> {
  const h = createHash('sha256');
  await pipeline(fs.createReadStream(file), h);
  return h.digest('hex');
}
