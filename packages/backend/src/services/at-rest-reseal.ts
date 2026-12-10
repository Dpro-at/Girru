/**
 * QSL-01 Q4: move stored secrets between the older AES-GCM format and gq1.
 *
 * Covered: saved credentials (credentials table), the Settings API keys
 * (app_settings and the legacy settings row "agent_settings"), and (Q4b) the
 * encrypted columns of tool approvals, phones and this computer's phone
 * identity, team results, task contracts, task runs and their step results.
 *
 * Task runs that are not finished, and the contract of a task with such a run,
 * are skipped: a stored run keeps a fingerprint of those exact records and
 * would be refused if they changed under it. They are moved at a later start.
 *
 * Read old, write new, one row at a time in a transaction: a value is replaced
 * only after the new record opens back to the same text. A value that does not
 * open is left exactly as it was and counted, never dropped. `to: 'legacy'` is
 * the rollback (back to the format older Girru versions read).
 *
 * Runs at start in the background on every profile until nothing older is left
 * (then the marker in security/qsl/at-rest.ts is written and older values are refused).
 */
import { all, one, run, sql } from '../repositories/sql-steps.js';
import { credentialPlace, GQ1_MARKER, getEncryptionService, isGq1Stored, rowPlace, type ValuePlace } from '../credentials/encryption.js';
import { decrypt as decryptSetting, encrypt as encryptSetting, isEncrypted as isSettingEncrypted, isLegacyEncrypted, settingsKeyPlace } from '../settings/encryption.js';
import { openAtRest, sealAtRest } from '../security/qsl/at-rest.js';
import { clearAtRestMigrated, legacyAtRestRefused, markAtRestMigrated } from '../config/at-rest-state.js';

export type ResealTarget = 'gq1' | 'legacy';
export interface ResealCount { changed: number; kept: number; failed: number }
export interface ResealReport { credentials: ResealCount; settings: ResealCount; rows: ResealCount & { skipped: number } }

/** Q4b: one encrypted column (value, iv, tag) and how to name its place from the row. */
interface Column { table: string; key: string[]; value: string; iv: string; tag: string; place: (row: Record<string, unknown>) => ValuePlace; skip?: string }
const ACTIVE_RUN = "status IN ('queued', 'running', 'waiting_approval')";
const COLUMNS: Column[] = [
  { table: 'tool_approvals', key: ['id'], value: 'params_encrypted', iv: 'params_iv', tag: 'params_tag', place: (r) => rowPlace('tool_approvals', 'params', String(r.id)) },
  { table: 'phone_devices', key: ['id'], value: 'notify_key_enc', iv: 'notify_key_iv', tag: 'notify_key_tag', place: (r) => rowPlace('phone_devices', 'notify_key', String(r.id)) },
  { table: 'phone_devices', key: ['id'], value: 'push_enc', iv: 'push_iv', tag: 'push_tag', place: (r) => rowPlace('phone_devices', 'push', String(r.id)) },
  { table: 'phone_identity', key: ['id'], value: 'private_key_enc', iv: 'private_key_iv', tag: 'private_key_tag', place: (r) => rowPlace('phone_identity', 'private_key', String(r.id)) },
  { table: 'team_delegation_results', key: ['id'], value: 'result_encrypted', iv: 'result_iv', tag: 'result_tag', place: (r) => rowPlace('team_delegation_results', 'result', String(r.id)) },
  { table: 'task_contracts', key: ['task_id'], value: 'contract_encrypted', iv: 'contract_iv', tag: 'contract_tag', place: (r) => rowPlace('task_contracts', 'contract', String(r.task_id)),
    skip: `EXISTS (SELECT 1 FROM task_runs r WHERE r.task_id = task_contracts.task_id AND r.${ACTIVE_RUN})` },
  { table: 'task_runs', key: ['id'], value: 'input_encrypted', iv: 'input_iv', tag: 'input_tag', place: (r) => rowPlace('task_runs', 'input', String(r.id)), skip: ACTIVE_RUN },
  { table: 'task_runs', key: ['id'], value: 'contract_encrypted', iv: 'contract_iv', tag: 'contract_tag', place: (r) => rowPlace('task_runs', 'contract', String(r.id)), skip: ACTIVE_RUN },
  { table: 'task_run_steps', key: ['run_id', 'step_index'], value: 'result_encrypted', iv: 'result_iv', tag: 'result_tag', place: (r) => rowPlace('task_run_steps', 'result', String(r.run_id), Number(r.step_index)),
    skip: `EXISTS (SELECT 1 FROM task_runs r WHERE r.id = task_run_steps.run_id AND r.${ACTIVE_RUN})` },
];

const PROVIDERS = ['claude', 'openai'] as const;

export async function resealAtRest(to: ResealTarget): Promise<ResealReport> {
  const report: ResealReport = { credentials: { changed: 0, kept: 0, failed: 0 }, settings: { changed: 0, kept: 0, failed: 0 }, rows: { changed: 0, kept: 0, failed: 0, skipped: 0 } };
  if (to === 'legacy') clearAtRestMigrated(); // rollback: older values must be readable again
  const enc = getEncryptionService();
  const db = sql();

  // Saved credentials.
  let rows: Array<{ id: string; encrypted_value: string; iv: string; auth_tag: string }> = [];
  try { rows = await db.read(all('SELECT id, encrypted_value, iv, auth_tag FROM credentials')); } catch { /* no credentials table yet */ }
  {
    for (const r of rows) {
      const isNew = isGq1Stored(r.iv, r.auth_tag);
      if ((to === 'gq1') === isNew) { report.credentials.kept++; continue; }
      try {
        const place = credentialPlace(r.id);
        const plain = await enc.decrypt(r.encrypted_value, r.iv, r.auth_tag, place);
        let next: { encrypted: string; iv: string; authTag: string };
        if (to === 'gq1') {
          next = { encrypted: sealAtRest(plain, place.purpose, place.context), iv: GQ1_MARKER, authTag: GQ1_MARKER };
          if (openAtRest(next.encrypted, place.purpose, place.context) !== plain) throw new Error('read-back');
        } else {
          next = await enc.encrypt(plain); // no place: the older format
          if ((await enc.decrypt(next.encrypted, next.iv, next.authTag)) !== plain) throw new Error('read-back');
        }
        const changed = await db.tx(function* () {
          return yield* run('UPDATE credentials SET encrypted_value = ?, iv = ?, auth_tag = ? WHERE id = ? AND encrypted_value = ? AND iv = ? AND auth_tag = ?',
            next.encrypted, next.iv, next.authTag, r.id, r.encrypted_value, r.iv, r.auth_tag);
        });
        if (changed.changes === 1) report.credentials.changed++; else report.credentials.kept++; // changed meanwhile: left as it is now
      } catch { report.credentials.failed++; }
    }
  }

  // Settings API keys: the current row and the legacy row hold the same JSON shape.
  for (const [table, key] of [['app_settings', 'agent_settings'], ['settings', 'agent_settings']] as const) {
    let row: { value?: string } | undefined;
    try { row = await db.read(one<{ value?: string }>(`SELECT value FROM ${table} WHERE key = ?`, key)); } catch { continue; }
    if (!row?.value) continue;
    let value: Record<string, { apiKey?: string } | undefined>;
    try { value = JSON.parse(row.value); } catch { continue; }
    let dirty = false;
    for (const provider of PROVIDERS) {
      const stored = value?.[provider]?.apiKey;
      if (!stored || !isSettingEncrypted(stored)) continue;
      const isNew = !isLegacyEncrypted(stored);
      if ((to === 'gq1') === isNew) { report.settings.kept++; continue; }
      try {
        const place = settingsKeyPlace(provider);
        const plain = decryptSetting(stored, place);
        const next = to === 'gq1' ? sealAtRest(plain, place.purpose, place.context) : encryptSetting(plain); // no place: the older format
        if (decryptSetting(next, place) !== plain) throw new Error('read-back');
        value[provider]!.apiKey = next;
        dirty = true;
        report.settings.changed++;
      } catch { report.settings.failed++; }
    }
    if (dirty) {
      const changed = await db.tx(function* () {
        return yield* run(`UPDATE ${table} SET value = ? WHERE key = ? AND value = ?`, JSON.stringify(value), key, row!.value!);
      });
      if (changed.changes !== 1) report.settings.changed = 0; // changed meanwhile: nothing written, try again next start
    }
  }

  // Q4b: the other encrypted columns, row by row, same rules as credentials.
  for (const c of COLUMNS) {
    const keys = c.key.join(', ');
    let rows: Array<Record<string, any>> = [];
    try {
      rows = await db.read(all(`SELECT ${keys}, ${c.value} AS v, ${c.iv} AS i, ${c.tag} AS t${c.skip ? `, CASE WHEN ${c.skip} THEN 1 ELSE 0 END AS busy` : ''} FROM ${c.table} WHERE ${c.value} IS NOT NULL`));
    } catch { continue; } // table not there in this database
    for (const r of rows) {
      if (!r.v || !r.i || !r.t) continue;
      const isNew = isGq1Stored(r.i, r.t);
      if ((to === 'gq1') === isNew) { report.rows.kept++; continue; }
      if (Number(r.busy) === 1) { report.rows.skipped++; continue; }
      try {
        const place = c.place(r);
        const plain = await enc.decrypt(r.v, r.i, r.t, place);
        let next: { encrypted: string; iv: string; authTag: string };
        if (to === 'gq1') {
          next = { encrypted: sealAtRest(plain, place.purpose, place.context), iv: GQ1_MARKER, authTag: GQ1_MARKER };
          if (openAtRest(next.encrypted, place.purpose, place.context) !== plain) throw new Error('read-back');
        } else {
          next = await enc.encrypt(plain);
          if ((await enc.decrypt(next.encrypted, next.iv, next.authTag)) !== plain) throw new Error('read-back');
        }
        const where = c.key.map((k) => `${k} = ?`).join(' AND ');
        const changed = await db.tx(function* () {
          return yield* run(`UPDATE ${c.table} SET ${c.value} = ?, ${c.iv} = ?, ${c.tag} = ? WHERE ${where} AND ${c.value} = ? AND ${c.iv} = ? AND ${c.tag} = ?${c.skip ? ` AND NOT (${c.skip})` : ''}`,
            next.encrypted, next.iv, next.authTag, ...c.key.map((k) => r[k]), r.v, r.i, r.t);
        });
        if (changed.changes === 1) report.rows.changed++; else report.rows.kept++;
      } catch { report.rows.failed++; }
    }
  }
  return report;
}

/**
 * The one-time move: older values become gq1; when none is left (nothing unreadable, nothing in
 * use), the profile is marked and older values are refused from then on. Returns whether it is done.
 */
export async function migrateAtRest(): Promise<{ done: boolean; report: ResealReport | null }> {
  if (legacyAtRestRefused()) return { done: true, report: null };
  const r = await resealAtRest('gq1');
  const done = r.credentials.failed === 0 && r.settings.failed === 0 && r.rows.failed === 0 && r.rows.skipped === 0;
  if (done) markAtRestMigrated();
  return { done, report: r };
}

/** At start, in the background on every profile until done. Never blocks start; logs counts only. */
export function startAtRestReseal(): void {
  if (legacyAtRestRefused()) return;
  setTimeout(() => {
    migrateAtRest().then(
      ({ report: r }) => r && console.log(`[Secrets] gq1 re-seal: credentials ${r.credentials.changed} changed, ${r.credentials.failed} not readable (kept); settings keys ${r.settings.changed} changed, ${r.settings.failed} not readable (kept); other records ${r.rows.changed} changed, ${r.rows.skipped} in use (later), ${r.rows.failed} not readable (kept)`),
      () => console.warn('[Secrets] gq1 re-seal did not finish; stored values are unchanged'),
    );
  }, 2000).unref();
}
