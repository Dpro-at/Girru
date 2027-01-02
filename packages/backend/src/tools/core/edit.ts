import path from 'node:path';
import { addedWriteFolder, readOnlyAddedFolderNote } from './added-folders.js';
import {assertProtectedMemoryFileDescriptor,closeProtectedMemoryFileDescriptor} from '../../memory/encryption/protected-filesystem.js';
import fs from 'node:fs';
import { isUtf8 } from 'node:buffer';
import { q } from '../../repositories/sql-steps.js';
import { findConversation, findProject } from '../../repositories/chat-conversations.js';
import { chatWorkspace } from '../../services/subscription-chat.js';
import { workFolderFor } from '../../services/task-worktree.js';
import { FileSandboxError, canonicalPath, realPath, resolveReadPath } from './file-sandbox.js';
import { mindReadRoot, mindWriteLevel } from './mind-reach.js';
import type { Tool, ToolExecutionContext } from '../types.js';
import { realish } from '../../config/data-root.js';
import { givenFolder, neverWritten } from '../../services/agent-paths.js';
import { noteVersion, withReservedFile } from '../../services/file-reservations.js';
import { closedPathNote, isHandOff, targetPath } from './given-paths.js';

export const MAX_EDIT_BYTES = 24_000;

/** The existing file grants do not imply this separately granted project-edit capability. */
export async function projectRoot(context: ToolExecutionContext): Promise<string> {
  if (!context.userId || !context.sessionId || !context.fileReadRoot || context.toolPolicy) throw Error('An owner project chat is required');
  const user = await q.one<{ role: string; status: string }>('SELECT role,status FROM users WHERE id=?', context.userId);
  if (user?.role !== 'owner' || user.status !== 'active') throw Error('An active owner is required');
  const chat = await findConversation(context.userId, context.sessionId);
  if (!chat) throw Error('The conversation is unavailable');
  const project = chat.projectId ? await findProject(context.userId, chat.projectId) : null;
  // The same folder the chat run uses: a project folder that holds the running Girru program becomes its task worktree.
  const root = realPath(project?.folder ? await workFolderFor(project.folder, chat.id) : await chatWorkspace(chat.id));
  if (root !== realPath(context.fileReadRoot)) throw Error('The selected project changed; ask again');
  return root;
}

export function checkedFileEdit(root: string, input: unknown, before: unknown, after: unknown) {
  if (typeof before !== 'string' || typeof after !== 'string' || [before, after].some(text => text.includes('\0') || Buffer.byteLength(text) > MAX_EDIT_BYTES || text.split('\n').length > 1000)) throw Error('Use text files up to 24 KB and 1000 lines');
  const { real, rel } = resolveReadPath(root, input);
  const fd = fs.openSync(real, fs.constants.O_RDWR | (fs.constants.O_NOFOLLOW ?? 0));
  try {
    assertProtectedMemoryFileDescriptor(fd);
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > MAX_EDIT_BYTES) throw Error('A small, regular, unlinked text file is required');
    const bytes = Buffer.alloc(stat.size + 1); let size = 0;
    while (size < bytes.length) { const n = fs.readSync(fd, bytes, size, bytes.length - size, size); if (!n) break; size += n; }
    if (!isUtf8(bytes.subarray(0, size))) throw Error('Only valid UTF-8 text files can be edited');
    if (size !== stat.size || bytes.subarray(0, size).toString('utf8') !== before) throw Error('The file changed after the proposal; read it and propose the edit again');
    const fresh = fs.fstatSync(fd);
    if (fresh.mtimeMs !== stat.mtimeMs || fresh.size !== stat.size || fresh.ctimeMs !== stat.ctimeMs) throw Error('The file changed during review; ask again');
    const output = Buffer.from(after, 'utf8'); let written = 0;
    while (written < output.length) { const n = fs.writeSync(fd, output, written, output.length - written, written); if (!n) throw Error('The file could not be written completely'); written += n; }
    fs.ftruncateSync(fd, output.length); fs.fsyncSync(fd);
    return { path: rel, size: output.length };
  } finally { closeProtectedMemoryFileDescriptor(fd,()=>fs.closeSync(fd)); }
}

export const editTool: Tool = {
  name: 'edit',
  description: 'Replace the exact current text of an existing file in this chat\'s project folder. Read it first and provide its complete before and after text (24 KB, 1000 lines maximum each). A changed file is refused. The chat\'s mode decides if the owner is asked first. An absolute path also works in a folder you were given. Another agent\'s file is refused while it edits it. No protected files.',
  input_schema: { type: 'object', properties: { path: { type: 'string' }, before: { type: 'string' }, after: { type: 'string' } }, required: ['path', 'before', 'after'] },
  async execute(params, context) {
    try {
      if (!context) throw Error('An owner project chat is required');
      if (!params || Object.keys(params).sort().join(',') !== 'after,before,path') throw Error('Send path, before and after only');
      // CHAT-FOLDER-ASK-01: an absolute path inside one of the project's added write folders edits there.
      const added = await addedWriteFolder(context, params.path);
      const readOnly = added ? null : await readOnlyAddedFolderNote(context, params.path);
      if (readOnly) return { content: [{ type: 'text', text: readOnly }], error: readOnly };
      // R40: Mind's edit outside the project, in the owner's home folder (the registry made it ask first).
      const home = !added && typeof params.path === 'string' && path.isAbsolute(params.path) && await mindWriteLevel(context, params.path) ? await mindReadRoot(context, params.path) : null;
      // TEAM-FILES-01: a folder given to this agent (by the owner, or by the main agent for this work). Work handed
      // over changes real files only there.
      const target = added || home ? null : targetPath(context, params.path), given = target ? await givenFolder(context, target, 'edit') : null;
      if (!added && !home && !given && (isHandOff(context) || (typeof params.path === 'string' && path.isAbsolute(params.path)))) {
        const closed = await closedPathNote(context, target) ?? (isHandOff(context) ? 'You may not change files in this work. Say in your answer which folder you need: the main agent or the owner can give it to you.' : null);
        if (closed) return { content: [{ type: 'text', text: closed }], error: closed };
      }
      const root = added ?? home ?? given ?? await projectRoot(context);
      const rel = added ? path.relative(added, params.path as string) : home ? path.relative(home, canonicalPath(params.path as string)) : given ? path.relative(given, realish(target!)) : params.path;
      const { real } = resolveReadPath(root, rel);
      if (neverWritten(path.relative(root, real))) throw Error('This part of the folder is never changed by agents');
      // One agent edits a file at a time; `before` must still be the file's exact text.
      const result = await withReservedFile(context, real, () => checkedFileEdit(root, rel, params.before, params.after));
      noteVersion(context, real, params.after);
      return { content: [{ type: 'text', text: `Updated ${result.path}` }], details: result };
    } catch (error) {
      const message = error instanceof FileSandboxError ? error.message : error instanceof Error ? error.message : 'The edit was refused';
      return { content: [{ type: 'text', text: message }], error: message };
    }
  },
};
