/**
 * REMOTE-DB-01 (boards DB1–DB4): "Your work online".
 *
 * Every computer keeps working on its own SQLite database. This module records
 * each row that changes (SQLite triggers, so every connection and code path is
 * covered), packs the changes into batches for the server folder, and applies
 * the batches other computers wrote.
 *
 * Rules (decisions D4, D9):
 *  - a row is identified by its table and primary key;
 *  - new rows always join; the same row changed on two computers: the change
 *    with the later time wins (ties: the larger computer id), the other is kept
 *    only in that row's own history if the table has one;
 *  - tables that belong to one computer (sign-ins, sessions, secrets, device
 *    links, local file scans, encryption state, local logs) never leave it.
 *
 * No network and no encryption here: see the transport module.
 */
import type Database from 'better-sqlite3';

/** Tables that stay on each computer (D: "Stays on each computer" on DB1). */
const LOCAL_TABLES = new Set([
  'migrations', 'schema_layout', 'approval_proof_policy',
  'auth_sessions', 'login_attempts', 'login_devices', 'gateway_sessions', 'session_capabilities',
  'verification_challenges', 'verification_receipts',
  'credentials', 'skill_secrets', 'ssh_hosts',
  'dpro_trusted_devices', 'dpro_local_principals', 'dpro_account_standing', 'dpro_workspaces', 'dpro_workspace_resources', 'dpro_import_requests',
  'job_executions', 'audit_logs', 'interactive_usage', 'paid_usage', 'cost_analytics', 'change_events', 'change_scopes',
  'projection_state', 'camera_sessions', 'coding_app_runs', 'performance_profiles', 'local_agent_imports',
  'memory_key_state', 'memory_cache_revisions', 'memory_consolidation_log', 'memory_recall_changes',
  'agent_paths', 'file_reservations', // TEAM-FILES-01: folders and files of this computer
  'phone_devices', 'phone_identity', 'phone_approvals_shown', 'phone_settings',
  // Per-install settings: backup places (their sign-ins live in this computer's vault), moved apps, channels.
  'app_settings',
  'workspace_control_drafts', 'workspace_control_operations',
  // "Always allow" for a friend's tasks: a permission for this computer only.
  'person_task_rules',
]);
/** Families of tables that stay on each computer. */
const LOCAL_PREFIXES = ['sqlite_', '_girru_', 'computer_', 'discovery_', 'doc_index_', 'extension', 'memory_encryption_', 'memory_bridge_', 'mcp_server', 'mcp_found_', 'mcp_grant_'];

export const CHANGES_TABLE = '_girru_changes';
const STATE_TABLE = '_girru_online_state';
const CLOCK_TABLE = '_girru_row_clock';
/** KEEP-ONLINE: when the same row was changed on two computers, the edit that lost is kept here (on this computer only, the newest few thousand). */
export const HISTORY_TABLE = '_girru_row_history';
/** ONLINE-SCHEDULES-01: one row, shared like the work itself: the computer that runs the schedules (see schedules.ts). */
export const RUNNER_TABLE = 'schedule_runner';
const HISTORY_KEEP = 5000;
const TRIGGER_PREFIX = '_girru_t_';

export interface SyncedTable { name: string; pk: string[]; columns: string[] }

const q = (name: string) => '"' + name.replace(/"/g, '""') + '"';
const NOW_MS = "CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)";

/** Is this table kept on this computer only? */
export function isLocalTable(name: string): boolean {
  return LOCAL_TABLES.has(name) || LOCAL_PREFIXES.some(p => name.startsWith(p));
}

/** The tables whose rows go online, with their primary key and columns. */
export function syncedTables(db: Database.Database): SyncedTable[] {
  const rows = db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table'").all() as { name: string; sql: string | null }[];
  const virtual = rows.filter(r => /^CREATE\s+VIRTUAL/i.test(r.sql ?? '')).map(r => r.name);
  const out: SyncedTable[] = [];
  for (const r of rows) {
    if (isLocalTable(r.name) || virtual.includes(r.name) || virtual.some(v => r.name.startsWith(v + '_'))) continue;
    const info = db.prepare(`PRAGMA table_info(${q(r.name)})`).all() as { name: string; pk: number }[];
    const pk = info.filter(c => c.pk > 0).sort((a, b) => a.pk - b.pk).map(c => c.name);
    // A table without a primary key has no shared identity between computers.
    if (!pk.length) continue;
    out.push({ name: r.name, pk, columns: info.map(c => c.name) });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Create the bookkeeping tables and one set of triggers per synced table.
 * Safe to run on every start (after migrations): missing triggers are added,
 * triggers of tables that went away or became local are dropped.
 */
export function installCapture(db: Database.Database, computerId: string): { tables: number } {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(computerId)) throw new Error('online_computer_id_invalid');
  db.exec(`
    CREATE TABLE IF NOT EXISTS ${CHANGES_TABLE} (seq INTEGER PRIMARY KEY AUTOINCREMENT, tbl TEXT NOT NULL, pk TEXT NOT NULL, op TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS ${STATE_TABLE} (id INTEGER PRIMARY KEY CHECK (id = 1), me TEXT NOT NULL, applying INTEGER NOT NULL DEFAULT 0, sent_seq INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS ${CLOCK_TABLE} (tbl TEXT NOT NULL, pk TEXT NOT NULL, at INTEGER NOT NULL, by TEXT NOT NULL, PRIMARY KEY (tbl, pk)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS ${RUNNER_TABLE} (id INTEGER PRIMARY KEY CHECK (id = 1), computer TEXT NOT NULL, since INTEGER NOT NULL);
  `);
  db.prepare(`INSERT INTO ${STATE_TABLE} (id, me) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET me = excluded.me`).run(computerId);
  const tables = syncedTables(db);
  const wanted = new Set<string>();
  const tx = db.transaction(() => {
    for (const t of tables) {
      const keyOf = (row: 'NEW' | 'OLD') => `json_array(${t.pk.map(c => `${row}.${q(c)}`).join(', ')})`;
      const guard = `(SELECT applying FROM ${STATE_TABLE} WHERE id = 1) = 0`;
      const record = (row: 'NEW' | 'OLD', op: 'u' | 'd') => `
        INSERT INTO ${CHANGES_TABLE} (tbl, pk, op, at) VALUES ('${t.name.replace(/'/g, "''")}', ${keyOf(row)}, '${op}', ${NOW_MS});
        INSERT INTO ${CLOCK_TABLE} (tbl, pk, at, by) VALUES ('${t.name.replace(/'/g, "''")}', ${keyOf(row)}, ${NOW_MS}, (SELECT me FROM ${STATE_TABLE} WHERE id = 1))
          ON CONFLICT(tbl, pk) DO UPDATE SET at = excluded.at, by = excluded.by;`;
      const name = (op: string) => TRIGGER_PREFIX + op + '_' + t.name;
      for (const n of ['i', 'u', 'd']) wanted.add(name(n));
      db.exec(`DROP TRIGGER IF EXISTS ${q(name('i'))}; DROP TRIGGER IF EXISTS ${q(name('u'))}; DROP TRIGGER IF EXISTS ${q(name('d'))};`);
      db.exec(`CREATE TRIGGER ${q(name('i'))} AFTER INSERT ON ${q(t.name)} WHEN ${guard} BEGIN ${record('NEW', 'u')} END;`);
      // An update that changes the key is a removal of the old row plus a new row.
      db.exec(`CREATE TRIGGER ${q(name('u'))} AFTER UPDATE ON ${q(t.name)} WHEN ${guard} BEGIN
        INSERT INTO ${CHANGES_TABLE} (tbl, pk, op, at) SELECT '${t.name.replace(/'/g, "''")}', ${keyOf('OLD')}, 'd', ${NOW_MS} WHERE ${keyOf('OLD')} <> ${keyOf('NEW')};
        ${record('NEW', 'u')} END;`);
      db.exec(`CREATE TRIGGER ${q(name('d'))} AFTER DELETE ON ${q(t.name)} WHEN ${guard} BEGIN ${record('OLD', 'd')} END;`);
    }
    const existing = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE '${TRIGGER_PREFIX}%'`).all() as { name: string }[];
    for (const e of existing) if (!wanted.has(e.name)) db.exec(`DROP TRIGGER IF EXISTS ${q(e.name)}`);
  });
  tx();
  return { tables: tables.length };
}

/** Remove every trigger and bookkeeping table (owner pressed "Stop keeping online"). */
export function removeCapture(db: Database.Database): void {
  const triggers = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE '${TRIGGER_PREFIX}%'`).all() as { name: string }[];
  db.transaction(() => {
    for (const t of triggers) db.exec(`DROP TRIGGER IF EXISTS ${q(t.name)}`);
    const own = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE '\\_girru\\_%' ESCAPE '\\'").all() as { name: string }[];
    for (const t of own) db.exec(`DROP TABLE IF EXISTS ${q(t.name)}`);
    db.exec(`DROP TABLE IF EXISTS ${RUNNER_TABLE}`);
  })();
}

type Cell = null | number | string | { b64: string } | { big: string };
export interface RowChange { t: string; k: unknown[]; op: 'u' | 'd'; at: number; row?: Record<string, Cell> }
export interface Batch { v: 1; from: string; first: number; last: number; schema: string; changes: RowChange[] }

const encodeCell = (v: unknown): Cell => {
  if (v === null || v === undefined) return null;
  if (typeof v === 'bigint') return { big: v.toString() };
  if (Buffer.isBuffer(v)) return { b64: v.toString('base64') };
  if (typeof v === 'number' || typeof v === 'string') return v;
  return String(v);
};
const decodeCell = (v: Cell): unknown => {
  if (v === null || typeof v !== 'object') return v;
  if ('b64' in v) return Buffer.from(v.b64, 'base64');
  if ('big' in v) return BigInt(v.big);
  return null;
};

/** The latest migration this database has, so a batch is applied only on the same schema or newer. */
export function schemaMark(db: Database.Database): string {
  const r = db.prepare('SELECT id FROM migrations ORDER BY id DESC LIMIT 1').get() as { id: string } | undefined;
  return r?.id ?? '';
}

/** Changes recorded here and not sent yet, as one batch (several changes to one row become one). */
export function collectBatch(db: Database.Database, limit = 2000): Batch | null {
  const state = db.prepare(`SELECT me, sent_seq FROM ${STATE_TABLE} WHERE id = 1`).get() as { me: string; sent_seq: number } | undefined;
  if (!state) return null;
  const rows = db.prepare(`SELECT seq, tbl, pk, op, at FROM ${CHANGES_TABLE} WHERE seq > ? ORDER BY seq LIMIT ?`).all(state.sent_seq, limit) as { seq: number; tbl: string; pk: string; op: 'u' | 'd'; at: number }[];
  if (!rows.length) return null;
  const tables = new Map(syncedTables(db).map(t => [t.name, t]));
  const last = new Map<string, { tbl: string; pk: string; op: 'u' | 'd'; at: number; seq: number }>();
  for (const r of rows) { const key = r.tbl + '\n' + r.pk; last.delete(key); last.set(key, r); }
  const changes: RowChange[] = [];
  for (const r of last.values()) {
    const t = tables.get(r.tbl);
    if (!t) continue;
    const k = JSON.parse(r.pk) as unknown[];
    if (r.op === 'd') { changes.push({ t: r.tbl, k, op: 'd', at: r.at }); continue; }
    const where = t.pk.map(c => `${q(c)} IS ?`).join(' AND ');
    const found = db.prepare(`SELECT * FROM ${q(t.name)} WHERE ${where}`).get(...k) as Record<string, unknown> | undefined;
    // Gone again before it was sent: send the removal.
    if (!found) { changes.push({ t: r.tbl, k, op: 'd', at: r.at }); continue; }
    const row: Record<string, Cell> = {};
    for (const c of t.columns) row[c] = encodeCell(found[c]);
    changes.push({ t: r.tbl, k, op: 'u', at: r.at, row });
  }
  return { v: 1, from: state.me, first: rows[0].seq, last: rows[rows.length - 1].seq, schema: schemaMark(db), changes };
}

/** After the batch reached the server: forget what was sent. */
export function markSent(db: Database.Database, lastSeq: number): void {
  db.transaction(() => {
    db.prepare(`UPDATE ${STATE_TABLE} SET sent_seq = MAX(sent_seq, ?) WHERE id = 1`).run(lastSeq);
    db.prepare(`DELETE FROM ${CHANGES_TABLE} WHERE seq <= ?`).run(lastSeq);
  })();
}

/** How many changes wait to be sent (the footer's "12 waiting"). */
export function waitingCount(db: Database.Database): number {
  const r = db.prepare(`SELECT COUNT(DISTINCT tbl || char(10) || pk) AS n FROM ${CHANGES_TABLE}`).get() as { n: number } | undefined;
  return r?.n ?? 0;
}

export interface ApplyResult { applied: number; skipped: number; failed: number; held: boolean }

/**
 * Apply a batch another computer wrote. Returns held=true (nothing applied) when the
 * batch comes from a newer Girru schema: this computer applies it after it updates.
 */
export function applyBatch(db: Database.Database, batch: Batch): ApplyResult {
  if (batch.v !== 1 || !Array.isArray(batch.changes)) throw new Error('online_batch_invalid');
  const me = (db.prepare(`SELECT me FROM ${STATE_TABLE} WHERE id = 1`).get() as { me: string } | undefined)?.me;
  if (!me) throw new Error('online_not_installed');
  if (batch.from === me) return { applied: 0, skipped: batch.changes.length, failed: 0, held: false };
  if (batch.schema && batch.schema > schemaMark(db)) return { applied: 0, skipped: 0, failed: 0, held: true };
  const tables = new Map(syncedTables(db).map(t => [t.name, t]));
  const clockOf = db.prepare(`SELECT at, by FROM ${CLOCK_TABLE} WHERE tbl = ? AND pk = ?`);
  const setClock = db.prepare(`INSERT INTO ${CLOCK_TABLE} (tbl, pk, at, by) VALUES (?, ?, ?, ?) ON CONFLICT(tbl, pk) DO UPDATE SET at = excluded.at, by = excluded.by`);
  db.exec(`CREATE TABLE IF NOT EXISTS ${HISTORY_TABLE} (id INTEGER PRIMARY KEY AUTOINCREMENT, tbl TEXT NOT NULL, pk TEXT NOT NULL, op TEXT NOT NULL, row TEXT, at INTEGER NOT NULL, by TEXT NOT NULL, kept_at INTEGER NOT NULL)`);
  const keep = db.prepare(`INSERT INTO ${HISTORY_TABLE} (tbl, pk, op, row, at, by, kept_at) VALUES (?, ?, ?, ?, ?, ?, ?)`);
  let kept = 0;
  let applied = 0, skipped = 0, failed = 0;
  // The other computer's own cascades arrive as their own removals, so foreign keys are
  // not enforced while its rows go in (the order inside a batch is not parent-first).
  const fk = db.pragma('foreign_keys', { simple: true }) as number;
  db.pragma('foreign_keys = OFF');
  try {
    db.transaction(() => {
      db.prepare(`UPDATE ${STATE_TABLE} SET applying = 1 WHERE id = 1`).run();
      try {
        for (const c of batch.changes) {
          const t = tables.get(c.t);
          if (!t || !Array.isArray(c.k) || c.k.length !== t.pk.length || typeof c.at !== 'number') { skipped++; continue; }
          const pkText = JSON.stringify(c.k);
          const mine = clockOf.get(c.t, pkText) as { at: number; by: string } | undefined;
          if (mine && (mine.at > c.at || (mine.at === c.at && mine.by > batch.from))) {
            // The other computer's edit lost: kept, never just dropped.
            if (mine.by !== batch.from) { keep.run(c.t, pkText, c.op, c.row ? JSON.stringify(c.row) : null, c.at, batch.from, Date.now()); kept++; }
            skipped++; continue;
          }
          const where = t.pk.map(col => `${q(col)} IS ?`).join(' AND ');
          // This row was last changed by someone else: what it holds now is kept before the newer edit replaces it.
          if (mine && mine.by !== batch.from) {
            const found = db.prepare(`SELECT * FROM ${q(t.name)} WHERE ${where}`).get(...c.k) as Record<string, unknown> | undefined;
            if (found) { const row: Record<string, Cell> = {}; for (const col of t.columns) row[col] = encodeCell(found[col]); keep.run(c.t, pkText, 'u', JSON.stringify(row), mine.at, mine.by, Date.now()); kept++; }
          }
          try {
            if (c.op === 'd') {
              db.prepare(`DELETE FROM ${q(t.name)} WHERE ${where}`).run(...c.k);
            } else if (c.op === 'u') {
              // Only the columns both sides know (a newer Girru may have added some).
              const cols = t.columns.filter(col => c.row && Object.prototype.hasOwnProperty.call(c.row, col));
              if (!t.pk.every(col => cols.includes(col))) { skipped++; continue; }
              const values = cols.map(col => decodeCell(c.row![col]));
              const rest = cols.filter(col => !t.pk.includes(col));
              const update = rest.length ? `DO UPDATE SET ${rest.map(col => `${q(col)} = excluded.${q(col)}`).join(', ')}` : 'DO NOTHING';
              db.prepare(`INSERT INTO ${q(t.name)} (${cols.map(q).join(', ')}) VALUES (${cols.map(() => '?').join(', ')}) ON CONFLICT(${t.pk.map(q).join(', ')}) ${update}`).run(...values);
            } else { skipped++; continue; }
          } catch {
            // e.g. another unique rule on this computer: keep going, the row stays as it is here.
            failed++; continue;
          }
          setClock.run(c.t, pkText, c.at, batch.from);
          applied++;
        }
      } finally {
        db.prepare(`UPDATE ${STATE_TABLE} SET applying = 0 WHERE id = 1`).run();
        if (kept) db.prepare(`DELETE FROM ${HISTORY_TABLE} WHERE id <= (SELECT MAX(id) FROM ${HISTORY_TABLE}) - ?`).run(HISTORY_KEEP);
      }
    })();
  } finally {
    if (fk) db.pragma('foreign_keys = ON');
  }
  return { applied, skipped, failed, held: false };
}
