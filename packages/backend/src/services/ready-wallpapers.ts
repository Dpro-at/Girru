/**
 * Ready live wallpapers (WALLPAPER-READY-01): rooms other people can get. The Store repository lists them in
 * wallpapers.json, used only with a valid wallpapers.sig.json next to it, and kept so a computer without internet
 * keeps its page. The room itself is one file behind our download address; its size and SHA-256 come from the signed
 * list. Downloads (downloads/download-centre.ts) gets, checks and unpacks it; it then runs from that folder.
 * Taken back = no longer in the list: nobody new gets it, a copy that is here stays and keeps running.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { dataPath } from '../config/data-root.js';
import { checkProviderList } from '../security/qsl/provider-list-signature.js';
import type { StoreSignatureState } from '../security/qsl/store-signature.js';
import { STORE_INDEX_KEYS, type TrustedKey } from '../security/qsl/trust-roots.js';
import { readAppSetting, writeAppSetting } from './app-setting.js';
import { parseDownloadList, type DownloadItem } from './downloads/download-list.js';
import { storeBase } from './store-repo.js';
import { WALLPAPER_ID, record, wallpaperFeatures, wallpaperGroups, wallpaperName, type Feature } from './wallpaper-manifest.js';
import { DownloadError } from './downloads/download-centre.js';

export const WALLPAPER_LIST_FILE = 'wallpapers.json', WALLPAPER_SIG_FILE = 'wallpapers.sig.json', WALLPAPER_SIG_LABEL = 'store.wallpapers';
const KEY = 'store.wallpapers', HOST = 'girru-downloads.developers-748.workers.dev', PREFIX = 'wallpaper-';
const MAX_AGE_MS = 3_600_000, RETRY_MS = 60_000, MAX_LIST = 1024 * 1024, MAX_PICTURE = 1024 * 1024, MAX_FILE = 200 * 1024 * 1024;
const SHA = /^[a-f0-9]{64}$/, VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/, PICTURE = /^(?:cover|shots\/[a-z0-9-]{1,64})\.(?:jpg|png|webp)$/;
interface Checked { size: number; sha256: string }
export interface ReadyWallpaper { id: string; name: string; by: string; version: string; settings: string[]; features: Feature[]; pictures: Record<string, Checked>; file: Checked }

/** The id of a room in Downloads. */
export const wallpaperDownload = (id: string) => PREFIX + id;
const checked = (x: unknown, max: number): Checked | null => record(x) && Number.isSafeInteger(x.size) && (x.size as number) > 0 && (x.size as number) <= max && typeof x.sha256 === 'string' && SHA.test(x.sha256) ? { size: x.size as number, sha256: x.sha256 } : null;

/** The good entries of a list; one that breaks a rule is left out, never repaired. */
export function parseWallpaperList(text: string): { wallpapers: ReadyWallpaper[]; skipped: string[] } {
  const raw = JSON.parse(text) as unknown;
  if (!record(raw) || raw.schema !== 1 || !Array.isArray(raw.wallpapers)) throw new Error('wallpaper list');
  const wallpapers: ReadyWallpaper[] = [], skipped: string[] = [];
  for (const w of raw.wallpapers.slice(0, 200)) {
    const id = record(w) && typeof w.id === 'string' ? w.id : '?', file = record(w) ? checked(w.file, MAX_FILE) : null;
    const pictures = record(w) && record(w.pictures) ? Object.entries(w.pictures).map(([n, p]) => [n, checked(p, MAX_PICTURE)] as const) : [];
    if (!record(w) || !WALLPAPER_ID.test(id) || id.length > 50 || wallpapers.some(o => o.id === id) || !wallpaperName(w.name) || !wallpaperName(w.by) || typeof w.version !== 'string' || !VERSION.test(w.version) || !file
      || pictures.length > 60 || !pictures.every(([n, p]) => PICTURE.test(n) && p) || !pictures.some(([n]) => n === 'cover.jpg')) { skipped.push(id.slice(0, 64)); continue; }
    const settings = wallpaperGroups(w.settings), here = Object.fromEntries(pictures) as Record<string, Checked>;
    wallpapers.push({ id, name: w.name, by: w.by, version: w.version, settings, features: wallpaperFeatures(w.features, settings).filter(f => Object.hasOwn(here, f.shot)), pictures: here, file });
  }
  return { wallpapers, skipped };
}

interface List { wallpapers: ReadyWallpaper[]; /** A signed list was seen, now or before: only then can a room count as taken back. */ known: boolean; /** Read from the Store just now, not the kept one. */ fresh?: boolean }
interface Kept { fetchedAt: string; listText: string; sigText: string; state: StoreSignatureState }
let memory: List | null = null, nextTry = 0, reading: Promise<List> | null = null, turn: Promise<unknown> = Promise.resolve(), waiting: Promise<List> | null = null, keys: readonly TrustedKey[] = STORE_INDEX_KEYS;
let get: typeof fetch = (...a) => fetch(...a);
const pictures = new Map<string, Buffer>();
/** Tests only: other pinned keys and a stand-in for the Store. Forgets what was read. */
export function setReadyWallpapersForTests(o: { keys?: readonly TrustedKey[]; fetch?: typeof fetch } = {}): void { keys = o.keys ?? STORE_INDEX_KEYS; get = o.fetch ?? ((...a) => fetch(...a)); memory = null; nextTry = 0; reading = null; waiting = null; turn = Promise.resolve(); pictures.clear(); }

async function download(name: string, max: number): Promise<Buffer | null> {
  const res = await get(`${storeBase()}/${name}`, { signal: AbortSignal.timeout(8000), redirect: 'error', headers: { 'User-Agent': 'Girru' } });
  if (res.status === 404) return null;
  if (!res.ok || Number(res.headers.get('content-length') ?? 0) > max) throw new Error(`status ${res.status}`);
  const parts: Uint8Array[] = []; let size = 0;
  for await (const part of res.body ?? []) { size += part.length; if (size > max) throw new Error('too large'); parts.push(part); } // leaving the loop ends the request
  return Buffer.concat(parts);
}
async function readKept(): Promise<Kept | null> {
  try {
    const k = JSON.parse((await readAppSetting(KEY)) ?? 'null') as Kept | null;
    if (!k || typeof k.listText !== 'string' || typeof k.sigText !== 'string') return null;
    return { ...k, state: checkProviderList({ listText: k.listText, sigText: k.sigText, keys, state: null, now: new Date(), kept: true, label: WALLPAPER_SIG_LABEL }) };
  } catch { return null; }
}
async function read(): Promise<List> {
  const kept = await readKept(), old: List = kept ? { wallpapers: parseWallpaperList(kept.listText).wallpapers, known: true } : { wallpapers: [], known: false };
  nextTry = Date.now() + RETRY_MS;
  if ((process.env.GIRRU_STORE_REPO ?? '').trim().toLowerCase() === 'off') return old;
  try {
    const [list, sig] = await Promise.all([download(WALLPAPER_LIST_FILE, MAX_LIST), download(WALLPAPER_SIG_FILE, 64 * 1024)]);
    if (!list && !kept) { nextTry = Date.now() + MAX_AGE_MS; return old; } // none published yet
    if (!list || !sig) throw new Error('wallpaper list missing');
    const listText = list.toString('utf8'), sigText = sig.toString('utf8');
    const state = checkProviderList({ listText, sigText, keys, state: kept?.state ?? null, now: new Date(), label: WALLPAPER_SIG_LABEL });
    const { wallpapers, skipped } = parseWallpaperList(listText);
    if (skipped.length) console.warn('[Wallpapers] Store entries left out', skipped);
    await writeAppSetting(KEY, JSON.stringify({ fetchedAt: new Date().toISOString(), listText, sigText, state } satisfies Kept));
    nextTry = Date.now() + MAX_AGE_MS;
    return { wallpapers, known: true, fresh: true };
  } catch (err) {
    console.warn('[Wallpapers] Store list not updated', { reason: (err as { reason?: string }).reason ?? 'unreachable' });
    return old;
  }
}
/** One read at a time, its saving included, so an older answer never lands on a newer one. The read begins after this call; clicks that wait for the same turn share it. */
function readInTurn(): Promise<List> {
  if (waiting) return waiting;
  const mine = turn.then(() => { waiting = null; return read(); }).then(r => (memory = r));
  waiting = mine; turn = mine.catch(() => undefined);
  return mine;
}
/** The checked list. The page never waits long: what is known answers, a newer list is there for the next question. */
export async function readyWallpapers(waitMs = 1500): Promise<List> {
  if (!memory || Date.now() >= nextTry) reading ??= readInTurn().catch(() => memory ?? { wallpapers: [], known: false }).finally(() => { reading = null; });
  if (memory) return memory;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<List>(done => { timer = setTimeout(() => done({ wallpapers: [], known: false }), waitMs); });
  try { return await Promise.race([reading!, late]); } finally { clearTimeout(timer); }
}

/** The list as the Store has it this moment. A download only starts or goes on with this one, so a room that was taken back is never fetched again. */
const freshWallpapers = readInTurn;

/** A picture of a listed room by its checksum: the cover or what it can do. Kept in memory only. */
export async function readyPicture(sha: string): Promise<{ type: string; data: string } | null> {
  if (!SHA.test(sha)) return null;
  for (const w of (await readyWallpapers()).wallpapers) for (const [name, p] of Object.entries(w.pictures)) {
    if (p.sha256 !== sha) continue;
    let bytes = pictures.get(p.sha256);
    if (!bytes) {
      const b = await download(`wallpapers/${w.id}/${name}`, MAX_PICTURE).catch(() => null);
      if (!b || b.length !== p.size || createHash('sha256').update(b).digest('hex') !== p.sha256) return null;
      bytes = b; pictures.set(p.sha256, b);
      if (pictures.size > 200) pictures.delete(pictures.keys().next().value!);
    }
    return { type: name.endsWith('.png') ? 'image/png' : name.endsWith('.webp') ? 'image/webp' : 'image/jpeg', data: bytes.toString('base64') };
  }
  return null;
}

/** The folder a downloaded room runs from. */
export const downloadedRoom = (id: string) => dataPath('downloads', wallpaperDownload(id), 'files');
/** The rooms in the Downloads folder, by id. */
export async function downloadedRooms(): Promise<string[]> {
  const found = await fs.readdir(dataPath('downloads'), { withFileTypes: true }).catch(() => []);
  return found.filter(f => f.isDirectory() && f.name.startsWith(PREFIX)).map(f => f.name.slice(PREFIX.length)).filter(id => WALLPAPER_ID.test(id));
}
const item = (w: { id: string; name: string; by: string; file: Checked; version: string }): DownloadItem => parseDownloadList([{
  id: wallpaperDownload(w.id), name: w.name, publisher: w.by, summary: 'A live wallpaper for the desktop.', group: 'pictures', platforms: ['darwin'], usedBy: ['Live wallpapers'],
  licence: { id: 'own-art', words: "The maker's own art. Use it on your own desktop; do not sell it or publish it on its own." },
  file: { url: `https://${HOST}/wallpapers/${w.id}-${w.version}.zip`, hosts: [HOST], bytes: w.file.size, sha256: w.file.sha256, kind: 'zip' },
}])[0]!;
/** Keeps the rows of Downloads like the Store list; a room that is here keeps a row after it was taken back, so it can still be forgotten. */
export function wallpaperDownloads(list: DownloadItem[]) {
  return async function refresh(starting?: string): Promise<void> {
    const mine = starting?.startsWith(PREFIX), { wallpapers, known, fresh } = await (mine ? freshWallpapers() : readyWallpapers());
    if (mine && !fresh) throw new DownloadError('Girru could not ask the Store for this wallpaper. Check the connection and try again.', 'not-ready');
    if (mine && !wallpapers.some(w => wallpaperDownload(w.id) === starting)) throw new DownloadError('The maker no longer offers this wallpaper.', 'not-ready');
    const rows = new Map(wallpapers.map(w => [wallpaperDownload(w.id), item(w)]));
    for (const id of await downloadedRooms()) {
      if (rows.has(wallpaperDownload(id))) continue;
      try {
        const files = downloadedRoom(id), w = JSON.parse(await fs.readFile(path.join(files, 'wallpaper.json'), 'utf8')) as Record<string, unknown>, kept = JSON.parse(await fs.readFile(path.join(files, '..', 'item.json'), 'utf8')) as { bytes: number; sha256: string };
        if (wallpaperName(w.name)) rows.set(wallpaperDownload(id), item({ id, name: w.name, by: wallpaperName(w.by) ? w.by : 'Girru', version: '0.0.0', file: { size: kept.bytes, sha256: kept.sha256 } }));
      } catch { /* not a whole room */ }
    }
    for (let i = list.length - 1; i >= 0; i--) if (list[i]!.id.startsWith(PREFIX)) { const next = rows.get(list[i]!.id); if (next) { list[i] = next; rows.delete(next.id); } else if (known) list.splice(i, 1); }
    list.push(...rows.values());
  };
}
