/**
 * TEAM-ACCESS-01 (board ST2t): who may open which project, and how a member's computer gets the project keys.
 *
 *  - The access list (member → projects → Read or Read and write, or All projects) is made and signed on the owner's
 *    computer with the owner's team key. Each member gets the list sealed for their own account key in
 *    `team/m/<login>/access.lock`, together with the project keys they were given (every epoch they may read).
 *  - Every file in a project stream carries who wrote it (`by`, a team key fingerprint) and that writer's signature.
 *    A computer applies it only when the signature is good and the writer is the owner, or a member whose signed
 *    entry gives Read and write on that project. A member's file signed after their access changed is refused.
 *  - Nothing here touches the network; the folder is the owner's server.
 */
import { createHash } from 'node:crypto';
import type { OnlineFolder } from './folder.js';
import type { ProjectCopy, TeamBatch } from './team-streams.js';
import { COMPANY, validProject } from './team-streams.js';
import { openFor, sealFor, signTeam, teamPublic, verifyTeam, type TeamIdentity, type TeamPublic } from '../../team/identity.js';

export type Level = 'read' | 'write';
export interface MemberEntry {
  login: string;            // the member's closed server login and folder name
  name: string;             // the name the owner gave (for the list only)
  publicKey: string;        // the member's team public key (fingerprint checked against the account service)
  all: Level | null;        // All projects (includes projects made later and company rows), or null for chosen ones
  projects: Record<string, Level>;
  since: number;            // when this entry last changed: a member's files signed before it still count
}
export interface AccessList { v: 1; version: number; at: number; owner: string; members: Record<string, MemberEntry> }
export interface SignedAccess { list: AccessList; sig: string }
export interface MemberPackage { v: 1; access: SignedAccess; keys: Record<string, string[]> }

const LOGIN_RE = /^gt[a-z0-9]{6,14}$/;
/** In the member's own folder; only the owner's login writes it, only that member's login reads it. */
export const accessFile = (login: string) => `team/m/${login}/pkg/access.lock`;
export const validLogin = (login: unknown): login is string => typeof login === 'string' && LOGIN_RE.test(login);
const canonical = (v: unknown): string => JSON.stringify(v, (_k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(k => [k, x[k]])) : x);

/** The level a member has on a project now, or null. */
export function levelOf(entry: MemberEntry | undefined, project: string): Level | null {
  if (!entry) return null;
  if (entry.all) return entry.all;
  if (project === COMPANY) return null;
  return entry.projects[project] ?? null;
}
/** Every project of a member that the owner's computer knows, for handing out keys. */
export function projectsOf(entry: MemberEntry, known: string[]): string[] {
  return entry.all ? [...new Set([...known, COMPANY])] : Object.keys(entry.projects).filter(validProject);
}

export function signAccess(owner: TeamIdentity, list: AccessList): SignedAccess {
  if (list.owner !== owner.publicKey) throw Error('team_access_owner');
  for (const [fp, m] of Object.entries(list.members)) {
    if (!validLogin(m.login) || teamPublic(m.publicKey).fingerprint !== fp) throw Error('team_access_invalid');
    for (const [p, l] of Object.entries(m.projects)) if (!validProject(p) || (l !== 'read' && l !== 'write')) throw Error('team_access_invalid');
  }
  return { list, sig: signTeam(owner, 'access', canonical(list)) };
}
/** Checks the owner's signature; `ownerFingerprint` comes from the account service (team.claim / team.memberships). */
export function verifyAccess(signed: SignedAccess, ownerFingerprint: string): { list: AccessList; owner: TeamPublic } {
  const owner = teamPublic(signed?.list?.owner, ownerFingerprint);
  verifyTeam(owner, 'access', canonical(signed.list), signed.sig);
  if (signed.list.v !== 1 || !Number.isSafeInteger(signed.list.version)) throw Error('team_access_invalid');
  return { list: signed.list, owner };
}

/** The owner's computer: seal the member's package (their part of the list and their project keys) for their account. */
export async function sendMemberPackage(folder: OnlineFolder, owner: TeamIdentity, list: AccessList, memberFp: string, keys: Record<string, string[]>): Promise<void> {
  const entry = list.members[memberFp];
  if (!entry) throw Error('team_member_unknown');
  // A member sees only the entries that share a project with them (to check their files), never the rest of the team.
  const theirs = new Set(Object.keys(keys));
  const members = Object.fromEntries(Object.entries(list.members).filter(([fp, m]) => fp === memberFp || m.all || Object.keys(m.projects).some(p => theirs.has(p) || entry.all)));
  const pkg: MemberPackage = { v: 1, access: signAccess(owner, { ...list, members }), keys };
  const to = teamPublic(entry.publicKey, memberFp);
  await folder.put(accessFile(entry.login), Buffer.from(sealFor(to, Buffer.from(JSON.stringify(pkg)), 'team-package/' + entry.login)));
}
/** The member's computer: open its package and check the owner's signature. */
export async function readMemberPackage(folder: OnlineFolder, me: TeamIdentity, login: string, ownerFingerprint: string): Promise<{ list: AccessList; owner: TeamPublic; keys: Record<string, Buffer[]> } | null> {
  if (!validLogin(login)) throw Error('team_access_invalid');
  const data = await folder.get(accessFile(login));
  if (!data) return null;
  const pkg = JSON.parse(openFor(me, data.toString(), 'team-package/' + login).toString()) as MemberPackage;
  const { list, owner } = verifyAccess(pkg.access, ownerFingerprint);
  if (!list.members[me.fingerprint]) throw Error('team_access_removed');
  const keys: Record<string, Buffer[]> = {};
  for (const [p, ks] of Object.entries(pkg.keys ?? {})) if (validProject(p) && levelOf(list.members[me.fingerprint], p)) keys[p] = ks.map(k => Buffer.from(k, 'base64url'));
  return { list, owner, keys };
}

/* ---------- signed stream files ---------- */

const partDigest = (part: TeamBatch) => createHash('sha256').update(canonical({ ...part, sig: undefined })).digest('hex');
/** Sign one project-stream file as this account (owner or member). */
export function signPart(me: TeamIdentity, part: TeamBatch): TeamBatch {
  const out = { ...part, by: me.fingerprint, signedAt: Date.now() };
  return { ...out, sig: signTeam(me, 'part', partDigest(out)) };
}
/** Should this file be applied here? Good signature, and the writer may write in this project. */
export function acceptPart(part: TeamBatch, list: AccessList, owner: TeamPublic, writer: string): boolean {
  if (typeof part.sig !== 'string' || typeof part.by !== 'string') return false;
  // The folder must match the signer: the owner's computers write outside member folders, a member only in their own.
  const entry0 = list.members[part.by];
  if (part.by === owner.fingerprint ? writer.includes('/') : !entry0 || !writer.startsWith(entry0.login + '/')) return false;
  const signer = part.by === owner.fingerprint ? owner : teamPublic(entry0!.publicKey, part.by);
  try { verifyTeam(signer, 'part', partDigest(part), part.sig); } catch { return false; }
  if (signer === owner) return true;
  const entry = list.members[part.by];
  return levelOf(entry, part.project) === 'write' && typeof part.signedAt === 'number' && part.signedAt >= entry.since;
}

/** A project's full copy is the owner's alone: signed by the owner, checked against the owner's key. */
const copyDigest = (copy: ProjectCopy) => createHash('sha256').update(canonical({ ...copy, sig: undefined })).digest('hex');
export function signCopy(owner: TeamIdentity, copy: ProjectCopy): ProjectCopy {
  const out = { ...copy, by: owner.fingerprint };
  return { ...out, sig: signTeam(owner, 'copy', copyDigest(out)) };
}
export function acceptCopy(copy: ProjectCopy, owner: TeamPublic): boolean {
  if (copy.by !== owner.fingerprint || typeof copy.sig !== 'string') return false;
  try { verifyTeam(owner, 'copy', copyDigest(copy), copy.sig); return true; } catch { return false; }
}
