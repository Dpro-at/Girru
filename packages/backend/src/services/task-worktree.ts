/**
 * Agents never change the source folder of the running Girru program (a checkout the owner runs Girru from can
 * also be a project folder). A task on such a folder works in its own git worktree, outside the program, on a
 * branch of its own; a folder that is not a git checkout is refused.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { overlapsRunningApp, worktreesRoot } from '../config/backend-root.js';

export { worktreesRoot } from '../config/backend-root.js';

const run = promisify(execFile);
export const APP_FOLDER_REFUSAL = "This folder is where Girru itself runs from, so agents can't change it. Open it as a separate copy.";

/** git without inherited GIT_* settings (a hook or a parent git would point it at another repository). */
async function git(args: string[]): Promise<string> {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));
  const { stdout } = await run('git', args, { env, timeout: 60_000, maxBuffer: 4 * 1024 * 1024, windowsHide: true });
  return stdout.trim();
}

/** The checkout's top folder, or null when `folder` is not in a git checkout. */
async function topLevel(folder: string): Promise<string | null> {
  try { const top = await git(['-C', folder, 'rev-parse', '--show-toplevel']); return top ? path.resolve(top) : null; } catch { return null; }
}

/** The first 8 safe characters of a conversation id. */
export function taskKey(key: string): string {
  const k = String(key ?? '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 8);
  if (!k) throw new Error('A task key is required');
  return k;
}

const pending = new Map<string, Promise<string>>();

/** Where the task copy of checkout `top` for `key8` lives (it may not exist yet). */
const worktreeDest = (top: string, key8: string) => path.join(worktreesRoot(), `${path.basename(top)}-${key8}`);

/** `folder`'s place inside the task copy `dest` of checkout `top`. */
function inWorktree(top: string, folder: string, dest: string): string {
  let rel: string;
  try { rel = path.relative(fs.realpathSync(top), fs.realpathSync(folder)); } catch { rel = path.relative(top, path.resolve(folder)); }
  // A folder that holds the whole checkout (rel starts with ..) works at the worktree's top.
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? path.join(dest, rel) : dest;
}

async function ensureWorktree(top: string, key8: string): Promise<string> {
  const root = worktreesRoot();
  const dest = worktreeDest(top, key8);
  const branch = `task/${key8}`;
  if (fs.existsSync(dest)) {
    const existing = await topLevel(dest);
    if (existing && fs.realpathSync(existing) === fs.realpathSync(dest)) return dest;
    throw new Error('The task copy folder is in use by something else');
  }
  fs.mkdirSync(root, { recursive: true });
  // Forget registrations of task copies whose folders are gone, so the branch can be checked out again.
  await git(['-C', top, 'worktree', 'prune']).catch(() => '');
  const hasBranch = await git(['-C', top, 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]).then(() => true, () => false);
  await git(hasBranch ? ['-C', top, 'worktree', 'add', dest, branch] : ['-C', top, 'worktree', 'add', '-b', branch, dest, 'HEAD']);
  return dest;
}

/**
 * The folder an agent works in for `folder`: unchanged unless it overlaps the running program. Then a git worktree
 * at <worktreesRoot>/<repo>-<key8> on branch task/<key8> (made from the checkout's HEAD, reused when it exists),
 * at the same place inside it. Throws APP_FOLDER_REFUSAL when the folder is not a git checkout.
 */
export async function workFolderFor(folder: string, key: string): Promise<string> {
  if (!overlapsRunningApp(folder)) return folder;
  const top = await topLevel(folder);
  if (!top) throw new Error(APP_FOLDER_REFUSAL);
  const key8 = taskKey(key);
  const id = `${top}\0${key8}`;
  let job = pending.get(id);
  if (!job) {
    job = ensureWorktree(top, key8).finally(() => pending.delete(id));
    pending.set(id, job);
  }
  return inWorktree(top, folder, await job);
}

/**
 * The folder a chat's agents work in for `folder`, read only: like workFolderFor, but it never makes a task copy.
 * When the folder overlaps the running program and its task copy does not exist yet (or is not that checkout's
 * worktree), the folder itself is returned, so a reader (Results, Changes, Files) shows the project as it is.
 */
export async function existingWorkFolderFor(folder: string, key: string): Promise<string> {
  if (!overlapsRunningApp(folder)) return folder;
  const top = await topLevel(folder);
  if (!top) return folder;
  let key8: string;
  try { key8 = taskKey(key); } catch { return folder; }
  const dest = worktreeDest(top, key8);
  if (!fs.existsSync(dest)) return folder;
  const existing = await topLevel(dest);
  try { if (!existing || fs.realpathSync(existing) !== fs.realpathSync(dest)) return folder; } catch { return folder; }
  return inWorktree(top, folder, dest);
}
