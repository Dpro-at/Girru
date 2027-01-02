/**
 * ALWAYS-ALLOW-01: the owner's "Always allow" on a waiting request. It stands for one agent and one tool, only in the
 * owner's own chat in "Auto" (never a channel, a hand-off or a task run), and is taken back on the agent's page.
 *
 * What cannot be taken back or opens more rights never gets it: sending to people, money, deleting for good,
 * installing, keys, permissions and connections, a command, a folder outside the project.
 */
import { createHash } from 'node:crypto';
import { all, one, run, sql } from '../repositories/sql-steps.js';
import { currentMcpTool, currentMcpToolStep } from '../mcp-client/grant-binding.js';
import { isMcpToolName } from '../mcp-client/config.js';
import { approvalCategory } from './approvals.js';
import { permissionCategory } from './agent-permissions.js';
import { isToolExecClass, isTrustedBuildTool, isTrustedReadTool } from './exec-policy.js';
import type { Tool } from './types.js';

const NEVER_CATEGORIES: ReadonlySet<string> = new Set(['message', 'delete', 'money', 'install']);
const NEVER_TOOLS: ReadonlySet<string> = new Set([
  'girru_update_install', 'company_invite', 'company_invite_cancel', 'chat_add_folder', 'run_command_owner', 'mac_task_start', 'mac_press_owner', 'report_publish', 'credentials_save',
  'team_access_apply', 'team_mcp_apply', 'team_agent_delete', 'mind_reach_apply', 'team_folders', 'memory_access_apply', 'memory_person_export', 'memory_privacy_decide',
  'memory_question_forget', 'discovery', 'discovery_apply', 'device_task_request', 'device_sync_request', 'computer_task_accept', 'computer_sync_apply',
  'workspace_control_apply', 'team_control_apply', 'project_trust_apply', 'project_databases_apply', 'memory_scope_apply', 'memory_group_apply', 'memory_bridge_apply', 'project_sync_apply',
]);
/** Actions of an otherwise fine tool that remove something. */
const NEVER_ACTIONS = /(^|[_\W])(delete|remove|forget|merge|purge|erase|clear|reset|publish|send|pay|buy|purchase|transfer|install|uninstall)(?=$|[_\W])/i;
const never = (text: string): boolean => NEVER_ACTIONS.test(text.replace(/([a-z0-9])([A-Z])/g, '$1_$2'));

/** Cannot be taken back, or opens more rights: never standing, and a plain "yes" in the chat is not enough for it. */
export const isSensitive = (toolName: string, category: string | null): boolean => NEVER_TOOLS.has(toolName) || (!!category && NEVER_CATEGORIES.has(category));

export function canAlwaysAllow(tool: Tool | undefined, params: unknown): boolean {
  if (!tool || NEVER_TOOLS.has(tool.name)) return false;
  const own = approvalCategory(tool), kind = permissionCategory(tool);
  if ((own && NEVER_CATEGORIES.has(own)) || (kind && NEVER_CATEGORIES.has(kind))) return false;
  // A connection's tool says little about what it can undo: only GenVR's own reading and building tools may stand.
  if ((tool as { mcp?: unknown }).mcp || isMcpToolName(tool.name)) return isTrustedBuildTool(tool) || isTrustedReadTool(tool);
  if (isToolExecClass(tool)) return false;
  const p = (params && typeof params === 'object' ? params : {}) as Record<string, unknown>;
  const actions = [p.action, p.operation, p.op].filter((a) => a !== undefined && a !== null);
  // An app's tool that does several things may not stand: Girru can not know which of them can be undone.
  if (tool.extensionId) return !never(tool.name) && !actions.length;
  return !actions.some((a) => typeof a !== 'string' || never(a));
}

/** An app's tool as it was when the owner allowed it: another app under the same name, or a changed tool, asks again. */
const appPrint = (tool: Tool): string | null => tool.extensionId
  ? createHash('sha256').update(JSON.stringify([tool.extensionId, tool.name, tool.description, tool.input_schema, String(tool.execute)])).digest('hex') : null;

export async function isAlwaysAllowed(agentId: string, tool: Tool): Promise<boolean> {
  const toolName = tool.name;
  try {
    const row = await sql().read(one<{ fingerprint: string | null }>('SELECT fingerprint FROM agent_always_allowed WHERE agent_id = ? AND tool_name = ?', agentId, toolName));
    if (!row) return false;
    if (!isMcpToolName(toolName)) return (row.fingerprint ?? null) === appPrint(tool);
    return !!row.fingerprint && (await currentMcpTool(toolName))?.fingerprint === row.fingerprint;
  } catch { return false; } // unreadable: ask
}

export async function allowAlways(agentId: string, tool: Tool, by: string): Promise<void> {
  const toolName = tool.name;
  await sql().tx(function* () {
    const print = isMcpToolName(toolName) ? (yield* currentMcpToolStep(toolName))?.fingerprint ?? null : appPrint(tool);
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
