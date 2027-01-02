/** TEAM-FILES-01: how Girru's file tools use the folders given to an agent (services/agent-paths.ts). */
import path from 'node:path';
import { runPaths, type AgentPath } from '../../services/agent-paths.js';
import type { ToolExecutionContext } from '../types.js';

/** Work another agent handed over, or a board task run: not the owner's own chat turn with this agent. */
export const isHandOff = (c: ToolExecutionContext | undefined): boolean => !!c?.delegatedFrom?.length || !!c?.taskId || !!c?.taskRun;

/** The full path a call means: as given, or inside the project folder of a hand-off (an own chat turn resolves it itself). */
export function targetPath(c: ToolExecutionContext | undefined, p: unknown): string | null {
  if (typeof p !== 'string' || !p.trim() || p.includes('\0')) return null;
  if (path.isAbsolute(p)) return path.resolve(p);
  return isHandOff(c) && c?.fileReadRoot ? path.resolve(c.fileReadRoot, p) : null;
}

const line = (x: AgentPath) => `${x.path} (${x.access === 'edit' ? 'read and edit' : 'read only'})`;
/** The words for a change outside the given folders; null when this agent was given none (the older rules answer). */
export async function closedPathNote(c: ToolExecutionContext | undefined, target: string | null): Promise<string | null> {
  const rows = await runPaths(c);
  if (!rows.length || !target) return null;
  return `You may not change ${target}. The folders given to you: ${rows.map(line).join('; ')}. If the work needs another one, say so in your answer: the main agent or the owner can give it. Do not copy files elsewhere to get around it.`;
}
/** Told to the agent at the start of its work. */
export function givenPathsNote(rows: readonly AgentPath[]): string {
  return rows.length ? `Folders given to you besides the project (use full paths with read, write and edit): ${rows.map(line).join('; ')}. One agent edits a file at a time; when another agent holds a file, go on with other work and say so.` : '';
}
