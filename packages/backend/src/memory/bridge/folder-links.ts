/**
 * MEM-SYNC-02 (Mohamed, 2026-12-08: "link them automatically, with Undo").
 *
 * A Girru project without a folder gets the project folder Girru found on this
 * computer when the names match and exactly one found folder has that name.
 * Then the coding apps' project files (AGENTS.md, CLAUDE.md, GEMINI.md) can
 * carry the project's memory. Every link is kept; Undo takes the folder off the
 * project again, stops the files and takes Girru's sections out of them, and
 * the project is never linked by itself again.
 *
 * Never: a folder that is already another project's, copies and worktrees,
 * archives, the home folder or a drive. Outside projects (REPO-TRUST-01) are
 * linked like any other but get no files (the bridge skips them).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { q } from '../../repositories/sql-steps.js';
import { findProject, listProjects, patchProject } from '../../repositories/chat-conversations.js';
import { patchFolder } from './store.js';
import { removeGirruSections } from './managed-files.js';

export interface FolderLink { projectId: string; folder: string; linkedAt: string }

/** Copies, worktrees, archives and other people's code: never a project's own folder. */
const NOT_A_PROJECT = /(^|\/)(\.claude\/worktrees|\.local-runtime|node_modules|vendor|[^/]*-archive[^/]*|archives?|backups?|worktrees|[^/]*-wt|external|third[_-]party|examples?|fixtures?|tmp|\.Trash)(\/|$)/i;
const key = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

let ready: Promise<void> | undefined;
function init() {
  return ready ??= q.run(`CREATE TABLE IF NOT EXISTS memory_bridge_folder_links (owner_id TEXT NOT NULL, project_id TEXT NOT NULL, folder TEXT NOT NULL,
    linked_at TEXT NOT NULL, undone_at TEXT, PRIMARY KEY (owner_id, project_id))`).then(() => undefined).catch((e) => { ready = undefined; throw e; });
}

/** The project folders discovery found for this owner (memory folders and project roots). */
async function foundFolders(ownerId: string): Promise<string[]> {
  const rows = await q.all<{ root: string }>(`SELECT root FROM discovery_computer_roots WHERE user_id = ?
    UNION SELECT root FROM discovery_items WHERE user_id = ? AND root IS NOT NULL`, ownerId, ownerId).catch(() => [] as { root: string }[]);
  return [...new Set(rows.map((r) => r.root))];
}

/**
 * Links each project without a folder to the one found folder with its name.
 * `found` is for tests; by default the folders discovery found. Returns the linked project ids.
 */
export async function linkProjectFolders(ownerId: string, found?: string[]): Promise<string[]> {
  await init();
  const home = fs.realpathSync.native(os.homedir());
  const projects = await listProjects(ownerId);
  const taken = new Set(projects.map((p) => p.folder).filter((f): f is string => !!f).map((f) => path.resolve(f)));
  const decided = new Set((await q.all<{ project_id: string }>('SELECT project_id FROM memory_bridge_folder_links WHERE owner_id = ?', ownerId)).map((r) => r.project_id));
  const byName = new Map<string, string[]>();
  for (const raw of found ?? await foundFolders(ownerId)) {
    const folder = path.resolve(raw);
    if (NOT_A_PROJECT.test(folder.split(path.sep).join('/')) || folder === home || folder === path.parse(folder).root || taken.has(folder)) continue;
    let st: fs.Stats; try { st = fs.lstatSync(folder); } catch { continue; }
    if (!st.isDirectory() || st.isSymbolicLink()) continue;
    const k = key(path.basename(folder));
    if (k) byName.set(k, [...new Set([...(byName.get(k) ?? []), folder])]);
  }
  const linked: string[] = [];
  const used = new Set<string>();
  for (const p of projects) {
    if (p.folder || decided.has(p.id)) continue;
    const names = [...new Set([key(p.name), key(p.slug)])].filter(Boolean);
    const matches = [...new Set(names.flatMap((n) => byName.get(n) ?? []))];
    // Two folders with the name, or a folder another project just got: the owner links it by hand.
    if (matches.length !== 1 || used.has(matches[0])) continue;
    const projectsWithName = projects.filter((o) => !o.folder && names.some((n) => n === key(o.name) || n === key(o.slug)));
    if (projectsWithName.length !== 1) continue;
    let folder: string;
    try {
      folder = (await patchProject(ownerId, p.id, { folder: matches[0] }))?.folder ?? matches[0];
    } catch { continue; } // the folder check said no (gone, a file, the home folder)
    used.add(matches[0]);
    await q.run('INSERT INTO memory_bridge_folder_links (owner_id, project_id, folder, linked_at, undone_at) VALUES (?, ?, ?, ?, NULL)',
      ownerId, p.id, folder, new Date().toISOString());
    linked.push(p.id);
  }
  return linked;
}

/** The folders Girru linked by itself and that were not undone. */
export async function folderLinks(ownerId: string): Promise<FolderLink[]> {
  await init();
  return (await q.all<{ project_id: string; folder: string; linked_at: string }>('SELECT project_id, folder, linked_at FROM memory_bridge_folder_links WHERE owner_id = ? AND undone_at IS NULL ORDER BY linked_at', ownerId))
    .map((r) => ({ projectId: r.project_id, folder: r.folder, linkedAt: r.linked_at }));
}

/**
 * Undo one automatic link: the project has no folder again (only when it still has the
 * linked one), its files stop, Girru's sections leave them, and it is not linked again.
 */
export async function undoFolderLink(ownerId: string, projectId: string): Promise<{ undone: boolean; filesChanged: number }> {
  await init();
  const link = await q.one<{ folder: string }>('SELECT folder FROM memory_bridge_folder_links WHERE owner_id = ? AND project_id = ? AND undone_at IS NULL', ownerId, projectId);
  if (!link) return { undone: false, filesChanged: 0 };
  const p = await findProject(ownerId, projectId);
  let filesChanged = 0;
  if (p?.folder && path.resolve(p.folder) === path.resolve(link.folder)) {
    await patchFolder(ownerId, projectId, { filesEnabled: false });
    try { filesChanged = removeGirruSections(link.folder); } catch { /* the folder is gone or not ours to touch */ }
    await patchProject(ownerId, projectId, { folder: null });
  }
  await q.run('UPDATE memory_bridge_folder_links SET undone_at = ? WHERE owner_id = ? AND project_id = ?', new Date().toISOString(), ownerId, projectId);
  return { undone: true, filesChanged };
}
