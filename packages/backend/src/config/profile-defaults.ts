/**
 * QSL-01 (Mohamed, 2026-12-10): protections that are on from the start only for profiles made by
 * this version or later. The file is written once, on the first start of a new profile (no
 * secrets and no database before that start). Older profiles have no file and keep their
 * behaviour until the owner moves them; nothing here changes an existing profile.
 */
import fs from 'node:fs';
import path from 'node:path';
import { dataRoot } from './data-root.js';

export const PROFILE_DEFAULTS_FILE = 'profile-defaults.json';
export interface ProfileDefaults { linkG2: boolean }
const NONE: ProfileDefaults = { linkG2: false };

/** True when this data folder has never started: no secrets file (plain or sealed) and no database. */
export function isNewProfile(dataDir: string, databasePath: string): boolean {
  return !['secrets.env', 'secrets.sealed'].some((f) => fs.existsSync(path.join(dataDir, f))) && !fs.existsSync(databasePath);
}

/** Write the new-profile defaults (only if no file is there yet). */
export function recordNewProfileDefaults(dataDir: string = dataRoot()): void {
  const file = path.join(dataDir, PROFILE_DEFAULTS_FILE);
  if (fs.existsSync(file)) return;
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, JSON.stringify({ v: 1, linkG2: true }) + '\n', { mode: 0o600, flag: 'wx' });
}

export function readProfileDefaults(dataDir: string = dataRoot()): ProfileDefaults {
  try {
    const v = JSON.parse(fs.readFileSync(path.join(dataDir, PROFILE_DEFAULTS_FILE), 'utf8'));
    return { linkG2: v?.v === 1 && v.linkG2 === true };
  } catch { return NONE; }
}
