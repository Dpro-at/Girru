/**
 * MemorySearchProject S1e part 3 (design approved 2026-11-30): the other way,
 * an owner's file that changes comes back to Needs you.
 *
 * Girru remembers a link when a line of the owner's own file says the same as a
 * memory (seen in "Where it appears") or after "Update the file" wrote it:
 * (memory, file, the line's text, the file's hash). Night work, after reading
 * new and changed files, looks at each link whose file changed: it finds the
 * line again (closest to the remembered text) and compares it with the memory.
 *
 *   same now           the link follows the new text (nothing to ask)
 *   says something else  a proposal to update the memory with the file's line
 *                        waits in Needs you (Update the memory = approve it,
 *                        Keep the memory = reject it; History keeps the old text)
 *   line gone / unsure  nothing is asked; the link remembers the new hash
 *
 * One question per change: the link takes the new hash either way. Links of
 * memories that are gone, projects without a folder or outside projects are
 * dropped or skipped. Reads only the linked file; no file text is stored
 * beyond the one line.
 */
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { findProject } from '../../repositories/chat-conversations.js';
import { all, run, sql } from '../../repositories/sql-steps.js';
import { learn } from '../learning.js';
import { getMemoryStorage } from '../storage.js';
import { isOutsideProject } from '../project-trust.js';
import { projectDrawer } from './brief.js';
import { MAX_MANAGED_FILE_BYTES } from './managed-files.js';
import { closestLine, compareLine } from './owner-files.js';
import { readRegularFile } from './regular-file.js';

const sha = (b: string | Buffer) => createHash('sha256').update(b).digest('hex');
/** Links kept per owner (the oldest checked first are dropped beyond this). */
const MAX_LINKS = 5000;

function* ensure() {
  yield* run(`CREATE TABLE IF NOT EXISTS memory_owner_file_links (owner_id TEXT NOT NULL, project_id TEXT NOT NULL, memory_id TEXT NOT NULL, path TEXT NOT NULL,
    line_text TEXT NOT NULL, file_sha TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (owner_id, project_id, memory_id, path))`);
}

export interface OwnerFileLink { projectId: string; memoryId: string; path: string; lineText: string; fileSha: string }

/** Remember (or move) the link: this line of the owner's file says the same as the memory. */
export async function rememberLink(ownerId: string, link: OwnerFileLink): Promise<void> {
  const at = new Date().toISOString();
  await sql().tx(function* () {
    yield* ensure();
    yield* run(`INSERT INTO memory_owner_file_links (owner_id, project_id, memory_id, path, line_text, file_sha, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (owner_id, project_id, memory_id, path) DO UPDATE SET line_text = excluded.line_text, file_sha = excluded.file_sha, updated_at = excluded.updated_at`,
      ownerId, link.projectId, link.memoryId, link.path, link.lineText.slice(0, 1000), link.fileSha, at);
    yield* run(`DELETE FROM memory_owner_file_links WHERE owner_id = ? AND updated_at < (SELECT updated_at FROM memory_owner_file_links WHERE owner_id = ? ORDER BY updated_at DESC LIMIT 1 OFFSET ${MAX_LINKS})`, ownerId, ownerId);
  });
}

export async function ownerFileLinks(ownerId: string): Promise<OwnerFileLink[]> {
  return sql().tx(function* () {
    yield* ensure();
    const rows = yield* all<{ project_id: string; memory_id: string; path: string; line_text: string; file_sha: string }>(
      'SELECT project_id, memory_id, path, line_text, file_sha FROM memory_owner_file_links WHERE owner_id = ? ORDER BY updated_at', ownerId);
    return rows.map((r) => ({ projectId: r.project_id, memoryId: r.memory_id, path: r.path, lineText: r.line_text, fileSha: r.file_sha }));
  });
}

/** Forget one link (Undo of Update the file; a memory that is gone). */
export async function forgetLink(ownerId: string, l: Pick<OwnerFileLink, 'projectId' | 'memoryId' | 'path'>): Promise<void> {
  await sql().tx(function* () { yield* ensure(); yield* run('DELETE FROM memory_owner_file_links WHERE owner_id = ? AND project_id = ? AND memory_id = ? AND path = ?', ownerId, l.projectId, l.memoryId, l.path); });
}

function realFolder(folder: string | null | undefined): string | null {
  if (!folder) return null;
  try { const r = fs.realpathSync.native(folder); return fs.statSync(r).isDirectory() ? r : null; } catch { return null; }
}

export interface LinkCheck { checked: number; changed: number; proposals: number; proposalIds: string[] }

/** Night work: each linked file that changed since; a line that now says something else becomes a proposal in Needs you. */
export async function checkOwnerFileLinks(ownerId: string, opts: { shouldStop?: () => boolean } = {}): Promise<LinkCheck> {
  const out: LinkCheck = { checked: 0, changed: 0, proposals: 0, proposalIds: [] };
  const storage = getMemoryStorage();
  for (const l of await ownerFileLinks(ownerId)) {
    if (opts.shouldStop?.()) break;
    out.checked++;
    const memory = await storage.getOwned(ownerId, l.memoryId).catch(() => null);
    const project = memory ? await findProject(ownerId, l.projectId) : undefined;
    if (!memory || !project) { await forgetLink(ownerId, l); continue; }
    const root = realFolder(project.folder);
    if (!root || await isOutsideProject(ownerId, project.id)) continue;
    let bytes: Buffer;
    try { bytes = readRegularFile(root, l.path, MAX_MANAGED_FILE_BYTES).bytes; } catch { continue; }
    const fileSha = sha(bytes);
    if (fileSha === l.fileSha) continue;
    out.changed++;
    const hit = closestLine(bytes.toString('utf8'), l.lineText);
    const state = hit ? compareLine(hit.text, memory.content) : 'mentions';
    if (hit && state === 'different') {
      const r = await learn({
        userId: ownerId, actor: 'bridge:owner-files', review: true, reviewReason: 'repository-file',
        candidates: [{ content: hit.text, type: memory.type, importance: memory.importance ?? 5, drawer: projectDrawer(project), origin: 'extraction',
          replaces: { id: memory.id, content: memory.content, type: memory.type } }],
      });
      for (const p of r.proposed) { out.proposals++; out.proposalIds.push(p.id); }
    }
    // One question per change: the link follows the file (a "same" line keeps matching; a changed one is not asked again).
    await rememberLink(ownerId, { ...l, lineText: hit?.text ?? l.lineText, fileSha });
  }
  return out;
}
