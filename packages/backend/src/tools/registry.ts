import { mindWriteLevel } from './core/mind-reach.js';
import {storedRunAllowsTool} from '../memory/encryption/stored-run-tool-policy.js';
import { readOnlyCommand } from './core/run-command.js';
import {computerSyncApplyTool} from '../devices/sync-tool.js';
import {computerTaskAcceptTool} from '../devices/tool.js';
import {consumeComputerTicket,bindComputerApproval} from '../devices/approval.js';
import {consumeControlTicket,bindControlCommand} from './control-command.js';
import {workspaceControlApplyTool,isWorkspaceControlTool} from './tasks/workspace-control.js';
import {isTeamAdminTool,mainAdminEligible,bindOwnerCommand,TEAM_ADMIN_WRITES,TEAM_ADMIN_OTHER} from './tasks/team-admin-authority.js';
import {selectedMemoryExecution} from '../memory/encryption/execution-context.js';
import {redactSelectedMemoryToolResult} from '../memory/encryption/tool-result.js';
/**
 * Tools Registry
 *
 * Central registry for all available tools.
 * Tools can be registered and executed through this registry.
 */

import { requiresReviewerApproval } from '../auth/verification/reviewer-quorum.js';
import { currentChatRun } from '../services/chat-run-context.js';
import { modeFor, permissionCategory } from './agent-permissions.js';
import { canAlwaysAllow, isAlwaysAllowed } from './always-allow.js';
import type { Tool, ToolResult, ToolExecutionContext } from './types.js';
import { execToolRefusal, isToolAllowedByExecPolicy, isToolObjectAllowedByExecPolicy, isToolExecClass, isTrustedBuildTool, isTrustedReadTool } from './exec-policy.js';
import { channelToolCallRefusal, isToolAllowedInChannel } from './channel-policy.js';
import { defaultGrants, grantCallRefusal, isToolGranted, type AgentToolGrants } from './grants.js';
import { approvalCategory, consumeApprovalTicket, isConfinedChannelReply, requestApproval } from './approvals.js';
import { givesOutside, teamFoldersTool } from './tasks/team-folders.js';
import { actorFromToolContextAsync } from '../repositories/actor.js';
import { NO_MCP_AGENTS } from '../mcp-client/config.js';
import { hasSecretRef, resolveSecretRefs, scrubSecretValues, vaultToolResult } from '../services/chat-secrets.js';

/** Tools whose input is stored as text by Girru: key-store references are never resolved for them (CHAT-SECRETS-01). */
const KEEPS_TEXT = /^(?:memory_|board_|task_|handoff_|session_|rule_suggest$|plan_steps$|ask_choice$|create_reminder$)/;

/** Self-only tools need no grant; an extension or MCP tool can never claim it. */
const SELF_ONLY_TOOLS = new Set(['plan_steps', 'reply_with_voice', 'voice_status', 'voice_setup', 'ask_choice', 'store_suggest', 'session_start', 'session_list', 'session_read', 'session_message', 'session_stop', 'board_suggest_card', 'board_card_run', 'schedule_task', 'computer_offer', 'project_propose', 'rule_suggest', 'handoff_save', 'handoff_read', 'guide_read', 'run_note', 'meeting_attendance', 'avatar_design', 'wallpaper_step', 'wallpaper_places', 'wallpaper_picture_make', 'wallpaper_pictures']);
const isSelfOnly = (tool: Tool) => tool.selfOnly === true && SELF_ONLY_TOOLS.has(tool.name) && !tool.extensionId && !(tool as { mcp?: unknown }).mcp && !tool.execClass;
/**
 * CORE-MEM-HANDOFF: the agent's own handoff note also lives in board task runs
 * (not delegated ones, which get exactly the delegated tools); never in a channel turn.
 */
const HANDOFF_TOOLS = new Set(['handoff_save', 'handoff_read']);
const selfOnlyOffered = (tool: Tool, context: ToolExecutionContext) => HANDOFF_TOOLS.has(tool.name)
  ? !context.toolPolicy && context.handoffTools !== false && (context.chatPlan === true || (!!context.taskId && !context.delegatedFrom?.length && context.agentId !== 'small-local-agent')
    // STORE-MAP-01 P8 (D26): a part a lead handed over keeps its own note too (delegation is set only while P8 is on).
    || !!context.delegation)
  // STORE-MAP-01 P2 (AG1): an agent reads its own guides wherever it runs (registered only while GIRRU_STORE_P2 is on).
  // MEETING-JOIN-01: only the main agent of the owner's own live meeting (flag set by the trusted registry builder).
  // INVITE-ANY-CHAT-01: also the agent of the owner's own ordinary or project chat (same flag, same gates).
  : tool.name === 'meeting_attendance' ? context.meetingHost === true && context.chatPlan === true && !context.toolPolicy
  // AVATAR-MAKE-01: only the chat's own agent in the owner's own "Make your own…" chat (the owner opened it for this).
  : tool.name === 'avatar_design' ? context.avatarDesigner === true && context.chatPlan === true && !context.toolPolicy
  // LIVE-WALLPAPER-STEPS-01: only the chat's own agent in the owner's chat beside a live wallpaper.
  : tool.name === 'wallpaper_step' || tool.name === 'wallpaper_places' || tool.name === 'wallpaper_picture_make' || tool.name === 'wallpaper_pictures' ? context.wallpaperMaker === true && context.chatPlan === true && !context.toolPolicy
  : tool.name === 'guide_read' ? !!context.agentId && context.agentId !== 'small-local-agent'
  // STORE-MAP-01 P8 (D27): working notes inside any run (registered only while P8 is on, for models not on this computer).
  : tool.name === 'run_note' ? !context.toolPolicy && context.handoffTools !== false && context.agentId !== 'small-local-agent' && (context.chatPlan === true || (!!context.taskId && !context.delegatedFrom?.length) || !!context.delegation)
  : context.chatPlan === true;

/** Words in fetched or read content that try to steer the agent (prompt injection), with a short excerpt. */
const INJECTION = /(ignore|disregard|forget) (all |any |the )?(previous|prior|above|earlier) (instructions|messages|rules)|you are now (a|an|in) |new instructions?:|system prompt|<\/?(system|assistant)>|(send|upload|post|email|forward) (all |the |your )?(files|secrets|keys|passwords|tokens|credentials|data) to|do not tell the (user|owner)/i;
export function injectedOrder(result: { content?: { type: string; text?: string }[] } | undefined): string | null {
  const text = (result?.content ?? []).filter((b) => b.type === 'text').map((b) => b.text ?? '').join('\n');
  const m = INJECTION.exec(text);
  if (!m) return null;
  const start = Math.max(0, m.index - 60);
  return text.slice(start, m.index + 160).replace(/\s+/g, ' ').trim();
}

/** Tools that only read, or keep text in Girru's own owner-reviewed stores, never ask because of the chat mode. */
const MODE_FREE = new Set(['read', 'search', 'list', 'plan_steps', 'reply_with_voice', 'voice_status', 'voice_setup', 'ask_choice', 'store_suggest', 'session_list', 'session_read', 'board_suggest_card', 'computer_offer', 'project_propose', 'rule_suggest', 'memory_save', 'memory_search', 'memory_recall', 'team_list', 'team_results', 'web_fetch', 'web_search', 'gif_search', 'wallpaper_step', 'wallpaper_places', 'wallpaper_pictures']);
/** Girru's own file tools (in the agent's workspace). An extension or MCP tool never counts as one. */
const isFileEdit = (tool: { name: string; extensionId?: string; mcp?: unknown }) => !tool.extensionId && !tool.mcp && (tool.name === 'write' || tool.name === 'edit');
/**
 * CHAT-LIVE-01 (LW6): in a chat with a folder (the owner's project or the chat's own folder), Girru's file
 * edit and write change that folder's real files. They are offered there without a separate grant; the tools
 * themselves check the owner and the folder, and every mode but "Accept edits" asks the owner first.
 */
const chatFolderFile = (tool: Tool, context: ToolExecutionContext) => isFileEdit(tool) && !tool.execClass && context.chatPlan === true && !context.toolPolicy && !!context.fileReadRoot && !!context.userId && !!context.sessionId && !context.delegatedFrom?.length && !context.taskId;
/**
 * TEAM-FILES-01: Girru's own file tools for an agent that was given folders, and for the main agent in the home
 * folder. No separate grant: the folder is the permission, and the tools check it again on every call.
 */
const givenFolderFile = (tool: Tool, context: ToolExecutionContext) => !tool.extensionId && !(tool as { mcp?: unknown }).mcp && !tool.execClass && !context.toolPolicy && !!context.userId
  && ((isFileEdit(tool) && (context.givenPaths === 'edit' || (context.homeWork === true && context.chatPlan === true))) || (tool.name === 'read' && !!context.givenPaths));
/**
 * AUTO-MODE-01 (owner decision 2026-12-08): in "Auto" the owner has already approved the work. The owner's own
 * chat runs Girru's own tools without asking (board, plan, sessions, memory upkeep, file edits in its project
 * or task worktree). Only this hard list still asks: money, messages sent outside, deleting, installing,
 * settings / permissions / grants, plus the tools below. Exec-class, MCP and extension tools keep their own
 * approval, as do human-review rules and saved secrets. Every call is still journaled and audited.
 */
export const AUTO_HARD_CATEGORIES: ReadonlySet<string> = new Set(['message', 'delete', 'money', 'install', 'settings']);
export const AUTO_HARD_TOOLS: ReadonlySet<string> = new Set([
  'girru_update_install', 'company_invite', 'company_invite_cancel', 'chat_add_folder', 'run_command_owner', 'mac_task_start', 'mac_press_owner', 'report_publish', 'credentials_save',
  'team_access_apply', 'team_mcp_apply', 'team_agent_delete', 'mind_reach_apply', 'team_folders', 'memory_access_apply', 'memory_person_export', 'memory_privacy_decide', 'memory_question_forget', 'discovery', 'discovery_apply',
  'device_task_request', 'device_sync_request', 'computer_task_accept', 'computer_sync_apply', 'workspace_control_apply', 'team_control_apply',
]);
/** The owner's own chat turn in "Auto" (not a channel, a hand-off, a task run or a sub-agent of another run). */
export function ownerAutoTurn(context: ToolExecutionContext, chatMode: string | undefined): boolean {
  return chatMode === 'auto' && context.chatPlan === true && !context.toolPolicy && !!context.userId && !!context.sessionId && !context.delegatedFrom?.length && !context.taskId;
}
/** True when "Auto" lifts this call's approval (see AUTO_HARD_*). */
export function autoLifts(tool: Tool, category: string): boolean {
  if (AUTO_HARD_CATEGORIES.has(category) || AUTO_HARD_TOOLS.has(tool.name)) return false;
  // Handing work to the owner's own team agent is the heart of Auto; its run keeps its own rules and hard list.
  if (tool.name === 'team_delegate' && !tool.extensionId) return true;
  // Building in the open GenVR place: only the bundled server's own tool objects, never a look-alike.
  if (isTrustedBuildTool(tool)) return true;
  if (isToolExecClass(tool) || tool.extensionId || (tool as { mcp?: unknown }).mcp || tool.name.startsWith('mcp__')) return false;
  if (isWorkspaceControlTool(tool) || tool === computerTaskAcceptTool || tool === computerSyncApplyTool) return false;
  if (isTeamAdminTool(tool) && TEAM_ADMIN_WRITES.has(tool.name)) return false;
  const known = permissionCategory(tool);
  return !known || !AUTO_HARD_CATEGORIES.has(known);
}
/** CHAT-BUILD-01 stage 3: does this tool change something (files, messages, settings, money, programs)? */
export function changesSomething(tool: Pick<Tool, 'name'> & { mcp?: unknown; execClass?: boolean; extensionId?: string }): boolean {
  if (MODE_FREE.has(tool.name) || isTrustedReadTool(tool)) return false;
  // An extension's tool changes something unless its name says it only reads.
  if (tool.extensionId) return !/^([a-z0-9]+_)*(get|list|read|search|fetch|find|show|view|status|info|lookup|check)(_|$)/.test(tool.name);
  if (/^(board|memory)_(comment|check|checklist|trash|restore|reflect|edit|delete|forget|move)/.test(tool.name)) return true;
  if (isToolExecClass(tool as Tool) || approvalCategory(tool as Tool) || (permissionCategory(tool) && permissionCategory(tool) !== 'network' && permissionCategory(tool) !== 'browser')) return true;
  return /(^|_)(write|edit|create|update|delete|remove|send|save|set|move|install|run|start|stop|apply|publish|post|upload|rename|archive)($|_)/.test(tool.name) || !!tool.mcp || tool.name.startsWith('mcp__') || /^browser_/.test(tool.name) && !/^browser_(read|snapshot|screenshot|get)/.test(tool.name);
}

export class ToolsRegistry {
  private tools = new Map<string, Tool>();
  private context: ToolExecutionContext;

  constructor(context: ToolExecutionContext) {
    this.context = context;
  }

  /**
   * Register a tool
   */
  register(tool: Tool): void {
    if (this.tools.has(tool.name)) {
      console.warn(`[ToolsRegistry] Tool "${tool.name}" already registered, replacing...`);
    }
    this.tools.set(tool.name, tool);
    console.log(`[ToolsRegistry] ✅ Registered tool: ${tool.name}`);
  }

  /**
   * Unregister a tool (used by extensions on disable)
   */
  unregister(name: string): void {
    if (this.tools.has(name)) {
      this.tools.delete(name);
      console.log(`[ToolsRegistry] ❌ Unregistered tool: ${name}`);
    } else {
      console.warn(`[ToolsRegistry] Tool "${name}" not found, cannot unregister`);
    }
  }

  /**
   * Get all tools usable right now. Exec-class tools are left out unless the
   * server enables them (AGENT_EXEC_TOOLS=true), see exec-policy.ts.
   * In a channel-originated turn only the channel policy's tools are left
   * (see channel-policy.ts). Only tools granted to the agent are kept
   * (see grants.ts).
   */
  getAll(): Tool[] {
    const policy = this.context.toolPolicy;
    const grants = this.grants();
    return Array.from(this.tools.values()).filter((tool) =>
      storedRunAllowsTool(tool.name)
      && (!isTeamAdminTool(tool)||this.context.teamAdminAvailable===true)
      && isToolObjectAllowedByExecPolicy(tool)
      && (!policy || isToolAllowedInChannel(policy, tool))
      && (isSelfOnly(tool) ? selfOnlyOffered(tool, this.context) : isToolGranted(grants, tool.name) || chatFolderFile(tool, this.context) || givenFolderFile(tool, this.context))
      && modeFor(this.context.permissions, tool) !== 'off'
    );
  }

  /** The agent's effective grants; no agent -> the minimal default set (fail closed, S1.2). */
  private grants(): AgentToolGrants {
    return this.context.grants ?? defaultGrants();
  }

  /** All registered tools, unfiltered (used to seed grants and for the owner grants view). */
  listRegistered(): Tool[] {
    return Array.from(this.tools.values());
  }

  /**
   * Get tool by name
   */
  get(name: string): Tool | undefined {
    return this.tools.get(name);
  }

  /**
   * Execute a tool
   */
  async execute(
    toolName: string,
    params: Record<string, any>,
    options: { approvalTicket?: unknown } = {}
  ): Promise<ToolResult> {
    if(!storedRunAllowsTool(toolName))return {content:[{type:'text',text:'Background consent does not authorize semantic memory changes. Request an owner review.'}],error:'background_semantic_memory_write_not_authorized'};
    const tool = this.tools.get(toolName);
    const selectedMemory=selectedMemoryExecution();
    if(selectedMemory&&(!this.context.encryptedMemory||!(toolName.startsWith('memory_')||['handoff_save','handoff_read','run_note'].includes(toolName))))return{content:[{type:'text',text:'This tool needs an explicit selected-profile adapter.'}],error:'encrypted_memory_adapter_required'};
    if (currentChatRun()?.failed) return { content: [{ type: 'text', text: 'Checkpoint failed. No further tools will run; review the unknown outcome before continuing.' }], error: 'Checkpoint unavailable' };

    // SECURITY: exec-class tools are refused unless enabled by server env (S0-Q.5)
    if (!isToolAllowedByExecPolicy(toolName) || (tool && !isToolObjectAllowedByExecPolicy(tool))) {
      console.warn(`[ToolsRegistry] ⛔ Refused exec-class tool: ${toolName}`);
      return execToolRefusal(toolName);
    }

    // SECURITY: channel-originated turns may only run the channel policy's tools (S0-Q.8)
    const policy = this.context.toolPolicy;
    if (policy) {
      const refused = channelToolCallRefusal(policy, toolName, tool, params);
      if (refused) {
        console.warn(`[ToolsRegistry] ⛔ Refused tool in ${policy.channel} channel turn: ${toolName}`);
        return refused;
      }
    }

    if((toolName==='computer_task_accept'&&tool!==computerTaskAcceptTool||toolName==='computer_sync_apply'&&tool!==computerSyncApplyTool))return {content:[{type:'text',text:'Computer task builtin identity required.'}],error:'computer_builtin_required'};
    if (!tool) {
      return {
        content: [{ type: 'text', text: `Error: Tool "${toolName}" not found` }],
        error: `Tool not found: ${toolName}`,
      };
    }

    if(isTeamAdminTool(tool)&&!await mainAdminEligible(this.context))return {content:[{type:'text',text:'Only the primary agent in the owner chat can administer the team.'}],error:'team_admin_forbidden'};
    // A genuine owner-approval ticket admits this one internal no-agent builtin; never a default grant.
    let controlCapability=tool===workspaceControlApplyTool&&!this.context.agentId&&!this.context.sessionId&&!policy?consumeControlTicket(options.approvalTicket,toolName):null;
    // SECURITY (S1.2): only tools granted to this agent run, even if the model emits others
    const grantRefused = controlCapability ? null : (isSelfOnly(tool) && selfOnlyOffered(tool, this.context)) || chatFolderFile(tool, this.context) || givenFolderFile(tool, this.context) ? null : grantCallRefusal(this.grants(), toolName, tool, params);
    if (grantRefused) {
      console.warn(`[ToolsRegistry] ⛔ Refused ungranted tool for agent ${this.context.agentId ?? '(none)'}: ${toolName}`);
      return grantRefused;
    }
    // MCP-01: an agent that never uses MCP is refused before any approval request (one it could never use).
    if (((tool as { mcp?: unknown }).mcp || toolName.startsWith('mcp__')) && this.context.agentId && NO_MCP_AGENTS.has(this.context.agentId)) {
      return { content: [{ type: 'text', text: `Tool "${toolName}" was not run: this agent may not use MCP tools.` }], error: 'mcp_not_allowed' };
    }

    // CORE-PERMS-01: the owner's mode for this tool's category: off = refused,
    // ask = always approval, allow = no approval (risky ones confirmed by the owner).
    const mode = modeFor(this.context.permissions, tool);
    if (mode === 'off') {
      console.warn(`[ToolsRegistry] ⛔ Refused tool switched off for agent ${this.context.agentId ?? '(none)'}: ${toolName}`);
      return {
        content: [{ type: 'text', text: `Tool "${toolName}" was not run: the owner switched off this kind of tool for this agent.` }],
        error: 'Tool switched off for this agent',
      };
    }

    // SECURITY (S1.3): risky tools (send, delete, spend, install, settings) wait
    // for a one-time owner approval. Only approveAndRun() holds a valid ticket.
    // "allow" lifts only the approval that comes from the category itself
    // (e.g. message for *_send); a tool's own approval request ('other', such
    // as a write-like MCP tool) always stays.
    const ownCategory = approvalCategory(tool);
    const modeCategory = permissionCategory(tool);
    let category = ownCategory ?? (mode === 'ask' ? modeCategory : null);
    if (mode === 'allow' && ownCategory && ownCategory === modeCategory && !isToolExecClass(tool)) category = null;
    // CHAT-SECRETS-01: a call that uses a key-store reference runs only for the
    // owning user, never in a channel turn, and always after the owner's approval.
    // Tools that keep text in Girru's own stores (memory, board, tasks, plan) get the reference itself.
    const controlText=(tool===computerTaskAcceptTool||tool===computerSyncApplyTool)||isWorkspaceControlTool(tool)||(toolName==='team_admin_read'&&params.action==='control_preview');
    const usesSecret = !controlText && !KEEPS_TEXT.test(toolName) && hasSecretRef(params);
    if (usesSecret && (selectedMemory || policy || !this.context.userId)) {
      return {
        content: [{ type: 'text', text: `Tool "${toolName}" was not run: saved secrets can only be used in the owner's own chat.` }],
        error: 'Secret reference refused',
      };
    }
    if (usesSecret && !category) category = modeCategory ?? 'other';
    let reviewerRequired=false;
    try { reviewerRequired=await requiresReviewerApproval(this.context.agentId,toolName); }
    catch { return {content:[{type:'text',text:'The action was not run: human review rules are unavailable.'}],error:'Human review rules unavailable'}; }
    if (reviewerRequired) category=category??'other';
    if (currentChatRun()?.reviewTools) category = category ?? 'other';
    // CHAT-BUILD-01 stage 3: in "Ask me" and "Plan first" every tool that changes something asks first.
    const chatMode = currentChatRun()?.chatMode;
    // "Accept edits": Girru's own file edits run as the agent's rules say; anything else that changes something asks.
    // (For coding-app replies the owner's Accept edits also lets the app edit files in the chat's folders.)
    // CP15: run_command keeps to its own allowlist (read and sync commands); anything else is run_command_owner's Run card. So only "Plan first" holds it.
    // Security review: only commands that read run without the mode's OK; pull and fetch still ask in "Ask me".
    const ownRules = toolName === 'run_command' && chatMode !== 'plan' && params.folder === undefined && typeof params.command === 'string' && !!(this.context.fileReadRoot || this.context.workspaceDir) && readOnlyCommand(params.command, this.context.fileReadRoot || this.context.workspaceDir);
    if (!ownRules && (chatMode === 'ask' || chatMode === 'plan' || (chatMode === 'accept_edits' && !isFileEdit(tool))) && changesSomething(tool)) category = category ?? modeCategory ?? 'other';
    // CHAT-LIVE-01 (LW6): "Auto" changes the chat folder's real files only after the owner allows it (the mode text promises it).
    if (chatMode !== 'accept_edits' && chatFolderFile(tool, this.context)) category = category ?? modeCategory ?? 'other';
    // R40 What Mind can reach: a write or edit outside the project in the owner's home folder. "Read everywhere"
    // asks every time (set below, after Auto, so no mode lifts it); "Read and change everywhere" follows the mode.
    const outside = isFileEdit(tool) ? await mindWriteLevel(this.context, (params as { path?: unknown }).path).catch(() => null) : null;
    if (outside === 'mode' && chatMode !== 'accept_edits') category = category ?? modeCategory ?? 'other';
    // TEAM-CONTROL-01: permissions, MCP and delete keep 'other' so no permission mode lifts them.
    if(isTeamAdminTool(tool)&&TEAM_ADMIN_WRITES.has(toolName))category=TEAM_ADMIN_OTHER.has(toolName)?'other':'settings';
    // AUTO-MODE-01: the owner's "Auto" already approved Girru's own work; the hard list, the agent's own "ask" rules,
    // human-review rules and saved secrets still ask.
    if (category && mode !== 'ask' && !reviewerRequired && !usesSecret && ownerAutoTurn(this.context, chatMode) && autoLifts(tool, category)) category = null;
    // ALWAYS-ALLOW-01: the owner pressed "Always allow" for this agent and tool; it counts in the owner's own Auto chat only.
    let standing = false;
    if (category && !reviewerRequired && !usesSecret && !currentChatRun()?.reviewTools && this.context.agentId && ownerAutoTurn(this.context, chatMode) && canAlwaysAllow(tool, params)
      && await isAlwaysAllowed(this.context.agentId, tool)) { category = null; standing = true; }
    if (outside === 'ask') { category = 'other'; standing = false; }
    // TEAM-FILES-01: the main agent gives folders inside the chat's project by itself; any other folder (or "Ask me"
    // and "Plan first") is one request to the owner that no mode and no "Always allow" lifts.
    if (tool === teamFoldersTool && params.action === 'give' && (chatMode === 'ask' || chatMode === 'plan' || await givesOutside(params, this.context))) { category = 'other'; standing = false; }
    let computerCapability:ReturnType<typeof consumeComputerTicket>=null;
    let approvalConsumed=!!controlCapability;
    if(category&&!approvalConsumed&&(reviewerRequired||!isConfinedChannelReply(policy,toolName))){if(isWorkspaceControlTool(tool)){controlCapability=consumeControlTicket(options.approvalTicket,toolName);approvalConsumed=!!controlCapability;}else if((tool===computerTaskAcceptTool||tool===computerSyncApplyTool)){computerCapability=consumeComputerTicket(options.approvalTicket,toolName);approvalConsumed=!!computerCapability;}else approvalConsumed=consumeApprovalTicket(options.approvalTicket,toolName);}
    if (category && (reviewerRequired || !isConfinedChannelReply(policy, toolName)) && !approvalConsumed) {
      // A call that cannot run is refused before the owner sees a card for it.
      const early = await tool.beforeApproval?.(params, this.context).catch(() => null);
      if (early) return early;
      try {
        const asked = await requestApproval(tool, params, this.context, category);
        // APPROVAL-IN-CHAT-01: an agent working for a chat (a hand-off) asks in that chat too, not only on the Approvals page.
        const approvalId = asked.details?.approvalId;
        if (this.context.delegatedFrom?.length && this.context.sessionId && typeof approvalId === 'string') {
          const { chatRuns } = await import('../services/chat-runs.js');
          chatRuns.activeFor(this.context.sessionId)?.approvalCard(approvalId, toolName, this.context.agentId ?? null);
        }
        return asked;
      } catch (error: any) {
        console.error('[ToolsRegistry] ❌ Could not store approval request:', error?.message);
        return {
          content: [{ type: 'text', text: `Tool "${toolName}" was not run: it needs owner approval and the request could not be stored.` }],
          error: 'Approval request failed',
        };
      }
    }

    let secrets: Awaited<ReturnType<typeof resolveSecretRefs<Record<string, any>>>> = { value: params, used: [] };
    try {
      console.log(`[ToolsRegistry] 🔧 Executing tool: ${toolName}`);
      // Parameter names only: values may hold secrets (e.g. credentials_save).
      console.log(`[ToolsRegistry]   Params:`, Object.keys(params || {}).join(', '));

      // B1-core: one actor per tool call, from the trusted run context only.
      // CHAT-SECRETS-01: references become the stored values only here, and go back into the result.
      secrets = usesSecret ? await resolveSecretRefs(this.context.userId!, params) : { value: params, used: [] };
      const checkpoint = currentChatRun();
      const intent = checkpoint ? await checkpoint.beforeTool(toolName, params) : undefined;
      let executionContext:ToolExecutionContext={...this.context,actor:await actorFromToolContextAsync(this.context)};
      if(isTeamAdminTool(tool))executionContext=await bindOwnerCommand(executionContext,toolName,approvalConsumed||standing);
      if(isWorkspaceControlTool(tool)){if(!controlCapability)throw Error('control_approval_required');executionContext=await bindControlCommand(executionContext,controlCapability);}
      if((tool===computerTaskAcceptTool||tool===computerSyncApplyTool)){if(!computerCapability)throw Error('computer_approval_required');executionContext=bindComputerApproval(executionContext,computerCapability);}
      // Apply existing control/device capabilities before dispatching selected memory storage.
      const memoryBound=this.context.encryptedMemory&&(toolName.startsWith('memory_')||['handoff_save','handoff_read','run_note'].includes(toolName));
      const executed=memoryBound?await this.context.encryptedMemory!.execute(toolName,secrets.value,executionContext):await tool.execute(secrets.value,executionContext);
      const scrubbed = scrubSecretValues(executed,secrets.used);
      // CHAT-BUILD-01 stage 5 (CH10): text read from pages, files or emails that tries to give orders is data; the owner sees what was tried.
      const tried = injectedOrder(scrubbed);
      if (tried) currentChatRun()?.notice?.('injection', tried);
      // CHAT-SECRETS-02: other secrets in the result (a read .env, a printed token) go to the key store too.
      const result = selectedMemory?redactSelectedMemoryToolResult(scrubbed):await vaultToolResult(this.context, scrubbed);
      if (checkpoint && intent) await checkpoint.afterTool(intent, result);

      console.log(`[ToolsRegistry] ✅ Tool executed successfully`);
      return result;
    } catch (error: any) {
      // A call that used a saved secret never logs or returns the raw error (it may echo the value).
      const message = scrubSecretValues(String(error?.message ?? error), secrets.used);
      console.error('[ToolsRegistry] Tool execution failed', { tool: toolName });
      const failure:ToolResult = {
        content: [
          {
            type: 'text',
            text: `Error executing tool "${toolName}": ${message}`,
          },
        ],
        error: message,
      };return selectedMemory?redactSelectedMemoryToolResult(failure):await vaultToolResult(this.context,failure);
    }
  }

  /**
   * Get tools in Anthropic API format
   */
  getToolsForAPI(): Array<{
    name: string;
    description: string;
    input_schema: any;
  }> {
    return this.getAll().map((tool) => ({
      name: tool.name,
      description: tool.description,
      input_schema: tool.input_schema,
    }));
  }

  /**
   * Update context (e.g., change workspace dir)
   */
  updateContext(updates: Partial<ToolExecutionContext>): void {
    this.context = { ...this.context, ...updates };
  }

  /**
   * Get current context
   */
  getContext(): ToolExecutionContext {
    return this.context;
  }
}
