/**
 * MEM-UNIFY-01 (board M42): Settings › Memory › Sources › Coding apps.
 *
 * The open list of coding apps Girru writes every memory to: the three of
 * today (Claude Code, Codex, Antigravity), each with a switch, plus apps the
 * owner adds (a known one found on this computer, such as Qwen Code with
 * QWEN.md, or another one by hand: a name, its memory file and its folder).
 * An app that is switched off is not written to; its files stay as they are.
 *
 * Saved as one small JSON file in Girru's data folder (read synchronously:
 * the file writer plans synchronously). Owner only (the routes check it).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { dataPath } from '../../config/data-root.js';

export interface CodingAppRow {
  id: string; name: string;
  /** What Girru reads from it and writes to it, in words. */
  reads: string; writes: string;
  on: boolean; builtIn: boolean;
  /** The memory file it reads in a project folder (added apps). */
  file?: string; folder?: string;
  /** ISO time of Girru's last write to it, or null. */
  lastWrite: string | null;
}
export interface AddedApp { id: string; name: string; file: string; folder: string | null; known: string | null }
interface Saved { v: 1; off: string[]; added: AddedApp[]; lastWrite: Record<string, string> }

export class CodingAppError extends Error {
  constructor(message: string, readonly status = 400, readonly code = 'invalid_request') { super(message); }
}

export const BUILT_IN = Object.freeze([
  { id: 'claude-code', name: 'Claude Code', home: '.claude', reads: 'memory files, CLAUDE.md, chats', writes: 'memory files + MEMORY.md' },
  { id: 'codex', name: 'Codex', home: '.codex', reads: 'AGENTS.md, chats', writes: 'AGENTS.md' },
  { id: 'antigravity', name: 'Antigravity', home: '.gemini', reads: 'GEMINI.md, .agents/rules, chats', writes: 'GEMINI.md' },
]);
/** Apps Girru knows how to find; each can be added in one click when its folder is on this computer. */
export const KNOWN_APPS = Object.freeze([
  { id: 'qwen-code', name: 'Qwen Code', file: 'QWEN.md', folder: '.qwen' },
]);
/** Files that belong to the built-in apps or to Girru itself; an added app cannot take them. */
const TAKEN = new Set(['agents.md', 'claude.md', 'gemini.md', 'memory.md', 'readme.md']);
const FILE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,60}\.md$/;
const MAX_ADDED = 10;

const file = () => dataPath('memory-coding-apps.json');
function read(): Saved {
  try {
    const v = JSON.parse(fs.readFileSync(file(), 'utf8')) as Partial<Saved>;
    return { v: 1, off: Array.isArray(v.off) ? v.off.filter((x) => typeof x === 'string') : [], added: Array.isArray(v.added) ? v.added : [], lastWrite: v.lastWrite && typeof v.lastWrite === 'object' ? v.lastWrite : {} };
  } catch { return { v: 1, off: [], added: [], lastWrite: {} }; }
}
function write(s: Saved): void {
  fs.mkdirSync(path.dirname(file()), { recursive: true, mode: 0o700 });
  const tmp = `${file()}.${randomUUID()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(s), { mode: 0o600 });
  fs.renameSync(tmp, file());
}

/** Is this app on (built-in or added)? Unknown apps are off. */
export function appOn(id: string): boolean {
  const s = read();
  if (s.off.includes(id)) return false;
  return BUILT_IN.some((a) => a.id === id) || s.added.some((a) => a.id === id);
}
/** The added apps that are on: Girru writes its section into their memory file in each project folder. */
export function addedAppsOn(): AddedApp[] {
  const s = read();
  return s.added.filter((a) => !s.off.includes(a.id));
}
/** Which apps are on and which files they use: part of the written section's hash, so a change rewrites the files. */
export function appsKey(): string {
  const s = read();
  return JSON.stringify([s.off.slice().sort(), s.added.map((a) => [a.id, a.file])]);
}
/** Remembers Girru's last write to these apps. */
export function markWritten(ids: readonly string[], at = new Date()): void {
  if (!ids.length) return;
  const s = read();
  for (const id of ids) s.lastWrite[id] = at.toISOString();
  try { write(s); } catch { /* a missing time is only a missing time */ }
}

export function listCodingApps(home = os.homedir()): { apps: CodingAppRow[]; available: Array<{ id: string; name: string; file: string; folder: string }> } {
  const s = read();
  const apps: CodingAppRow[] = [
    ...BUILT_IN.map(({ home: h, ...a }) => ({ ...a, folder: path.join(home, h), on: !s.off.includes(a.id), builtIn: true, lastWrite: s.lastWrite[a.id] ?? null })),
    ...s.added.map((a) => ({ id: a.id, name: a.name, reads: a.file, writes: a.file, file: a.file, ...(a.folder ? { folder: a.folder.startsWith('~/') ? path.join(home, a.folder.slice(2)) : a.folder } : {}), on: !s.off.includes(a.id), builtIn: false, lastWrite: s.lastWrite[a.id] ?? null })),
  ];
  const available = KNOWN_APPS.filter((k) => !s.added.some((a) => a.known === k.id) && isDir(path.join(home, k.folder)))
    .map((k) => ({ id: k.id, name: k.name, file: k.file, folder: `~/${k.folder}` }));
  return { apps, available };
}
const isDir = (p: string) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

export function setCodingAppOn(id: unknown, on: unknown): CodingAppRow[] {
  if (typeof id !== 'string' || typeof on !== 'boolean') throw new CodingAppError('Send { on: true | false }');
  const s = read();
  if (!BUILT_IN.some((a) => a.id === id) && !s.added.some((a) => a.id === id)) throw new CodingAppError('No such app', 404, 'not_found');
  s.off = on ? s.off.filter((x) => x !== id) : [...new Set([...s.off, id])];
  write(s);
  return listCodingApps().apps;
}

/** Adds a known app ({ known: 'qwen-code' }) or another one by hand ({ name, file, folder? }). */
export function addCodingApp(body: Record<string, unknown>, home = os.homedir()): CodingAppRow[] {
  const s = read();
  if (s.added.length >= MAX_ADDED) throw new CodingAppError(`At most ${MAX_ADDED} added apps`);
  let app: AddedApp;
  if (typeof body.known === 'string') {
    const k = KNOWN_APPS.find((x) => x.id === body.known);
    if (!k) throw new CodingAppError('Unknown app', 404, 'not_found');
    if (s.added.some((a) => a.known === k.id)) throw new CodingAppError(`${k.name} is already in the list`, 409, 'exists');
    app = { id: k.id, name: k.name, file: k.file, folder: `~/${k.folder}`, known: k.id };
  } else {
    const name = typeof body.name === 'string' ? body.name.replace(/\s+/g, ' ').trim() : '';
    const f = typeof body.file === 'string' ? body.file.trim() : '';
    const folder = typeof body.folder === 'string' && body.folder.trim() ? body.folder.trim() : null;
    if (!name || name.length > 40) throw new CodingAppError('Give the app a name (up to 40 characters)');
    if (!FILE_RE.test(f) || TAKEN.has(f.toLowerCase())) throw new CodingAppError('The memory file is a .md file name of its own, such as QWEN.md');
    if (folder && (folder.length > 200 || folder.includes('\0') || !(folder.startsWith('~/') || path.isAbsolute(folder)))) throw new CodingAppError('The folder is a full path or starts with ~/');
    if ([...BUILT_IN, ...s.added].some((a) => a.name.toLowerCase() === name.toLowerCase())) throw new CodingAppError(`${name} is already in the list`, 409, 'exists');
    if (s.added.some((a) => a.file.toLowerCase() === f.toLowerCase())) throw new CodingAppError(`Another app already uses ${f}`, 409, 'exists');
    app = { id: `app-${randomUUID().slice(0, 8)}`, name, file: f, folder, known: null };
  }
  s.added.push(app);
  write(s);
  return listCodingApps(home).apps;
}

/** Removes an added app from the list (its files stay as they are). Built-in apps are switched off instead. */
export function removeCodingApp(id: unknown): CodingAppRow[] {
  const s = read();
  if (typeof id !== 'string' || !s.added.some((a) => a.id === id)) throw new CodingAppError('Only an added app can be removed; switch a built-in app off', 400, 'built_in');
  s.added = s.added.filter((a) => a.id !== id);
  s.off = s.off.filter((x) => x !== id);
  write(s);
  return listCodingApps().apps;
}
