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

const inside = (child: string, parent: string) => { const r = path.relative(parent, child); return r === '' || (!!r && !r.startsWith('..') && !path.isAbsolute(r)); };
const real = (p: string) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };

/** Why this folder may not be asked for, in plain words; null when it may. `p` must be an absolute, real path. */
export function folderAskRefusal(p: string, home = os.homedir()): string | null {
  if (!path.isAbsolute(p)) return 'the folder must be a full path';
  if (p === path.parse(p).root) return 'that is the whole disk';
  if (home && p === real(home)) return 'that is your whole home folder';
  const forms = [...new Set([p, real(p)])].map(x => x.toLowerCase());
  const underHome = !!home && [p, real(p)].some(x => inside(x, real(home)) || inside(x, home));
  if (!underHome && SYSTEM.some(s => [s, real(s)].some(root => forms.some(x => inside(x, root.toLowerCase()))))) return 'that is a system folder';
  const parts = p.split(/[\\/]+/);
  for (let i = 0; i < parts.length; i++) {
    if (SECRET_PARTS.has(parts[i]) || SECRET_PARTS.has(`${parts[i]}/${parts[i + 1] ?? ''}`)) return 'that folder holds keys or passwords';
  }
  if (protectedDataDirs().some(d => inside(p, d) || inside(d, p))) return 'that folder holds Girru’s own data';
  return null;
}
