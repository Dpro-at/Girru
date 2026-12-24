/**
 * Secret-less OAuth for the cloud backup destinations (BACKUP-02 cloud phase).
 * The owner brings their own provider app (BYOC); Girru runs an authorization-code
 * flow with PKCE and a loopback redirect, entirely on 127.0.0.1, and never needs a
 * client secret. Built generic so Dropbox (now) and Google Drive (next) reuse it;
 * the caller supplies the provider's authorize endpoint and exchanges the code.
 *
 *  - PKCE (RFC 7636): a random code_verifier, its S256 challenge goes out, the
 *    verifier is returned so the caller can exchange the code. No secret anywhere.
 *  - The redirect lands on a tiny http server bound to 127.0.0.1 on a FIXED port
 *    (the owner registers `http://localhost:<port>/` once when making their app),
 *    so there is a stable redirect URI to register and nothing listens off-box.
 *  - state is random and checked, so only the flow we started is accepted.
 *  - The browser is opened through a seam (default: the OS "open") and the token
 *    HTTP goes through the caller, so a test drives the whole flow with no network
 *    and no real browser.
 *
 * It returns the raw authorization code plus the verifier and redirect URI; turning
 * that into tokens is the provider adapter's job (dropbox-client.ts), so no token
 * or secret is ever seen or logged here.
 */
import http from 'node:http';
import { execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';

/** The loopback port the owner registers as their app's redirect URI. rclone uses 53682; we follow it. */
export const LOOPBACK_PORT = 53682;
export const LOOPBACK_HOST = '127.0.0.1';
/** What the owner registers in their provider app, and what we send as redirect_uri (exact match both ways). */
export const REDIRECT_URI = `http://localhost:${LOOPBACK_PORT}/`;

/** Open a URL in the owner's browser. The one seam a test replaces to simulate the redirect. */
export type OpenBrowser = (url: string) => void;
export const systemOpenBrowser: OpenBrowser = (url) => {
  const [cmd, args] = process.platform === 'darwin' ? ['open', [url]]
    // Not through cmd.exe: it reads the & between two parameters as the start of another command.
    : process.platform === 'win32' ? ['rundll32.exe', ['url.dll,FileProtocolHandler', url]]
    : ['xdg-open', [url]];
  execFile(cmd, args, { windowsHide: true }, () => { /* best effort; the owner can also paste the URL */ });
};

export interface LoopbackAuthInput {
  /** The provider's authorize endpoint, e.g. https://www.dropbox.com/oauth2/authorize */
  authorizeBase: string;
  clientId: string;
  scope: string;
  /** A way back of its own, http://127.0.0.1:<port>/<path>; only that path is answered. Default: REDIRECT_URI. */
  path?: string;
  /** Extra authorize params, e.g. { token_access_type: 'offline' } for a refresh token. */
  extraParams?: Record<string, string>;
  openBrowser?: OpenBrowser;
  /** Give up (and free the port) after this long with no redirect. Default 5 minutes. */
  timeoutMs?: number;
  /** Abort the flow (owner pressed Cancel): closes the server and rejects. */
  signal?: AbortSignal;
  /** Tests only: listen on another port (0 = any free one) so parallel test files never share 53682. */
  port?: number;
}
export interface LoopbackAuthResult {
  code: string;
  codeVerifier: string;
  redirectUri: string;
}

const b64url = (b: Buffer) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** A friendly page the owner sees in the browser after approving, so they know to come back. */
const DONE_PAGE = '<!doctype html><meta charset="utf-8"><title>Connected</title><body style="font:16px system-ui;padding:3rem;text-align:center">You can close this window and go back to Girru.</body>';

/**
 * Run the loopback PKCE authorize step: open the browser, wait for the redirect on
 * 127.0.0.1, and return the code + verifier. Never sees a token; never logs.
 */
export function runLoopbackAuth(input: LoopbackAuthInput): Promise<LoopbackAuthResult> {
  const open = input.openBrowser ?? systemOpenBrowser;
  const codeVerifier = b64url(randomBytes(64));
  const challenge = b64url(createHash('sha256').update(codeVerifier).digest());
  const state = b64url(randomBytes(24));

  const port = input.port ?? LOOPBACK_PORT;
  let redirectUri = REDIRECT_URI;
  return new Promise<LoopbackAuthResult>((resolve, reject) => {
    let settled = false;
    const server = http.createServer();
    const finish = (err: Error | null, result?: LoopbackAuthResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (input.signal) input.signal.removeEventListener('abort', onAbort);
      try { server.close(); } catch { /* already closing */ }
      if (err) reject(err); else resolve(result!);
    };
    const onAbort = () => finish(new Error('The sign-in was cancelled'));
    const timer = setTimeout(() => finish(new Error('The sign-in timed out — try Connect again')), input.timeoutMs ?? 300_000);

    if (input.signal) {
      if (input.signal.aborted) { finish(new Error('The sign-in was cancelled')); return; }
      input.signal.addEventListener('abort', onAbort, { once: true });
    }

    server.on('request', (req, res) => {
      let query: URLSearchParams;
      try {
        const at = new URL(req.url ?? '/', redirectUri); query = at.searchParams;
        if (input.path !== undefined && at.pathname !== `/${input.path}`) { res.writeHead(404); res.end(); return; }
      } catch { res.writeHead(400); res.end(); return; }
      // Only the redirect we expect, carrying our state, is honoured. Anything else gets a bare 404.
      if (!query.has('code') && !query.has('error')) { res.writeHead(404); res.end(); return; }
      // On a way back of its own, a request without our state is not the company's: it cannot stop the sign-in.
      if (input.path !== undefined && (req.method !== 'GET' || query.get('state') !== state)) { res.writeHead(400); res.end(); return; }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(DONE_PAGE);
      if (query.get('state') !== state) { finish(new Error('The sign-in could not be verified — try again')); return; }
      const providerError = query.get('error');
      if (providerError) { finish(new Error('The provider refused the sign-in')); return; }
      const code = query.get('code') ?? '';
      if (!code) { finish(new Error('The provider returned no code — try again')); return; }
      finish(null, { code, codeVerifier, redirectUri });
    });
    server.on('error', (e) => finish(e instanceof Error ? e : new Error('The sign-in server could not start')));

    server.listen(port, LOOPBACK_HOST, () => {
      // Confirm we really got the fixed loopback port; a mismatch would break the registered redirect URI.
      const addr = server.address() as AddressInfo | null;
      if (!addr || (port !== 0 && addr.port !== port)) { finish(new Error('The sign-in port is busy — close other apps and try again')); return; }
      if (port !== LOOPBACK_PORT) redirectUri = `http://localhost:${addr.port}/`;
      if (input.path !== undefined) redirectUri = `http://${LOOPBACK_HOST}:${addr.port}/${input.path}`;
      const u = new URL(input.authorizeBase);
      u.searchParams.set('client_id', input.clientId);
      u.searchParams.set('response_type', 'code');
      u.searchParams.set('redirect_uri', redirectUri);
      u.searchParams.set('code_challenge', challenge);
      u.searchParams.set('code_challenge_method', 'S256');
      u.searchParams.set('state', state);
      if (input.scope) u.searchParams.set('scope', input.scope);
      for (const [k, v] of Object.entries(input.extraParams ?? {})) u.searchParams.set(k, v);
      try { open(u.toString()); } catch { finish(new Error('The browser could not be opened')); }
    });
  });
}
