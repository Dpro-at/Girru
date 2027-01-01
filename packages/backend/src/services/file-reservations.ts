/**
 * TEAM-FILES-01: one agent edits a file at a time. Girru's own edit and write take the file before the first
 * change; until it is released other agents may read it, but their edits are refused with who holds it and why.
 *
 *  - Taking it is one transaction on the file's real path, so only one of two that ask together gets it.
 *  - It is released when the reply, hand-off or task run that took it ends in any way, or by the owner.
 *  - While that work runs the row is renewed. After a crash nothing renews it: it is free after LEASE_MS, and
 *    sooner when the next start closes the interrupted reply.
 *
 * A coding app that edits with its own tools takes the whole folder for its reply (its edits cannot be seen one by
 * one), and works through Girru's tools instead when somebody else is editing in there.
 *
 * It guards Girru's own file tools. Another program, a coding app opened outside Girru or the owner's
 * editor does not ask here; the version checks in edit and write still refuse a change based on an old text.
 */
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { all, lockName, one, q, run, sql, type Step } from '../repositories/sql-steps.js';
import { realish } from '../config/data-root.js';
import { CASE_INSENSITIVE_FS, isInsideIgnoringCase } from '../tools/core/file-sandbox.js';
import type { ToolExecutionContext } from '../tools/types.js';

/** Ends a folder's key, so "everything inside" is one comparison. */
const SEP = path.sep;
export const LEASE_MS = 10 * 60_000;
const RENEW_MS = 2 * 60_000;
export interface Reservation { id: string; path: string; agentId: string; agentName: string | null; sessionId: string; task: string; takenAt: string; expiresAt: string }
interface Row { id: string; path: string; agent_id: string; agent_name: string | null; session_id: string; task: string; taken_at: string; expires_at: string }
const view = (r: Row): Reservation => ({ id: r.id, path: r.path, agentId: r.agent_id, agentName: r.agent_name, sessionId: r.session_id, task: r.task, takenAt: r.taken_at, expiresAt: r.expires_at });
const SELECT = 'SELECT r.id, r.path, r.agent_id, a.name AS agent_name, r.session_id, r.task, r.taken_at, r.expires_at FROM file_reservations r LEFT JOIN agents_config a ON a.id = r.agent_id';

export const fileKey = (p: string): string => { const real = realish(p).normalize('NFC'); return CASE_INSENSITIVE_FS ? real.toLowerCase() : real; };
/** Who holds a file: one agent in one chat (or one task run without a chat). */
const holderOf = (c: ToolExecutionContext) => ({ user: c.accessOwnerId ?? c.userId ?? '', agent: c.agentId ?? '_main', session: c.sessionId ?? c.taskId ?? '' });

/** Takes the file for this agent, or says who has it. */
export async function reserveFile(holder: { user: string; agent: string; session: string; task: string }, file: string, now = Date.now(), folder = false): Promise<{ held: null } | { held: Reservation }> {
  const key = fileKey(file), at = new Date(now).toISOString(), until = new Date(now + LEASE_MS).toISOString();
  return sql().tx(function* (): Step<{ held: null } | { held: Reservation }> {
    yield* lockName('file-reservations');
    const other = (r: Row) => !(r.agent_id === holder.agent && r.session_id === holder.session);
    // A folder somebody holds covers the files in it, and a folder is free only when nobody holds a file in it.
    const above: string[] = [];
    for (let up = path.dirname(key); up !== path.dirname(up); up = path.dirname(up)) above.push(up);
    const outer = above.length ? yield* all<Row>(`${SELECT} WHERE r.expires_at > ? AND r.path_key IN (${above.map(() => '?').join(',')})`, at, ...above) : [];
    const inner = folder ? yield* all<Row>(`${SELECT} WHERE r.expires_at > ? AND SUBSTR(r.path_key, 1, ?) = ?`, at, key.length + 1, key + SEP) : [];
    const first = [...outer, ...inner].find(other);
    if (first) return { held: view(first) };
    // The last condition is the gate: another holder's row that is still good is never replaced.
    const got = yield* run(`INSERT INTO file_reservations (path_key, id, path, user_id, agent_id, session_id, task, taken_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (path_key) DO UPDATE SET id = excluded.id, path = excluded.path, user_id = excluded.user_id, agent_id = excluded.agent_id, session_id = excluded.session_id, task = excluded.task, taken_at = excluded.taken_at, expires_at = excluded.expires_at
      WHERE file_reservations.expires_at <= ? OR (file_reservations.agent_id = excluded.agent_id AND file_reservations.session_id = excluded.session_id)`,
      key, randomUUID(), realish(file), holder.user, holder.agent, holder.session, holder.task.slice(0, 200), at, until, at);
    if (got.changes === 1) return { held: null };
    const r = yield* one<Row>(`${SELECT} WHERE r.path_key = ?`, key);
    if (!r) throw Error('The file could not be reserved; try again');
    return { held: view(r) };
  }, { immediate: true });
}

const renewing = new Map<string, NodeJS.Timeout>();
const holderKey = (session: string, agent: string) => `${session}\n${agent}`;
function keepAlive(session: string, agent: string): void {
  const k = holderKey(session, agent);
  if (renewing.has(k)) return;
  const t = setInterval(() => {
    // The work is over but nobody released it (it can only have failed on the way): the lease runs out by itself.
    void working(session).then((on) => on ? undefined : stopRenewing(session, agent));
    // Only rows that are still there: one the owner released never comes back.
    void q.run('UPDATE file_reservations SET expires_at = ? WHERE session_id = ? AND agent_id = ?', new Date(Date.now() + LEASE_MS).toISOString(), session, agent)
      .then((r) => { if (!r.changes) stopRenewing(session, agent); }, () => undefined);
  }, RENEW_MS);
  t.unref(); renewing.set(k, t);
}
function stopRenewing(session: string, agent?: string): void {
  for (const [k, t] of renewing) if (agent ? k === holderKey(session, agent) : k.startsWith(`${session}\n`)) { clearInterval(t); renewing.delete(k); }
}

/** The work ended (finished, failed or stopped): its files are free. Without an agent: everyone in that chat. */
export async function releaseFiles(session: string, agent?: string): Promise<number> {
  if (!session) return 0;
  stopRenewing(session, agent);
  return (agent ? await q.run('DELETE FROM file_reservations WHERE session_id = ? AND agent_id = ?', session, agent) : await q.run('DELETE FROM file_reservations WHERE session_id = ?', session)).changes;
}
/** The owner releases one by hand. */
export async function releaseReservation(userId: string, id: string): Promise<Reservation | null> {
  const r = await q.one<Row>(`${SELECT} WHERE r.id = ? AND r.user_id = ?`, id, userId);
  return r && (await q.run('DELETE FROM file_reservations WHERE id = ? AND user_id = ?', id, userId)).changes === 1 ? view(r) : null;
}
export async function listReservations(userId: string): Promise<Reservation[]> {
  return (await q.all<Row>(`${SELECT} WHERE r.user_id = ? AND r.expires_at > ? ORDER BY r.taken_at, r.id`, userId, new Date().toISOString())).map(view);
}
/** Who else is editing inside this folder (or holds it), if anybody. */
export async function othersHoldInside(context: ToolExecutionContext, folder: string): Promise<Reservation | null> {
  const h = holderOf(context), root = realish(folder);
  return (await listReservations(h.user)).find((r) => !(r.agentId === h.agent && r.sessionId === h.session) && (isInsideIgnoringCase(root, r.path) || isInsideIgnoringCase(r.path, root))) ?? null;
}
/** Takes whole folders for a coding app that edits with its own tools; null when taken, or who is in the way. */
export async function reserveFolders(context: ToolExecutionContext, folders: readonly string[]): Promise<Reservation | null> {
  const h = holderOf(context), task = await taskName(context);
  for (const f of folders) { const got = await reserveFile({ ...h, task }, f, Date.now(), true); if (got.held) { await freeFolders(context, folders); return got.held; } }
  keepAlive(h.session, h.agent);
  return null;
}
export async function freeFolders(context: ToolExecutionContext, folders: readonly string[]): Promise<void> {
  const h = holderOf(context);
  for (const f of folders) await q.run('DELETE FROM file_reservations WHERE path_key = ? AND session_id = ? AND agent_id = ?', fileKey(f), h.session, h.agent).catch(() => undefined);
}

/** What this work is called, for the one who is refused: the chat's title. */
async function taskName(c: ToolExecutionContext): Promise<string> {
  if (!c.sessionId) return '';
  const background = tasks.get(c.sessionId);
  if (background !== undefined) return background;
  return (await q.one<{ title: string | null }>('SELECT title FROM chat_sessions WHERE id = ?', c.sessionId).catch(() => undefined))?.title ?? '';
}
/** Work that goes on after this call and releases the file at its end (the chat's reply runs here). */
async function workRuns(c: ToolExecutionContext): Promise<boolean> {
  return !!c.sessionId && working(c.sessionId);
}
/** Background task runs that work now (their session id and what they are called). */
const tasks = new Map<string, string>();
export const taskWorkStarts = (session: string, title: string): void => { tasks.set(session, title); };
export async function taskWorkEnds(session: string): Promise<void> { tasks.delete(session); await releaseFiles(session); }
async function working(session: string): Promise<boolean> {
  return tasks.has(session) || !!(await import('./chat-runs.js')).chatRuns.activeFor(session);
}

export const heldText = (held: Reservation): string => `${held.agentName ?? 'Another agent'} is editing ${path.basename(held.path)} now${held.task ? ` for "${held.task}"` : ''}. You can read it, but not change it until that work ends. Go on with other files and try again later, or tell the owner (they can release it under Files in use).`;
export class FileHeldError extends Error {
  constructor(public readonly held: Reservation) {
    super(heldText(held));
    this.name = 'FileHeldError';
  }
}
/** Takes the file, makes the change, and keeps the file for the rest of the work that runs. */
export async function withReservedFile<T>(context: ToolExecutionContext, file: string, change: () => T): Promise<T> {
  const h = holderOf(context), got = await reserveFile({ ...h, task: await taskName(context) }, file);
  if (got.held) throw new FileHeldError(got.held);
  const stays = await workRuns(context);
  if (stays) keepAlive(h.session, h.agent);
  // Nothing would release it later (an approved call after the reply ended): only for this change.
  try { return change(); } finally { if (!stays) await q.run('DELETE FROM file_reservations WHERE path_key = ? AND session_id = ? AND agent_id = ?', fileKey(file), h.session, h.agent).catch(() => undefined); }
}

/* ---- The version an agent read, so a whole-file write never replaces a text it did not see. ---- */
const MAX_SEEN = 5000;
const seen = new Map<string, string>();
const seenKey = (c: ToolExecutionContext, file: string) => { const h = holderOf(c); return `${h.session}\n${h.agent}\n${fileKey(file)}`; };
const versionOf = (file: string): string | null => { try { return createHash('sha256').update(fs.readFileSync(file)).digest('hex'); } catch { return null; } };
/** Remembers the text this agent just read or wrote. */
export function noteVersion(context: ToolExecutionContext | undefined, file: string, text: string): void {
  if (!context) return;
  const k = seenKey(context, file);
  seen.delete(k); seen.set(k, createHash('sha256').update(text).digest('hex'));
  if (seen.size > MAX_SEEN) seen.delete(seen.keys().next().value!);
}
/** Why a whole-file write may not replace this file; null for a new file or one unchanged since it was read. */
export function staleWrite(context: ToolExecutionContext, file: string): string | null {
  if (!fs.existsSync(file)) return null;
  const had = seen.get(seenKey(context, file));
  if (!had) return 'This file already exists. Read it first, then write it again so nothing is lost.';
  return had === versionOf(file) ? null : 'The file changed since you read it. Read it again and base your text on the new one.';
}
