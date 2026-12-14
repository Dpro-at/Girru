/**
 * TEAM-ACCESS-01 (board ST2t): changing what a member can open, taking a project away, removing a member, and the
 * member's computer forgetting what it lost.
 *
 *  - Lowering Read and write → Read: their write folder closes; no new key is needed (they could already read).
 *  - Taking a project away: that project alone gets a new key; everyone else who has it gets the new key too; the
 *    member's package no longer holds it, so their computer forgets the project's rows.
 *  - Remove from team: every project of theirs gets a new key, their login and package go, the service marks them
 *    removed, and their computers forget all of the company's work. What they wrote stays, with their name.
 * Honest limit (written on the sheet): what they already saw or copied cannot be taken back.
 */
import type Database from 'better-sqlite3';
import type { OnlineFolder } from '../services/online/folder.js';
import type { TeamIdentity } from './identity.js';
import { COMPANY, loadProjectKeys, newEpoch, saveProjectKeys, TEAM_MAP, validProject, wipeProject, type ProjectKeys, type ProjectMap } from '../services/online/team-streams.js';
import { open, seal } from '../services/online/seal.js';
import { accessFile, levelOf, projectsOf, readMemberPackage, sendMemberPackage, type AccessList, type Level } from '../services/online/team-access.js';
import { ACCESS_FILE, type Access } from './join.js';

export interface ManageParts {
  db: Database.Database;
  service(op: string, payload: unknown): Promise<any>;
  identity(password: string): Promise<TeamIdentity>;
  workKey(password: string): Promise<Buffer>;
  folder(): Promise<OnlineFolder>;
  setLogin(login: string, sshPublicKey: string | null, projects: Record<string, Level>): Promise<void>;
  removeLogin(login: string): Promise<void>;
}

const known = (db: Database.Database) => (db.prepare('SELECT id FROM chat_projects').all() as { id: string }[]).map(r => r.id).filter(validProject);
function levels(entry: AccessList['members'][string], all: string[]): Record<string, Level> {
  return Object.fromEntries(projectsOf(entry, all).map(p => [p, levelOf(entry, p)!]));
}
/** Every member's package again, with the keys of the projects they have now (all epochs, so older files still open). */
async function handOut(folder: OnlineFolder, me: TeamIdentity, list: AccessList, keys: ProjectKeys, all: string[], only?: Set<string>) {
  for (const [fp, m] of Object.entries(list.members)) {
    if (only && !only.has(fp)) continue;
    const theirs: Record<string, string[]> = {};
    for (const p of projectsOf(m, all)) if (keys.projects[p]) theirs[p] = [...keys.projects[p].keys];
    await sendMemberPackage(folder, me, list, fp, theirs);
  }
}
async function load(o: ManageParts, password: string) {
  const me = await o.identity(password), work = await o.workKey(password), folder = await o.folder();
  const data = await folder.get(ACCESS_FILE);
  if (!data) throw Error('team_member_unknown');
  const list = open<AccessList>(work, ACCESS_FILE, data);
  if (list.owner !== me.publicKey) throw Error('team_access_owner');
  return { me, work, folder, list, keys: await loadProjectKeys(folder, work), all: known(o.db) };
}

/** Change what one member can open (inspector: All / Chosen, a project's eye or pencil, ✕ take away, + add a project). */
export async function changeAccess(o: ManageParts, memberFp: string, access: Access, password: string): Promise<{ newKeys: string[] }> {
  const { me, work, folder, list, keys, all } = await load(o, password);
  const entry = list.members[memberFp];
  if (!entry) throw Error('team_member_unknown');
  const lvl = (l: unknown) => l === 'read' || l === 'write';
  if ((access.all !== null && !lvl(access.all)) || Object.entries(access.projects).some(([p, l]) => !validProject(p) || p === COMPANY || !lvl(l))) throw Error('team_access_invalid');
  const next = { ...entry, all: access.all, projects: access.all ? {} : { ...access.projects }, since: Date.now() };
  if (!next.all && !Object.keys(next.projects).length) throw Error('team_access_empty');
  const before = new Set(projectsOf(entry, all)), after = new Set(projectsOf(next, all));
  const lost = [...before].filter(p => !after.has(p));
  for (const p of lost) if (keys.projects[p]) newEpoch(keys, p);
  for (const p of after) if (!keys.projects[p]) newEpoch(keys, p);
  await saveProjectKeys(folder, work, keys);
  list.members[memberFp] = next; list.version += 1; list.at = Date.now();
  await o.setLogin(entry.login, null, levels(next, all));
  await folder.put(ACCESS_FILE, seal(work, ACCESS_FILE, list));
  // Everyone who shares any of the member's projects (before or after), and the member, get the new list: so nobody
  // keeps accepting writes the member may no longer make.
  const theirs = [...new Set([...before, ...after])];
  const touched = new Set([memberFp, ...Object.entries(list.members).filter(([, m]) => theirs.some(p => levelOf(m, p))).map(([fp]) => fp)]);
  await handOut(folder, me, list, keys, all, touched);
  return { newKeys: lost };
}

/** Remove from team (inspector trash icon). The login goes first: it is the main lock. */
export async function removeMember(o: ManageParts, memberFp: string, inviteId: string, password: string): Promise<{ newKeys: string[] }> {
  const { me, work, folder, list, keys, all } = await load(o, password);
  const entry = list.members[memberFp];
  if (!entry) throw Error('team_member_unknown');
  await o.removeLogin(entry.login);
  const lost = projectsOf(entry, all).filter(p => keys.projects[p]);
  for (const p of lost) newEpoch(keys, p);
  await saveProjectKeys(folder, work, keys);
  delete list.members[memberFp]; list.version += 1; list.at = Date.now();
  await folder.put(ACCESS_FILE, seal(work, ACCESS_FILE, list));
  await folder.remove(accessFile(entry.login)).catch(() => undefined);
  await handOut(folder, me, list, keys, all, new Set(Object.entries(list.members).filter(([, m]) => lost.some(p => levelOf(m, p))).map(([fp]) => fp)));
  await o.service('team.remove', { inviteId, confirmed: true });
  return { newKeys: lost };
}

/* ---------- the member's computer ---------- */

/**
 * Check what this computer may still open; forget every project it lost, or all of it when removed. `held` are the
 * projects whose rows are on this computer now. Returns the keys to read with (none when removed).
 */
export async function memberCheck(db: Database.Database, folder: OnlineFolder | null, me: TeamIdentity, login: string, ownerFingerprint: string,
  removed: boolean, held: string[], map: ProjectMap = TEAM_MAP): Promise<{ removed: boolean; forgot: string[]; keys: Record<string, Buffer[]> }> {
  let pkg: Awaited<ReturnType<typeof readMemberPackage>> = null;
  if (!removed && folder) {
    try { pkg = await readMemberPackage(folder, me, login, ownerFingerprint); }
    catch (e) { if (e instanceof Error && e.message === 'team_access_removed') removed = true; else throw e; }
  }
  // No package and the service says removed (or the package says so): forget everything of this company.
  if (removed) { for (const p of held) wipeProject(db, p, map); return { removed: true, forgot: held, keys: {} }; }
  if (!pkg) return { removed: false, forgot: [], keys: {} };
  const forgot = held.filter(p => !pkg!.keys[p]);
  for (const p of forgot) wipeProject(db, p, map);
  return { removed: false, forgot, keys: pkg.keys };
}
