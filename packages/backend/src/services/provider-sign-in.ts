/**
 * The owner signs in to a model provider on the company's page (board MP7).
 *
 * One sign-in runs at a time. `start` needs the Vault open, so nobody signs in for nothing; the page
 * opens in the browser of this computer. When the company answered, the screen calls `finish`, which
 * sends the test message and puts the sign-in into the Vault. Until then nothing is saved, and a
 * sign-in that is not kept is ended at the company again.
 *
 * Each company has its own way back (http://127.0.0.1:53682/<company>). The company checks that
 * address, so one company cannot pass off its page as the way in to another one.
 */
import type { ProviderManifest } from '../llm/store-providers/manifest.js';
import { exchangeCode, scopeOf, startDevice, waitForDevice, type Tokens } from '../llm/store-providers/sign-in.js';
import { runLoopbackAuth, systemOpenBrowser, type OpenBrowser } from './net/oauth-loopback.js';
import * as P from './store-providers.js';

interface Flow { id: string; m: ProviderManifest; state: 'waiting' | 'ready' | 'failed'; code: string | null; page: string | null; tokens: Tokens | null; stop: AbortController; end: NodeJS.Timeout | null; finishing: Promise<P.ProviderView> | null }
export interface SignInView { state: Flow['state']; code: string | null }
const KEEP_MS = 10 * 60_000;
let flow: Flow | null = null;
let deps: { open: OpenBrowser; port?: number } = { open: systemOpenBrowser };
/** Tests only: a stand-in for the browser, and another port. */
export function setSignInForTests(d: Partial<typeof deps> | null): void { drop(); deps = d ? { ...deps, ...d } : { open: systemOpenBrowser }; }

const viewOf = (f: Flow): SignInView => ({ state: f.state, code: f.state === 'waiting' ? f.code : null });
/** Stops the running sign-in; what the company already gave is given back. */
function drop(): void {
  const f = flow; flow = null;
  if (!f) return;
  f.stop.abort(); if (f.end) clearTimeout(f.end);
  if (f.tokens && !f.finishing) P.giveBack(f.m, f.tokens);
}
const mine = (id: string): Flow => (flow && flow.id === id ? flow : P.refuse(404, 'not_found', 'No sign-in is running'));

export async function start(id: string, version: unknown): Promise<SignInView> {
  const m = await P.readyToSignIn(id, version);
  drop();
  const f: Flow = { id, m, state: 'waiting', code: null, page: null, tokens: null, stop: new AbortController(), end: null, finishing: null };
  flow = f;
  const s = m.api.auth.signIn!;
  const done = (tokens: Tokens) => {
    if (flow !== f) { P.giveBack(m, tokens); return; } // cancelled meanwhile
    f.tokens = tokens; f.state = 'ready';
    f.end = setTimeout(() => { if (flow === f && !f.finishing) drop(); }, KEEP_MS); f.end.unref();
  };
  const failed = () => { f.state = 'failed'; };
  if (s.flow === 'browser') {
    void runLoopbackAuth({ authorizeBase: s.authorizeUrl!, clientId: s.clientId, scope: scopeOf(m), path: id, port: deps.port, signal: f.stop.signal, openBrowser: (url) => { f.page = url; deps.open(url); } })
      .then((x) => exchangeCode(m, x)).then(done).catch(failed);
    return viewOf(f);
  }
  try {
    const d = await startDevice(m, f.stop.signal);
    f.code = d.userCode; f.page = s.pageUrl!;
    void waitForDevice(m, d, f.stop.signal).then(done).catch(failed);
  } catch { failed(); }
  return viewOf(f);
}
export const status = (id: string): SignInView => (flow?.id === id ? viewOf(flow) : { state: 'failed', code: null });
export function openPage(id: string): SignInView { const f = mine(id); if (f.state === 'waiting' && f.page) deps.open(f.page); return viewOf(f); }
export function cancel(id: string): void { if (flow?.id === id && !flow.finishing) drop(); }
/** The company allowed it: test message, Vault, on. A locked Vault keeps the sign-in waiting; any other problem gives it back. */
export function finish(id: string): Promise<P.ProviderView> {
  const f = mine(id);
  if (f.state !== 'ready' || !f.tokens) return P.refuse(409, 'bad_input', 'The sign-in is not finished');
  return f.finishing ??= P.saveSignIn(id, f.m, f.tokens).then((v) => { f.tokens = null; if (flow === f) drop(); return v; }, (err) => {
    f.finishing = null;
    if (flow !== f) { if (f.tokens) P.giveBack(f.m, f.tokens); } // another sign-in took over
    else if (!(err instanceof P.ProviderActionError && err.code === 'provider_vault_locked')) drop();
    throw err;
  });
}
