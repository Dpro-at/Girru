// The still pictures of GenVR's own bodies (robot, warrior…), served by the local GenVR, and where the head is in each.
import type { Box } from './AvatarFace';

const HEADS: Record<string, Box> = {
  robot: { x: .275, y: .177, w: .45, h: .165 },
  classic: { x: .27, y: .182, w: .467, h: .171 }, simple: { x: .267, y: .182, w: .467, h: .171 }, starter: { x: .267, y: .182, w: .467, h: .171 },
  human: { x: .3625, y: .188, w: .275, h: .101 }, 'anime-boy': { x: .233, y: .006, w: .533, h: .196 }, warrior: { x: .283, y: .035, w: .45, h: .165 },
};
export type BodyPicture = { src: string; head: Box };
export const GENVR_BODY_PICTURES: Record<string, BodyPicture> = Object.fromEntries(Object.entries(HEADS).map(([body, head]) => [body, { src: `/genvr/dist/studio-assets/bodies/${body}.webp`, head }]));

const checked = new Map<string, Promise<BodyPicture | null>>();
/** The picture of a GenVR body, or null when GenVR is not there to give it. */
export function genvrBodyPicture(body: string): Promise<BodyPicture | null> {
  const picture = GENVR_BODY_PICTURES[body];
  if (!picture || typeof Image === 'undefined') return Promise.resolve(null);
  const hit = checked.get(body); if (hit) return hit;
  const work = new Promise<BodyPicture | null>(resolve => {
    const image = new Image();
    image.onload = () => resolve(picture);
    image.onerror = () => { checked.delete(body); resolve(null); };
    image.src = picture.src;
  });
  checked.set(body, work);
  return work;
}
