/**
 * TEAM-ACCESS-01 (board ST2t): inviting a person by a one-person link and letting them in.
 *
 * Owner:  invite → the link (the secret stays on this computer) → the person opens it → the owner picks the 2-digit
 *         number the person reads out (a wrong pick closes the link for good) → the Girru password → Let in: the
 *         person's closed login on the owner's server, their project keys and access list, the projects' full copies,
 *         and a handover sealed for their account (where the server is and their login's key) through the service.
 * Person: open the link (their own Girru password opens their team key) → their number → wait → the handover.
 *
 * Everything that reaches the outside goes through the injected parts, so this file is tested without a network.
 */
import type Database from 'better-sqlite3';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { OnlineFolder } from '../services/online/folder.js';
import { claimCheck, claimProof, inviteLink, inviteNumber, newInviteSecret, numberChoices, openFor, parseInviteLink, sealFor, teamPublic, type TeamIdentity } from './identity.js';
import { COMPANY, currentKey, loadProjectKeys, saveProjectKeys, sendProjectCopy, TEAM_MAP, validProject, type ProjectMap } from '../services/online/team-streams.js';
import { open, seal } from '../services/online/seal.js';
import { projectsOf, sendMemberPackage, signCopy, type AccessList, type Level } from '../services/online/team-access.js';

export const ACCESS_FILE = 'team/o/access.lock';
const INVITES = '_girru_team_invites';
const JOINS = '_girru_team_joins';

export interface Access { all: Level | null; projects: Record<string, Level> }
/** Where the person's computer finds the owner's server, and the key of their closed login there. */
/** The shape every handover must have before anything connects with it. */
export function checkHandover(h: Handover): Handover {
  if (!h || h.v !== 1 || typeof h.host !== 'string' || !/^[A-Za-z0-9.:-]{1,253}$/.test(h.host) || !Number.isInteger(h.port) || h.port < 1 || h.port > 65535 || h.base !== '/'
    || typeof h.hostKey !== 'string' || !HOST_KEY_RE.test(h.hostKey) || !/^gt[a-z0-9]{6,14}$/.test(h.login) || typeof h.privateKey !== 'string' || typeof h.owner !== 'string' || (h.name !== undefined && (typeof h.name !== 'string' || h.name.length > 80))) throw Error('team_handover_invalid');
  return h;
}
export interface Handover { v: 1; host: string; port: number; hostKey: string; login: string; privateKey: string; base: '/'; owner: string; name?: string; mac?: string }
/** Made with the link secret, which only the owner's computer and the person's have (never the service). */
const handoverMac = (secret: Buffer, h: Handover) => createHmac('sha256', secret).update('girru-team-handover:' + JSON.stringify({ ...h, mac: undefined })).digest('hex');
const HOST_KEY_RE = /^[A-Za-z0-9+/=:_.-]{8,200}$/;

export interface OwnerParts {
  /** The owner's own name, shown to the member as "<name>'s company" (inside the sealed, signed handover). */
  ownerName?: string;
  db: Database.Database;                                        // this computer's own database (projects, rows to copy)
  computer: string;                                             // this computer's online id
  service(op: string, payload: unknown): Promise<any>;          // account service team.* (AccountRuntime.team)
  identity(password: string): Promise<TeamIdentity>;            // the owner's team key, opened with the Girru password
  workKey(password: string): Promise<Buffer>;                   // the key of the work online
  folder(): Promise<OnlineFolder>;                              // the online folder, as girru-online
  server(): Promise<{ host: string; port: number; hostKey: string | null }>;
  setLogin(login: string, sshPublicKey: string | null, projects: Record<string, Level>): Promise<void>; // team-server.ts, with an admin sign-in
  sshKeys(comment: string): Promise<{ publicKey: string; privateKey: string }>;
  map?: ProjectMap;
}

function ensure(db: Database.Database) {
  db.exec(`CREATE TABLE IF NOT EXISTS ${INVITES} (id TEXT PRIMARY KEY, secret TEXT NOT NULL, name TEXT NOT NULL, access TEXT NOT NULL, choices TEXT, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS ${JOINS} (id TEXT PRIMARY KEY, secret TEXT NOT NULL, owner TEXT, at INTEGER NOT NULL)`);
}
function checkAccess(a: Access): Access {
  const level = (l: unknown) => l === 'read' || l === 'write';
  if (!a || (a.all !== null && !level(a.all)) || typeof a.projects !== 'object' || !a.projects) throw Error('team_access_invalid');
  const projects = Object.entries(a.projects);
  if (projects.length > 500 || projects.some(([p, l]) => !validProject(p) || p === COMPANY || !level(l))) throw Error('team_access_invalid');
  if (a.all === null && !projects.length) throw Error('team_access_empty');
  return { all: a.all, projects: a.all ? {} : Object.fromEntries(projects) };
}
const NAME = (n: unknown) => { if (typeof n !== 'string' || !n.trim() || n.length > 60) throw Error('team_name_invalid'); return n.trim(); };

/* ---------- owner ---------- */

/** Make the link (sheet "Invite"). The secret is kept on this computer only, until the person is let in or it ends. */
export async function makeInvite(o: OwnerParts, name: unknown, access: Access): Promise<{ inviteId: string; link: string; expiresAt: number }> {
  ensure(o.db);
  const n = NAME(name), a = checkAccess(access), secret = newInviteSecret();
  const r = await o.service('team.invite', { claimCheck: claimCheck(secret) });
  o.db.prepare(`INSERT INTO ${INVITES} (id, secret, name, access, choices, at) VALUES (?, ?, ?, ?, NULL, ?)`).run(r.inviteId, secret.toString('base64url'), n, JSON.stringify(a), Date.now());
  return { inviteId: r.inviteId, link: inviteLink(r.inviteId, secret), expiresAt: r.expiresAt };
}
/** The link again (row menu "Copy link"), while it is open. */
export function linkOf(o: OwnerParts, inviteId: string): string {
  ensure(o.db);
  const row = o.db.prepare(`SELECT secret FROM ${INVITES} WHERE id = ?`).get(inviteId) as { secret: string } | undefined;
  if (!row) throw Error('team_invite_unknown');
  return inviteLink(inviteId, Buffer.from(row.secret, 'base64url'));
}
export async function cancelInvite(o: OwnerParts, inviteId: string): Promise<void> {
  ensure(o.db);
  await o.service('team.cancel', { inviteId });
  o.db.prepare(`DELETE FROM ${INVITES} WHERE id = ?`).run(inviteId);
}
/** "Omar is waiting": the three numbers to pick from, the same three each time this is asked. */
export async function waitingChoices(o: OwnerParts, inviteId: string): Promise<{ numbers: number[]; name: string; memberId: string | null }> {
  ensure(o.db);
  const row = o.db.prepare(`SELECT * FROM ${INVITES} WHERE id = ?`).get(inviteId) as { secret: string; name: string; choices: string | null } | undefined;
  if (!row) throw Error('team_invite_unknown');
  const inv = ((await o.service('team.invites', {})).invites as any[]).find(i => i.inviteId === inviteId);
  if (!inv || inv.state !== 'claimed' || !inv.memberFingerprint) throw Error('team_invite_not_waiting');
  let numbers = row.choices ? JSON.parse(row.choices) as number[] : null;
  if (!numbers) {
    numbers = numberChoices(inviteNumber(Buffer.from(row.secret, 'base64url'), inv.memberFingerprint));
    o.db.prepare(`UPDATE ${INVITES} SET choices = ? WHERE id = ?`).run(JSON.stringify(numbers), inviteId);
  }
  return { numbers, name: row.name, memberId: inv.memberId ?? null };
}

/** Let in, or close for good when the picked number is not the person's. */
export async function letIn(o: OwnerParts, inviteId: string, picked: unknown, password: string): Promise<{ state: 'joined' | 'closed'; login?: string }> {
  ensure(o.db);
  const row = o.db.prepare(`SELECT * FROM ${INVITES} WHERE id = ?`).get(inviteId) as { secret: string; name: string; access: string; choices: string | null } | undefined;
  if (!row || !row.choices) throw Error('team_invite_not_waiting');
  if (typeof picked !== 'number' || !(JSON.parse(row.choices) as number[]).includes(picked)) throw Error('team_input_invalid');
  const inv = ((await o.service('team.invites', {})).invites as any[]).find(i => i.inviteId === inviteId);
  if (!inv || inv.state !== 'claimed') throw Error('team_invite_not_waiting');
  if (picked !== inviteNumber(Buffer.from(row.secret, 'base64url'), inv.memberFingerprint)) {
    await o.service('team.confirm', { inviteId, letIn: false, handover: null });
    o.db.prepare(`DELETE FROM ${INVITES} WHERE id = ?`).run(inviteId);
    return { state: 'closed' };
  }
  const member = teamPublic(inv.memberPublicKey, inv.memberFingerprint);
  // The server's key first: nothing is made on the server for a sign-in Girru could not hand over safely.
  const server = await o.server();
  if (typeof server.hostKey !== 'string' || !HOST_KEY_RE.test(server.hostKey)) throw Error('team_server_key_missing');
  const me = await o.identity(password), work = await o.workKey(password), folder = await o.folder();
  const map = o.map ?? TEAM_MAP;
  // The access list, with the new entry.
  const data = await folder.get(ACCESS_FILE);
  const list: AccessList = data ? open<AccessList>(work, ACCESS_FILE, data) : { v: 1, version: 0, at: 0, owner: me.publicKey, members: {} };
  if (list.owner !== me.publicKey) throw Error('team_access_owner');
  const login = 'gt' + randomBytes(6).toString('hex').slice(0, 10);
  const access = checkAccess(JSON.parse(row.access));
  list.members[member.fingerprint] = { login, name: row.name, publicKey: member.publicKey, all: access.all, projects: access.projects, since: Date.now() };
  list.version += 1; list.at = Date.now();
  // Project keys for each project given (All projects: every project there is, and company rows).
  const known = (o.db.prepare('SELECT id FROM chat_projects').all() as { id: string }[]).map(r => r.id).filter(validProject);
  const given = projectsOf(list.members[member.fingerprint], known);
  const keys = await loadProjectKeys(folder, work);
  const theirs: Record<string, string[]> = {};
  for (const p of given) { currentKey(keys, p); theirs[p] = [...keys.projects[p].keys]; }
  await saveProjectKeys(folder, work, keys);
  // The closed login, before anything points at it.
  const ssh = await o.sshKeys(login);
  const levels: Record<string, Level> = Object.fromEntries(given.map(p => [p, access.all ?? access.projects[p]]));
  await o.setLogin(login, ssh.publicKey, levels);
  await folder.put(ACCESS_FILE, seal(work, ACCESS_FILE, list));
  await sendMemberPackage(folder, me, list, member.fingerprint, theirs);
  for (const p of given) await sendProjectCopy(o.db, folder, p, map, o.computer, currentKey(keys, p), c => signCopy(me, c));
  const handover: Handover = { v: 1, host: server.host, port: server.port, hostKey: server.hostKey, login, privateKey: ssh.privateKey, base: '/', owner: me.fingerprint,
    ...(o.ownerName ? { name: o.ownerName.replace(/[\x00-\x1f]/g, '').slice(0, 80) } : {}) };
  handover.mac = handoverMac(Buffer.from(row.secret, 'base64url'), handover);
  await o.service('team.confirm', { inviteId, letIn: true, handover: sealFor(member, Buffer.from(JSON.stringify(handover)), 'team-handover/' + inviteId) });
  o.db.prepare(`DELETE FROM ${INVITES} WHERE id = ?`).run(inviteId);
  return { state: 'joined', login };
}

/* ---------- the person who opens the link ---------- */

export interface MemberParts {
  db: Database.Database;
  service(op: string, payload: unknown): Promise<any>;
  identity(password: string): Promise<TeamIdentity>;
}
/** Open the link: hold the invitation and show the number to read to the owner. */
export async function openInvite(m: MemberParts, link: unknown, password: string): Promise<{ inviteId: string; number: number; ownerId: string | null; expiresAt: number }> {
  ensure(m.db);
  const { inviteId, secret } = parseInviteLink(link);
  const me = await m.identity(password);
  const r = await m.service('team.claim', { inviteId, claimProof: claimProof(secret) });
  m.db.prepare(`INSERT INTO ${JOINS} (id, secret, owner, at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`).run(inviteId, secret.toString('base64url'), typeof r.ownerFingerprint === 'string' ? r.ownerFingerprint : null, Date.now());
  return { inviteId, number: inviteNumber(secret, me.fingerprint), ownerId: r.ownerId ?? null, expiresAt: r.expiresAt };
}
/** Wait for the owner: once let in, the handover opens with this account's team key (given once by the service). */
export async function joinState(m: MemberParts, inviteId: string, password: string): Promise<{ state: string; handover?: Handover }> {
  ensure(m.db);
  const r = await m.service('team.state', { inviteId });
  if (r.state !== 'joined' || !r.handover) {
    if (r.state === 'closed') m.db.prepare(`DELETE FROM ${JOINS} WHERE id = ?`).run(inviteId);
    return { state: r.state };
  }
  const kept = m.db.prepare(`SELECT secret, owner FROM ${JOINS} WHERE id = ?`).get(inviteId) as { secret: string; owner: string | null } | undefined;
  if (!kept) throw Error('team_invite_unknown');
  const me = await m.identity(password);
  const h = JSON.parse(openFor(me, r.handover, 'team-handover/' + inviteId).toString()) as Handover;
  checkHandover(h);
  // Only the owner who made the link could make this: the service, which never saw the link secret, cannot.
  const want = Buffer.from(handoverMac(Buffer.from(kept.secret, 'base64url'), h)), got = Buffer.from(String(h.mac ?? ''));
  if (want.length !== got.length || !timingSafeEqual(want, got) || (kept.owner && kept.owner !== h.owner)) throw Error('team_handover_not_from_owner');
  m.db.prepare(`DELETE FROM ${JOINS} WHERE id = ?`).run(inviteId);
  return { state: 'joined', handover: h };
}
