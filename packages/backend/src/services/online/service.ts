/**
 * REMOTE-DB-01 (boards DB1–DB4): keep the workspace online on the owner's server.
 *
 * All work and search stay on this computer's SQLite. When something changes it is
 * sent within seconds; other computers' changes are looked for every half minute.
 * If the server does not answer, the changes wait here and the status says so.
 *
 * This computer's online settings (which place, the key's vault id) are kept in
 * app_settings, which never goes online; the key itself lives in the vault.
 */
import type Database from 'better-sqlite3';
import { installCapture, removeCapture, RUNNER_TABLE, waitingCount } from './changes.js';
import { setScheduleSource } from './schedules.js';
import { exchangeOnce, onlineStatus, sendWaiting, type OnlineStatus } from './exchange.js';
import type { OnlineFolder } from './folder.js';
import { newOnlineKey } from './seal.js';

export const ONLINE_KEY = 'online.workspace';
const SEND_CHECK_MS = 2_000;
const LOOK_EVERY_MS = 30_000;
const TIDY_EVERY_MS = 6 * 3600_000;
const RETRY_AFTER_MS = 60_000;
/** ONLINE-SCHEDULES-01: after a start or a sleep, look once for a newer choice before running schedules. Longer than a retry, so a server that is down never stops them. */
const LOOK_STALE_MS = 3 * 60_000;

export interface OnlineConfig { placeId: string; computerId: string; keyCredentialId: string; since: string; /** ONLINE-SCHEDULES-01: this computer opened work another one kept online, so it never takes the schedules by itself. */ joined?: boolean; /** KEEP-ONLINE: 'password' when the key comes from the Girru password (no separate recovery key). */ keyFrom?: 'password' }

export interface OnlineDeps {
  db(): Database.Database;
  open(placeId: string): Promise<OnlineFolder>;
  storeKey(key: Buffer): Promise<string>;
  readKey(credentialId: string): Promise<Buffer>;
  forgetKey(credentialId: string): Promise<void>;
  computerId(): string;
  now(): number;
  /** TEAM-ACCESS-01: the team's part of a round (send shared projects' changes, take in members' writes). */
  /** ONLINE-SCHEDULES-01: for settings written before `joined` existed: did this computer join? */
  joined?(): boolean;
  /** TEAM-ACCESS-01: a reason this workspace may not be kept online (a team company workspace never is). */
  refuse?(): string | null;
  team?(db: Database.Database, folder: OnlineFolder, key: Buffer, computer: string): Promise<{ onBatch(batch: import('./changes.js').Batch): Promise<void>; after(): Promise<void> } | null>;
}

function readConfig(db: Database.Database): OnlineConfig | null {
  try {
    const r = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(ONLINE_KEY) as { value: string } | undefined;
    const v = r ? JSON.parse(r.value) as Partial<OnlineConfig> : null;
    return v && typeof v.placeId === 'string' && typeof v.computerId === 'string' && typeof v.keyCredentialId === 'string' && typeof v.since === 'string' ? v as OnlineConfig : null;
  } catch { return null; }
}
function writeConfig(db: Database.Database, c: OnlineConfig | null): void {
  db.exec('CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL)');
  if (!c) { db.prepare('DELETE FROM app_settings WHERE key = ?').run(ONLINE_KEY); return; }
  db.prepare('INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
    .run(ONLINE_KEY, JSON.stringify(c), Date.now());
}

export interface OnlineComputer { id: string; me: boolean; lastAt: number | null }
/** ONLINE-SCHEDULES-01: which computer runs the scheduled work (null: not chosen yet). */
export interface OnlineSchedules { here: boolean; computer: string | null }
export interface OnlineView extends OnlineStatus { schedules: OnlineSchedules; on: boolean; placeId: string | null; since: string | null; busy: boolean; computers: OnlineComputer[]; keyFrom?: 'password' }

export class OnlineWorkspace {
  private timer: NodeJS.Timeout | null = null;
  private lastTidy = 0;
  private running: Promise<void> | null = null;
  private lastLook = 0;
  private retryAt = 0;
  private key: Buffer | null = null;

  private freshRound = false;

  constructor(private deps: OnlineDeps) {}

  /** ONLINE-SCHEDULES-01: the computer chosen to run the schedules. */
  private runner(): string | null {
    try { return (this.deps.db().prepare(`SELECT computer FROM ${RUNNER_TABLE} WHERE id = 1`).get() as { computer: string } | undefined)?.computer ?? null; } catch { return null; }
  }
  private joined(c: OnlineConfig): boolean { return c.joined ?? this.deps.joined?.() ?? false; }
  private isRunner(c: OnlineConfig): boolean { const r = this.runner(); return r ? r === c.computerId : !this.joined(c); }
  /** Looked at the server a short time ago (or tried to): a choice made on another computer meanwhile is known. */
  private fresh(): boolean { return this.lastLook > 0 && Math.abs(this.deps.now() - this.lastLook) < LOOK_STALE_MS; }
  /** May scheduled work run on this computer now? */
  runsSchedules(): boolean {
    const c = this.config();
    return !c || (this.isRunner(c) && (this.fresh() || (!!this.running && this.freshRound)));
  }
  private nameRunner(computer: string): void {
    this.deps.db().prepare(`INSERT INTO ${RUNNER_TABLE} (id, computer, since) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET computer = excluded.computer, since = excluded.since`).run(computer, this.deps.now());
  }
  /** The owner chose this computer: it runs the schedules from now on, the others stop when they see it. */
  runSchedulesHere(): OnlineView {
    const c = this.config();
    if (!c) throw new Error('online_not_on');
    if (this.runner() !== c.computerId) this.nameRunner(c.computerId);
    return this.view();
  }

  config(): OnlineConfig | null { return readConfig(this.deps.db()); }
  /** TEAM-ACCESS-01: the key of the work online, for the team's own files (access list, project keys). */
  async workKey(): Promise<Buffer> { const c = this.config(); if (!c) throw new Error('online_not_on'); return this.key ??= await this.deps.readKey(c.keyCredentialId); }

  view(): OnlineView {
    const c = this.config();
    if (!c) return { schedules: { here: true, computer: null }, on: false, placeId: null, since: null, busy: false, computers: [], waiting: 0, lastSentAt: null, lastReceivedAt: null, problem: null, problemAt: null, needsUpdate: false };
    const db = this.deps.db();
    const st = onlineStatus(db);
    const computers: OnlineComputer[] = [{ id: c.computerId, me: true, lastAt: st.lastSentAt }];
    try { for (const r of db.prepare('SELECT computer, at FROM _girru_online_seen ORDER BY at DESC LIMIT 20').all() as { computer: string; at: number }[]) if (r.computer !== c.computerId) computers.push({ id: r.computer, me: false, lastAt: r.at }); } catch { /* nothing received yet */ }
    return { schedules: { here: this.isRunner(c), computer: this.runner() }, on: true, placeId: c.placeId, since: c.since, busy: !!this.running, computers, ...st, ...(c.keyFrom ? { keyFrom: c.keyFrom } : {}) };
  }

  /**
   * Keep this workspace online on a place. The first computer makes a new key; a
   * computer joining gets the key from the owner's other computer (step 5).
   */
  async turnOn(placeId: string, key: Buffer = newOnlineKey(), keyFrom?: 'password'): Promise<OnlineView> {
    if (this.config()) throw new Error('online_already_on');
    const refused = this.deps.refuse?.();
    if (refused) throw new Error(refused);
    const folder = await this.deps.open(placeId); // proves the server answers before anything changes here
    await folder.close();
    const db = this.deps.db();
    const keyCredentialId = await this.deps.storeKey(key);
    const computerId = this.deps.computerId();
    try {
      installCapture(db, computerId);
      writeConfig(db, { placeId, computerId, keyCredentialId, since: new Date(this.deps.now()).toISOString(), joined: false, ...(keyFrom ? { keyFrom } : {}) });
    } catch (e) { removeCapture(db); await this.deps.forgetKey(keyCredentialId); throw e; }
    this.key = key;
    this.start();
    return this.view();
  }

  /** Stop keeping online: nothing more is sent; the work on this computer stays as it is. */
  async turnOff(): Promise<OnlineView> {
    this.stop();
    const c = this.config();
    if (!c) return this.view();
    const db = this.deps.db();
    removeCapture(db);
    writeConfig(db, null);
    setScheduleSource(null);
    await this.deps.forgetKey(c.keyCredentialId);
    this.key = null;
    return this.view();
  }

  /** One round now (Send now; also each timer step that has work). */
  roundNow(): Promise<void> {
    if (this.running) return this.running;
    const c = this.config();
    if (!c) return Promise.resolve();
    this.freshRound = this.fresh();
    this.running = (async () => {
      let folder: OnlineFolder | null = null;
      try {
        this.key ??= await this.deps.readKey(c.keyCredentialId);
        folder = await this.deps.open(c.placeId);
        const team = this.deps.team ? await this.deps.team(this.deps.db(), folder, this.key, c.computerId).catch(() => null) : null;
        const hook = team ? (b: import('./changes.js').Batch) => team.onBatch(b) : undefined;
        await exchangeOnce(this.deps.db(), folder, this.key, hook);
        // ONLINE-SCHEDULES-01: nobody was chosen yet (and the other computers' changes are in): the computer the work began on.
        if (this.config() && !this.runner() && !this.joined(c)) {
          this.nameRunner(c.computerId);
          await sendWaiting(this.deps.db(), folder, this.key, hook);
        }
        await team?.after().catch(() => undefined);
        this.retryAt = 0;
        // KEEP-ONLINE: every few hours, note what was taken, refresh the weekly full copy and remove change files nobody needs. Never a problem to show.
        if (this.deps.now() - this.lastTidy >= TIDY_EVERY_MS) {
          this.lastTidy = this.deps.now();
          const { tidyOnline } = await import('./tidy.js');
          await tidyOnline(this.deps.db(), folder, this.key, this.deps.now()).catch(() => undefined);
        }
      } catch {
        // exchangeOnce keeps the reason for the status; opening the folder can fail before it.
        const db = this.deps.db();
        onlineStatus(db); // makes sure the status row exists
        db.prepare("UPDATE _girru_online_status SET error = COALESCE(error, 'online_server_not_answering'), error_at = ? WHERE id = 1").run(this.deps.now());
        this.retryAt = this.deps.now() + RETRY_AFTER_MS;
      } finally {
        this.lastLook = this.deps.now();
        await folder?.close().catch(() => undefined);
        this.running = null;
      }
    })();
    return this.running;
  }

  /** The timer's step: send soon after a change, look for other computers' changes every half minute. */
  async tick(): Promise<void> {
    if (!this.config() || this.running) return;
    const now = this.deps.now();
    if (now < this.retryAt) return;
    const waiting = waitingCount(this.deps.db()) > 0;
    if (waiting || now - this.lastLook >= LOOK_EVERY_MS) await this.roundNow();
  }

  /** On start: the tables may have changed with an update, so the change capture is laid again first. */
  resume(): void {
    const c = this.config();
    if (!c) return;
    installCapture(this.deps.db(), c.computerId);
    this.start();
  }

  start(): void {
    setScheduleSource({ here: () => this.runsSchedules(), me: () => this.config()?.computerId ?? null });
    if (this.timer || !this.config()) return;
    this.timer = setInterval(() => { void this.tick().catch(() => undefined); }, SEND_CHECK_MS);
    this.timer.unref();
  }
  stop(): void { if (this.timer) { clearInterval(this.timer); this.timer = null; } }

  /** When Girru closes: send what is waiting, bounded so closing never hangs. */
  async onQuit(limitMs = 10_000): Promise<void> {
    this.stop();
    if (!this.config() || waitingCount(this.deps.db()) === 0) return;
    await Promise.race([this.roundNow(), new Promise((r) => setTimeout(r, limitMs).unref())]);
  }
}
