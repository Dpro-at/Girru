import type { AgentChoice } from './conversations';
import { departmentName } from './agent-look';

/** CHAT-MENTION-01 (board CH13): one row of the "@" list. */
export type MentionSuggestion =
  | { kind: 'agent'; key: string; name: string; department: string | null; head: boolean; primary: boolean }
  | { kind: 'department'; key: string; name: string; department: string; head: string | null; noHead: boolean };

/** What the "@" list shows: a title per group, or one line when nothing matches. */
export type MentionList = { title: 'names' | 'closest'; rows: MentionSuggestion[] } | { title: 'none'; typed: string; rows: [] };

const key = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

/** The head of a department: its manager, else the main agent in it, else its first agent. */
function headOf(agents: readonly AgentChoice[], department: string): { agent?: AgentChoice; named: boolean } {
  const inside = agents.filter(a => key(a.department) === department).sort((a, b) => a.id.localeCompare(b.id));
  const named = inside.find(a => a.role === 'manager') ?? inside.find(a => a.role === 'main');
  return { agent: named ?? inside[0], named: !!named };
}

/** 3: the name starts with it · 2: a word in it starts with it · 1: it is inside · 0.5: its letters come in order · 0: no match. */
function score(name: string, typed: string): number {
  const n = name.toLowerCase();
  if (!typed) return 3;
  if (n.startsWith(typed)) return 3;
  if (n.split(/[\s_-]+/).some(w => w.startsWith(typed))) return 2;
  if (n.includes(typed)) return 1;
  let i = 0;
  for (const c of n) if (c === typed[i]) i++;
  if (i === typed.length) return 0.5;
  // One wrong letter at the start of the name ("eli" → Ellery).
  return typed.length >= 3 && edits(typed, n.slice(0, typed.length)) <= 1 ? 0.25 : 0;
}

function edits(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]; row[0] = i;
    for (let j = 1; j <= b.length; j++) { const cur = row[j]; row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; }
  }
  return row[b.length];
}

/** Agents, then departments, best matches first. When no name starts with what was typed the
 * closest names show ("eli" → Ellis, Ellery); when nothing is close, one line says so.
 * A department named like an agent is left out: "@name" means the agent there.
 */
export function mentionList(agents: readonly AgentChoice[], typed: string, limit = 8): MentionList {
  const q = key(typed);
  const names = new Set(agents.map(a => key(a.name)));
  const departments = [...new Set(agents.map(a => key(a.department)).filter(d => d && !names.has(d)))].sort();
  const rank = <T,>(xs: T[], name: (x: T) => string) => xs.map(x => ({ x, s: score(name(x), q) })).filter(r => r.s > 0)
    .sort((a, b) => b.s - a.s).map(r => r);
  const people = rank([...agents], a => a.name);
  const groups = rank(departments, d => d);
  if (!people.length && !groups.length) return { title: 'none', typed: typed.trim(), rows: [] };
  const exact = [...people, ...groups].some(r => r.s >= 2);
  // With a real match, the loose ones (letters in order, one wrong letter) would only be noise.
  const keep = (r: { s: number }) => !exact || r.s >= 1;
  const agentRows: MentionSuggestion[] = people.filter(keep).map(({ x: a }) => {
    const d = key(a.department);
    return { kind: 'agent', key: `agent:${a.id}`, name: a.name, department: a.department ?? null, primary: !!a.primary, head: !!d && headOf(agents, d).named && headOf(agents, d).agent?.id === a.id };
  });
  const departmentRows: MentionSuggestion[] = groups.filter(keep).map(({ x: d }) => {
    const h = headOf(agents, d);
    return { kind: 'department', key: `department:${d}`, name: departmentName(d), department: d, head: h.agent?.name ?? null, noHead: !h.named };
  });
  // Keep room for departments when many agents match.
  const room = Math.max(limit - Math.min(departmentRows.length, 3), 0);
  return { title: exact ? 'names' : 'closest', rows: [...agentRows.slice(0, room), ...departmentRows].slice(0, limit) };
}

/** Kept for callers that only need the rows. */
export function mentionSuggestions(agents: readonly AgentChoice[], typed: string, limit = 8): MentionSuggestion[] {
  return mentionList(agents, typed, limit).rows;
}

/** A sent message split so each "@Name" of a known agent or department can show in the accent colour. */
export function splitTags(text: string, names: readonly string[]): { text: string; tag: boolean }[] {
  const known = [...new Set(names.map(n => n.trim()).filter(Boolean))].sort((a, b) => b.length - a.length);
  if (!known.length || !text.includes('@')) return [{ text, tag: false }];
  const lower = text.toLowerCase();
  const out: { text: string; tag: boolean }[] = [];
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== '@' || (i > 0 && !/\s/.test(text[i - 1]))) continue;
    const hit = known.find(n => lower.startsWith(n.toLowerCase(), i + 1) && !/[\p{L}\p{N}_]/u.test(text[i + 1 + n.length] ?? ''));
    if (!hit) continue;
    if (i > from) out.push({ text: text.slice(from, i), tag: false });
    out.push({ text: text.slice(i, i + 1 + hit.length), tag: true });
    from = i + 1 + hit.length;
    i = from - 1;
  }
  if (from < text.length) out.push({ text: text.slice(from), tag: false });
  return out;
}
