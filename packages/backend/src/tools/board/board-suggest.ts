/**
 * The agent suggests a board card for the task of the chat (CHAT-PRO-02 I
 * step 2). In "Ask" and "Plan first" it writes nothing: the chat shows the
 * suggestion and only the owner creates the card (the board stays owner-only,
 * like BOARD-02, where an agent works only on cards the owner assigned to it).
 * TEAM-AUTO-CARDS (owner decision 2026-12-08): in the owner's own chat turn in
 * "Auto" the owner has already approved the work, so the card is created at
 * once through the owner's own create path (services/chat-board.ts
 * createChatCard: same validation and limits), on the owner's first board.
 * Self-only, so every agent has it in chat runs without a grant.
 *
 * Structured instructions (problem, goal, assignments, done when, limits, open
 * questions) are written into the card description as Markdown sections after
 * the free description, so an agent opening the card later has the whole task
 * without the chat. The whole description stays within the card limit
 * (MAX_DESCRIPTION); past it the suggestion is refused, never cut.
 */
import type { Tool, ToolExecutionContext, ToolResult } from '../types.js';
import { BoardError, MAX_DESCRIPTION, listBoards } from '../../services/task-board.js';
import { createChatCard } from '../../services/chat-board.js';
import { setPerson } from '../../services/task-page.js';
import { currentChatRun } from '../../services/chat-run-context.js';
import { all, one, sql } from '../../repositories/sql-steps.js';

/**
 * M44 live finding: the card's block in .girru/tasks.md is written only when the project's task file is on.
 * Say which it is, so the agent never reports a task file entry that does not exist.
 */
async function taskFileNote(cardId: string, conversationId: string): Promise<string> {
  const linked = await sql().read(one<{ task_no: string }>('SELECT task_no FROM task_file_cards WHERE card_id = ?', cardId)).catch(() => undefined);
  if (linked) return ` Its task is ${linked.task_no} in the project's .girru/tasks.md.`;
  const project = await sql().read(one<{ folder: string | null }>('SELECT p.folder FROM chat_sessions s JOIN chat_projects p ON p.id = s.project_id WHERE s.id = ?', conversationId)).catch(() => undefined);
  if (!project?.folder) return '';
  return " It is NOT in the project's .girru/tasks.md: the task file is off for this project, so do not say it was written there (the owner can turn on the project's task file in Girru).";
}

export const MAX_SUGGEST_TITLE = 200;
/** The card's own description limit: the suggestion is never cut, it is refused past it. */
export const MAX_SUGGEST_DESCRIPTION = MAX_DESCRIPTION;
export const MAX_SUGGEST_AGENTS = 10;
export const MAX_SUGGEST_ITEMS = 30;
export const MAX_SUGGEST_ASSIGNMENTS = 20;
export type CardSuggestion = { title: string; description: string; agents: string[]; reviewers?: string[]; priority: 'low' | 'normal' | 'high' | 'urgent' };

const fail = (text: string): ToolResult => ({ content: [{ type: 'text', text }], error: text });
// eslint-disable-next-line no-control-regex
const clean = (s: string) => s.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B-\u001F\u007F‪-‮⁦-⁩]/g, '').trim();
const oneLine = (s: string) => clean(s).replace(/\s+/g, ' ');
const name = (s: string) => oneLine(s).replace(/^@/, '');

/** A list of short lines, or an error message. */
function lines(v: unknown, field: string): string[] | string {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > MAX_SUGGEST_ITEMS || !v.every((x) => typeof x === 'string')) return `${field} must be a list of at most ${MAX_SUGGEST_ITEMS} lines`;
  return v.map(oneLine).filter(Boolean);
}
type Assignment = { agent: string; work: string; reviewer?: string };
function assignments(v: unknown): Assignment[] | string {
  if (v === undefined || v === null) return [];
  const msg = `assignments must be a list of at most ${MAX_SUGGEST_ASSIGNMENTS} items like {"agent": "Writer", "work": "what this agent does", "reviewer": "optional agent who reviews it"}`;
  if (!Array.isArray(v) || v.length > MAX_SUGGEST_ASSIGNMENTS) return msg;
  const out: Assignment[] = [];
  for (const a of v) {
    if (!a || typeof a !== 'object' || Array.isArray(a)) return msg;
    const { agent, work, reviewer } = a as Record<string, unknown>;
    if (typeof agent !== 'string' || !name(agent) || agent.length > 80 || typeof work !== 'string' || !oneLine(work)) return msg;
    if (reviewer !== undefined && reviewer !== null && (typeof reviewer !== 'string' || reviewer.length > 80)) return msg;
    const r = typeof reviewer === 'string' ? name(reviewer) : '';
    out.push({ agent: name(agent), work: oneLine(work), ...(r ? { reviewer: r } : {}) });
  }
  return out;
}

/** The card description: the free text, then one Markdown section per structured part that is given. */
export function suggestionDescription(free: string, parts: { problem?: string; goal?: string; assignments?: Assignment[]; doneWhen?: string[]; limits?: string[]; openQuestions?: string[] }): string {
  const sections: string[] = [];
  const list = (xs: string[]) => xs.map((x) => `- ${x}`).join('\n');
  if (parts.problem) sections.push(`## Problem\n${parts.problem}`);
  if (parts.goal) sections.push(`## Goal\n${parts.goal}`);
  if (parts.assignments?.length) sections.push(`## Assignments\n${list(parts.assignments.map((a) => `${a.agent}: ${a.work}${a.reviewer ? ` (reviewer: ${a.reviewer})` : ''}`))}`);
  if (parts.doneWhen?.length) sections.push(`## Done when\n${list(parts.doneWhen)}`);
  if (parts.limits?.length) sections.push(`## Limits\n${list(parts.limits)}`);
  if (parts.openQuestions?.length) sections.push(`## Open questions\n${list(parts.openQuestions)}`);
  return [free, ...sections].filter(Boolean).join('\n\n');
}

/** The suggestion, cleaned, or an error message. Agents are team names as the agent knows them. */
export function cardSuggestion(params: Record<string, unknown>): CardSuggestion | string {
  const title = typeof params.title === 'string' ? clean(params.title).replace(/\s+/g, ' ') : '';
  if (!title) return 'title is required';
  if ([...title].length > MAX_SUGGEST_TITLE) return `title must be at most ${MAX_SUGGEST_TITLE} characters`;
  for (const k of ['description', 'problem', 'goal'] as const) if (params[k] !== undefined && params[k] !== null && typeof params[k] !== 'string') return `${k} must be text`;
  const textOf = (v: unknown) => typeof v === 'string' ? clean(v) : '';
  const work = assignments(params.assignments);
  if (typeof work === 'string') return work;
  const doneWhen = lines(params.doneWhen, 'doneWhen'); if (typeof doneWhen === 'string') return doneWhen;
  const limits = lines(params.limits, 'limits'); if (typeof limits === 'string') return limits;
  const openQuestions = lines(params.openQuestions, 'openQuestions'); if (typeof openQuestions === 'string') return openQuestions;
  const description = suggestionDescription(textOf(params.description), { problem: textOf(params.problem), goal: textOf(params.goal), assignments: work, doneWhen, limits, openQuestions });
  const size = [...description].length;
  if (size > MAX_SUGGEST_DESCRIPTION) return `the description with its sections is ${size} characters; a card holds at most ${MAX_SUGGEST_DESCRIPTION}. Shorten it and suggest again`;
  const raw = params.agents === undefined ? [] : params.agents;
  if (!Array.isArray(raw) || !raw.every((a) => typeof a === 'string' && a.trim() && a.length <= 80)) return `agents must be a list of at most ${MAX_SUGGEST_AGENTS} names`;
  // The agents of the assignments (and their reviewers) work on the card too.
  const agents = [...new Set([...raw.map((a: string) => a.trim().replace(/^@/, '')), ...work.flatMap((a) => [a.agent, ...(a.reviewer ? [a.reviewer] : [])])])];
  if (agents.length > MAX_SUGGEST_AGENTS) return `agents must be a list of at most ${MAX_SUGGEST_AGENTS} names (assignments and reviewers count too)`;
  const priority = ['low', 'normal', 'high', 'urgent'].includes(params.priority as string) ? params.priority as CardSuggestion['priority'] : 'normal';
  // CARD-ROLES-01: a reviewer who has no work of its own checks the card; the others do it (Continue starts the doer).
  const doers = new Set(work.map((a) => a.agent));
  const reviewers = [...new Set(work.flatMap((a) => (a.reviewer && !doers.has(a.reviewer) ? [a.reviewer] : [])))];
  return { title, description, agents, ...(reviewers.length ? { reviewers } : {}), priority };
}

const listOf = { type: 'array', items: { type: 'string' } };

/** The owner and conversation when this call is the owner's own chat turn in "Auto"; otherwise null (suggest only). */
export async function autoOwnerTurn(context: ToolExecutionContext | undefined): Promise<{ ownerId: string; conversationId: string } | null> {
  const run = currentChatRun();
  if (!context || !run?.conversationId || run.conversationId !== context.sessionId) return null;
  // Imported here: the registry imports the tool list, which holds this tool.
  const { ownerAutoTurn } = await import('../registry.js');
  if (!ownerAutoTurn(context, run.chatMode) || context.taskRun || context.delegation) return null;
  try {
    const row = await sql().read(one<{ role: string }>('SELECT u.role FROM users u JOIN chat_sessions s ON s.user_id = u.id WHERE u.id = ? AND s.id = ?', context.userId!, run.conversationId));
    return row?.role === 'owner' ? { ownerId: context.userId!, conversationId: run.conversationId } : null;
  } catch { return null; }
}

/** Team agent names (or ids) as the agent wrote them, to agent ids; unknown names are left out, as in the owner's form. */
async function agentIds(names: readonly string[]): Promise<string[]> {
  if (!names.length) return [];
  const rows = await sql().read(all<{ id: string; name: string }>('SELECT id, name FROM agents_config'));
  const ids = names.map((n) => rows.find((a) => a.id === n || a.name.trim().toLowerCase() === n.toLowerCase())?.id).filter((x): x is string => !!x);
  return [...new Set(ids)];
}

export const boardSuggestCardTool: Tool = {
  name: 'board_suggest_card',
  selfOnly: true,
  description: `Suggest a board card for a larger task of this chat that several agents or sessions will work on. In Ask and Plan modes the owner decides whether to create it (this call creates nothing); in the owner's Auto chat the card is created at once and its id is returned. Give full instructions (problem, goal, assignments, doneWhen, limits, openQuestions): they become Markdown sections of the card description. Description plus sections: at most ${MAX_SUGGEST_DESCRIPTION} characters, longer is refused.`,
  input_schema: {
    type: 'object',
    properties: {
      title: { type: 'string', description: `Short card title (up to ${MAX_SUGGEST_TITLE} characters)` },
      description: { type: 'string', description: `The task (with the sections, at most ${MAX_SUGGEST_DESCRIPTION} characters)` },
      problem: { type: 'string' },
      goal: { type: 'string' },
      assignments: {
        type: 'array', description: 'Who does what; reviewer optional',
        items: { type: 'object', properties: { agent: { type: 'string' }, work: { type: 'string' }, reviewer: { type: 'string' } }, required: ['agent', 'work'] },
      },
      doneWhen: listOf,
      limits: listOf,
      openQuestions: listOf,
      agents: { type: 'array', items: { type: 'string' }, description: 'Team agent names' },
      priority: { type: 'string', enum: ['low', 'normal', 'high', 'urgent'] },
    },
    required: ['title'],
  },
  // Task runs (where idempotent matters) never create: the Auto path needs the owner's own chat turn.
  idempotent: true,
  async execute(params, context): Promise<ToolResult> {
    const s = cardSuggestion(params);
    if (typeof s === 'string') return fail(`Not suggested: ${s}.`);
    const auto = await autoOwnerTurn(context);
    if (auto) {
      try {
        const boardId = (await listBoards(auto.ownerId))[0]?.id;
        if (!boardId) return fail('Not created: the owner has no board.');
        const card = await createChatCard(auto.ownerId, auto.conversationId, { boardId, title: s.title, description: s.description, priority: s.priority, agents: await agentIds(s.agents) });
        for (const id of await agentIds(s.reviewers ?? [])) await setPerson(auto.ownerId, boardId, card.id, { kind: 'agent', id, role: 'checks' });
        return { content: [{ type: 'text', text: `Card created on the board (Auto): "${card.title}", card id ${card.id}, board ${boardId}.${await taskFileNote(card.id, auto.conversationId)} Work on it now; do not suggest it again.` }], details: { suggestion: s, card: { id: card.id, boardId } } };
      } catch (err) {
        if (err instanceof BoardError) return fail(`Not created: ${err.message}.`);
        throw err;
      }
    }
    return { content: [{ type: 'text', text: `Card suggestion shown to the owner: "${s.title}". The owner decides whether to create it; do not ask again in this reply.` }], details: { suggestion: s } };
  },
};

/**
 * CARD-ROLES-01: in the owner's Auto chat the main agent sets who works on a card: an agent does it, checks it, tests it,
 * or is taken off (role "none"). Outside Auto it changes nothing (the owner does it on the card's page). Continue and the
 * automatic start run the agent that does the card, never its checker.
 */
/** M44 live finding: the agent can run a card like the owner's Run button (owner's own Auto chat only, same checks). */
export const boardCardRunTool: Tool = {
  name: 'board_card_run',
  description: 'Run one board card now, like the owner pressing Run on it: its agent (or the agent you name) works on it in its own chat, and this chat continues when it is done. Only in the owner\'s own chat in Auto. Use it instead of asking the owner to start a card.',
  selfOnly: true,
  input_schema: { type: 'object', properties: { card_id: { type: 'string' }, agent: { type: 'string', description: 'Optional: the team agent name that does the card instead of its own agent' } }, required: ['card_id'] },
  async execute(params, context): Promise<ToolResult> {
    const auto = await autoOwnerTurn(context);
    if (!auto) return fail('Not run: only in the owner\'s own chat in Auto. Ask the owner to press Run on the card.');
    if (typeof params?.card_id !== 'string' || !params.card_id) return fail('Not run: card_id is required.');
    let agentId: string | undefined;
    if (typeof params.agent === 'string' && params.agent.trim()) {
      agentId = (await agentIds([params.agent]))[0];
      if (!agentId) return fail(`Not run: no team agent named "${params.agent}".`);
    }
    const { runCardFromChat } = await import('../../api/routes/chat-conversations.js');
    const out = await runCardFromChat(auto.ownerId, auto.conversationId, params.card_id, agentId);
    if (!out.ok) return fail(`Not run: ${out.reason}.`);
    return { content: [{ type: 'text', text: `Card ${params.card_id} is running${params.agent ? ` with ${params.agent}` : ''}. This chat continues by itself when it is done; check its result then (team_results / board), do not report it done before.` }], details: { cardId: params.card_id, conversationId: out.conversationId } };
  },
};

export const boardCardPeopleTool: Tool = {
  name: 'board_card_people',
  description: 'In Auto: set the role of a team agent on a board card — does (works on it; a card run starts with this agent), checks (reviews it), tests, or none (taken off the card). Use it to change who translates or reviews. Outside Auto this changes nothing: ask the owner.',
  input_schema: {
    type: 'object',
    properties: {
      card_id: { type: 'string', description: 'Card id' },
      agent: { type: 'string', description: 'Team agent name or id' },
      role: { type: 'string', enum: ['does', 'checks', 'tests', 'none'], description: 'The agent\'s role on the card' },
    },
    required: ['card_id', 'agent', 'role'],
  },
  async execute(params, context): Promise<ToolResult> {
    const auto = await autoOwnerTurn(context);
    if (!auto) return fail('Not changed: only in the owner\'s Auto chat. Ask the owner to change it on the card\'s page.');
    if (typeof params?.card_id !== 'string' || typeof params?.agent !== 'string' || !['does', 'checks', 'tests', 'none'].includes(params?.role)) return fail('Not changed: card_id, agent and role (does, checks, tests, none) are required.');
    const [id] = await agentIds([params.agent.trim().replace(/^@/, '')]);
    if (!id) return fail(`Not changed: no team agent "${String(params.agent).slice(0, 80)}".`);
    const row = await sql().read(one<{ board_id: string }>('SELECT c.board_id FROM board_cards c JOIN boards b ON b.id = c.board_id WHERE c.id = ? AND b.owner_id = ?', params.card_id, auto.ownerId));
    if (!row) return fail('Not changed: no such card on your boards.');
    try {
      const people = await setPerson(auto.ownerId, row.board_id, params.card_id, { kind: 'agent', id, role: params.role === 'none' ? null : params.role });
      const list = people.filter((p) => p.kind === 'agent').map((p) => `${p.name}: ${p.role}`).join(', ');
      return { content: [{ type: 'text', text: `Card ${params.card_id}: ${list || 'no agents'}.` }], details: { cardId: params.card_id, agents: people.filter((p) => p.kind === 'agent') } };
    } catch (err) {
      if (err instanceof BoardError) return fail(`Not changed: ${err.message}.`);
      throw err;
    }
  },
};
