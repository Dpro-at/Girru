/**
 * TEAM-FILES-01: the folders an agent may work in besides its chat's project.
 *
 *  - The primary agent does not use this list: it works everywhere in the owner's home folder (mind-reach.ts).
 *  - Any other agent has its chat's project, plus the folders listed here, to read or to read and edit.
 *  - A folder the owner gave stays until taken away. One the main agent gave belongs to a chat's work or a board
 *    task and ends with it (and after a while in any case).
 *
 * The list is read from the database on every call, so taking a folder away counts from the next step. Every path is
 * compared after links are followed. What is closed to everyone stays closed here too: folder-guard.ts refuses the
 * folder, file-sandbox.ts refuses the file.
 */
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { all, one, q, run, sql, type Step } from '../repositories/sql-steps.js';
import { denyReason, isInside, realPath } from '../tools/core/file-sandbox.js';
import { NEVER_WRITE_PARTS, folderAskRefusal } from '../tools/folder-guard.js';
import { realish } from '../config/data-root.js';
import type { ToolExecutionContext } from '../tools/types.js';
import { overlapsRunningApp } from '../config/backend-root.js';
import { withOrigins } from './chat-lineage.js';
import { mayBeFriendTask } from './person-task-chat.js';

export type PathAccess = 'read' | 'edit';
export interface AgentPath { id: string; agentId: string; path: string; access: PathAccess; sessionId: string | null; cardId: string | null; task: string; givenByAgent: string | null; createdAt: string; expiresAt: string | null }
interface Row { id: string; agent_id: string; path: string; access: PathAccess; session_id: string | null; card_id: string | null; task: string; given_by_agent: string | null; created_at: string; expires_at: string | null }
const view = (r: Row): AgentPath => ({ id: r.id, agentId: r.agent_id, path: r.path, access: r.access, sessionId: r.session_id, cardId: r.card_id, task: r.task, givenByAgent: r.given_by_agent, createdAt: r.created_at, expiresAt: r.expires_at });

/** A folder given for a chat's work ends with it; this is only the safety net. */
export const CHAT_PATH_MS = 24 * 3600_000;
export const CARD_PATH_MS = 14 * 24 * 3600_000;
export const MAX_PATHS_PER_AGENT = 100;

export class AgentPathError extends Error {
  constructor(public readonly code: string, message: string) { super(message); this.name = 'AgentPathError'; }
}

/** The real folder behind what was asked for, or why it can never be given. */
export function checkedFolder(input: unknown): string {
  if (typeof input !== 'string' || !input.trim() || input.length > 4096 || /[\u0000-\u001f\u007f]/.test(input) || !path.isAbsolute(input)) throw new AgentPathError('invalid_path', 'Give the full path of a folder.');
  let real: string;
  try { real = realPath(input); } catch { throw new AgentPathError('not_found', `The folder ${input} does not exist.`); }
  if (!fs.statSync(real).isDirectory()) throw new AgentPathError('not_a_folder', `${input} is not a folder.`);
  const why = folderAskRefusal(path.resolve(input)) ?? folderAskRefusal(real) ?? denyReason(real.slice(path.parse(real).root.length), real);
  if (why) throw new AgentPathError('closed_folder', `${input} cannot be given to an agent: ${why}.`);
  return real;
}

/** Live rows only: not past their time, and a board task's folder only while that task is open. */
const LIVE = `(p.expires_at IS NULL OR p.expires_at > ?) AND (p.card_id IS NULL OR EXISTS (
  SELECT 1 FROM board_cards c JOIN board_columns k ON k.id = c.column_id WHERE c.id = p.card_id AND c.archived = 0 AND LOWER(k.name) <> 'done'
    AND k.position < (SELECT MAX(z.position) FROM board_columns z WHERE z.board_id = k.board_id)))`;

/** Everything given in this owner's name, or to one agent. */
export async function listAgentPaths(userId: string, agentId?: string): Promise<AgentPath[]> {
  const now = new Date().toISOString();
  const rows = agentId
    ? await q.all<Row>(`SELECT p.* FROM agent_paths p WHERE p.user_id = ? AND p.agent_id = ? AND ${LIVE} ORDER BY p.created_at, p.id`, userId, agentId, now)
    : await q.all<Row>(`SELECT p.* FROM agent_paths p WHERE p.user_id = ? AND ${LIVE} ORDER BY p.created_at, p.id`, userId, now);
  return rows.map(view);
}

export interface GiveInput { agentId: string; path: string; access: PathAccess; sessionId?: string | null; cardId?: string | null; task?: string; givenByAgent?: string | null }
/** Saves all of them or none. The same agent, folder and piece of work again only changes the access. */
export async function giveAgentPaths(userId: string, items: GiveInput[], now = Date.now()): Promise<AgentPath[]> {
  const ready = items.map((x) => ({ ...x, real: checkedFolder(x.path) }));
  const own = ready.find((x) => x.access === 'edit' && overlapsRunningApp(x.real));
  if (own) throw new AgentPathError('closed_folder', `${own.path} holds the running Girru program; it can be given for reading only.`);
  const at = new Date(now).toISOString();
  const ids = await sql().tx(function* (): Step<string[]> {
    const out: string[] = [];
    for (const [i, x] of ready.entries()) {
      const s = x.cardId ? null : x.sessionId ?? null, c = x.cardId ?? null;
      const until = c ? new Date(now + CARD_PATH_MS).toISOString() : s ? new Date(now + CHAT_PATH_MS).toISOString() : null;
      const same = yield* one<{ id: string }>("SELECT id FROM agent_paths WHERE user_id = ? AND agent_id = ? AND path = ? AND COALESCE(session_id, '') = ? AND COALESCE(card_id, '') = ?", userId, x.agentId, x.real, s ?? '', c ?? '');
      if (same) { yield* run('UPDATE agent_paths SET access = ?, task = ?, given_by_agent = ?, expires_at = ? WHERE id = ?', x.access, (x.task ?? '').slice(0, 200), x.givenByAgent ?? null, until, same.id); out.push(same.id); continue; }
      const n = yield* one<{ n: number }>('SELECT COUNT(*) AS n FROM agent_paths WHERE user_id = ? AND agent_id = ? AND (expires_at IS NULL OR expires_at > ?)', userId, x.agentId, at);
      if (Number(n?.n) >= MAX_PATHS_PER_AGENT) throw new AgentPathError('too_many', `One agent can have at most ${MAX_PATHS_PER_AGENT} folders.`);
      const id = randomUUID();
      yield* run('INSERT INTO agent_paths (id, user_id, agent_id, path, access, session_id, card_id, task, given_by_agent, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        id, userId, x.agentId, x.real, x.access, s, c, (x.task ?? '').slice(0, 200), x.givenByAgent ?? null, new Date(now + i).toISOString(), until); // i: one call keeps its order in every list
      out.push(id);
    }
    return out;
  });
  const rows = await q.all<Row>(`SELECT * FROM agent_paths WHERE id IN (${ids.map(() => '?').join(',')}) ORDER BY created_at, id`, ...ids);
  return rows.map(view);
}

export async function setAgentPathAccess(userId: string, agentId: string, id: string, access: PathAccess): Promise<boolean> {
  const row = access === 'edit' ? await q.one<{ path: string }>('SELECT path FROM agent_paths WHERE id = ? AND user_id = ?', id, userId) : undefined;
  if (row && overlapsRunningApp(row.path)) throw new AgentPathError('closed_folder', `${row.path} holds the running Girru program; it can be given for reading only.`);
  return (await q.run('UPDATE agent_paths SET access = ? WHERE id = ? AND agent_id = ? AND user_id = ?', access, id, agentId, userId)).changes === 1;
}
export async function takeAgentPath(userId: string, id: string, agentId?: string): Promise<boolean> {
  return (agentId ? await q.run('DELETE FROM agent_paths WHERE id = ? AND user_id = ? AND agent_id = ?', id, userId, agentId) : await q.run('DELETE FROM agent_paths WHERE id = ? AND user_id = ?', id, userId)).changes === 1;
}
/** "Take all back": every folder the main agent gave; the ones the owner gave stay. */
export async function takeBackGiven(userId: string): Promise<number> {
  return (await q.run('DELETE FROM agent_paths WHERE user_id = ? AND given_by_agent IS NOT NULL', userId)).changes;
}
/** The chat's work is over: what was given for it ends. Rows past their time, and of a finished board task, go too. */
export async function endChatPaths(sessionId: string): Promise<number> {
  return (await q.run(`DELETE FROM agent_paths WHERE session_id = ? OR id IN (SELECT p.id FROM agent_paths p WHERE NOT (${LIVE}))`, sessionId, new Date().toISOString())).changes;
}

/** The folders that count for this run now: never in a channel turn, and only for an active owner's agent. */
export async function runPaths(context: ToolExecutionContext | undefined): Promise<AgentPath[]> {
  const user = context?.accessOwnerId ?? context?.userId, agent = context?.agentId;
  if (!context || !user || !agent || context.toolPolicy) return [];
  // A chat this work was started from counts too: the main agent gave the folder there.
  const chats = context.sessionId ? (await withOrigins(user, context.sessionId).catch(() => [context.sessionId!])).slice(0, 20) : [''];
  const friends = await mayBeFriendTask(user, context.sessionId);
  return sql().read((function* (): Step<AgentPath[]> {
    const who = yield* one<{ role: string; status: string }>('SELECT role, status FROM users WHERE id = ?', user);
    if (who?.role !== 'owner' || who.status !== 'active') return [];
    const marks = chats.map(() => '?').join(',');
    // A friend's task has only what was given for that very work.
    const always = friends ? '1 = 0' : '(p.session_id IS NULL AND p.card_id IS NULL)';
    const rows = yield* all<Row>(`SELECT p.* FROM agent_paths p WHERE p.user_id = ? AND p.agent_id = ? AND ${LIVE}
      AND (${always} OR p.session_id IN (${marks})
        OR p.card_id IN (SELECT card_id FROM board_card_chats WHERE conversation_id IN (${marks}) UNION SELECT id FROM board_cards WHERE conversation_id IN (${marks})))`,
      user, agent, new Date().toISOString(), ...chats, ...chats, ...chats);
    return rows.map(view);
  })());
}

/** .git, key folders and the like, anywhere in the path: no agent writes there. */
export function neverWritten(rel: string): boolean {
  const parts = rel.split(/[\\/]+/);
  return parts.some((x, i) => NEVER_WRITE_PARTS.has(x) || NEVER_WRITE_PARTS.has(`${x}/${parts[i + 1] ?? ''}`));
}

/** The given folder that holds `target` (an absolute path, links followed), the widest access winning; null when none does. */
export async function givenFolder(context: ToolExecutionContext | undefined, target: unknown, need: PathAccess): Promise<string | null> {
  if (typeof target !== 'string' || !path.isAbsolute(target) || target.includes('\0')) return null;
  const rows = await runPaths(context);
  if (!rows.length) return null;
  const want = realish(target);
  for (const r of rows) {
    if (need === 'edit' && r.access !== 'edit') continue;
    let root: string;
    // A folder moved or replaced by a link since it was given no longer counts.
    try { root = realPath(r.path); } catch { continue; }
    if (root !== r.path || folderAskRefusal(root)) continue;
    if (!isInside(root, want)) continue;
    // Never the repository's own machinery or key folders, and never the running Girru program's folder.
    if (need === 'edit' && (neverWritten(path.relative(root, want)) || overlapsRunningApp(root))) continue;
    return root;
  }
  return null;
}

/** What the folders given to this run allow at most (which file tools it is offered). */
export async function givenAccess(context: ToolExecutionContext): Promise<PathAccess | null> {
  const rows = await runPaths(context).catch(() => []);
  return rows.some((r) => r.access === 'edit') ? 'edit' : rows.length ? 'read' : null;
}
