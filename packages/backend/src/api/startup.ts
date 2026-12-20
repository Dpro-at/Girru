import {isEncryptedMemoryServer} from '../memory/encryption/server-mode.js';
import { backendPath } from '../config/backend-root.js';
import path from 'node:path';
import { genvrRuntime } from '../config/genvr-runtime.js';
/**
 * Backend startup chain (moved out of server.ts so it can be tested).
 *
 * `initializeBackend(fastify)` runs every init step server.ts ran before
 * `listen`. With `AGENT_PLAYER_BACKGROUND=off` (RUN-ISO F2) it still
 * initializes everything the API needs, but starts no scheduler, timer,
 * watcher, probe or child process; see config/background.ts.
 */

import type { FastifyInstance } from 'fastify';
import { processScheduledNotifications } from '../services/notification-service.js';
import { config } from '../config/index.js';
import { backgroundEnabled } from '../config/background.js';
import { dataPathOr } from '../config/data-root.js';

export interface StartupSummary {
  background: boolean;
  skills: number;
  jobs: number;
  channels: number;
  dockerAvailable: boolean;
}

/** Background startup jobs and how `AGENT_PLAYER_BACKGROUND=off` handles each one. */
export const BACKGROUND_JOBS: ReadonlyArray<{ id: string; off: string }> = [
  { id: 'skills-watcher', off: 'skillsRegistry.watch() not called (skills are still loaded once)' },
  { id: 'cron-engine', off: 'CronEngine.scheduleJob records the job but creates no node-cron task' },
  { id: 'automatic-project-import', off: 'automatic project-file timer and startup catch-up not started' },
  { id: 'local-import-recovery', off: 'resumePendingImports not called (explicit owner import requests still work)' },
  { id: 'memory-jobs', off: 'weekly-summary/retention jobs not ensured or scheduled' },
  { id: 'evolution-scheduler', off: 'initializeEvolutionScheduler not called (and the cron engine guard)' },
  { id: 'agent-cron', off: 'startAgentCronService not called; registerAgentCron creates no task' },
  { id: 'task-run-recovery', off: 'startTaskRunRecovery not called (no timer, no recovery kick)' },
  { id: 'daily-backup', off: 'startDailyBackups not called (Back up now and before-update backups still work)' },
  { id: 'handoff-sweep', off: 'startHandoffSweep not called (no generated handoff notes for idle chats / ended task runs)' },
  { id: 'memory-bridge-sync', off: 'startMemoryBridgeSync not called (managed project files and back-flow only on owner request)' },
  { id: 'memory-files-sync', off: 'startMemoryFilesSync not called (exported memory files follow the database only on owner request)' },
  { id: 'login-pruning', off: 'startLoginRecordPruning not called' },
  { id: 'scheduled-notifications', off: '60 s interval not started' },
  { id: 'extension-stats', off: 'hourly interval not started' },
  { id: 'memory-consolidation', off: 'startScheduler not called' },
  { id: 'gateway-session-cleanup', off: 'SessionManager starts no 5 min cleanup interval' },
  { id: 'heartbeat-checks', off: 'HeartbeatMonitor starts no per-component interval' },
  { id: 'audit-flush', off: 'AuditLogger starts no 5 s flush interval (buffer is bounded instead)' },
  { id: 'camera-room-cleanup', off: 'module-level 5 min interval not started' },
  { id: 'storage-cleanup', off: 'startup storageManager.cleanup() skipped' },
  { id: 'docker-probe', off: 'docker --version / docker info not run (reported as not available)' },
  { id: 'desktop-cleanup', off: 'desktop_control hide_indicator not executed' },
  { id: 'extensions', off: 'extensionRunner.initialize and hot reload skipped' },
  { id: 'instance-identity-publish', off: 'publishInstanceIdentity not called' },
  { id: 'python-probe', off: 'python --version probes not run (server.ts)' },
  { id: 'phone-link', off: 'startPhoneLink not called (server.ts): no relay connection, no Wi-Fi listener; pairing opens no connection' },
];

export async function initializeBackend(fastify: FastifyInstance): Promise<StartupSummary> {
  // Explicit encrypted runtimes supply their already-selected runner/custody and start through
  // app hooks. Legacy bootstrap must not initialize defaults, replay a permissive ledger,
  // import agent notes, backfill vectors, or start plaintext projection/summary workers.
  if(isEncryptedMemoryServer(fastify))return{background:false,skills:0,jobs:0,channels:0,dockerAvailable:false};
  const background = backgroundEnabled();
  if (!background) console.log('[Server] AGENT_PLAYER_BACKGROUND=off: no schedulers, timers, watchers or probes\n');
  {
    // STORE-MAP-01: the memory switches are on by default; say which ones a variable turned off,
    // and (OPS9) which are past their removal date, so an old path does not live on unnoticed.
    const { memorySwitchStates } = await import('../services/memory-switches.js');
    const states = memorySwitchStates();
    const off = states.filter((s) => !s.on).map((s) => s.env);
    if (off.length) console.warn(`[Memory] switches turned off: ${off.join(', ')}`);
    const expired = states.filter((s) => s.expired).map((s) => s.env);
    if (expired.length) console.warn(`[Memory] switches past their removal date (remove the off path): ${expired.join(', ')}`);
  }

  // Initialize Database
  const { initializeDatabase, getDatabase } = await import('../db/index.js');
  const { dbDriver } = await import('../db/pg/config.js');
  await initializeDatabase();
  // Decorate Fastify instance with database for extensions to use. Extensions
  // are SQLite-only and off on PostgreSQL (Q-33), where no SQLite file is opened.
  if (dbDriver() !== 'postgres') fastify.decorate('db', getDatabase());
  // BACKUP-01: the owner's backup folder, so the agent tools' protected folders include it from the start.
  // BACKUP-02 (D4): the owner's "keep for" window, read once into the retention cache.
  { const b = await import('../services/backups.js'); await b.loadBackupsFolder(); await b.loadBackupKeepDays(); }
  console.log('[Server] ✅ Database initialized\n');

  // STORE-MAP-01 P3: project memory keys follow the switch (ids while on, slugs again when it goes off),
  // before anything reads memory. Refuse startup on failure: writers must not use a new
  // key mode while durable projection holds or project rows still use the old mode.
  const { moveProjectKeys } = await import('../memory/project-keys.js');
  await moveProjectKeys();
  // STORE-MAP-01 P3: the one list of departments and its ids (small tables; idempotent; before the first request).
  if ((await import('../services/store-p3.js')).storeP3Enabled()) {
    const { syncDepartments } = await import('../services/departments.js');
    await syncDepartments().catch((err) => console.warn('[Store P3] departments backfill failed:', (err as Error)?.message));
  }
  // STORE-MAP-01 P4 (D7): older coding-app notes into the one handoff table (idempotent; readers use it).
  if ((await import('../services/store-p4.js')).storeP4Enabled()) {
    const { copyAppHandoffs } = await import('../memory/bridge/store.js');
    await copyAppHandoffs().catch((err) => console.warn('[Store P4] handoff notes not copied:', (err as Error)?.message));
    // T7: each agent's PERSONALITY.md text into its one personality record (once; the file becomes a view).
    const { backfillPersonalityRecords, agentsWithoutRecordText } = await import('../services/personality-record.js');
    await backfillPersonalityRecords()
      .then(async (n) => { const left = await agentsWithoutRecordText(); if (n || left) console.log(`[Store P4] personality texts imported: ${n}, still without a text: ${left}`); })
      .catch((err) => console.warn('[Store P4] personality texts not imported:', (err as Error)?.message));
  }
  // STORE-MAP-01 P5: each agent's MEMORY.md (and its history) into its own drawer, once.
  if ((await import('../services/store-p5.js')).storeP5Enabled()) {
    const { importAllAgentMemory, agentsWithoutImportedMemory } = await import('../memory/agent-drawer.js');
    await importAllAgentMemory()
      .then(async (n) => { const left = await agentsWithoutImportedMemory(); if (n || left) console.log(`[Store P5] agent notes imported: ${n}, not yet imported: ${left}`); })
      .catch((err) => console.warn('[Store P5] agent notes not imported:', (err as Error)?.message));
  }

  // APPS-06: apps moved to the Girru Store keep their data under their Store table names (once, after a backup).
  try { await (await import('../services/legacy-app-tables.js')).moveLegacyAppTables(); }
  catch (err) { console.warn('[Server] Old app tables not moved:', (err as Error).message); }
  // CHANNELS-01: Telegram and Discord settings move to the agent-connect extension (once, after a backup).
  try { await (await import('../services/channel-carry-over.js')).carryOverChannels(); }
  catch (err) { console.warn('[Server] Old channel settings not moved:', (err as Error).message); }

  // Seed database in development mode
  if (process.env.NODE_ENV === 'development') {
    const { seedDatabase } = await import('../db/seed.js');
    await seedDatabase();
  }

  // Initialize Skills Registry
  const { getSkillsRegistry } = await import('../skills/registry.js');
  const skillsRegistry = getSkillsRegistry();
  // GenVR SDK skills first: an SDK skill wins over an older Girru copy of the same name.
  const genvr=genvrRuntime();
  await skillsRegistry.load([...(genvr?[path.join(genvr.packageDir,'skills')]:[]), backendPath('skills')]);
  if (background) skillsRegistry.watch(); // Enable hot reload
  console.log(`[Server] ✅ Loaded ${skillsRegistry.getAll().length} skills\n`);

  // Start cron engine (with background off it schedules nothing).
  const { getCronEngine } = await import('../scheduler/engine.js');
  const cronEngine = getCronEngine();
  await cronEngine.start();

  // Initialize Memory System
  const { getMemoryStorage } = await import('../memory/index.js');
  const memoryStorage = getMemoryStorage();
  await memoryStorage.initialize();
  console.log('[Server] ✅ Memory system initialized\n');

  // STORE-MAP-01 P9 (PRIV4): after a restore, every forget of the ledger is applied again
  // (the marker exists only when a ledger did; a failed replay runs on the next start).
  {
    const { replayPending, replayForgetLedger } = await import('../memory/forget-ledger.js');
    if (replayPending()) {
      await replayForgetLedger()
        .then((r) => console.log(`[Store P9] forget ledger re-applied: ${r.forgotten} forgotten again, ${r.failed} failed`))
        .catch((err) => console.warn('[Store P9] forget ledger not re-applied:', (err as Error)?.message));
    }
  }

  // Initialize Credentials System
  const { getCredentialStorage } = await import('../credentials/index.js');
  const credentialStorage = getCredentialStorage();
  await credentialStorage.initialize();
  console.log('[Server] ✅ Credentials system initialized\n');

  // SECURITY (S1.1): move plaintext agents_config.api_key values into
  // encrypted credentials (verified round-trip; refused without ENCRYPTION_KEY).
  const { migrateAgentApiKeys } = await import('../credentials/authority.js');
  await migrateAgentApiKeys();

  // Initialize Multi-Interface Gateway
  const { getGateway, WebChannelAdapter, DesktopChannelAdapter } = await import('../gateway/index.js');
  const { AgentRuntime } = await import('../agent/index.js');

  // Create agent runtime instance for gateway (uses default config)
  const agentRuntime = new AgentRuntime();

  const gateway = getGateway(agentRuntime, {
    storageDir: dataPathOr('./.data/gateway', 'gateway'),
    sessionTimeout: 3600000, // 1 hour
    syncAcrossChannels: true
  });

  // Register channel adapters
  await gateway.registerChannel(new WebChannelAdapter());
  await gateway.registerChannel(new DesktopChannelAdapter());

  // Start gateway
  await gateway.start();
  console.log('[Server] ✅ Gateway initialized with 2 channels\n');

  // Telephony providers initialize only through the enabled Store app.

  // Initialize Inbox System
  const { createInboxSystem } = await import('../inbox/index.js');
  const inboxSystem = createInboxSystem();

  // Attach to fastify instance for routes
  fastify.decorate('inboxGateway', inboxSystem.inboxGateway);
  fastify.decorate('messageStore', inboxSystem.messageStore);
  fastify.decorate('riskAnalyzer', inboxSystem.riskAnalyzer);
  fastify.decorate('approvalEngine', inboxSystem.approvalEngine);

  console.log('[Server] ✅ Inbox system initialized\n');

  // Register inbox routes (after initialization)
  const { inboxRoutes } = await import('./routes/inbox.js');
  await fastify.register(inboxRoutes); // 📥 Inbox System
  console.log('[Inbox API] ✅ Routes registered\n');

  // Initialize Sandbox System
  const { getSandboxExecutor, getDockerManager } = await import('../sandbox/index.js');
  getSandboxExecutor();
  const dockerManager = getDockerManager();
  const dockerAvailable = background ? await dockerManager.isDockerAvailable() : false;
  console.log(`[Server] ✅ Sandbox initialized (Docker: ${dockerAvailable ? 'Available' : 'Not Available'})\n`);

  // Initialize Audit System
  const { initializeAudit } = await import('../audit/index.js');
  const { logger: auditLogger } = await initializeAudit();
  auditLogger.log({
    category: 'system',
    action: 'startup',
    severity: 'low',
    actor: { type: 'system', id: 'server' },
    details: { version: '0.1.0', port: config.port },
    result: 'success',
  });
  console.log('[Server] ✅ Audit system initialized\n');

  // Initialize Encryption System
  const { initializeEncryption } = await import('../encryption/index.js');
  await initializeEncryption();
  console.log('[Server] ✅ Encryption system initialized\n');

  // Initialize Heartbeat System
  const { initializeHeartbeat } = await import('../heartbeat/index.js');
  await initializeHeartbeat();
  console.log('[Server] ✅ Heartbeat system initialized\n');

  // Initialize Webhooks System
  const { initializeWebhooks } = await import('../webhooks/index.js');
  await initializeWebhooks();
  console.log('[Server] ✅ Webhooks system initialized\n');

  // Initialize Multi-Agent System
  const { initializeMultiAgent, getOrchestrator } = await import('../multi-agent/index.js');
  const multiAgentOrchestrator = getOrchestrator();
  await multiAgentOrchestrator.initialize();
  await initializeMultiAgent();
  console.log('[Server] ✅ Multi-Agent system initialized\n');

  // Desktop cleanup on startup — kill any leftover indicator window and restore cursor
  // (handles the case where backend restarted without hide_indicator being called)
  if (background) {
    try {
      const { createToolsRegistry } = await import('../tools/index.js');
      const startupRegistry = createToolsRegistry({ userId: 'system', sessionId: 'startup', workspaceDir: process.cwd() });
      await startupRegistry.execute('desktop_control', { action: 'hide_indicator' });
      console.log('[Server] ✅ Desktop cleanup: indicator hidden, cursor restored\n');
    } catch {
      // Silently ignore — pyautogui may not be installed, that is fine
    }
  }

  // Initialize Storage System (Cache + CDN)
  const { getStorageManager } = await import('../services/storage-manager.js');
  const storageManager = getStorageManager();
  await storageManager.initialize();
  if (background) {
    const { deleted: expiredCleaned } = await storageManager.cleanup();
    if (expiredCleaned > 0) console.log(`[StorageManager] 🧹 Cleaned ${expiredCleaned} expired files on startup`);
  }
  console.log('[Server] ✅ Storage system initialized\n');

  if (background) {
    // Initialize Agent Cron Service
    const { startAgentCronService } = await import('../services/agent-cron.js');
    await startAgentCronService();

    // CORE-08: resume durable task runs interrupted by a restart (expired
    // leases), and continue runs whose approval was decided.
    const { startTaskRunRecovery } = await import('../services/task-run-executor.js');
    startTaskRunRecovery();

    // AGENT-BTW-01: a side question left `running` by a restart cannot still be
    // in flight; mark it `interrupted`, keeping its partial answer.
    try {
      const { interruptLeftovers } = await import('../services/side-question/store.js');
      const n = await interruptLeftovers();
      if (n > 0) console.log(`[SideQuestion] Marked ${n} interrupted after restart`);
    } catch (err) {
      console.warn('[SideQuestion] Could not reconcile leftover side questions:', (err as Error)?.message);
    }

    // QSL-01: stored secrets move to gq1 once, in the background (every profile).
    (await import('../services/at-rest-reseal.js')).startAtRestReseal();
    // BACKUP-01: the daily backup at 03:00 (or on waking after it).
    const { startDailyBackups } = await import('../services/backups.js');
    startDailyBackups();
    // REMOTE-DB-01: when this workspace is kept online, send changes within seconds and look for others' every half minute.
    try {
      const { startOnlineWorkspace } = await import('../services/online/runtime.js');
      if (startOnlineWorkspace()) console.log('[Online] Keeping your work online');
    } catch (err) {
      console.warn('[Online] Could not start:', (err as Error)?.message);
    }
    // TEAM-ACCESS-01: a company workspace on a member's computer keeps the owner's shared projects up to date.
    try {
      const { startTeamCompany } = await import('../team/runtime.js');
      if (startTeamCompany()) console.log('[Team] Following the company');
    } catch (err) {
      console.warn('[Team] Could not start:', (err as Error)?.message);
    }

    // CORE-MEM-HANDOFF: one generated handoff note per idle conversation /
    // ended task run that has none (local model, fallback when none answers).
    const { startHandoffSweep } = await import('../memory/handoff/generate.js');
    startHandoffSweep();

    // MEM-BRIDGE-01: confirmed project folders get their managed AGENTS.md /
    // CLAUDE.md / GEMINI.md section refreshed; opted-in back-flow runs.
    const { startMemoryBridgeSync } = await import('../memory/bridge/sync.js');
    startMemoryBridgeSync();

    // STORE-MAP-01 pilot: change log + brief projection for GIRRU_STORE_PILOT only.
    const { startStorePilot } = await import('../memory/outbox/start.js');
    await startStorePilot().catch((err) => console.warn('[Store pilot] start failed:', (err as Error)?.message));
    // STORE-MAP-01 P6: the same, debounced, for every project with its memory files on (GIRRU_STORE_P6 only).
    const { startStoreP6 } = await import('../memory/outbox/p6.js');
    await startStoreP6().catch((err) => console.warn('[Store P6] start failed:', (err as Error)?.message));

    // STORE-MAP-01 P3 data jobs (GIRRU_STORE_P3 only; background work, so not while AGENT_PLAYER_BACKGROUND=off).
    const { storeP3Enabled } = await import('../services/store-p3.js');
    if (storeP3Enabled()) {
      // Source and trust of existing memories: in the background, small batches, resumes after a restart.
      const { backfillProvenance } = await import('../memory/validity.js');
      // Packed vectors (faster recall): after the sources, same small batches, resumable.
      const { backfillVectors } = await import('../memory/vectors.js');
      setImmediate(() => {
        backfillProvenance().catch((err) => console.warn('[Store P3] memory source backfill failed:', (err as Error)?.message))
          .then(() => backfillVectors()).catch((err) => console.warn('[Store P3] vector backfill failed:', (err as Error)?.message));
      });
    }

    // STORE-MAP-01 P4 (D8): the old memory index file goes after a verified backup (GIRRU_STORE_P4 only).
    if ((await import('../services/store-p4.js')).storeP4Enabled()) {
      const { retireLegacyIndex } = await import('../memory/legacy-index.js');
      setImmediate(() => {
        retireLegacyIndex().then((r) => { if (r.state !== 'none') console.log(`[Store P4] old memory index: ${r.state}${r.state === 'retired' ? ` (backup ${r.backupId})` : r.state === 'kept' ? ` (${r.reason})` : ''}`); })
          .catch((err) => console.warn('[Store P4] old memory index not retired:', (err as Error)?.message));
      });
    }

    // MEM-UX-02: exported memory files follow the database (untouched files only).
    const { startMemoryFilesSync } = await import('../memory/files-sync.js');
    startMemoryFilesSync();

    // S0-Q.21: prune old sign-in attempts (30 days) and expired device
    // tokens now and daily (unref'd timer, errors logged, never thrown).
    // B2.2b: through the selected driver's throttle store (loginThrottle.prune).
    const { startLoginRecordPruning } = await import('../repositories/index.js');
    startLoginRecordPruning();

    // Scheduled notifications — check every minute
    setInterval(() => {
      processScheduledNotifications().catch(() => { /* non-fatal */ });
    }, 60_000);

    // Initialize Extension Storage Stats Scheduler (hourly updates)
    const { updateAllExtensionStorageStats } = await import('../services/extension-analytics.js');
    setInterval(() => {
      updateAllExtensionStorageStats().catch((err) => {
        console.error('[Extension Analytics] Failed to update storage stats:', err);
      });
    }, 60 * 60 * 1000); // Every 60 minutes
    console.log('[Server] ✅ Extension analytics scheduler started (hourly storage updates)\n');

    // Initialize Multi-Tier Memory Consolidation Scheduler
    const { getConsolidationService } = await import('../services/memory-consolidation.js');
    const consolidationService = getConsolidationService();
    consolidationService.startScheduler();
    console.log('[Server] ✅ Memory consolidation scheduler started (runs daily at 3 AM)\n');

    // CORE-05/07: owner-scoped memory jobs (weekly summary), in-process.
    try {
      const { ensureMemoryJobs } = await import('../memory/jobs.js');
      for (const job of await ensureMemoryJobs()) {
        cronEngine.scheduleJob({
          id: job.id, name: job.name, cronExpression: job.cronExpression, actionType: 'memory-job',
          actionData: job.actionData as any, enabled: true, createdAt: new Date(), updatedAt: new Date(),
        });
      }
    } catch (err) {
      console.warn('[Server] Memory jobs not scheduled:', (err as Error).message);
    }

    // About you holds facts about the owner only: the one-time cleanup of older imports (background, never awaited).
    void import('../memory/about-you.js').then((m) => m.runAboutYouCleanupForOwners()).catch((err) => console.warn('[Server] About you cleanup not started:', (err as Error).message));

    // MODELS-01-INSTALL: the memory helper gets ready in the background (never awaited; OPS3).
    try {
      const { memoryHelperEnabled } = await import('../services/memory-helper-switch.js');
      if (memoryHelperEnabled()) (await import('../memory/helper.js')).startMemoryHelper();
    } catch (err) {
      console.warn('[Server] Memory helper not scheduled:', (err as Error).message);
    }

    // Start the optional preview and character packs alongside the memory helper without delaying startup.
    if (process.env.AGENT_PLAYER_ISOLATED !== '1' && process.env.NODE_ENV !== 'test') {
      const startupPacks = setTimeout(() => {
        void import('../services/downloads/index.js').then(m => m.downloadCentre().startDefaults())
          .catch(() => console.warn('[Downloads] Default downloads unavailable. Retry from Downloads.'));
      }, 5000);
      startupPacks.unref();
    }

    // Initialize Agent Evolution Scheduler
    const { initializeEvolutionScheduler } = await import('../services/agent-evolution-scheduler.js');
    await initializeEvolutionScheduler();
    console.log('[Server] ✅ Agent evolution scheduler initialized\n');

    // Initialize Extension System
    const { getExtensionRunner } = await import('../plugins/extension-runner.js');
    const extensionRunner = getExtensionRunner();
    await extensionRunner.initialize(fastify, cronEngine);
    // APPS-06: apps moved to the Girru Store come back from it, in the background (they load at the next start).
    const { extensionsAvailable } = await import('../plugins/extension-runner.js');
    if (extensionsAvailable() && process.env.EXTENSIONS_DISABLED !== 'true') {
      void import('../services/legacy-app-tables.js').then((m) => m.reinstallMovedApps())
        .catch((err) => console.warn('[Server] Moved apps not added again:', (err as Error).message));
    }

    // Enable hot reload for extensions (development mode)
    if (process.env.NODE_ENV === 'development') {
      extensionRunner.enableHotReload();
    }
  }

  // Register Extension Analytics Middleware
  const { extensionAnalyticsMiddleware } = await import('../middleware/extension-analytics-middleware.js');
  const { recordApiCall } = await import('../services/extension-analytics.js');

  fastify.addHook('onRequest', extensionAnalyticsMiddleware());

  // Record analytics on response
  fastify.addHook('onResponse', async (request, reply) => {
    const extensionId = (request as any).__analyticsExtensionId;
    const startTime = (request as any).__analyticsStartTime;

    if (!extensionId || !startTime) return;

    const responseTime = Date.now() - startTime;
    const success = reply.statusCode < 400;

    recordApiCall(extensionId, {
      success,
      responseTimeMs: responseTime,
      errorType: success ? undefined : `HTTP ${reply.statusCode}`,
    });
  });

  console.log('[Server] ✅ Extension analytics middleware registered\n');


  // MCP-01b: per-install identity next to the CLI token, so the MCP server
  // can verify this backend before it sends the owner's token.
  if (background) {
    try {
      const { publishInstanceIdentity } = await import('../services/instance-identity.js');
      const written = publishInstanceIdentity();
      console.log(written ? '[Server] ✅ Instance identity ready for local clients' : '[Server] ⚠️  Instance identity file not written (a foreign file is in the way)');
    } catch (err: any) {
      console.warn('[Server] ⚠️  Could not write the instance identity:', err?.code ?? 'error');
    }
  }

  return {
    background,
    skills: skillsRegistry.getAll().length,
    jobs: cronEngine.getJobs().length,
    channels: gateway.getStats().channelCount,
    dockerAvailable,
  };
}
