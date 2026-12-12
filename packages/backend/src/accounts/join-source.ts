/**
 * SB2 for a computer that joined with Google: which computer it brings its data from, and when
 * the computer that trusted it may hand the data over.
 *
 * A computer approved by a number pick remembers the computer that allowed it (joinedFrom). A
 * computer that joined with Google is approved by the service at once; the owner then confirms
 * it on the other computer with the "Is it yours?" code compare. That path never set joinedFrom,
 * so the new computer never asked for the data and the other computer never offered it.
 */
import type {AccountView} from './protocol.js';

/** A new computer may bring data only this long after it joined. */
export const JOIN_WINDOW_MS = 30 * 60_000;

type Device = AccountView['devices'][number];
export type JoinSource = {deviceId: string; label: string};

const label = (d: Device) => String(d.label ?? 'Your other computer').slice(0, 64);

/**
 * The computer to bring data from: the one that allowed this computer, else (Google join) the
 * online computer this one trusts that was seen most recently, while this computer is new.
 */
export function pickJoinSource(view: AccountView, pinned: ReadonlySet<string>, joinedFrom: {deviceId: string; at: number} | null, now: number): JoinSource | null {
  if (joinedFrom) {
    if (now - joinedFrom.at > JOIN_WINDOW_MS) return null;
    const d = view.devices.find(x => x.id === joinedFrom.deviceId && x.status === 'approved');
    return d ? {deviceId: d.id, label: label(d)} : null;
  }
  const self = view.devices.find(x => x.id === view.deviceId);
  if (!self || self.status !== 'approved' || now - self.registeredAt > JOIN_WINDOW_MS || now < self.registeredAt) return null;
  const from = view.devices
    .filter(x => x.id !== view.deviceId && x.status === 'approved' && x.presence === 'online' && pinned.has(x.id))
    .sort((a, b) => (b.lastHeartbeatAt ?? 0) - (a.lastHeartbeatAt ?? 0))[0];
  return from ? {deviceId: from.id, label: label(from)} : null;
}

/** "Is it yours?" on a computer that joined in the last 30 minutes also lets it bring the data (like Keep). */
export function handoverOnTrust(peer: Device, now: number): boolean {
  return peer.status === 'approved' && now >= peer.registeredAt && now - peer.registeredAt <= JOIN_WINDOW_MS;
}
