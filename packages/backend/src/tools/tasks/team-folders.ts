/**
 * TEAM-FILES-01: the main agent gives other agents folders to work in, sees what they have and takes it back.
 *
 *  - give: one or several agents and folders in one call, all of it or nothing. Folders inside the chat's project are
 *    given at once; when any of them lies outside, the whole call is one request to the owner (registry.ts).
 *  - Every folder ends with the work it was given for: this chat's, or the board card named in `card`.
 *  - take: one of them, all of one agent, or everything it gave. What the owner gave stays (the owner takes it away).
 *
 * Only the primary agent in the owner's own chat has it (team-admin-authority.ts).
 */
import path from 'node:path';
import type { Tool, ToolExecutionContext, ToolResult } from '../types.js';
import { all, one, q, sql } from '../../repositories/sql-steps.js';
import { realish } from '../../config/data-root.js';
import { isInside } from '../core/file-sandbox.js';
import { addedFolderOf } from '../core/added-folders.js';
import { ownerCommandActor } from './team-admin-authority.js';
import { AgentPathError, checkedFolder, giveAgentPaths, listAgentPaths, takeAgentPath, takeBackGiven, type PathAccess } from '../../services/agent-paths.js';
import { listReservations } from '../../services/file-reservations.js';
import { logAudit } from '../../services/audit-logger.js';

const MAX_AGENTS = 20, MAX_FOLDERS = 20;
const answer = (data: unknown): ToolResult => ({ content: [{ type: 'text', text: JSON.stringify(data) }] });
const refuse = (text: string, code: string): ToolResult => ({ content: [{ type: 'text', text }], error: code });

export interface FolderAsk { agents: string[]; path: string; access: PathAccess }
/** The list of a give call in one shape, or why it is not valid. */
export function folderAsks(params: unknown): FolderAsk[] | string {
  const list = params && typeof params === 'object' ? (params as Record<string, unknown>).folders : undefined;
  if (!Array.isArray(list) || !list.length || list.length > MAX_FOLDERS) return `Give folders: a list of 1 to ${MAX_FOLDERS}, each {agents, path, access}.`;
  const out: FolderAsk[] = [];
  for (const x of list) {
    const r = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
    if (!Array.isArray(r.agents) || !r.agents.length || r.agents.length > MAX_AGENTS || r.agents.some((a) => typeof a !== 'string' || !a || a.length > 128)) return 'Each folder needs agents: a list of agent ids from team_list.';
    if (typeof r.path !== 'string' || !path.isAbsolute(r.path)) return 'Each folder needs its full path.';
    if (r.access !== 'read' && r.access !== 'edit') return 'Each folder needs access: "read" or "edit" (read and edit).';
    out.push({ agents: [...new Set(r.agents as string[])], path: r.path, access: r.access });
  }
  return out;
}

/** True unless every folder lies in the chat's project (or, to edit, in a project folder that allows writing). */
export async function givesOutside(params: unknown, c: ToolExecutionContext): Promise<boolean> {
  const list = folderAsks(params);
  // Not valid: the tool says so itself; nothing is given and the owner is not asked.
  if (typeof list === 'string') return false;
  for (const x of list) {
    const want = realish(x.path);
    if (c.fileReadRoot && isInside(realish(c.fileReadRoot), want)) continue;
    const added = await addedFolderOf(c, x.path).catch(() => null);
    if (!added || (x.access === 'edit' && !added.write)) return true;
  }
  return false;
}

/** Why a give call cannot run at all, checked before the owner sees a request. */
async function problem(params: Record<string, unknown>, c: ToolExecutionContext): Promise<ToolResult | null> {
  const list = folderAsks(params);
  if (typeof list === 'string') return refuse(list, 'invalid_input');
  for (const x of list) {
    try { checkedFolder(x.path); } catch (e) { if (e instanceof AgentPathError) return refuse(`${e.message} Nothing was given.`, e.code); throw e; }
  }
  const ids = [...new Set(list.flatMap((x) => x.agents))];
  const rows = await sql().read(all<{ id: string; is_primary: number }>(`SELECT id, is_primary FROM agents_config WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids));
  const missing = ids.find((id) => !rows.some((r) => r.id === id));
  if (missing) return refuse(`There is no agent "${missing.slice(0, 80)}". Nothing was given.`, 'not_found');
  if (rows.some((r) => Number(r.is_primary) === 1)) return refuse('The main agent needs no folder: it already works in the whole home folder. Nothing was given.', 'not_allowed_target');
  if (params.card !== undefined && !await cardOf(params.card, c)) return refuse('There is no open board card with that id. Nothing was given.', 'not_found');
  return null;
}
async function cardOf(card: unknown, c: ToolExecutionContext) {
  if (typeof card !== 'string' || !card || card.length > 128) return undefined;
  return sql().read(one<{ id: string; title: string }>('SELECT c.id, c.title FROM board_cards c JOIN boards b ON b.id = c.board_id WHERE c.id = ? AND c.archived = 0 AND b.owner_id = ?', card, c.userId!));
}

export const teamFoldersTool: Tool = {
  name: 'team_folders',
  description: 'Main agent only. Decide in which folders other agents may work, for the current work only. action give: folders [{agents:[ids], path: full folder path, access: "read" or "edit"}], one or several agents and folders in one call (all or nothing); optional card: a board card id, then it lasts until that card is done, otherwise until this chat\'s work ends; optional task: a few words on what it is for. Inside this chat\'s project it works at once; for a folder outside it the owner gets one request for the whole call. action list: what every agent has, and which files are being edited now. action take: id (from list), or agent (all you gave that agent), or all: true. Keys, .env files, Girru\'s own data and system folders can never be given. Give the smallest folder that is enough, before you hand over the work.',
  input_schema: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: ['give', 'list', 'take'] },
      folders: { type: 'array', items: { type: 'object', properties: { agents: { type: 'array', items: { type: 'string' } }, path: { type: 'string' }, access: { type: 'string', enum: ['read', 'edit'] } }, required: ['agents', 'path', 'access'] }, description: 'give: agents, folder and access' },
      task: { type: 'string', description: 'give: what it is for, in a few words (the owner sees it)' },
      card: { type: 'string', description: 'give: a board card id; the folders stay until that card is done' },
      id: { type: 'string', description: 'take: one entry from list' },
      agent: { type: 'string', description: 'take: everything you gave this agent' },
      all: { type: 'boolean', description: 'take: everything you gave' },
    },
    required: ['action'],
  },
  async beforeApproval(params, context) { return params.action === 'give' ? problem(params, context) : null; },
  async execute(params, context): Promise<ToolResult> {
    try { await ownerCommandActor(context, 'team_folders'); } catch { return refuse('Only the main agent in the owner\'s own chat can do this.', 'team_admin_forbidden'); }
    const c = context!, owner = c.userId!;
    const note = (action: string, metadata: Record<string, unknown>) => logAudit({ event_type: 'authz.permission.change', event_category: 'authorization', severity: 'info', user_id: owner, resource_type: 'agent_paths', resource_id: owner, action, success: true, metadata: { ...metadata, via: 'main_agent', agentId: c.agentId, sessionId: c.sessionId } });
    if (params.action === 'list') {
      const names = new Map((await q.all<{ id: string; name: string }>('SELECT id, name FROM agents_config')).map((a) => [a.id, a.name]));
      return answer({
        folders: (await listAgentPaths(owner)).map((p) => ({ id: p.id, agent: p.agentId, name: names.get(p.agentId), path: p.path, access: p.access, until: p.cardId || p.sessionId ? p.task || 'this work ends' : 'the owner takes it away', givenBy: p.givenByAgent ? 'main agent' : 'owner' })),
        filesInUse: (await listReservations(owner)).map((r) => ({ path: r.path, agent: r.agentId, name: r.agentName, task: r.task, since: r.takenAt })),
      });
    }
    if (params.action === 'take') {
      const mine = (await listAgentPaths(owner)).filter((p) => p.givenByAgent);
      if (params.all === true) { const n = await takeBackGiven(owner); note('agent_paths.take_all', { count: n }); return answer({ takenBack: n }); }
      const gone = mine.filter((p) => typeof params.id === 'string' ? p.id === params.id : typeof params.agent === 'string' && p.agentId === params.agent);
      if (!gone.length) return refuse('Nothing you gave matches. Folders the owner gave are taken away by the owner.', 'not_found');
      for (const p of gone) await takeAgentPath(owner, p.id);
      note('agent_paths.take', { agents: [...new Set(gone.map((p) => p.agentId))], paths: gone.map((p) => p.path) });
      return answer({ takenBack: gone.length });
    }
    if (params.action !== 'give') return refuse('action must be give, list or take.', 'invalid_input');
    const wrong = await problem(params, c);
    if (wrong) return wrong;
    const card = params.card === undefined ? undefined : await cardOf(params.card, c);
    const chat = await q.one<{ title: string | null }>('SELECT title FROM chat_sessions WHERE id = ?', c.sessionId!);
    const task = (typeof params.task === 'string' && params.task.trim() ? params.task.trim() : card?.title ?? chat?.title ?? '').slice(0, 200);
    try {
      const given = await giveAgentPaths(owner, (folderAsks(params) as FolderAsk[]).flatMap((x) => x.agents.map((agentId) => ({ agentId, path: x.path, access: x.access, sessionId: c.sessionId!, cardId: card?.id ?? null, task, givenByAgent: c.agentId! }))));
      note('agent_paths.give', { given: given.map((p) => ({ agent: p.agentId, path: p.path, access: p.access })), task });
      return answer({ given: given.map((p) => ({ id: p.id, agent: p.agentId, path: p.path, access: p.access })), until: card ? `the card "${card.title}" is done` : 'this chat\'s work ends' });
    } catch (e) {
      if (e instanceof AgentPathError) return refuse(`${e.message} Nothing was given.`, e.code);
      throw e;
    }
  },
};
