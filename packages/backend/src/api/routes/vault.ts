/**
 * Girru Vault API (VAULT-01, QSL-01 Q10). Owner only (auth gate prefix /api/vault).
 * Routes that hand a secret, a recovery code or a Touch ID key to the page answer only on
 * this computer (loopback). Agents never use these routes: they go through the agent tool
 * (tools/vault.ts) or, for coding apps on MCP, /api/vault/mcp, where the gate applies.
 *
 *   GET    /api/vault                       status (+ waiting asks, locked notice)
 *   POST   /api/vault/setup                 { passphrase, touchId } → { code, quickKey }   (this computer)
 *   POST   /api/vault/unlock                { passphrase } | { quickKey }
 *   POST   /api/vault/recover               { code, passphrase }
 *   POST   /api/vault/lock                  { reason: 'sleep' } when the computer goes to sleep
 *   POST   /api/vault/delete                { confirmation: "DELETE" }
 *   GET    /api/vault/items                 list (names, kinds, hints; never secrets)
 *   POST   /api/vault/items                 { name, kind, fields, secret, note }
 *   PUT    /api/vault/items/:id             same fields, all optional
 *   POST   /api/vault/items/:id/trash       { trashed }
 *   DELETE /api/vault/items/:id             forever (only from the Trash)
 *   POST   /api/vault/items/:id/copy        → { value }                                    (this computer)
 *   POST   /api/vault/items/:id/show        { passphrase } | { quickKey } → { secret }     (this computer)
 *   PUT    /api/vault/items/:id/agents      { agentId, mode: use | ask | null }
 *   GET    /api/vault/items/:id/uses
 *   POST   /api/vault/items/:id/check       checks an AI key with its provider (only when the owner clicks)
 *   GET    /api/vault/asks · POST /api/vault/asks/:id { answer, passphrase?, quickKey? }
 *   PUT    /api/vault/settings              { lockMinutes, lockOnSleep }
 *   POST   /api/vault/touch-id              { on } → { quickKey }                          (this computer)
 *   POST   /api/vault/passphrase            { old, new }
 *   POST   /api/vault/recovery-code         → { code }                                     (this computer)
 *   GET    /api/vault/address · GET/POST /api/vault/people · DELETE /api/vault/people/:id
 *   POST   /api/vault/items/:id/share       { people, canSee } → share files
 *   POST   /api/vault/items/:id/share/stop  { person } → share file
 *   POST   /api/vault/receive               { file } · POST /api/vault/items/:id/keep { keep }
 *   GET    /api/vault/import · POST /api/vault/import { sources, keepAgents }
 *   GET    /api/vault/agents                agents to pick from (+ "Coding apps (MCP)")
 *   GET    /api/vault/kept-keys             Settings keys that are also in the Vault
 *   POST   /api/vault/mcp                   { operation, ... } coding apps on MCP, as the agent "mcp"
 */
import { keyCheckRequest } from '../../llm/provider-registry.js';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { getUserIdFromRequest } from '../../auth/jwt.js';
import { isLoopbackPeer } from '../../auth/setup-token.js';
import { handleError } from '../error-handler.js';
import { all, sql } from '../../repositories/sql-steps.js';
import * as S from '../../vault/store.js';
import * as G from '../../vault/gate.js';
import * as H from '../../vault/share.js';
import { bringKeys, findKeys, keptInVault } from '../../vault/import.js';
import { useHttp } from '../../vault/use.js';
import { forgetHeldKeys, vaultNames } from '../../services/store-providers.js';
import { backgroundEnabled } from '../../config/background.js';

const STATUS: Record<string, number> = { no_vault: 404, exists: 409, locked: 423, wrong_passphrase: 403, wait: 429, weak_passphrase: 400, bad_code: 403, not_found: 404, bad_input: 400, damaged: 422, quick_expired: 403, refused: 422, not_allowed: 403 };
let timer: NodeJS.Timeout | null = null;

export async function vaultRoutes(fastify: FastifyInstance) {
  // The idle lock clears the key from memory between requests. With background work off (RUN-ISO F2) there is no
  // timer: every use still checks the idle time first and locks (store.ts), so the Vault never answers when idle.
  if (!timer && backgroundEnabled()) { timer = setInterval(() => { try { S.lockIfIdle(); } catch { /* ignore */ } }, 15_000); timer.unref(); }
  const fail = (reply: FastifyReply, err: unknown) => err instanceof S.VaultError
    ? reply.code(STATUS[err.code] ?? 400).send({ error: err.message, code: err.code, ...(err.until ? { until: new Date(err.until).toISOString() } : {}) })
    : handleError(reply, err, 'internal', '[Vault] request failed');
  const here = (request: FastifyRequest, reply: FastifyReply) => {
    if (isLoopbackPeer(request.raw.socket?.remoteAddress)) return true;
    void reply.code(403).send({ error: 'Open this on the computer itself.', code: 'this_computer_only' }); return false;
  };
  type R = FastifyRequest<{ Params: { id: string }; Body: Record<string, unknown> | undefined }>;
  const route = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, fn: (r: R, reply: FastifyReply) => unknown, local = false) =>
    fastify.route({ method, url, bodyLimit: url.endsWith('/receive') ? 512_000 : 300_000, async handler(request, reply) {
      try { getUserIdFromRequest(request); if (local && !here(request, reply)) return; return await fn(request as R, reply); } catch (err) { return fail(reply, err); }
    } });
  const b = (r: R) => (r.body && typeof r.body === 'object' ? r.body : {});

  route('GET', '/api/vault', () => ({ ...S.vaultStatus(), asks: S.isUnlocked() ? G.listAsks().length : 0, lockedNotice: G.lockedNotice() }));
  route('POST', '/api/vault/setup', async (r) => S.setupVault(b(r).passphrase, { touchId: b(r).touchId === true }), true);
  route('POST', '/api/vault/unlock', async (r) => {
    if (b(r).quickKey !== undefined) S.unlockQuick(b(r).quickKey); else await S.unlockVault(b(r).passphrase);
    G.clearLockedNotice(); return { unlocked: true };
  });
  route('POST', '/api/vault/recover', async (r) => { await S.recoverVault(b(r).code, b(r).passphrase); return { unlocked: true }; });
  // By hand: everything locks, the keys kept ready for model providers too. Going to sleep locks the Vault only.
  route('POST', '/api/vault/lock', (r) => { S.lock(); if (b(r).reason !== 'sleep') forgetHeldKeys(); return { unlocked: false }; });
  route('POST', '/api/vault/delete', (r) => { S.deleteVault(b(r).confirmation); return { deleted: true }; }, true);

  route('GET', '/api/vault/items', () => ({ items: S.listItems().map(view) }));
  route('POST', '/api/vault/items', (r) => ({ item: view(S.addItem(b(r))) }));
  route('PUT', '/api/vault/items/:id', (r) => ({ item: view(S.editItem(r.params.id, b(r))) }));
  route('POST', '/api/vault/items/:id/trash', (r) => ({ item: view(S.trashItem(r.params.id, b(r).trashed !== false)) }));
  route('DELETE', '/api/vault/items/:id', (r) => { S.deleteItemForever(r.params.id); return { deleted: true }; });
  route('POST', '/api/vault/items/:id/copy', (r) => {
    const d = S.getDetails(r.params.id);
    if (d.received && !d.received.canSee) throw new S.VaultError('not_allowed', 'This shared item can be used, not seen');
    const sec = S.readSecret(r.params.id); const field = typeof b(r).field === 'string' ? String(b(r).field) : S.SECRET_FIELDS[d.kind][0];
    if (!S.SECRET_FIELDS[d.kind].includes(field)) throw new S.VaultError('bad_input', 'No such field');
    S.logUse({ itemId: r.params.id, agentId: 'owner', action: 'copy', how: 'owner' });
    return { value: sec[field] ?? '' };
  }, true);
  route('POST', '/api/vault/items/:id/show', async (r) => {
    const d = S.getDetails(r.params.id);
    if (d.received && !d.received.canSee) throw new S.VaultError('not_allowed', 'This shared item can be used, not seen');
    await S.confirmOwner({ passphrase: b(r).passphrase, quickKey: b(r).quickKey });
    S.logUse({ itemId: r.params.id, agentId: 'owner', action: 'show', how: 'owner' });
    return { secret: S.readSecret(r.params.id) };
  }, true);
  route('PUT', '/api/vault/items/:id/agents', (r) => ({ item: view({ ...G.setAgentGrant(r.params.id, b(r).agentId, b(r).mode ?? null), id: r.params.id, hint: '' }) }));
  route('GET', '/api/vault/items/:id/uses', (r) => { S.getDetails(r.params.id); return { uses: S.readUses(r.params.id, 100) }; });
  route('POST', '/api/vault/items/:id/check', async (r) => {
    const d = S.getDetails(r.params.id); if (d.kind !== 'aikey') throw new S.VaultError('bad_input', 'Only AI keys can be checked');
    const host = S.worksWithHost(d); if (!host) throw new S.VaultError('bad_input', 'Pick the provider first');
    const key = S.readSecret(r.params.id).key ?? '';
    const { path, headers } = keyCheckRequest(d.fields.provider, key);
    try { const res = await fetch(`https://${host}${path}`, { headers, redirect: 'manual', signal: AbortSignal.timeout(15_000) }); return { works: res.ok, status: res.status }; }
    catch { return { works: false, status: 0 }; }
  });

  route('GET', '/api/vault/asks', () => ({ asks: G.listAsks() }));
  route('POST', '/api/vault/asks/:id', async (r) => {
    let confirmed = false;
    if (b(r).answer === 'show') { await S.confirmOwner({ passphrase: b(r).passphrase, quickKey: b(r).quickKey }); confirmed = true; }
    return G.answerAsk(r.params.id, b(r).answer, confirmed);
  });
  route('PUT', '/api/vault/settings', (r) => { S.setLockSettings(b(r)); return S.vaultStatus(); });
  route('POST', '/api/vault/touch-id', (r) => (b(r).on === true ? { quickKey: S.turnOnQuickUnlock() } : (S.turnOffQuickUnlock(), { quickKey: null })), true);
  route('POST', '/api/vault/passphrase', async (r) => { await S.changePassphrase(b(r).old, b(r).new); return { changed: true }; });
  route('POST', '/api/vault/recovery-code', async () => S.newRecoveryCode(), true);

  route('GET', '/api/vault/address', () => H.myAddress());
  route('GET', '/api/vault/people', () => ({ people: H.listPeople().map((p) => ({ ...p, fingerprint: H.showFp(p.fp) })) }));
  route('POST', '/api/vault/people', (r) => ({ person: H.addPerson({ address: b(r).address, name: b(r).name, kind: b(r).kind }) }));
  route('DELETE', '/api/vault/people/:id', (r) => { H.removePerson(r.params.id); return { removed: true }; });
  route('POST', '/api/vault/items/:id/share', (r) => ({ files: H.shareItem(r.params.id, b(r).people, b(r).canSee) }));
  route('POST', '/api/vault/items/:id/share/updates', (r) => ({ files: H.shareUpdates(r.params.id) }));
  route('POST', '/api/vault/items/:id/share/stop', (r) => ({ file: H.stopSharing(r.params.id, b(r).person) }));
  route('POST', '/api/vault/receive', (r) => H.receiveShare(b(r).file));
  route('POST', '/api/vault/items/:id/keep', (r) => { H.decideShared(r.params.id, b(r).keep); return { done: true }; });

  route('GET', '/api/vault/import', async () => ({ found: await findKeys() }));
  route('POST', '/api/vault/import', async (r) => bringKeys(b(r).sources, b(r).keepAgents));
  route('GET', '/api/vault/agents', async () => {
    let rows: Array<{ id: string; name: string }> = [];
    try { rows = await sql().read(all<{ id: string; name: string }>('SELECT id, name FROM agents_config ORDER BY name')); } catch { rows = []; }
    return { agents: [...rows.map((a) => ({ id: a.id, name: a.name || a.id })), { id: S.MCP_AGENT, name: 'Coding apps (MCP)' }, ...await vaultNames()] };
  });
  route('GET', '/api/vault/kept-keys', () => ({ providers: keptInVault() }));

  // Coding apps on MCP act as the agent "mcp": the same gate as any agent.
  route('POST', '/api/vault/mcp', async (r) => {
    const a = b(r);
    // A fixed table of operations; every one goes through the Vault's own gate (G.*) for the agent "mcp".
    const ops: Record<string, () => unknown> = {
      status: () => { const s = S.vaultStatus(); return { exists: s.exists, unlocked: s.unlocked }; },
      ask_unlock: () => { G.authorizeUse(S.MCP_AGENT, '', 'unlock'); return { asked: !S.isUnlocked() }; },
      list: () => S.isUnlocked() ? { items: G.itemsForAgent(S.MCP_AGENT, S.listItems()) } : { locked: true, items: [] },
      use_http: () => useHttp(S.MCP_AGENT, { itemId: a.itemId, url: a.url, method: a.method, headers: a.headers, body: a.body, purpose: a.purpose }),
      request_reveal: () => { const x = G.requestReveal(S.MCP_AGENT, a.itemId, a.purpose); return x.ok ? { ok: true, secret: x.secret } : x; },
    };
    const run = typeof a.operation === 'string' && Object.hasOwn(ops, a.operation) ? ops[a.operation] : undefined;
    if (!run) throw new S.VaultError('bad_input', 'Unknown operation');
    return run();
  });
}

function view(i: S.ItemView) {
  return { id: i.id, name: i.name, kind: i.kind, fields: i.fields, note: i.note, hint: i.hint, agents: i.agents, createdAt: i.createdAt, updatedAt: i.updatedAt,
    trashedAt: i.trashedAt, importedFrom: i.importedFrom, shared: i.shared, received: i.received, host: S.worksWithHost(i) };
}
