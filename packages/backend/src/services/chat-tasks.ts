/**
 * CHAT-TASKS-01 (CH14, Mohamed 2026-12-02): the tasks of one chat, read the same way for the Tasks tab and for agents
 * (chat_tasks). A task is one reply's plan (plan_steps); its id is the reply's message id. The chat's own tasks come
 * first, newest first; the sessions this chat started follow, marked "from" this chat (D2). What waits for the owner is
 * the chat's pending approvals. Owner only: the conversation must belong to the caller, else nothing is returned.
 */
import { all, sql } from '../repositories/sql-steps.js';
import { findConversation, listConversationMessages, listConversations, type ConversationMessage } from '../repositories/chat-conversations.js';
import { replyPlan } from './chat-board.js';
import type { PlanStep } from '../tools/plan/plan-steps.js';

export type ChatTaskState = 'working' | 'waits' | 'done' | 'stopped';
export interface ChatTask {
  /** The reply that holds the plan (a task id per plan). */
  id: string;
  /** The chat the task belongs to; another id than the asked chat = a session this chat started. */
  chatId: string;
  chatTitle: string | null;
  /** The owner's words that started the task (shortened). */
  title: string;
  agentId: string | null;
  state: ChatTaskState;
  steps: PlanStep[];
  done: number;
  total: number;
  at: string;
}
export interface ChatTasks { tasks: ChatTask[]; waits: number }

const MAX_TASKS = 30;
const short = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 120);

/** The tasks of one chat's messages; `waits` marks the newest open task as waiting for the owner. */
export function tasksOfMessages(chatId: string, chatTitle: string | null, messages: readonly ConversationMessage[], waits: number): ChatTask[] {
  const out: ChatTask[] = [];
  let asked = '';
  for (const m of messages) {
    if (m.role === 'user') { asked = m.content; continue; }
    if (m.role !== 'assistant') continue;
    const steps = replyPlan(m);
    if (!steps?.length) continue;
    const main = steps.filter(s => s.parent === undefined);
    const done = main.filter(s => s.status === 'done' || s.status === 'skipped').length;
    const finished = done === main.length;
    out.push({ id: m.id, chatId, chatTitle, title: short(asked) || short(main[0]?.title ?? 'Task'), agentId: m.agentId ?? null,
      state: finished ? 'done' : 'stopped', steps, done: main.filter(s => s.status === 'done').length, total: main.length, at: m.createdAt });
  }
  // A reply that ended with steps left and approvals waiting waits for the owner (the chat goes on after the decision).
  const open = [...out].reverse().find(t => t.state !== 'done');
  if (open && waits > 0) open.state = 'waits';
  return out.reverse();
}

async function pendingWaits(sessionId: string): Promise<number> {
  const rows = await sql().read(all<{ n: number }>(`SELECT COUNT(*) AS n FROM tool_approvals WHERE status = 'pending' AND session_id = ?`, sessionId));
  return Number(rows[0]?.n ?? 0);
}

/** The tasks of a chat and the sessions it started, or null when the chat is not the caller's. */
export async function chatTasks(userId: string, conversationId: string): Promise<ChatTasks | null> {
  const chat = await findConversation(userId, conversationId);
  if (!chat) return null;
  const waits = await pendingWaits(chat.id);
  const tasks = tasksOfMessages(chat.id, chat.title, await listConversationMessages(chat.id), waits);
  const children = (await listConversations(userId)).filter(c => c.parentId === chat.id).slice(0, 10);
  for (const c of children) tasks.push(...tasksOfMessages(c.id, c.title, await listConversationMessages(c.id), await pendingWaits(c.id)).slice(0, 3));
  return { tasks: tasks.slice(0, MAX_TASKS), waits };
}

/** Plain words for agents: one line per task, its steps with a mark each. */
export function tasksText(t: ChatTasks, chatId: string): string {
  if (!t.tasks.length) return 'This chat has no tasks yet. For work of 3 or more steps, call plan_steps; the owner sees it in the Tasks tab.';
  const mark: Record<PlanStep['status'], string> = { done: '[x]', active: '[>]', pending: '[ ]', skipped: '[-]' };
  const lines = t.tasks.map(k => [`${k.chatId === chatId ? '' : `From the session “${k.chatTitle ?? 'Session'}”: `}${k.title} — ${k.state === 'waits' ? 'waits for the owner' : k.state}, ${k.done} of ${k.total} done (task ${k.id})`,
    ...k.steps.map(s => `${s.parent ? '    ' : '  '}${mark[s.status]} ${s.title}`)].join('\n'));
  return `${t.waits ? `${t.waits} ${t.waits === 1 ? 'request waits' : 'requests wait'} for the owner in this chat.\n` : ''}${lines.join('\n')}`;
}
