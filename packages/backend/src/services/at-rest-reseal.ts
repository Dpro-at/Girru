/**
 * QSL-01 Q4: move stored secrets between the older AES-GCM format and gq1.
 *
 * Covered: saved credentials (credentials table) and the Settings API keys
 * (app_settings and the legacy settings row "agent_settings").
 *
 * Read old, write new, one row at a time in a transaction: a value is replaced
 * only after the new record opens back to the same text. A value that does not
 * open is left exactly as it was and counted, never dropped. `to: 'legacy'` is
 * the rollback (back to the format older Girru versions read).
 *
 * Runs at start in the background only when GIRRU_AT_REST_GQ1=on; off by default.
 */
import { all, one, run, sql } from '../repositories/sql-steps.js';
import { credentialPlace, GQ1_MARKER, getEncryptionService, isGq1Stored } from '../credentials/encryption.js';
import { decrypt as decryptSetting, encrypt as encryptSetting, isEncrypted as isSettingEncrypted, isLegacyEncrypted, settingsKeyPlace } from '../settings/encryption.js';
import { openAtRest, sealAtRest } from '../security/qsl/at-rest.js';

export type ResealTarget = 'gq1' | 'legacy';
export interface ResealReport { credentials: { changed: number; kept: number; failed: number }; settings: { changed: number; kept: number; failed: number } }

const PROVIDERS = ['claude', 'openai'] as const;

export async function resealAtRest(to: ResealTarget): Promise<ResealReport> {
  const report: ResealReport = { credentials: { changed: 0, kept: 0, failed: 0 }, settings: { changed: 0, kept: 0, failed: 0 } };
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
  return report;
}

/** At start: re-seal in the background when the owner turned gq1 on. Never blocks start; logs counts only. */
export function startAtRestReseal(): void {
  if (process.env.GIRRU_AT_REST_GQ1 !== 'on') return;
  setTimeout(() => {
    resealAtRest('gq1').then(
      (r) => console.log(`[Secrets] gq1 re-seal: credentials ${r.credentials.changed} changed, ${r.credentials.failed} not readable (kept); settings keys ${r.settings.changed} changed, ${r.settings.failed} not readable (kept)`),
      () => console.warn('[Secrets] gq1 re-seal did not finish; stored values are unchanged'),
    );
  }, 2000).unref();
}
