import { MIND_REACH_PATH, allowedMePrefs, mePrefsResponse, mindReachView } from './me-prefs-contract.js';
import {marketingRoute,allowedMarketing,marketingResponse} from './marketing-contract.js';
import {plannerRoute,allowedPlanner,plannerResponse,rewriteRoute,allowedRewrite,rewriteResponse} from './content-planner-contract.js';
import {parseLegalPolicy,type LegalAcceptance} from './legal-policy-contract.js';
import type {LegalConsentState} from './LegalConsent';
import {googleAuthRoute,allowedGoogleAuth,googleAuthResponse} from './google-auth-contract.js';
/** CP13: the theme saved in the program. */
export const THEME_PATH = '/api/me/theme';
import {computerRoute,allowedComputer,computerResponse} from './computer-contract.js';
import {reportsRoute,allowedReports,reportsResponse} from './reports-contract.js';
import {encryptionRoute,allowedEncryption,encryptionResponse} from './memory-encryption-contract.js';
import {hostAppRoute,allowedHostApp,hostAppResponse} from './store-host-app-contract.js';
import {BROWSER_APP_PATH,allowedBrowserApp,browserAppResponse} from './browser-app-contract.js';
import {VOICE_LIBRARY_PATH,allowedVoiceLibrary,voiceLibraryResponse} from './voice-library-contract.js';
import {gifRoute,allowedGif,gifResponse} from './gif-contract.js';
import { CHAT_VOICE_PATH, allowedChatVoice, chatVoiceResponse } from './chat-voice-contract.js';
import { meetingsRoute, allowedMeetings, meetingsResponse } from './meetings-contract.js';
import {upgradeRoute,allowedUpgrade,upgradeResponse} from './specialty-update-contract.js';
import {packRoute,allowedPack,packResponse} from './workspace-pack-contract.js';
import {marketRoute,allowedMarket,marketResponse} from './trading-market-contract.js';
import {practiceRoute,allowedPractice,practiceResponse} from './trading-practice-contract.js';
import {allowedLibrary,libraryPath,libraryResponse} from './personality-library-contract.js';
import {tradingRuntimeRoute,allowedTradingRuntime,tradingRuntimeResponse} from './trading-runtime-contract.js';
import {tradingAccountSetupRoute,allowedTradingAccountSetup,tradingAccountSetupResponse} from './trading-account-setup-contract.js';
import {tradingInstallRoute,allowedTradingInstall,tradingInstallResponse} from './trading-install-contract.js';
import {tradingBotRoute,allowedTradingBot,tradingBotResponse} from './trading-bot-contract.js';
import {tradingPaperRoute,allowedTradingPaper,tradingPaperResponse} from './trading-paper-contract.js';
import {skillInstallRoute,allowedSkillInstall,skillInstallResponse} from './skill-install-contract.js';
import {scheduleDefinitionRoute,allowedScheduleDefinition,scheduleDefinitionResponse} from './scheduler-definitions-contract.js';
import {scheduleAuthorizationRoute,allowedScheduleAuthorization,scheduleAuthorizationResponse} from './scheduler-authorization-contract.js';
import {allowedVerification,verificationRoute,verificationResponse} from './verification-contract.js';
import {allowedReviewer,reviewerRoute,reviewerOwnerRoute,reviewerResponse} from './reviewers-contract.js';
import {coverageRoute,allowedCoverage,coverageResponse} from './security-coverage-contract.js';
import {schedulerRoute,allowedScheduler,schedulerResponse} from './scheduler-contract.js';
import {runsRoute,allowedRuns,runsResponse} from './runs-contract.js';
import {workspaceAppsRoute,allowedWorkspaceApps,workspaceAppsResponse,sourceCatalogueRoute,allowedSourceCatalogue,sourceCatalogueResponse,appsCatalogueRoute,allowedAppsCatalogue,appsCatalogueResponse,storeRoute,allowedStore,storeResponse} from './apps-contract.js';
import {chatAddonsRoute,allowedChatAddons,chatAddonsResponse} from './chat-addons-contract.js';
import {approvalRoute,allowedApproval,approvalResponse} from './approvals-contract.js';
import { allowedConnections, connectionsRoute, connectionsResponse } from './connections-contract.js';
import {allowedTemplates,templatePath,templatesResponse} from './specialty-contract.js';
import { allowedMcpImport, mcpImportPath, mcpImportResponse } from './mcp-import-contract.js';
import { allowedSshKeys, sshKeysRoute, sshKeysResponse } from './ssh-keys-contract.js';
import { allowedTeam, teamRoute, teamResponse } from './team-contract.js';
import { allowedSkillLibrary, skillLibraryPath, skillLibraryResponse } from './skill-library-contract.js';
import { allowedGenVR, genvrRoute, genvrResponse, GENVR_BYTES, worldRoute } from './genvr-contract.js';
import { allowedChannel, channelRoute, channelResponse } from './agent-connect-contract.js';
import { allowedPersonality, personalityRoute, personalityResponse } from './personality-contract.js';
import { allowedBoard, boardRoute, boardResponse, BOARDS_PATH } from './board-contract.js';
import { allowedAgentCard, cardRoute, agentCardResponse } from './agent-card-contract.js';
import { allowedConnector, connectorRoute, connectorResponse } from './connectors-contract.js';
import { allowedLocalImport, localImportRoute, localImportResponse } from './local-import-contract.js';
import { allowedChatBoard, chatBoardRoute, chatBoardResponse } from './chat-board-contract.js';
import { allowedChatMemory, chatMemoryRoute, chatMemoryResponse, chatProposalsOf } from './chat-memory-contract.js';
import { allowedChatSearch, chatSearchRoute, chatSearchResponse } from './chat-search-contract.js';
import { allowedChatExport, chatExportRoute, chatExportResponse } from './chat-export-contract.js';
import { allowedChatSecrets, chatSecretsRoute, chatSecretsResponse, CLEANUP_PATH } from './chat-secrets-contract.js';
import { allowedMemoryPages, memoryPagesRoute, memoryPagesResponse } from './memory-pages-contract.js';
import { allowedMemoryRecall, memoryRecallRoute, memoryRecallResponse } from './memory-recall-contract.js';
import { allowedMemoryBridge, memoryBridgeRoute, memoryBridgeResponse } from './memory-bridge-contract.js';
import { allowedProjectFiles, projectFilesRoute, projectFilesResponse } from './project-files-contract.js';
import { allowedTaskLinks, taskLinksPathResponse, taskLinksRoute } from './task-links-contract.js';
import { allowedSessionLinks, sessionLinksResponse, sessionLinksRoute } from './session-links-contract.js';
import { allowedPerson, personPathResponse, personRoute } from './memory-people-contract.js';
import { allowedTrust, trustPathResponse, trustRoute } from './memory-trust-contract.js';
import { allowedCodeOpen, codeOpenResponse, codeOpenRoute } from './code-open-contract.js';
import { allowedProblemReport, problemReportResponse, problemReportRoute } from './problem-report-contract.js';
import { allowedDiscovery, discoveryRoute, discoveryResponse } from './discovery-contract.js';
import { allowedMemoryDesktop, memoryDesktopRoute, memoryDesktopResponse } from './memory-desktop-contract.js';
import { allowedTerminal, terminalPath, terminalRoute, terminalResponse, TerminalEventParser, TERMINAL_STREAM_MS } from './terminal-contract.js';
import { allowedFooter, footerRoute, footerResponse } from './footer-contract.js';
import { allowedWallpapers, wallpapersRoute, wallpapersResponse } from './wallpapers-contract.js';
import { allowedNotice, noticeRoute, noticeResponse } from './notifications-contract.js';
import { allowedMemoryHelper, memoryHelperRoute, memoryHelperResponse } from './memory-helper-contract.js';
import { allowedDownloads, downloadsRoute, downloadsResponse } from './downloads-contract.js';
import { allowedDocIndex, docIndexResponse, docIndexRoute } from './doc-index-contract.js';
import { allowedProjectTrust, projectTrustResponse, projectTrustRoute } from './project-trust-contract.js';
import { allowedStoreSwitches, storeSwitchesResponse, storeSwitchesRoute } from './store-switches-contract.js';
import { allowedBackups, backupsRoute, backupsResponse } from './backups-contract.js';
import { allowedProviders, providersResponse, providersRoute } from './providers-contract.js';
import { allowedVault, vaultRoute, vaultResponse } from './vault-contract.js';
import { allowedSecurityStatus, securityStatusRoute, securityStatusResponse } from './security-status-contract.js';
import { allowedBotChat, botChatRoute, botChatResponse } from './bot-chat-contract.js';
import { allowedChartPrefs, chartPrefsRoute, chartPrefsResponse } from './chart-prefs-contract.js';
import { allowedDepartments, departmentsRoute, departmentsResponse } from './departments-contract.js';
import { allowedFirstRun, firstRunRoute, firstRunResponse } from './first-run-contract.js';
import { allowedPhone, phoneRoute, phoneResponse } from './phone-contract.js';
import { allowedAgentRules, agentRulesRoute, agentRulesResponse } from './agent-rules-contract.js';
import { allowedOrg, orgRoute, orgResponse } from './org-contract.js';
import { allowedLibrary as allowedAgentLibrary, libraryRoute as agentLibraryRoute, libraryResponse as agentLibraryResponse } from './agent-library-contract.js';
import { allowedAvatar, avatarRoute, avatarResponse } from './agent-avatar-contract.js';
import { allowedAvatarSets, avatarSetsRoute, avatarSetsResponse } from './avatar-sets-contract.js';
import { allowedNotes, notesRoute, notesResponse } from './agent-notes-contract.js';
import { allowedAccountSettings, accountSettingsResponse, sessionsRoute, updatesRoute } from './account-settings-contract.js';
import type { TerminalFrame } from './terminal-contract.js';
import { allowedConversation, conversationPath, conversationRoute, conversationResponse, RunEventParser, RUN_IDLE_MS, RUN_STREAM_MS } from './conversation-contract.js';
import type { RunEvent } from './conversation-contract.js';
import { allowedHire, batchPath, grantsAgentId, permissionsAgentId, hireResponse, hireRoute, BATCHES_PATH, CATALOGUE_PATH, DISTRIBUTION_PATH, PLAN_PATH } from './hire-contract.js';
import type { HireRequest } from './hire';
import type { BoardRequest } from './board';
import { validDeviceToken, validLoginBody, loginContinuation } from './login-contract.js';
import { setupStatus } from './setup-status.js';
import { OWNER_SETUP_PATH, validOwnerSetupBody, ownerSetupResponse } from './owner-setup-contract.js';
import type { OwnerSetupBody, OwnerSetupCode } from './owner-setup-contract.js';
import { validChatBody, validKey, validId, chatError, SSEParser, CHAT_DEADLINE_MS, CHAT_IDLE_MS } from './chat-protocol.js';
import type { ChatBody, ChatFrame, ChatIds } from './chat-protocol.js';
import { agentResponse, validAgentId, validVersion } from './agents';
import type { AgentRequest } from './agents';
import { validatedDisplayName } from './naming';
import { namingLanguages } from './naming';
import type { SuggestionRequest } from './naming';
import { validDrawer } from './memory';
import type { MemoryRequest, MemoryController } from './memory';

import { retryAfterSeconds } from './retry-after.js';

export type Mode = 'fixture' | 'mock' | 'live';
export type User = Readonly<{ id: string; email: string; username: string; role: 'owner' | 'admin' | 'user' | 'guest'; name?: string }>;
/** What the UI calls the account: the name typed at setup, else the user name. */
export const displayName = (u: User): string => u.name ?? u.username;
type BoundaryNotice = 'published_password' | 'account_inactive' | 'rate_limited' | 'origin_not_allowed' | 'host_not_allowed';
type GoogleSetup={setupToken:string;name?:string;workspaceType?:'individual'|'company';companyName?:string;companyKind?:string;unifiedWelcome?:true};
/** What waits for the Terms: a Google start (new owner) or an email owner (SIGNIN-01). */
/** owner: email sign-up; setup: Terms before Google (older setup without the unified welcome); googleNew: Google already said this email is a NEW Girru account. */
type LegalPending={owner?:Omit<OwnerSetupBody,'legalAcceptance'>;setup?:GoogleSetup;googleNew?:{epoch:number;keep:TokenKeep|undefined}};
export type SessionState = Readonly<{ mode: Mode; epoch: number; legalConsent?:LegalConsentState; retryAfterSeconds?: number; googleAccountConfirmation?: boolean; setup?: 'checking' | 'required' | 'login' | 'unavailable'; phase: 'signed-out' | 'signing-in' | 'verifying' | 'recovery-codes' | 'authenticated' | 'signing-out'; verification?:Readonly<{method:'totp'|'recovery';expiresAt:number;provider?:'google'}>; user?: User; notice?: BoundaryNotice | 'invalid' | 'denied' | 'limited' | 'unavailable' | 'expired' | 'logout-confirmed' | 'logout-unknown' | 'recovered' | 'google-not-linked' | GoogleNotice }>;
import { SessionFailure } from './session-failure';
export { SessionFailure } from './session-failure';
export interface WireRequest { method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; path: string; body?: unknown; headers: Readonly<Record<string, string>>; signal: AbortSignal }
export interface WireResponse { status: number; body: unknown; retryAfterSeconds?: number; stream?: ReadableStream<Uint8Array>; streamIds?: ChatIds }
export type WireTransport = (request: WireRequest) => Promise<WireResponse>;
export type ConversationRequest = { method: 'GET' | 'DELETE'; path: string } | { method: 'POST' | 'PUT'; path: string; body?: unknown };
/** MEM-UI-01: the memory pages (owner only; checked by the memory-pages and memory-recall contracts). */
export type MemoryPagesRequest = { method: 'GET' | 'DELETE'; path: string } | { method: 'POST' | 'PUT' | 'PATCH'; path: string; body?: unknown };
type Request = AgentRequest | HireRequest | MemoryRequest | SuggestionRequest | BoardRequest | ConversationRequest | MemoryPagesRequest | { method: 'GET'; path: '/api/auth/me' };
const record = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const id = (x: string) => /^[A-Za-z0-9][A-Za-z0-9_.@-]{0,199}$/.test(x) && !x.includes('..');
function user(value: unknown): User {
  if (!record(value) || !['owner', 'admin', 'user', 'guest'].includes(value.role as string)
    || !['id', 'email', 'username'].every(k => typeof value[k] === 'string' && (value[k] as string).length > 0 && (value[k] as string).length <= 320)
    || !id(value.id as string)) throw new SessionFailure('unavailable');
  // The wire answer says full_name; an already projected user (projected again after login) says name.
  const name = typeof value.full_name === 'string' ? value.full_name.trim() : typeof value.name === 'string' ? value.name.trim() : '';
  return Object.freeze({ id: value.id as string, email: value.email as string, username: value.username as string, role: value.role as User['role'], ...(name && name.length <= 200 ? { name } : {}) });
}
// Reject before URL normalization. No generic URL, header, key or mutation escape hatch.
export function allowedRequest(method: string, path: string, body?: unknown): boolean {
  if(marketingRoute(path))return allowedMarketing(method,path,body);
  if(plannerRoute(path))return allowedPlanner(method,path,body);
  if(rewriteRoute(path))return allowedRewrite(method,path,body);
  if(googleAuthRoute(path))return allowedGoogleAuth(method,path,body);
  if(computerRoute(path))return allowedComputer(method,path,body);
  if(path===VOICE_LIBRARY_PATH)return allowedVoiceLibrary(method,path,body);
  if(gifRoute(path))return allowedGif(method,path,body);
  if(upgradeRoute(path))return allowedUpgrade(method,path,body);
  if(packRoute(path))return allowedPack(method,path,body);
  if(marketRoute(path))return allowedMarket(method,path,body);
  if(practiceRoute(path))return allowedPractice(method,path,body);
  if(tradingRuntimeRoute(path))return allowedTradingRuntime(method,path,body);
  if(tradingAccountSetupRoute(path))return allowedTradingAccountSetup(method,path,body);
  if(tradingInstallRoute(path))return allowedTradingInstall(method,path,body);
  if(tradingBotRoute(path))return allowedTradingBot(method,path,body);
  if(scheduleDefinitionRoute(path))return allowedScheduleDefinition(method,path,body);
  if(skillInstallRoute(path))return allowedSkillInstall(method,path,body);
  if(scheduleAuthorizationRoute(path))return allowedScheduleAuthorization(method,path,body);
  if(reviewerRoute(path))return allowedReviewer(method,path,body);
  if(verificationRoute(path))return allowedVerification(method,path,body);
  if(encryptionRoute(path))return allowedEncryption(method,path,body);
  if(coverageRoute(path))return allowedCoverage(method,path,body);
  if(tradingPaperRoute(path))return allowedTradingPaper(method,path,body);
  if(schedulerRoute(path))return allowedScheduler(method,path,body);
  if(runsRoute(path))return allowedRuns(method,path,body);
  if(sourceCatalogueRoute(path))return allowedSourceCatalogue(method,path,body);
  if(workspaceAppsRoute(path))return allowedWorkspaceApps(method,path,body);
  if(appsCatalogueRoute(path))return allowedAppsCatalogue(method,path,body);
  if(hostAppRoute(path))return allowedHostApp(method,path,body);
  if(storeRoute(path))return allowedStore(method,path,body);
  if(chatAddonsRoute(path))return allowedChatAddons(method,path,body);
  if (approvalRoute(path)) return allowedApproval(method,path,body);
  if (connectionsRoute(path)) return allowedConnections(method,path,body);
  if (mcpImportPath(path)) return allowedMcpImport(method,path,body);
  if (sshKeysRoute(path)) return allowedSshKeys(method,path,body);
  if (teamRoute(path)) return allowedTeam(method,path,body);
  if (libraryPath(path)) return allowedLibrary(method,path,body);
  if (templatePath(path)) return allowedTemplates(method,path,body);
  if (skillLibraryPath(path)) return allowedSkillLibrary(method,path,body);
  if (footerRoute(path)) return allowedFooter(method, path, body);
  if (wallpapersRoute(path)) return allowedWallpapers(method, path, body);
  if (noticeRoute(path)) return allowedNotice(method, path, body);
  if (path === '/api/me/agent-commands') return method === 'GET' ? body === undefined : method === 'PUT' && record(body) && Object.keys(body).join() === 'on' && typeof body.on === 'boolean';
  if (path === MIND_REACH_PATH) return allowedMePrefs(method, path, body);
  if (path === THEME_PATH) return method === 'GET' ? body === undefined : method === 'PUT' && record(body) && Object.keys(body).join() === 'theme' && ['system', 'light', 'dark'].includes(body.theme as string);
  if (memoryHelperRoute(path)) return allowedMemoryHelper(method, path, body);
  if (downloadsRoute(path)) return allowedDownloads(method, path, body);
  if (docIndexRoute(path)) return allowedDocIndex(method, path, body);
  if (projectTrustRoute(path)) return allowedProjectTrust(method, path, body);
  if (storeSwitchesRoute(path)) return allowedStoreSwitches(method, path, body);
  if (backupsRoute(path)) return allowedBackups(method, path, body);
  if (providersRoute(path)) return allowedProviders(method, path, body);
  if (vaultRoute(path)) return allowedVault(method, path, body);
  if (securityStatusRoute(path)) return allowedSecurityStatus(method, path, body);
  if (botChatRoute(path)) return allowedBotChat(method, path, body);
  if (chartPrefsRoute(path)) return allowedChartPrefs(method, path, body);
  if (departmentsRoute(path)) return allowedDepartments(method, path, body);
  if(reportsRoute(path))return allowedReports(method,path,body);
  if (meetingsRoute(path)) return allowedMeetings(method, path, body);
  if (firstRunRoute(path)) return allowedFirstRun(method, path, body);
  if (phoneRoute(path)) return allowedPhone(method, path, body);
  if (agentRulesRoute(path)) return allowedAgentRules(method, path, body);
  if (orgRoute(path)) return allowedOrg(method, path, body);
  if (agentLibraryRoute(path)) return allowedAgentLibrary(method, path, body);
  if (avatarRoute(path)) return allowedAvatar(method, path, body);
  if (avatarSetsRoute(path)) return allowedAvatarSets(method, path, body);
  if (notesRoute(path)) return allowedNotes(method, path, body);
  if (sessionsRoute(path) || updatesRoute(path)) return allowedAccountSettings(method, path, body);
  if (memoryDesktopRoute(path)) return allowedMemoryDesktop(method, path, body);
  if (memoryPagesRoute(path)) return allowedMemoryPages(method, path, body);
  if (memoryRecallRoute(path)) return allowedMemoryRecall(method, path, body);
  if (memoryBridgeRoute(path)) return allowedMemoryBridge(method, path, body);
  if (projectFilesRoute(path)) return allowedProjectFiles(method, path, body);
  if (taskLinksRoute(path)) return allowedTaskLinks(method, path, body);
  if (sessionLinksRoute(path)) return allowedSessionLinks(method, path, body);
  if (personRoute(path)) return allowedPerson(method, path, body);
  if (trustRoute(path)) return allowedTrust(method, path, body);
  if (codeOpenRoute(path)) return allowedCodeOpen(method, path, body);
  if (problemReportRoute(path)) return allowedProblemReport(method, path, body);
  if (discoveryRoute(path)) return allowedDiscovery(method, path, body);
  if (allowedBrowserApp(method,path,body)) return true;
  if (allowedChatVoice(method, path, body)) return true;
  if (allowedGenVR(method, path, body) || allowedChannel(method, path, body) || allowedPersonality(method, path, body) || allowedHire(method, path, body) || allowedBoard(method, path, body) || allowedConversation(method, path, body) || allowedAgentCard(method, path, body) || allowedTerminal(method, path, body) || allowedConnector(method, path, body) || allowedLocalImport(method, path, body) || allowedChatBoard(method, path, body) || allowedChatMemory(method, path, body) || allowedChatSearch(method, path, body) || allowedChatExport(method, path, body) || allowedChatSecrets(method, path, body)) return true;
  const agentId = /^\/api\/agents\/([^/?#]+)$/.exec(path)?.[1];
  if (method === 'PUT') return validAgentId(agentId) && record(body) && Object.keys(body).length === 2 && Object.keys(body).every(k => k === 'name' || k === 'expectedVersion') && typeof body.name === 'string' && validatedDisplayName(body.name) === body.name && validVersion(body.expectedVersion);
  if (method === 'GET' && body === undefined && (path === '/api/agents' || validAgentId(agentId))) return true;
  if (method === 'POST') {
    if (path === '/api/chat') return validChatBody(body);
    const decision = /^\/api\/memory\/proposals\/([A-Za-z0-9-]{1,64})\/(approve|reject)$/.exec(path);
    if (decision) return record(body) && Object.keys(body).length === 1 && typeof body.expectedReviewHash === 'string' && /^[a-f0-9]{64}$/.test(body.expectedReviewHash);
    if (path === '/api/auth/logout') return body === undefined;
    if (path === '/api/auth/login') return validLoginBody(body);
    if (path === OWNER_SETUP_PATH) return validOwnerSetupBody(body);
    return path === '/api/agents/name-suggestion' && record(body) && Object.keys(body).length === 2
      && namingLanguages.includes(body.language as never) && Array.isArray(body.exclude) && body.exclude.length <= 100
      && body.exclude.every(x => typeof x === 'string' && x.length <= 200);
  }
  if (method !== 'GET' || body !== undefined) return false;
  if (path === '/api/setup/status' || path === '/api/auth/me' || path === '/api/memory/proposals' || path === '/api/memory/proposals?status=pending' || chatProposalsOf(path) !== null) return true;
  const proposal = /^\/api\/memory\/proposals\/([^/?#]+)$/.exec(path);
  if (proposal) return /^[A-Za-z0-9-]{1,64}$/.test(proposal[1]);
  const drawer = /^\/api\/memory\/files\/([^/?#]+)\?agentId=([^&#]+)$/.exec(path);
  if (!drawer) return false;
  try {
    const d = decodeURIComponent(drawer[1]); const a = decodeURIComponent(drawer[2]);
    return validDrawer(d) && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(a) && !a.includes('..')
      && encodeURIComponent(d) === drawer[1] && encodeURIComponent(a) === drawer[2];
  } catch { return false; }
}


/** Google proved who you are, but no account in this workspace is linked to that Google identity yet. */
const GOOGLE_NOT_LINKED = 'google-not-linked';
/** Why the Google window ended without a sign-in; each has its own sentence on the sign-in screen. */
export type GoogleNotice = 'google-unfinished' | 'google-cancelled' | 'google-refused' | 'google-unreachable';
const GOOGLE_ENDED: Record<string, GoogleNotice> = {cancelled: 'google-cancelled', refused: 'google-refused', unreachable: 'google-unreachable'};
class GoogleEnded extends Error { constructor(readonly notice: GoogleNotice) { super(notice); } }
const googleEnded = (reason?: unknown) => new GoogleEnded((typeof reason === 'string' && GOOGLE_ENDED[reason]) || 'google-unfinished');
const googleNotice = (error: unknown): 'google-not-linked' | 'unavailable' | GoogleNotice => error instanceof GoogleEnded ? error.notice : error instanceof Error && error.message === GOOGLE_NOT_LINKED ? GOOGLE_NOT_LINKED : 'unavailable';
function boundaryNotice(response: WireResponse): BoundaryNotice | undefined {
  const code = record(response.body) ? response.body.code : undefined;
  if ((response.status === 403 && ['published_password', 'account_inactive', 'origin_not_allowed'].includes(code as string))
    || (response.status === 429 && code === 'rate_limited')
    || ([421, 502].includes(response.status) && code === 'host_not_allowed')) return code as BoundaryNotice;
  return undefined;
}

// Preserve only reviewed machine codes at the decision endpoint, never error text.
function safeResponse(path: string, response: WireResponse): WireResponse {
  if(googleAuthRoute(path))return {status:response.status,body:googleAuthResponse(path,response.status,response.body)};
  if(computerRoute(path))return {status:response.status,body:computerResponse(path,response.status,response.body)};
  const projected = projectResponse(path, response);
  const delay = response.status === 429 ? retryAfterSeconds(response.retryAfterSeconds) : undefined;
  return delay === undefined ? projected : { ...projected, retryAfterSeconds: delay };
}
function projectResponse(path: string, response: WireResponse): WireResponse {
  if(marketingRoute(path))return {status:response.status,body:marketingResponse(path,response.status,response.body)};
  if(plannerRoute(path))return {status:response.status,body:plannerResponse(response.status,response.body)};
  if(rewriteRoute(path))return {status:response.status,body:rewriteResponse(path,response.status,response.body)};
  if(path===VOICE_LIBRARY_PATH)return {status:response.status,body:voiceLibraryResponse(response.status,response.body)};
  if(gifRoute(path))return {status:response.status,body:gifResponse(path,response.status,response.body)};
  if(path===BROWSER_APP_PATH)return {status:response.status,body:browserAppResponse(response.status,response.body)};
  if (path === CHAT_VOICE_PATH) return {status:response.status,body:chatVoiceResponse(response.status,response.body)};
  if(upgradeRoute(path))return {status:response.status,body:upgradeResponse(path,response.status,response.body)};
  if(packRoute(path))return {status:response.status,body:packResponse(path,response.status,response.body)};
  if(marketRoute(path))return {status:response.status,body:marketResponse(path,response.status,response.body)};
  if(practiceRoute(path))return {status:response.status,body:practiceResponse(path,response.status,response.body)};
  if(tradingRuntimeRoute(path))return {status:response.status,body:tradingRuntimeResponse(path,response.status,response.body)};
  if(tradingAccountSetupRoute(path))return {status:response.status,body:tradingAccountSetupResponse(path,response.status,response.body)};
  if(tradingInstallRoute(path))return {status:response.status,body:tradingInstallResponse(path,response.status,response.body)};
  if(tradingBotRoute(path))return {status:response.status,body:tradingBotResponse(path,response.status,response.body)};
  if(scheduleDefinitionRoute(path))return {status:response.status,body:scheduleDefinitionResponse(path,response.status,response.body)};
  if(skillInstallRoute(path))return {status:response.status,body:skillInstallResponse(path,response.status,response.body)};
  if(scheduleAuthorizationRoute(path))return {status:response.status,body:scheduleAuthorizationResponse(path,response.status,response.body)};
  if(reviewerRoute(path))return {status:response.status,body:reviewerResponse(path,response.status,response.body)};
  if(verificationRoute(path))return {status:response.status,body:verificationResponse(path,response.status,response.body)};
  if(encryptionRoute(path))return {status:response.status,body:encryptionResponse(response.status,response.body,path)};
  if(coverageRoute(path))return {status:response.status,body:coverageResponse(response.status,response.body)};
  if(tradingPaperRoute(path))return {status:response.status,body:tradingPaperResponse(path,response.status,response.body)};
  if(schedulerRoute(path))return {status:response.status,body:schedulerResponse(path,response.status,response.body)};
  if(runsRoute(path))return {status:response.status,body:runsResponse(path,response.status,response.body)};
  if(sourceCatalogueRoute(path))return {status:response.status,body:sourceCatalogueResponse(response.status,response.body)};
  if(workspaceAppsRoute(path))return {status:response.status,body:workspaceAppsResponse(response.status,response.body)};
  if(appsCatalogueRoute(path))return {status:response.status,body:appsCatalogueResponse(response.status,response.body)};
  if(hostAppRoute(path))return {status:response.status,body:hostAppResponse(path,response.status,response.body)};
  if(storeRoute(path))return {status:response.status,body:storeResponse(path,response.status,response.body)};
  if(chatAddonsRoute(path))return {status:response.status,body:chatAddonsResponse(response.status,response.body)};
  if (path === '/api/setup/status') return { status: response.status, body: setupStatus(response.status, response.body) };
  if (path === OWNER_SETUP_PATH) return { status: response.status, body: ownerSetupResponse(response.status, response.body) };
  if (path === '/api/chat') return { status: response.status, body: chatError(response.status, response.body) };
  if (record(response.body) && ((response.status === 403 && ['inactive_user', 'forbidden'].includes(response.body.code as string)) || (response.status === 401 && response.body.code === 'unauthenticated'))) return { status: response.status, body: { code: response.body.code } };
  const notice = boundaryNotice(response); if (notice) return { status: response.status, body: { code: notice } };
  if (personalityRoute(path)) return { status: response.status, body: personalityResponse(path, response.status, response.body) };
  if (hireRoute(path, response.status)) return { status: response.status, body: hireResponse(path, response.status, response.body) };
  if (boardRoute(path)) return { status: response.status, body: boardResponse(path, response.status, response.body) };
  if (approvalRoute(path)) return {status:response.status,body:approvalResponse(path,response.status,response.body)};
  if (conversationRoute(path)) return { status: response.status, body: conversationResponse(path, response.status, response.body) };
  if (cardRoute(path)) return { status: response.status, body: agentCardResponse(path, response.status, response.body) };
  if (terminalRoute(path)) return { status: response.status, body: terminalResponse(path, response.status, response.body) };
  if (footerRoute(path)) return { status: response.status, body: footerResponse(response.status, response.body) };
  if (wallpapersRoute(path)) return { status: response.status, body: wallpapersResponse(response.status, response.body) };
  if (noticeRoute(path)) return { status: response.status, body: noticeResponse(response.status, response.body, path) };
  if (path === '/api/me/agent-commands') return { status: response.status, body: record(response.body) && typeof response.body.on === 'boolean' ? { on: response.body.on } : {} };
  if (path === MIND_REACH_PATH) return { status: response.status, body: response.status === 200 ? mindReachView(response.body) : mePrefsResponse(path, response.status, response.body) };
  if (path === THEME_PATH) return { status: response.status, body: record(response.body) && ['system', 'light', 'dark', null].includes(response.body.theme as string) ? { theme: response.body.theme } : {} };
  if (memoryHelperRoute(path)) return { status: response.status, body: memoryHelperResponse(path, response.status, response.body) };
  if (downloadsRoute(path)) return { status: response.status, body: downloadsResponse(path, response.status, response.body) };
  if (docIndexRoute(path)) return { status: response.status, body: docIndexResponse(path, response.status, response.body) };
  if (projectTrustRoute(path)) return { status: response.status, body: projectTrustResponse(path, response.status, response.body) };
  if (storeSwitchesRoute(path)) return { status: response.status, body: storeSwitchesResponse(response.status, response.body) };
  if (backupsRoute(path)) return { status: response.status, body: backupsResponse(path, response.status, response.body) };
  if (providersRoute(path)) return { status: response.status, body: providersResponse(path, response.status, response.body) };
  if (vaultRoute(path)) return { status: response.status, body: vaultResponse(path, response.status, response.body) };
  if (securityStatusRoute(path)) return { status: response.status, body: securityStatusResponse(path, response.status, response.body) };
  if (botChatRoute(path)) return { status: response.status, body: botChatResponse(path, response.status, response.body) };
  if (chartPrefsRoute(path)) return { status: response.status, body: chartPrefsResponse(response.status, response.body) };
  if (departmentsRoute(path)) return { status: response.status, body: departmentsResponse(response.status, response.body, path) };
  if(reportsRoute(path))return {status:response.status,body:reportsResponse(path,response.status,response.body)};
  if (meetingsRoute(path)) return { status: response.status, body: meetingsResponse(path, response.status, response.body) };
  if (firstRunRoute(path)) return { status: response.status, body: firstRunResponse(path, response.status, response.body) };
  if (phoneRoute(path)) return { status: response.status, body: phoneResponse(path, response.status, response.body) };
  if (agentRulesRoute(path)) return { status: response.status, body: agentRulesResponse(path, response.status, response.body) };
  if (orgRoute(path)) return { status: response.status, body: orgResponse(path, response.status, response.body) };
  if (agentLibraryRoute(path)) return { status: response.status, body: agentLibraryResponse(path, response.status, response.body) };
  if (avatarRoute(path)) return { status: response.status, body: avatarResponse(path, response.status, response.body) };
  if (avatarSetsRoute(path)) return { status: response.status, body: avatarSetsResponse(path, response.status, response.body) };
  if (notesRoute(path)) return { status: response.status, body: notesResponse(path, response.status, response.body) };
  if (sessionsRoute(path) || updatesRoute(path)) return { status: response.status, body: accountSettingsResponse(path, response.status, response.body) };
  if (connectionsRoute(path)) return { status: response.status, body: connectionsResponse(path, response.status, response.body) };
  if (mcpImportPath(path)) return { status: response.status, body: mcpImportResponse(path,response.status,response.body) };
  if (sshKeysRoute(path)) return { status: response.status, body: sshKeysResponse(path,response.status,response.body) };
  if (teamRoute(path)) return { status: response.status, body: teamResponse(path,response.status,response.body) };
  if (libraryPath(path)) return {status:response.status,body:libraryResponse(path,response.status,response.body)};
  if (templatePath(path)) return {status:response.status,body:templatesResponse(path,response.status,response.body)};
  if (skillLibraryPath(path)) return { status: response.status, body: skillLibraryResponse(path,response.status,response.body) };
  if (genvrRoute(path)) return { status: response.status, body: genvrResponse(path, response.status, response.body) };
  if (channelRoute(path)) return { status: response.status, body: channelResponse(path, response.status, response.body) };
  if (connectorRoute(path)) return { status: response.status, body: connectorResponse(path, response.status, response.body) };
  if (localImportRoute(path)) return { status: response.status, body: localImportResponse(path, response.status, response.body) };
  if (chatBoardRoute(path)) return { status: response.status, body: chatBoardResponse(path, response.status, response.body) };
  if (chatMemoryRoute(path)) return { status: response.status, body: chatMemoryResponse(path, response.status, response.body) };
  if (chatSearchRoute(path)) return { status: response.status, body: chatSearchResponse(path, response.status, response.body) };
  if (chatExportRoute(path)) return { status: response.status, body: chatExportResponse(path, response.status, response.body) };
  if (chatSecretsRoute(path)) return { status: response.status, body: chatSecretsResponse(path, response.status, response.body) };
  if (memoryDesktopRoute(path)) return { status: response.status, body: memoryDesktopResponse(path, response.status, response.body) };
  if (memoryPagesRoute(path)) return { status: response.status, body: memoryPagesResponse(path, response.status, response.body) };
  if (memoryRecallRoute(path)) return { status: response.status, body: memoryRecallResponse(path, response.status, response.body) };
  if (memoryBridgeRoute(path)) return { status: response.status, body: memoryBridgeResponse(path, response.status, response.body) };
  if (projectFilesRoute(path)) return { status: response.status, body: projectFilesResponse(path, response.status, response.body) };
  if (taskLinksRoute(path)) return { status: response.status, body: taskLinksPathResponse(path, response.status, response.body) };
  if (sessionLinksRoute(path)) return { status: response.status, body: sessionLinksResponse(path, response.status, response.body) };
  if (personRoute(path)) return { status: response.status, body: personPathResponse(path, response.status, response.body) };
  if (trustRoute(path)) return { status: response.status, body: trustPathResponse(path, response.status, response.body) };
  if (codeOpenRoute(path)) return { status: response.status, body: codeOpenResponse(response.status, response.body) };
  if (problemReportRoute(path)) return { status: response.status, body: problemReportResponse(path, response.status, response.body) };
  if (discoveryRoute(path)) return { status: response.status, body: discoveryResponse(path, response.status, response.body) };
  if (path === '/api/agents' || (path.startsWith('/api/agents/') && path !== '/api/agents/name-suggestion')) return agentResponse(path, response);
  if (response.status === 200 && (path === '/api/auth/login' || path === '/api/auth/me')) {
    if (!record(response.body)) throw new SessionFailure('unavailable');
    if(path==='/api/auth/login'){const continuation=loginContinuation(response.body);if(continuation)return {status:200,body:continuation};}
    const projectedUser = user(response.body.user);
    if (path === '/api/auth/me') return { status: 200, body: { user: projectedUser } };
    if (typeof response.body.token !== 'string' || !/^[A-Za-z0-9._~-]{1,8192}$/.test(response.body.token) || !validDeviceToken(response.body.deviceToken)) throw new SessionFailure('unavailable');
    return { status: 200, body: { user: projectedUser, token: response.body.token, deviceToken: response.body.deviceToken } };
  }
  if (response.status === 200) return response;
  const code = record(response.body) ? response.body.code : undefined;
  const decision = /^\/api\/memory\/proposals\/[A-Za-z0-9-]{1,64}\/(approve|reject)$/.test(path);
  const allowed = decision && ((response.status === 409 && ['already_decided', 'stale', 'review_changed'].includes(code as string)) || (response.status === 400 && code === 'review_hash_required'));
  return { status: response.status, body: allowed ? { code } : null };
}

/** The app's own origin: plain http on 127.0.0.1 with an explicit port
 * (42522 from the CLI, a random port inside the desktop app). */
export function isAppOrigin(origin: string): boolean {
  const match = /^http:\/\/127\.0\.0\.1:([1-9][0-9]{0,4})$/.exec(origin);
  return match !== null && Number(match[1]) <= 65535;
}

/** The Girru phone app's origin for the computer's chat page. The app answers
 * it itself through its end-to-end session with the computer (never the
 * network) and sets `window.girruShell` before the page loads. */
export const SHELL_ORIGIN = 'girru-app://computer';
export function isShellOrigin(origin: string, shell: unknown = (globalThis as { girruShell?: unknown }).girruShell): boolean {
  return origin === SHELL_ORIGIN && !!shell && typeof shell === 'object';
}
/** Inside the phone app the computer runs each request as the owner the phone
 * was paired for: the page holds this placeholder, never a token, and the
 * transport sends no Authorization header from there. */
export const SHELL_SESSION = 'girru-phone-session';

/** Deployment must serve these routes on this exact origin from the reviewed backend.
 * This is a client boundary, not a proxy. Static fixture preview does not implement it. */
export function createSameOriginTransport(origin: string, fetcher: typeof fetch): WireTransport {
  const shell = isShellOrigin(origin);
  if (!isAppOrigin(origin) && !shell) throw new SessionFailure('blocked');
  return async request => {
    if (!allowedRequest(request.method, request.path, request.body)) throw new SessionFailure('blocked');
    const keys = Object.keys(request.headers);
    const chat = request.path === '/api/chat';
    const runEvents = request.method === 'GET' && (conversationPath(request.path)?.kind === 'events' || terminalPath(request.path)?.kind === 'stream');
    const expected = (googleAuthRoute(request.path)&&!request.path.startsWith('/api/auth/google/link') || ['/api/auth/login', '/api/setup/status', OWNER_SETUP_PATH].includes(request.path)) ? [] : chat ? ['Authorization', 'Idempotency-Key'] : ['Authorization'];
    if (keys.length !== expected.length || keys.some(k => !expected.includes(k)) || expected.some(k => !Object.prototype.hasOwnProperty.call(request.headers, k))
      || (expected.includes('Authorization') && (request.headers.Authorization.length > 8200 || !/^Bearer [A-Za-z0-9._~-]+$/.test(request.headers.Authorization)))
      || (chat && !validKey(request.headers['Idempotency-Key']))) throw new SessionFailure('blocked');
    try {
      const response = await fetcher(origin + request.path, {
        method: request.method, body: request.body === undefined ? undefined : JSON.stringify(request.body),
        headers: { Accept: chat || runEvents ? 'text/event-stream' : 'application/json', ...(request.body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(shell ? {} : request.headers) },
        signal: request.signal, credentials: !shell && (['/api/auth/login', '/api/auth/logout','/api/auth/google/finish'].includes(request.path) || request.headers.Authorization === 'Bearer dpro-remembered-session') ? 'same-origin' : 'omit', mode: 'same-origin', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer',
      });
      if (response.redirected || response.type === 'opaqueredirect' || (response.url && response.url !== origin + request.path) || (response.status >= 300 && response.status < 400)) throw new SessionFailure('blocked');
      if (runEvents && response.status === 200) {
        if (!/^text\/event-stream(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '') || !response.body) { await response.body?.cancel(); throw new SessionFailure('unavailable'); }
        return { status: 200, body: null, stream: response.body };
      }
      if (chat && response.status === 200) {
        const runId = response.headers.get('x-run-id'), messageId = response.headers.get('x-message-id');
        if (!/^text\/event-stream(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '') || !response.body || !validId(runId) || !validId(messageId)) {
          await response.body?.cancel(); throw new SessionFailure('unavailable');
        }
        return { status: 200, body: null, stream: response.body, streamIds: { runId, messageId } };
      }
      // Never return backend error text, headers or exception messages to the UI.
      if (response.status !== 200 && response.status !== 201 && response.status !== 202) {
        let body: unknown = null;
        if ((chat || response.status === 502 || response.status === 401 || response.status === 400 || response.status === 422 || response.status === 409 || response.status === 403 || response.status === 421 || response.status === 429) && /^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')) {
          try {
            if (chat && response.body) {
              const reader = response.body.getReader(); const parts: Uint8Array[] = []; let size = 0;
              try {
                while (true) { const part = await reader.read(); if (part.done) break; size += part.value.byteLength; if (size > 16384) throw Error(); parts.push(part.value); }
                const bytes = new Uint8Array(size); let offset = 0; for (const part of parts) { bytes.set(part, offset); offset += part.length; }
                body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
              } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
            } else body = await response.json();
          } catch { /* An unparseable write failure has unknown outcome. */ }
        }
        return safeResponse(request.path, { status: response.status, body, retryAfterSeconds: response.status === 429 ? retryAfterSeconds(response.headers.get('retry-after')) : undefined });
      }
      if (!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')) throw new SessionFailure('unavailable');
      return safeResponse(request.path, { status: response.status, body: await response.json() });
    } catch { throw new SessionFailure(request.signal.aborted ? 'cancelled' : 'unavailable'); }
  };
}

/** Resuming a kept sign-in waits this long (tries × wait) for a restarting local engine. */
export const RESUME_TRIES = 15, RESUME_WAIT_MS = 1000;

/** Where a local test build keeps its sign-in across a refresh (dev-session-keep.ts). */
export type TokenKeep = { load(): string | null; save(token: string | null): void };

export class SessionClient {
  #recoveryCodes:readonly string[]|undefined;
  #verification: {email:string;challenge:string;nonce:string;method:'totp'|'recovery';expiresAt:number}|undefined;
  #token: string | undefined;
  #keep: TokenKeep | undefined;
  /** Set by resume(): a later sign-in in this tab is kept too. */
  #nextKeep: TokenKeep | undefined;
  // One private slot per client; changing account or mode discards the prior binding.
  // Logout clears authentication, but retains this advisory credential for next login.
  #device: { email: string; token: string } | undefined;
  #deviceBinding: { email: string } | undefined;
  #loginAttempt = 0;
  #state: SessionState = Object.freeze({ mode: 'fixture', phase: 'signed-out', epoch: 0 });
  #pending = new Set<AbortController>();
  #listeners = new Set<() => void>();
  constructor(private readonly transports: { mock?: WireTransport; live?: WireTransport } = {}) {
    this.transports = Object.freeze({ ...transports });
  }
  getSnapshot = () => this.#state;
  /** The current bearer, handed ONLY to a first-party extension UI that this Girru serves on its
   * own origin (e.g. /api/ext/<id>/ui in an embedded frame), so that UI acts as the signed-in
   * owner. Returns undefined unless an owner session is authenticated; the embedded UI also sends
   * same-origin cookies, so a remembered-session sentinel still authenticates by cookie. */
  embedToken(): string | undefined {
    // A method (not an own field) so the bearer is never an own enumerable property of the client.
    return this.#state.phase === 'authenticated' && this.#state.user?.role === 'owner' ? this.#token : undefined;
  }
  subscribe = (fn: () => void) => { this.#listeners.add(fn); return () => { this.#listeners.delete(fn); }; };
  recoveryCodes=():readonly string[]=>this.#state.phase==='recovery-codes'&&this.#recoveryCodes?Object.freeze([...this.#recoveryCodes]):Object.freeze([]);
  finishRecoveryCodes(){if(this.#state.phase==='recovery-codes')this.#reset(this.#state.mode,'signed-out','expired','login');}
  canUse(mode: Mode) { return mode === 'fixture' || !!this.transports[mode]; }
  #publish(state: SessionState) { this.#state = Object.freeze(state); this.#listeners.forEach(fn => fn()); }
  #reset(mode: Mode, phase: SessionState['phase'], notice?: SessionState['notice'], setup?: SessionState['setup'], delay?: number, recoveryCodes?:readonly string[]) {
    for (const controller of this.#pending) controller.abort();
    this.#pending.clear(); this.#legalGeneration++;this.#legalPending=undefined;this.#token = undefined; this.#verification=undefined;this.#recoveryCodes=recoveryCodes;
    this.#keep?.save(null); this.#keep = undefined;
    this.#publish({ mode, phase, epoch: this.#state.epoch + 1, ...(notice ? { notice } : {}), ...(setup ? { setup } : {}), ...(retryAfterSeconds(delay) !== undefined ? { retryAfterSeconds: delay } : {}) });
  }
  selectMode(mode: Mode) {
    if (!this.canUse(mode) || this.#state.phase === 'signing-out' || this.#state.phase==='recovery-codes') return;
    this.#device = undefined; this.#deviceBinding = undefined; this.#nextKeep = undefined;
    this.#reset(mode, 'signed-out');
  }
  cancel() {const flow=this.#googleFlow,pendingNonce=this.#googlePendingNonce;this.#googleFlow=undefined;this.#googlePendingNonce=undefined;this.#reset(this.#state.mode,'signed-out',this.#state.phase==='signing-out'?'logout-unknown':undefined,this.#state.setup==='login'?'login':undefined);if(flow||pendingNonce)void this.transports.live?.({method:'POST',path:'/api/auth/google/cancel',body:{...(flow?{flowId:flow.flowId}:{}),clientNonce:flow?.clientNonce??pendingNonce},headers:{},signal:AbortSignal.timeout(10000)}).catch(()=>{});}

  async #send(method: WireRequest['method'], path: string, body: unknown, token: string | undefined, epoch: number, signal?: AbortSignal, observeResponse?: (response: WireResponse) => void): Promise<WireResponse> {
    const mode = this.#state.mode;
    if (mode === 'fixture' || !allowedRequest(method, path, body)) throw new SessionFailure('blocked');
    const transport = this.transports[mode];
    if (!transport) throw new SessionFailure('blocked');
    const controller = new AbortController(); this.#pending.add(controller);
    const abort = () => controller.abort();
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) { this.#pending.delete(controller); signal.removeEventListener('abort', abort); throw new SessionFailure('blocked'); }
    try {
      const response = await transport({ method, path, ...(body === undefined ? {} : { body }), headers: token ? { Authorization: `Bearer ${token}` } : {}, signal: controller.signal });
      // The login observer may retain only an advisory rotation before cancellation.
      observeResponse?.(response);
      // A gate refusal settles this memory attempt even after its UI epoch changed.
      if (method === 'POST' && /^\/api\/memory\/proposals\/[^/]+\/(approve|reject)$/.test(path) && (response?.status === 401 || response?.status === 403)) return response;
      if (epoch !== this.#state.epoch || controller.signal.aborted) throw new SessionFailure('cancelled');
      if (!response || !Number.isInteger(response.status)) throw new SessionFailure('unavailable');
      return response;
    } catch (error) {
      if (error instanceof SessionFailure && error.code === 'blocked') throw error;
      throw new SessionFailure(epoch !== this.#state.epoch || controller.signal.aborted ? 'cancelled' : 'unavailable');
    }
    finally { this.#pending.delete(controller); signal?.removeEventListener('abort', abort); }
  }
  /** Explicit advisory GET only; never runs from mount, mode selection or login. */
  async discoverSetup() {
    if (this.#state.mode === 'fixture' || this.#state.phase !== 'signed-out' || this.#state.setup === 'checking') return;
    const mode = this.#state.mode;
    const notice = this.#state.notice?.startsWith('logout-') ? this.#state.notice : undefined;
    this.#reset(mode, 'signed-out', notice, 'checking');
    const epoch = this.#state.epoch;
    try {
      const response = await this.#send('GET', '/api/setup/status', undefined, undefined, epoch);
      if (epoch !== this.#state.epoch) return;
      const status = setupStatus(response.status, response.body);
      this.#publish({ ...this.#state, setup: status.setupRequired ? 'required' : 'login' });
    } catch {
      if (epoch === this.#state.epoch) this.#publish({ ...this.#state, setup: 'unavailable' });
    }
  }
  /**
   * INSTALLER-07: create the first owner with the one-time setup code from
   * the installation computer, then sign in with the same credentials.
   * Only after discovery reported "setup required"; never automatic.
   */
  async createOwner(input: OwnerSetupBody): Promise<{ ok: true } | { ok: false; code: OwnerSetupCode | 'unavailable' }> {
    if (this.#state.mode === 'fixture' || this.#state.phase !== 'signed-out' || this.#state.setup !== 'required') return { ok: false, code: 'unavailable' };
    if (!validOwnerSetupBody(input)) return { ok: false, code: 'missing_fields' };
    const epoch = this.#state.epoch;
    let result: ReturnType<typeof ownerSetupResponse>;
    try {
      const response = await this.#send('POST', OWNER_SETUP_PATH, { name: input.name, email: input.email, password: input.password, setupToken: input.setupToken, legalAcceptance: input.legalAcceptance, ...(input.workspaceType ? { workspaceType: input.workspaceType } : {}), ...(input.workspaceType === 'company' ? { companyName: input.companyName } : {}), ...(input.workspaceType === 'company' && input.companyKind !== undefined ? { companyKind: input.companyKind } : {}) }, undefined, epoch);
      result = ownerSetupResponse(response.status, response.body);
    } catch { return { ok: false, code: 'unavailable' }; }
    if (!result) return { ok: false, code: 'unavailable' };
    if ('code' in result) {
      // Someone finished setup meanwhile: go to sign-in.
      if (result.code === 'setup_complete' && epoch === this.#state.epoch) this.#publish({ ...this.#state, setup: 'login' });
      return { ok: false, code: result.code };
    }
    if (epoch === this.#state.epoch && this.#state.phase === 'signed-out') {
      this.#publish({ ...this.#state, setup: 'login' });
      await this.login(input.email, input.password);
    }
    return { ok: true };
  }
  /** Whether Google sign-in works on this installation (the desktop app's key store is there). */
  async googleAvailable():Promise<boolean>{if(this.#state.mode!=='live')return false;try{const r=await this.#send('GET','/api/auth/google/status',undefined,undefined,this.#state.epoch);return r.status===200&&record(r.body)&&r.body.available===true;}catch{return false;}}
  #googlePendingNonce:string|undefined;
  #googleFlow:{flowId:string;clientNonce:string;setupToken?:string}|undefined;
  #legalGeneration=0;
  #legalPending:LegalPending|undefined;
  async loginGoogle(setup?:{setupToken:string;name?:string;workspaceType?:'individual'|'company';companyName?:string;companyKind?:string;unifiedWelcome?:true}){
    if(this.#state.mode!=='live'||this.#state.phase!=='signed-out'||(setup?this.#state.setup!=='required':this.#state.setup!=='login')||this.#state.legalConsent?.status==='loading')return;
    // The Terms/Privacy gate is shown only for a NEW Girru account. A returning sign-in goes straight to Google; the unified
    // welcome asks Google first and shows the Terms only when the email is not yet a Girru account (#beginGoogle).
    if(!setup||setup.unifiedWelcome){await this.#beginGoogle(setup);return;}
    await this.#loadLegal({setup});}
  /** SIGNIN-01: a new owner by email reads and accepts the same Terms first; the owner is created only after Agree. */
  async createOwnerAfterTerms(input:Omit<OwnerSetupBody,'legalAcceptance'>){
    if(this.#state.mode==='fixture'||this.#state.phase!=='signed-out'||this.#state.setup!=='required'||this.#state.legalConsent?.status==='loading')return;
    await this.#loadLegal({owner:input});}
  async #loadLegal(pending:LegalPending){
    const generation=++this.#legalGeneration,epoch=this.#state.epoch,newGoogleAccount=pending.googleNew?{newGoogleAccount:true as const}:{};this.#legalPending=pending;this.#publish({...this.#state,legalConsent:{status:'loading',...newGoogleAccount}});
    try{const response=await this.#send('GET','/api/auth/google/policy',undefined,undefined,epoch);if(generation!==this.#legalGeneration||epoch!==this.#state.epoch)return;if(response.status!==200)throw Error();const policy=parseLegalPolicy(response.body);this.#publish({...this.#state,legalConsent:{status:'ready',policy,...newGoogleAccount}});}
    catch{if(generation===this.#legalGeneration&&epoch===this.#state.epoch)this.#publish({...this.#state,legalConsent:{status:'failed',...newGoogleAccount}});}
  }
  cancelLegalConsent(){const googleNew=this.#legalPending?.googleNew;this.#legalGeneration++;this.#legalPending=undefined;if(googleNew){this.cancel();return;}this.#publish({...this.#state,legalConsent:undefined});}
  retryLegalConsent(){const pending=this.#legalPending;if(this.#state.legalConsent?.status!=='failed'||!pending)return;if(pending.googleNew){void this.#loadLegal(pending);return;}if(pending.owner){this.#publish({...this.#state,legalConsent:undefined});void this.createOwnerAfterTerms(pending.owner);}else void this.loginGoogle(pending.setup);}
  async acceptLegalConsent():Promise<{ok:true}|{ok:false;code:OwnerSetupCode|'unavailable'}|undefined>{const policy=this.#state.legalConsent?.status==='ready'?this.#state.legalConsent.policy:undefined,pending=this.#legalPending;if(!policy||!pending)return;const legalAcceptance={accepted:true as const,version:policy.version,contentSha256:policy.contentSha256};this.#legalPending=undefined;
    if(pending.owner){this.#publish({...this.#state,legalConsent:undefined});return this.createOwner({...pending.owner,legalAcceptance});}
    if(pending.googleNew){const flow=this.#googleFlow,{epoch,keep}=pending.googleNew;if(!flow||epoch!==this.#state.epoch)return;this.#publish({...this.#state,legalConsent:undefined});try{await this.#finishGoogle(flow,epoch,keep,undefined,false,true,legalAcceptance);}catch(error){if(epoch===this.#state.epoch)this.#reset('live','signed-out',googleNotice(error),this.#state.setup);}return;}
    await this.#beginGoogle(pending.setup,legalAcceptance);return;}
  async #beginGoogle(setup:{setupToken:string;name?:string;workspaceType?:'individual'|'company';companyName?:string;companyKind?:string;unifiedWelcome?:true}|undefined,legalAcceptance?:LegalAcceptance){
    if(this.#state.mode!=='live'||this.#state.phase!=='signed-out'||(setup?this.#state.setup!=='required':this.#state.setup!=='login'))return;
    const keep=this.#nextKeep;this.#reset('live','signing-in',undefined,this.#state.setup);const epoch=this.#state.epoch;
    const bytes=new Uint8Array(32);crypto.getRandomValues(bytes);const clientNonce=btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
    this.#googlePendingNonce=clientNonce;try{const started=await this.#send('POST','/api/auth/google/start',{kind:setup?'setup':'signin',clientNonce,...setup,...(legalAcceptance?{legalAcceptance}:{})},undefined,epoch);
      if(started.status!==200||!record(started.body)||typeof started.body.flowId!=='string')throw Error();
      const flow={flowId:started.body.flowId,clientNonce,...(setup?{setupToken:setup.setupToken}:{})};this.#googleFlow=flow;this.#googlePendingNonce=undefined;
      for(let n=0;n<240;n++){if(epoch!==this.#state.epoch)return;const status=await this.#send('POST','/api/auth/google/status',{flowId:flow.flowId,clientNonce},undefined,epoch);if(status.status!==200||!record(status.body))throw Error();if(status.body.state==='failed')throw googleEnded(status.body.reason);if(status.body.state==='ready'){if(setup?.unifiedWelcome&&status.body.requiresAccountCreation===true){if(legalAcceptance)this.#publish({...this.#state,googleAccountConfirmation:true});else await this.#loadLegal({googleNew:{epoch,keep}});return;}await this.#finishGoogle(flow,epoch,keep);return;}await new Promise(resolve=>setTimeout(resolve,1000));}throw googleEnded();
    }catch(error){if(epoch===this.#state.epoch)this.#reset('live','signed-out',googleNotice(error),this.#state.setup);}
  }
  async confirmGoogleAccountCreation() {
    const flow=this.#googleFlow;
    if(!flow?.setupToken||!this.#state.googleAccountConfirmation)return;
    const epoch=this.#state.epoch;
    this.#publish({...this.#state,googleAccountConfirmation:false});
    try { await this.#finishGoogle(flow,epoch,this.#nextKeep,undefined,false,true); }
    catch(error) { if(epoch===this.#state.epoch)this.#reset('live','signed-out',googleNotice(error),this.#state.setup); }
  }
  async #finishGoogle(flow:{flowId:string;clientNonce:string;setupToken?:string},epoch:number,keep:TokenKeep|undefined,verification?:{challenge:string;nonce:string;code:string},recovery=false,confirmAccountCreation=false,legalAcceptance?:LegalAcceptance){
    const response=await this.#send('POST','/api/auth/google/finish',{...flow,...(confirmAccountCreation?{confirmAccountCreation:true}:{}),...(legalAcceptance?{legalAcceptance}:{}),...(verification?{verification}:{}),...(recovery?{recovery:true}:{})},undefined,epoch);
    if(epoch!==this.#state.epoch)return;if(response.status!==200)throw Error(response.status===409&&record(response.body)&&response.body.code==='google_account_not_linked'?GOOGLE_NOT_LINKED:'');const continuation=loginContinuation(response.body);
    if(continuation){if('verificationRequired' in continuation){if(continuation.expiresAt<=Date.now()||continuation.expiresAt>Date.now()+305000||continuation.verificationMethod!==(recovery?'recovery':'totp'))throw Error();this.#verification={email:'',challenge:continuation.challenge,nonce:continuation.nonce,method:continuation.verificationMethod,expiresAt:continuation.expiresAt};this.#googleFlow=flow;this.#publish({...this.#state,phase:'verifying',verification:{method:continuation.verificationMethod,expiresAt:continuation.expiresAt,provider:'google'}});return;}if(!recovery||!verification)throw Error();this.#googleFlow=undefined;keep?.save(null);this.#reset('live','signed-out','recovered','login');return;}
    if(recovery||!record(response.body)||typeof response.body.token!=='string'||!validDeviceToken(response.body.deviceToken))throw Error();const loginUser=user(response.body.user),token=response.body.token;const me=await this.#send('GET','/api/auth/me',undefined,token,epoch);if(epoch!==this.#state.epoch)return;if(me.status!==200||!record(me.body))throw Error();const current=user(me.body.user);if(current.id!==loginUser.id)throw Error();this.#googleFlow=undefined;this.#token=token;this.#keep=keep;keep?.save(token);this.#publish({mode:'live',phase:'authenticated',epoch,user:current});
  }
  async #continueGoogle(verification?:{challenge:string;nonce:string;code:string},recovery=false){const flow=this.#googleFlow;if(!flow)return;const keep=this.#nextKeep;this.#publish({...this.#state,phase:'signing-in'});const epoch=this.#state.epoch;try{await this.#finishGoogle(flow,epoch,keep,verification,recovery);}catch(error){if(epoch===this.#state.epoch)this.#reset('live','signed-out',googleNotice(error),'login');}}
  async login(email:string,password:string){return this.#login(email,password);}
  async startRecovery(password:string){
    const pending=this.#verification;
    if(!pending||this.#state.phase!=='verifying')return;
    if(this.#state.verification?.provider==='google')return this.#continueGoogle(undefined,true);
    return this.#login(pending.email,password,undefined,true);
  }
  async completeVerification(password:string,code:string){
    const pending=this.#verification;
    if(!pending||this.#state.phase!=='verifying')return;
    if(pending.expiresAt<=Date.now()){this.#reset(this.#state.mode,'signed-out','expired',this.#state.setup);return;}
    if(this.#state.verification?.provider==='google')return this.#continueGoogle({challenge:pending.challenge,nonce:pending.nonce,code},pending.method==='recovery');
    return this.#login(pending.email,password,{challenge:pending.challenge,nonce:pending.nonce,code},pending.method==='recovery');
  }
  async #login(email: string, password: string,verification?:{challenge:string;nonce:string;code:string},recovery=false) {
    const keep = this.#nextKeep;
    if (this.#state.mode === 'fixture' || this.#state.phase === 'signing-out' || this.#state.phase==='recovery-codes') return;
    // Discovery is advisory; explicit low-level login still authenticates through login + me.
    // Once checked, unavailable/incomplete discovery cannot fall through to a login.
    const setup = this.#state.setup;
    if (setup && setup !== 'login') return;
    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (this.#deviceBinding?.email !== normalizedEmail) {
      this.#device = undefined; this.#deviceBinding = { email: normalizedEmail };
    }
    const binding = this.#deviceBinding, mode = this.#state.mode;
    const attempt = ++this.#loginAttempt;
    const deviceToken = this.#device?.token;
    const pendingVerification=this.#verification;
    this.#reset(this.#state.mode, 'signing-in', undefined, setup);
    if(pendingVerification&&(verification||recovery))this.#publish({...this.#state,verification:Object.freeze({method:pendingVerification.method,expiresAt:pendingVerification.expiresAt})});
    const epoch = this.#state.epoch;
    try {
      const response = await this.#send('POST', '/api/auth/login', { email, password, ...(deviceToken ? { deviceToken } : {}),...(verification?{verification}:{}),...(recovery?{recovery:true}:{}) }, undefined, epoch, undefined, result => {
        // Epoch changes may cancel auth after the server rotated this credential.
        // A mode/account round trip or newer login attempt invalidates this binding.
        if (binding !== this.#deviceBinding || mode !== this.#state.mode || attempt !== this.#loginAttempt || result?.status !== 200) return;
        if(record(result.body)&&loginContinuation(result.body))return;
        this.#device = undefined;
        if (record(result.body) && validDeviceToken(result.body.deviceToken)) this.#device = { email: normalizedEmail, token: result.body.deviceToken };
      });
      if (epoch !== this.#state.epoch) return;
      if (response.status !== 200) {
        this.#reset(this.#state.mode, 'signed-out', boundaryNotice(response) ?? (response.status === 401 || response.status === 400 ? 'invalid' : response.status === 403 ? 'denied' : response.status === 429 ? 'limited' : 'unavailable'), setup, response.status === 429 ? retryAfterSeconds(response.retryAfterSeconds) : undefined); return;
      }
      const continuation=loginContinuation(response.body);
      if(continuation){
        if('verificationRequired' in continuation){
          if(continuation.verificationMethod!==(recovery?'recovery':'totp')||continuation.expiresAt<=Date.now()||continuation.expiresAt>Date.now()+300000+5000)throw new SessionFailure('unavailable');
          this.#verification={email,challenge:continuation.challenge,nonce:continuation.nonce,method:continuation.verificationMethod,expiresAt:continuation.expiresAt};
          this.#publish({...this.#state,phase:'verifying',verification:Object.freeze({method:continuation.verificationMethod,expiresAt:continuation.expiresAt})});return;
        }
        if(!recovery||!verification)throw new SessionFailure('unavailable');
        this.#device=undefined;this.#nextKeep?.save(null);
        this.#reset(this.#state.mode,'signed-out','recovered',setup);return;
      }
      if(recovery)throw new SessionFailure('unavailable');
      // A success rotates at the server even if /me later fails. Never reuse its predecessor.
      this.#device = undefined;
      if (!record(response.body) || !validDeviceToken(response.body.deviceToken) || typeof response.body.token !== 'string' || !/^[A-Za-z0-9._~-]{1,8192}$/.test(response.body.token)) throw new SessionFailure('unavailable');
      const loginUser = user(response.body.user); const token = response.body.token;
      this.#device = { email: normalizedEmail, token: response.body.deviceToken };
      const me = await this.#send('GET', '/api/auth/me', undefined, token, epoch);
      if (epoch !== this.#state.epoch) return;
      if (me.status !== 200 || !record(me.body)) throw new SessionFailure('unavailable');
      const current = user(me.body.user);
      if (current.id !== loginUser.id) throw new SessionFailure('unavailable');
      this.#token = token; this.#keep = keep; keep?.save(token); this.#publish({ mode: this.#state.mode, phase: 'authenticated', epoch, user: current });
    } catch { if (epoch === this.#state.epoch) this.#reset(this.#state.mode, 'signed-out', 'unavailable', setup); }
  }
  /**
   * Local test build only: signs back in with a kept token after a refresh
   * (checked with /api/auth/me). Returns false when there was nothing to
   * resume or the token no longer works; the kept copy is then dropped.
   */
  async resume(keep: TokenKeep): Promise<boolean> {
    if (this.#state.mode !== 'live' || this.#state.phase !== 'signed-out') return false;
    const token = keep.load();
    if (!token) { this.#nextKeep = keep; return false; }
    this.#reset('live', 'signing-in'); const epoch = this.#state.epoch;
    this.#nextKeep = keep;
    try {
      // A refresh can land while the local engine restarts (dev mode restarts it on a saved file):
      // only a clear "no such session" (401/403) ends the kept sign-in; anything else is retried for a while.
      let me: WireResponse | undefined;
      for (let attempt = 1; ; attempt++) {
        try { me = await this.#send('GET', '/api/auth/me', undefined, token, epoch); } catch { me = undefined; }
        if (epoch !== this.#state.epoch) return false;
        if (me && (me.status === 200 || me.status === 401 || me.status === 403)) break;
        if (attempt >= RESUME_TRIES) break;
        await new Promise(resolve => setTimeout(resolve, RESUME_WAIT_MS));
        if (epoch !== this.#state.epoch) return false;
      }
      if (me?.status !== 200 || !record(me.body)) {
        const ended = me?.status === 401 || me?.status === 403;
        if (ended) keep.save(null);
        this.#reset('live', 'signed-out', ended ? undefined : 'unavailable');
        return false;
      }
      this.#token = token; this.#keep = keep; keep.save(token);
      this.#publish({ mode: 'live', phase: 'authenticated', epoch, user: user(me.body.user) });
      return true;
    } catch { if (epoch === this.#state.epoch) this.#reset('live', 'signed-out', 'unavailable'); return false; }
  }
  request = async (request: Request, signal?: AbortSignal): Promise<WireResponse> => {
    if((marketingRoute(request.path)||plannerRoute(request.path)||rewriteRoute(request.path))&&this.#state.user?.role!=='owner')throw new SessionFailure('blocked');
    if (!this.#token || this.#state.phase !== 'authenticated') throw new SessionFailure('blocked');
    // The public adapter transport cannot call login/logout or add arbitrary request fields.
    if (googleAuthRoute(request.path)&&!request.path.startsWith('/api/auth/google/link') || request.path === '/api/setup/status' || request.path === OWNER_SETUP_PATH || request.path === '/api/chat' || request.path === '/api/auth/login' || request.path === '/api/auth/logout' || Object.keys(request).some(k => !['method', 'path', 'body'].includes(k))) throw new SessionFailure('blocked');
    if((verificationRoute(request.path)||reviewerRoute(request.path))&&this.#state.user?.role==='guest')throw new SessionFailure('blocked');
    if(upgradeRoute(request.path)&&this.#state.user?.role!=='owner')throw new SessionFailure('blocked');
    if(skillInstallRoute(request.path)&&this.#state.user?.role!=='owner')throw new SessionFailure('blocked');
    if(tradingRuntimeRoute(request.path)&&(this.#state.mode!=='live'||this.#state.user?.role!=='owner'))throw new SessionFailure('blocked');
    if(tradingAccountSetupRoute(request.path)&&(this.#state.mode!=='live'||this.#state.user?.role!=='owner'))throw new SessionFailure('blocked');
    if(tradingInstallRoute(request.path)&&(this.#state.mode!=='live'||this.#state.user?.role!=='owner'))throw new SessionFailure('blocked');
    if(tradingBotRoute(request.path)&&this.#state.user?.role!=='owner')throw new SessionFailure('blocked');
    if(tradingPaperRoute(request.path)&&this.#state.user?.role!=='owner')throw new SessionFailure('blocked');
    if(scheduleDefinitionRoute(request.path)&&this.#state.user?.role!=='owner')throw new SessionFailure('blocked');
    if(scheduleAuthorizationRoute(request.path)&&this.#state.user?.role!=='owner')throw new SessionFailure('blocked');
    if(reviewerOwnerRoute(request.path)&&this.#state.user?.role!=='owner')throw new SessionFailure('blocked');
    if((updatesRoute(request.path)&&this.#state.user?.role!=='owner')||(sessionsRoute(request.path)&&this.#state.user?.role==='guest'))throw new SessionFailure('blocked');
    if (conversationPath(request.path)?.kind === 'approval' && this.#state.user?.role !== 'owner') throw new SessionFailure('blocked');
    if ((conversationRoute(request.path) || chatSearchRoute(request.path) || chatExportRoute(request.path) || chatSecretsRoute(request.path)) && this.#state.user?.role === 'guest') throw new SessionFailure('blocked');
    if (request.path === CLEANUP_PATH && this.#state.user?.role !== 'owner') throw new SessionFailure('blocked');
    if (worldRoute(request.path) && this.#state.user?.role !== 'owner') throw new SessionFailure('blocked');
    if (teamRoute(request.path) && this.#state.user?.role !== 'owner') throw new SessionFailure('blocked');
    if ((reportsRoute(request.path) || meetingsRoute(request.path) || marketRoute(request.path) || practiceRoute(request.path) || packRoute(request.path) || workspaceAppsRoute(request.path) || sourceCatalogueRoute(request.path) || appsCatalogueRoute(request.path) || storeRoute(request.path) || hostAppRoute(request.path) || chatAddonsRoute(request.path) || request.path === '/api/chat/project-folders' || approvalRoute(request.path) || connectionsRoute(request.path) || libraryPath(request.path) || templatePath(request.path) || mcpImportPath(request.path) || sshKeysRoute(request.path) || channelRoute(request.path) || connectorRoute(request.path) || localImportRoute(request.path) || chatBoardRoute(request.path) || chatMemoryRoute(request.path)) && this.#state.user?.role !== 'owner') throw new SessionFailure('blocked');
    if ((memoryDesktopRoute(request.path) || memoryPagesRoute(request.path) || memoryRecallRoute(request.path) || memoryBridgeRoute(request.path) || projectFilesRoute(request.path) || taskLinksRoute(request.path) || sessionLinksRoute(request.path) || personRoute(request.path) || trustRoute(request.path) || docIndexRoute(request.path) || projectTrustRoute(request.path) || codeOpenRoute(request.path) || discoveryRoute(request.path)) && this.#state.user?.role !== 'owner') throw new SessionFailure('blocked');
    if (terminalRoute(request.path) && (this.#state.user?.role !== 'owner' || terminalPath(request.path)?.kind === 'stream')) throw new SessionFailure('blocked');
    if (request.method === 'PUT' && !conversationRoute(request.path) && this.#state.user?.role !== 'owner') throw new SessionFailure('blocked');
    if (request.method === 'POST' && request.path.startsWith('/api/memory/') && this.#state.user?.role !== 'owner') throw new SessionFailure('blocked');
    if ((personalityRoute(request.path) || cardRoute(request.path) || (request.method === 'DELETE' && !conversationRoute(request.path) && !chatSecretsRoute(request.path))) && this.#state.user?.role !== 'owner') throw new SessionFailure('blocked');
    if (orgRoute(request.path) && this.#state.user?.role !== 'owner') throw new SessionFailure('blocked');
    if (phoneRoute(request.path) && this.#state.user?.role !== 'owner') throw new SessionFailure('blocked');
    if ((agentLibraryRoute(request.path) || avatarRoute(request.path) || avatarSetsRoute(request.path) || notesRoute(request.path)) && this.#state.user?.role !== 'owner') throw new SessionFailure('blocked');
    if (((request.method === 'POST' && request.path === '/api/agents') || grantsAgentId(request.path) || request.path === CATALOGUE_PATH || request.path === PLAN_PATH || request.path === DISTRIBUTION_PATH || request.path === BATCHES_PATH || batchPath(request.path) || permissionsAgentId(request.path) || request.path === BOARDS_PATH || request.path.startsWith(`${BOARDS_PATH}/`)) && this.#state.user?.role !== 'owner') throw new SessionFailure('blocked');
    const epoch = this.#state.epoch;
    const result = await this.#send(request.method, request.path, 'body' in request ? request.body : undefined, this.#token, epoch, signal);
    if (epoch !== this.#state.epoch){if(practiceRoute(request.path)||tradingRuntimeRoute(request.path)||tradingAccountSetupRoute(request.path)||tradingInstallRoute(request.path)||tradingBotRoute(request.path)||tradingPaperRoute(request.path)||skillInstallRoute(request.path)||verificationRoute(request.path)||reviewerRoute(request.path)||scheduleAuthorizationRoute(request.path)||scheduleDefinitionRoute(request.path))throw new SessionFailure('cancelled');return safeResponse(request.path,result);}
    if(verificationRoute(request.path)&&result.status===200&&request.method==='POST'&&(request.path.endsWith('/confirm')||request.path.endsWith('/disable'))){
      const projected=safeResponse(request.path,result);
      if(!record(projected.body)||projected.body.requiresSignIn!==true)throw new SessionFailure('unavailable');
      const codes=request.path.endsWith('/confirm')&&Array.isArray(projected.body.recoveryCodes)?Object.freeze([...projected.body.recoveryCodes]) as readonly string[]:undefined;
      if(request.path.endsWith('/confirm')&&!codes)throw new SessionFailure('unavailable');
      this.#nextKeep?.save(null);
      this.#reset(this.#state.mode,codes?'recovery-codes':'signed-out',codes?undefined:'expired','login',undefined,codes);
      return {status:200,body:{requiresSignIn:true}};
    }
    if (result.status === 403 && record(result.body) && result.body.code === 'inactive_user') this.#reset(this.#state.mode, 'signed-out', 'denied');
    if (result.status === 401) this.#reset(this.#state.mode, 'signed-out', 'expired');
    const notice = boundaryNotice(result);
    if (notice || result.status === 429 || result.status === 421) this.#publish({ ...this.#state, notice: notice ?? (result.status === 429 ? 'limited' : 'unavailable'), retryAfterSeconds: result.status === 429 ? retryAfterSeconds(result.retryAfterSeconds) : undefined });
    return safeResponse(request.path, result);
  };
  /** One explicit POST, scoped to the authenticated epoch until the reader closes. */
  chat = async (body: ChatBody, key: string, onFrame: (frame: ChatFrame) => void, signal: AbortSignal): Promise<WireResponse> => {
    if (!this.#token || this.#state.phase !== 'authenticated' || this.#state.user?.role === 'guest' || !validChatBody(body) || !validKey(key)) throw new SessionFailure('blocked');
    const { mode, epoch } = this.#state;
    const transport = mode === 'fixture' ? undefined : this.transports[mode];
    if (!transport) throw new SessionFailure('blocked');
    const controller = new AbortController(); this.#pending.add(controller);
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    const abort = () => { controller.abort(); void reader?.cancel().catch(() => {}); };
    let deadlineReached = false;
    const timer = setTimeout(() => { deadlineReached = true; abort(); }, CHAT_DEADLINE_MS);
    let idle = setTimeout(abort, CHAT_IDLE_MS);
    signal.addEventListener('abort', abort, { once: true });
    controller.signal.addEventListener('abort', () => { void reader?.cancel().catch(() => {}); }, { once: true });
    const active = () => { if (controller.signal.aborted || epoch !== this.#state.epoch) throw new SessionFailure('cancelled'); };
    try {
      if (signal.aborted) abort(); active();
      const response = await transport({ method: 'POST', path: '/api/chat', body: JSON.parse(JSON.stringify(body)),
        headers: { Authorization: `Bearer ${this.#token}`, 'Idempotency-Key': key }, signal: controller.signal });
      if (controller.signal.aborted || epoch !== this.#state.epoch) { await response.stream?.cancel(); active(); }
      if (!Number.isInteger(response.status) || response.status < 100 || response.status > 599) throw new SessionFailure('unavailable');
      if (response.status !== 200) {
        const safe = safeResponse('/api/chat', response);
        if (safe.status === 401) this.#reset(mode, 'signed-out', 'expired');
        else if (safe.status === 403 && record(safe.body) && safe.body.code === 'inactive_user') this.#reset(mode, 'signed-out', 'denied');
        else { const notice = boundaryNotice(safe); if (notice || safe.status === 429) this.#publish({ ...this.#state, notice: notice ?? 'limited', retryAfterSeconds: safe.status === 429 ? retryAfterSeconds(safe.retryAfterSeconds) : undefined }); }
        return safe;
      }
      if (!response.stream) throw new SessionFailure('unavailable');
      reader = response.stream.getReader();
      const parser = new SSEParser(response.streamIds);
      while (true) {
        const part = await reader.read(); active();
        clearTimeout(idle); idle = setTimeout(abort, CHAT_IDLE_MS);
        if (part.done) { parser.finish(); break; }
        for (const frame of parser.push(part.value)) { active(); onFrame(frame); }
      }
      return { status: 200, body: null };
    } catch { throw new SessionFailure(epoch !== this.#state.epoch || signal.aborted ? 'cancelled' : deadlineReached ? 'deadline' : controller.signal.aborted ? 'cancelled' : 'unavailable'); }
    finally { clearTimeout(timer); clearTimeout(idle); await reader?.cancel().catch(() => {}); reader?.releaseLock(); this.#pending.delete(controller); signal.removeEventListener('abort', abort); }
  };
  /**
   * Reads a chat run's events after `after` until the run ends, the reader's
   * time cap passes or the signal aborts. Resolves with the last sequence
   * number seen and whether the run's end event arrived; the caller
   * re-attaches with that number when it did not.
   */
  runEvents = async (runId: string, after: number, onEvent: (event: RunEvent) => void, signal: AbortSignal): Promise<{ last: number; ended: boolean }> => {
    const path = `/api/chat/runs/${runId}/events${after > 0 ? `?after=${after}` : ''}`;
    if (!this.#token || this.#state.phase !== 'authenticated' || this.#state.user?.role === 'guest' || conversationPath(path)?.kind !== 'events') throw new SessionFailure('blocked');
    const { mode, epoch } = this.#state;
    const transport = mode === 'fixture' ? undefined : this.transports[mode];
    if (!transport) throw new SessionFailure('blocked');
    const controller = new AbortController(); this.#pending.add(controller);
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    const abort = () => { controller.abort(); void reader?.cancel().catch(() => {}); };
    const cap = setTimeout(abort, RUN_STREAM_MS + 5000);
    let idle = setTimeout(abort, RUN_IDLE_MS + 5000);
    signal.addEventListener('abort', abort, { once: true });
    const parser = new RunEventParser(after);
    try {
      if (signal.aborted) throw new SessionFailure('cancelled');
      const response = await transport({ method: 'GET', path, headers: { Authorization: `Bearer ${this.#token}` }, signal: controller.signal });
      if (epoch !== this.#state.epoch) { await response.stream?.cancel(); throw new SessionFailure('cancelled'); }
      if (response.status === 401) { this.#reset(mode, 'signed-out', 'expired'); throw new SessionFailure('cancelled'); }
      if (response.status === 404) throw new SessionFailure('unavailable');
      if (response.status !== 200 || !response.stream) throw new SessionFailure('unavailable');
      reader = response.stream.getReader();
      while (true) {
        const part = await reader.read();
        if (epoch !== this.#state.epoch) throw new SessionFailure('cancelled');
        clearTimeout(idle); idle = setTimeout(abort, RUN_IDLE_MS + 5000);
        if (part.done) { parser.finish(); break; }
        for (const event of parser.push(part.value)) onEvent(event);
        if (parser.ended) break;
      }
      return { last: parser.last, ended: parser.ended };
    } catch (error) {
      if (error instanceof SessionFailure && error.code !== 'unavailable') throw error;
      // A dropped or capped connection is not a failed run: report how far we got.
      if (controller.signal.aborted && !signal.aborted && epoch === this.#state.epoch) return { last: parser.last, ended: parser.ended };
      throw new SessionFailure(signal.aborted || epoch !== this.#state.epoch ? 'cancelled' : 'unavailable');
    } finally {
      clearTimeout(cap); clearTimeout(idle); await reader?.cancel().catch(() => {}); reader?.releaseLock();
      this.#pending.delete(controller); signal.removeEventListener('abort', abort);
    }
  };
  /**
   * Reads a terminal's output after `after` until it exits, the reader's cap
   * passes or the signal aborts (owner only). Resolves with the last sequence
   * number and whether the shell exited; the caller re-attaches otherwise.
   */
  terminalStream = async (id: string, after: number, onFrame: (frame: TerminalFrame) => void, signal: AbortSignal): Promise<{ last: number; ended: boolean }> => {
    const path = `/api/terminal/sessions/${id}/stream${after > 0 ? `?after=${after}` : ''}`;
    if (!this.#token || this.#state.phase !== 'authenticated' || this.#state.user?.role !== 'owner' || terminalPath(path)?.kind !== 'stream') throw new SessionFailure('blocked');
    const { mode, epoch } = this.#state;
    const transport = mode === 'fixture' ? undefined : this.transports[mode];
    if (!transport) throw new SessionFailure('blocked');
    const controller = new AbortController(); this.#pending.add(controller);
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    const abort = () => { controller.abort(); void reader?.cancel().catch(() => {}); };
    const cap = setTimeout(abort, TERMINAL_STREAM_MS + 5000);
    let idle = setTimeout(abort, RUN_IDLE_MS + 5000);
    signal.addEventListener('abort', abort, { once: true });
    const parser = new TerminalEventParser(after);
    try {
      if (signal.aborted) throw new SessionFailure('cancelled');
      const response = await transport({ method: 'GET', path, headers: { Authorization: `Bearer ${this.#token}` }, signal: controller.signal });
      if (epoch !== this.#state.epoch) { await response.stream?.cancel(); throw new SessionFailure('cancelled'); }
      if (response.status === 401) { this.#reset(mode, 'signed-out', 'expired'); throw new SessionFailure('cancelled'); }
      if (response.status === 404) return { last: parser.last, ended: true };
      if (response.status !== 200 || !response.stream) throw new SessionFailure('unavailable');
      reader = response.stream.getReader();
      while (true) {
        const part = await reader.read();
        if (epoch !== this.#state.epoch) throw new SessionFailure('cancelled');
        clearTimeout(idle); idle = setTimeout(abort, RUN_IDLE_MS + 5000);
        if (part.done) { parser.finish(); break; }
        for (const frame of parser.push(part.value)) onFrame(frame);
        if (parser.ended) break;
      }
      return { last: parser.last, ended: parser.ended };
    } catch (error) {
      if (error instanceof SessionFailure && error.code !== 'unavailable') throw error;
      if (controller.signal.aborted && !signal.aborted && epoch === this.#state.epoch) return { last: parser.last, ended: parser.ended };
      throw new SessionFailure(signal.aborted || epoch !== this.#state.epoch ? 'cancelled' : 'unavailable');
    } finally {
      clearTimeout(cap); clearTimeout(idle); await reader?.cancel().catch(() => {}); reader?.releaseLock();
      this.#pending.delete(controller); signal.removeEventListener('abort', abort);
    }
  };
  async logoutAllDevices() {
    if (!this.#token || this.#state.phase !== 'authenticated') return;
    const token = this.#token; const mode = this.#state.mode;
    this.#reset(mode, 'signing-out'); const epoch = this.#state.epoch;
    try {
      const result = await this.#send('POST', '/api/auth/logout', undefined, token, epoch);
      const confirmed = result.status === 200 && record(result.body) && result.body.success === true;
      this.#reset(mode, 'signed-out', confirmed ? 'logout-confirmed' : 'logout-unknown');
    } catch { if (epoch === this.#state.epoch) this.#reset(mode, 'signed-out', 'logout-unknown'); }
  }
}

/** Synchronous session subscription clears private memory before any React unmount. */
export function bindMemorySession(client: SessionClient, controller: MemoryController): () => void {
  const sync = () => {
    const state = client.getSnapshot();
    controller.setContext({ ...controller.getSnapshot().context,
      userId: state.user?.id ?? '', session: String(state.epoch),
      access: state.phase === 'authenticated' && state.user?.role === 'owner' ? 'owner' : 'denied',
    });
  };
  sync();
  const unsubscribe = client.subscribe(sync);
  return () => { unsubscribe(); controller.invalidate(); };
}

/** R40: What Mind can reach, as the page needs it (anything else is dropped). */
export function mindReachResponse(b: unknown): Record<string, unknown> { return mindReachView(b); }
