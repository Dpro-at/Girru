import {z} from 'zod';import {platformNames} from './schema.js';
const image = z
  .string()
  .max(6700000)
  .refine((v) => !v || /^data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(v));
const copy = z.record(z.string().regex(/^[A-Za-z][A-Za-z0-9]{0,40}$/), z.string().max(42));
export const record = z.strictObject({
  id: z.string().uuid(),
  kit: z.string().regex(/^[a-z0-9-]{1,48}$/),
  name: z.string().trim().min(1).max(80),
  design: z.strictObject({
    template: z.boolean().optional(),
    platforms: platformNames.optional(),
    mode: z.enum(['wide', 'tall']),
    lang: z.enum(['en', 'ar']),
    scene: z.enum(['Starting', 'Live', 'Guest', 'Host', 'Game', 'Break', 'Ending', 'Privacy']),
    alignment: z.enum(['start', 'center', 'end']),
    typeSize: z.number().min(0).max(60),
    ink: z.string().regex(/^(#[0-9a-f]{6})?$/i),
    hideCamera: z.boolean(),
    hideTicker: z.boolean(),
    shape: z.enum(['Auto', 'Round', 'Portrait', 'Wide']),
    hidden: z.array(z.enum(['chat', 'goal'])).max(2),
    camera: image,
    backdrop: image,
    program: image,
    guest: image,
    sources: z.record(z.string().max(12), z.enum(['Picture', 'World', 'Avatar', ''])),
    texts: z.strictObject({ ar: copy, en: copy }),
  }),
});
