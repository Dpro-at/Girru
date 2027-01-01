/**
 * Stops the chat of a task another computer started here, with all it started. After the owner allows a command the
 * task goes on in a new run, and a run can hand work to other agents, coding apps and chats of its own, so the run
 * written on the task is not always the one that works: the chat and the chats below it are what counts.
 * Questions that still wait there end too, or a late OK would start that work again.
 * Returns how much was stopped; throws when it cannot be sure.
 */
import {q} from '../repositories/sql-steps.js';
import {chatRuns} from '../services/chat-runs.js';
import {stopCodingRuns} from '../services/coding-runs.js';
import {endChat} from '../services/ended-chats.js';
import {setChatQuiet} from '../services/chat-quiet.js';

/** The chat and every chat or card run started from it, any depth, of this owner only. */
async function withChildren(ownerId: string, sessionId: string): Promise<string[]> {
  if (!await q.one('SELECT id FROM chat_sessions WHERE id=? AND user_id=?', sessionId, ownerId)) return [];
  const {cardChatsOf} = await import('../api/routes/chat-conversations.js');
  const seen = new Set([sessionId]);
  for (const id of seen) { for (const card of cardChatsOf(id)) seen.add(card); for (const row of await q.all<{id: string}>('SELECT id FROM chat_sessions WHERE parent_id=? AND user_id=?', id, ownerId)) seen.add(row.id); }
  return [...seen];
}

export async function stopReceivedChat(ownerId: string, sessionId: string | null | undefined): Promise<number> {
  if (!sessionId) return 0;
  const {stopDelegations} = await import('../tools/tasks/team.js');
  let stopped = 0;
  const pass = async () => {
    for (const id of await withChildren(ownerId, sessionId)) {
      endChat(id);
      const live = chatRuns.activeFor(id);
      if (live && live.userId === ownerId && !live.stopping) { live.requestStop('the computer task runner'); stopped++; }
      stopped += stopDelegations(id) + stopCodingRuns(id);
      await setChatQuiet(id, true);
      stopped += (await q.run("UPDATE tool_approvals SET status='expired' WHERE user_id=? AND session_id=? AND status='pending'", ownerId, id)).changes;
    }
  };
  await pass();
  // A chat started while the first pass ran is found by the second.
  await pass();
  return stopped;
}
