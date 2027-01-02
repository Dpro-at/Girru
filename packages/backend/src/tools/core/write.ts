import { addedWriteFolder, readOnlyAddedFolderNote } from './added-folders.js';
import path from 'node:path';
/**
 * Write Tool
 *
 * Write a file inside the agent's own workspace `.data/workspaces/<agentId>/`
 * (S1.6). Writing outside it is not possible at all (Q-17).
 */

import type { Tool, ToolResult } from '../types.js';
import { realish } from '../../config/data-root.js';
import { projectRoot } from './edit.js';
import { givenFolder, neverWritten } from '../../services/agent-paths.js';
import { FileHeldError, noteVersion, staleWrite, withReservedFile } from '../../services/file-reservations.js';
import { closedPathNote, isHandOff, targetPath } from './given-paths.js';
import { FileSandboxError, MAX_WRITE_BYTES, canonicalPath, denyReason, sandboxedWriteFile, writeRootFor } from './file-sandbox.js';
import { mindReadRoot, mindWriteLevel } from './mind-reach.js';

export const writeTool: Tool = {
  name: 'write',
  description: `Write a whole text file (a new file, or replace one). In the owner's chat with a folder it writes that folder's real file (paths relative to it; parent folders are created; max ${MAX_WRITE_BYTES} bytes; the chat's mode decides if the owner is asked first; read an existing file before you replace it); an absolute path also works in a folder you were given. To change part of an existing file prefer edit. Elsewhere it saves in your own private drafts folder. Protected files (keys, environment files, databases, .git) are never written.`,
  input_schema: {
    type: 'object',
    properties: {
      path: {
        type: 'string',
        description: 'Path to the file to write (relative to your workspace)',
      },
      content: {
        type: 'string',
        description: 'Content to write to the file',
      },
    },
    required: ['path', 'content'],
    examples: [
      {
        path: 'notes/meeting-2024.md',
        content: '# Meeting Notes\n\n## Attendees\n- John\n- Jane\n\n## Topics\n...',
        description: 'Create a new markdown file with meeting notes',
      },
      {
        path: 'drafts/announcement.txt',
        content: 'Hello team, the release moves to Friday.',
        description: 'Save a draft text in the workspace',
      },
    ],
  },

  async execute(params, context): Promise<ToolResult> {
    const { path: filePath, content } = params ?? {};
    // TEAM-FILES-01: a real file is taken first (one agent edits it at a time), and never replaced by a text based on an old version.
    const save = async (root: string, rel: unknown) => {
      const target = typeof rel === 'string' ? path.resolve(root, rel) : root;
      const deny = typeof rel === 'string' && denyReason(path.relative(root, target), target);
      if (deny || neverWritten(path.relative(root, target))) throw new FileSandboxError(`Access denied: ${deny || 'this part of the folder is never written by agents'}`, 'denied');
      return withReservedFile(context!, target, () => {
        const stale = staleWrite(context!, target);
        if (stale) throw new FileSandboxError(stale, 'denied');
        const r = sandboxedWriteFile(root, rel, content);
        noteVersion(context, target, content);
        return r;
      });
    };
    try {
      // CHAT-LIVE-01 (LW6): in the owner's chat with a folder, the real file in that folder (same owner and folder check as edit).
      // Only where the registry offers it as a chat-folder file tool (owner's own chat turn, not a channel,
      // a hand-off or a task run), so it always went through that gate and its approval rule.
      const chatFolder = !!context?.fileReadRoot && context.chatPlan === true && !context.toolPolicy && !context.delegatedFrom?.length && !context.taskId;
      // CHAT-FOLDER-ASK-01: an absolute path inside one of the project's added write folders writes there.
      const added = chatFolder ? await addedWriteFolder(context, filePath) : null;
      const readOnly = chatFolder && !added ? await readOnlyAddedFolderNote(context, filePath) : null;
      if (readOnly) return { content: [{ type: 'text', text: readOnly }], error: readOnly } as ToolResult;
      // R40: Mind's write outside the project, in the owner's home folder (the registry made it ask first).
      const home = !added && typeof filePath === 'string' && path.isAbsolute(filePath) && await mindWriteLevel(context, filePath) ? await mindReadRoot(context, filePath) : null;
      if (home) { const r = await save(home, path.relative(home, canonicalPath(filePath as string))); return { content: [{ type: 'text', text: `Wrote ${r.rel} in your home folder, outside the project (${r.size} bytes).` }], details: { path: r.rel, size: r.size, modified: r.modified, projectFile: true, outsideProject: true } }; }
      // TEAM-FILES-01: a folder given to this agent (by the owner, or by the main agent for this work).
      const target = added ? null : targetPath(context, filePath), given = target ? await givenFolder(context, target, 'edit') : null;
      if (given) { const r = await save(given, path.relative(given, realish(target!))); return { content: [{ type: 'text', text: `Wrote ${r.rel} in ${given} (${r.size} bytes).` }], details: { path: r.rel, size: r.size, modified: r.modified, projectFile: true } }; }
      if (!added && (isHandOff(context) || (typeof filePath === 'string' && path.isAbsolute(filePath)))) { const closed = await closedPathNote(context, target); if (closed) return { content: [{ type: 'text', text: closed }], error: closed }; }
      const folder = chatFolder ? added ?? await projectRoot(context!).catch(() => null) : null;
      const root = folder ?? writeRootFor(context);
      const rel = added ? path.relative(added, filePath as string) : filePath;
      const r = folder ? await save(root, rel) : sandboxedWriteFile(root, rel, content);
      if (folder) return { content: [{ type: 'text', text: added ? `Wrote ${r.rel} in the added folder ${added} (${r.size} bytes).` : `Wrote ${r.rel} in the project folder (${r.size} bytes).` }], details: { path: r.rel, size: r.size, modified: r.modified, projectFile: true } };
      // CHAT-LIVE-01: in a project chat the read root is the project; say plainly that this is not the project file.
      const project = !!context?.fileReadRoot;
      const text = project
        ? `Saved a private draft "${r.rel}" (${r.size} bytes) in your own drafts folder. The project's files are NOT changed; the project file "${r.rel}", if any, still has its old text. Do not tell the owner the project was changed.`
        : `✅ File written: ${r.rel} (${r.size} bytes)`;
      return {
        content: [{ type: 'text', text }],
        details: { path: r.rel, size: r.size, modified: r.modified, ...(project ? { privateDraft: true } : {}) },
      };
    } catch (error: any) {
      const message = error instanceof FileSandboxError || error instanceof FileHeldError ? error.message : 'Failed to write file';
      if (!(error instanceof FileSandboxError || error instanceof FileHeldError)) console.error('[WriteTool] write failed:', error?.code ?? 'error');
      return {
        content: [{ type: 'text', text: `❌ ${message}` }],
        error: message,
      };
    }
  },
};
