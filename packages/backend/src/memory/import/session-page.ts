/**
 * One page of a coding app's saved conversation, newest messages first (SESSION-READ-01).
 * A log normally grows only at its end, so a position counted from its start stays valid while the app keeps writing.
 * After a revert it can shrink or change: the cursor carries a mark of the message it points at, and a page that no
 * longer fits is refused instead of repeating or mixing messages.
 */
import { createHash } from 'node:crypto';
import { redactImportText } from './redact.js';
import type { Turn } from './local-agents.js';

export const PAGE_MESSAGES = 20, MESSAGE_CHARS = 2000, PAGE_CHARS = 20000;
export type PageMessage = { role: Turn['role']; text: string; cut: boolean };
/** `older`: the cursor to ask for next, or null at the beginning of the conversation. Messages are in reading order. */
export type SessionPage = { messages: PageMessage[]; older: string | null };
export const SESSION_CURSOR = /^([1-9]\d{0,8})-([0-9a-f]{16})$/;

/** A mark of one message, made from its text without secrets. */
const mark = (turn: Turn) => createHash('sha256').update(`${turn.role}\0${redactImportText(turn.text).text}`).digest('hex').slice(0, 16);

/** The messages right before the cursor (the newest ones without it); null when the conversation changed there. Secrets are removed before a text is cut. */
export function sessionPage(turns: readonly Turn[], cursor?: string): SessionPage | null {
  let at = turns.length, left = PAGE_CHARS;
  if (cursor !== undefined) {
    const m = SESSION_CURSOR.exec(cursor); if (!m) return null;
    at = Number(m[1]);
    if (at >= turns.length || mark(turns[at]) !== m[2]) return null;
  }
  const messages: PageMessage[] = [];
  while (at > 0 && messages.length < PAGE_MESSAGES) {
    const clean = redactImportText(turns[at - 1].text).text, text = clean.slice(0, MESSAGE_CHARS);
    // A message that no longer fits opens the next page, whole.
    if (text.length > left) break;
    at--;
    if (!text.trim()) continue;
    messages.unshift({ role: turns[at].role, text, cut: clean.length > text.length }); left -= text.length;
  }
  return { messages, older: at > 0 ? `${at}-${mark(turns[at])}` : null };
}
