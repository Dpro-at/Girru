import { z } from 'zod';
export const platforms = {
  youtube: 'YouTube',
  twitch: 'Twitch',
  kick: 'KICK',
  facebook: 'Facebook',
  instagram: 'Instagram',
  tiktok: 'TikTok',
} as const;
export type Platform = keyof typeof platforms;
export const platformNames = z.strictObject(
  Object.fromEntries(Object.keys(platforms).map((key) => [key, z.string().trim().max(40).optional()])) as Record<
    Platform,
    z.ZodOptional<z.ZodString>
  >,
);
export type Names = Partial<Record<Platform, string>>;
