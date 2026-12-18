/**
 * The list of things the Downloads centre can bring to this computer (DOWNLOADS-01).
 *
 * Rules (boards DL1–DL4, decisions D1–D5):
 * - An item downloads only when the list gives its fixed https address, its exact size and its SHA-256.
 *   Items without them show as "being checked" and cannot be added.
 * - Outside items come only from a list we checked (address, size, hash, licence text). The publisher's
 *   own words decide; our licence summary is plain words for the owner.
 * - Files come from the publisher straight to this computer; our servers are not in between.
 */
import { z } from 'zod';

export const DOWNLOAD_ID = /^[a-z0-9][a-z0-9-]{1,59}$/;
export const DOWNLOAD_MAX_BYTES = 8 * 1024 * 1024 * 1024; // 8 GB: phone systems are big

export const DOWNLOAD_GROUPS = ['girru', 'phones', 'characters', 'models', 'pictures'] as const;
export type DownloadGroup = typeof DOWNLOAD_GROUPS[number];

const Host = z.string().regex(/^[a-z0-9.-]{3,253}$/);

export const DownloadItemSchema = z.object({
  id: z.string().regex(DOWNLOAD_ID),
  name: z.string().min(1).max(80),
  publisher: z.string().min(1).max(80),
  /** One short line under the name. */
  summary: z.string().max(160).default(''),
  group: z.enum(DOWNLOAD_GROUPS),
  /** Girru needs it to work (memory helper model…): downloads without asking, has no Forget (D2). */
  required: z.boolean().default(false),
  /** Only on these systems (process.platform names). Empty = every system. */
  platforms: z.array(z.enum(['darwin', 'win32', 'linux'])).default([]),
  /** Who uses it inside Girru, in plain words ("Memory", "GenVR characters"). */
  usedBy: z.array(z.string().max(60)).max(8).default([]),
  licence: z.object({
    id: z.string().max(60),
    /** Plain words for the owner. */
    words: z.string().max(400),
    /** The publisher's own terms page. */
    terms: z.url().optional(),
    /** The owner must accept the publisher's terms before the download (outside items). */
    accept: z.boolean().default(false),
  }),
  /** Present once the item is checked. */
  file: z.object({
    url: z.url(),
    /** Hosts the download may use, redirects included (exact names). */
    hosts: z.array(Host).min(1).max(6),
    bytes: z.number().int().positive().max(DOWNLOAD_MAX_BYTES),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    /** zip: unpacked into files/; file: kept as files/<name>. */
    kind: z.enum(['zip', 'file']),
    name: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/).optional(),
  }).optional(),
});

export type DownloadItem = z.infer<typeof DownloadItemSchema>;

export function parseDownloadList(raw: unknown): DownloadItem[] {
  const rows = z.array(DownloadItemSchema).max(500).parse(raw);
  const seen = new Set<string>();
  for (const row of rows) {
    if (seen.has(row.id)) throw new Error(`Download list has ${row.id} twice.`);
    seen.add(row.id);
    if (row.file) {
      const url = new URL(row.file.url);
      if (url.protocol !== 'https:') throw new Error(`${row.id}: only https addresses.`);
      if (!row.file.hosts.includes(url.hostname.toLowerCase())) throw new Error(`${row.id}: its address is not on its hosts list.`);
      if (row.file.kind === 'file' && !row.file.name) throw new Error(`${row.id}: a single file needs a name.`);
    }
  }
  return rows;
}

/**
 * The shipped list. Outside items stay "being checked" (no file) until we have read the publisher's
 * terms and recorded the address, size and SHA-256 (DL4: outside items only from a checked list).
 */
export const SHIPPED_DOWNLOADS: DownloadItem[] = parseDownloadList([
  {
    id: 'android-phone',
    name: 'Android phone for agents',
    publisher: 'Google',
    summary: 'Android tools and one phone system, so agents can test apps on an Android phone.',
    group: 'phones',
    usedBy: ['Computers', 'Agents that test apps'],
    licence: {
      id: 'android-sdk',
      words: 'Android SDK terms by Google. Use it to build and test apps; do not share or sell the files. Google\'s words decide.',
      terms: 'https://developer.android.com/studio/terms',
      accept: true,
    },
  },
  {
    id: 'iphone-simulator',
    name: 'iPhone simulator',
    publisher: 'Apple',
    summary: 'The iPhone system for the simulator. Comes through Apple\'s own tool in Xcode.',
    group: 'phones',
    platforms: ['darwin'],
    usedBy: ['Computers', 'Agents that test apps'],
    licence: {
      id: 'xcode',
      words: 'Apple\'s Xcode terms. Use it on your Mac to build and test apps. Apple\'s words decide.',
      terms: 'https://www.apple.com/legal/sla/',
      accept: true,
    },
  },
]);
