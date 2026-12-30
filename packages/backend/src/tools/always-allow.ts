/**
 * ALWAYS-ALLOW-01: the owner's "Always allow" on a waiting request. It stands for one agent and one tool, only in the
 * owner's own chat in "Auto" (never a channel, a hand-off or a task run), and is taken back on the agent's page.
 *
 * What cannot be taken back or opens more rights never gets it: sending to people, money, deleting for good,
 * installing, keys, permissions and connections, a command, a folder outside the project.
 */
import { all, one, run, sql } from '../repositories/sql-steps.js';
import { currentMcpTool, currentMcpToolStep } from '../mcp-client/grant-binding.js';
import { isMcpToolName } from '../mcp-client/config.js';
import { approvalCategory } from './approvals.js';
import { permissionCategory } from './agent-permissions.js';
import { isToolExecClass, isTrustedBundledTool } from './exec-policy.js';
import type { Tool } from './types.js';

const NEVER_CATEGORIES: ReadonlySet<string> = new Set(['message', 'delete', 'money', 'install']);
const NEVER_TOOLS: ReadonlySet<string> = new Set([
  'girru_update_install', 'company_invite', 'company_invite_cancel', 'chat_add_folder', 'run_command_owner', 'report_publish', 'credentials_save',
  'team_access_apply', 'team_mcp_apply', 'team_agent_delete', 'mind_reach_apply', 'memory_access_apply', 'memory_person_export', 'memory_privacy_decide',
  'memory_question_forget', 'discovery', 'discovery_apply', 'device_task_request', 'device_sync_request', 'computer_task_accept', 'computer_sync_apply',
  'workspace_control_apply', 'team_control_apply', 'project_trust_apply', 'project_databases_apply', 'memory_scope_apply', 'memory_group_apply', 'memory_bridge_apply', 'project_sync_apply',
]);
/** Actions of an otherwise fine tool that remove something. */
const NEVER_ACTIONS: ReadonlySet<string> = new Set(['delete', 'merge', 'forget', 'remove']);

/** Cannot be taken back, or opens more rights: never standing, and a plain "yes" in the chat is not enough for it. */
export const isSensitive = (toolName: string, category: string | null): boolean => NEVER_TOOLS.has(toolName) || (!!category && NEVER_CATEGORIES.has(category));

export function canAlwaysAllow(tool: Tool | undefined, params: unknown): boolean {
  if (!tool || NEVER_TOOLS.has(tool.name)) return false;
  const own = approvalCategory(tool), kind = permissionCategory(tool);
  if ((own && NEVER_CATEGORIES.has(own)) || (kind && NEVER_CATEGORIES.has(kind))) return false;
  if (isToolExecClass(tool) && !isTrustedBundledTool(tool)) return false;
  const action = params && typeof params === 'object' ? (params as { action?: unknown }).action : undefined;
  return !(typeof action === 'string' && NEVER_ACTIONS.has(action));
}

export async function isAlwaysAllowed(agentId: string, toolName: string): Promise<boolean> {
  try {
    const row = await sql().read(one<{ fingerprint: string | null }>('SELECT fingerprint FROM agent_always_allowed WHERE agent_id = ? AND tool_name = ?', agentId, toolName));
    if (!row) return false;
    if (!isMcpToolName(toolName)) return true;
    return !!row.fingerprint && (await currentMcpTool(toolName))?.fingerprint === row.fingerprint;
  } catch { return false; } // unreadable: ask
}

export async function allowAlways(agentId: string, toolName: string, by: string): Promise<void> {
  await sql().tx(function* () {
    const print = isMcpToolName(toolName) ? (yield* currentMcpToolStep(toolName))?.fingerprint ?? null : null;
    yield* run('DELETE FROM agent_always_allowed WHERE agent_id = ? AND tool_name = ?', agentId, toolName);
    yield* run('INSERT INTO agent_always_allowed (agent_id, tool_name, fingerprint, allowed_by, allowed_at) VALUES (?, ?, ?, ?, ?)', agentId, toolName, print, by, new Date().toISOString());
  });
}

export async function alwaysAllowedTools(agentId: string): Promise<string[]> {
  return (await sql().read(all<{ tool_name: string }>('SELECT tool_name FROM agent_always_allowed WHERE agent_id = ? ORDER BY tool_name', agentId))).map((r) => r.tool_name);
}

export async function askAgain(agentId: string, toolName: string): Promise<boolean> {
  return (await sql().read(run('DELETE FROM agent_always_allowed WHERE agent_id = ? AND tool_name = ?', agentId, toolName))).changes > 0;
}
