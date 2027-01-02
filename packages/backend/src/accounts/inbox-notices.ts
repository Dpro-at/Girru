/** The Inbox and the notices: what Girru itself told the owner, read-only, and "someone wrote" without the text. */
import {q} from '../repositories/sql-steps.js';
import {createNotice, toPublicNotice, withdrawNoticeGroup} from '../services/notification-service.js';
import {FRIEND_SOURCE} from './join-cards.js';
import type {InboxMessage, InboxPage} from './inbox.js';

export const INBOX_SOURCE = 'system:inbox';
const PAGE = 100;

/** SQLite keeps UTC without saying so; PostgreSQL may answer with a short offset. */
export function noticeTime(value: string) {
  let t = value.trim().replace(' ', 'T');
  if (/T.*[+-]\d\d$/.test(t)) t += ':00';
  else if (!/T.*(Z|[+-]\d\d:?\d\d)$/i.test(t)) t += 'Z';
  const at = Date.parse(t);
  return Number.isNaN(at) ? 0 : at;
}

/** Only Girru's own notices, never an app's or an agent's. "X sent you a message" is left out: that thread is in the same list. */
export async function systemNotices(userId: string, before?: number, limit = PAGE): Promise<InboxPage> {
  const skip = before ?? 0;
  const rows = await q.all(`SELECT * FROM notifications WHERE user_id=? AND (source IS NULL OR source='' OR source='system' OR source LIKE 'system:%')
    AND (source IS NULL OR source NOT IN (?,?)) AND COALESCE(state,'open')<>'withdrawn' ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`, userId, FRIEND_SOURCE, INBOX_SOURCE, limit + 1, skip);
  const more = rows.length > limit ? skip + limit : null;
  const messages = rows.slice(0, limit).map(toPublicNotice).map((n): InboxMessage => ({id: String(n.id), direction: 'in', text: n.body ? `${n.title}\n${n.body}` : n.title, state: 'received', at: noticeTime(n.createdAt)}));
  return {messages: messages.reverse(), more};
}

const key = (threadId: string) => `message-${threadId}`;
export const showInboxMessage = (ownerId: string, threadId: string, name: string) => createNotice({
  userId: ownerId, source: INBOX_SOURCE, kind: 'info', priority: 'normal', groupKey: key(threadId),
  title: `${[...name].slice(0, 80).join('')} sent you a message`, payload: {open: {place: 'orbit', id: threadId}},
}, 'system');
export const withdrawInboxMessage = (ownerId: string, threadId: string) => withdrawNoticeGroup(ownerId, INBOX_SOURCE, key(threadId));
