/**
 * NOTIFY-01: a computer asking to join the account shows as a side card on the owner's
 * computers (security priority, so do not disturb and muted sources never hide it).
 *
 * The card only shows and collects the answer. "Don't allow" goes to the same deny step as
 * Computers › Needs you; "Allow" opens the number pick in the card, and the page sends the
 * picked number to the existing approve endpoint (NC2: a wrong number stops the request).
 * The card leaves by itself once the request is no longer waiting, wherever it was answered.
 */
import { createNotice, withdrawNoticeGroup, onNotificationAnswer, type PublicNotice, type NoticeAnswer } from '../services/notification-service.js';
import type { PhoneJoinItem } from './runtime.js';

export const JOIN_SOURCE = 'system:computers';
const key = (deviceId: string) => `join-${deviceId}`;

export async function show(ownerId: string, item: PhoneJoinItem): Promise<PublicNotice> {
  const label = item.label.slice(0, 64) || 'New computer';
  return createNotice({
    userId: ownerId,
    source: JOIN_SOURCE,
    kind: 'needs-you',
    priority: 'security',
    groupKey: key(item.deviceId),
    title: item.kind === 'add' ? `${label} wants to join your account` : `${label} joined with your sign-in code`,
    body: item.kind === 'add' ? 'Allow it only if you are setting it up now.' : 'Keep it only if you added it yourself.',
    payload: {
      actions: [
        { id: 'allow', label: item.kind === 'add' ? 'Allow' : 'Keep', style: 'primary' },
        { id: 'deny', label: item.kind === 'add' ? 'Don’t allow' : 'Forget', style: 'normal' },
      ],
      open: { place: 'computers' },
      ...(item.expiresAt && !Number.isNaN(Date.parse(item.expiresAt)) ? { expiresAt: item.expiresAt } : {}),
    },
    // What the page needs to draw the card in the reader's language and find the request
    // in Computers › Needs you. A public key and a label only; never a code.
    meta: { join: { deviceId: item.deviceId, kind: item.kind, label, osFamily: item.osFamily } },
  }, 'system');
}

/** ACCOUNT-ONLINE-01: a computer added with the owner's own sign-in is trusted by itself; the owner is told once and can Remove it. */
export async function showAdded(ownerId: string, item: { deviceId: string; label: string; osFamily: string | null }): Promise<PublicNotice> {
  const label = item.label.slice(0, 64) || 'New computer';
  return createNotice({
    userId: ownerId,
    source: JOIN_SOURCE,
    kind: 'info',
    priority: 'security',
    groupKey: `added-${item.deviceId}`,
    title: `${label} was added to your account`,
    body: 'Added with your sign-in. Remove it if it was not you.',
    payload: { actions: [{ id: 'deny', label: 'Remove', style: 'normal' }], open: { place: 'computers' } },
    meta: { join: { deviceId: item.deviceId, kind: 'added', label, osFamily: item.osFamily } },
  }, 'system');
}

/** What happened to this computer's own place in the account. The card tells it once; Computers keeps saying it after the card is closed. */
export type OwnPlace = 'removed' | 'silent' | 'silent-signed-out';
const OWN: Record<OwnPlace, { priority: 'security' | 'normal'; title: (label: string) => string; body: string }> = {
  removed: { priority: 'security', title: l => `${l} was removed from your account`, body: 'Your work is still here. Tasks between your computers have stopped.' },
  silent: { priority: 'normal', title: () => 'Signed in locally for now', body: 'Google confirmed you, but your Girru account did not answer. Girru tries again by itself.' },
  // Without a saved account session nothing can try again by itself, so the card does not promise it.
  'silent-signed-out': { priority: 'normal', title: () => 'Signed in locally for now', body: 'Google confirmed you, but your Girru account did not answer. Sign in again in Computers a little later.' },
};
const ownKey = (kind: OwnPlace) => (kind === 'removed' ? 'own-removed' : 'own-silent');

export async function showOwn(ownerId: string, kind: OwnPlace, computerLabel: string): Promise<PublicNotice> {
  const label = computerLabel.slice(0, 64) || 'This computer', words = OWN[kind];
  return createNotice({
    userId: ownerId, source: JOIN_SOURCE, kind: 'info', priority: words.priority, groupKey: ownKey(kind),
    title: words.title(label), body: words.body,
    payload: { open: { place: 'computers' } },
    meta: { account: { kind, label } },
  }, 'system');
}
/** This computer is back in the account: what these cards say is over. */
export async function withdrawOwn(ownerId: string, kinds: OwnPlace[] = ['removed', 'silent']): Promise<void> {
  for (const kind of kinds) await withdrawNoticeGroup(ownerId, JOIN_SOURCE, ownKey(kind));
}

/** The main computer was changed on another of the owner's computers: every computer says so once. */
export async function showMainChanged(ownerId: string, label: string): Promise<PublicNotice> {
  return createNotice({
    userId: ownerId, source: JOIN_SOURCE, kind: 'info', priority: 'security', groupKey: 'main-changed',
    title: `${label.slice(0, 64)} is now your main computer`, body: 'What friends send goes there. Was it not you? Change it in Computers and end sign-ins you do not know.',
    payload: { open: { place: 'computers' } },
  }, 'system');
}
/** A friend wrote. Never the text: notices are part of the work, friends' messages are not. */
export const FRIEND_SOURCE = 'system:friends';
export async function showFriendMessage(ownerId: string, publicId: string, name: string): Promise<PublicNotice> {
  return createNotice({
    userId: ownerId, source: FRIEND_SOURCE, kind: 'info', priority: 'normal', groupKey: `message-${publicId}`,
    title: `${name} sent you a message`, payload: { open: { place: 'orbit', id: publicId } },
  }, 'system');
}
export const withdrawFriendMessage = (ownerId: string, publicId: string) => withdrawNoticeGroup(ownerId, FRIEND_SOURCE, `message-${publicId}`);

export function withdraw(ownerId: string, deviceId: string): Promise<boolean> {
  return withdrawNoticeGroup(ownerId, JOIN_SOURCE, key(deviceId));
}

/** "Don't allow" / "Forget" answered on the card: the same step as the Computers page. */
export async function onAnswer(notice: PublicNotice, answer: NoticeAnswer): Promise<void> {
  if (answer.actionId !== 'deny') return;
  const join = (notice.meta as { join?: { deviceId?: string; kind?: string } } | null)?.join;
  if (!join?.deviceId) return;
  const { dproAccountRuntime } = await import('./runtime.js');
  const { userActor } = await import('../repositories/actor.js');
  const { q } = await import('../repositories/sql-steps.js');
  const owner = await q.one<{ user_id: string }>(`SELECT n.user_id FROM notifications n WHERE n.id = ?`, notice.id);
  if (!owner) return;
  const actor = userActor({ id: owner.user_id, role: 'owner' });
  const rt = dproAccountRuntime();
  if (join.kind === 'joined' || join.kind === 'added') await rt.revokeDevice(actor, { deviceId: join.deviceId, confirmed: true });
  else await rt.denyRequest(actor, { deviceId: join.deviceId, confirmed: true });
}

onNotificationAnswer(JOIN_SOURCE, onAnswer);
