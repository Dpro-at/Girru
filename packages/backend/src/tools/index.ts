import { currentChatRun, COORDINATOR_DROPPED_TOOLS } from '../services/chat-run-context.js';
import { runCommandTool, runCommandOwnerTool } from './core/run-command.js';
import {computerNativeTools} from '../devices/native.js';
import {computerSyncApplyTool} from '../devices/sync-tool.js';
import {syntheticComputerTools} from '../devices/tool.js';
import {workspaceControlApplyTool,teamControlApplyTool} from './tasks/workspace-control.js';
import {displayCatalogueTool} from './display-catalogue.js';
import {reportPublishTool} from './tasks/report-publication.js';
import {teamAdminTools} from './tasks/team-admin.js';
import {teamControlTools} from './tasks/team-control.js';
import {meetingAttendanceTool,meetingHost,meetingHostSync} from './meetings/attendance.js';
import { avatarDesignTool } from './avatar-design.js';
import { wallpaperStepTool } from './wallpaper-step.js';
import { wallpaperPicturesOn } from '../services/wallpaper-switch.js';
import { wallpaperPlacesTool } from './wallpaper-places.js';
import { wallpaperPictureMakeTool, wallpaperPicturesTool } from './wallpaper-pictures.js';
import { wallpaperMaker, wallpaperMakerSync } from '../services/wallpaper-worlds.js';
import { vaultTool } from './vault.js';
import { avatarDesigner, avatarDesignerSync } from '../services/avatar-design.js';
import {mainAdminEligible,mainAdminEligibleSync} from './tasks/team-admin-authority.js';
import {specialtyLibraryTool,specialtyApplyTool} from './specialties.js';
import { teamListTool, teamDelegateTool, teamDelegateToolP8, teamResultsTool } from './tasks/team.js';
import { quickHelperTool, quickHelperResultTool } from './tasks/quick-helper.js';
import {narrowProjectMemory,narrowProjectMemorySync} from './memory/project-access.js';
/**
 * Tools System - Main Export
 *
 * This module exports all available tools and utilities for creating
 * and managing the tools registry.
 */

export * from './types.js';
export * from './registry.js';
export * from './grants.js';

// Re-export organized tools
export * from './core/index.js';
export * from './memory/index.js';
export * from './desktop/index.js';
export * from './storage/index.js';
export * from './cli/index.js';
export * from './notifications/index.js';
export * from './credentials/index.js';

// Utility function to create a pre-configured registry
import { loadRunPermissions, loadRunPermissionsSync, type RunScope } from './agent-permissions.js';
import { ToolsRegistry } from './registry.js';
import type { ToolExecutionContext } from './types.js';
import { defaultGrants, loadAgentGrants, loadAgentGrantsSync } from './grants.js';

// Import tools from organized directories
import {
  execTool,
  readTool,
  writeTool, editTool,
  webFetchTool,
  executeCodeTool,
} from './core/index.js';
import { gifSearchTool } from './core/gif-search.js'; // GIF-01

import {
  memorySaveTool,
  memorySearchTool,
  memoryReflectTool,
  memoryStatsTool,
  memoryEditTool,
  memoryDeleteTool,
  memoryForgetTool,
  memoryDoctorTool,
  memoryDoctorFixTool,
  memoryGraphTool,
  memoryScopesTool,
  memoryScopeApplyTool,
  memoryAccessApplyTool,
  memoryScopeForgetTool,
  memoryTrashTool, memoryRestoreTool, memoryTrashEmptyTool, memoryProjectTrashTool, memoryGroupsTool, memoryGroupApplyTool, memoryAboutYouTool, memoryAboutYouAskTool,
  memoryHelperStatusTool, memoryHelperSettingsTool, memoryNightRunTool, memoryNightStopTool,
  projectDesignTool, projectDesignApplyTool, projectDatabasesTool, projectDatabasesApplyTool,
  memoryMoveTool,
  memoryBridgeTool,
  memoryBridgeApplyTool,
  projectSyncTool,
  projectSyncApplyTool,
  memoryReviewTool,
  memoryReviewDecideTool,
  memoryReviewRoutineTool,
  memoryPersonExportTool, memoryPersonForgetTool, memoryPrivacyReviewTool, memoryPrivacyDecideTool, memoryTrustReviewTool, memoryCorrectedCheckedTool, memoryQuestionAnswerTool, memoryQuestionForgetTool, projectTrustReviewTool, projectTrustApplyTool,
  memoryGraphReviewTool,
  memoryGraphTopicTool,
  memoryGraphSyncTool,
  memoryLessonsTool,
  memoryLessonsReviewTool,
  memoryRecallTool,
} from './memory/index.js';

import {
  desktopControlTool, openInCodeTool, screenAgentTool,
} from './desktop/index.js';

import {
  storageSaveTool,
  storageSearchTool,
  storageDeleteTool,
} from './storage/index.js';

import {
  geminiCliTool,
  claudeCliTool,
} from './cli/index.js';

import {
  createReminderTool,
} from './notifications/index.js';

import {
  credentialsSaveTool,
} from './credentials/index.js';

import { planStepsTool } from './plan/plan-steps.js';
import { replyWithVoiceTool, voiceSetupTool, voiceStatusTool } from './reply-voice.js';
import { askChoiceTool } from './plan/ask-choice.js';
import { storeSuggestTool } from './store-suggest.js';
import { sessionTools } from './tasks/sessions.js';
import { askCodingAppTool } from './cli/ask-coding-app.js';
import { boardSuggestCardTool, boardCardPeopleTool, boardCardRunTool } from './board/board-suggest.js';
import { computerOfferTool } from './computer-offer.js';
import { projectProposeTool } from './project-propose.js';
import { ruleSuggestTool } from './rules/rule-suggest.js';
import { handoffReadTool, handoffSaveTool, handoffSaveToolP8 } from './handoff/handoff.js';
import { runNoteTool } from './handoff/run-note.js';
import { storeP8Enabled } from '../services/store-p8.js';
import { guideReadTool } from './skills/guide-read.js';
import { storeP2Enabled } from '../services/agent-context/switch.js';
import { boardCheckTool, boardChecklistTool, boardCommentTool, boardMoveTool, boardMyCardsTool, boardReviewTool, boardTaskUpdateTool } from './board/board-tools.js';

import {
  skillInstallTool,
} from './skill-install.js';
import { discoveryTool, discoveryApplyTool } from './discovery.js';
import { phoneDevicesTool } from './phone.js';
import { approvalsListTool } from './approvals-list.js';
import { girruUpdateCheckTool, girruUpdateInstallTool } from './app-update.js';
import { companyInviteCancelTool, companyInviteTool, companyPeopleTool } from './company.js';
import { chatTasksTool, uiOpenPanelTool } from './chat-tasks.js';
import { scheduleTaskTool } from './tasks/schedule-task.js';
import { chatAgentsListTool, chatOpenWithAgentTool, chatAgentPinTool } from './chat-agents.js';
import { macAppsTool, macTaskStartTool, macPressOwnerTool } from './desktop/mac-control.js';
import { chatAddFolderTool, chatFoldersTool } from './chat-folders.js';
import { mindWorksAtHome } from './core/mind-reach.js';
import { givenAccess } from '../services/agent-paths.js';

import { getMcpTools, getMcpToolsSync, isMcpToolName } from '../mcp-client/index.js';

// Global registry of extension-provided tools (registered at extension startup)
import type { Tool } from './types.js';

const extensionTools: Tool[] = [];

/** Built-in tools, in registration order. */
const CORE_TOOLS: Tool[] = [
  teamListTool, teamDelegateTool, teamResultsTool, quickHelperTool, quickHelperResultTool,
  ...teamAdminTools,...teamControlTools,meetingAttendanceTool,workspaceControlApplyTool,teamControlApplyTool,reportPublishTool,displayCatalogueTool,
  specialtyLibraryTool, specialtyApplyTool,
  execTool, runCommandTool, runCommandOwnerTool, readTool, writeTool, editTool, webFetchTool, gifSearchTool, executeCodeTool, // CP15: commands in the chat's project folder
  memorySaveTool, memorySearchTool, memoryReflectTool, memoryStatsTool, memoryEditTool, memoryDeleteTool, memoryForgetTool, memoryGraphTool,
  memoryDoctorTool, memoryDoctorFixTool, memoryMoveTool,
  memoryScopesTool, memoryScopeApplyTool, memoryAccessApplyTool, memoryScopeForgetTool,
  projectDesignTool, projectDesignApplyTool, projectDatabasesTool, projectDatabasesApplyTool, // DESIGN-FIND-01 / PROJECT-TECH-01: reads for the project's runs; changes need owner approval
  memoryHelperStatusTool, memoryHelperSettingsTool, memoryNightRunTool, memoryNightStopTool, // MEM-PANEL-01: owner-only helper status, Run now / Stop; settings need owner approval
  memoryTrashTool, memoryRestoreTool, memoryTrashEmptyTool, memoryProjectTrashTool, memoryGroupsTool, memoryGroupApplyTool, memoryAboutYouTool, memoryAboutYouAskTool, // MEM-UX-02: owner-only Trash + groups; empty / project trash / group changes need owner approval
  memoryBridgeTool, memoryBridgeApplyTool, // MEM-BRIDGE-01: owner-only; apply needs owner approval
  projectSyncTool, projectSyncApplyTool, // PROJECT-SYNC-01: one preview for files + handoff + facts; apply needs owner approval
  discoveryTool, discoveryApplyTool, // DISCOVER-01: what coding agents left on this computer; owner-only; apply needs owner approval
  wallpaperStepTool, // LIVE-WALLPAPER-STEPS-01: the step row under a live wallpaper, only in the chat beside it
  avatarDesignTool, // AVATAR-MAKE-01: show pictures / apply the kit, only in the owner's own "Make your own…" chat
  chatAddFolderTool, chatFoldersTool, // CHAT-FOLDER-ASK-01: ask to add a folder (always the owner's Allow), read the chat's folders
  chatTasksTool, uiOpenPanelTool, // CHAT-TASKS-01: read this chat's tasks; show the owner a side panel tab (read only, changes nothing)
  chatAgentsListTool, chatOpenWithAgentTool, chatAgentPinTool, // BOT-CHAT-01: owner's own chat only; read the Bot list, open a direct chat in the owner's window, pin/hide (undoable)
  companyPeopleTool, companyInviteTool, companyInviteCancelTool, // TEAM-ACCESS-01: read the company's people; invite / cancel a link with the owner's Allow
  girruUpdateCheckTool, girruUpdateInstallTool, // APP-UPDATE-CHAT-01: what is new in Girru (read only); updating always waits for the owner's Allow
  approvalsListTool, // APPROVAL-CALM-01: the calling agent's own waiting requests in plain words; read only, never another agent's
  phoneDevicesTool, // MOB-PAIR-01: the paired phones, read only and owner-only; no tool pairs, allows or forgets a phone
  memoryReviewTool, memoryReviewDecideTool, memoryReviewRoutineTool, memoryGraphReviewTool, memoryGraphTopicTool, memoryGraphSyncTool, memoryRecallTool, // owner's review inbox, topics + reply trace; decisions need owner approval
  memoryLessonsTool, memoryLessonsReviewTool, // MEM-RSI-01: owner-only evidence-gated lessons; review (reverse/confirm/forget) needs owner approval
  memoryPersonExportTool, memoryPersonForgetTool, memoryPrivacyReviewTool, memoryPrivacyDecideTool, // STORE-MAP-01 P9: one person, personal-data review (P9 only); export / forget / decide need owner approval
  memoryTrustReviewTool, memoryCorrectedCheckedTool, memoryQuestionAnswerTool, memoryQuestionForgetTool, projectTrustReviewTool, projectTrustApplyTool, // STORE-MAP-01 P9b screens (P9b only): corrected after use, open questions; changes need owner approval
  openInCodeTool, // CODE-OPEN-01: a file in a project or the data folder, at a line; needs owner approval
  desktopControlTool,
  screenAgentTool,
  macAppsTool, macTaskStartTool, macPressOwnerTool, // SCREEN-SWITCH-01: the apps the owner chose, one approved task at a time
  storageSaveTool, storageSearchTool, storageDeleteTool,
  createReminderTool,
  credentialsSaveTool,
  vaultTool, // VAULT-01: use Vault items without seeing them; each item lists the agents that may use it
  skillInstallTool,
  boardMyCardsTool, boardCommentTool, boardMoveTool, boardReviewTool, boardChecklistTool, boardCheckTool, boardTaskUpdateTool, // BOARD-02/03: only the agent's own board cards; TASKLOG-01: their task in the project's task file
  planStepsTool, // CHAT-PRO-02 H: the agent's own live task plan (self-only, no grant)
  replyWithVoiceTool, voiceStatusTool, voiceSetupTool, // VOICE-REPLY-01 + VOICE-STATUS-01 + VOICE-SETUP-01: the agent answers with its own voice when the owner asks (self-only, no grant)
  storeSuggestTool, // STORE-SUGGEST-01: a missing tool becomes a Store card in the chat (self-only, no grant)
  askChoiceTool, // CHAT-LIVE-01: the agent asks the owner to choose, with buttons (self-only, no grant)
  ...sessionTools, // CHAT-ORCH-01: sub-sessions (start asks the owner; only coordinators in the owner's chat)
  ruleSuggestTool, // RULES-01: suggests a rule; only the owner turns it into one (self-only, no grant)
  boardCardPeopleTool, // CARD-ROLES-01: the main agent sets who does or checks a card, in the owner's Auto chat only
  boardCardRunTool, // M44: the agent runs a card like the owner's Run button (owner's Auto chat only)
  scheduleTaskTool, // AGENT-SCHEDULE-01: tasks that repeat, asked for in the owner's Auto chat; results come back into it (self-only, no grant)
  boardSuggestCardTool, // CHAT-PRO-02 I step 2: suggests a board card; only the owner creates it (self-only, no grant)
  computerOfferTool, // CP11a: offers steps for other computers; only the owner sends them (self-only, no grant)
  projectProposeTool, // PROJECT-CHAT-01: proposes a project for a folder; only the owner's Confirm creates it (self-only, owner chat only)
  handoffSaveTool, handoffReadTool, // CORE-MEM-HANDOFF: the agent's own done/left/next note for its next session (self-only, no grant)
  askCodingAppTool, // CORE-ROUTE-01: ask the owner's Claude Code / Codex (granted per agent, approved per call, desktop app only)
];

/**
 * Names an extension tool may not use: built-in tools (and the CLI bridges),
 * so an extension cannot replace a core tool or inherit its policy.
 */
export function isReservedToolName(name: string): boolean {
  return CORE_TOOLS.some((t) => t.name === name) || name === guideReadTool.name || name === geminiCliTool.name || name === claudeCliTool.name;
}

/**
 * Register an extension tool globally (used by Extension SDK)
 */
export function registerExtensionTool(tool: Tool): void {
  if (isReservedToolName(tool.name)) {
    throw new Error(`Extension tool name "${tool.name}" is reserved for a built-in tool`);
  }
  if (isMcpToolName(tool.name)) {
    throw new Error(`Extension tool name "${tool.name}" uses the reserved MCP prefix "mcp__"`);
  }
  // Remove if already exists
  const existingIndex = extensionTools.findIndex((t) => t.name === tool.name);
  if (existingIndex !== -1) {
    extensionTools.splice(existingIndex, 1);
  }
  extensionTools.push(tool);
}

/**
 * Unregister an extension tool globally (used by Extension SDK)
 */
export function unregisterExtensionTool(name: string): void {
  const index = extensionTools.findIndex((t) => t.name === name);
  if (index !== -1) {
    extensionTools.splice(index, 1);
  }
}

/**
 * Get all extension tools (optionally filtered by extensionId)
 */
export function getExtensionTools(extensionId?: string): Tool[] {
  if (extensionId) {
    return extensionTools.filter((t) => t.extensionId === extensionId);
  }
  return [...extensionTools];
}

/** MEM-SCALE-01: the run's user and project (its open project drawer) for the owner's access policies. */
function runScope(context: ToolExecutionContext): RunScope {
  return { userId: context.accessOwnerId ?? context.userId ?? null, project: context.memoryDrawers?.find((d) => d.kind === 'project')?.key ?? null };
}

/**
 * Create a tools registry with all tools registered
 */
/**
 * The tools registry for a context. When the context has no `grants`, the
 * agent's grants are loaded synchronously: SQLite only (on PostgreSQL this
 * throws when an agentId is given; use createAgentToolsRegistry).
 */
export function createToolsRegistry(context: ToolExecutionContext): ToolsRegistry {
  context={...context,memoryDrawers:narrowProjectMemorySync(context),teamAdminAvailable:mainAdminEligibleSync(context),meetingHost:meetingHostSync(context),avatarDesigner:avatarDesignerSync(context),wallpaperMaker:wallpaperMakerSync(context)};
  // MCP tools: the cache or a synchronous SQLite read; on PostgreSQL the
  // cache only (B2.2c; use createAgentToolsRegistry to get them for sure).
  const registry = buildToolsRegistry(context, getMcpToolsSync());
  // SECURITY (S1.2): the agent's grants (∩ parents / delegating agents).
  // No agent -> minimal default set (fail closed).
  if (!context.grants) {
    registry.updateContext({
      grants: context.agentId
        ? loadAgentGrantsSync(context.agentId, registry.listRegistered(), context.delegatedFrom || [])
        : defaultGrants(),
    });
  }
  // CORE-PERMS-01: the agent's memory scope and off / ask / allow modes,
  // narrowed by every agent this run was delegated from.
  if (!context.permissions && context.agentId) registry.updateContext({ permissions: loadRunPermissionsSync(context.agentId, context.delegatedFrom || [], runScope(context)) });
  return registry;
}

/**
 * createToolsRegistry with the agent's grants loaded asynchronously (both
 * drivers; B2.2b-3). Use it wherever the caller can await.
 */
export async function createAgentToolsRegistry(context: ToolExecutionContext): Promise<ToolsRegistry> {
  context={...context,memoryDrawers:await narrowProjectMemory(context),teamAdminAvailable:await mainAdminEligible(context),meetingHost:!!await meetingHost(context),avatarDesigner:await avatarDesigner(context),wallpaperMaker:await wallpaperMaker(context),homeWork:await mindWorksAtHome(context),givenPaths:await givenAccess(context)};
  const registry = buildToolsRegistry(context, await getMcpTools());
  if (!context.grants) {
    registry.updateContext({
      grants: context.agentId
        ? await loadAgentGrants(context.agentId, registry.listRegistered(), context.delegatedFrom || [])
        : defaultGrants(),
    });
  }
  // CORE-PERMS-01: the agent's memory scope and off / ask / allow modes,
  // narrowed by every agent this run was delegated from.
  if (!context.permissions && context.agentId) registry.updateContext({ permissions: await loadRunPermissions(context.agentId, context.delegatedFrom || [], runScope(context)) });
  dropCoordinatorTools(registry, context);
  return registry;
}

/**
 * TEAM-LEAD-01: in a chat turn where the primary agent leads a team, its own registry has no
 * coding apps, free code or screen control; Girru's own file tools and commands stay (TEAM-FILES-01). Work it starts for
 * other agents (delegations, tasks) builds its own registry and is not affected.
 */
export function dropCoordinatorTools(registry: ToolsRegistry, context: ToolExecutionContext): void {
  const lead = currentChatRun()?.coordinatorAgent;
  if (!lead || context.agentId !== lead || context.delegation || context.taskId || context.taskRun || context.delegatedFrom?.length || context.toolPolicy) return;
  for (const tool of registry.listRegistered()) if (COORDINATOR_DROPPED_TOOLS.has(tool.name)) registry.unregister(tool.name);
}

/**
 * STORE-MAP-01 P8: the run's model is not on this computer (the Claude API, a
 * coding app). While P8 is on it also gets run_note, handoff_save with blockers
 * and files, and team_delegate with a structured handoff; a local model keeps
 * today's tools byte for byte (LOCAL-ONLY-01). Nothing happens with P8 off.
 */
export function useRemoteModelTools(registry: ToolsRegistry): void {
  if (!storeP8Enabled()) return;
  registry.updateContext({ remoteModel: true });
  for (const tool of [handoffSaveToolP8, runNoteTool, teamDelegateToolP8]) registry.register(tool);
}

function buildToolsRegistry(context: ToolExecutionContext, mcpTools: Tool[]): ToolsRegistry {
  const registry = new ToolsRegistry(context);

  // Register core tools (CLI bridges gemini_cli/claude_cli stay unregistered)
  for (const tool of [...CORE_TOOLS,...syntheticComputerTools(),computerSyncApplyTool,...computerNativeTools]) {
    registry.register(tool);
  }

  // LIVE-WALLPAPER-PICTURES-01: rooms from painted pictures, not switched on for people yet.
  if (wallpaperPicturesOn()) for (const tool of [wallpaperPictureMakeTool, wallpaperPicturesTool, wallpaperPlacesTool]) registry.register(tool);

  // STORE-MAP-01 P2 (AG1): skills and specialties by name, the full text on demand.
  if (storeP2Enabled()) registry.register(guideReadTool);

  // STORE-MAP-01 P8: the P8 tool variants, only for a model that is not on this computer (LOCAL-ONLY-01).
  if (context.remoteModel) useRemoteModelTools(registry);

  // Register extension-provided tools
  for (const tool of extensionTools) {
    registry.register(tool);
  }

  // M1: tools of active owner-registered MCP servers (never granted by default)
  for (const tool of mcpTools) {
    registry.register(tool);
  }

  const coreToolsCount = 19;  // Increased from 18 (added execute_code)
  const totalToolsCount = coreToolsCount + extensionTools.length;

  console.log(`[Tools] 🔧 Tools registry created with ${totalToolsCount} tools`);
  console.log('  ├── Core: 5 tools (exec, read, write, web_fetch, execute_code)');
  console.log('  ├── Browser: 4 tools (navigate, screenshot, extract, interact)');
  console.log('  ├── Memory: 4 tools (save, search, reflect, stats)');
  console.log('  ├── Desktop: 1 tool (desktop_control)');
  console.log('  ├── Storage: 3 tools (storage_save, storage_search, storage_delete)');
  console.log('  ├── Credentials: 1 tool (credentials_save)');
  console.log('  ├── Notifications: 1 tool (create_reminder)');
  if (extensionTools.length > 0) {
    console.log(`  └── Extensions: ${extensionTools.length} tools (${extensionTools.map(t => t.name).join(', ')})`);
  }

  return registry;
}
