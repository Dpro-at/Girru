/**
 * Secrets at rest in gq1 (QSL-01 Q4).
 *
 * Values Girru keeps encrypted in its databases (API keys in Settings, saved
 * credentials) move from the older "iv:tag:ciphertext" AES-256-GCM format to
 * gq1 records. gq1 adds a key id and binds each value to where it belongs
 * (purpose + context, e.g. the credential's id), so a value copied into another
 * row no longer opens.
 *
 * The key is derived from ENCRYPTION_KEY with HKDF (purpose "at-rest.v1"); the
 * key id names that derivation, so a later key change is visible in the record.
 *
 * On for every profile (Mohamed, 2026-12-10): values with a known place are
 * always written as gq1. Older values are moved once by the background re-seal
 * (services/at-rest-reseal.ts); when a run leaves none behind it writes
 * <data>/at-rest-gq1.json, and from then on an older-format value in a known
 * place is refused (legacyAtRestRefused in config/at-rest-state.ts). The rollback (`to: 'legacy'`, for
 * tests on copies) removes that marker first.
 */
import { createHash } from 'node:crypto';
import { parseHexKey32 } from '../../encryption/key-errors.js';
import { ALG } from './algorithms.js';
import { GQ1_PREFIX, open, seal, SealingKey } from './envelope.js';
import { deriveKey } from './hkdf.js';

export type AtRestContext = string[];

export const isGq1 = (value: unknown): boolean => typeof value === 'string' && value.startsWith(GQ1_PREFIX);

let cached: { hex: string; key: SealingKey } | null = null;
function atRestKey(): SealingKey {
  const hex = process.env.ENCRYPTION_KEY ?? '';
  if (cached && cached.hex === hex) return cached.key;
  const root = parseHexKey32('ENCRYPTION_KEY', hex);
  const kid = `ek-${createHash('sha256').update('girru-at-rest-kid\0').update(root).digest('hex').slice(0, 16)}`;
  cached?.key.destroy();
  cached = { hex, key: new SealingKey(kid, deriveKey(root, 'at-rest.v1')) };
  root.fill(0);
  return cached.key;
}

/** Seals a secret for one place (purpose like "settings.api-key", context like ["claude"]). */
export function sealAtRest(plaintext: string, purpose: string, context: AtRestContext): string {
  return seal(atRestKey(), plaintext, { purpose, context });
}

/** Opens a gq1 secret; throws QslError when it belongs elsewhere, was changed, or the key differs. */
export function openAtRest(text: string, purpose: string, context: AtRestContext): string {
  const key = atRestKey();
  return open((kid) => (kid === key.kid ? key : undefined), text, { purpose, context, allow: [ALG.A256GCM] }).toString('utf8');
}
