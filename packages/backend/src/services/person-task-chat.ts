/**
 * A chat that does a friend's task (accounts/people-tasks.ts) works only in the project the owner picked for it.
 * The text comes from someone else, so the wider rights of the owner's own chats do not count there: not the home
 * folder and the administration tools of the main agent, and not the folders an agent keeps for all its work.
 * Chats and board tasks it starts are the same work, so every chat above the asked one is looked at too.
 */
import { all, one, run, sql, type Step } from '../repositories/sql-steps.js';
import { withOriginsStep } from './chat-lineage.js';

const AT_ONCE = 200;
const marks = (ids: readonly string[]) => ids.map(() => '?').join(',');

/** Keeps that this chat does a friend's task: call it before the chat's first turn, in the step that makes the chat. */
export function* markFriendTask(userId: string, chatId: string): Step<void> {
  yield* run('INSERT INTO friend_task_chats (user_id, chat_id) VALUES (?, ?) ON CONFLICT (user_id, chat_id) DO NOTHING', userId, chatId);
}
/** A chat started from another one is a friend's task when that one is. */
export function* inheritFriendTask(userId: string, chatId: string, fromChatId: string): Step<void> {
  if (yield* doesFriendTask(userId, fromChatId)) yield* markFriendTask(userId, chatId);
}

/** True when this chat, or one it was started from, does a friend's task. A chat above it may be deleted by now. */
export function* doesFriendTask(userId: string, chatId: string): Step<boolean> {
  const above = yield* withOriginsStep(userId, chatId), ids = new Set(above);
  for (let i = 0; i < above.length; i += AT_ONCE) {
    const part = above.slice(i, i + AT_ONCE);
    for (const r of yield* all<{ id: string }>(`SELECT parent_id AS id FROM chat_sessions WHERE user_id = ? AND parent_id IS NOT NULL AND id IN (${marks(part)})
      UNION SELECT c.conversation_id AS id FROM board_card_chats h JOIN board_cards c ON c.id = h.card_id WHERE c.conversation_id IS NOT NULL AND h.conversation_id IN (${marks(part)})`, userId, ...part, ...part)) ids.add(r.id);
  }
  const list = [...ids];
  for (let i = 0; i < list.length; i += AT_ONCE) {
    const part = list.slice(i, i + AT_ONCE);
    if (yield* one<{ id: string }>(`SELECT chat_id AS id FROM friend_task_chats WHERE user_id = ? AND chat_id IN (${marks(part)})
      UNION SELECT session_id AS id FROM people_tasks WHERE user_id = ? AND direction = 'in' AND session_id IN (${marks(part)}) LIMIT 1`, userId, ...part, userId, ...part)) return true;
  }
  return false;
}
/** The same for a check that only ever closes: what cannot be found out counts as a friend's task. */
export const mayBeFriendTask = (userId: string, chatId: string | undefined): Promise<boolean> =>
  chatId ? sql().read(doesFriendTask(userId, chatId)).catch(() => true) : Promise.resolve(false);
