/**
 * TEAM-ACCESS-01 (board ST2t): one stream and one key per project, so a member's computer gets only the projects
 * it was given.
 *
 * The owner's own stream (changes/<computer>/…, locked with the work key) stays as it is. Beside it, each computer of
 * the owner also writes the rows of every shared project to `team/p/<project>/<computer>/NNNNNNNNNNNN.chg`, locked with
 * that project's own random key; rows in no project go to the project id "company". A member's computer writes its
 * changes the same way under its own computer id. Each file names the file before it from the same writer
 * (`prev`), so a missing file is seen, never skipped.
 *
 * The project keys live in `team/keys.lock`, locked with the owner's work key: only the owner's computers open it.
 * Members get a project key only in an envelope locked for their account (see team-access.ts). A project's key gets
 * a new epoch when someone loses it; older epochs stay so older files still open.
 *
 * Which rows belong to which project comes from a table map. A table that is not on the map never reaches a team
 * stream: new tables stay with the owner until they are mapped.
 */
import type Database from 'better-sqlite3';
import { randomBytes } from 'node:crypto';
import type { OnlineFolder } from './folder.js';
import { keyIdOf, open, openBytes, seal, SealError } from './seal.js';
import { applyBatch, schemaMark, type Batch, type RowChange, type ApplyResult } from './changes.js';

/** Only the owner's login can open team/o/ on the server. */
export const TEAM_KEYS_FILE = 'team/o/keys.lock';
export const COMPANY = 'company';
const PROJECT_RE = /^[A-Za-z0-9_-]{1,80}$/;
const WRITER_RE = /^[A-Za-z0-9_-]{6,80}$/;
/** A member writes under their own login folder, one folder per computer of theirs: team/p/<project>/<login>/<computer>/. */
const MEMBER_DIR_RE = /^gt[a-z0-9]{6,14}$/;
const WRITER_PATH_RE = /^(?:gt[a-z0-9]{6,14}\/)?[A-Za-z0-9_-]{6,80}$/;
/** Where this computer writes: the owner's computers by their id, a member's under their login. */
export const writerPath = (computer: string, login?: string) => login ? `${login}/${computer}` : computer;
const FILE_RE = /^(\d{12})\.chg$/;
const ROW_PROJECT = '_girru_row_project';
const SENT = '_girru_team_sent';
const SEEN = '_girru_team_seen';

/**
 * Where a table's rows belong: a column holding the project id (only when `when` matches, e.g. drawer_kind = 'project'),
 * a parent row's project, or the whole company. A row whose project is empty or whose `when` does not match is NOT
 * shared (the owner's own chats and memory drawer stay with the owner), unless `empty: 'company'`.
 */
export type TableRule = { col: string; when?: { col: string; is: string }; empty?: 'company' } | { via: { col: string; table: string; key: string } } | 'company';
export type ProjectMap = Record<string, TableRule>;

/** The rows a member can be given today (from the schema map, 2026-12-14). Everything else stays with the owner. */
export const TEAM_MAP: ProjectMap = {
  chat_projects: { col: 'id' },
  chat_sessions: { col: 'project_id' },
  chat_messages: { via: { col: 'session_id', table: 'chat_sessions', key: 'id' } },
  memories: { col: 'drawer_key', when: { col: 'drawer_kind', is: 'project' } },
  agent_rules: { col: 'project_id', empty: 'company' },
  agents_config: 'company',
};
type Cellish = unknown;
/** The project of one row by its rule; null = not shared. */
function projectOfRow(rule: Exclude<TableRule, 'company' | { via: unknown }> & { col: string }, get: (c: string) => Cellish): string | null {
  if (rule.when && String(get(rule.when.col) ?? '') !== rule.when.is) return null;
  const v = get(rule.col);
  if (v == null || v === '' || typeof v === 'object') return rule.empty === 'company' ? COMPANY : null;
  return String(v);
}

export interface ProjectKeys { v: 1; projects: Record<string, { keys: string[] }> }
export interface TeamBatch extends Batch { project: string; epoch: number; prev: number; by?: string; signedAt?: number; sig?: string }

const q = (name: string) => '"' + name.replace(/"/g, '""') + '"';
export const validProject = (id: unknown): id is string => typeof id === 'string' && PROJECT_RE.test(id);
export const teamFile = (project: string, writer: string, last: number) => `team/p/${project}/${writer}/${String(last).padStart(12, '0')}.chg`;

function ensure(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ${ROW_PROJECT} (tbl TEXT NOT NULL, pk TEXT NOT NULL, project TEXT NOT NULL, PRIMARY KEY (tbl, pk));
    CREATE TABLE IF NOT EXISTS ${SENT} (project TEXT PRIMARY KEY, last INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS ${SEEN} (project TEXT NOT NULL, writer TEXT NOT NULL, last INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (project, writer));
  `);
}

/* ---------- project keys (owner's computers only) ---------- */

export async function loadProjectKeys(folder: OnlineFolder, workKey: Buffer): Promise<ProjectKeys> {
  const data = await folder.get(TEAM_KEYS_FILE);
  if (!data) return { v: 1, projects: {} };
  const k = open<ProjectKeys>(workKey, TEAM_KEYS_FILE, data);
  if (k?.v !== 1 || typeof k.projects !== 'object' || !k.projects) throw new SealError('damaged');
  return k;
}
export async function saveProjectKeys(folder: OnlineFolder, workKey: Buffer, keys: ProjectKeys): Promise<void> {
  await folder.put(TEAM_KEYS_FILE, seal(workKey, TEAM_KEYS_FILE, keys));
}
/** The project's current key and its epoch (1, 2, …); a project without one gets its first. Returns whether it changed. */
export function currentKey(keys: ProjectKeys, project: string): { key: Buffer; epoch: number; made: boolean } {
  if (!validProject(project)) throw new Error('team_project_invalid');
  let made = false;
  if (!keys.projects[project]) { keys.projects[project] = { keys: [randomBytes(32).toString('base64url')] }; made = true; }
  const list = keys.projects[project].keys;
  return { key: Buffer.from(list[list.length - 1], 'base64url'), epoch: list.length, made };
}
/** Someone lost this project: a new key for everything written from now on. */
export function newEpoch(keys: ProjectKeys, project: string): { key: Buffer; epoch: number } {
  currentKey(keys, project);
  keys.projects[project].keys.push(randomBytes(32).toString('base64url'));
  return currentKey(keys, project);
}
/** The key (of any epoch the reader holds) that a file was locked with. */
export function keyForFile(keys: Buffer[], data: Buffer): Buffer | undefined {
  if (data.length < 12) return undefined;
  const kid = data.subarray(4, 12);
  return keys.find(k => keyIdOf(k).equals(kid));
}

/* ---------- which project a row belongs to ---------- */

type Row = Record<string, unknown>;
const encodeCell = (v: unknown) => v == null ? null : typeof v === 'bigint' ? { big: v.toString() } : Buffer.isBuffer(v) ? { b64: v.toString('base64') } : typeof v === 'number' || typeof v === 'string' ? v : String(v);
const pkCols = (db: Database.Database, table: string) => (db.prepare(`PRAGMA table_info(${q(table)})`).all() as { name: string; pk: number }[]).filter(c => c.pk > 0).sort((a, b) => a.pk - b.pk).map(c => c.name);
const rowKey = (table: string, k: unknown[]) => table + '\n' + JSON.stringify(k);

/**
 * The project a row belongs to now: by its own columns, or by its parent's current row (a parent changed in the same
 * batch counts as it is in the batch). null = the row is not shared.
 */
export function projectNow(db: Database.Database, map: ProjectMap, table: string, get: (c: string) => unknown, pending?: Map<string, Row>): string | null {
  const rule = map[table];
  if (!rule) return null;
  if (rule === 'company') return COMPANY;
  let project: string | null;
  if ('col' in rule) project = projectOfRow(rule, get);
  else {
    const v = get(rule.via.col);
    const parentRule = map[rule.via.table];
    if (v == null || typeof v === 'object' || !parentRule) return null;
    if (parentRule === 'company') return COMPANY;
    if (!('col' in parentRule)) return null;
    const p = pending?.get(rowKey(rule.via.table, [v])) ?? db.prepare(`SELECT * FROM ${q(rule.via.table)} WHERE ${q(rule.via.key)} = ?`).get(v) as Row | undefined;
    project = p ? projectOfRow(parentRule, c => p[c]) : null;
  }
  return project !== null && validProject(project) ? project : null;
}
const pendingOf = (changes: RowChange[]) => new Map(changes.filter(c => c.op === 'u' && c.row).map(c => [rowKey(c.t, c.k), c.row as Row]));

/**
 * The project of each change in a batch, per the map; changes of unmapped tables are left out. A row that left a
 * project (moved, or no longer shared) is removed from that project's stream, and a parent that moved takes its child
 * rows along (a chat moved to another project takes its messages).
 */
export function splitByProject(db: Database.Database, batch: Batch, map: ProjectMap): Map<string, RowChange[]> {
  ensure(db);
  const out = new Map<string, RowChange[]>();
  const push = (p: string, c: RowChange) => { if (!out.has(p)) out.set(p, []); out.get(p)!.push(c); };
  const known = db.prepare(`SELECT project FROM ${ROW_PROJECT} WHERE tbl = ? AND pk = ?`);
  const remember = db.prepare(`INSERT INTO ${ROW_PROJECT} (tbl, pk, project) VALUES (?, ?, ?) ON CONFLICT(tbl, pk) DO UPDATE SET project = excluded.project`);
  const forget = db.prepare(`DELETE FROM ${ROW_PROJECT} WHERE tbl = ? AND pk = ?`);
  const pending = pendingOf(batch.changes);
  const inBatch = new Set(batch.changes.map(c => rowKey(c.t, c.k)));
  const place = (c: RowChange, now: string | null) => {
    const pk = JSON.stringify(c.k);
    const before = (known.get(c.t, pk) as { project: string } | undefined)?.project ?? null;
    if (before && before !== now) push(before, { t: c.t, k: c.k, op: 'd', at: c.at });
    if (now) { remember.run(c.t, pk, now); push(now, c); } else forget.run(c.t, pk);
    return before;
  };
  for (const c of batch.changes) {
    if (!map[c.t]) continue;
    const now = c.op === 'd' ? null : projectNow(db, map, c.t, col => c.row?.[col], pending);
    const before = place(c, now);
    if (c.op !== 'u' || before === now) continue;
    for (const [child, rule] of Object.entries(map)) {
      if (rule === 'company' || !('via' in rule) || rule.via.table !== c.t) continue;
      const parentKey = c.row?.[rule.via.key];
      if (parentKey == null || typeof parentKey === 'object') continue;
      const cols = pkCols(db, child);
      if (!cols.length) continue;
      for (const r of db.prepare(`SELECT * FROM ${q(child)} WHERE ${q(rule.via.col)} = ?`).all(parentKey) as Row[]) {
        if (inBatch.has(rowKey(child, cols.map(x => r[x])))) continue;
        const row = Object.fromEntries(Object.entries(r).map(([k, v]) => [k, encodeCell(v)]));
        place({ t: child, k: cols.map(x => r[x]), op: 'u', at: c.at, row: row as RowChange['row'] }, now);
      }
    }
  }
  return out;
}

/**
 * The receiving side: only rows that really belong to this project by this computer's own reading of the map. A
 * member may add rows to the project and change rows already in it, never take a row from elsewhere; only the owner
 * moves rows between projects (`byOwner`).
 */
export function rowsOfProject(db: Database.Database, map: ProjectMap, project: string, changes: RowChange[], byOwner: boolean): { keep: RowChange[]; dropped: number } {
  ensure(db);
  const known = db.prepare(`SELECT project FROM ${ROW_PROJECT} WHERE tbl = ? AND pk = ?`);
  // Rows that stand alone first; rows that hang on a parent then, using only parents already accepted.
  const pending = new Map<string, Row>();
  const kept = new Set<RowChange>();
  const keysOf = new Map<string, string[]>();
  const isVia = (c: RowChange) => { const r = map[c.t]; return !!r && r !== 'company' && 'via' in r; };
  for (const c of [...changes.filter(x => !isVia(x)), ...changes.filter(isVia)]) {
    if (!map[c.t] || !Array.isArray(c.k)) continue;
    if (!keysOf.has(c.t)) keysOf.set(c.t, pkCols(db, c.t));
    const cols = keysOf.get(c.t)!;
    if (!cols.length || cols.length !== c.k.length) continue;
    const here = db.prepare(`SELECT * FROM ${q(c.t)} WHERE ${cols.map(x => `${q(x)} IS ?`).join(' AND ')}`).get(...c.k) as Row | undefined;
    const hereProject = here ? projectNow(db, map, c.t, col => here[col]) : null;
    const noted = (known.get(c.t, JSON.stringify(c.k)) as { project: string } | undefined)?.project;
    let ok: boolean;
    // A row still here is judged by where it is now; only a row already gone falls back to where it was noted.
    if (c.op === 'd') ok = here ? hereProject === project : (byOwner || noted === project);
    else ok = c.op === 'u' && !!c.row && cols.every((x, i) => c.row?.[x] === c.k[i])
      && projectNow(db, map, c.t, col => c.row?.[col], pending) === project
      && (byOwner || !here || hereProject === project);
    if (ok) { kept.add(c); if (c.op === 'u' && c.row) pending.set(rowKey(c.t, c.k), c.row as Row); }
  }
  const keep = changes.filter(c => kept.has(c));
  return { keep, dropped: changes.length - keep.length };
}

/* ---------- writing ---------- */

/**
 * After a batch of this computer's changes: write the part of each shared project to its stream. Run before the batch
 * counts as sent, so a failure here sends the batch again next time (a file written twice is the same file).
 */
export async function sendTeamParts(db: Database.Database, folder: OnlineFolder, batch: Batch, map: ProjectMap, keyOf: (project: string) => { key: Buffer; epoch: number } | null, sign: (part: TeamBatch) => TeamBatch, login?: string): Promise<number> {
  ensure(db);
  let files = 0;
  const lastOf = db.prepare(`SELECT last FROM ${SENT} WHERE project = ?`);
  const setLast = db.prepare(`INSERT INTO ${SENT} (project, last) VALUES (?, ?) ON CONFLICT(project) DO UPDATE SET last = excluded.last`);
  for (const [project, changes] of splitByProject(db, batch, map)) {
    const k = keyOf(project);
    if (!k) continue;
    const prev = (lastOf.get(project) as { last: number } | undefined)?.last ?? 0;
    if (batch.last <= prev) continue;
    const part = sign({ ...batch, changes, project, epoch: k.epoch, prev });
    const name = teamFile(project, writerPath(batch.from, login), batch.last);
    await folder.put(name, seal(k.key, name, part));
    setLast.run(project, batch.last);
    files++;
  }
  return files;
}

/* ---------- reading ---------- */

/** A member's computer notes which project each received row came in with, so it can forget the project later. */
function noteRows(db: Database.Database, project: string, changes: RowChange[]): void {
  const put = db.prepare(`INSERT INTO ${ROW_PROJECT} (tbl, pk, project) VALUES (?, ?, ?) ON CONFLICT(tbl, pk) DO UPDATE SET project = excluded.project`);
  const del = db.prepare(`DELETE FROM ${ROW_PROJECT} WHERE tbl = ? AND pk = ?`);
  for (const c of changes) if (c.op === 'd') del.run(c.t, JSON.stringify(c.k)); else put.run(c.t, JSON.stringify(c.k), project);
}

export interface TeamReceive { files: number; applied: number; failed: number; held: boolean; missing: boolean; refused: number; dropped: number }

/**
 * Apply, in order, what the other writers of one project left. `keys` are the epochs this computer holds for the project;
 * `accept` decides per file (members: signed by a writer allowed to write, see team-access.ts).
 */
export async function receiveTeamProject(db: Database.Database, folder: OnlineFolder, project: string, keys: Buffer[], self: string,
  map: ProjectMap, accept: (batch: TeamBatch, writer: string) => boolean): Promise<TeamReceive> {
  ensure(db);
  if (!validProject(project)) throw new Error('team_project_invalid');
  const out: TeamReceive = { files: 0, applied: 0, failed: 0, held: false, missing: false, refused: 0, dropped: 0 };
  const seenOf = db.prepare(`SELECT last FROM ${SEEN} WHERE project = ? AND writer = ?`);
  const setSeen = db.prepare(`INSERT INTO ${SEEN} (project, writer, last, at) VALUES (?, ?, ?, ?) ON CONFLICT(project, writer) DO UPDATE SET last = excluded.last, at = excluded.at`);
  const writers: string[] = [];
  for (const n of (await folder.list(`team/p/${project}`)).sort()) {
    if (MEMBER_DIR_RE.test(n)) for (const c of (await folder.list(`team/p/${project}/${n}`)).sort()) { if (WRITER_RE.test(c)) writers.push(`${n}/${c}`); }
    else if (WRITER_RE.test(n)) writers.push(n);
  }
  for (const writer of writers.filter(w => w !== self)) {
    const computer = writer.includes('/') ? writer.slice(writer.indexOf('/') + 1) : writer;
    let since = (seenOf.get(project, writer) as { last: number } | undefined)?.last ?? 0;
    const names = (await folder.list(`team/p/${project}/${writer}`))
      .map(n => FILE_RE.exec(n)).filter((m): m is RegExpExecArray => !!m)
      .map(m => ({ name: m[0], last: Number(m[1]) })).filter(f => f.last > since).sort((a, b) => a.last - b.last);
    for (const f of names) {
      const rel = `team/p/${project}/${writer}/${f.name}`;
      const data = await folder.get(rel);
      if (!data) break;
      const key = keyForFile(keys, data);
      // A file locked with an epoch this computer was not given: it stops here (take-away), nothing after it is read.
      if (!key) { out.refused++; break; }
      let part: TeamBatch;
      try { part = open<TeamBatch>(key, rel, data); } catch { break; }
      if (part.from !== computer || part.last !== f.last || part.project !== project || !Array.isArray(part.changes)) break;
      if (part.prev !== since) { out.missing = true; break; }
      if (!accept(part, writer)) { out.refused++; break; }
      const { keep, dropped } = rowsOfProject(db, map, project, part.changes, !writer.includes('/'));
      out.dropped += dropped;
      const r: ApplyResult = applyBatch(db, { v: 1, from: part.from, first: part.first, last: part.last, schema: part.schema, changes: keep });
      if (r.held) { out.held = true; break; }
      noteRows(db, project, keep);
      setSeen.run(project, writer, f.last, Date.now());
      since = f.last;
      out.files++; out.applied += r.applied; out.failed += r.failed;
    }
  }
  return out;
}

/* ---------- a project's full copy (for a member who joins later) ---------- */

export interface ProjectCopy { v: 1; project: string; epoch: number; at: number; from: string; schema: string; seen: Record<string, number>; changes: RowChange[]; by?: string; sig?: string }
export const projectCopyFile = (project: string) => `team/p/${project}/copy/copy.lock`;

/** Every row of one project now, with how far each writer's stream it already contains. */
export function makeProjectCopy(db: Database.Database, project: string, map: ProjectMap, from: string): Omit<ProjectCopy, 'epoch'> {
  return makeCopy(db, project, map, from);
}
function makeCopy(db: Database.Database, project: string, map: ProjectMap, from: string): Omit<ProjectCopy, 'epoch'> {
  ensure(db);
  if (!validProject(project)) throw new Error('team_project_invalid');
  const changes: RowChange[] = [];
  const cols = (t: string) => (db.prepare(`PRAGMA table_info(${q(t)})`).all() as { name: string; pk: number }[]);
  const now = Date.now();
  for (const [table, rule] of Object.entries(map)) {
    const info = cols(table);
    if (!info.length) continue;
    const pk = info.filter(c => c.pk > 0).sort((a, b) => a.pk - b.pk).map(c => c.name);
    const keyCols = pk;
    if (!pk.length) continue;
    let rows: Record<string, unknown>[];
    if (rule === 'company') rows = project === COMPANY ? db.prepare(`SELECT * FROM ${q(table)}`).all() as Record<string, unknown>[] : [];
    else if ('col' in rule) rows = (db.prepare(`SELECT * FROM ${q(table)}`).all() as Record<string, unknown>[]).filter(r => projectOfRow(rule, c => r[c]) === project);
    else {
      const parent = map[rule.via.table];
      if (!parent || parent === 'company' || !('col' in parent)) continue;
      const parentOf = db.prepare(`SELECT * FROM ${q(rule.via.table)} WHERE ${q(rule.via.key)} = ?`);
      rows = (db.prepare(`SELECT * FROM ${q(table)}`).all() as Record<string, unknown>[]).filter(r => { const p = r[rule.via.col] == null ? undefined : parentOf.get(r[rule.via.col]) as Record<string, unknown> | undefined; return !!p && projectOfRow(parent, c => p[c]) === project; });
    }
    for (const r of rows) {
      const row: Record<string, null | number | string | { b64: string } | { big: string }> = {};
      for (const c of info) { const v = r[c.name]; row[c.name] = v == null ? null : typeof v === 'bigint' ? { big: v.toString() } : Buffer.isBuffer(v) ? { b64: v.toString('base64') } : typeof v === 'number' || typeof v === 'string' ? v : String(v); }
      changes.push({ t: table, k: keyCols.map(c => r[c]), op: 'u', at: now, row });
    }
  }
  const seen: Record<string, number> = {};
  for (const r of db.prepare(`SELECT writer, last FROM ${SEEN} WHERE project = ?`).all(project) as { writer: string; last: number }[]) seen[r.writer] = r.last;
  const mine = db.prepare(`SELECT last FROM ${SENT} WHERE project = ?`).get(project) as { last: number } | undefined;
  if (mine) seen[from] = mine.last;
  return { v: 1, project, at: now, from, schema: schemaMark(db), seen, changes };
}
/** Only the owner's computers write a project's copy; it is signed with the owner's team key. */
export async function sendProjectCopy(db: Database.Database, folder: OnlineFolder, project: string, map: ProjectMap, from: string, k: { key: Buffer; epoch: number }, sign: (copy: ProjectCopy) => ProjectCopy): Promise<ProjectCopy> {
  const copy = sign({ ...makeProjectCopy(db, project, map, from), epoch: k.epoch });
  await folder.put(projectCopyFile(project), seal(k.key, projectCopyFile(project), copy));
  return copy;
}
/** A member's computer: take the project's full copy, then its streams continue from where the copy stopped. */
export async function bringProjectCopy(db: Database.Database, folder: OnlineFolder, project: string, keys: Buffer[], map: ProjectMap, fromOwner: (copy: ProjectCopy) => boolean): Promise<{ applied: number; dropped: number } | null> {
  ensure(db);
  const data = await folder.get(projectCopyFile(project));
  if (!data) return null;
  const key = keyForFile(keys, data);
  if (!key) throw new SealError('wrong_key');
  const copy = open<ProjectCopy>(key, projectCopyFile(project), data);
  if (copy?.v !== 1 || copy.project !== project || !Array.isArray(copy.changes)) throw new SealError('damaged');
  if (!fromOwner(copy)) throw new Error('team_copy_not_from_owner');
  const { keep, dropped } = rowsOfProject(db, map, project, copy.changes.filter(c => c.op === 'u'), true);
  const r = applyBatch(db, { v: 1, from: copy.from, first: 0, last: 0, schema: copy.schema, changes: keep });
  if (r.held) throw new Error('online_needs_update');
  noteRows(db, project, keep);
  const setSeen = db.prepare(`INSERT INTO ${SEEN} (project, writer, last, at) VALUES (?, ?, ?, ?) ON CONFLICT(project, writer) DO UPDATE SET last = MAX(last, excluded.last), at = excluded.at`);
  for (const [w, last] of Object.entries(copy.seen ?? {})) if (WRITER_PATH_RE.test(w) && Number.isSafeInteger(last)) setSeen.run(project, w, last, Date.now());
  return { applied: r.applied, dropped };
}
/** Forget a project on this computer (a member lost it): its rows by the map and what was seen of it. */
export function wipeProject(db: Database.Database, project: string, map: ProjectMap): number {
  ensure(db);
  let n = 0;
  db.transaction(() => {
    const rows = db.prepare(`SELECT tbl, pk FROM ${ROW_PROJECT} WHERE project = ?`).all(project) as { tbl: string; pk: string }[];
    for (const r of rows) {
      if (!map[r.tbl]) continue;
      const info = (db.prepare(`PRAGMA table_info(${q(r.tbl)})`).all() as { name: string; pk: number }[]).filter(c => c.pk > 0).sort((a, b) => a.pk - b.pk).map(c => c.name);
      const k = JSON.parse(r.pk) as unknown[];
      if (!info.length || info.length !== k.length) continue;
      n += db.prepare(`DELETE FROM ${q(r.tbl)} WHERE ${info.map(c => `${q(c)} IS ?`).join(' AND ')}`).run(...k).changes;
    }
    db.prepare(`DELETE FROM ${ROW_PROJECT} WHERE project = ?`).run(project);
    db.prepare(`DELETE FROM ${SEEN} WHERE project = ?`).run(project);
  })();
  return n;
}
export { openBytes };
