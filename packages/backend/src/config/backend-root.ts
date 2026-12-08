/**
 * MACAPP-01: the folder the backend program itself lives in (packages/backend, or
 * <Girru.app>/Contents/Resources/payload/backend), found from this file, never from the
 * working folder. Parts that ship with the program (extensions, skills) are read from
 * here, so they load the same in a dev run, the test copy and the installed app, where
 * the working folder is the data folder's parent.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { dataPath } from './data-root.js';
import { fileURLToPath } from 'node:url';

/** src/config (or dist/config) -> the backend package folder. */
export const BACKEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const backendPath = (...parts: string[]): string => path.join(BACKEND_ROOT, ...parts);
/** The extensions folder: next to the program; GIRRU_EXTENSIONS_DIR (absolute) points tests at their own. */
export function extensionsRoot(): string {
  const env = (process.env.GIRRU_EXTENSIONS_DIR ?? '').trim();
  return env && path.isAbsolute(env) ? path.resolve(env) : backendPath('extensions');
}

/** APPS-06: apps added from the Girru Store live in the data folder, never next to the program. */
export const installedAppsRoot = (): string => dataPath('apps');
/** Both places extensions load from: those that ship with the program, then those added from the Store. */
export const extensionRoots = (): string[] => [extensionsRoot(), installedAppsRoot()];
/** The folder that holds an extension's own folder: the program's when it ships with it, else the Store's. */
export function extensionBase(id: string): string {
  // Compared with the folder names on disk: the asked-for id never becomes a path here.
  let shipped: string[] = [];
  try { shipped = fs.readdirSync(extensionsRoot()); } catch { /* no extensions folder */ }
  return shipped.includes(id) ? extensionsRoot() : installedAppsRoot();
}
/** The folder of an app added from the Girru Store, by the name found on disk (null when there is none). */
export function installedAppDir(id: string): string | null {
  let names: string[] = [];
  try { names = fs.readdirSync(installedAppsRoot()); } catch { return null; }
  const name = names.find((n) => n === id && !n.startsWith('.'));
  return name ? path.join(installedAppsRoot(), name) : null;
}

const foldCase = (x: string): string => (process.platform === 'darwin' || process.platform === 'win32' ? x.toLowerCase() : x);
/** The real path of `p`; for a path that does not exist yet, its nearest existing parent resolved plus the rest. */
function realOrNearest(p: string): string {
  let cur = path.resolve(p);
  const rest: string[] = [];
  for (;;) {
    try { return path.join(fs.realpathSync(cur), ...rest); } catch { /* walk up */ }
    const parent = path.dirname(cur);
    if (parent === cur) return path.resolve(p);
    rest.unshift(path.basename(cur));
    cur = parent;
  }
}
function within(child: string, parent: string): boolean {
  const c = foldCase(child), d = foldCase(parent);
  if (c === d) return true;
  const rel = path.relative(d, c);
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/**
 * The source folder of the running Girru program: GIRRU_APP_ROOT (absolute) when set, else the git checkout that
 * holds the backend (a dev run from source), else the installed payload folder (the backend's parent).
 * Agents must never change files here: the program would break while it runs.
 */
export function appSourceRoot(): string {
  const env = (process.env.GIRRU_APP_ROOT ?? '').trim();
  if (env && path.isAbsolute(env)) return path.resolve(env);
  let cur = BACKEND_ROOT;
  for (;;) {
    if (fs.existsSync(path.join(cur, '.git'))) return cur;
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return path.dirname(BACKEND_ROOT);
}

/** True when `p` is inside the running program's source folder, or holds it (links followed on both sides). */
export function overlapsRunningApp(p: string): boolean {
  if (typeof p !== 'string' || !p || p.includes('\0')) return false;
  const app = realOrNearest(appSourceRoot());
  const target = realOrNearest(p);
  return within(target, app) || within(app, target);
}

/** True when `p` is `parent` or inside it (links followed on both sides). */
export function isWithinFolder(p: string, parent: string): boolean {
  return within(realOrNearest(p), realOrNearest(parent));
}

/** Where task copies (git worktrees) of the program's own checkout are made: GIRRU_WORKTREES_DIR (absolute) or ~/.girru/worktrees. */
export function worktreesRoot(): string {
  const env = (process.env.GIRRU_WORKTREES_DIR ?? '').trim();
  return env && path.isAbsolute(env) ? path.resolve(env) : path.join(os.homedir(), '.girru', 'worktrees');
}
