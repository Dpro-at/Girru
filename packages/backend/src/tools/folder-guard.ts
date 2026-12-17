/**
 * CHAT-FOLDER-ASK-01 (CH15): folders an agent may never ask to add to a project — the disk root, the home folder
 * itself, system folders, folders that hold keys or passwords, and Girru's own data. Checked on the real path
 * (links followed), before the owner ever sees a request, and again when the owner allows it.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { protectedDataDirs } from '../config/data-root.js';

const SYSTEM = ['/System', '/Library', '/bin', '/sbin', '/usr', '/etc', '/private', '/var', '/opt', '/dev', '/proc', '/sys', '/boot', '/root', '/Applications', 'C:\\Windows', 'C:\\Program Files', 'C:\\Program Files (x86)', 'C:\\ProgramData'];
/** Folder names that hold keys, passwords or tokens, anywhere in the path. */
const SECRET_PARTS = new Set(['.ssh', '.gnupg', '.aws', '.azure', '.kube', '.docker', '.config/gcloud', 'Keychains', '.password-store', 'encryption', '.girru', '.girru-dev-real', '.agent-player']);

/** Under the home folder: key folders and the whole app-config folders (autostart, keychains, tokens live there). */
const HOME_SECRETS = ['.ssh', '.gnupg', '.aws', '.azure', '.kube', '.docker', '.config', '.password-store', 'Library', 'AppData', '.girru', '.girru-dev-real', '.agent-player'];
/** Inside an added write folder, these parts are never written by the file tools. */
export const NEVER_WRITE_PARTS = new Set([...SECRET_PARTS, '.git']);

const inside = (child: string, parent: string) => { const r = path.relative(parent, child); return r === '' || (!!r && !r.startsWith('..') && !path.isAbsolute(r)); };
const real = (p: string) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };

/** Why this folder may not be asked for, in plain words; null when it may. `p` must be an absolute, real path. */
export function folderAskRefusal(p: string, home = os.homedir()): string | null {
  if (!path.isAbsolute(p)) return 'the folder must be a full path';
  if (p === path.parse(p).root) return 'that is the whole disk';
  if (home && [home, real(home)].some(h => p === h || inside(h, p))) return 'that is your whole home folder';
  const forms = [...new Set([p, real(p)])].map(x => x.toLowerCase());
  const underHome = !!home && [p, real(p)].some(x => inside(x, real(home)) || inside(x, home));
  if (!underHome && SYSTEM.some(s => [s, real(s)].some(root => forms.some(x => inside(x, root.toLowerCase()))))) return 'that is a system folder';
  const parts = p.split(/[\\/]+/);
  for (let i = 0; i < parts.length; i++) {
    if (SECRET_PARTS.has(parts[i]) || SECRET_PARTS.has(`${parts[i]}/${parts[i + 1] ?? ''}`)) return 'that folder holds keys or passwords';
  }
  // A folder that holds a key folder or the app-config folders is refused too, not only one inside them.
  if (home && HOME_SECRETS.some(s => [path.join(home, s), path.join(real(home), s)].some(x => inside(x, p) || forms.includes(x.toLowerCase())))) return 'that folder holds keys, passwords or app settings';
  if (protectedDataDirs().some(d => inside(p, d) || inside(d, p))) return 'that folder holds Girru’s own data';
  return null;
}

/**
 * R40 (What Mind can reach): may Mind read this path anywhere in the owner's home folder? Never key or password
 * folders, the app-config folders (Library, .config, AppData: Keychain and tokens live there), Girru's own data,
 * or anything outside this user's home (other people's folders, system folders). `p` must be absolute; the
 * real path (links followed) is checked too. Returns why not, or null when it may. Files are checked again by
 * the file sandbox (.env, keys, databases).
 */
export function homeReadRefusal(p: string, home = os.homedir()): string | null {
  if (!home || !path.isAbsolute(p)) return 'the path must be a full path in your home folder';
  const rh = real(home), rp = real(p);
  if (!(inside(rp, rh) && (inside(p, home) || inside(p, rh)))) return 'that is outside your home folder';
  for (const x of [p, rp]) {
    const parts = x.split(/[\\/]+/);
    for (let i = 0; i < parts.length; i++) if (SECRET_PARTS.has(parts[i]) || SECRET_PARTS.has(`${parts[i]}/${parts[i + 1] ?? ''}`)) return 'that folder holds keys or passwords';
  }
  if (HOME_SECRETS.some(s => [path.join(home, s), path.join(rh, s)].some(x => inside(p, x) || inside(rp, x)))) return 'that folder holds keys, passwords or app settings';
  if (protectedDataDirs().some(d => inside(rp, d) || inside(p, d))) return 'that folder holds Girru’s own data';
  return null;
}
/** R40: a folder that holds key folders, app-config folders or Girru's data inside it (a search there would walk into them). */
export function holdsSecretFolders(p: string, home = os.homedir()): boolean {
  const rp = real(p);
  return HOME_SECRETS.some(s => [path.join(home, s), path.join(real(home), s)].some(x => inside(x, rp) || inside(x, p))) || protectedDataDirs().some(d => inside(d, rp) || inside(d, p));
}
