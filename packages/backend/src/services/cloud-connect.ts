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
 * Only Dropbox is wired now; Google Drive and OneDrive reuse the same plumbing next.
 */
import { randomBytes } from 'node:crypto';
import { runLoopbackAuth, type OpenBrowser } from './net/oauth-loopback.js';
import { exchangeDropboxCode, dropboxAccountEmail } from './net/dropbox-client.js';
import { nodeHttpTransport, type HttpTransport } from './net/http-client.js';
import { storeCloudConnection } from './backup-destinations.js';
import { BackupError } from './backups.js';

export type CloudProvider = 'dropbox';
const PROVIDERS: readonly CloudProvider[] = ['dropbox'];

const DROPBOX_AUTHORIZE = 'https://www.dropbox.com/oauth2/authorize';
// App-folder scope: Girru can read/write only its own folder, and read the account email for the "connected as" line.
const DROPBOX_SCOPE = 'files.content.write files.content.read files.metadata.read files.metadata.write account_info.read';

interface Deps { transport: HttpTransport; openBrowser?: OpenBrowser }
let DEPS: Deps = { transport: nodeHttpTransport };
/** Test seam: inject a fake HTTP transport and a browser opener that simulates the redirect. */
export function __setCloudConnectDeps(d: Partial<Deps>): void { DEPS = { ...DEPS, ...d }; }

type Status = 'waiting' | 'connected' | 'error';
interface Flow { id: string; provider: CloudProvider; ownerId: string; status: Status; connectionId?: string; account?: string | null; error?: string; controller: AbortController; createdAt: number }
const flows = new Map<string, Flow>();
const FLOW_TTL = 10 * 60 * 1000;
const FLOW_ID = /^[0-9a-f]{32}$/;
const APP_KEY = /^[A-Za-z0-9]{6,64}$/;

function sweep() { const now = Date.now(); for (const [id, f] of flows) if (now - f.createdAt > FLOW_TTL) { try { f.controller.abort(); } catch { /* ignore */ } flows.delete(id); } }

/** Begin a connect: open the owner's browser and wait, in the background, for the redirect. */
export function startCloudConnect(provider: unknown, appKey: unknown, ownerId: string): { flowId: string } {
  sweep();
  if (typeof provider !== 'string' || !(PROVIDERS as readonly string[]).includes(provider)) throw new BackupError(400, 'invalid_provider', 'That cloud place is not available yet');
  if (typeof appKey !== 'string' || !APP_KEY.test(appKey.trim())) throw new BackupError(400, 'invalid_app_key', 'Enter your app key — the one from your own provider app');
  const key = appKey.trim();
  // One connect at a time per owner: drop any still-waiting flow so the loopback port is free.
  for (const [id, f] of flows) if (f.ownerId === ownerId && f.status === 'waiting') { try { f.controller.abort(); } catch { /* ignore */ } flows.delete(id); }

  const id = randomBytes(16).toString('hex');
  const controller = new AbortController();
  const flow: Flow = { id, provider: provider as CloudProvider, ownerId, status: 'waiting', controller, createdAt: Date.now() };
  flows.set(id, flow);

  void runLoopbackAuth({ authorizeBase: DROPBOX_AUTHORIZE, clientId: key, scope: DROPBOX_SCOPE, extraParams: { token_access_type: 'offline' }, openBrowser: DEPS.openBrowser, signal: controller.signal })
    .then(async ({ code, codeVerifier, redirectUri }) => {
      const tok = await exchangeDropboxCode({ clientId: key, code, codeVerifier, redirectUri, transport: DEPS.transport });
      const connectionId = await storeCloudConnection(ownerId, provider as CloudProvider, { refresh_token: tok.refreshToken ?? '', client_id: key, scope: tok.scope ?? DROPBOX_SCOPE });
      const account = tok.accessToken ? await dropboxAccountEmail(tok.accessToken, DEPS.transport).catch(() => null) : null;
      const live = flows.get(id);
      if (!live) return; // cancelled meanwhile
      live.status = 'connected'; live.connectionId = connectionId; live.account = account;
    })
    .catch((e: unknown) => {
      const live = flows.get(id);
      if (!live) return;
      live.status = 'error'; live.error = e instanceof Error ? e.message.slice(0, 160) : 'The sign-in did not finish';
    });
  return { flowId: id };
}

function own(flowId: unknown, ownerId: string): Flow {
  if (typeof flowId !== 'string' || !FLOW_ID.test(flowId)) throw new BackupError(404, 'not_found', 'That sign-in was not found');
  const f = flows.get(flowId);
  if (!f || f.ownerId !== ownerId) throw new BackupError(404, 'not_found', 'That sign-in was not found');
  return f;
}

/** Where the connect is now. Once connected, the connectionId is handed to Add a place. */
export function pollCloudConnect(flowId: unknown, ownerId: string): { status: Status; connectionId?: string; account?: string | null; error?: string } {
  const f = own(flowId, ownerId);
  if (f.status === 'connected') { flows.delete(f.id); return { status: 'connected', connectionId: f.connectionId, account: f.account ?? null }; }
  if (f.status === 'error') { const error = f.error; flows.delete(f.id); return { status: 'error', error }; }
  return { status: 'waiting' };
}

/** The owner pressed Cancel: stop waiting and free the loopback port. */
export function cancelCloudConnect(flowId: unknown, ownerId: string): { cancelled: true } {
  const f = own(flowId, ownerId);
  try { f.controller.abort(); } catch { /* ignore */ }
  flows.delete(f.id);
  return { cancelled: true };
}
