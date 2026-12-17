/**
 * R40 (board RulesHome 5, Mohamed approved 2026-12-17): What Mind can reach. One owner choice:
 *  - 'projects' — as before: only the chat's project folder and the folders added to the project.
 *  - 'read'     — Mind (the primary agent, in the owner's own chat) may open and read any folder in the owner's home
 *                 folder. Changing a file outside a project always asks the owner first (Approvals; no mode lifts it).
 *  - 'change'   — Mind may also change files anywhere in the home folder, under the chat mode's normal rules
 *                 (asks unless Accept edits / Auto). Deleting is not offered by these tools: it always asks.
 * Never, whatever the choice: key and password folders (.ssh, .gnupg, …), the app-config folders (Library, .config,
 * AppData: the Keychain lives there), Girru's own data, files the sandbox refuses (.env, keys, databases), and
 * anything outside this user's home (other people's folders, system folders). Other agents keep their projects.
 * Only Girru's own file tools (read, write, edit) use it; coding apps keep their working folder.
 * A new install starts with 'read' (recommended); an install that already has chats keeps 'projects' until the
 * owner changes it.
 */
import os from 'node:os';
import path from 'node:path';
import { q } from '../../repositories/sql-steps.js';
import { getPref, setPref } from '../../repositories/user-prefs.js';
import { homeReadRefusal } from '../folder-guard.js';
import { canonicalPath as realPath } from './file-sandbox.js';
import type { ToolExecutionContext } from '../types.js';

export const MIND_REACH_PREF = 'mind-reach';
export type MindReach = 'projects' | 'read' | 'change';
export const MIND_REACH_LEVELS: readonly MindReach[] = ['projects', 'read', 'change'];
const valid = (v: unknown): v is MindReach => typeof v === 'string' && (MIND_REACH_LEVELS as readonly string[]).includes(v);

/** The owner's choice; the first read settles the default once (a fresh install: read; one with chats: projects). */
export async function mindReach(ownerId: string): Promise<MindReach> {
  const v = await getPref(ownerId, MIND_REACH_PREF).catch(() => undefined);
  if (valid(v)) return v;
  const used = await q.one('SELECT 1 AS x FROM chat_sessions WHERE user_id = ? LIMIT 1', ownerId).catch(() => ({ x: 1 }));
  const start: MindReach = used ? 'projects' : 'read';
  await setPref(ownerId, MIND_REACH_PREF, start).catch(() => undefined);
  return start;
}
export async function setMindReach(ownerId: string, level: unknown): Promise<MindReach> {
  if (!valid(level)) throw new Error('Choose projects, read or change');
  await setPref(ownerId, MIND_REACH_PREF, level);
  return level;
}

/** Mind = the primary agent, working in the active owner's own chat turn (not a channel, hand-off, task or sub-agent). */
async function mindTurn(context: ToolExecutionContext | undefined): Promise<string | null> {
  if (!context?.userId || !context.agentId || context.toolPolicy || context.delegatedFrom?.length || context.taskId || context.chatPlan !== true) return null;
  const user = await q.one<{ role: string; status: string }>('SELECT role, status FROM users WHERE id = ?', context.userId).catch(() => null);
  if (user?.role !== 'owner' || user.status !== 'active') return null;
  const agent = await q.one<{ is_primary: number }>('SELECT is_primary FROM agents_config WHERE id = ?', context.agentId).catch(() => null);
  return agent && Number(agent.is_primary) === 1 ? context.userId : null;
}

/** The root (the real home folder) when Mind may read `p` there under the owner's choice; null otherwise. */
export async function mindReadRoot(context: ToolExecutionContext | undefined, p: unknown): Promise<string | null> {
  if (typeof p !== 'string' || !path.isAbsolute(p)) return null;
  const owner = await mindTurn(context);
  if (!owner || (await mindReach(owner)) === 'projects') return null;
  return homeReadRefusal(p) ? null : realPath(os.homedir());
}

/**
 * A write or edit of `p` outside the chat's project and added folders: 'ask' (read: the owner allows each one),
 * 'mode' (change: the chat mode's rules), or null when Mind may not change it at all.
 */
export async function mindWriteLevel(context: ToolExecutionContext | undefined, p: unknown): Promise<'ask' | 'mode' | null> {
  if (typeof p !== 'string' || !path.isAbsolute(p)) return null;
  const owner = await mindTurn(context);
  if (!owner) return null;
  const level = await mindReach(owner);
  if (level === 'projects' || homeReadRefusal(p)) return null;
  // Inside the project folder or an added folder the usual rules apply (not this one).
  for (const r of [context?.fileReadRoot, ...(context?.extraReadRoots ?? [])]) if (r) { const x = path.relative(realPath(r), p); if (!x.startsWith('..') && !path.isAbsolute(x)) return null; }
  return level === 'read' ? 'ask' : 'mode';
}
