/** Canonical explicit @name matching. Extracted from saved group routing.
 * Position ordering and longest match at the same position are preserved;
 * identical names are ambiguous, never resolved by client list order.
 * This matches intent only and grants no access to the selected agents.
 */
export type MentionAgent = { id: string; name: string };
export function mentionedAgents(message: string, agents: readonly MentionAgent[]): { id: string; name: string; at: number }[] {
    const text = message.toLowerCase();
    const named = agents.flatMap(a => {
      const name = a.name?.trim().toLowerCase(); if (!name) return [];
      const needle = `@${name}`; let from = 0;
      while (from < text.length) {
        const at = text.indexOf(needle, from); if (at < 0) break;
        const next = text[at + needle.length];
        if ((at === 0 || /\s/.test(text[at - 1])) && (!next || !/[\p{L}\p{N}_]/u.test(next))) return [{ id: a.id, name, at }];
        from = at + needle.length;
      }
      return [];
    }).sort((a, b) => a.at - b.at || b.name.length - a.name.length);
    const unambiguous = named.filter(a => !named.some(b => b.at === a.at && b.name.length > a.name.length));
    if (unambiguous.some((a, index) => unambiguous.some((b, other) => other !== index && b.at === a.at && b.name === a.name))) throw Error('ambiguous_group_mentions');
    return unambiguous;

}

/** Initial conversation default follows the former UI longest-name choice.
 * Explicit intent is the fallback when no known mention occurs.
 */
export function preferredMention(message: string, agents: readonly MentionAgent[]): string | undefined {
  return [...mentionedAgents(message, agents)].sort((a, b) => b.name.length - a.name.length)[0]?.id;
}

/** CHAT-MENTION-01: an agent with the department and role used to find a department's head. */
export type TeamAgent = MentionAgent & { department?: string | null; role?: string | null };

/** The head of a department: its manager, else the main agent in it, else its first agent. */
export function departmentHead(department: string, agents: readonly TeamAgent[]): string | undefined {
  const key = department.trim().toLowerCase();
  const inside = agents.filter(a => (a.department ?? '').trim().toLowerCase() === key).sort((a, b) => a.id.localeCompare(b.id));
  return (inside.find(a => a.role === 'manager') ?? inside.find(a => a.role === 'main') ?? inside[0])?.id;
}

/** "@Ahmed" names that agent; "@Marketing" names the head of that department.
 * An agent whose name equals a department's name wins over the department.
 * The order of the mentions in the message is kept; a head named twice appears once.
 */
export function mentionTargets(message: string, agents: readonly TeamAgent[]): { id: string; name: string; at: number }[] {
  const names = new Set(agents.map(a => a.name?.trim().toLowerCase()).filter(Boolean));
  const departments = [...new Set(agents.map(a => (a.department ?? '').trim().toLowerCase()).filter(d => d && !names.has(d)))];
  const found = mentionedAgents(message, [...agents, ...departments.map(d => ({ id: `department:${d}`, name: d }))]);
  const seen = new Set<string>();
  return found.flatMap(m => {
    const id = m.id.startsWith('department:') ? departmentHead(m.id.slice('department:'.length), agents) : m.id;
    if (!id || seen.has(id)) return [];
    seen.add(id);
    return [{ ...m, id }];
  });
}

/** The first chat agent for a message: the longest name mentioned, an agent or a department's head. */
export function preferredTarget(message: string, agents: readonly TeamAgent[]): string | undefined {
  return [...mentionTargets(message, agents)].sort((a, b) => b.name.length - a.name.length)[0]?.id;
}
