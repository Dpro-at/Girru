/**
 * QSL-01: whether this profile's stored values have all been moved to gq1 (<data>/at-rest-gq1.json).
 * Kept outside security/qsl so that module stays Node-crypto only.
 */
import fs from 'node:fs';
import path from 'node:path';
import { dataRoot } from './data-root.js';

const markerFile = () => path.join(dataRoot(), 'at-rest-gq1.json');
let migrated: { file: string; done: boolean } | null = null;

/** True once every stored value of this profile was moved to gq1: older-format values are refused. */
export function legacyAtRestRefused(): boolean {
  const file = markerFile();
  if (!migrated || migrated.file !== file) migrated = { file, done: fs.existsSync(file) };
  return migrated.done;
}
/** Written by the re-seal when no older-format value is left. */
export function markAtRestMigrated(at = new Date()): void {
  const file = markerFile();
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ v: 1, gq1Since: at.toISOString() }), { mode: 0o600 });
  fs.renameSync(tmp, file);
  migrated = { file, done: true };
}
/** Rollback only (tests on copies): older-format values are read again. */
export function clearAtRestMigrated(): void {
  fs.rmSync(markerFile(), { force: true });
  migrated = null;
}
