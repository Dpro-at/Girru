/**
 * TEAM-ACCESS-01: the team, wired to this Girru — the owner's account, the work online, the Backups place that can
 * manage the server, and this computer's vault. Settings › Team and the agent tools both go through here.
 *
 * The team root (made from the account key) is kept in the vault after the first Let in, so the owner's computer
 * can sign what it sends to the team without asking for the Girru password each round.
 */
import type Database from 'better-sqlite3';
import { getDatabase } from '../db/database.js';
import { dproAccountRuntime } from '../accounts/runtime.js';
import { forgetTeamSecret, onlinePlace, onlineFolderPath, openOnlineFolder, readTeamSecret, storeTeamSecret, teamAdminPlace, withTeamAdmin } from '../services/backup-destinations.js';
import type { OnlineFolder } from '../services/online/folder.js';
import { onlineWorkspace } from '../services/online/runtime.js';
import { removeMemberLogin, setMemberLogin, setUpTeamServer } from '../services/online/team-server.js';
import { loadProjectKeys, currentKey, receiveTeamProject, sendTeamParts, TEAM_MAP, validProject } from '../services/online/team-streams.js';
import { acceptPart, levelOf, projectsOf, signPart, type AccessList } from '../services/online/team-access.js';
import { open } from '../services/online/seal.js';
import type { Batch } from '../services/online/changes.js';
import { teamIdentityFromRoot, type TeamIdentity } from './identity.js';
import { ACCESS_FILE, cancelInvite, joinState, letIn, linkOf, makeInvite, openInvite, waitingChoices, type Access, type OwnerParts } from './join.js';
import { changeAccess, removeMember, type ManageParts } from './manage.js';

type Actor = any;
const ROOT_SETTING = 'team.root', JOINED_SETTING = 'team.joined', SERVER_READY = 'team.server_ready';

function setting(db: Database.Database, key: string): string | null {
  db.exec('CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL)');
  return (db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as { value: string } | undefined)?.value ?? null;
}
function setSetting(db: Database.Database, key: string, value: string): void {
  setting(db, key);
  db.prepare('INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at').run(key, value, Date.now());
}
const pw = (p: unknown) => (typeof p === 'string' && p.length > 0 && p.length <= 1024 ? p : undefined);
const id = (v: unknown) => { if (typeof v !== 'string' || !/^[A-Za-z0-9_-]{8,80}$/.test(v)) throw Error('team_input_invalid'); return v; };

/**
 * The owner's team key for a change the owner makes (Let in, change access, remove): always opened with the Girru
 * password, which the account service checks (and counts wrong tries). The copy kept in the vault is refreshed here and
 * is used only by the background rounds (teamRound), never to skip the password.
 */
async function identity(actor: Actor, password?: string): Promise<TeamIdentity> {
  if (!password) throw Error('team_password_needed');
  const db = getDatabase().getDb();
  const { root, accountId } = await dproAccountRuntime().teamRoot(actor, { password });
  try {
    const old = setting(db, ROOT_SETTING);
    setSetting(db, ROOT_SETTING, await storeTeamSecret('team:root', { root: root.toString('base64url'), accountId }));
    if (old) await forgetTeamSecret(old).catch(() => undefined);
    return teamIdentityFromRoot(root, accountId);
  } finally { root.fill(0); }
}

/** One owner operation: the online folder is opened once and closed at the end. */
async function owner<T>(actor: Actor, password: string | undefined, fn: (parts: OwnerParts & ManageParts) => Promise<T>): Promise<T> {
  await dproAccountRuntime().teamOwner(actor);
  const ws = onlineWorkspace(), c = ws.config();
  if (!c) throw Error('team_online_needed');
  const place = await onlinePlace(c.placeId);
  if (place.type !== 'sftp') throw Error('team_server_needed');
  const db = getDatabase().getDb();
  let folder: OnlineFolder | null = null;
  const admin = <R>(f: (s: any, power: any) => Promise<R>) => withTeamAdmin(place, f).catch((e: unknown) => {
    throw Error(e instanceof Error && /team_admin_place_missing/.test((e as any).code ?? e.message) ? 'team_admin_place_missing' : 'team_server_refused');
  });
  const parts: OwnerParts & ManageParts = {
    db, computer: c.computerId,
    service: (op, payload) => dproAccountRuntime().team(op, payload),
    identity: () => identity(actor, password),
    workKey: () => ws.workKey(),
    folder: async () => (folder ??= await openOnlineFolder(c.placeId)),
    server: async () => ({ host: String(place.config.host ?? ''), port: Number(place.config.port || 22), hostKey: place.config.hostKeyHash ?? null }),
    setLogin: async (login, key, projects) => {
      const dir = onlineFolderPath(place);
      await admin(async (s, power) => {
        if (setting(db, SERVER_READY) !== dir) { await setUpTeamServer(s, power, dir); setSetting(db, SERVER_READY, dir); }
        await setMemberLogin(s, power, dir, login, key, projects);
      });
    },
    removeLogin: (login) => admin((s, power) => removeMemberLogin(s, power, onlineFolderPath(place), login)),
    sshKeys: async (comment) => {
      const mod = await import('ssh2') as unknown as { utils?: typeof import('ssh2').utils; default?: { utils: typeof import('ssh2').utils } };
      const k = (mod.utils ?? mod.default!.utils).generateKeyPairSync('ed25519', { comment });
      return { publicKey: k.public.trim(), privateKey: k.private };
    },
  };
  try { return await fn(parts); } finally { await (folder as OnlineFolder | null)?.close().catch(() => undefined); }
}
async function accessList(p: OwnerParts): Promise<AccessList | null> {
  const data = await (await p.folder()).get(ACCESS_FILE);
  return data ? open<AccessList>(await p.workKey(''), ACCESS_FILE, data) : null;
}

/* ---------- Settings › Team (owner) ---------- */

export interface TeamView {
  ready: { online: boolean; server: boolean; admin: boolean; keyKept: boolean };
  projects: { id: string; name: string }[];
  members: { fingerprint: string; name: string; all: Access['all']; projects: Access['projects']; since: number }[];
  invites: { inviteId: string; name: string; state: string; expiresAt: number; waiting: boolean }[];
}
export async function teamView(actor: Actor): Promise<TeamView> {
  await dproAccountRuntime().teamOwner(actor);
  const db = getDatabase().getDb();
  const projects = (db.prepare('SELECT id, name FROM chat_projects ORDER BY name').all() as { id: string; name: string }[]).filter(r => validProject(r.id));
  const c = onlineWorkspace().config();
  const place = c ? await onlinePlace(c.placeId).catch(() => null) : null;
  const ready = { online: !!c, server: place?.type === 'sftp', admin: place?.type === 'sftp' ? !!(await teamAdminPlace(place).catch(() => null)) : false, keyKept: !!setting(db, ROOT_SETTING) };
  if (!ready.server) return { ready, projects, members: [], invites: [] };
  return owner(actor, undefined, async (p) => {
    const list = await accessList(p).catch(() => null);
    const names = new Map<string, string>();
    try { for (const r of db.prepare('SELECT id, name FROM _girru_team_invites').all() as { id: string; name: string }[]) names.set(r.id, r.name); } catch { /* none yet */ }
    const invites = (((await p.service('team.invites', {}).catch(() => ({ invites: [] }))).invites ?? []) as any[])
      .filter(i => i.state === 'open' || i.state === 'claimed')
      .map(i => ({ inviteId: String(i.inviteId), name: names.get(i.inviteId) ?? '', state: String(i.state), expiresAt: Number(i.expiresAt), waiting: i.state === 'claimed' }));
    const members = Object.entries(list?.members ?? {}).map(([fingerprint, m]) => ({ fingerprint, name: m.name, all: m.all, projects: m.projects, since: m.since }));
    return { ready, projects, members, invites };
  });
}
export const teamInvite = (actor: Actor, b: { name: unknown; access: Access }) => owner(actor, undefined, p => makeInvite(p, b.name, b.access));
export const teamLink = (actor: Actor, b: { inviteId: unknown }) => owner(actor, undefined, async p => ({ link: linkOf(p, id(b.inviteId)) }));
export const teamCancel = (actor: Actor, b: { inviteId: unknown }) => owner(actor, undefined, async p => { await cancelInvite(p, id(b.inviteId)); return { ok: true }; });
export const teamChoices = (actor: Actor, b: { inviteId: unknown }) => owner(actor, undefined, p => waitingChoices(p, id(b.inviteId)));
export const teamLetIn = (actor: Actor, b: { inviteId: unknown; number: unknown; password: unknown }) =>
  owner(actor, pw(b.password), p => letIn(p, id(b.inviteId), b.number, pw(b.password) ?? ''));
export const teamChange = (actor: Actor, b: { fingerprint: unknown; access: Access; password: unknown }) =>
  owner(actor, pw(b.password), p => changeAccess(p, String(b.fingerprint), b.access, pw(b.password) ?? ''));
export const teamRemove = (actor: Actor, b: { fingerprint: unknown; password: unknown }) => owner(actor, pw(b.password), async p => {
  const fp = String(b.fingerprint);
  const inv = (((await p.service('team.invites', {})).invites ?? []) as any[]).find(i => i.state === 'joined' && i.memberFingerprint === fp);
  if (!inv) throw Error('team_member_unknown');
  return removeMember(p, fp, inv.inviteId, pw(b.password) ?? '');
});

/* ---------- the person who opens a link ---------- */

function memberParts(actor: Actor) {
  return {
    db: getDatabase().getDb(),
    service: (op: string, payload: unknown) => dproAccountRuntime().team(op, payload),
    identity: async (password: string) => (await dproAccountRuntime().teamIdentity(actor, { password })).identity,
  };
}
export async function teamOpen(actor: Actor, b: { link: unknown; password: unknown }) {
  await dproAccountRuntime().teamOwner(actor);
  return openInvite(memberParts(actor), b.link, pw(b.password) ?? '');
}
/** "Waiting for <owner> to let you in": once let in, the server sign-in goes to the vault, never to the screen. */
export async function teamJoinState(actor: Actor, b: { inviteId: unknown; password: unknown }) {
  await dproAccountRuntime().teamOwner(actor);
  const inviteId = id(b.inviteId);
  const r = await joinState(memberParts(actor), inviteId, pw(b.password) ?? '');
  if (r.state !== 'joined' || !r.handover) return { state: r.state };
  const db = getDatabase().getDb();
  const joined = JSON.parse(setting(db, JOINED_SETTING) ?? '{}') as Record<string, string>;
  if (joined[inviteId]) await forgetTeamSecret(joined[inviteId]).catch(() => undefined);
  joined[inviteId] = await storeTeamSecret('team:join', { handover: JSON.stringify(r.handover), inviteId });
  setSetting(db, JOINED_SETTING, JSON.stringify(joined));
  return { state: 'joined' };
}
export async function teamMemberships(actor: Actor) {
  await dproAccountRuntime().teamOwner(actor);
  return dproAccountRuntime().team('team.memberships', {});
}

/* ---------- each online round on the owner's computers ---------- */

/** Send the shared projects' changes to the team and take in what members with Read and write wrote. */
export async function teamRound(db: Database.Database, folder: OnlineFolder, workKey: Buffer, computer: string) {
  const kept = setting(db, ROOT_SETTING);
  if (!kept) return null;
  const data = await folder.get(ACCESS_FILE);
  if (!data) return null;
  const list = open<AccessList>(workKey, ACCESS_FILE, data);
  if (!Object.keys(list.members).length) return null;
  const d = await readTeamSecret(kept);
  if (typeof d?.root !== 'string' || typeof d.accountId !== 'string') return null;
  const me = teamIdentityFromRoot(Buffer.from(d.root, 'base64url'), d.accountId);
  if (list.owner !== me.publicKey) return null;
  const keys = await loadProjectKeys(folder, workKey);
  const all = (db.prepare('SELECT id FROM chat_projects').all() as { id: string }[]).map(r => r.id).filter(validProject);
  const shared = new Set(Object.values(list.members).flatMap(m => projectsOf(m, all)));
  const written = [...shared].filter(p => keys.projects[p] && Object.values(list.members).some(m => levelOf(m, p) === 'write'));
  return {
    onBatch: async (batch: Batch) => {
      await sendTeamParts(db, folder, batch, TEAM_MAP, p => (shared.has(p) && keys.projects[p] ? currentKey(keys, p) : null), part => signPart(me, part));
    },
    after: async () => {
      for (const p of written) {
        const ks = keys.projects[p].keys.map(k => Buffer.from(k, 'base64url'));
        await receiveTeamProject(db, folder, p, ks, computer, TEAM_MAP, (part, writer) => part.by !== me.fingerprint && acceptPart(part, list, me, writer)).catch(() => undefined);
      }
    },
  };
}
