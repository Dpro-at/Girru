/**
 * Stops the chat of a task another computer started here. After the owner allows a command the task goes on
 * in a new run, so the run written on the task is not always the one that works: the chat is what counts.
 * A question that still waits there ends too, or a late OK would start that work again.
 */
import {q} from '../repositories/sql-steps.js';
import {chatRuns} from '../services/chat-runs.js';

export async function stopReceivedChat(ownerId: string, sessionId: string | null | undefined): Promise<void> {
  if (!sessionId) return;
  const stop = () => { const live = chatRuns.activeFor(sessionId); if (live && live.userId === ownerId) live.requestStop('the computer task runner'); };
  stop();
  await q.run("UPDATE tool_approvals SET status='expired' WHERE user_id=? AND session_id=? AND status='pending'", ownerId, sessionId);
  // An OK given just before may have started one more run meanwhile.
  stop();
}
