/**
 * CHAT-FOLDER-ASK-01 (CH15, Mohamed 2026-12-03): an agent asks to add a folder outside the chat's folder to the
 * chat's project; nothing is added until the owner allows it (always asks, Auto mode too — D4). The guard refuses
 * the disk, the home folder, system, key and Girru data folders before the owner sees anything. After a Deny the
 * same folder is not asked again in the same chat (D3). chat_folders reads the chat's folders.
 */
import type { Tool, ToolResult, ToolExecutionContext } from './types.js';
import { findConversation, findProject, patchProject, checkFolder, ProjectInputError } from '../repositories/chat-conversations.js';
import { folderAskRefusal } from './folder-guard.js';
import { overlapsRunningApp } from '../config/backend-root.js';
import { all, sql } from '../repositories/sql-steps.js';

const text = (t: string, error?: string): ToolResult => ({ content: [{ type: 'text', text: t }], ...(error ? { error } : {}) });
const MAX_REASON = 300;

type Place = { userId: string; projectId: string; main: string | null; folders: { path: string; write: boolean }[] };
async function placeOf(context: ToolExecutionContext): Promise<Place | string> {
  if (context.toolPolicy || !context.userId || !context.sessionId) return 'only in the owner’s own chats';
  const chat = await findConversation(context.userId, context.sessionId);
  if (!chat?.projectId) return 'this chat has no project; ask the owner to choose one first';
  const project = await findProject(context.userId, chat.projectId);
  if (!project) return 'this chat’s project was not found';
  return { userId: context.userId, projectId: project.id, main: project.folder, folders: project.folders };
}
function readAsk(params: Record<string, unknown>): { path: string; write: boolean; reason: string } | string {
  if (typeof params.path !== 'string' || !params.path.trim() || params.path.length > 4096 || params.path.includes('\0')) return 'give the folder’s full path';
  if (params.access !== 'read' && params.access !== 'write') return 'access must be read or write';
  if (typeof params.reason !== 'string' || !params.reason.trim()) return 'say in one sentence why you need it';
  return { path: params.path, write: params.access === 'write', reason: params.reason.trim().slice(0, MAX_REASON) };
}
/** The checked real path, or why it cannot be asked for. */
function checked(raw: string, write = false): string | { refused: string } {
  let p: string;
  try { p = checkFolder(raw); } catch (e) { return { refused: e instanceof ProjectInputError ? e.message : 'that folder cannot be used' }; }
  const no = folderAskRefusal(p) ?? (write && overlapsRunningApp(p) ? 'that folder is where Girru itself runs from, so it can only be read' : null);
  return no ? { refused: no } : p;
}
async function deniedHere(sessionId: string, realPath: string): Promise<boolean> {
  const rows = await sql().read(all<{ params_preview: string | null }>(`SELECT params_preview FROM tool_approvals WHERE tool_name = 'chat_add_folder' AND status = 'denied' AND session_id = ?`, sessionId));
  return rows.some(r => { try { const v = JSON.parse(r.params_preview ?? '{}'); return typeof v.path === 'string' && (v.path === realPath || (() => { try { return checkFolder(v.path) === realPath; } catch { return false; } })()); } catch { return false; } });
}

export const chatAddFolderTool: Tool = {
  name: 'chat_add_folder',
  description: 'Ask the owner to add a folder outside this chat’s folder to the chat’s project, so you can read it (access "read") or also change files and run commands there (access "write"). Give the full path and one plain sentence on why you need it. Nothing is added until the owner allows it; ask only for what you need (prefer "read"). The disk, the home folder, system folders, key or password folders and Girru’s data are always refused. After the owner says no, do not ask for the same folder again in this chat. Never work around this with cd … && chains or copies of the files; for writing in a folder added read only, ask again with access "write".',
  input_schema: { type: 'object', properties: {
    path: { type: 'string', description: 'Full path of the folder.' },
    access: { type: 'string', enum: ['read', 'write'], description: 'read, or write (read and change files).' },
    reason: { type: 'string', description: 'One plain sentence: why you need this folder.' },
  }, required: ['path', 'access', 'reason'] },
  async beforeApproval(params, context) {
    const ask = readAsk(params); if (typeof ask === 'string') return text(`Folder not asked for: ${ask}.`, ask);
    const place = await placeOf(context); if (typeof place === 'string') return text(`Folder not asked for: ${place}.`, place);
    const p = checked(ask.path, ask.write); if (typeof p !== 'string') return text(`Folder not asked for: ${p.refused}. Do not ask for it again.`, p.refused);
    // The owner sees exactly the folder that will be added: a link or a short form is refused, never shown as something else.
    if (p !== ask.path) return text(`Folder not asked for: ask with its real full path: ${p}`, 'not the real path');
    if (p === place.main) return text('That is already this chat’s main folder; you can use it.');
    const have = place.folders.find(f => f.path === p);
    if (have && (have.write || !ask.write)) return text(`That folder is already added (${have.write ? 'read and write' : 'read only'}).`);
    if (await deniedHere(context.sessionId!, p)) return text('The owner already said no to this folder in this chat. Do not ask again; go on without it or ask the owner in words.', 'denied before');
    return null;
  },
  async execute(params, context) {
    const ask = readAsk(params); if (typeof ask === 'string') return text(`Folder not added: ${ask}.`, ask);
    const place = context ? await placeOf(context) : 'no chat'; if (typeof place === 'string') return text(`Folder not added: ${place}.`, place);
    const p = checked(ask.path, ask.write); if (typeof p !== 'string') return text(`Folder not added: ${p.refused}.`, p.refused);
    if (p !== ask.path) return text('Folder not added: the folder changed since the owner allowed it (it now points somewhere else).', 'changed');
    const folders = [...place.folders.filter(f => f.path !== p), { path: p, write: ask.write, ...(context?.agentId ? { addedBy: context.agentId } : {}) }];
    try { await patchProject(place.userId, place.projectId, { folders }); }
    catch (e) { return text(`Folder not added: ${e instanceof ProjectInputError ? e.message : 'the project could not be changed'}.`, 'not added'); }
    // Readable from the next step of this reply (writing reads the project fresh each time).
    if (context && !context.extraReadRoots?.includes(p)) { if (context.extraReadRoots) context.extraReadRoots.push(p); else context.extraReadRoots = [p]; }
    return { content: [{ type: 'text', text: `Added ${p} to this chat’s project (${ask.write ? 'read and write' : 'read only'}). It is usable from the next step.` }], data: { success: true, path: p, write: ask.write } } as ToolResult;
  },
};

export const chatFoldersTool: Tool = {
  name: 'chat_folders',
  description: 'List this chat’s folders (read only): the main folder and the project’s added folders, each with read only or read and write.',
  input_schema: { type: 'object', properties: {}, required: [] },
  async execute(_params, context) {
    const place = context ? await placeOf(context) : 'no chat'; if (typeof place === 'string') return text(`Folders: ${place}.`, place);
    const rows = [...(place.main ? [{ path: place.main, access: 'main folder' }] : []), ...place.folders.map(f => ({ path: f.path, access: f.write ? 'read and write' : 'read only' }))];
    return { content: [{ type: 'text', text: rows.length ? rows.map(r => `- ${r.path} · ${r.access}`).join('\n') : 'This chat has no folder yet.' }], data: { success: true, folders: rows } } as ToolResult;
  },
};
