import type {createNativeRequestContext} from '../memory/encryption/native-request-context.js';
import {nativeMemoryOwnerRoutes,type NativeMemoryPreparationService} from './routes/native-memory-owner.js';
import {dproAccountRoutes} from './routes/dpro-account.js';
import {teamRoutes} from './routes/team.js';
import {googleAuthRoutes} from './routes/google-auth.js';
import {deviceEnrollmentRoutes} from './routes/device-enrollment.js';
import {bindComputerApplication,type ComputerApplication} from '../devices/application.js';
import {deviceCoopRoutes} from './routes/device-coop.js';
import {reportRoutes} from './routes/reports.js';
import type {createEncryptedMemoryBridgeAdapter} from '../memory/encryption/bridge-adapter.js';
import {bindEncryptedMemoryServer} from '../memory/encryption/server-mode.js';
import {registerEncryptedMemoryRoutes,registerEncryptedMemoryLegacyGuard} from './routes/encrypted-memory.js';
import {registerEncryptedMemoryRuntimeHooks,createEncryptedMemoryRuntime} from '../memory/encryption/runtime-host.js';
import {registerEncryptedForgetLifecycleHooks,type EncryptedForgetLifecycle} from '../memory/encryption/forget-lifecycle.js';
import {storeHostEnabled,markStoreHostStarted} from '../services/store-host-apps.js';
import { meetingRoutes } from './routes/meetings.js';
import {workspacePackRoutes} from './routes/workspace-pack.js';
import {tradingMarketRoutes} from './routes/trading-market.js';
import {tradingPaperPracticeRoutes} from './routes/trading-paper-practice.js';
import {workspaceAppsRoutes} from './routes/workspace-apps.js';
import {tradingPaperRuntimeRoutes} from './routes/trading-paper-runtime.js';
import {tradingPaperAccountSetupRoutes} from './routes/trading-paper-account-setup.js';
import {tradingPaperInstallRoutes} from './routes/trading-paper-install.js';
import type PaperDatabase from 'better-sqlite3';
import {tradingPaperBotRoutes} from './routes/trading-paper-bots.js';
import {tradingPaperReadRoutes} from './routes/trading-paper-read.js';
import {skillInstallRoutes} from './routes/skill-installs.js';
import {securityCoverageRoutes} from './routes/security-coverage.js';
import {chatAddonsRoutes} from './routes/chat-addons.js';
import {storeRoutes} from './routes/store.js';
import { mcpImportRoutes } from './routes/mcp-import.js';
import { sshKeysRoutes } from './routes/ssh-keys.js';
/**
 * Girru Fastify app factory.
 *
 * buildServer() creates the Fastify instance with every global hook and the
 * core route plugins, without initializing background systems and without
 * listening. server.ts calls it and then runs start(); tests import it to
 * check the real route table (S0-A.1).
 */

import Fastify from 'fastify';
import { dbDriver } from '../db/pg/config.js';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import { RATE_LIMIT_PLUGIN_OPTIONS } from './rate-limit-config.js';
import helmet from '@fastify/helmet';
import path from 'path';
import { fileURLToPath } from 'url';
import { sessionsRoutes } from './routes/sessions.js';
import { chatConversationRoutes } from './routes/chat-conversations.js';
import { agentHandoffRoutes } from './routes/agent-handoffs.js'; // CORE-MEM-HANDOFF: owner-only done/left/next notes
import { storeP8Routes } from './routes/store-p8.js'; // STORE-MAP-01 P8: task links, handoff blockers, run notes (switch on only)
import { memoryBridgeRoutes } from './routes/memory-bridge.js';
import { memoryHelperRoutes } from './routes/memory-helper.js'; // MODELS-01-INSTALL: the memory helper's state, 404 while GIRRU_MEMORY_HELPER is off
import { storeP9bRoutes } from './routes/store-p9b.js'; // STORE-MAP-01 P9b screens: how sure, corrected after use, open questions
import { docIndexRoutes } from './routes/doc-index.js';
import { projectTrustRoutes } from './routes/project-trust.js'; // REPO-TRUST-01: outside projects // KNOW-INDEX-01: document memory (status, sources, reindex)
import { problemReportRoutes } from './routes/problem-reports.js';
import { codeOpenRoutes } from './routes/code-open.js'; // CODE-OPEN-01: Open in Code (owner; files in projects or the data folder only)
import { storeP9Routes } from './routes/store-p9.js'; // STORE-MAP-01 P9: one person's export and forget, health // MEM-BRIDGE-01: one memory for Claude Code, Codex, Gemini CLI, Antigravity
import { departmentsRoutes } from './routes/departments.js'; // STORE-MAP-01 P3: one list of departments (GIRRU_STORE_P3)
import { modelsRoutes } from './routes/models.js';
import { chatRoutes } from './routes/chat.js';
import { sideQuestionRoutes } from './routes/side-questions.js'; // AGENT-BTW-01: /btw side-question channel
import { smartChatRoutes } from './routes/smart-chat.js';
import { settingsRoutes } from './routes/settings.js';
import { agentsStatusRoutes } from './routes/agents-status.js';
import { pluginsRoutes } from './routes/plugins.js';
import { channelsRoutes } from './routes/channels.js';
import {personalityLibraryRoutes} from './routes/personality-library.js';
import { specialtyTemplateRoutes } from './routes/specialty-templates.js';
import { skillLibraryRoutes } from './routes/skill-library.js';
import { skillsRoutes } from './routes/skills.js';
import { schedulerDefinitionRoutes } from './routes/scheduler-definitions.js';
import { schedulerAuthorizationRoutes } from './routes/scheduler-authorization.js';
import { schedulerRoutes } from './routes/scheduler.js';
import {schedulerPaperControlRoutes} from './routes/scheduler-paper-control.js';
import { memoryRoutes } from './routes/memory.js';
import {mcpChatRoutes} from './routes/mcp-chat.js';
import {workspaceControlRoutes} from './routes/workspace-control.js';
import {workspaceDraftRoutes} from './routes/workspace-drafts.js';
import { mcpMemoryProposalRoutes } from './routes/mcp-memory-proposals.js';
import { memoryFilesRoutes } from './routes/memory-files.js';
import { memoryLearningRoutes } from './routes/memory-learning.js';
import { memoryDoctorRoutes } from './routes/memory-doctor.js';
import { memoryGraphRoutes } from './routes/memory-graph.js';
import { memoryScopeRoutes } from './routes/memory-scopes.js';
import { memoryDesktopRoutes } from './routes/memory-desktop.js';
import { memoryRecallRoutes } from './routes/memory-recall.js';
import { genvrRoutes } from './routes/genvr.js';
import { connectionsRoutes } from './routes/connections.js';
import { agentConnectRoutes } from './routes/agent-connect.js';
import { memoryImportRoutes } from './routes/memory-import.js';
import { sessionLinkRoutes } from './routes/session-links.js'; // SESSION-TASK-LINK-01
import { discoveryRoutes } from './routes/discovery.js';
import { credentialsRoutes } from './routes/credentials.js';
// import { onboardingRoutes } from './routes/onboarding.js'; // S0-Q.14: disabled, see below
import { onboardingWebRoutes } from './routes/onboarding-web.js'; // F-05: web wizard after first owner login
import { gifRoutes } from './routes/gifs.js'; // GIF-01: GIFs in agent replies
import { firstRunRoutes } from './routes/first-run.js'; // FIRSTRUN-01: AI tools, local model, team, Welcome chat
import { teamPlanRoutes } from './routes/team-plan.js'; // ONBOARD-TEAM-01: company size -> departments -> proposed team
import { agentRulesRoutes } from './routes/agent-rules.js'; // RULES-01: Agents › Rules, the owner's rules for how agents work
import { gatewayRoutes } from './routes/gateway.js';
import { authRoutes } from './routes/auth.js';
import { verificationRoutes } from './routes/verification.js';
import { deviceSessionRoutes } from './routes/device-sessions.js';
import { reviewerPolicyRoutes } from './routes/reviewer-policies.js';
import { reviewerRequestRoutes } from './routes/reviewer-requests.js';
import { reviewerVoteRoutes } from './routes/reviewer-votes.js';
import { databaseRoutes } from './routes/database.js';
import { backupRoutes } from './routes/backups.js';
import { vaultRoutes } from './routes/vault.js';
import { providerRoutes } from './routes/providers.js';
import { securityStatusRoutes } from './routes/security-status.js';
import { workflowRoutes } from './routes/workflows.js';
import { sandboxRoutes } from './routes/sandbox.js';
import { auditRoutes } from './routes/audit.js';
import { encryptionRoutes } from './routes/encryption.js';
import { heartbeatRoutes } from './routes/heartbeat.js';
import { webhooksRoutes } from './routes/webhooks.js';
import { multiAgentRoutes } from './routes/multi-agent.js';
import { inboxRoutes } from './routes/inbox.js';
import { registerAudioRoutes } from './routes/audio.js';
import { registerAvatarRoutes } from './routes/avatar.js';
import { agentsConfigRoutes } from './routes/agents-config.js';
import { approvalsRoutes } from './routes/approvals.js';
import { taskRunsRoutes } from './routes/task-runs.js';
import { runsRoutes } from './routes/runs.js';
import { smallAgentRoutes } from './routes/small-agent.js';
import { budgetRoutes } from './routes/budget.js';
import { mcpServersRoutes } from './routes/mcp-servers.js';
import { instanceRoutes } from './routes/instance.js';
import { agentGrantsRoutes } from './routes/agent-grants.js';
import { agentPermissionsRoutes } from './routes/agent-permissions.js'; // CORE-PERMS-01
import { agentPathsRoutes } from './routes/agent-paths.js'; // TEAM-FILES-01
import { taskBoardRoutes } from './routes/task-board.js'; // BOARD-01
import { terminalRoutes } from './routes/terminal.js';
import { wallpapersRoutes } from './routes/wallpapers.js';
import { screenControlRoutes } from './routes/screen-control.js';
import { uiFooterRoutes, uiThemeRoutes, agentCommandsRoutes, agentCommandRunRoutes, mindReachRoutes } from './routes/ui-footer.js';
import { computerLookRoutes } from './routes/computer-look.js';
import { uiAgentsChartRoutes } from './routes/ui-agents-chart.js';
import { agentPersonalityRoutes } from './routes/agent-personality.js';
import { storageRoutes } from './routes/storage.js';
import { uploadsRoutes } from './routes/uploads.js';
import { claudeLocalRoutes } from './routes/claude-local.js';
import { aiToolsRoutes } from './routes/ai-tools.js';
import { cameraRoutes } from './routes/camera.js';
import { profileRoutes } from './routes/profile.js';
import { notificationsRoutes } from './routes/notifications.js';
import { phoneRoutes } from './routes/phone.js';
import { worldsRoutes } from './routes/worlds.js';
import { multiverseRoutes } from './routes/multiverse.js';
import { worldBotsRoutes } from './routes/world-bots.js';
import { worldGeneratorRoutes } from './routes/world-generator.js';
import { worldBuilderRoutes } from './routes/world-builder.js';
import { extensionsRoutes } from './routes/extensions.js';
import { systemRoutes } from './routes/system.js';
import { appUpdateRoutes } from './routes/app-updates.js';
import { downloadsRoutes } from './routes/downloads.js';
import { voiceSettingsBridgeRoutes } from './routes/voice-settings-bridge.js';
import {loadCallCenterRuntime} from '../services/call-center-runtime.js';
import { agentFilesRoutes } from './routes/agent-files.js';
import { agentAvatarRoutes } from './routes/agent-avatar.js';
import { agentPackagesRoutes } from './routes/agent-packages.js';
import { registerDashboardRoutes } from './routes/dashboard.js';
import { registerCostAnalyticsRoutes } from './routes/cost-analytics.js';
import evolutionRoutes from './routes/evolution.js';
import evaluationRoutes from './routes/evaluation.js';
import memorySharingRoutes from './routes/memory-sharing.js';
import memoryQualityRoutes from './routes/memory-quality.js';
import setupRoutes, { setupStateForReadOnlyStage } from './routes/setup.js';
import { registerReadOnlyStage } from './read-only-stage.js';
import { marketplaceRoutes } from './routes/marketplace.js';
import { config } from '../config/index.js';
import { registerCsrfProtection } from '../middleware/csrf-protection.js';
import { registerHttpsEnforcement } from '../middleware/https-enforcement.js';
import { registerHostCheck } from '../middleware/host-check.js';
import type { FastifyInstance, FastifyServerOptions } from 'fastify';
import { registerAuthGate } from '../auth/auth-gate.js';
import { registerPublicStatic } from './static-access.js';
import { registerGlobalErrorHandler } from './error-handler.js';
import { registerLaunchToken } from './launch-token.js';
import { pickServerLanguage, translateReplyBody } from '../i18n/index.js';

export interface BuildServerOptions {
  /** Actual SAME-control-process private native service; absent stays unavailable. */
  nativeMemoryPreparation?:NativeMemoryPreparationService;
  nativeOwnedControl?:{isCurrent:()=>boolean;verifyIsolation:()=>Promise<void>};
  nativeRequestAdmission?:ReturnType<typeof createNativeRequestContext>;
  getEncryptedMemoryRuntime?:()=>ReturnType<typeof createEncryptedMemoryRuntime>|null;
  isEncryptedMemorySelected?:()=>boolean;
  /** Explicit server-provisioned authority/custody. Never accepted from a request or environment flag. */
  computerApplication?:ComputerApplication;
  /** Explicit unlocked isolated-profile dependency; absent means encrypted lifecycle stays inactive. */
  memoryForgetLifecycle?:EncryptedForgetLifecycle;
  /** Explicit selected-profile runtime with supplied custody; never built from environment/default data. */
  encryptedMemoryRuntime?:ReturnType<typeof createEncryptedMemoryRuntime>;
  encryptedMemoryBridge?:ReturnType<typeof createEncryptedMemoryBridgeAdapter>;
  /** Explicit provisioned ledger dependency; never created from a read request. */
  paperLedger?:()=>PaperDatabase.Database|null;
  /** Separate immutable opt-in for a server-owned paper-only scheduler; never inferred from paperLedger. */
  paperScheduleLedger?:PaperDatabase.Database|null;
  logger?: FastifyServerOptions['logger'];
}

/** Query values that are credentials (session tokens, tickets, keys) are replaced in logged URLs. */
export function redactUrlSecrets(url: string): string {
  return url.replace(/([?&](?:token|access_token|ticket|key|api_key|apikey|secret|password|code|state)=)[^&#]*/gi, '$1[redacted]');
}

export async function buildServer(options: BuildServerOptions = {}): Promise<FastifyInstance> {
  if(options.encryptedMemoryBridge&&!options.encryptedMemoryRuntime)throw new Error('Encrypted bridge requires an explicit encrypted runtime');
  if(options.memoryForgetLifecycle&&options.encryptedMemoryRuntime)throw new Error('Choose one encrypted memory lifecycle');
  if(options.memoryForgetLifecycle&&(process.env.AGENT_PLAYER_READONLY==='1'||process.env.AGENT_PLAYER_BACKGROUND==='off'))throw new Error('Encrypted memory lifecycle is disabled by the server isolation policy');
  const paperScheduleLedger=options.paperScheduleLedger??null;
  const fastify = Fastify({
    // Cold skill/template seeding can exceed Fastify's 10-second default on Windows.
    pluginTimeout: 60_000,
    logger: options.logger ?? {
      level: process.env.LOG_LEVEL || 'info',
      // CHAT-BUILD-01 (K1): a session token in a URL (?token= on an extension stream) or a header never reaches the log.
      serializers: {
        req: (req: { method?: string; url?: string; hostname?: string; ip?: string }) => ({ method: req.method, url: redactUrlSecrets(req.url ?? ''), hostname: req.hostname, remoteAddress: req.ip }),
      },
      redact: { paths: ['req.headers.authorization', 'req.headers.cookie', 'headers.authorization', 'headers.cookie'], censor: '[redacted]' },
      transport: {
        target: 'pino-pretty',
        options: {
          colorize: true,
          translateTime: 'HH:MM:ss',
          ignore: 'pid,hostname'
        }
      }
    }
  });

  if(options.nativeOwnedControl)fastify.addHook('onReady',async()=>{if(!options.nativeOwnedControl!.isCurrent())throw new Error('owned_control_unavailable');await options.nativeOwnedControl!.verifyIsolation();});
  registerLaunchToken(fastify);
  options.nativeRequestAdmission?.register(fastify);
  if(options.memoryForgetLifecycle)registerEncryptedForgetLifecycleHooks(fastify,options.memoryForgetLifecycle);
  if(options.nativeOwnedControl){if(!options.nativeOwnedControl.isCurrent())throw new Error('owned_control_unavailable');bindEncryptedMemoryServer(fastify);registerEncryptedMemoryLegacyGuard(fastify,false);}
  if(options.encryptedMemoryRuntime){
    bindEncryptedMemoryServer(fastify);
    registerEncryptedMemoryRuntimeHooks(fastify,options.encryptedMemoryRuntime);
    registerEncryptedMemoryLegacyGuard(fastify,Boolean(options.encryptedMemoryBridge));
  }

  // INSTALLER-05: inside the desktop app every request needs the per-launch
  // token; registered first so no other hook or route runs without it.


  // RUN-ISO stage 1: with AGENT_PLAYER_READONLY=1 only reads, login/logout
  // and first-run setup pass. Registered first, before every other hook and
  // the auth gate (see src/api/read-only-stage.ts).
  registerReadOnlyStage(fastify, { setupState: setupStateForReadOnlyStage });

  // SECURITY (H-ERR-01): one global error handler, set before any plugin so
  // every encapsulated route context inherits it. Unknown / 5xx errors get
  // the fixed internal-error body; 4xx errors keep Fastify's default reply.
  registerGlobalErrorHandler(fastify);

  // RUN-ISO: on a fresh SQLite database the schema and migrations must run
  // before the route plugins below, because the memory and credential routes
  // create their tables at registration; otherwise a later migration fails
  // with "duplicate column" and the server cannot start on an empty data dir.
  if (dbDriver() === 'sqlite'&&!options.nativeOwnedControl) {
    const { initializeDatabase } = await import('../db/index.js');
    await initializeDatabase();
  }

  // Register CORS — SECURITY: Restrict to allowed origins only
  const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || 'http://localhost:41521').split(',').map(o => o.trim());
  await fastify.register(cors, {
    origin: ALLOWED_ORIGINS,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Accept', 'Idempotency-Key', 'If-Match'],
    exposedHeaders: ['X-Run-Id', 'X-Message-Id', 'Idempotent-Replayed', 'ETag', 'Date'],
    credentials: true,
    preflightContinue: false,
    optionsSuccessStatus: 204,
  });

  // Register Multipart (for file uploads - audio transcription)
  await fastify.register(multipart, {
    limits: { fileSize: 25 * 1024 * 1024 } // 25MB max
  });

  // SECURITY: Register rate limiting
  // Only routes with config.rateLimit are limited (see rate-limit-config.ts).
  await fastify.register(rateLimit, { ...RATE_LIMIT_PLUGIN_OPTIONS });

  // SECURITY: Register helmet for security headers (M-05)
  await fastify.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        scriptSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'https:'],
      },
    },
    crossOriginEmbedderPolicy: false, // Allow embedding for local dev
  });

  // SECURITY: Reject unknown Host headers (DNS rebinding) (S0-Q.1)
  registerHostCheck(fastify);

  // SECURITY: Register CSRF protection middleware (M-01)
  // Validates Origin/Referer headers for state-changing requests
  registerCsrfProtection(fastify);

  // SECURITY: Register HTTPS enforcement middleware (L-01)
  // Redirects HTTP to HTTPS in production mode
  registerHttpsEnforcement(fastify);

  // SECURITY (S0-A.1): deny-by-default auth gate. Registered before any
  // route plugin so it covers every route (see src/auth/auth-gate.ts).
  registerAuthGate(fastify);

  // Serve static files from public folder (avatars, backgrounds, worlds, etc.)
  const __filename = fileURLToPath(import.meta.url);
  const __dirname = path.dirname(__filename);
  const publicDir = path.join(__dirname, '..', '..', '..', '..', 'public');

  // Files at root level (e.g. /avatars/user/1/abc/avatar.glb). SECURITY
  // (S0-A.7): runtime data zones under public/storage are not served
  // statically, and every refusal is a 404; see src/api/static-access.ts.
  await registerPublicStatic(fastify, publicDir);

  fastify.log.info(`[Server] ✅ Static files served from: ${publicDir}`);

  // Register Swagger Documentation
  const { registerSwagger } = await import('../docs/swagger.js');
  await registerSwagger(fastify);

  // Health check
  fastify.get('/health', {
    schema: {
      tags: ['Health'],
      summary: 'Health check endpoint',
      description: 'Returns the current health status of the API server',
      response: {
        200: {
          type: 'object',
          properties: {
            status: { type: 'string', enum: ['ok', 'degraded', 'error'] },
            timestamp: { type: 'string', format: 'date-time' },
            version: { type: 'string' },
          },
        },
      },
    },
  }, async () => ({
    status: 'ok',
    timestamp: new Date().toISOString(),
    version: '0.1.0'
  }));

  // Root route
  fastify.get('/', {
    schema: {
      tags: ['Health'],
      summary: 'API information',
      description: 'Returns basic information about the API',
      response: {
        200: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            version: { type: 'string' },
            docs: { type: 'string', description: 'Documentation URL' },
          },
        },
      },
    },
  }, async () => ({
    name: 'Girru Backend',
    version: '0.1.0',
    docs: '/docs'
  }));

  // I18N-01: the request's language for the server's own words (Accept-Language; English otherwise).
  fastify.addHook('preHandler', async (request) => {
    (request as any).locale = pickServerLanguage(request.headers['accept-language']);
  });
  // I18N-ALL-01: English reply texts written in route code are given in the request's language
  // when locales/<lang>/server*.json has them; anything else is sent as it is.
  fastify.addHook('onSend', async (request, reply, payload) => {
    const lang = (request as any).locale ?? pickServerLanguage(request.headers['accept-language']);
    if (lang === 'en' || typeof payload !== 'string' || !String(reply.getHeader('content-type') ?? '').includes('json')) return payload;
    return translateReplyBody(lang, payload);
  });

  // Register routes
  await fastify.register(setupRoutes); // 🛠️ Setup Wizard (First-Time Installation)
  await fastify.register(authRoutes); // 🔐 Authentication
  await fastify.register(verificationRoutes);
  await fastify.register(deviceSessionRoutes); // Settings › Account › Signed in
  await fastify.register(phoneRoutes); // Settings › Phone: pair, rename, forget phones (MOB-PAIR-01, owner only)
  await fastify.register(reviewerPolicyRoutes);
  await fastify.register(reviewerRequestRoutes);
  await fastify.register(reviewerVoteRoutes);
  await fastify.register(databaseRoutes); // 🗄️ Database Management (Stats, Backups, Vacuum)
  await fastify.register(backupRoutes); // Automatic backups (BACKUP-01, Settings › Backups)
  await fastify.register(vaultRoutes); // Girru Vault (VAULT-01)
  await fastify.register(providerRoutes); // Model providers from the Store (PROVIDER-INTEGRATION-KIT-01)
  await fastify.register(securityStatusRoutes); // Settings › Security › Status (QSL-01 Q11)
  await fastify.register(workflowRoutes); // ⚡ Workflow Builder
  await fastify.register(sessionsRoutes);
  await fastify.register(modelsRoutes);
  await fastify.register(securityCoverageRoutes);
  // TEAM-ACCESS-01: a Read-only project in a company workspace is never written in (board ST2u).
  fastify.addHook('preHandler', async (request, reply) => {
    if (request.method === 'GET') return;
    const { readOnlyRefusal } = await import('../team/runtime.js');
    const refused = readOnlyRefusal(request.method, request.url, request.body);
    if (refused) return reply.code(403).send({ code: refused });
  });
  await fastify.register(chatAddonsRoutes,{home:process.env.DPRO_ADDON_METADATA_HOME});
  await fastify.register(storeRoutes,{home:process.env.DPRO_ADDON_METADATA_HOME});
  await fastify.register(chatRoutes);
  await fastify.register(sideQuestionRoutes); // AGENT-BTW-01: /btw side questions (owner only, off an immutable snapshot)
  await fastify.register(meetingRoutes);
  await fastify.register(reportRoutes);
  await fastify.register(chatConversationRoutes); // saved conversations + resumable runs (CHAT-REBUILD-01)
  await fastify.register(agentHandoffRoutes); // CORE-MEM-HANDOFF: the agents' handoff notes (owner only)
  await fastify.register(storeP8Routes); // STORE-MAP-01 P8: registers nothing while GIRRU_STORE_P8 is off
  if(options.encryptedMemoryRuntime||options.getEncryptedMemoryRuntime)await registerEncryptedMemoryRoutes(fastify,options.getEncryptedMemoryRuntime??options.encryptedMemoryRuntime!,{isEncryptedMemorySelected:options.isEncryptedMemorySelected});
  await fastify.register(memoryBridgeRoutes,{encryptedMemoryBridge:options.encryptedMemoryBridge}); // MEM-BRIDGE-01: owner API + the girru-memory MCP server's two loopback routes
  await fastify.register(storeP9Routes); // STORE-MAP-01 P9: 404 while GIRRU_STORE_P9 is off
  await fastify.register(storeP9bRoutes,{getEncryptedMemoryRuntime:options.getEncryptedMemoryRuntime,isEncryptedMemorySelected:options.isEncryptedMemorySelected}); // STORE-MAP-01 P9b screens: 404 while GIRRU_STORE_P9B is off
  await fastify.register(projectTrustRoutes); // REPO-TRUST-01: 404 while GIRRU_REPO_TRUST is off
  await fastify.register(docIndexRoutes); // KNOW-INDEX-01: 404 while GIRRU_DOC_INDEX is off
  await fastify.register(codeOpenRoutes); // CODE-OPEN-01
  await fastify.register(problemReportRoutes); // REPORT-01: report a problem to the public reports repository
  await fastify.register(memoryHelperRoutes); // MODELS-01-INSTALL: 404 while GIRRU_MEMORY_HELPER is off
  await fastify.register(departmentsRoutes); // STORE-MAP-01 P3: one list of departments, 404 while the switch is off
  await fastify.register(smartChatRoutes); // 🧠 Smart Agent System
  await fastify.register(settingsRoutes); // ⚙️ Settings API
  await fastify.register(agentsStatusRoutes); // 📊 Agents Status
  await fastify.register(pluginsRoutes); // 🔌 Plugins System
  await fastify.register(channelsRoutes); // 📱 Channels System
  await fastify.register(skillsRoutes);
  await fastify.register(skillInstallRoutes);
  await fastify.register(mcpImportRoutes);
  await fastify.register(sshKeysRoutes); // SSH-KEYS-01: Settings › Security › SSH keys
  await fastify.register(skillLibraryRoutes);
  await fastify.register(specialtyTemplateRoutes); // 🛠️ Skills System
  await fastify.register(schedulerDefinitionRoutes);
  if(storeHostEnabled('trading'))markStoreHostStarted('trading');
  await fastify.register(async scope=>{scope.addHook('preHandler',async(_request,reply)=>{if(!storeHostEnabled('trading'))return reply.code(503).send({code:'app_not_enabled'});});
  await scope.register(tradingMarketRoutes);
  await scope.register(tradingPaperPracticeRoutes);
  await scope.register(tradingPaperReadRoutes,{ledger:options.paperLedger??(()=>null)});
  await scope.register(tradingPaperBotRoutes,{ledger:options.paperLedger??(()=>null)});
  await scope.register(tradingPaperInstallRoutes,{ledger:options.paperLedger??(()=>null)});
  await scope.register(tradingPaperAccountSetupRoutes,{ledger:options.paperLedger??(()=>null)});
  await scope.register(tradingPaperRuntimeRoutes,{ledger:options.paperLedger??(()=>null)});
  });
  await fastify.register(schedulerAuthorizationRoutes);
  await fastify.register(schedulerPaperControlRoutes,{ledger:paperScheduleLedger});
  await fastify.register(schedulerRoutes); // ⏰ Scheduler System
  await fastify.register(nativeMemoryOwnerRoutes,{service:options.nativeMemoryPreparation});
  await fastify.register(memoryRoutes,{skipLegacyInitialization:Boolean(options.nativeOwnedControl)}); // 🧠 Memory System
  await fastify.register(mcpChatRoutes);
  if(options.computerApplication){const unbind=bindComputerApplication(options.computerApplication);fastify.addHook('onClose',async()=>{await options.computerApplication!.stop();unbind();});}
  await fastify.register(deviceCoopRoutes,{application:options.computerApplication});
  await fastify.register(deviceEnrollmentRoutes);
  await fastify.register(dproAccountRoutes);
  await fastify.register(teamRoutes);
  await fastify.register(googleAuthRoutes);
  await fastify.register(workspaceControlRoutes);
  await fastify.register(workspaceDraftRoutes);
  await fastify.register(mcpMemoryProposalRoutes);
  await fastify.register(memoryFilesRoutes); // CORE-04: owner-only memory files + reviewed proposals
  await fastify.register(memoryLearningRoutes); // CORE-05: owner-only weekly learning summary
  await fastify.register(memoryDoctorRoutes); // CORE-MEM-DOCTOR: owner-only health check + confirmed fixes
  await fastify.register(memoryGraphRoutes); // CORE-MEM-GRAPH: owner-only memory graph view + link review
  await fastify.register(memoryScopeRoutes); // MEM-SCALE-01: owner-only scope tree, pinned facts, project lifecycle, access policies
  await fastify.register(memoryDesktopRoutes); // MEM-UX-02: owner-only Trash, groups of projects, project design and databases
  await fastify.register(memoryRecallRoutes); // MEM-CACHE-01: owner-only reply recall trace, cache metrics, memory moves
  await fastify.register(agentConnectRoutes);
  await fastify.register(genvrRoutes);
  await fastify.register(connectionsRoutes);
  await fastify.register(workspaceAppsRoutes);
  await fastify.register(memoryImportRoutes); // CLI-02: owner-only safe import (preview -> quarantine proposals)
  await fastify.register(sessionLinkRoutes); // owner-only links between outside coding conversations and tasks
  await fastify.register(discoveryRoutes); // DISCOVER-01: what coding agents left on this computer (owner, this computer only)
  await fastify.register(credentialsRoutes); // 🔐 Credentials System
  // SECURITY (S0-Q.14): the /api/onboarding/* routes started the interactive
  // terminal wizard inside the server process for any caller. They are disabled
  // here (the routes themselves are owner-only as a second line); the web
  // first-run flow is /setup. Re-enable only with a reviewed design.
  // await fastify.register(onboardingRoutes); // 🎯 Onboarding Wizard
  // F-05: the web wizard (/onboarding page) has its own owner-only API with
  // per-user state in the DB; it never runs the terminal wizard.
  await fastify.register(onboardingWebRoutes);
  await fastify.register(gifRoutes);
  await fastify.register(firstRunRoutes);
  await fastify.register(teamPlanRoutes);
  await fastify.register(agentRulesRoutes);
  await fastify.register(gatewayRoutes); // 🌐 Multi-Interface Gateway
  await fastify.register(sandboxRoutes); // 🐳 Docker Sandbox System
  await fastify.register(auditRoutes); // 🛡️ Security Audit System
  await fastify.register(encryptionRoutes); // 🔒 Encryption & Vault
  await fastify.register(heartbeatRoutes); // 💓 Heartbeat Monitor
  await fastify.register(webhooksRoutes); // 🪝 Webhooks System
  await fastify.register(multiAgentRoutes); // 🤖 Multi-Agent System
  await fastify.register(registerAudioRoutes); // 🎤 Audio (Whisper STT + TTS)
  await fastify.register(registerAvatarRoutes); // 🧑‍🎨 Avatar Settings (Ready Player Me)
  await fastify.register(agentsConfigRoutes);  // 🤖 Agent Configurations CRUD
  await fastify.register(approvalsRoutes); // S1.3: owner approvals for held agent tool calls
  await fastify.register(taskRunsRoutes); // CORE-08: durable task runs (list, view, cancel, resolve)
  await fastify.register(runsRoutes); // RUNS-01: everything that runs, in one read model
  await fastify.register(smallAgentRoutes); // MCP-01: owner-only small local agent runs (MCP server backend)
  await fastify.register(budgetRoutes); // R2: owner-only paid model spend today and the daily cap
  await fastify.register(mcpServersRoutes); // M1: owner-only MCP client server registry, discovery, tool settings
  await fastify.register(instanceRoutes); // MCP-01b: public instance proof for local clients (no secret returned)
  await fastify.register(agentGrantsRoutes); // S1.4: owner view/edit of agent tool grants
  await fastify.register(agentPermissionsRoutes); // CORE-PERMS-01: memory scope + off/ask/allow per agent
  await fastify.register(agentPathsRoutes); // TEAM-FILES-01: folders per agent, files in use
  await fastify.register(taskBoardRoutes); // BOARD-01: company task board
  await fastify.register(uiFooterRoutes); // SH3: footer choices per person
  await fastify.register(wallpapersRoutes); // Live Wallpapers: installed ones, the running one, its settings
  await fastify.register(screenControlRoutes); // SCREEN-SWITCH-01: owner switch for agents using chosen apps on this Mac
  await fastify.register(agentCommandsRoutes); // CP15: owner switch for agents running commands
  await fastify.register(mindReachRoutes); // R40: What Mind can reach (owner choice; members see it)
  await fastify.register(agentCommandRunRoutes); // CP15: the same command tool for agents connected by MCP
  await fastify.register(uiThemeRoutes); // CP13: theme saved in the program so Same as can copy it
  await fastify.register(computerLookRoutes); // CP9c: computer pictures and names
  await fastify.register(uiAgentsChartRoutes); // Agents chart choices per person (AGENTS-ORG-01)
  await fastify.register(terminalRoutes); // TERM-01: owner-only, loopback-only shell (off unless AGENT_TERMINAL=true)
  await fastify.register(personalityLibraryRoutes);
  await fastify.register(workspacePackRoutes);
  await fastify.register(agentPersonalityRoutes); // CORE-01: owner-only versioned personality
  await fastify.register(storageRoutes);       // 📦 Local Storage (Cache + CDN)
  await fastify.register(uploadsRoutes);       // 🔒 Runtime uploads in .data/uploads (CL-05)
  await fastify.register(claudeLocalRoutes);   // 🔗 Claude Local Integration
  await fastify.register(aiToolsRoutes);       // 🔍 AI Tools Scanner
  await fastify.register(cameraRoutes);        // 📷 Camera Sessions + WebRTC Signaling
  await fastify.register(profileRoutes);       // 👤 User Profile (GET/PUT /api/profile)
  await fastify.register(notificationsRoutes); // 🔔 Notifications (CRUD + Settings + Schedules)
  // Email routes moved to email-client extension (install via /dashboard/extensions)
  // await fastify.register(registerEmailRoutes);    // 📧 Email Configuration (SMTP Test + Verify)
  // await fastify.register(emailAccountsRoutes);    // 📬 Email Accounts (Multi-Account IMAP/SMTP + OAuth)
  // await fastify.register(emailFoldersRoutes);     // 📁 Email Folders (List, Create, Update, Delete)
  // await fastify.register(emailMessagesRoutes);    // 📨 Email Messages (List, Read, Star, Delete, Move, Bulk)
  // await fastify.register(emailSearchRoutes);      // 🔍 Email Search (FTS5 Full-Text Search)
  // await fastify.register(emailComposeRoutes);     // ✉️  Email Compose (Send, Reply, Forward)
  // await fastify.register(emailAttachmentsRoutes); // 📎 Email Attachments (Upload, Download)
  // await fastify.register(emailDraftsRoutes);      // 📝 Email Drafts (Auto-Save, CRUD)
  // await fastify.register(worldsRoutes);           // 🌍 Interactive 3D Worlds (DEPRECATED - merged into multiverseRoutes)
  await fastify.register(multiverseRoutes);    // 🪐 Multiverse (Worlds + Bots + System Worlds)
  // await fastify.register(worldBotsRoutes);     // 🤖 World Bots (DEPRECATED - merged into multiverseRoutes)
  await fastify.register(worldGeneratorRoutes); // ✨ AI World Generator (Prompt-based Generation)
  await fastify.register(worldBuilderRoutes);     // 🏗️  World Builder (Manual Building + Save/Load)
  await fastify.register(extensionsRoutes);    // 🔌 Extensions Management (SDK-based)
  await fastify.register(marketplaceRoutes);   // 🛒 Extension Marketplace (Registry, Install, Reviews)
  const callCenter=await loadCallCenterRuntime().catch(()=>{fastify.log.warn('Call Center is unavailable; add it again from the Store.');return null;});
  if(callCenter)await fastify.register(async scope=>{scope.addHook('onRequest',async()=>callCenter.check());await callCenter.routes.registerTelephonyRoutes(scope);});
  await fastify.register(appUpdateRoutes()); // Settings › About and updates (owner)
  await fastify.register(downloadsRoutes()); // App Store › Downloads (owner; DOWNLOADS-01)
  await fastify.register(voiceSettingsBridgeRoutes()); // VOICE-SETTINGS-02: agents reach Settings › Voice (owner only)
  await fastify.register(systemRoutes);        // ⚙️ System Operations (Restart, Shutdown)
  await fastify.register(agentAvatarRoutes);    // agent avatars + versions (AVATAR-01)
  await fastify.register(agentFilesRoutes);    // 📝 Agent Files (PERSONALITY.md + MEMORY.md)
  await fastify.register(agentPackagesRoutes); // STORE-MAP-01 P5: agent packages (GIRRU_STORE_P5)
  await fastify.register(registerDashboardRoutes); // 📊 Customizable Dashboard (Widgets + Layouts)
  await fastify.register(registerCostAnalyticsRoutes); // 💰 Cost Analytics (Model Usage & Savings Tracking)
  await fastify.register(evolutionRoutes);        // 🧬 Agent Evolution System (Self-Learning & Adaptation)
  await fastify.register(evaluationRoutes);       // 📊 Agent Evaluation Framework (Quality Assessment & Metrics)
  await fastify.register(memorySharingRoutes);    // 🤝 Multi-Agent Memory Sharing (Shared Knowledge & Deduplication)
  await fastify.register(memoryQualityRoutes);    // ✨ High-Quality Memory Content (Quality Scoring & Enrichment)

  return fastify;
}
