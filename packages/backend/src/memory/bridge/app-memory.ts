/**
 * MEM-UNIFY-01: every memory saved in Girru is written, in full and at once,
 * into each coding app's own memory, in that app's own format:
 *
 *   Claude Code  one memory file per memory in its auto memory folder
 *                (~/.claude/projects/<folder>/memory/girru_<id>.md) and Girru's
 *                part of that folder's MEMORY.md index
 *   Codex        Girru's part of AGENTS.md (Codex keeps its own memories in a
 *                database Girru never writes to)
 *   Antigravity  Girru's part of GEMINI.md
 *
 * The list of apps is open (`CODING_APPS`): another app (for example Qwen
 * Code with QWEN.md) is one more entry.
 *
 * Loop guard: every file Girru writes here carries `origin: girru` in its
 * front matter, and Girru's parts sit between Girru's markers, so discovery,
 * import and back-flow never read Girru's own text back as a new memory.
 *
 * Off until the Memory and Settings screens show it (GIRRU_MEM_UNIFY=1 turns
 * it on); with it off nothing here runs and the files stay as before.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { claudeProjectDir } from './clients.js';
import { GIRRU_MARKS, replaceManaged, splitManaged, MAX_MANAGED_FILE_BYTES } from './managed-files.js';
import type { ApprovedMemory } from './brief.js';
import { safeWriteFile } from '../../services/safe-file.js';

export { memUnifyEnabled, MEM_UNIFY_ENV } from './app-memory-switch.js';

/** A coding app Girru writes memory into. `project` = files in the project folder; `home` = files in the app's own folder. */
export interface CodingApp {
  id: string;
  name: string;
  /** What it reads Girru's memory from, in words for the Settings screen. */
  writes: string;
}
export const CODING_APPS: readonly CodingApp[] = Object.freeze([
  { id: 'claude-code', name: 'Claude Code', writes: 'memory files + MEMORY.md' },
  { id: 'codex', name: 'Codex', writes: 'AGENTS.md' },
  { id: 'antigravity', name: 'Antigravity', writes: 'GEMINI.md' },
]);

/** The marker in the front matter of every memory file Girru writes. */
export const ORIGIN_LINE = 'origin: girru';
export const GIRRU_FILE_PREFIX = 'girru_';
const FRONT_RE = /^---\n([\s\S]*?)\n---\n/;

/** Read a regular file through one descriptor (links refused, no check-then-read gap); null when it is not a plain file. */
export function readRegularFile(file: string, maxBytes = Infinity): string | null {
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0));
  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile() || st.size > maxBytes) return null;
    // Windows has no O_NOFOLLOW: refuse a link after the open (reads below use the descriptor only).
    if (process.platform === 'win32' && fs.lstatSync(file).isSymbolicLink()) return null;
    return fs.readFileSync(fd, 'utf8');
  } finally { fs.closeSync(fd); }
}

/** True when this memory file text was written by Girru (the loop guard). */
export function writtenByGirru(text: string): boolean {
  const m = FRONT_RE.exec(text.replace(/\r\n/g, '\n'));
  return !!m && m[1].split('\n').some((l) => l.trim() === ORIGIN_LINE);
}

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();
/** A short name for the file's front matter: the first words of the memory. */
function nameOf(content: string): string {
  const words = oneLine(content).replace(/[^\p{L}\p{N}\s-]/gu, '').split(' ').filter(Boolean).slice(0, 6);
  return (words.join('-').toLowerCase() || 'memory').slice(0, 60);
}
const yamlText = (s: string) => JSON.stringify(oneLine(s));
export const claudeMemoryFileName = (id: string): string => fileOf(id);
const fileOf = (id: string) => `${GIRRU_FILE_PREFIX}${id.replace(/[^A-Za-z0-9-]/g, '').slice(0, 40)}.md`;

/** One Claude Code memory file for one Girru memory. */
export function claudeMemoryFile(m: ApprovedMemory): { name: string; text: string } {
  const text = [
    '---',
    `name: ${nameOf(m.content)}`,
    `description: ${yamlText(m.content.length > 150 ? `${m.content.slice(0, 149)}…` : m.content)}`,
    'metadata:',
    '  type: project',
    `  ${ORIGIN_LINE}`,
    `  girru-id: ${m.id}`,
    '---',
    '',
    m.content.trim(),
    '',
  ].join('\n');
  return { name: fileOf(m.id), text };
}

/** Girru's part of MEMORY.md: one line per memory file. */
export function claudeIndexBlock(memories: readonly ApprovedMemory[]): string {
  const lines = ['## From Girru', '', 'Written by Girru from its project memory; Girru keeps these files current.', ''];
  for (const m of memories) {
    const hook = oneLine(m.content);
    lines.push(`- [${nameOf(m.content)}](${fileOf(m.id)}) — ${hook.length > 120 ? `${hook.slice(0, 119)}…` : hook}`);
  }
  if (!memories.length) lines.push('- (no project memories yet)');
  return lines.join('\n');
}

export interface AppWriteResult { app: string; written: number; removed: number; problem: string | null }

/**
 * Claude Code: one file per memory in the project's auto memory folder and
 * Girru's part of MEMORY.md. Files Girru wrote earlier for memories that are
 * gone are removed; any other file in the folder is never touched.
 */
export function writeClaudeMemories(folder: string, memories: readonly ApprovedMemory[], home = os.homedir()): AppWriteResult {
  const out: AppWriteResult = { app: 'claude-code', written: 0, removed: 0, problem: null };
  const dir = path.join(claudeProjectDir(folder, home), 'memory');
  try {
    fs.mkdirSync(dir, { recursive: true });
    const keep = new Set<string>();
    for (const m of memories) {
      const f = claudeMemoryFile(m);
      keep.add(f.name);
      const abs = path.join(dir, f.name);
      let cur: string | null = null;
      try { cur = fs.readFileSync(abs, 'utf8'); } catch { cur = null; }
      // A file of this name that Girru did not write is left alone.
      if (cur !== null && !writtenByGirru(cur)) continue;
      if (cur === f.text) continue;
      safeWriteFile(dir, f.name, f.text, { mode: 0o644, maxBytes: MAX_MANAGED_FILE_BYTES });
      out.written++;
    }
    for (const n of fs.readdirSync(dir)) {
      if (!n.startsWith(GIRRU_FILE_PREFIX) || !n.endsWith('.md') || keep.has(n)) continue;
      const abs = path.join(dir, n);
      try {
        const text = readRegularFile(abs);
        if (text !== null && writtenByGirru(text)) { fs.rmSync(abs); out.removed++; }
      } catch { /* gone already */ }
    }
    const index = path.join(dir, 'MEMORY.md');
    let cur = '';
    try { cur = fs.readFileSync(index, 'utf8'); } catch { cur = ''; }
    if (cur && splitManaged(cur, GIRRU_MARKS) === 'broken') { out.problem = 'MEMORY.md has broken Girru markers'; return out; }
    const after = replaceManaged(cur, claudeIndexBlock(memories), GIRRU_MARKS);
    if (after !== cur) { safeWriteFile(dir, 'MEMORY.md', after, { mode: 0o644, maxBytes: MAX_MANAGED_FILE_BYTES }); out.written++; }
  } catch (err) {
    out.problem = `Claude Code memory could not be written: ${(err as Error)?.message ?? 'unknown error'}`;
  }
  return out;
}
