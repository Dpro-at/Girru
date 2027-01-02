/**
 * A chat that does a friend's task (accounts/people-tasks.ts) works only in the project the owner picked for it.
 * The text comes from someone else, so the wider rights of the owner's own chats do not count there: not the home
 * folder and the administration tools of the main agent, and not the folders an agent keeps for all its work.
 * Chats and board tasks it starts are the same work, so every chat above the asked one is looked at too.
 */
import { one, sql, type Step } from '../repositories/sql-steps.js';
import { withOriginsStep } from './chat-lineage.js';

const AT_ONCE = 200;

/** True when this chat, or one it was started from, does a friend's task. */
export function* doesFriendTask(userId: string, chatId: string): Step<boolean> {
  const ids = yield* withOriginsStep(userId, chatId);
  for (let i = 0; i < ids.length; i += AT_ONCE) {
    const part = ids.slice(i, i + AT_ONCE);
    if (yield* one<{ id: string }>(`SELECT id FROM people_tasks WHERE user_id = ? AND direction = 'in' AND session_id IN (${part.map(() => '?').join(',')}) LIMIT 1`, userId, ...part)) return true;
  }
  return false;
}
/** The same for a check that only ever closes: what cannot be found out counts as a friend's task. */
export const mayBeFriendTask = (userId: string, chatId: string | undefined): Promise<boolean> =>
  chatId ? sql().read(doesFriendTask(userId, chatId)).catch(() => true) : Promise.resolve(false);
