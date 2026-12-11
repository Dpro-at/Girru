/**
 * BOT-CHAT-01: the Bot place of the chat sidebar — every agent with its department, its mark
 * (main agent, department head, member) and its latest direct chat, plus the owner's own pins and
 * hidden agents. A direct chat is a chat answered by one agent, outside any project, that is not a
 * meeting, not archived and not opened by another chat.
 */
import { q } from '../repositories/sql-steps.js';
import { getPref, setPref } from '../repositories/user-prefs.js';
import { RESERVED_AGENT_ID } from '../repositories/agents-config.js';

export type ChatAgentMark = 'main' | 'head' | 'member';
export interface ChatAgentChat { id: string; preview: string; updatedAt: string; running?: true; waiting?: number }
export interface ChatAgent {
  id: string; name: string; department: string | null; departmentId: string | null;
  mark: ChatAgentMark; pinned: boolean; hidden: boolean; chat: ChatAgentChat | null;
}
export interface ChatAgentDepartment { id: string; name: string; headId: string | null }
export interface BotPrefs { pinned: string[]; hidden: string[] }

export const BOT_PREF_KEY = 'chat-bot';
const AGENT_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,119}$/;
const MAX_IDS = 500;

/** Any saved value made whole: only well-formed ids, no duplicates, at most 500 each. */
export function botPrefs(x: unknown): BotPrefs {
  const v = x && typeof x === 'object' && !Array.isArray(x) ? x as Record<string, unknown> : {};
  const ids = (l: unknown) => Array.isArray(l) ? [...new Set(l.filter((i): i is string => typeof i === 'string' && AGENT_ID.test(i)))].slice(0, MAX_IDS) : [];
  return { pinned: ids(v.pinned), hidden: ids(v.hidden) };
}

/** A change is { agentId, pinned?, hidden? } with at least one boolean. */
export function botPrefChange(x: unknown): { agentId: string; pinned?: boolean; hidden?: boolean } | null {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
  const v = x as Record<string, unknown>;
  if (Object.keys(v).some((k) => !['agentId', 'pinned', 'hidden'].includes(k))) return null;
  if (typeof v.agentId !== 'string' || !AGENT_ID.test(v.agentId)) return null;
  if (v.pinned === undefined && v.hidden === undefined) return null;
  if ((v.pinned !== undefined && typeof v.pinned !== 'boolean') || (v.hidden !== undefined && typeof v.hidden !== 'boolean')) return null;
  return { agentId: v.agentId, ...(v.pinned !== undefined ? { pinned: v.pinned as boolean } : {}), ...(v.hidden !== undefined ? { hidden: v.hidden as boolean } : {}) };
}

export function applyBotChange(prefs: BotPrefs, change: { agentId: string; pinned?: boolean; hidden?: boolean }): BotPrefs {
  const set = (list: string[], on: boolean | undefined) => on === undefined ? list : on ? [...new Set([...list, change.agentId])].slice(0, MAX_IDS) : list.filter((i) => i !== change.agentId);
  return { pinned: set(prefs.pinned, change.pinned), hidden: set(prefs.hidden, change.hidden) };
}

type AgentIn = { id: string; name: string | null; department: string | null; department_id: string | null; is_primary: number | null };
type DepartmentIn = { id: string; name: string; lead_agent_id: string | null };
type ConversationIn = { id: string; agentId: string | null; projectId: string | null; preview: string; updatedAt: string; archived?: boolean; parentId?: string | null; meeting?: unknown; running?: boolean; waiting?: number };

const title = (s: string) => s ? s[0].toUpperCase() + s.slice(1) : s;
const rank: Record<ChatAgentMark, number> = { main: 0, head: 1, member: 2 };

/**
 * The list in the order the sidebar draws it: the main agent first, then by department name
 * (agents without one last), the head first in its department, then the newest direct chat, then name.
 */
export function buildChatAgents(agents: readonly AgentIn[], departments: readonly DepartmentIn[], conversations: readonly ConversationIn[], prefs: BotPrefs): { agents: ChatAgent[]; departments: ChatAgentDepartment[] } {
  const deptById = new Map(departments.map((d) => [d.id, d]));
  const heads = new Set(departments.map((d) => d.lead_agent_id).filter((x): x is string => !!x));
  const latest = new Map<string, ConversationIn>();
  for (const c of conversations) {
    if (!c.agentId || c.projectId || c.archived || c.parentId || c.meeting) continue;
    const seen = latest.get(c.agentId);
    if (!seen || c.updatedAt > seen.updatedAt) latest.set(c.agentId, c);
  }
  const pinned = new Set(prefs.pinned), hidden = new Set(prefs.hidden);
  const list: ChatAgent[] = agents.filter((a) => a.id !== RESERVED_AGENT_ID).map((a) => {
    const d = a.department_id ? deptById.get(a.department_id) : undefined;
    const department = d?.name ?? (a.department ? title(a.department) : null);
    const c = latest.get(a.id);
    return {
      id: a.id, name: a.name || a.id, department, departmentId: d?.id ?? null,
      mark: a.is_primary === 1 ? 'main' : heads.has(a.id) ? 'head' : 'member',
      pinned: pinned.has(a.id), hidden: hidden.has(a.id),
      chat: c ? { id: c.id, preview: c.preview, updatedAt: c.updatedAt, ...(c.running ? { running: true as const } : {}), ...(c.waiting ? { waiting: c.waiting } : {}) } : null,
    };
  });
  const key = (a: ChatAgent) => a.mark === 'main' ? '' : (a.department ?? '￿').toLowerCase();
  list.sort((x, y) => (x.mark === 'main' ? 0 : 1) - (y.mark === 'main' ? 0 : 1) || key(x).localeCompare(key(y)) || rank[x.mark] - rank[y.mark]
    || (y.chat?.updatedAt ?? '').localeCompare(x.chat?.updatedAt ?? '') || x.name.localeCompare(y.name));
  const used = new Set(list.map((a) => a.departmentId).filter(Boolean));
  return {
    agents: list,
    departments: departments.filter((d) => used.has(d.id)).map((d) => ({ id: d.id, name: d.name, headId: d.lead_agent_id ?? null })).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/** Reads agents, the owner's departments and their saved prefs; `conversations` may carry status (running, waiting). */
export async function chatAgents(userId: string, conversations: readonly ConversationIn[]) {
  const [agents, departments, prefs, meetings] = await Promise.all([
    q.all<AgentIn>('SELECT id, name, department, department_id, is_primary FROM agents_config ORDER BY name, id'),
    q.all<DepartmentIn>('SELECT id, name, lead_agent_id FROM departments WHERE owner_id = ? ORDER BY norm_name, id', userId).catch(() => [] as DepartmentIn[]),
    getPref(userId, BOT_PREF_KEY),
    q.all<{ conversation_id: string }>('SELECT conversation_id FROM meetings WHERE owner_id = ?', userId).catch(() => [] as { conversation_id: string }[]),
  ]);
  // A meeting's chat is never a direct chat, also when the caller did not add meeting status (agent tools).
  const inMeeting = new Set(meetings.map((m) => m.conversation_id));
  return buildChatAgents(agents, departments, conversations.filter((c) => !inMeeting.has(c.id)), botPrefs(prefs));
}

/** Pins or hides one agent for this person; unknown agents are refused. */
export async function changeBotPrefs(userId: string, change: { agentId: string; pinned?: boolean; hidden?: boolean }): Promise<BotPrefs | null> {
  const exists = await q.one<{ id: string }>('SELECT id FROM agents_config WHERE id = ?', change.agentId);
  if (!exists || change.agentId === RESERVED_AGENT_ID) return null;
  const next = applyBotChange(botPrefs(await getPref(userId, BOT_PREF_KEY)), change);
  await setPref(userId, BOT_PREF_KEY, next);
  return next;
}
