/**
 * CHAT-FOLDER-ASK-01: the project's added folders that allow writing, read fresh from the project (so a folder the
 * owner just allowed works at the next step). Only in the owner's own project chat; every folder is checked again with
 * the folder guard, and the target must be inside it (links followed). Read-only folders never come back from here.
 */
import path from 'node:path';
import { findConversation, findProject } from '../../repositories/chat-conversations.js';
import { canonicalPath, isInside, realPath } from './file-sandbox.js';
import { folderAskRefusal, NEVER_WRITE_PARTS } from '../folder-guard.js';
import type { ToolExecutionContext } from '../types.js';
import { overlapsRunningApp } from '../../config/backend-root.js';

/** The added folder that holds `target` (an absolute path) and whether it allows writing, or null. */
export async function addedFolderOf(context: ToolExecutionContext | undefined, target: unknown): Promise<{ root: string; write: boolean; readOnly: boolean } | null> {
  if (!context?.userId || !context.sessionId || context.toolPolicy || context.delegatedFrom?.length || context.taskId) return null;
  if (typeof target !== 'string' || !path.isAbsolute(target) || target.includes('\0')) return null;
  const chat = await findConversation(context.userId, context.sessionId).catch(() => undefined);
  const project = chat?.projectId ? await findProject(context.userId, chat.projectId).catch(() => undefined) : undefined;
  if (!project) return null;
  let want: string;
  try { want = (() => { try { return realPath(target); } catch { return path.join(canonicalPath(path.dirname(target)), path.basename(target)); } })(); } catch { return null; }
  for (const f of project.folders) {
    let root: string;
    try { root = realPath(f.path); } catch { continue; }
    if (folderAskRefusal(root)) continue;
    if (want === root || isInside(root, want)) {
      // Never write keys or the repository's own machinery (.git hooks and config) through an added folder.
      const parts = path.relative(root, want).split(/[\\/]+/);
      const safe = !parts.some((x, i) => NEVER_WRITE_PARTS.has(x) || NEVER_WRITE_PARTS.has(`${x}/${parts[i + 1] ?? ''}`));
      // The running Girru program's own source folder is never written through an added folder.
      return { root, write: f.write && safe && !overlapsRunningApp(root), readOnly: !f.write };
    }
  }
  return null;
}

/** The added write folder that holds `target`, or null (read-only folders and .git or key parts never come back). */
export async function addedWriteFolder(context: ToolExecutionContext | undefined, target: unknown): Promise<string | null> {
  const f = await addedFolderOf(context, target);
  return f?.write ? f.root : null;
}

/** CH15b-4: the words for a write into a folder the owner allowed for reading only (so the agent asks once, calmly). */
export async function readOnlyAddedFolderNote(context: ToolExecutionContext | undefined, target: unknown): Promise<string | null> {
  const f = await addedFolderOf(context, target);
  return f?.readOnly ? `${f.root} is added for reading only. To write there, ask the owner once with chat_add_folder (path "${f.root}", access "write", and why); do not copy the files elsewhere.` : null;
}
