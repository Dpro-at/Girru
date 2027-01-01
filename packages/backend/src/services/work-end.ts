/**
 * TEAM-FILES-01: a chat's reply ended (finished, failed or stopped). Its files are free at once. The folders the main
 * agent gave for that work end when nothing of it goes on: no reply in the chat or in one it started, and no request
 * of theirs that waits for the owner.
 */
import { q } from '../repositories/sql-steps.js';
import { endChatPaths } from './agent-paths.js';
import { withOrigins, withStarted } from './chat-lineage.js';
import { releaseFiles } from './file-reservations.js';

export async function chatWorkEnded(userId: string, sessionId: string): Promise<void> {
  const { chatRuns } = await import('./chat-runs.js');
  if (!chatRuns.activeFor(sessionId)) await releaseFiles(sessionId);
  for (const chat of (await withOrigins(userId, sessionId)).slice(0, 20)) {
    const work = (await withStarted(userId, chat)).slice(0, 200);
    if (work.some((id) => chatRuns.activeFor(id))) continue;
    if (await q.one(`SELECT id FROM tool_approvals WHERE status = 'pending' AND session_id IN (${work.map(() => '?').join(',')}) LIMIT 1`, ...work)) continue;
    await endChatPaths(chat);
  }
}
