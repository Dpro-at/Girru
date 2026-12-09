/**
 * MEM-TRUST-01 (per-fact ids): where one memory or pinned fact of a project
 * appears in the project's files. Each line Girru writes into `.girru/brief.md`
 * and its section of AGENTS.md carries a hidden marker (brief.ts factMarks);
 * this reads the files as they are now and compares the version in each file
 * with the memory's newest version.
 *
 * Reads only. Answers for the one project asked about: an id that is not in
 * this project's memory or pinned facts is "not found", so nothing is learnt
 * about other projects. No file text is returned, only paths and versions.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { Project } from '../../repositories/chat-conversations.js';
import { getMemoryStorage } from '../storage.js';
import { approvedMemories, bridgeDrawers, factMarks, latestVersions, pinnedFacts } from './brief.js';
import { MAX_MANAGED_FILE_BYTES } from './managed-files.js';
import { readRegularFile } from './regular-file.js';
import { ownerFiles, type OwnerFile } from './owner-files.js';

/** The files that carry Girru's lines of memory. */
export const WHERE_FILES = ['.girru/brief.md', 'AGENTS.md'] as const;
const ID = /^[A-Za-z0-9_-]{1,80}$/;

export interface WhereFile {
  path: string;
  /** The version in the file's marker (null: a pinned fact, or a marker without one). */
  version: number | null;
  /** The file holds the newest version. */
  current: boolean;
}
export interface MemoryWhere {
  id: string;
  kind: 'memory' | 'pinned';
  /** Newest version of the memory (null for a pinned fact, or when it is not known). */
  version: number | null;
  /** In the brief Girru writes now (the 40 most important memories and every pinned fact). */
  inBrief: boolean;
  files: WhereFile[];
  /** The project folder is not on this computer. */
  folderMissing: boolean;
  /** S1e part 2: the owner's own text files that hold it (found by meaning; a line only when one matched). */
  ownerFiles: OwnerFile[];
  /** MEM-UNIFY-01 (board M41): each coding app's copy of it (only with the shared memory on). */
  apps?: AppWhere[];
}
export interface AppWhere {
  app: string; name: string;
  state: 'written' | 'waiting' | 'changed' | 'failed' | 'off' | 'private';
  /** The file in the app's own place (relative to the project folder, or to Claude Code's memory folder). */
  path: string; line?: number; absolute?: string; reason?: string;
  /** Changed by hand: the file's own words for this memory (for "Use mine"). */
  text?: string;
}

export class WhereError extends Error {
  constructor(message: string, readonly status = 400, readonly code = 'invalid_request') { super(message); }
}

function realFolder(folder: string | null | undefined): string | null {
  if (!folder) return null;
  try { const r = fs.realpathSync.native(folder); return fs.statSync(r).isDirectory() ? r : null; } catch { return null; }
}

function fileText(root: string, relative: string): string | null {
  try { return readRegularFile(root, path.join(...relative.split('/')), MAX_MANAGED_FILE_BYTES).bytes.toString('utf8'); } catch { return null; }
}

/** The memory or pinned fact `id` of this project (its text, kind and newest version); null when it is not this project's. */
export async function whereTarget(ownerId: string, project: Project, idRaw: unknown, company = true): Promise<{ id: string; kind: MemoryWhere['kind']; content: string; version: number | null; inBrief: boolean } | null> {
  const id = typeof idRaw === 'string' ? idRaw.trim() : '';
  if (!ID.test(id)) throw new WhereError('id must be a memory id (as in a girru:m= marker) or a pinned fact id (girru:p=)');
  const pinned = (await pinnedFacts(ownerId, project, company)).find((f) => f.id === id);
  if (pinned) return { id, kind: 'pinned', content: pinned.content, version: null, inBrief: true };
  const drawers = await bridgeDrawers(ownerId, project);
  if (!drawers.length) return null;
  const own = (await getMemoryStorage().getByDrawers(ownerId, drawers)).find((m) => m.id === id);
  if (!own) return null;
  const version = (await latestVersions(ownerId, [id])).get(id) ?? null;
  const inBrief = (await approvedMemories(ownerId, project)).some((m) => m.id === id);
  return { id, kind: 'memory', content: own.content, version, inBrief };
}

/** Where `id` appears in this project's files; null when it is not this project's memory or pinned fact. */
export async function memoryWhere(ownerId: string, project: Project, idRaw: unknown, company = true): Promise<MemoryWhere | null> {
  const id = typeof idRaw === 'string' ? idRaw.trim() : '';
  if (!ID.test(id)) throw new WhereError('id must be a memory id (as in a girru:m= marker) or a pinned fact id (girru:p=)');

  const t = await whereTarget(ownerId, project, id, company);
  if (!t) return null;
  const { kind, version, inBrief } = t;
  const root = realFolder(project.folder);
  const files: WhereFile[] = [];
  if (root) {
    for (const rel of WHERE_FILES) {
      const text = fileText(root, rel);
      if (text === null) continue;
      const mark = factMarks(text).find((m) => m.id === id && m.kind === kind);
      if (!mark) continue;
      files.push({ path: rel, version: mark.version, current: kind === 'pinned' || version === null || mark.version === version });
    }
  }
  // Part 3: a line of the owner's file that says the same is remembered, so a later change comes back to Needs you.
  const same: Array<{ path: string; line: string; fileSha: string }> = [];
  const mine = root ? await ownerFiles(ownerId, project, t.content, (path, line, fileSha) => same.push({ path, line, fileSha })).catch(() => []) : [];
  if (kind === 'memory' && same.length) {
    const { rememberLink } = await import('./owner-file-links.js');
    for (const x of same) await rememberLink(ownerId, { projectId: project.id, memoryId: id, path: x.path, lineText: x.line, fileSha: x.fileSha }).catch(() => undefined);
  }
  return { id, kind, version, inBrief, files, folderMissing: !root, ownerFiles: mine };
}

/** The answer in plain words (the MCP tool's text). */
export function whereText(w: MemoryWhere | null): string {
  if (!w) return 'Not found in this project\'s memory or pinned facts.';
  if (w.folderMissing) return 'The project folder is not on this computer, so no file holds it here.';
  const what = w.kind === 'pinned' ? 'This pinned fact' : `This memory${w.version ? ` (version ${w.version})` : ''}`;
  const mine = (w.ownerFiles ?? []).length ? ` In the project's own files: ${w.ownerFiles.map((f) => `${f.path}${f.line ? ` line ${f.line}` : ''} (${f.state === 'same' ? 'says the same' : f.state === 'different' ? 'says something else' : 'mentions it'})`).join(', ')}.` : '';
  if (!w.files.length) {
    return (w.inBrief
      ? `${what} is in the brief but not yet in the project files; Girru writes them on its next round.`
      : `${what} is not in the project files: only the most important memories are written there. Find it with memory_search.`) + mine;
  }
  const parts = w.files.map((f) => `${f.path}${f.version ? ` (version ${f.version}${f.current ? '' : ', older'})` : ''}`);
  const stale = w.files.some((f) => !f.current);
  return `${what} appears in ${parts.join(' and ')}.${stale ? ' Girru rewrites the older copy on its next round.' : ''}${mine}`;
}
