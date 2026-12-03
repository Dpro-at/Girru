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

/** The added write folder that holds `target` (an absolute path), or null. */
export async function addedWriteFolder(context: ToolExecutionContext | undefined, target: unknown): Promise<string | null> {
  if (!context?.userId || !context.sessionId || context.toolPolicy || context.delegatedFrom?.length || context.taskId) return null;
  if (typeof target !== 'string' || !path.isAbsolute(target) || target.includes('\0')) return null;
  const chat = await findConversation(context.userId, context.sessionId).catch(() => undefined);
  const project = chat?.projectId ? await findProject(context.userId, chat.projectId).catch(() => undefined) : undefined;
  if (!project) return null;
  let want: string;
  try { want = (() => { try { return realPath(target); } catch { return path.join(canonicalPath(path.dirname(target)), path.basename(target)); } })(); } catch { return null; }
  for (const f of project.folders) {
    if (!f.write) continue;
    let root: string;
    try { root = realPath(f.path); } catch { continue; }
    if (folderAskRefusal(root)) continue;
    if (want === root || isInside(root, want)) {
      // Never write keys or the repository's own machinery (.git hooks and config) through an added folder.
      const parts = path.relative(root, want).split(/[\\/]+/);
      if (parts.some((x, i) => NEVER_WRITE_PARTS.has(x) || NEVER_WRITE_PARTS.has(`${x}/${parts[i + 1] ?? ''}`))) return null;
      return root;
    }
  }
  return null;
}
