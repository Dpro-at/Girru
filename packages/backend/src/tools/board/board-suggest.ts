/**
 * The agent suggests a board card for the task of the chat (CHAT-PRO-02 I
 * step 2). It writes nothing: the chat shows the suggestion and only the
 * owner creates the card (the board stays owner-only, like BOARD-02, where an
 * agent works only on cards the owner assigned to it). Self-only, so every
 * agent has it in chat runs without a grant.
 *
 * Structured instructions (problem, goal, assignments, done when, limits, open
 * questions) are written into the card description as Markdown sections after
 * the free description, so an agent opening the card later has the whole task
 * without the chat. The whole description stays within the card limit
 * (MAX_DESCRIPTION); past it the suggestion is refused, never cut.
 */
import type { Tool, ToolResult } from '../types.js';
import { MAX_DESCRIPTION } from '../../services/task-board.js';

export const MAX_SUGGEST_TITLE = 200;
/** The card's own description limit: the suggestion is never cut, it is refused past it. */
export const MAX_SUGGEST_DESCRIPTION = MAX_DESCRIPTION;
export const MAX_SUGGEST_AGENTS = 10;
export const MAX_SUGGEST_ITEMS = 30;
export const MAX_SUGGEST_ASSIGNMENTS = 20;
export type CardSuggestion = { title: string; description: string; agents: string[]; priority: 'low' | 'normal' | 'high' | 'urgent' };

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
  return { title, description, agents, priority };
}

const listOf = { type: 'array', items: { type: 'string' } };

export const boardSuggestCardTool: Tool = {
  name: 'board_suggest_card',
  selfOnly: true,
  description: `Suggest a board card for a larger task of this chat that several agents or sessions will work on; the owner decides whether to create it (this call creates nothing). Give full instructions (problem, goal, assignments, doneWhen, limits, openQuestions): they become Markdown sections of the card description. Description plus sections: at most ${MAX_SUGGEST_DESCRIPTION} characters, longer is refused.`,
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
  idempotent: true,
  async execute(params): Promise<ToolResult> {
    const s = cardSuggestion(params);
    if (typeof s === 'string') return fail(`Not suggested: ${s}.`);
    return { content: [{ type: 'text', text: `Card suggestion shown to the owner: "${s.title}". The owner decides whether to create it; do not ask again in this reply.` }], details: { suggestion: s } };
  },
};
