/** One value of the app_settings table (install-wide settings that have no page of their own). */
import { q } from '../repositories/sql-steps.js';

const TABLE = 'CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL)';
export async function readAppSetting(key: string): Promise<string | null> {
  await q.run(TABLE);
  return (await q.one<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', key))?.value ?? null;
}
export async function writeAppSetting(key: string, value: string): Promise<void> {
  await q.run(TABLE);
  await q.run('INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at', key, value, Date.now());
}
