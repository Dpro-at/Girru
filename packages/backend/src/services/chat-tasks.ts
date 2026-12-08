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
import { listRuns, MAX_LIMIT, type RunItem } from './runs.js';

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
/** CHAT-BG-01 (board CH15): one thing this chat has working now — a reply, a session it started, a card run, a coding app. */
export interface ChatRunning { id: string; kind: RunItem['kind']; title: string; agentId: string | null; agentName: string | null; app: string | null; startedAt: string; sessionId: string | null; card: boolean }
export interface ChatTasks { tasks: ChatTask[]; waits: number; running: ChatRunning[]; ended: { finished: number; failed: number } }

const MAX_TASKS = 30;
const short = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 120);

/** CHAT-AUTO-LINE-01: true for a user message Girru wrote itself, never the owner's words. */
export function automaticAsk(runId: string | null | undefined, content: string): boolean {
  return !!runId?.startsWith('auto-') || content.startsWith('I decided the waiting approval.') || content.startsWith('Continue the interrupted work');
}

/** The tasks of one chat's messages; `waits` marks the newest open task as waiting for the owner. */
export function tasksOfMessages(chatId: string, chatTitle: string | null, messages: readonly ConversationMessage[], waits: number): ChatTask[] {
  const out: ChatTask[] = [];
  let asked = '';
  for (const m of messages) {
    // A turn Girru started by itself (auto-continue, a wake note, an approval decided) is not the owner's ask.
    if (m.role === 'user') { if (!automaticAsk(m.runId, m.content)) asked = m.content; continue; }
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

/**
 * CHAT-BG-01: the chats whose runs count as this chat's — the chat, the sessions it started (two levels) and the
 * chats its board cards ran in. Only the caller's own chats are ever returned.
 */
export async function chatFamily(userId: string, chatId: string): Promise<{ ids: string[]; cardChats: Set<string> } | null> {
  const mine = await listConversations(userId);
  if (!mine.some(c => c.id === chatId)) return null;
  const own = new Set(mine.map(c => c.id));
  const ids = new Set([chatId]);
  for (let depth = 0; depth < 2; depth++) for (const c of mine) if (c.parentId && ids.has(c.parentId)) ids.add(c.id);
  const cards = await sql().read(all<{ conversation_id: string }>(
    'SELECT bcc.conversation_id FROM board_card_chats bcc JOIN board_cards bc ON bc.id = bcc.card_id WHERE bc.conversation_id = ? AND bcc.conversation_id <> ?', chatId, chatId)).catch(() => []);
  const cardChats = new Set<string>();
  for (const r of cards) if (own.has(r.conversation_id)) { ids.add(r.conversation_id); cardChats.add(r.conversation_id); }
  return { ids: [...ids].slice(0, 200), cardChats };
}

/** CHAT-BG-01: what this chat has working now, and how many of its runs ended (finished / failed or stopped). */
export async function chatRunning(userId: string, chatId: string): Promise<{ running: ChatRunning[]; ended: { finished: number; failed: number } }> {
  const fam = await chatFamily(userId, chatId);
  if (!fam) return { running: [], ended: { finished: 0, failed: 0 } };
  // The chats are the caller's (checked above), so their runs are read without a person filter (coding apps keep none).
  const [now, done, failed] = await Promise.all((['running', 'finished', 'failed'] as const).map(place => listRuns({ userId: null, place, sessionIds: fam.ids, limit: MAX_LIMIT })));
  const running = now.runs.filter(r => r.state === 'working').map((r): ChatRunning => {
    const sessionId = typeof r.link?.sessionId === 'string' ? r.link.sessionId : null;
    return { id: r.id, kind: r.kind, title: r.title, agentId: r.agentId, agentName: r.agentName, app: r.app, startedAt: r.startedAt, sessionId, card: !!sessionId && fam.cardChats.has(sessionId) };
  });
  return { running, ended: { finished: done.runs.length, failed: failed.runs.length } };
}

/** The tasks of a chat and the sessions it started, or null when the chat is not the caller's. */
export async function chatTasks(userId: string, conversationId: string): Promise<ChatTasks | null> {
  const chat = await findConversation(userId, conversationId);
  if (!chat) return null;
  const waits = await pendingWaits(chat.id);
  const tasks = tasksOfMessages(chat.id, chat.title, await listConversationMessages(chat.id), waits);
  const children = (await listConversations(userId)).filter(c => c.parentId === chat.id).slice(0, 10);
  for (const c of children) tasks.push(...tasksOfMessages(c.id, c.title, await listConversationMessages(c.id), await pendingWaits(c.id)).slice(0, 3));
  const { running, ended } = await chatRunning(userId, chat.id);
  return { tasks: tasks.slice(0, MAX_TASKS), waits, running, ended };
}

/** Plain words for agents: one line per task, its steps with a mark each. */
export function tasksText(t: ChatTasks, chatId: string): string {
  const now = (t.running ?? []).map(r => `- ${r.card ? 'Board card run' : r.kind === 'code' ? 'Coding app' : r.sessionId && r.sessionId !== chatId ? 'Session' : 'Reply'}: ${r.title}${r.agentName ? ` (${r.agentName})` : ''} — run id ${r.id}${r.sessionId ? `, chat id ${r.sessionId}` : ''}`);
  const runningText = now.length ? `Running now in this chat:\n${now.join('\n')}\n` : '';
  const endedText = t.ended && (t.ended.finished || t.ended.failed) ? `Ended runs of this chat: ${t.ended.finished} finished, ${t.ended.failed} failed or stopped.\n` : '';
  if (!t.tasks.length) return `${runningText}${endedText}This chat has no tasks yet. For work of 3 or more steps, call plan_steps; the owner sees it in the Tasks tab.`;
  const mark: Record<PlanStep['status'], string> = { done: '[x]', active: '[>]', pending: '[ ]', skipped: '[-]' };
  const lines = t.tasks.map(k => [`${k.chatId === chatId ? '' : `From the session “${k.chatTitle ?? 'Session'}”: `}${k.title} — ${k.state === 'waits' ? 'waits for the owner' : k.state}, ${k.done} of ${k.total} done (task ${k.id})`,
    ...k.steps.map(s => `${s.parent ? '    ' : '  '}${mark[s.status]} ${s.title}`)].join('\n'));
  return `${runningText}${endedText}${t.waits ? `${t.waits} ${t.waits === 1 ? 'request waits' : 'requests wait'} for the owner in this chat.\n` : ''}${lines.join('\n')}`;
}
