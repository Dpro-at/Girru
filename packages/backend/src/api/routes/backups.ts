/**
 * Backups (BACKUP-01): Settings › Backups and the workspace_backups MCP tool.
 * Owner only (auth gate tier 'owner' for /api/backups).
 *
 *   GET    /api/backups              status: folder, when it runs, what it keeps, the list
 *   POST   /api/backups              { kind?: 'manual' | 'before-update' } back up now
 *   PUT    /api/backups/folder       { folder } where backups are kept (outside the data folder)
 *   POST   /api/backups/:id/restore  backs up first, then restarts into that backup
 *   POST   /api/backups/:id/show     shows the backup in Finder / Explorer
 *   DELETE /api/backups/:id          deletes one backup
 *   GET    /api/backups/join         a new computer: which of the owner's computers it can bring the work from
 *   POST   /api/backups/join         { deviceId, confirmed } bring the work from that computer through "Your work online"
 *   PUT    /api/backups/destinations/:destId/folder { folder } where that place keeps backups (checked before saved)
 *   GET    /api/backups/online       REMOTE-DB-01: is the work kept online, last sent / received, waiting changes, problem
 *   POST   /api/backups/online       { placeId, password? } keep the work online on the owner's server (SFTP) or folder; with the Girru password the key comes from it
 *   POST   /api/backups/online/send  send what is waiting and look for other computers' changes now
 *   DELETE /api/backups/online       stop keeping it online (the work here stays as it is)
 *   POST   /api/backups/online/check { placeId } DB2: sign in, can Girru write there, can the sign-in do everything
 *   POST   /api/backups/online/own-user { placeId } DB2: make the Girru-only user; returns its new place id
 *   POST   /api/backups/online/schedules-here  this computer runs the scheduled work from now on
 *   POST   /api/backups/online/full-copy DB2 step 3: put the first (or a fresh) locked full copy on the server
 *   GET    /api/backups/online/recovery-key DB2 step 4: the key, to keep safe (owner only)
 *   POST   /api/backups/online/unlock { placeId, password | key } DB4 1b: no other computer is on; open the work with the Girru password (or an older recovery key)
 *   POST   /api/backups/recovery-code/ask  an agent asks the owner to make a recovery code (opens the sheet; the code is never sent to it)
 *   POST   /api/backups/bring/find { folder }  RC4: the Girru backups in a folder picked on this computer
 *   POST   /api/backups/bring { folder, id }   RC4: copy one in, checked part by part; the restore then needs the code
 */
import { getTranslator } from '../../i18n/index.js';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { execFile } from 'node:child_process';
import { getUserIdFromRequest } from '../../auth/jwt.js';
import { isLoopbackPeer } from '../../auth/setup-token.js';
import { dbDriver } from '../../db/pg/config.js';
import { handleError } from '../error-handler.js';
import { requestRestart } from '../restart-request.js';
import { BackupError, backUpNow, backupStatus, deleteBackup, getBackup, requestRestore, requestRestoreWithRecoveryCode, setBackupsFolder, setBackupKeepDays, type BackupKind, bringBackup, findBackupsIn } from '../../services/backups.js';
import { addDestination, listDestinations, pushToDestination, removeDestination, setDestinationFolder, testDestination, testDestinationConfig } from '../../services/backup-destinations.js';
import { askOwnerForRecoveryCode, createRecoveryCode, recoveryStatus } from '../../services/backup-recovery.js';
import { startCloudConnect, pollCloudConnect, cancelCloudConnect } from '../../services/cloud-connect.js';
import { listSshHostsWithKey } from '../../discovery/service.js';

const POSTGRES = { available: false, reason: 'On PostgreSQL, back up the database with pg_dump outside the app' };

export async function backupRoutes(fastify: FastifyInstance) {
  /* NEWPC-PLACES-01: the place list this computer opened with the Girru password (no sign-ins in it), kept 15 minutes for the place sign-in. */
  let openedPlaces: { at: number; list: import('../../services/account-places.js').AccountPlaces } | null = null;
  const placesMoved = () => { void import('../../services/account-places.js').then(m => m.placesChanged()).catch(() => undefined); };
  const fail = (reply: FastifyReply, err: unknown, what: string) => err instanceof BackupError
    ? reply.code(err.status).send({ error: err.message, code: err.code })
    : handleError(reply, err, 'internal', `[Backups] ${what} failed`);
  const sqliteOnly = (reply: FastifyReply) => { if (dbDriver() === 'postgres') { void reply.code(501).send({ ...POSTGRES, code: 'not_supported_on_postgres' }); return false; } return true; };

  fastify.get('/api/backups', async (request, reply) => {
    try { getUserIdFromRequest(request); return dbDriver() === 'postgres' ? POSTGRES : backupStatus(); } catch (err) { return fail(reply, err, 'Status'); }
  });

  fastify.post<{ Body: { kind?: unknown } | undefined }>('/api/backups', async (request, reply) => {
    try {
      getUserIdFromRequest(request);
      if (!sqliteOnly(reply)) return;
      const asked = request.body?.kind ?? 'manual';
      if (asked !== 'manual' && asked !== 'before-update') return reply.code(400).send({ error: 'kind must be manual or before-update', code: 'invalid_kind' });
      const kind: BackupKind = asked === 'before-update' ? 'before-update' : 'manual';
      return { backup: await backUpNow(kind) };
    } catch (err) { return fail(reply, err, 'Back up'); }
  });

  fastify.put<{ Body: { folder?: unknown } | undefined }>('/api/backups/folder', async (request, reply) => {
    try { getUserIdFromRequest(request); if (!sqliteOnly(reply)) return; return await setBackupsFolder(request.body?.folder); } catch (err) { return fail(reply, err, 'Folder'); }
  });

  fastify.put<{ Body: { keepDays?: unknown } | undefined }>('/api/backups/retention', async (request, reply) => {
    try { getUserIdFromRequest(request); if (!sqliteOnly(reply)) return; return await setBackupKeepDays(request.body?.keepDays); } catch (err) { return fail(reply, err, 'Retention'); }
  });

  // REMOTE-DB-01: the workspace kept online on the owner's own server.
  const MEMORY_LOCKED_WORDS = 'Memory encryption is on here, and its key stays on this computer, so your other computers could not read your memory. Your work is not kept online while it is on.';
  const online = async () => (await import('../../services/online/runtime.js')).onlineWorkspace();
  const onlineFail = (reply: FastifyReply, err: unknown, what: string) => {
    const code = err instanceof Error ? err.message.split(':')[0] : '';
    if (code === 'online_not_on') return reply.code(409).send({ error: 'Your work is not kept online', code });
    if (code === 'online_already_on') return reply.code(409).send({ error: 'Your work is already kept online', code });
    if (code === 'online_memory_encrypted') return reply.code(409).send({ error: MEMORY_LOCKED_WORDS, code });
    if (code === 'online_key_invalid') return reply.code(400).send({ error: 'That is not a recovery key. It has 13 groups of 4 letters and numbers.', code });
    if (code === 'online_wrong_key') return reply.code(400).send({ error: 'This recovery key does not open the work on that server.', code });
    if (code === 'online_no_full_copy') return reply.code(404).send({ error: 'No work is kept online in that server folder.', code });
    if (code === 'online_join_waiting_for_restart') return reply.code(409).send({ error: 'Start Girru again to finish opening your work.', code });
    if (code === 'online_place_invalid') return reply.code(400).send({ error: 'Choose your server', code });
    // KEEP-ONLINE: the Girru password that makes the key.
    if (code === 'account_password_wrong') return reply.code(400).send({ error: getTranslator('en')('server-backups.notYourGirruPassword'), code });
    if (code === 'account_password_wait') return reply.code(429).send({ error: getTranslator('en')('server-backups.tooManyTriesWait15'), code });
    if (code === 'account_password_locked') return reply.code(429).send({ error: getTranslator('en')('server-backups.tooManyTriesToday'), code });
    if (code === 'account_password_not_set') return reply.code(409).send({ error: getTranslator('en')('server-backups.setGirruPasswordFirst'), code });
    if (code === 'account_sign_in_required') return reply.code(409).send({ error: getTranslator('en')('server-backups.signInGirruAccountFirst'), code });
    return fail(reply, err, what);
  };
  fastify.get('/api/backups/online', async (request, reply) => {
    try {
      getUserIdFromRequest(request); if (!sqliteOnly(reply)) return;
      const { encryptedMemoryInUse } = await import('../../memory/encryption/server-mode.js');
      const raw = (await online()).view();
      // Kept online before memory encryption was turned on: nothing is sent now; say why.
      const v = raw.on && encryptedMemoryInUse() ? { ...raw, problem: 'online_memory_encrypted', problemAt: raw.problemAt ?? Date.now() } : raw;
      if (!v.placeId) return { ...v, place: null };
      const { onlinePlace } = await import('../../services/backup-destinations.js');
      const d = await onlinePlace(v.placeId).catch(() => null);
      return { ...v, place: d ? { id: d.id, label: d.label, type: d.type, where: d.type === 'sftp' ? `${d.config.username ? d.config.username + '@' : ''}${d.config.host ?? ''}` : (d.config.folder ?? '') } : null };
    } catch (err) { return onlineFail(reply, err, 'Online status'); }
  });
  /** KEEP-ONLINE: the key from the Girru password (this computer's own account sign-in checks it). */
  const workKey = async (request: FastifyRequest, password: unknown): Promise<Buffer> => {
    const { actorOf } = await import('../../auth/auth-gate.js');
    const actor = actorOf(request);
    if (!actor) throw new Error('account_sign_in_required');
    const { dproAccountRuntime } = await import('../../accounts/runtime.js');
    return dproAccountRuntime().workKey(actor, { password });
  };
  fastify.post<{ Body: { placeId?: unknown; password?: unknown } | undefined }>('/api/backups/online', async (request, reply) => {
    try {
      getUserIdFromRequest(request);
      if (!sqliteOnly(reply)) return;
      const placeId = request.body?.placeId;
      if (typeof placeId !== 'string') return reply.code(400).send({ error: 'Choose your server', code: 'invalid_place' });
      const { onlinePlace } = await import('../../services/backup-destinations.js');
      const { assertMemoryCanTravel } = await import('../../services/online/runtime.js');
      assertMemoryCanTravel();
      await onlinePlace(placeId);
      // With the Girru password the key comes from it (every computer of the owner opens it with the same password); without, a random key and its own recovery key, as before.
      if (request.body?.password !== undefined) {
        if (!isLoopbackPeer(request.raw.socket?.remoteAddress)) return reply.code(403).send({ error: 'Open this on the computer itself.', code: 'online_this_computer_only' });
        const on = await (await online()).turnOn(placeId, await workKey(request, request.body.password), 'password'); placesMoved(); return on;
      }
      const on = await (await online()).turnOn(placeId); placesMoved(); return on;
    } catch (err) { return onlineFail(reply, err, 'Keep online'); }
  });
  fastify.post('/api/backups/online/send', async (request, reply) => {
    try { getUserIdFromRequest(request); if (!sqliteOnly(reply)) return; const w = await online(); await w.roundNow(); return w.view(); } catch (err) { return onlineFail(reply, err, 'Send now'); }
  });
  // ONLINE-SCHEDULES-01: the scheduled work runs on one computer; the owner moves it to this one.
  fastify.post('/api/backups/online/schedules-here', async (request, reply) => {
    try { getUserIdFromRequest(request); if (!sqliteOnly(reply)) return; const w = await online(); w.runSchedulesHere(); void w.roundNow().catch(() => undefined); return w.view(); } catch (err) { return onlineFail(reply, err, 'Run schedules here'); }
  });
  fastify.post<{ Body: { placeId?: unknown } | undefined }>('/api/backups/online/check', async (request, reply) => {
    try {
      getUserIdFromRequest(request); if (!sqliteOnly(reply)) return;
      const placeId = request.body?.placeId;
      if (typeof placeId !== 'string') return reply.code(400).send({ error: 'Choose your server', code: 'invalid_place' });
      const { checkOnlinePlace } = await import('../../services/backup-destinations.js');
      return await checkOnlinePlace(placeId);
    } catch (err) { return onlineFail(reply, err, 'Check the server'); }
  });
  fastify.post<{ Body: { placeId?: unknown } | undefined }>('/api/backups/online/own-user', async (request, reply) => {
    try {
      const userId = getUserIdFromRequest(request); if (!sqliteOnly(reply)) return;
      const placeId = request.body?.placeId;
      if (typeof placeId !== 'string') return reply.code(400).send({ error: 'Choose your server', code: 'invalid_place' });
      const { makeOnlineUserPlace } = await import('../../services/backup-destinations.js');
      return await makeOnlineUserPlace(placeId, userId);
    } catch (err) { return onlineFail(reply, err, 'Make Girru user'); }
  });
  fastify.post('/api/backups/online/full-copy', async (request, reply) => {
    try { getUserIdFromRequest(request); if (!sqliteOnly(reply)) return; const { sendOnlineFullCopy } = await import('../../services/online/runtime.js'); await sendOnlineFullCopy(); return (await online()).view(); } catch (err) { return onlineFail(reply, err, 'Send your work'); }
  });
  fastify.post<{ Body: { placeId?: unknown; key?: unknown; password?: unknown } | undefined }>('/api/backups/online/unlock', async (request, reply) => {
    try {
      const userId = getUserIdFromRequest(request); if (!sqliteOnly(reply)) return;
      if (!isLoopbackPeer(request.raw.socket?.remoteAddress)) return reply.code(403).send({ error: 'Open this on the computer itself.', code: 'online_this_computer_only' });
      const { unlockWithRecoveryKey, unlockWithWorkKey } = await import('../../services/online/runtime.js');
      const r = request.body?.password !== undefined
        ? await unlockWithWorkKey(request.body?.placeId, await workKey(request, request.body.password), userId)
        : await unlockWithRecoveryKey(request.body?.placeId, request.body?.key, userId);
      return { undoId: r.undoId, restarting: requestRestart() };
    } catch (err) { return onlineFail(reply, err, 'Unlock'); }
  });
  /* NEWPC-PLACES-01: a new computer opens the owner's sealed place list with the Girru password, signs in to one
     place (the sign-in stays in this computer's vault) and then opens the work with the same password (online/unlock). */
  fastify.post<{ Body: { password?: unknown } | undefined }>('/api/backups/account-places/open', async (request, reply) => {
    try {
      const userId = getUserIdFromRequest(request); if (!sqliteOnly(reply)) return;
      if (!isLoopbackPeer(request.raw.socket?.remoteAddress)) return reply.code(403).send({ error: 'Open this on the computer itself.', code: 'online_this_computer_only' });
      void reply.header('Cache-Control', 'no-store');
      void userId;
      const { actorOf } = await import('../../auth/auth-gate.js'); const actor = actorOf(request);
      if (!actor) throw new Error('account_sign_in_required');
      const { dproAccountRuntime } = await import('../../accounts/runtime.js');
      const list = await dproAccountRuntime().accountPlaces(actor, { password: request.body?.password });
      openedPlaces = list ? { at: Date.now(), list } : null;
      const { describePlace, ONLINE_TYPES } = await import('../../services/backup-destinations.js');
      return { places: (list?.places ?? []).map(p => ({ id: p.id, type: p.type, label: p.label, where: describePlace(p as never), online: p.id === list?.online, canOpen: (ONLINE_TYPES as readonly string[]).includes(p.type), signIn: p.type === 'sftp' ? 'server' : 'none' })) };
    } catch (err) { return onlineFail(reply, err, 'Your places'); }
  });
  fastify.post<{ Body: { placeId?: unknown; password?: unknown; privateKey?: unknown; passphrase?: unknown } | undefined }>('/api/backups/account-places/adopt', async (request, reply) => {
    try {
      const userId = getUserIdFromRequest(request); if (!sqliteOnly(reply)) return;
      if (!isLoopbackPeer(request.raw.socket?.remoteAddress)) return reply.code(403).send({ error: 'Open this on the computer itself.', code: 'online_this_computer_only' });
      const b = request.body ?? {};
      const place = openedPlaces && Date.now() - openedPlaces.at < 15 * 60_000 ? openedPlaces.list.places.find(p => p.id === b.placeId) : undefined;
      if (!place) return reply.code(404).send({ error: getTranslator('en')('server-backups.typeGirruPasswordAgain'), code: 'places_not_open' });
      const secret: Record<string, string> = {};
      const text = (v: unknown, n: number) => typeof v === 'string' && v.length > 0 && v.length <= n ? v : '';
      if (place.type === 'sftp') {
        const password = text(b.password, 1024), privateKey = text(b.privateKey, 1 << 14), passphrase = text(b.passphrase, 1024);
        if (!password && !privateKey) return reply.code(400).send({ error: getTranslator('en')('server-backups.giveServerPasswordOrKey'), code: 'no_secret' });
        if (password) secret.password = password; if (privateKey) secret.privateKey = privateKey; if (passphrase) secret.passphrase = passphrase;
      }
      const { adoptOnlinePlace, checkOnlinePlace, removeDestination } = await import('../../services/backup-destinations.js');
      const id = await adoptOnlinePlace(userId, place as never, secret);
      try { await checkOnlinePlace(id); } catch (e) { await removeDestination(id).catch(() => undefined); throw e; }
      return { placeId: id };
    } catch (err) { return onlineFail(reply, err, 'Sign in to the place'); }
  });
  fastify.get('/api/backups/online/recovery-key', async (request, reply) => {
    try { getUserIdFromRequest(request); if (!sqliteOnly(reply)) return; if (!isLoopbackPeer(request.raw.socket?.remoteAddress)) return reply.code(403).send({ error: 'Open this on the computer itself.', code: 'online_this_computer_only' }); void reply.header('Cache-Control', 'no-store'); const { onlineRecoveryKey } = await import('../../services/online/runtime.js'); return { key: await onlineRecoveryKey() }; } catch (err) { return onlineFail(reply, err, 'Recovery key'); }
  });
  fastify.delete('/api/backups/online', async (request, reply) => {
    try { getUserIdFromRequest(request); if (!sqliteOnly(reply)) return; const off = await (await online()).turnOff(); placesMoved(); return off; } catch (err) { return onlineFail(reply, err, 'Stop online'); }
  });

  // Off-site destinations (BACKUP-02): the places encrypted backups are copied to.
  fastify.get('/api/backups/destinations', async (request, reply) => {
    try { getUserIdFromRequest(request); if (!sqliteOnly(reply)) return; return { destinations: await listDestinations() }; } catch (err) { return fail(reply, err, 'Destinations'); }
  });
  fastify.post<{ Body: unknown }>('/api/backups/destinations', async (request, reply) => {
    try { const owner = getUserIdFromRequest(request); if (!sqliteOnly(reply)) return; return { destination: await addDestination(request.body, owner) }; } catch (err) { return fail(reply, err, 'Add destination'); }
  });
  // Pre-flight: test a place from a not-yet-saved config (reaches it, keeps nothing).
  fastify.post<{ Body: unknown }>('/api/backups/destinations/test', async (request, reply) => {
    try { const owner = getUserIdFromRequest(request); if (!sqliteOnly(reply)) return; return await testDestinationConfig(request.body, owner); } catch (err) { return fail(reply, err, 'Test config'); }
  });
  // The owner's own SSH servers (from ~/.ssh/config discovery), to offer in the SFTP step.
  // Names and addresses only — never a key's contents.
  fastify.get('/api/backups/ssh-hosts', async (request, reply) => {
    try { const owner = getUserIdFromRequest(request); if (!sqliteOnly(reply)) return; return { hosts: await listSshHostsWithKey(owner) }; } catch (err) { return fail(reply, err, 'SSH hosts'); }
  });
  // Cloud "Connect" (BACKUP-02 cloud phase): bring-your-own-credentials, secret-less OAuth on
  // 127.0.0.1. Start opens the owner's browser; poll reports progress; cancel frees the port.
  // No token is ever in a response — only a flow id, a status, and an opaque connection id.
  fastify.post<{ Body: { provider?: unknown; appKey?: unknown; appSecret?: unknown } | undefined }>('/api/backups/cloud/connect', async (request, reply) => {
    try { const owner = getUserIdFromRequest(request); if (!sqliteOnly(reply)) return; return startCloudConnect(request.body?.provider, request.body?.appKey, owner, request.body?.appSecret); } catch (err) { return fail(reply, err, 'Connect start'); }
  });
  fastify.get<{ Params: { flowId: string } }>('/api/backups/cloud/connect/:flowId', async (request, reply) => {
    try { const owner = getUserIdFromRequest(request); if (!sqliteOnly(reply)) return; return pollCloudConnect(request.params.flowId, owner); } catch (err) { return fail(reply, err, 'Connect poll'); }
  });
  fastify.post<{ Params: { flowId: string } }>('/api/backups/cloud/connect/:flowId/cancel', async (request, reply) => {
    try { const owner = getUserIdFromRequest(request); if (!sqliteOnly(reply)) return; return cancelCloudConnect(request.params.flowId, owner); } catch (err) { return fail(reply, err, 'Connect cancel'); }
  });

  fastify.delete<{ Params: { destId: string } }>('/api/backups/destinations/:destId', async (request, reply) => {
    try { getUserIdFromRequest(request); if (!sqliteOnly(reply)) return; await removeDestination(request.params.destId); return { deleted: true }; } catch (err) { return fail(reply, err, 'Remove destination'); }
  });
  fastify.put<{ Params: { destId: string }; Body: { folder?: unknown } | undefined }>('/api/backups/destinations/:destId/folder', async (request, reply) => {
    try { getUserIdFromRequest(request); if (!sqliteOnly(reply)) return; return { destination: await setDestinationFolder(request.params.destId, request.body?.folder) }; } catch (err) { return fail(reply, err, 'Place folder'); }
  });
  fastify.post<{ Params: { destId: string } }>('/api/backups/destinations/:destId/test', async (request, reply) => {
    try { getUserIdFromRequest(request); if (!sqliteOnly(reply)) return; return await testDestination(request.params.destId); } catch (err) { return fail(reply, err, 'Test destination'); }
  });
  fastify.post<{ Params: { destId: string }; Body: { backupId?: unknown } | undefined }>('/api/backups/destinations/:destId/push', async (request, reply) => {
    try { getUserIdFromRequest(request); if (!sqliteOnly(reply)) return; const bid = typeof request.body?.backupId === 'string' ? request.body.backupId : undefined; return { destination: await pushToDestination(request.params.destId, bid) }; } catch (err) { return fail(reply, err, 'Push'); }
  });

  // A new computer brings the owner's work from the computer that allowed it (through "Your work online").
  const joinFail = (reply: FastifyReply, err: unknown) => {
    const m = err instanceof Error ? err.message : '';
    if (/^account_[a-z_]{1,60}$/.test(m)) return reply.code(409).send({ error: 'Your other computer could not be reached. Try again.', code: m });
    return fail(reply, err, 'Bring your data');
  };
  fastify.get('/api/backups/join', async (request, reply) => {
    try {
      getUserIdFromRequest(request);
      if (!sqliteOnly(reply)) return;
      const { actorOf } = await import('../../auth/auth-gate.js');
      const { dproAccountRuntime } = await import('../../accounts/runtime.js');
      const actor = actorOf(request);
      if (!actor) return reply.code(401).send({ error: 'Sign in first', code: 'unauthorized' });
      return { from: await dproAccountRuntime().joinSource(actor).catch(() => null) };
    } catch (err) { return joinFail(reply, err); }
  });
  fastify.post<{ Body: { deviceId?: unknown; confirmed?: unknown } | undefined }>('/api/backups/join', async (request, reply) => {
    try {
      getUserIdFromRequest(request);
      if (!sqliteOnly(reply)) return;
      const { actorOf } = await import('../../auth/auth-gate.js');
      const { dproAccountRuntime } = await import('../../accounts/runtime.js');
      const actor = actorOf(request);
      if (!actor) return reply.code(401).send({ error: 'Sign in first', code: 'unauthorized' });
      const r = await dproAccountRuntime().bringFromComputer(actor, request.body ?? {});
      return r.result === 'brought' ? { ...r, restarting: requestRestart() } : r;
    } catch (err) { return joinFail(reply, err); }
  });

  // QSL-01 Q5: the recovery code that opens the encrypted backups on any computer. Made and shown on
  // this computer only, once (never stored); asking again replaces it.
  fastify.get('/api/backups/recovery-code', async (request, reply) => {
    try { getUserIdFromRequest(request); return recoveryStatus(); } catch (err) { return fail(reply, err, 'Recovery code'); }
  });
  fastify.post('/api/backups/recovery-code', async (request, reply) => {
    try {
      getUserIdFromRequest(request);
      if (!isLoopbackPeer(request.raw.socket?.remoteAddress)) return reply.code(403).send({ error: 'Open this on the computer itself.', code: 'this_computer_only' });
      void reply.header('Cache-Control', 'no-store');
      return await createRecoveryCode();
    } catch (err) { return fail(reply, err, 'Recovery code'); }
  });
  // An agent (MCP) asks the owner to make a code: Settings › Backups opens the sheet. The agent never sees the code.
  fastify.post('/api/backups/recovery-code/ask', async (request, reply) => {
    try { getUserIdFromRequest(request); askOwnerForRecoveryCode(); return { asked: true }; } catch (err) { return fail(reply, err, 'Recovery code'); }
  });
  // RC4: bring a backup copied by hand from another computer (a folder picked on this computer).
  fastify.post<{ Body: { folder?: unknown } | undefined }>('/api/backups/bring/find', async (request, reply) => {
    try {
      getUserIdFromRequest(request);
      if (!sqliteOnly(reply)) return;
      if (!isLoopbackPeer(request.raw.socket?.remoteAddress)) return reply.code(403).send({ error: 'Open this on the computer itself.', code: 'this_computer_only' });
      return findBackupsIn(request.body?.folder);
    } catch (err) { return fail(reply, err, 'Find backups'); }
  });
  fastify.post<{ Body: { folder?: unknown; id?: unknown } | undefined }>('/api/backups/bring', async (request, reply) => {
    try {
      getUserIdFromRequest(request);
      if (!sqliteOnly(reply)) return;
      if (!isLoopbackPeer(request.raw.socket?.remoteAddress)) return reply.code(403).send({ error: 'Open this on the computer itself.', code: 'this_computer_only' });
      return { backup: await bringBackup(request.body?.folder, request.body?.id) };
    } catch (err) { return fail(reply, err, 'Bring a backup'); }
  });
  fastify.post<{ Params: { id: string }; Body: { code?: unknown } | undefined }>('/api/backups/:id/restore-with-code', async (request, reply) => {
    try {
      getUserIdFromRequest(request);
      if (!sqliteOnly(reply)) return;
      if (!isLoopbackPeer(request.raw.socket?.remoteAddress)) return reply.code(403).send({ error: 'Open this on the computer itself.', code: 'this_computer_only' });
      const { undoId } = await requestRestoreWithRecoveryCode(request.params.id, request.body?.code);
      return { restarting: requestRestart(), undoId };
    } catch (err) { return fail(reply, err, 'Restore'); }
  });
  fastify.post<{ Params: { id: string } }>('/api/backups/:id/restore', async (request, reply) => {
    try {
      getUserIdFromRequest(request);
      if (!sqliteOnly(reply)) return;
      const { undoId } = await requestRestore(request.params.id);
      return { restarting: requestRestart(), undoId };
    } catch (err) { return fail(reply, err, 'Restore'); }
  });

  fastify.post<{ Params: { id: string } }>('/api/backups/:id/show', async (request, reply) => {
    try {
      getUserIdFromRequest(request);
      const { dir } = getBackup(request.params.id);
      const [cmd, args] = process.platform === 'darwin' ? ['open', ['-R', dir]] : process.platform === 'win32' ? ['explorer', [dir]] : ['xdg-open', [dir]];
      execFile(cmd, args as string[], { windowsHide: true }, () => { /* nothing to report */ });
      return { shown: true };
    } catch (err) { return fail(reply, err, 'Show'); }
  });

  fastify.delete<{ Params: { id: string } }>('/api/backups/:id', async (request, reply) => {
    try { getUserIdFromRequest(request); deleteBackup(request.params.id); return { deleted: true }; } catch (err) { return fail(reply, err, 'Delete'); }
  });
}
