/**
 * SB2: a computer that joined brought the owner's data from another computer, and with it that
 * computer's Dpro account link (its device id, key and approved family). Kept as it is, the link
 * names the other computer, so this computer's account stays locked ("review required").
 * Before the restore this computer notes its own link and pins; after the restart the restored
 * link of the same account takes this computer's device back. Another account is never bound:
 * its link is dropped and the owner links this computer again.
 */
import fs from 'node:fs';
import path from 'node:path';
import { dataRoot } from '../config/data-root.js';
import { JOINED_PRINCIPAL_FILE } from '../services/backups.js';
import { q, sql, one, run } from '../repositories/sql-steps.js';

export interface OwnPrincipal {
  origin: string; account_id: string; issuer: string; subject: string;
  device_id: string; device_public_key: string; approved_family_id: string;
  security_epoch: number; registry_version: number;
}
export interface OwnLink { principal: OwnPrincipal; pins: { device_id: string; public_key: string; pinned_at: number }[] }

const text = (v: unknown, max = 4096): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;
const count = (v: unknown) => Number.isSafeInteger(Number(v)) && Number(v) >= 0;

/** This computer's own link and pins, read before the restore replaces the database. */
export async function readOwnLink(ownerId: string): Promise<OwnLink | null> {
  const rows = await q.all<any>('SELECT * FROM dpro_local_principals WHERE user_id=? ORDER BY created_at DESC LIMIT 1', ownerId);
  const r = rows[0];
  if (!r) return null;
  const principal: OwnPrincipal = {
    origin: r.origin, account_id: r.account_id, issuer: r.issuer, subject: r.subject,
    device_id: r.device_id, device_public_key: r.device_public_key, approved_family_id: r.approved_family_id,
    security_epoch: Number(r.security_epoch), registry_version: Number(r.registry_version),
  };
  const pins = (await q.all<any>('SELECT device_id,public_key,pinned_at FROM dpro_trusted_devices WHERE user_id=? AND account_id=? AND revoked=0', ownerId, r.account_id))
    .slice(0, 100).map((p) => ({ device_id: String(p.device_id), public_key: String(p.public_key), pinned_at: Number(p.pinned_at) }));
  return { principal, pins };
}

export function checkedLink(raw: unknown): OwnLink | null {
  const l = raw as OwnLink | null;
  const p = l?.principal;
  if (!p || !text(p.origin, 512) || !text(p.account_id, 256) || !text(p.issuer, 512) || !text(p.subject, 512) || !text(p.device_id, 256)
    || !text(p.device_public_key) || !text(p.approved_family_id, 256) || !count(p.security_epoch) || !count(p.registry_version)) return null;
  if (!Array.isArray(l!.pins) || l!.pins.length > 100) return null;
  for (const x of l!.pins) if (!text(x?.device_id, 256) || !text(x?.public_key) || !count(x?.pinned_at)) return null;
  return l!;
}

/**
 * After the restart: give the restored link of the same account this computer's device back,
 * with the restored owner's current token and factor versions, and add this computer's pins.
 * Returns what was done; the note is removed either way, so it runs once.
 */
export async function adoptJoinedPrincipal(): Promise<'none' | 'rebound' | 'dropped'> {
  const file = path.join(dataRoot(), JOINED_PRINCIPAL_FILE);
  if (!fs.existsSync(file)) return 'none';
  let link: OwnLink | null = null;
  try { link = checkedLink(JSON.parse(fs.readFileSync(file, 'utf8'))); } catch { link = null; }
  try {
    if (!link) return 'none';
    const p = link.principal;
    return await sql().tx(function* () {
      const row = yield* one<any>('SELECT * FROM dpro_local_principals WHERE origin=? AND account_id=?', p.origin, p.account_id);
      if (!row || row.issuer !== p.issuer || row.subject !== p.subject) {
        // Another account (or another identity): never bind it to this computer.
        yield* run('DELETE FROM dpro_local_principals WHERE origin=?', p.origin);
        return 'dropped' as const;
      }
      const user = yield* one<any>('SELECT token_version FROM users WHERE id=?', row.user_id);
      const factor = yield* one<any>('SELECT version FROM verification_factors WHERE user_id=?', row.user_id);
      yield* run('UPDATE dpro_local_principals SET device_id=?,device_public_key=?,approved_family_id=?,security_epoch=?,registry_version=?,approved_token_version=?,approved_factor_version=? WHERE user_id=? AND origin=?',
        p.device_id, p.device_public_key, p.approved_family_id, p.security_epoch, p.registry_version, Number(user?.token_version ?? 0), Number(factor?.version ?? 0), row.user_id, p.origin);
      // The restored pins are the other computer's: this computer is not a peer of itself, and its own pins come back.
      yield* run('DELETE FROM dpro_trusted_devices WHERE user_id=? AND account_id=? AND device_id=?', row.user_id, p.account_id, p.device_id);
      for (const pin of link!.pins) {
        if (pin.device_id === p.device_id) continue;
        yield* run('DELETE FROM dpro_trusted_devices WHERE user_id=? AND account_id=? AND device_id=?', row.user_id, p.account_id, pin.device_id);
        yield* run('INSERT INTO dpro_trusted_devices(user_id,account_id,device_id,public_key,pinned_at,revoked) VALUES(?,?,?,?,?,0)', row.user_id, p.account_id, pin.device_id, pin.public_key, pin.pinned_at);
      }
      return 'rebound' as const;
    });
  } finally { fs.rmSync(file, { force: true }); }
}
