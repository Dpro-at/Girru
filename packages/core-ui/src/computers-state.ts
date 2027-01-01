import type {AccountPlace, Status} from './ComputerJoin';

/**
 * What the Computers page may show, from what is known right now (no screen code, so it can be tested alone).
 * Four facts stay apart: is this computer in the account, did the account answer, is the way to the other
 * computers open, and do two computers run the same Girru.
 */
type Device = NonNullable<NonNullable<Status['view']>['devices']>[number];

export interface ComputersPicture {
  /** The account does not answer: the list is the last one, for viewing only. */
  offline: boolean;
  /** The last list is too old to show, or there never was one: only this computer. */
  onlySelf: boolean;
  /** No search, filter, groups or people: there is nothing to look through. */
  bare: boolean;
  /** Connected to the account, but not to the other computers: tasks wait. */
  paused: boolean;
}
export function computersPicture(place: AccountPlace, status: Status | null | undefined, held: {silent: boolean; down: boolean}): ComputersPicture {
  // A list that ended stays ended until a new one comes, also when the account answered something else meanwhile.
  const offline = place === 'unreachable' || place === 'ready' && (!!status?.listEnded || silentNow(status) && held.silent);
  const onlySelf = place === 'removed' || place === 'signed-out' || place === 'unreachable' || offline && !!status?.listEnded;
  return {offline, onlySelf, bare: onlySelf || place === 'pending', paused: !offline && place === 'ready' && downNow(status) && held.down};
}
/** One missed answer is not “not reached”: the page waits a little before it says so (see HOLD_MS). */
export const silentNow = (status: Status | null | undefined) => !!status?.connected && status.accountReached === false;
export const downNow = (status: Status | null | undefined) => !!status?.active && status.linkUp === false;
export const HOLD_MS = 20_000;

export interface VersionGap {theirs: string; mine: string; at: number; theirsNewer: boolean}
/** Another Girru over there. Only a version with a date counts: an older account service keeps the one from the day it was added. */
export function versionGap(mine: string | undefined, other: Pick<Device, 'appVersion' | 'appVersionAt'> | undefined): VersionGap | null {
  if (!mine || !other?.appVersion || typeof other.appVersionAt !== 'number' || other.appVersion === mine) return null;
  return {theirs: other.appVersion, mine, at: other.appVersionAt, theirsNewer: other.appVersion.localeCompare(mine, undefined, {numeric: true}) > 0};
}
/** Why no task can go to this computer now; the button, the menus and the send sheet all ask here. */
export type SendBlock = 'offline' | 'paused' | 'version' | null;
export function sendBlock(picture: Pick<ComputersPicture, 'offline' | 'paused'>, gap: VersionGap | null): SendBlock {
  return picture.offline ? 'offline' : picture.paused ? 'paused' : gap ? 'version' : null;
}

export const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();
/** When the other computer was last known to be on: at the time of the list, or earlier. */
export function seenAt(device: Pick<Device, 'presence'> | undefined, lastSeenAt: number | null | undefined, listAt: number | null | undefined): number | null {
  if (device?.presence === 'online' && listAt) return listAt;
  return lastSeenAt ?? listAt ?? null;
}
/** Whole minutes left of a request; null when its end is not known. */
export function minutesLeft(end: string | number | null | undefined, now: number): number | null {
  const at = typeof end === 'number' ? end : typeof end === 'string' ? Date.parse(end) : NaN;
  return Number.isFinite(at) && at > now ? Math.max(1, Math.ceil((at - now) / 60_000)) : null;
}
