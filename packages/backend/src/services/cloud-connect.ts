/**
 * Cloud "Connect" for the backup destinations (BACKUP-02 cloud phase). The owner
 * brings their own provider app; this runs the secret-less loopback OAuth, exchanges
 * the code for a refresh token, and stores ONLY that token in the credential vault on
 * this computer (server-relay-only). It is owner-gated and runs on 127.0.0.1.
 *
 * The flow outlives one HTTP request (the owner approves in their browser), so the
 * page starts it, then polls, then cancels if it wants to. Nothing secret is ever in
 * a response: the page gets back a flow id, a status, and — once connected — an opaque
 * connectionId (a vault reference) plus the signed-in email. Tokens are never logged.
 *
 * Dropbox and Google Drive are wired now; OneDrive reuses the same plumbing next. Each
 * provider is one entry in PROVIDERS: its authorize endpoint, scope, extra params, and
 * how it exchanges the code and reads the account email.
 */
import { randomBytes } from 'node:crypto';
import { runLoopbackAuth, type OpenBrowser } from './net/oauth-loopback.js';
import { exchangeDropboxCode, dropboxAccountEmail } from './net/dropbox-client.js';
import { exchangeDriveCode, driveAccountEmail } from './net/drive-client.js';
import { startDeviceCode, pollDeviceToken, onedriveAccountEmail, ONEDRIVE_SCOPE, type DeviceStart, type OneDriveTokens } from './net/onedrive-client.js';
import { nodeHttpTransport, type HttpTransport } from './net/http-client.js';
import { storeCloudConnection } from './backup-destinations.js';
import { BackupError } from './backups.js';

export type CloudProvider = 'dropbox' | 'gdrive' | 'onedrive';

interface ExchangeInput { clientId: string; clientSecret: string; code: string; codeVerifier: string; redirectUri: string; transport: HttpTransport }
interface TokenResult { accessToken: string; refreshToken: string | null; scope: string | null }
interface ProviderSpec {
  /** 'loopback' = browser PKCE redirect on 127.0.0.1 (Dropbox, Drive); 'device' = device code, no redirect (OneDrive). */
  flow: 'loopback' | 'device';
  scope: string;
  /** Whether the owner's app also has a (non-confidential) client secret the token exchange needs. */
  needsSecret: boolean;
  /** The owner's app id (client id) shape, and — when needsSecret — the secret shape. */
  keyRe: RegExp;
  secretRe?: RegExp;
  accountEmail(accessToken: string, transport: HttpTransport): Promise<string | null>;
  // loopback flow only:
  authorizeBase?: string;
  extraParams?: Record<string, string>;
  exchange?(input: ExchangeInput): Promise<TokenResult>;
  // device flow only:
  deviceStart?(clientId: string, scope: string, transport: HttpTransport): Promise<DeviceStart>;
  devicePoll?(input: { clientId: string; deviceCode: string; interval: number; expiresIn: number; transport: HttpTransport; signal?: AbortSignal }): Promise<OneDriveTokens>;
}

const PROVIDERS: Record<CloudProvider, ProviderSpec> = {
  dropbox: {
    flow: 'loopback',
    authorizeBase: 'https://www.dropbox.com/oauth2/authorize',
    // App-folder scope: Girru can read/write only its own folder, and read the account email for the "connected as" line.
    scope: 'files.content.write files.content.read files.metadata.read files.metadata.write account_info.read',
    extraParams: { token_access_type: 'offline' },
    needsSecret: false,
    keyRe: /^[A-Za-z0-9]{6,64}$/,
    exchange: (i) => exchangeDropboxCode({ clientId: i.clientId, code: i.code, codeVerifier: i.codeVerifier, redirectUri: i.redirectUri, transport: i.transport }),
    accountEmail: dropboxAccountEmail,
  },
  gdrive: {
    flow: 'loopback',
    authorizeBase: 'https://accounts.google.com/o/oauth2/v2/auth',
    // drive.file only: Girru can see and touch only the backup files it creates — nothing else in the account. Non-sensitive scope (no paid review).
    scope: 'https://www.googleapis.com/auth/drive.file',
    extraParams: { access_type: 'offline', prompt: 'consent' },
    needsSecret: true,
    keyRe: /^[A-Za-z0-9.\-]{10,200}$/, // a Google client id, e.g. 1234-abcd.apps.googleusercontent.com
    secretRe: /^[A-Za-z0-9._\-]{6,128}$/, // a Google "Desktop app" client secret (non-confidential for an installed app)
    exchange: (i) => exchangeDriveCode({ clientId: i.clientId, clientSecret: i.clientSecret, code: i.code, codeVerifier: i.codeVerifier, redirectUri: i.redirectUri, transport: i.transport }),
    accountEmail: driveAccountEmail,
  },
  onedrive: {
    flow: 'device',
    // AppFolder scope: Girru touches only its own app folder; offline_access earns the lasting refresh token. No client secret (public app).
    scope: ONEDRIVE_SCOPE,
    needsSecret: false,
    keyRe: /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/, // an Azure "Application (client) ID" (a GUID)
    deviceStart: (clientId, scope, transport) => startDeviceCode(clientId, scope, transport),
    devicePoll: (i) => pollDeviceToken(i),
    accountEmail: onedriveAccountEmail,
  },
};
const PROVIDER_IDS = Object.keys(PROVIDERS) as CloudProvider[];

interface Deps { transport: HttpTransport; openBrowser?: OpenBrowser; loopbackPort?: number }
let DEPS: Deps = { transport: nodeHttpTransport };
/** Test seam: inject a fake HTTP transport and a browser opener that simulates the redirect. */
export function __setCloudConnectDeps(d: Partial<Deps>): void { DEPS = { ...DEPS, ...d }; }

type Status = 'waiting' | 'connected' | 'error';
interface Flow { id: string; provider: CloudProvider; ownerId: string; status: Status; connectionId?: string; account?: string | null; error?: string; userCode?: string; verificationUri?: string; controller: AbortController; createdAt: number }
const flows = new Map<string, Flow>();
const FLOW_TTL = 10 * 60 * 1000;
const FLOW_ID = /^[0-9a-f]{32}$/;

function sweep() { const now = Date.now(); for (const [id, f] of flows) if (now - f.createdAt > FLOW_TTL) { try { f.controller.abort(); } catch { /* ignore */ } flows.delete(id); } }

/** Begin a connect: open the owner's browser and wait, in the background, for the redirect. */
export function startCloudConnect(provider: unknown, appKey: unknown, ownerId: string, appSecret?: unknown): { flowId: string } {
  sweep();
  if (typeof provider !== 'string' || !(PROVIDER_IDS as readonly string[]).includes(provider)) throw new BackupError(400, 'invalid_provider', 'That cloud place is not available yet');
  const spec = PROVIDERS[provider as CloudProvider];
  if (typeof appKey !== 'string' || !spec.keyRe.test(appKey.trim())) throw new BackupError(400, 'invalid_app_key', 'Enter your app key — the one from your own provider app');
  const key = appKey.trim();
  let secret = '';
  if (spec.needsSecret) {
    if (typeof appSecret !== 'string' || !(spec.secretRe ?? /^.{6,512}$/).test(appSecret.trim())) throw new BackupError(400, 'invalid_app_secret', 'Enter your app secret — the one from your own provider app');
    secret = appSecret.trim();
  }
  // One connect at a time per owner: drop any still-waiting flow so the loopback port is free.
  for (const [id, f] of flows) if (f.ownerId === ownerId && f.status === 'waiting') { try { f.controller.abort(); } catch { /* ignore */ } flows.delete(id); }

  const id = randomBytes(16).toString('hex');
  const controller = new AbortController();
  const flow: Flow = { id, provider: provider as CloudProvider, ownerId, status: 'waiting', controller, createdAt: Date.now() };
  flows.set(id, flow);

  // Finish a connect: store ONLY a vault reference, read the account email, mark connected.
  const finishConnect = async (tok: TokenResult) => {
    const connectionId = await storeCloudConnection(ownerId, provider as CloudProvider, { refresh_token: tok.refreshToken ?? '', client_id: key, scope: tok.scope ?? spec.scope, ...(secret ? { client_secret: secret } : {}) });
    const account = tok.accessToken ? await spec.accountEmail(tok.accessToken, DEPS.transport).catch(() => null) : null;
    const live = flows.get(id);
    if (!live) return; // cancelled meanwhile
    live.status = 'connected'; live.connectionId = connectionId; live.account = account;
  };
  const failConnect = (e: unknown) => {
    const live = flows.get(id);
    if (!live) return;
    live.status = 'error'; live.error = e instanceof Error ? e.message.slice(0, 160) : 'The sign-in did not finish';
  };

  if (spec.flow === 'device') {
    // Device code: no browser redirect. Microsoft hands back a short code the owner types at the verification URL;
    // the page reads it from poll() while we poll the token endpoint in the background until they approve.
    void (async () => {
      const start = await spec.deviceStart!(key, spec.scope, DEPS.transport);
      const live = flows.get(id);
      if (!live) return;
      live.userCode = start.userCode; live.verificationUri = start.verificationUri;
      const tok = await spec.devicePoll!({ clientId: key, deviceCode: start.deviceCode, interval: start.interval, expiresIn: start.expiresIn, transport: DEPS.transport, signal: controller.signal });
      await finishConnect(tok);
    })().catch(failConnect);
    return { flowId: id };
  }

  void runLoopbackAuth({ authorizeBase: spec.authorizeBase!, clientId: key, scope: spec.scope, extraParams: spec.extraParams, openBrowser: DEPS.openBrowser, port: DEPS.loopbackPort, signal: controller.signal })
    .then(async ({ code, codeVerifier, redirectUri }) => {
      const tok = await spec.exchange!({ clientId: key, clientSecret: secret, code, codeVerifier, redirectUri, transport: DEPS.transport });
      await finishConnect(tok);
    })
    .catch(failConnect);
  return { flowId: id };
}

function own(flowId: unknown, ownerId: string): Flow {
  if (typeof flowId !== 'string' || !FLOW_ID.test(flowId)) throw new BackupError(404, 'not_found', 'That sign-in was not found');
  const f = flows.get(flowId);
  if (!f || f.ownerId !== ownerId) throw new BackupError(404, 'not_found', 'That sign-in was not found');
  return f;
}

/** Where the connect is now. Once connected, the connectionId is handed to Add a place. */
export function pollCloudConnect(flowId: unknown, ownerId: string): { status: Status; connectionId?: string; account?: string | null; error?: string; userCode?: string; verificationUri?: string } {
  const f = own(flowId, ownerId);
  if (f.status === 'connected') { flows.delete(f.id); return { status: 'connected', connectionId: f.connectionId, account: f.account ?? null }; }
  if (f.status === 'error') { const error = f.error; flows.delete(f.id); return { status: 'error', error }; }
  // Device-code flow: hand the page the code + URL to show once Microsoft has issued them.
  return { status: 'waiting', ...(f.userCode ? { userCode: f.userCode } : {}), ...(f.verificationUri ? { verificationUri: f.verificationUri } : {}) };
}

/** The owner pressed Cancel: stop waiting and free the loopback port. */
export function cancelCloudConnect(flowId: unknown, ownerId: string): { cancelled: true } {
  const f = own(flowId, ownerId);
  try { f.controller.abort(); } catch { /* ignore */ }
  flows.delete(f.id);
  return { cancelled: true };
}
