/**
 * SESSION-TASK-LINK-01: the owner links a conversation of a coding app outside Girru to a task (a board card).
 * Only the link and the conversation's name are saved, never its text. A link starts nothing, resumes nothing and
 * changes nothing on the task. One task per conversation, any number of conversations per task.
 */
import { randomUUID } from 'node:crypto';
import { q } from '../repositories/sql-steps.js';
import { thisMachineId } from '../accounts/this-computer.js';
import { listLocalSessions, sessionPresence, type LocalSource } from '../memory/import/local-agents.js';
import { redactImportText } from '../memory/import/redact.js';

export const MAX_LINK_TASKS = 1000;
const MAX_CARD_LINKS = 50, UNDO_MS = 86_400_000;

export type LinkTask = { boardId: string; cardId: string; no: string | null; title: string; state: string; projectId: string | null; projectName: string | null; closed: boolean };
export type SessionLink = { rev: string | null; task: LinkTask | null };
/** found: its history is on this computer; missing: that app's folders were all read and it is not there; unknown: it could not be told; elsewhere: linked on another computer. */
export type LinkedSession = { id: string; source: LocalSource; title: string; state: 'found' | 'missing' | 'unknown' | 'elsewhere'; updatedAt: string | null; rev: string };
export type LinkRefusal = 'not_found' | 'task_closed' | 'link_changed';

type Row = { session_id: string; computer: string; source: LocalSource; title: string; card_id: string | null; prev_card_id: string | null; rev: string };
type CardRow = { id: string; board_id: string; title: string; archived: number; board_archived: number; column_name: string; last: number; columns: number; task_no: string | null; finished: number | null; project_id: string | null; project_name: string | null };

/** Trial copies and source runs have no fixed computer id; their database stays on one computer anyway. */
const computer = () => thisMachineId() ?? 'this';

const CARDS = `SELECT c.id, c.board_id, c.title, c.archived, b.archived AS board_archived, col.name AS column_name,
    CASE WHEN col.position = (SELECT MAX(x.position) FROM board_columns x WHERE x.board_id = c.board_id) THEN 1 ELSE 0 END AS last,
    (SELECT COUNT(*) FROM board_columns x WHERE x.board_id = c.board_id) AS columns,
    f.task_no, f.finished, p.id AS project_id, p.name AS project_name
  FROM board_cards c JOIN boards b ON b.id = c.board_id JOIN board_columns col ON col.id = c.column_id
  LEFT JOIN task_file_cards f ON f.card_id = c.id LEFT JOIN chat_projects p ON p.id = f.project_id AND p.user_id = b.owner_id
  WHERE b.owner_id = ?`;

function taskOf(r: CardRow): LinkTask {
  const done = (Number(r.columns) > 1 && Number(r.last) === 1) || r.column_name.trim().toLowerCase() === 'done' || Number(r.finished ?? 0) === 1;
  return { boardId: r.board_id, cardId: r.id, no: r.task_no, title: r.title, state: r.column_name, projectId: r.project_id, projectName: r.project_name, closed: done || Number(r.archived) === 1 || Number(r.board_archived) === 1 };
}
async function cardOf(ownerId: string, cardId: string): Promise<LinkTask | null> {
  const r = await q.one<CardRow>(`${CARDS} AND c.id = ?`, ownerId, cardId);
  return r ? taskOf(r) : null;
}
const rowOf = (ownerId: string, id: string) => q.one<Row>('SELECT * FROM session_links WHERE owner_id = ? AND computer = ? AND session_id = ?', ownerId, computer(), id);

/** The owner's open tasks, newest change first. */
export async function linkableTasks(ownerId: string): Promise<LinkTask[]> {
  const rows = await q.all<CardRow>(`${CARDS} AND c.archived = 0 AND b.archived = 0 ORDER BY c.updated_at DESC, c.id`, ownerId);
  return rows.map(taskOf).filter((t) => !t.closed).slice(0, MAX_LINK_TASKS);
}

export async function sessionLink(ownerId: string, id: string): Promise<SessionLink> {
  const row = await rowOf(ownerId, id);
  return { rev: row?.rev ?? null, task: row?.card_id ? await cardOf(ownerId, row.card_id) : null };
}

/**
 * Links (or with `target` null unlinks) a conversation, only while the link is still the one the owner saw (`rev`).
 * A closed task is refused, except the one this conversation had just before (Undo).
 */
export async function setSessionLink(ownerId: string, id: string, target: { boardId: string; cardId: string } | null, rev: string | null): Promise<SessionLink | { refused: LinkRefusal }> {
  let row = await rowOf(ownerId, id);
  if ((row?.rev ?? null) !== rev) return { refused: 'link_changed' };
  // Looking for the conversation can take a while, so the task and the link are checked after it, right before the write.
  const session = row || !target ? null : (await listLocalSessions()).find((s) => s.id === id) ?? null;
  if (!row && target && ((row = await rowOf(ownerId, id)))) return { refused: 'link_changed' };
  const task = target ? await cardOf(ownerId, target.cardId) : null;
  if (target && (!task || task.boardId !== target.boardId)) return { refused: 'not_found' };
  if (task?.closed && row?.prev_card_id !== task.cardId && row?.card_id !== task.cardId) return { refused: 'task_closed' };
  if (!row && !task) return { rev: null, task: null };
  const now = new Date(), next = randomUUID(), cardId = task?.cardId ?? null;
  let changes: number;
  if (row) {
    ({ changes } = await q.run('UPDATE session_links SET card_id = ?, prev_card_id = ?, rev = ?, updated_at = ? WHERE owner_id = ? AND computer = ? AND session_id = ? AND rev = ?', cardId, row.card_id, next, now.toISOString(), ownerId, computer(), id, row.rev));
  } else {
    if (!session) return { refused: 'not_found' };
    // The name often is the first message: secrets are taken out before it is saved.
    ({ changes } = await q.run('INSERT INTO session_links (owner_id, computer, session_id, source, title, card_id, prev_card_id, rev, updated_at) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?) ON CONFLICT DO NOTHING',
      ownerId, computer(), id, session.source, redactImportText(session.title).text.slice(0, 200), cardId, next, now.toISOString()));
  }
  if (changes !== 1) return { refused: 'link_changed' };
  await q.run('DELETE FROM session_links WHERE owner_id = ? AND card_id IS NULL AND updated_at < ?', ownerId, new Date(now.getTime() - UNDO_MS).toISOString());
  return { rev: next, task };
}

/** The conversations linked to a task, newest link first; null when the task is not the owner's. */
export async function cardSessions(ownerId: string, boardId: string, cardId: string): Promise<LinkedSession[] | null> {
  const card = await cardOf(ownerId, cardId);
  if (!card || card.boardId !== boardId) return null;
  const rows = await q.all<Row>('SELECT * FROM session_links WHERE owner_id = ? AND card_id = ? ORDER BY updated_at DESC, session_id LIMIT ?', ownerId, cardId, MAX_CARD_LINKS);
  const here = rows.filter((r) => r.computer === computer());
  // The coding apps' folders are looked at only when this task has a link made on this computer.
  const seen = here.length ? await sessionPresence(here.map((r) => r.session_id)).catch(() => null) : null;
  return rows.map((r) => {
    const at = seen?.found.get(r.session_id) ?? null;
    const state = r.computer !== computer() ? 'elsewhere' : at ? 'found' : seen?.sources.has(r.source) && !seen.unsure.has(r.session_id) ? 'missing' : 'unknown';
    return { id: r.session_id, source: r.source, title: r.title, state, updatedAt: state === 'found' ? at : null, rev: r.rev };
  });
}

/** Unlinks from the task page: also a conversation of another computer, or one whose history is not found. */
export async function unlinkFromCard(ownerId: string, boardId: string, cardId: string, id: string, rev: string): Promise<{ rev: string } | { refused: LinkRefusal }> {
  const card = await cardOf(ownerId, cardId);
  if (!card || card.boardId !== boardId) return { refused: 'not_found' };
  const next = randomUUID();
  const { changes } = await q.run('UPDATE session_links SET card_id = NULL, prev_card_id = ?, rev = ?, updated_at = ? WHERE owner_id = ? AND card_id = ? AND session_id = ? AND rev = ?', cardId, next, new Date().toISOString(), ownerId, cardId, id, rev);
  return changes === 1 ? { rev: next } : { refused: 'link_changed' };
}
