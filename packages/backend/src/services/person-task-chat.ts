/**
 * A chat that does a friend's task (accounts/people-tasks.ts) works only in the project the owner picked for it.
 * The text comes from someone else, so the wider places of the owner's own chats do not count there: not the home
 * folder of the main agent, and not the folders an agent keeps for all its work.
 */
import { one, type Step } from '../repositories/sql-steps.js';

/** True when one of these chats (a chat and the ones it was started from) does a friend's task. */
export function* doesFriendTask(userId: string, chatIds: readonly string[]): Step<boolean> {
  const ids = chatIds.filter(Boolean);
  if (!ids.length) return false;
  return !!(yield* one<{ id: string }>(`SELECT id FROM people_tasks WHERE user_id = ? AND direction = 'in' AND session_id IN (${ids.map(() => '?').join(',')}) LIMIT 1`, userId, ...ids));
}
