/**
 * ONLINE-SCHEDULES-01: one computer runs the scheduled work.
 *
 * With the work kept online, every computer of the owner holds the same schedules. Only
 * the computer named in `schedule_runner` runs them; the others show them and wait. The
 * row goes online like any other, so it means the same on every computer.
 *
 * Small on purpose: the schedulers import this file, never the whole online service.
 */
import { dbDriver } from '../../db/pg/config.js';
import { getDatabase } from '../../db/database.js';

export interface ScheduleSource {
  /** This computer runs the schedules now. */
  here(): boolean;
  /** This computer's id in the online folder; null while the work is not kept online. */
  me(): string | null;
}
let source: ScheduleSource | null = null;
/** The online service says which computer this is (it registers itself when it starts). */
export function setScheduleSource(s: ScheduleSource | null): void { source = s; }

function onlineHere(): boolean {
  try { return !!getDatabase().getDb().prepare("SELECT 1 FROM app_settings WHERE key = 'online.workspace'").get(); } catch { return false; }
}

/** May this computer run scheduled work now? Always, unless the work is kept online and another computer does it. */
export function schedulesRunHere(): boolean {
  if (dbDriver() !== 'sqlite') return true; // one shared database: its own claim keeps a run single
  if (source) return source.here();
  return !onlineHere(); // kept online, and the service has not started yet: wait for it
}

/**
 * For work that goes on by itself (a task run after a restart, a card that starts on its own):
 * an SQL condition for "this computer changed the row last", so a run another computer is
 * doing is never done a second time here. Rows nobody changed since the work went online
 * belong to the computer that runs the schedules. Empty while the work is not kept online.
 */
export function onlyMineSql(table: 'task_runs' | 'board_cards', id: string): string {
  if (dbDriver() !== 'sqlite') return '';
  const me = source?.me() ?? null;
  if (!me) return source || !onlineHere() ? '' : ' AND 0';
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(me)) return ' AND 0';
  return ` AND COALESCE((SELECT k.by FROM _girru_row_clock k WHERE k.tbl = '${table}' AND k.pk = json_array(${id})), '${schedulesRunHere() ? me : ''}') = '${me}'`;
}
