/**
 * Which chat started which: sessions (parent_id), chats of board cards a chat made (kept with the card, also after a
 * restart) and cards a chat ran that somebody else had made (known while this process runs). Unlike the list of
 * card runs that are working now, a link here stays when the run is done: a late approval may still go on from it.
 */
import { all, q, sql, type Step } from '../repositories/sql-steps.js';

const ranCard = new Map<string, string>();
export const noteCardChat = (conversationId: string, origin: string) => { if (conversationId !== origin) ranCard.set(conversationId, origin); };

/** The chats this chat started directly, of this owner only. */
export async function chatsStartedFrom(userId: string, id: string): Promise<string[]> {
  const rows = await q.all<{ id: string }>(`SELECT s.id FROM chat_sessions s WHERE s.user_id = ? AND s.id <> ? AND (s.parent_id = ?
    OR s.id IN (SELECT h.conversation_id FROM board_card_chats h JOIN board_cards c ON c.id = h.card_id WHERE c.conversation_id = ?))`, userId, id, id, id);
  return [...new Set([...rows.map((r) => r.id), ...[...ranCard].filter(([, origin]) => origin === id).map(([chat]) => chat)])];
}
/** The chats that started this one directly. */
function* startedBy(userId: string, id: string): Step<string[]> {
  const rows = yield* all<{ id: string }>(`SELECT p.id FROM chat_sessions p WHERE p.user_id = ? AND p.id <> ? AND (p.id IN (SELECT parent_id FROM chat_sessions WHERE id = ?)
    OR p.id IN (SELECT c.conversation_id FROM board_card_chats h JOIN board_cards c ON c.id = h.card_id WHERE h.conversation_id = ?))`, userId, id, id, id);
  const ran = ranCard.get(id);
  return [...rows.map((r) => r.id), ...(ran ? [ran] : [])];
}
/** This chat and every chat above it. */
export function* withOriginsStep(userId: string, id: string): Step<string[]> {
  const ids = new Set([id]);
  for (const at of ids) for (const up of yield* startedBy(userId, at)) ids.add(up);
  return [...ids];
}
export const withOrigins = (userId: string, id: string): Promise<string[]> => sql().read(withOriginsStep(userId, id));
/** This chat and every chat below it. */
export async function withStarted(userId: string, id: string): Promise<string[]> {
  const ids = new Set([id]);
  for (const at of ids) for (const down of await chatsStartedFrom(userId, at)) ids.add(down);
  return [...ids];
}
