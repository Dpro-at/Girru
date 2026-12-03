/**
 * MEM-SEARCH-TIME-01: Memory › search › "As <agent>". The owner sees what one
 * agent finds when it calls memory_search in the owner's chat: the same
 * drawers a chat turn opens (owner + experience + the named project, archived
 * projects dropped, a sharing group's projects added when the agent may read
 * them), narrowed by the agent's memory permissions, and then the tool's own
 * search function (runMemorySearch). Reads only; owner only (the route checks).
 */

import { chatTurnDrawers, type DrawerRef } from './drawers.js';
import { withoutArchivedDrawers } from './scopes/store.js';
import { withGroupDrawers } from './scopes/groups.js';
import { loadRunPermissions } from '../tools/agent-permissions.js';
import { narrowProjectMemory } from '../tools/memory/project-access.js';
import { runMemorySearch } from '../tools/memory/search.js';
import { one, sql } from '../repositories/sql-steps.js';
import type { ToolExecutionContext } from '../tools/types.js';

const AGENT_ID = /^[A-Za-z0-9_.:-]{1,128}$/;

/** The limit memory_search uses when the agent does not give one. */
export const AGENT_SEARCH_LIMIT = 5;

export interface AgentSearchContext { agent: { id: string; name: string }; context: ToolExecutionContext }

/** The run context of the agent's memory tools in the owner's chat (with this project), or null for an unknown agent. */
export async function agentSearchContext(userId: string, agentId: string, project: string | null): Promise<AgentSearchContext | null> {
  if (!AGENT_ID.test(agentId)) return null;
  const agent = await sql().read(one<{ id: string; name: string }>('SELECT id, name FROM agents_config WHERE id = ?', agentId));
  if (!agent) return null;
  let drawers: DrawerRef[] = chatTurnDrawers(true, project ? { project } : {});
  drawers = await withoutArchivedDrawers(userId, drawers);
  drawers = (await withGroupDrawers(userId, drawers, async (p) => (await loadRunPermissions(agentId, [], { userId, project: p })).memoryRead.includes('project'))).drawers;
  const permissions = await loadRunPermissions(agentId, [], { userId, project });
  const memoryDrawers = (await narrowProjectMemory({ agentId, userId, memoryDrawers: drawers })) ?? [];
  return { agent: { id: agent.id, name: agent.name }, context: { userId, agentId, memoryDrawers, permissions } as ToolExecutionContext };
}

/** The agent's search for these words, exactly as memory_search runs it with no filters. */
export async function searchAsAgent(userId: string, agentId: string, query: string, project: string | null) {
  const found = await agentSearchContext(userId, agentId, project);
  if (!found) return null;
  const out = await runMemorySearch({ query, limit: AGENT_SEARCH_LIMIT }, found.context);
  return { agent: found.agent, memories: out.memories, documents: out.documents };
}
