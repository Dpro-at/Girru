/**
 * NEWPC-PLACES-01 (Mohamed, 2026-12-14): where the owner keeps the work (their server, a drive…)
 * travels with the account, sealed with a key that only the Girru password opens. A new computer
 * signs in with Google, the owner types the Girru password, Girru shows these places, the owner
 * signs in to one and the work comes from it. No other computer has to be on.
 *
 * - The list holds each place's kind, name and non-secret settings (address, folder, pinned host
 *   key) and which place keeps the work online. Place passwords and keys never go in it: they stay
 *   in each computer's own vault, and a new computer asks for them once.
 * - The account service keeps only the sealed box; it cannot read it.
 * - This computer keeps the sealing key in its vault after the owner typed the Girru password once
 *   here, so every later change to the places reseals the list by itself.
 */
import { getCredentialVault } from '../encryption/credential-vault.js';
import { sealPlaces, openPlaces } from '../accounts/girru-password.js';

const SETTING = 'account.placesKey';
export interface AccountPlace { id: string; type: string; label: string; config: Record<string, string> }
export interface AccountPlaces { v: 1; places: AccountPlace[]; online: string | null; at: number }

async function vault() { const v = getCredentialVault(); if (!v.rows) await v.initialize(); return v; }
async function setting(): Promise<{ credentialId: string; accountId: string } | null> {
  const { q } = await import('../repositories/sql-steps.js');
  const row = await q.one<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', SETTING).catch(() => null);
  try { const v = row ? JSON.parse(row.value) : null; return v && typeof v.credentialId === 'string' && typeof v.accountId === 'string' ? v : null; } catch { return null; }
}

/** After the Girru password was typed on this computer: keep the sealing key so later changes reseal by themselves. */
export async function rememberPlacesKey(key: Buffer, accountId: string): Promise<void> {
  const old = await setting();
  const v = await vault();
  const cred = await v.store({ name: 'account-places:key', type: 'secret', data: { key: key.toString('base64') }, service: 'account-places', ownerId: 'girru-account', ownerType: 'system' });
  const { q } = await import('../repositories/sql-steps.js');
  await q.run('CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL)');
  await q.run('INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at', SETTING, JSON.stringify({ credentialId: cred.id, accountId }), Date.now());
  if (old && old.credentialId !== cred.id) { try { await v.delete(old.credentialId); } catch { /* best effort */ } }
  placesChanged();
}

async function placesKey(): Promise<{ key: Buffer; accountId: string } | null> {
  const s = await setting(); if (!s) return null;
  const got = await (await vault()).retrieve(s.credentialId).catch(() => null);
  const b64 = got?.data?.key;
  const key = typeof b64 === 'string' ? Buffer.from(b64, 'base64') : Buffer.alloc(0);
  return key.length === 32 ? { key, accountId: s.accountId } : null;
}

/** The list as it is on this computer now. */
export async function placesSnapshot(): Promise<AccountPlaces> {
  const { placesForAccount } = await import('./backup-destinations.js');
  let online: string | null = null;
  try { const { onlineWorkspace } = await import('./online/runtime.js'); online = onlineWorkspace().config()?.placeId ?? null; } catch { online = null; }
  return { v: 1, places: await placesForAccount(), online, at: Date.now() };
}

/** Seal the list with a key and say what to send; exported for tests. */
export function sealedPlaces(key: Buffer, accountId: string, list: AccountPlaces): string { return sealPlaces(key, accountId, list); }

/** Read a sealed list; anything not shaped like a list is refused. */
export function readPlaces(key: Buffer, accountId: string, box: string): AccountPlaces {
  const raw = openPlaces(key, accountId, box) as Partial<AccountPlaces> | null;
  if (!raw || raw.v !== 1 || !Array.isArray(raw.places)) throw new Error('account_places_invalid');
  const str = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : '');
  const places = raw.places.slice(0, 50).filter((p) => p && typeof p.id === 'string' && typeof p.type === 'string').map((p) => {
    const config: Record<string, string> = {};
    for (const [k, v] of Object.entries(p.config ?? {}).slice(0, 20)) if (typeof v === 'string' && !/password|secret|token|privatekey|passphrase/i.test(k)) config[k.slice(0, 40)] = v.slice(0, 2048);
    return { id: str(p.id, 64), type: str(p.type, 20), label: str(p.label, 120), config };
  });
  return { v: 1, places, online: typeof raw.online === 'string' ? raw.online : null, at: typeof raw.at === 'number' ? raw.at : 0 };
}

let timer: NodeJS.Timeout | null = null;
let sending: Promise<void> = Promise.resolve();
/** A place was added, removed or changed, or the work went online or offline: reseal and send soon. */
export function placesChanged(): void {
  if (process.env.NODE_ENV === 'test' && !process.env.GIRRU_TEST_ACCOUNT_PLACES) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { timer = null; sending = sending.then(() => sendNow()).then(() => undefined, () => undefined); }, 1500);
  timer.unref?.();
}

/** Send the sealed list now when this computer has the key and is signed in to the account. */
export async function sendNow(): Promise<boolean> {
  const k = await placesKey(); if (!k) return false;
  try {
    const box = sealPlaces(k.key, k.accountId, await placesSnapshot());
    const { dproAccountRuntime } = await import('../accounts/runtime.js');
    return await dproAccountRuntime().savePlacesBox(k.accountId, box);
  } catch (e) { console.warn('account_places_not_sent', (e as Error).message); return false; }
  finally { k.key.fill(0); }
}
