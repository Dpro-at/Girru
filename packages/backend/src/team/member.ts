/**
 * TEAM-ACCESS-01 (Mohamed, 2026-12-14: the owner's company is its own workspace on a member's computer).
 *
 * When the owner lets the member in, the member's own workspace makes a starter file for a new workspace: the server
 * sign-in, sealed for the member's own team key, so only their Girru password opens it. The company workspace opens it
 * once, keeps the sign-in in its own vault, and from then on each round:
 *   - reads the member's package (what they may open, and the keys),
 *   - forgets every project taken away, or everything once removed,
 *   - brings a new project's full copy, then the changes others wrote,
 *   - sends what the member changed, only in projects with Read and write, signed with their key.
 * Nothing of the company goes to the member's own workspace, backups or server.
 */
import { randomBytes } from 'node:crypto';
import type Database from 'better-sqlite3';
import type { OnlineFolder } from '../services/online/folder.js';
import { collectBatch, markSent } from '../services/online/changes.js';
import { bringProjectCopy, receiveTeamProject, sendTeamParts, TEAM_MAP, validProject, writerPath, type ProjectMap } from '../services/online/team-streams.js';
import { acceptCopy, acceptPart, levelOf, readMemberPackage, signPart } from '../services/online/team-access.js';
import { openFor, sealFor, signTeam, teamPublic, verifyTeam, type TeamIdentity } from './identity.js';
import { checkHandover, type Handover } from './join.js';
import { memberCheck } from './manage.js';

export const SEED_FILE = 'team-company.json';
export interface CompanySeed { v: 1; kind: 'girru-team-company'; inviteId: string; ownerId: string | null; ownerFingerprint: string; ownerName: string | null; accountId: string; memberFingerprint: string; sealed: string; sig: string }

const seedMessage = (s: Omit<CompanySeed, 'sig'>) => JSON.stringify([s.v, s.kind, s.inviteId, s.ownerId, s.ownerFingerprint, s.ownerName, s.accountId, s.memberFingerprint, s.sealed]);
const FP = /^[a-f0-9]{64}$/, ID = /^[A-Za-z0-9_-]{8,80}$/;
/** The starter file for the company workspace (made by the member's own workspace, right after Let in). */
export function makeSeed(me: TeamIdentity, accountId: string, inviteId: string, ownerId: string | null, h: Handover): CompanySeed {
  checkHandover(h);
  const clean: Handover = { v: 1, host: h.host, port: h.port, hostKey: h.hostKey, login: h.login, privateKey: h.privateKey, base: '/', owner: h.owner, ...(h.name ? { name: h.name } : {}) };
  const body = { v: 1 as const, kind: 'girru-team-company' as const, inviteId, ownerId, ownerFingerprint: h.owner, ownerName: h.name ?? null, accountId, memberFingerprint: me.fingerprint,
    sealed: sealFor(teamPublic(me.publicKey, me.fingerprint), Buffer.from(JSON.stringify(clean)), 'team-company/' + inviteId) };
  // Sealing needs only the public key, so anyone could make one: the member's own signature says it came from their workspace.
  return { ...body, sig: signTeam(me, 'company-seed', seedMessage(body)) };
}
export function checkSeed(raw: unknown): CompanySeed {
  const s = raw as CompanySeed;
  if (!s || s.v !== 1 || s.kind !== 'girru-team-company' || !ID.test(String(s.inviteId)) || !FP.test(String(s.ownerFingerprint)) || !FP.test(String(s.memberFingerprint))
    || (s.ownerName !== null && (typeof s.ownerName !== 'string' || s.ownerName.length > 80)) || typeof s.sig !== 'string' || s.sig.length > 12000 || typeof s.accountId !== 'string' || !s.accountId || typeof s.sealed !== 'string' || s.sealed.length > 20000 || (s.ownerId !== null && typeof s.ownerId !== 'string')) throw Error('team_company_invalid');
  return s;
}
/** Only the same account (same team key) opens it; the sign-in must point at the owner the file names. */
export function openSeed(me: TeamIdentity, accountId: string, seed: CompanySeed): Handover {
  if (seed.accountId !== accountId || seed.memberFingerprint !== me.fingerprint) throw Error('team_company_other_account');
  try { verifyTeam(teamPublic(me.publicKey, me.fingerprint), 'company-seed', seedMessage(seed), seed.sig); } catch { throw Error('team_company_not_yours'); }
  const h = checkHandover(JSON.parse(openFor(me, seed.sealed, 'team-company/' + seed.inviteId).toString()) as Handover);
  if (h.owner !== seed.ownerFingerprint || (h.name ?? null) !== seed.ownerName) throw Error('team_handover_not_from_owner');
  return h;
}

export interface CompanyParts {
  db: Database.Database;
  folder(): Promise<OnlineFolder>;              // the owner's server, with the member's own closed sign-in
  me: TeamIdentity;
  login: string;
  ownerFingerprint: string;
  computer: string;                             // this computer's id in the company
  removed(): Promise<boolean>;                  // the account service says removed (or left)
  map?: ProjectMap;
}
export interface CompanyRound { removed: boolean; projects: string[]; levels: Record<string, 'read' | 'write'>; forgot: string[]; brought: string[]; applied: number; sent: number }

const HELD = '_girru_team_held';
const held = (db: Database.Database) => {
  db.exec(`CREATE TABLE IF NOT EXISTS ${HELD} (project TEXT PRIMARY KEY, at INTEGER NOT NULL)`);
  return (db.prepare(`SELECT project FROM ${HELD}`).all() as { project: string }[]).map(r => r.project);
};
export const newCompanyComputer = () => 'c' + randomBytes(8).toString('hex');

export async function companyRound(p: CompanyParts): Promise<CompanyRound> {
  const map = p.map ?? TEAM_MAP, db = p.db;
  const out: CompanyRound = { removed: false, projects: [], levels: {}, forgot: [], brought: [], applied: 0, sent: 0 };
  const before = held(db);
  const folder = await p.folder();
  try {
    let pkg: Awaited<ReturnType<typeof readMemberPackage>> = null, removed = false;
    try { pkg = await readMemberPackage(folder, p.me, p.login, p.ownerFingerprint); }
    catch (e) { if (e instanceof Error && e.message === 'team_access_removed') removed = true; else throw e; }
    if (!pkg && !removed) removed = await p.removed().catch(() => false);
    const check = await memberCheck(db, removed ? null : folder, p.me, p.login, p.ownerFingerprint, removed, before, map);
    out.forgot = check.forgot;
    for (const f of check.forgot) db.prepare(`DELETE FROM ${HELD} WHERE project = ?`).run(f);
    if (check.removed || !pkg) { out.removed = check.removed; return out; }
    const entry = pkg.list.members[p.me.fingerprint];
    out.projects = Object.keys(check.keys).filter(validProject);
    for (const project of out.projects) out.levels[project] = levelOf(entry, project) === 'write' ? 'write' : 'read';
    for (const project of out.projects) {
      const keys = check.keys[project];
      if (!before.includes(project)) {
        const got = await bringProjectCopy(db, folder, project, keys, map, c => acceptCopy(c, pkg!.owner));
        if (!got) continue; // no copy yet: the owner's computer makes it at its next round
        db.prepare(`INSERT INTO ${HELD} (project, at) VALUES (?, ?) ON CONFLICT(project) DO NOTHING`).run(project, Date.now()); out.brought.push(project);
      }
      const r = await receiveTeamProject(db, folder, project, keys, writerPath(p.computer, p.login), map, (part, writer) => acceptPart(part, pkg!.list, pkg!.owner, writer));
      out.applied += r.applied;
    }
    // What the member changed here: only in projects with Read and write; the owner's server keeps them out of the rest too.
    for (let i = 0; i < 20; i++) {
      const batch = collectBatch(db);
      if (!batch) break;
      out.sent += await sendTeamParts(db, folder, batch, map, project => {
        const keys = check.keys[project];
        return keys && levelOf(entry, project) === 'write' ? { key: keys[keys.length - 1], epoch: keys.length } : null;
      }, part => signPart(p.me, part), p.login);
      markSent(db, batch.last);
    }
    return out;
  } finally { await folder.close().catch(() => undefined); }
}
