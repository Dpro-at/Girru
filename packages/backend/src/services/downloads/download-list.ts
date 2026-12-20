/**
 * The list of things the Downloads centre can bring to this computer (DOWNLOADS-01).
 *
 * Rules (boards DL1–DL4, decisions D1–D5):
 * - An item downloads only when the list gives its fixed https address, its exact size and its SHA-256.
 *   Items without them show as "being checked" and cannot be added.
 * - Outside items come only from a list we checked (address, size, hash, licence text). The publisher's
 *   own words decide; our licence summary is plain words for the owner.
 * - Files come from the publisher straight to this computer; our servers are not in between.
 * - Three kinds of item: one file (`file`, a file or a ZIP), a set of files at one pinned revision (`set`,
 *   e.g. a voice model: each file checked by SHA-256, or by its Git blob id for small files), or a part
 *   another piece of Girru downloads itself (`handler`, e.g. the memory helper model through Ollama): it
 *   shows here and starts from here, and its own code checks it.
 */
import { characterDownloads } from './characters.js';
import { z } from 'zod';
import { APPLE_VOICE_DOWNLOADS, VOICE_DOWNLOADS, WHISPER_DOWNLOADS } from './voice-downloads.js';

export const DOWNLOAD_ID = /^[a-z0-9][a-z0-9-]{1,59}$/;
export const DOWNLOAD_MAX_BYTES = 8 * 1024 * 1024 * 1024; // 8 GB: phone systems are big

export const DOWNLOAD_GROUPS = ['girru', 'phones', 'characters', 'models', 'pictures'] as const;
export type DownloadGroup = typeof DOWNLOAD_GROUPS[number];

const Host = z.string().regex(/^[a-z0-9.-]{3,253}$/);
/** A relative path inside an item: plain names joined by "/", no hidden or parent parts. */
export const SET_PATH = /^(?:[A-Za-z0-9][A-Za-z0-9._-]{0,99}\/){0,6}[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

export const DownloadItemSchema = z.object({
  id: z.string().regex(DOWNLOAD_ID),
  name: z.string().min(1).max(80),
  publisher: z.string().min(1).max(80),
  /** One short line under the name. */
  summary: z.string().max(160).default(''),
  group: z.enum(DOWNLOAD_GROUPS),
  /** Girru needs it to work (memory helper model…): downloads without asking, has no Forget (D2). */
  required: z.boolean().default(false),
  /** Only on these systems: a process.platform name, or platform-arch ("darwin-arm64"). Empty = every system. */
  platforms: z.array(z.enum(['darwin', 'win32', 'linux', 'darwin-arm64', 'darwin-x64', 'win32-x64', 'win32-arm64', 'linux-x64', 'linux-arm64'])).default([]),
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
  /** Several files at one pinned revision: each from `base` + its path. */
  set: z.object({
    /** https address ending in "/", e.g. https://huggingface.co/<repo>/resolve/<revision>/ */
    base: z.url(),
    hosts: z.array(Host).min(1).max(6),
    revision: z.string().regex(/^[A-Za-z0-9._-]{1,80}$/),
    files: z.array(z.object({
      path: z.string().regex(SET_PATH),
      bytes: z.number().int().nonnegative().max(DOWNLOAD_MAX_BYTES),
      sha256: z.string().regex(/^[a-f0-9]{64}$/).optional(),
      /** Git blob id (SHA-1 of "blob <size>\0" + content) for small files the publisher lists without SHA-256. */
      git: z.string().regex(/^[a-f0-9]{40}$/).optional(),
      /** A file another pinned address serves (e.g. a model's tokenizer from its own repository): base + path there. */
      source: z.object({ base: z.url(), path: z.string().regex(SET_PATH) }).optional(),
    })).min(1).max(200),
  }).optional(),
  /** Downloaded by another part of Girru (see DownloadHandler); `bytes` is the size to show. */
  handler: z.object({ id: z.string().regex(DOWNLOAD_ID), bytes: z.number().int().positive().max(DOWNLOAD_MAX_BYTES).optional() }).optional(),
});

export type DownloadItem = z.infer<typeof DownloadItemSchema>;

export function parseDownloadList(raw: unknown): DownloadItem[] {
  const rows = z.array(DownloadItemSchema).max(500).parse(raw);
  const seen = new Set<string>();
  for (const row of rows) {
    if (seen.has(row.id)) throw new Error(`Download list has ${row.id} twice.`);
    seen.add(row.id);
    if ([row.file, row.set, row.handler].filter(Boolean).length > 1) throw new Error(`${row.id}: one kind of download per item.`);
    if (row.set) {
      const url = new URL(row.set.base);
      if (url.protocol !== 'https:' || !row.set.base.endsWith('/')) throw new Error(`${row.id}: the base must be an https address ending in /.`);
      if (!row.set.hosts.includes(url.hostname.toLowerCase())) throw new Error(`${row.id}: its address is not on its hosts list.`);
      const paths = new Set<string>();
      for (const file of row.set.files) {
        if (!file.sha256 && !file.git) throw new Error(`${row.id}: ${file.path} has no fingerprint.`);
        if (file.source) {
          const from = new URL(file.source.base);
          if (from.protocol !== 'https:' || !file.source.base.endsWith('/')) throw new Error(`${row.id}: ${file.path} must come from an https address ending in /.`);
          if (!row.set.hosts.includes(from.hostname.toLowerCase())) throw new Error(`${row.id}: ${file.path} comes from a host not on its hosts list.`);
        }
        if (paths.has(file.path.toLowerCase())) throw new Error(`${row.id}: ${file.path} twice.`);
        paths.add(file.path.toLowerCase());
      }
      if (row.set.files.reduce((n, file) => n + file.bytes, 0) > DOWNLOAD_MAX_BYTES) throw new Error(`${row.id}: too large.`);
    }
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
  {
    // Downloaded by the memory helper itself through Ollama (memory/helper.ts), which checks it; shown and started here.
    id: 'memory-helper',
    name: 'Memory helper model',
    publisher: 'Qwen, through Ollama',
    summary: 'Lets Girru find memories by meaning. Downloads by itself after install.',
    group: 'girru',
    required: true,
    usedBy: ['Memory'],
    licence: { id: 'Apache-2.0', words: 'Apache 2.0 licence: free to use. Ollama keeps the model on this computer.' },
    handler: { id: 'memory-helper', bytes: 640 * 1024 * 1024 },
  },
  {
    id: 'genvr-look-covers', name: 'GenVR film covers', publisher: 'GenVR',
    summary: 'Preview 59 visual styles in GenVR → Films. Downloads automatically.',
    group: 'pictures', usedBy: ['GenVR'],
    licence: { id: 'genvr-art', words: 'Film style previews for use in GenVR.' },
    file: {
      kind: 'zip', bytes: 862739, sha256: '7bf705585ce912a05c9356666179c5e631024f759a3db57820d6d3dfa33ec8f4',
      hosts: ['girru-downloads.developers-748.workers.dev'],
      url: 'https://girru-downloads.developers-748.workers.dev/genvr/0.3.0-preview.26/genvr-look-covers-0.3.0-preview.26.zip',
    },
  },
  ...characterDownloads(),
  ...APPLE_VOICE_DOWNLOADS,
  ...VOICE_DOWNLOADS,
  ...WHISPER_DOWNLOADS,
]);

/** The size of an item, when known. */
export function itemBytes(row: DownloadItem): number | null {
  return row.file?.bytes ?? (row.set ? row.set.files.reduce((n, file) => n + file.bytes, 0) : null) ?? row.handler?.bytes ?? null;
}
