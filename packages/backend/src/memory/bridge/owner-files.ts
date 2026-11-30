/**
 * MemorySearchProject S1e part 2 (approved 2026-11-30): a memory in the owner's
 * own project files.
 *
 * Finding: the project's files Girru already reads for memory (the document
 * index) are searched by meaning with the memory's text (docs/recall.ts, with
 * its "reliable" bar). Only Markdown and plain text files in the project folder
 * itself count; Girru's own files and lines (`.girru/`, the text between
 * Girru's markers, lines carrying a girru:m / girru:p marker) are left out:
 * part 1 (where.ts) covers them. In each matched file the one line closest to
 * the memory is found in the file as it is now (shared words), and compared:
 *
 *   same       says the same (nearly the same words)
 *   different  clearly says something else: a negation or opposite, a changed
 *              value ("is now"), the same subject with another value, or nearly
 *              the same words with one added or dropped ("in Arabic and English")
 *   mentions   anything less sure: listed, never marked (a match by meaning can be wrong)
 *
 * Updating: "Update the file" replaces that one line with the memory's text,
 * keeping its indent and list marker. The owner sees before → after first; the
 * write refuses a file changed since that preview, links and non-plain files,
 * and a project on the Outside projects list. Undo puts the old bytes back
 * while the file is still as Girru wrote it. Reads return paths, line numbers
 * and the one matched line only.
 */
import fs from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import type { Project } from '../../repositories/chat-conversations.js';
import { all } from '../../repositories/sql-steps.js';
import { sql } from '../../repositories/sql-steps.js';
import { safeWriteFile, SafeFileError } from '../../services/safe-file.js';
import { detectContradiction, detectReplacement } from '../contradiction.js';
import { docRecall, docScopes } from '../docs/recall.js';
import { isOutsideProject } from '../project-trust.js';
import { lexicalTokens } from '../text-normalize.js';
import { FACT_MARK_RE, projectDrawer, withoutFactMarks } from './brief.js';
import { MAX_MANAGED_FILE_BYTES } from './managed-files.js';
import { readRegularFile } from './regular-file.js';
import { BridgeError } from './service.js';
import { audit } from './store.js';

/** At most this many of the owner's files are listed for one memory. */
export const MAX_OWNER_FILES = 3;
/** Text files Girru can find a line in (and update). */
const TEXT_FILE = /\.(md|markdown|mdx|txt|text|rst)$/i;
/** Girru's own lines and files (part 1 covers them). */
const GIRRU_FILE = /^\.girru\//;
const GIRRU_START = /<!-- (girru:start|girru:rules|dpro-memory)\b/;
const GIRRU_END = /<!-- (girru:end|\/girru:rules|\/dpro-memory)\b/;
/** A line is the memory's line when they share this many words and this share of the shorter side. */
const LINE_MIN_SHARED = 2;
const LINE_OVERLAP = 0.4;
/** Nearly the same words: "says the same". */
const SAME_JACCARD = 0.85;
/** Same subject with another value: "says something else". */
const VALUE_OVERLAP = 0.6;
/** Nearly the same words but not the same (a word added or dropped, "Arabic and English" for "English"): "says something else". */
const NEAR_JACCARD = 0.75;
const UNDO_MS = 24 * 60 * 60_000;

export type OwnerFileState = 'same' | 'different' | 'mentions';
export interface OwnerFile {
  path: string;
  /** 1-based line in the file as it is now; null when no single line matched. */
  line: number | null;
  /** The matched line, without its list marker (null without a line). */
  text: string | null;
  state: OwnerFileState;
}

const sha = (b: string | Buffer) => createHash('sha256').update(b).digest('hex');
const tokens = (t: string) => new Set(lexicalTokens(t));

function realFolder(folder: string | null | undefined): string | null {
  if (!folder) return null;
  try { const r = fs.realpathSync.native(folder); return fs.statSync(r).isDirectory() ? r : null; } catch { return null; }
}

/** Indent and list/quote marker of a Markdown line, and its text. */
export function splitLine(line: string): { prefix: string; text: string } {
  const m = /^(\s*(?:>\s*)*(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d{1,3}[.)]\s+)?)(.*)$/.exec(line)!;
  return { prefix: m[1], text: m[2].trim() };
}

function shared(a: ReadonlySet<string>, b: ReadonlySet<string>): number { let n = 0; for (const x of a) if (b.has(x)) n++; return n; }

/** How a line of the owner's file stands against the memory. */
export function compareLine(line: string, memory: string): OwnerFileState {
  const a = tokens(line); const b = tokens(memory);
  if (!a.size || !b.size) return 'mentions';
  const both = shared(a, b);
  const contradicts = detectContradiction(line, memory) !== null || detectReplacement(line, memory);
  if (contradicts) return 'different';
  const j = both / (a.size + b.size - both);
  if (j >= SAME_JACCARD) return 'same';
  if (j >= NEAR_JACCARD) return 'different';
  const lineOnly = [...a].some((x) => !b.has(x)); const memOnly = [...b].some((x) => !a.has(x));
  if (both >= LINE_MIN_SHARED && both / Math.min(a.size, b.size) >= VALUE_OVERLAP && lineOnly && memOnly) return 'different';
  return 'mentions';
}

/** The 1-based line of `text` closest to `memory`, outside Girru's markers; null when none shares enough words. */
export function closestLine(text: string, memory: string): { line: number; text: string } | null {
  const want = tokens(memory);
  if (!want.size) return null;
  let inGirru = false; let fence = false;
  let best: { line: number; text: string; score: number } | null = null;
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    if (GIRRU_START.test(raw)) { inGirru = true; continue; }
    if (GIRRU_END.test(raw)) { inGirru = false; continue; }
    if (/^\s*(```|~~~)/.test(raw)) { fence = !fence; continue; }
    FACT_MARK_RE.lastIndex = 0;
    if (inGirru || fence || FACT_MARK_RE.test(raw) || /^\s*#/.test(raw)) continue;
    const t = splitLine(raw).text;
    const have = tokens(t);
    const n = shared(have, want);
    if (n < LINE_MIN_SHARED || n / Math.min(have.size, want.size) < LINE_OVERLAP) continue;
    const score = n / (have.size + want.size - n);
    if (!best || score > best.score) best = { line: i + 1, text: t, score };
  }
  return best && { line: best.line, text: best.text };
}

interface Found { path: string; root: string }

/** The project's text files that hold something like `memory`, by meaning, best first. */
async function matchedFiles(ownerId: string, project: Project, memory: string): Promise<Found[]> {
  const root = realFolder(project.folder);
  if (!root) return [];
  const scopes = await docScopes({ userId: ownerId, drawers: [projectDrawer(project)] });
  if (!scopes.sources.length) return [];
  const r = await docRecall({ userId: ownerId, query: memory, limit: 8, scopes });
  if (!r.reliable) return [];
  const ids = r.items.map((h) => h.chunkId);
  if (!ids.length) return [];
  const rows = await sql().read(all<{ id: string; root: string; rel_path: string }>(
    `SELECT c.id, f.root, f.rel_path FROM doc_index_chunks c JOIN doc_index_files f ON f.id = c.file_id WHERE c.owner_id = ? AND c.id IN (${ids.map(() => '?').join(', ')})`, ownerId, ...ids));
  const byId = new Map(rows.map((x) => [x.id, x]));
  const out: Found[] = [];
  for (const id of ids) {
    const f = byId.get(id);
    if (!f) continue;
    const rel = f.rel_path.split('\\').join('/');
    let fRoot: string | null = null;
    try { fRoot = fs.realpathSync.native(f.root); } catch { /* moved */ }
    // Only the project folder itself (an added folder is someone's other place), only text files, never Girru's own.
    if (fRoot !== root || !TEXT_FILE.test(rel) || GIRRU_FILE.test(rel) || out.some((x) => x.path === rel)) continue;
    out.push({ path: rel, root });
    if (out.length >= MAX_OWNER_FILES) break;
  }
  return out;
}

function readText(root: string, rel: string): Buffer | null {
  try { return readRegularFile(root, rel, MAX_MANAGED_FILE_BYTES).bytes; } catch { return null; }
}

/** The owner's files that hold `memory` (S1e "Where it appears", your files). */
export async function ownerFiles(ownerId: string, project: Project, memory: string, onSame?: (path: string, line: string, fileSha: string) => void): Promise<OwnerFile[]> {
  const text = withoutFactMarks(memory).trim();
  if (!text) return [];
  const out: OwnerFile[] = [];
  for (const f of await matchedFiles(ownerId, project, text)) {
    const bytes = readText(f.root, f.path);
    if (!bytes) continue;
    const hit = closestLine(bytes.toString('utf8'), text);
    if (hit && onSame && compareLine(hit.text, text) === 'same') onSame(f.path, hit.text, sha(bytes));
    out.push(hit ? { path: f.path, line: hit.line, text: hit.text.slice(0, 300), state: compareLine(hit.text, text) } : { path: f.path, line: null, text: null, state: 'mentions' });
  }
  return out;
}

// --- Update the file ---------------------------------------------------------

export interface UpdatePreview { path: string; line: number; before: string; after: string; previewHash: string }
interface UndoEntry { ownerId: string; projectId: string; path: string; before: Buffer; afterSha: string; at: number; memoryId?: string }
const undos = new Map<string, UndoEntry>();

/** The memory as one line (Markdown keeps a line per item). */
const oneLine = (t: string) => withoutFactMarks(t).replace(/\s+/g, ' ').trim().slice(0, 1000);

async function writableFile(ownerId: string, project: Project, relRaw: unknown): Promise<{ root: string; rel: string; bytes: Buffer }> {
  const rel = typeof relRaw === 'string' ? relRaw.trim() : '';
  if (!rel || !TEXT_FILE.test(rel) || GIRRU_FILE.test(rel) || rel.includes('..') || rel.startsWith('/') || rel.includes('\\')) throw new BridgeError('path must be one of the project\'s own text files', 400, 'bad_path');
  if (await isOutsideProject(ownerId, project.id)) throw new BridgeError('Girru does not change files of an outside project', 409, 'outside_project');
  const root = realFolder(project.folder);
  if (!root) throw new BridgeError('The project folder is not on this computer', 409, 'folder_not_found');
  const bytes = readText(root, rel);
  if (!bytes) throw new BridgeError(`${rel} is not a plain file Girru can read`, 409, 'could_not_write');
  return { root, rel, bytes };
}

function proposal(bytes: Buffer, lineNo: number, memory: string, rel: string): UpdatePreview {
  const lines = bytes.toString('utf8').split('\n');
  if (!Number.isInteger(lineNo) || lineNo < 1 || lineNo > lines.length) throw new BridgeError('That line is not in the file any more', 409, 'changed');
  const raw = lines[lineNo - 1].replace(/\r$/, '');
  const { prefix, text } = splitLine(raw);
  const after = oneLine(memory);
  if (!after) throw new BridgeError('The memory is empty', 400, 'invalid_request');
  if (text === after) throw new BridgeError('The file already says the same', 409, 'same');
  return { path: rel, line: lineNo, before: raw, after: `${prefix}${after}`, previewHash: sha(`${sha(bytes)}\n${lineNo}\n${after}`) };
}

/** Before → after for one line of the owner's file; nothing is written. */
export async function previewUpdate(ownerId: string, project: Project, memory: string, relRaw: unknown, lineRaw: unknown): Promise<UpdatePreview> {
  const f = await writableFile(ownerId, project, relRaw);
  return proposal(f.bytes, Number(lineRaw), memory, f.rel);
}

/** Writes the previewed line (only while the file is as previewed); returns an Undo token. */
export async function applyUpdate(ownerId: string, project: Project, memory: string, body: { path?: unknown; line?: unknown; previewHash?: unknown }, memoryId?: string): Promise<{ path: string; line: number; undo: string }> {
  const f = await writableFile(ownerId, project, body.path);
  const p = proposal(f.bytes, Number(body.line), memory, f.rel);
  if (typeof body.previewHash !== 'string' || body.previewHash !== p.previewHash) throw new BridgeError('The file or the memory changed since the preview; look again', 409, 'changed');
  const text = f.bytes.toString('utf8');
  const lines = text.split('\n');
  const cr = lines[p.line - 1].endsWith('\r') ? '\r' : '';
  lines[p.line - 1] = `${p.after}${cr}`;
  const next = lines.join('\n');
  try { safeWriteFile(f.root, f.rel, next, { expectSha256: sha(f.bytes) }); } catch (err) {
    if (err instanceof SafeFileError) throw new BridgeError(err.code === 'changed' ? 'The file changed since the preview; look again' : err.message, 409, err.code === 'changed' ? 'changed' : 'could_not_write');
    throw err;
  }
  const now = Date.now();
  for (const [k, v] of undos) if (now - v.at > UNDO_MS) undos.delete(k);
  const token = `ofu_${randomBytes(24).toString('hex')}`;
  undos.set(token, { ownerId, projectId: project.id, path: f.rel, before: f.bytes, afterSha: sha(next), at: now, memoryId });
  await audit(ownerId, 'files-written', { projectId: project.id, note: `${f.rel}: line ${p.line} updated to a memory by owner` });
  // Part 3: the line now says the same as the memory; a later change in the file comes back to Needs you.
  if (memoryId) { const { rememberLink } = await import('./owner-file-links.js'); await rememberLink(ownerId, { projectId: project.id, memoryId, path: f.rel, lineText: splitLine(p.after).text, fileSha: sha(next) }); }
  return { path: f.rel, line: p.line, undo: token };
}

/** Puts the file back as it was, while it is still as Girru wrote it. */
export async function undoUpdate(ownerId: string, project: Project, token: unknown): Promise<{ path: string }> {
  const e = typeof token === 'string' ? undos.get(token) : undefined;
  const expired = () => new BridgeError('Undo is no longer possible: the file changed since', 409, 'undo_expired');
  if (!e || e.ownerId !== ownerId || e.projectId !== project.id || Date.now() - e.at > UNDO_MS) throw expired();
  const root = realFolder(project.folder);
  if (!root) throw new BridgeError('The project folder is not on this computer', 409, 'folder_not_found');
  try { safeWriteFile(root, e.path, e.before, { expectSha256: e.afterSha }); } catch (err) {
    if (err instanceof SafeFileError) { if (err.code === 'changed') { undos.delete(token as string); throw expired(); } throw new BridgeError(err.message, 409, 'could_not_write'); }
    throw err;
  }
  undos.delete(token as string);
  // The owner put the old line back on purpose: the link made by the update goes too (no question about it later).
  if (e.memoryId) { const { forgetLink } = await import('./owner-file-links.js'); await forgetLink(ownerId, { projectId: project.id, memoryId: e.memoryId, path: e.path }); }
  await audit(ownerId, 'files-written', { projectId: project.id, note: `${e.path}: line put back by owner (undo)` });
  return { path: e.path };
}
