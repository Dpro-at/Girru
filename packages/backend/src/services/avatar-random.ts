/**
 * AV20 (AVATAR-RANDOM-01): pick an avatar at random for an agent.
 *
 * The pool is the gallery's own list (listGallery: avatars on this computer, ready-made ones from the Girru Store,
 * GenVR bodies), only the ones usable now, narrowed by side (2D, 3D or any), by one gallery group (Yours,
 * Ready-made, Pixel 3D, Smooth 3D) or by one avatar set already got from the Store. The pick goes through the normal
 * "use a library avatar" path, so it becomes a new version and the one before stays for Undo. Nothing new is made;
 * a set that was not got yet is never in the pool (sets live in the library only once got).
 *
 * "Try again" passes `replace` (the version the last try made): after the new pick is in use, that try is forgotten,
 * so many tries do not pile up versions.
 */
import { randomInt } from 'node:crypto';
import { AvatarError, avatarStatus, forgetAvatarVersion } from './agent-avatar.js';
import { listGallery, useLibraryAvatar, type LibraryAvatar } from './avatar-library.js';

export const RANDOM_SIDES = ['2d', '3d', 'any'] as const;
export const RANDOM_GROUPS = ['yours', 'ready-made', 'pixel-3d', 'smooth-3d'] as const;
export type RandomSide = typeof RANDOM_SIDES[number];
export type RandomGroup = typeof RANDOM_GROUPS[number];
const ID = /^(?=[a-z0-9-]{1,64}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
const VERSION = /^\d{13}-[a-f0-9]{8}$/;
const MAX_EXCLUDE = 100;

/** The gallery group of an item, as the gallery shows it (AV17). */
export function randomGroupOf(x: Pick<LibraryAvatar, 'type' | 'style' | 'own'>): RandomGroup {
  if (x.own) return 'yours';
  if (x.type !== '3d') return 'ready-made';
  return x.style === 'pixel' ? 'pixel-3d' : 'smooth-3d';
}

export interface RandomChoice { side?: unknown; group?: unknown; set?: unknown; exclude?: unknown }
interface Where { side: RandomSide; group: RandomGroup | null; set: string | null; exclude: string[] }

export function randomWhere(c: RandomChoice): Where {
  const side = c.side === undefined ? 'any' : c.side;
  if (typeof side !== 'string' || !(RANDOM_SIDES as readonly string[]).includes(side)) throw new AvatarError(400, 'invalid_side');
  if (c.group !== undefined && c.group !== null && (typeof c.group !== 'string' || !(RANDOM_GROUPS as readonly string[]).includes(c.group))) throw new AvatarError(400, 'invalid_group');
  if (c.set !== undefined && c.set !== null && (typeof c.set !== 'string' || !ID.test(c.set))) throw new AvatarError(400, 'invalid_set');
  if (c.group && c.set) throw new AvatarError(400, 'group_or_set');
  const ex = c.exclude === undefined ? [] : c.exclude;
  if (!Array.isArray(ex) || ex.length > MAX_EXCLUDE || !ex.every(x => typeof x === 'string' && ID.test(x))) throw new AvatarError(400, 'invalid_exclude');
  return { side: side as RandomSide, group: (c.group as RandomGroup | undefined) ?? null, set: (c.set as string | undefined) ?? null, exclude: ex as string[] };
}

/** The installed avatar set an own 3D avatar came from, when the library marks one. */
const setOf = (a: LibraryAvatar): { id: string } | undefined => (a as LibraryAvatar & { fromSet?: { id: string } }).fromSet;

/**
 * The avatars a random pick may choose from (usable now, matching the choice). The choices of a 2D motion collection
 * (Shapes, Stick Figures, ASCII Souls: 300 of them) are picked only when that collection is named as the set, so
 * "everything" and the gallery groups keep picking from the avatars they always had (AVATAR-2D-MOTION-01).
 */
export function randomPool(all: LibraryAvatar[], w: Pick<Where, 'side' | 'group' | 'set'>): LibraryAvatar[] {
  return all.filter(a => a.usable &&
    (w.side === 'any' || (w.side === '3d') === (a.type === '3d')) &&
    (!w.group || randomGroupOf(a) === w.group) &&
    (w.set ? setOf(a)?.id === w.set || a.collection?.id === w.set : !a.collection));
}

/** One item from the pool, never one in `exclude` unless nothing else is left. */
export function pickFrom(pool: LibraryAvatar[], exclude: string[], random: (n: number) => number = randomInt): LibraryAvatar | null {
  if (!pool.length) return null;
  const fresh = pool.filter(a => !exclude.includes(a.id));
  const from = fresh.length ? fresh : pool;
  return from[random(from.length) % from.length];
}

/**
 * Puts a random avatar in use for the agent. Answers the picked avatar, the new version, the version that was in
 * use before (for Undo) and the status. `replace` = the version an earlier try made: it is forgotten once the new
 * pick is in use; the answer then has no "previous" — the caller keeps the one from the first try for Undo.
 */
export async function useRandomAvatar(agentId: string, choice: RandomChoice & { replace?: unknown }, deps: { list?: () => Promise<LibraryAvatar[]>; random?: (n: number) => number } = {}) {
  const w = randomWhere(choice);
  const replace = choice.replace === undefined || choice.replace === null ? null : choice.replace;
  if (replace !== null && (typeof replace !== 'string' || !VERSION.test(replace))) throw new AvatarError(400, 'invalid_version');
  const before = await avatarStatus(agentId);
  const replaced = replace ? before.versions.find(v => v.id === replace) ?? null : null;
  const exclude = [...w.exclude, ...(replaced?.info?.source ? [replaced.info.source] : []), ...(before.current?.info?.source ? [before.current.info.source] : [])];
  const pool = randomPool(await (deps.list ?? listGallery)(), w);
  // Store avatars not on this computer are tried in turn if one can't be got (offline), so one bad item doesn't end it.
  let left = pool;
  for (let tries = 0; tries < 3; tries++) {
    const pick = pickFrom(left, exclude, deps.random);
    if (!pick) break;
    try {
      const r = await useLibraryAvatar(agentId, pick.id);
      let status = r.status;
      if (replaced && replaced.id !== r.version.id) status = (await forgetAvatarVersion(agentId, replaced.id)).status;
      return { avatar: { id: pick.id, name: pick.name, side: pick.type === '3d' ? '3d' as const : '2d' as const, group: randomGroupOf(pick), ...(setOf(pick) ? { set: setOf(pick)!.id } : pick.collection ? { set: pick.collection.id } : {}) }, version: r.version, ...(replaced ? {} : { previous: r.previous }), status };
    } catch (error) {
      if (!(error instanceof AvatarError) || !pick.store) throw error;
      left = left.filter(a => a.id !== pick.id);
    }
  }
  throw new AvatarError(404, 'nothing_to_pick', 'There is no avatar to pick from here yet.');
}
