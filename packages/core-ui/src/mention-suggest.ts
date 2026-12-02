import type { AgentChoice } from './conversations';
import { departmentName } from './agent-look';

/** CHAT-MENTION-01: one row of the "@" list: an agent, or a department whose head answers. */
export type MentionSuggestion =
  | { kind: 'agent'; key: string; name: string; department: string | null }
  | { kind: 'department'; key: string; name: string; department: string; head: string | null };

/** The head of a department: its manager, else the main agent in it, else its first agent. */
function head(agents: readonly AgentChoice[], department: string): AgentChoice | undefined {
  const inside = agents.filter(a => (a.department ?? '').trim().toLowerCase() === department).sort((a, b) => a.id.localeCompare(b.id));
  return inside.find(a => a.role === 'manager') ?? inside.find(a => a.role === 'main') ?? inside[0];
}

/** Agents whose name starts with what was typed after "@", then departments the same way.
 * A department named like an agent is left out: "@name" means the agent there.
 */
export function mentionSuggestions(agents: readonly AgentChoice[], typed: string, limit = 8): MentionSuggestion[] {
  const q = typed.trim().toLowerCase();
  const people: MentionSuggestion[] = agents.filter(a => a.name.toLowerCase().startsWith(q))
    .map(a => ({ kind: 'agent', key: `agent:${a.id}`, name: a.name, department: a.department ?? null }));
  const names = new Set(agents.map(a => a.name.trim().toLowerCase()));
  const departments = [...new Set(agents.map(a => (a.department ?? '').trim().toLowerCase()).filter(d => d && !names.has(d)))]
    .filter(d => d.startsWith(q)).sort();
  const groups: MentionSuggestion[] = departments.map(d => ({ kind: 'department', key: `department:${d}`, name: departmentName(d), department: d, head: head(agents, d)?.name ?? null }));
  // Keep room for departments when many agents match.
  const room = Math.max(limit - Math.min(groups.length, 3), 0);
  return [...people.slice(0, room), ...groups].slice(0, limit);
}
