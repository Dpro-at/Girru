/**
 * TEAM-ACCESS-01: the team, wired to this Girru — the owner's account, the work online, the Backups place that can
 * manage the server, and this computer's vault. Settings › Team and the agent tools both go through here.
 *
 * The team root (made from the account key) is kept in the vault after the first Let in, so the owner's computer
 * can sign what it sends to the team without asking for the Girru password each round.
 */
import fs from 'node:fs';
import type Database from 'better-sqlite3';
import { dataPath } from '../config/data-root.js';
import { installCapture } from '../services/online/changes.js';
import { checkSeed, companyRound, makeSeed, newCompanyComputer, openSeed, SEED_FILE, type CompanySeed } from './member.js';
import { getDatabase } from '../db/database.js';
import { dproAccountRuntime } from '../accounts/runtime.js';
import { forgetTeamSecret, openTeamFolder, onlinePlace, onlineFolderPath, openOnlineFolder, readTeamSecret, storeTeamSecret, teamAdminPlace, withTeamAdmin } from '../services/backup-destinations.js';
import type { OnlineFolder } from '../services/online/folder.js';
import { onlineWorkspace } from '../services/online/runtime.js';
import { removeMemberLogin, setMemberLogin, setUpTeamServer } from '../services/online/team-server.js';
import { loadProjectKeys, currentKey, receiveTeamProject, sendTeamParts, TEAM_MAP, validProject } from '../services/online/team-streams.js';
import { acceptPart, levelOf, projectsOf, signPart, type AccessList } from '../services/online/team-access.js';
import { open } from '../services/online/seal.js';
import type { Batch } from '../services/online/changes.js';
import { teamIdentityFromRoot, type TeamIdentity } from './identity.js';
import { ACCESS_FILE, cancelInvite, checkHandover, joinState, letIn, linkOf, makeInvite, openInvite, waitingChoices, type Access, type OwnerParts } from './join.js';
import { changeAccess, removeMember, type ManageParts } from './manage.js';

type Actor = any;
const ROOT_SETTING = 'team.root', JOINED_SETTING = 'team.joined', NAMES_SETTING = 'team.joined_names', SERVER_READY = 'team.server_ready';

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
 * Once per session (Mohamed, 2026-12-15): the first team change the owner makes asks for the Girru password, which the
 * account service checks (and counts wrong tries). The opened team key then stays in this process's memory only, so the
 * next changes need no password. It ends when Girru closes, when the owner signs out or another account signs in, after
 * SESSION_IDLE_MS without a team change, SESSION_MAX_MS after the password at most, or when the owner locks it (Settings › Team). It never goes to disk; the vault
 * copy below is used only by the background rounds (teamRound).
 */
export const SESSION_IDLE_MS = 8 * 3_600_000, SESSION_MAX_MS = 12 * 3_600_000;
let unlocked: { userId: string; accountId: string; identity: TeamIdentity; at: number; since: number } | null = null;
/**
 * The team key kept for this session, or null (asks for the password). Only a real team change passes touch: reading
 * the state (the Team page asks every few seconds) never keeps it alive. Use never extends it past SESSION_MAX_MS.
 */
export function sessionIdentity(actor: Actor, accountId: string | null, now = Date.now(), touch = false): TeamIdentity | null {
  const u = unlocked;
  if (!u || u.userId !== actor?.userId || !accountId || u.accountId !== accountId || now - u.at >= SESSION_IDLE_MS || now - u.since >= SESSION_MAX_MS) { unlocked = null; return null; }
  if (touch) u.at = now;
  return u.identity;
}
export function keepForSession(actor: Actor, accountId: string, identity: TeamIdentity, now = Date.now()): void {
  unlocked = { userId: String(actor?.userId ?? ''), accountId, identity, at: now, since: now };
}
export function lockTeam(): { locked: true } { unlocked = null; return { locked: true }; }
/** Settings › Team › Lock: the next team change asks for the Girru password again. */
export async function teamLock(actor: Actor): Promise<{ locked: true }> { await dproAccountRuntime().teamOwner(actor); return lockTeam(); }
const isUnlocked = (actor: Actor) => !!sessionIdentity(actor, dproAccountRuntime().currentAccountId());

/** The owner's team key for a change the owner makes (Let in, change access, remove). */
async function identity(actor: Actor, password?: string): Promise<TeamIdentity> {
  if (!password) {
    const kept = sessionIdentity(actor, dproAccountRuntime().currentAccountId(), Date.now(), true);
    if (kept) return kept;
    throw Error('team_password_needed');
  }
  const db = getDatabase().getDb();
  const { root, accountId } = await dproAccountRuntime().teamRoot(actor, { password });
  try {
    const old = setting(db, ROOT_SETTING);
    setSetting(db, ROOT_SETTING, await storeTeamSecret('team:root', { root: root.toString('base64url'), accountId }));
    if (old) await forgetTeamSecret(old).catch(() => undefined);
    const me = teamIdentityFromRoot(root, accountId);
    keepForSession(actor, accountId, me);
    return me;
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
  const me = db.prepare('SELECT full_name, username FROM users WHERE id = ?').get(actor?.userId ?? '') as { full_name?: string | null; username?: string } | undefined;
  const parts: OwnerParts & ManageParts = {
    db, computer: c.computerId, ownerName: (me?.full_name || me?.username || '').trim() || undefined,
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
  ready: { online: boolean; server: boolean; admin: boolean; keyKept: boolean; unlocked: boolean };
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
  const ready = { online: !!c, server: place?.type === 'sftp', admin: place?.type === 'sftp' ? !!(await teamAdminPlace(place).catch(() => null)) : false, keyKept: !!setting(db, ROOT_SETTING), unlocked: isUnlocked(actor) };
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
  const names = JSON.parse(setting(db, NAMES_SETTING) ?? '{}') as Record<string, string | null>;
  names[inviteId] = r.handover.name ?? null;
  setSetting(db, NAMES_SETTING, JSON.stringify(names));
  return { state: 'joined', ...(await teamCompanySeed(actor, b)) };
}
/**
 * The starter file for the owner's company workspace on this computer (made again whenever asked, with the Girru
 * password). The server sign-in in it is sealed for this account's team key: only the same password opens it.
 */
export async function teamCompanySeed(actor: Actor, b: { inviteId: unknown; password: unknown }): Promise<{ seed: CompanySeed }> {
  await dproAccountRuntime().teamOwner(actor);
  const inviteId = id(b.inviteId), db = getDatabase().getDb();
  const cred = (JSON.parse(setting(db, JOINED_SETTING) ?? '{}') as Record<string, string>)[inviteId];
  const d = cred ? await readTeamSecret(cred) : null;
  if (typeof d?.handover !== 'string') throw Error('team_invite_unknown');
  const { identity, accountId } = await dproAccountRuntime().teamIdentity(actor, { password: pw(b.password) ?? '' });
  const teams = ((await dproAccountRuntime().team('team.memberships', {}).catch(() => ({ teams: [] }))) as { teams?: { inviteId: string; ownerId?: string }[] }).teams ?? [];
  return { seed: makeSeed(identity, accountId, inviteId, teams.find(t => t.inviteId === inviteId)?.ownerId ?? null, JSON.parse(d.handover)) };
}

/* ---------- the owner's company, as its own workspace on a member's computer ---------- */

const COMPANY_SETTING = 'team.company', LEVELS_SETTING = 'team.company_levels';
const CONVERSATION_RE = /^\/api\/chat\/conversations\/([^/?]+)/;
/**
 * Board ST2u (screen 9): in a company workspace a project shared with Read only can be read, never written in. The
 * company's server never takes those writes either; this keeps this computer's copy the same as the owner's.
 */
export function readOnlyRefusal(method: string, url: string, body: unknown): string | null {
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS' || !url.startsWith('/api/chat/') || !seedHere()) return null;
  const db = getDatabase().getDb();
  let levels: Record<string, string>;
  try { levels = JSON.parse(setting(db, LEVELS_SETTING) ?? '{}'); } catch { levels = {}; }
  const readOnly = (project: unknown) => typeof project === 'string' && levels[project] === 'read';
  const path = url.split('?')[0];
  if (path === '/api/chat/conversations' && readOnly((body as { projectId?: unknown } | null)?.projectId)) return 'team_read_only';
  const m = CONVERSATION_RE.exec(path);
  if (m) {
    const row = db.prepare('SELECT project_id FROM chat_sessions WHERE id = ?').get(decodeURIComponent(m[1])) as { project_id?: string } | undefined;
    if (readOnly(row?.project_id)) return 'team_read_only';
  }
  return null;
}
interface CompanySetting { join: string; root: string; computer: string; since: number; removed?: boolean }
const companyStatus: { lastAt: number | null; problem: string | null; projects: number; levels: Record<string, 'read' | 'write'> } = { lastAt: null, problem: null, projects: 0, levels: {} };
let companyTimer: NodeJS.Timeout | null = null, companyBusy = false;
function seedHere(): CompanySeed | null {
  try { return checkSeed(JSON.parse(fs.readFileSync(dataPath(SEED_FILE), 'utf8'))); } catch { return null; }
}
const companySetting = (db: Database.Database) => { try { return JSON.parse(setting(db, COMPANY_SETTING) ?? 'null') as CompanySetting | null; } catch { return null; } };

/** This data folder is the owner's company on a member's computer (it holds the starter file). */
export const isCompanyWorkspace = (): boolean => seedHere() !== null;
export async function companyView(actor: Actor) {
  await dproAccountRuntime().teamOwner(actor);
  const seed = seedHere();
  if (!seed) return { company: false };
  const c = companySetting(getDatabase().getDb());
  return { company: true, ownerId: seed.ownerId, ownerName: seed.ownerName ?? null, state: !c ? 'needs_password' : c.removed ? 'removed' : 'on', ...companyStatus };
}
/** Open the starter file once with the Girru password; the sign-in and the team root go to this workspace's vault. */
export async function companyStart(actor: Actor, b: { password: unknown }) {
  await dproAccountRuntime().teamOwner(actor);
  const seed = seedHere();
  if (!seed) throw Error('team_company_invalid');
  if (onlineWorkspace().config()) throw Error('team_company_online');
  const { root, accountId } = await dproAccountRuntime().teamRoot(actor, { password: pw(b.password) ?? '' });
  try {
    const h = openSeed(teamIdentityFromRoot(root, accountId), accountId, seed);
    const db = getDatabase().getDb(), computer = newCompanyComputer();
    const s: CompanySetting = { join: await storeTeamSecret('team:join', { handover: JSON.stringify(h), inviteId: seed.inviteId }),
      root: await storeTeamSecret('team:root', { root: root.toString('base64url'), accountId }), computer, since: Date.now() };
    installCapture(db, computer);
    setSetting(db, COMPANY_SETTING, JSON.stringify(s));
  } finally { root.fill(0); }
  startTeamCompany();
  void companyTick();
  return companyView(actor);
}
async function companyTick(): Promise<void> {
  if (companyBusy) return;
  companyBusy = true;
  try {
    const db = getDatabase().getDb(), c = companySetting(db), seed = seedHere();
    if (!c || c.removed || !seed) return;
    const [j, r] = [await readTeamSecret(c.join), await readTeamSecret(c.root)];
    if (typeof j?.handover !== 'string' || typeof r?.root !== 'string' || typeof r.accountId !== 'string') { companyStatus.problem = 'team_company_key_missing'; return; }
    const h = checkHandover(JSON.parse(j.handover));
    const out = await companyRound({ db, me: teamIdentityFromRoot(Buffer.from(r.root, 'base64url'), r.accountId), login: h.login, ownerFingerprint: h.owner, computer: c.computer,
      folder: () => openTeamFolder(h),
      removed: async () => (((await dproAccountRuntime().team('team.memberships', {})) as { teams?: { inviteId: string; state: string }[] }).teams ?? [])
        .some(t => t.inviteId === seed.inviteId && (t.state === 'removed' || t.state === 'left')) });
    companyStatus.lastAt = Date.now(); companyStatus.problem = null; companyStatus.projects = out.projects.length; companyStatus.levels = out.levels;
    setSetting(db, LEVELS_SETTING, JSON.stringify(out.levels));
    if (out.removed) { setSetting(db, COMPANY_SETTING, JSON.stringify({ ...c, removed: true })); stopTeamCompany(); }
  } catch (e) {
    companyStatus.problem = e instanceof Error && /^(team|online)_[a-z_]+$/.test(e.message) ? e.message : 'team_company_server_not_answering';
  } finally { companyBusy = false; }
}
/** On start: a company workspace looks for the team's changes every half minute. */
export function startTeamCompany(): boolean {
  if (companyTimer) return true;
  const c = companySetting(getDatabase().getDb());
  if (!c || c.removed || !seedHere()) return false;
  companyTimer = setInterval(() => void companyTick(), 30_000);
  companyTimer.unref?.();
  void companyTick();
  return true;
}
export function stopTeamCompany(): void { if (companyTimer) clearInterval(companyTimer); companyTimer = null; }
/** Settings › Team › Companies I'm in (board ST2u screen 7): each company joined, with its owner's name. */
export async function teamMemberships(actor: Actor) {
  await dproAccountRuntime().teamOwner(actor);
  const r = (await dproAccountRuntime().team('team.memberships', {})) as { teams?: { inviteId: string; state: string; ownerId?: string | null }[] };
  const db = getDatabase().getDb();
  const names = JSON.parse(setting(db, NAMES_SETTING) ?? '{}') as Record<string, string | null>;
  const joined = JSON.parse(setting(db, JOINED_SETTING) ?? '{}') as Record<string, string>;
  return { teams: (r.teams ?? []).filter(t => t.state === 'joined').map(t => ({ inviteId: t.inviteId, ownerId: t.ownerId ?? null, ownerName: names[t.inviteId] ?? null, here: !!joined[t.inviteId] })) };
}
/** Leave a company (asked once in the app: it cannot be undone). The company workspace wipes its work at its next round. */
export async function teamLeave(actor: Actor, b: { inviteId: unknown; confirmed: unknown }) {
  await dproAccountRuntime().teamOwner(actor);
  if (b.confirmed !== true) throw Error('team_confirm_needed');
  const inviteId = id(b.inviteId), db = getDatabase().getDb();
  await dproAccountRuntime().team('team.leave', { inviteId, confirmed: true });
  const joined = JSON.parse(setting(db, JOINED_SETTING) ?? '{}') as Record<string, string>;
  if (joined[inviteId]) await forgetTeamSecret(joined[inviteId]).catch(() => undefined);
  delete joined[inviteId];
  setSetting(db, JOINED_SETTING, JSON.stringify(joined));
  return { state: 'left' };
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
