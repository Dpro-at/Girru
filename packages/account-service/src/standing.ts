/**
 * "What is my standing?" A computer whose session ended asks with its own key whether its owner removed it.
 * Session refusals cannot say so: a removed computer and an ordinary end give the same answer there, and
 * installed apps depend on those codes. The answer names no person and no other computer, and it restores nothing.
 */
import type {AccountStore} from './store.js';
import type {DeviceRow, Standing} from './contracts.js';

export function readStanding(store: AccountStore, accountId: string, deviceId: string, publicKey: string): Standing {
  const device = store.one<DeviceRow>('SELECT * FROM devices WHERE id=? AND account_id=? AND public_key=?', deviceId, accountId, publicKey);
  // Never existed, another account, another key, deleted account or cleaned up after 30 days: one answer for all.
  if (!device) return {standing: 'unknown', at: null};
  // Also in a switched-off account: this computer was not removed, it is only signed out.
  if (device.status !== 'revoked') return {standing: 'active', at: null};
  // Without a time it was not removed by a person: older rows, or the service was restored and every computer signs in again.
  if (!device.revoked_at) return {standing: 'unknown', at: null};
  // The same computer signed in again and got a new row: nobody removed it. Rows replaced before the mark existed are found in the security events.
  if (device.approved_via === 'replaced' || store.one("SELECT id FROM security_audit WHERE event='device.replaced' AND device_id=? LIMIT 1", deviceId)) return {standing: 'unknown', at: null};
  // A computer that was still waiting was refused; it never was in the account.
  return {standing: device.approved_by ? 'removed' : 'refused', at: device.revoked_at};
}
