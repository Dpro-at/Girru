/**
 * Avatars from the Girru Store (AVATAR-STORE-01).
 *
 * The Store repository lists its avatars in avatars.json (never index.json: Girru versions before
 * avatars refuse a kind they do not know). Each avatar lists every file with its size and SHA-256.
 * Getting one downloads those files from its Store folder (avatars/<owner>/<id>/, given as `path`; older
 * lists without a path: avatars/<id>/), checks each in memory against the list, and only then writes them
 * into the avatar library with one rename. The project's own avatars (owner "girru") keep their id here;
 * anyone else's become <owner>-<id>, so nobody can take the name of another avatar.
 * Avatars are pictures and text only: no code runs, so they ask for no permissions.
 */
import fs from 'node:fs';
import path from 'node:path';
import { MAX_TALK_BYTES, cleanTalkIndex } from './avatar-talk.js';
import { AvatarError, MAX_LAYER_BYTES, MAX_LAYER_SET_BYTES, sniffAvatarImage } from './agent-avatar.js';
import { inLibrary, libraryRoot, parseAvatarManifest, type LibraryAvatar } from './avatar-library.js';
import { storeBase, type PackageFile, type StorePackage } from './store-repo.js';
import { captureReviewedFiles, downloadReviewedStoreFile, verifiedStoreFileBytes, writeVerifiedStoreFile, type PackageFetch } from './store-package-files.js';

const ID = /^(?=[a-z0-9-]{1,64}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
const HEX = /^[a-f0-9]{64}$/;
/** The files a Store avatar may hold (also the files a kit made in chat may hold, AVATAR-MAKE-01). */
export const AVATAR_FILE = /^(?:avatar\.json|cover\.(?:webp|png)|LICENSE\.md|README\.md|layers\/(?:expressions\/)?[a-z0-9][a-z0-9_]{0,63}\.(?:png|webp)|layers\/talk\.json)$/;
const MAX_FILES = 200;
const MAX_LIST_BYTES = 4 * 1024 * 1024;
const MAX_AGE_MS = 6 * 3_600_000;
const COVER_BYTES = 1024 * 1024;

/** An avatar's file list as avatars.json gives it; anything outside these rules is refused. */
export function parseAvatarPackage(raw: unknown): StorePackage {
  const p = raw as { files?: unknown; sha256?: unknown };
  if (!p || typeof p !== 'object' || !Array.isArray(p.files) || p.files.length < 1 || p.files.length > MAX_FILES || typeof p.sha256 !== 'string' || !HEX.test(p.sha256)) throw new TypeError('store avatar');
  const seen = new Set<string>();
  let total = 0;
  const files: PackageFile[] = (p.files as Array<Record<string, unknown>>).map((f) => {
    if (!f || typeof f.path !== 'string' || !AVATAR_FILE.test(f.path) || seen.has(f.path) || typeof f.sha256 !== 'string' || !HEX.test(f.sha256) || !Number.isSafeInteger(f.size) || (f.size as number) < 0) throw new TypeError('store avatar');
    const limit = f.path === 'avatar.json' ? 64 * 1024 : f.path.startsWith('cover.') ? COVER_BYTES : f.path.endsWith('.md') ? 64 * 1024 : f.path === 'layers/talk.json' ? MAX_TALK_BYTES : MAX_LAYER_BYTES;
    if ((f.size as number) > limit) throw new TypeError('store avatar');
    seen.add(f.path);
    total += f.size as number;
    return { path: f.path, sha256: f.sha256, size: f.size as number };
  });
  if (!seen.has('avatar.json') || total > MAX_LAYER_SET_BYTES + 2 * 1024 * 1024) throw new TypeError('store avatar');
  return { files, sha256: p.sha256 };
}

/** storeId: the id inside the Store folder; path: that folder; id: the avatar's name in this library. */
export type StoreAvatar = LibraryAvatar & { package: StorePackage; storeId: string; path: string };
const OWN_OWNER = 'girru';
const RESERVED_OWNERS = new Set(['own', 'genvr', 'made', 'girru']);
const RESERVED_ID = /^(?:own-|genvr-|made-in-chat$)/;

/** Where a listed avatar lives in the Store and what it is called here, or null when the entry is not valid. */
export function storePlace(x: { id?: unknown; path?: unknown; owner?: unknown }): { storeId: string; path: string; id: string } | null {
  if (typeof x.id !== 'string' || !ID.test(x.id)) return null;
  const owner = (x.owner as { id?: unknown } | undefined)?.id;
  // The older layout (no path) holds only the project's own avatars.
  if (x.path === undefined) return x.owner === undefined || owner === OWN_OWNER ? { storeId: x.id, path: `avatars/${x.id}`, id: x.id } : null;
  const m = typeof x.path === 'string' ? /^avatars\/([a-z0-9-]{1,64})\/([a-z0-9-]{1,64})$/.exec(x.path) : null;
  if (!m || m[2] !== x.id || !ID.test(m[1]) || owner !== m[1]) return null;
  const id = m[1] === OWN_OWNER ? x.id : `${m[1]}-${x.id}`;
  // Names the library gives its own kinds are never a Store avatar's: uploads (own-…), GenVR bodies (genvr-…), made in chat.
  if (m[1] !== OWN_OWNER && (RESERVED_OWNERS.has(m[1]) || RESERVED_ID.test(id))) return null;
  return ID.test(id) ? { storeId: x.id, path: x.path as string, id } : null;
}
type ListFetch = (url: string, init: { signal: AbortSignal; headers: Record<string, string> }) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;
let cache: { at: number; base: string; items: StoreAvatar[] } | null = null;

/** The Store's avatars (read at most every few hours; on a failed read, the last good list or none). */
export async function readStoreAvatars(options: { fetch?: ListFetch; fresh?: boolean; now?: number } = {}): Promise<StoreAvatar[]> {
  if ((process.env.GIRRU_STORE_REPO ?? '').trim().toLowerCase() === 'off') return [];
  const now = options.now ?? Date.now(), base = storeBase();
  if (cache && cache.base === base && !options.fresh && now - cache.at < MAX_AGE_MS) return cache.items;
  try {
    const get = options.fetch ?? (globalThis.fetch as unknown as ListFetch);
    const res = await get(`${base}/avatars.json`, { signal: AbortSignal.timeout(8000), headers: { Accept: 'application/json', 'User-Agent': 'Girru' } });
    if (res.status === 404) { cache = { at: now, base, items: [] }; return []; }
    if (!res.ok) throw new Error(`status ${res.status}`);
    const text = await res.text();
    if (text.length > MAX_LIST_BYTES) throw new Error('too large');
    const raw = JSON.parse(text) as { schema?: unknown; items?: unknown };
    if (raw?.schema !== 1 || !Array.isArray(raw.items) || raw.items.length > 5000) throw new Error('not an avatar list');
    const items: StoreAvatar[] = [];
    // The project's own avatars first, so their names are never taken by someone else's entry.
    const entries = (raw.items as Array<Record<string, unknown>>).filter((x) => x && typeof x === 'object');
    const own = (x: Record<string, unknown>) => (x.owner as { id?: unknown } | undefined)?.id === OWN_OWNER || (x.path === undefined && x.owner === undefined);
    for (const x of [...entries.filter(own), ...entries.filter((x) => !own(x))]) {
      const place = storePlace(x);
      if (!place || items.some((a) => a.id === place.id)) continue;
      const avatar = parseAvatarManifest(x, place.storeId);
      if (!avatar || !avatar.usable) continue;
      try { items.push({ ...avatar, id: place.id, storeId: place.storeId, path: place.path, package: parseAvatarPackage(x.package) }); } catch { /* listed, not installable */ }
    }
    cache = { at: now, base, items };
    return items;
  } catch {
    return cache?.base === base ? cache.items : [];
  }
}

/** What the Store gave for an installed avatar (its version), or null for a kit put there by hand. */
export function installedFromStore(id: string): { version: string } | null {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(inLibrary(id), '.girru-store.json'), 'utf8')) as { source?: unknown; version?: unknown };
    return raw?.source === 'store' && typeof raw.version === 'string' ? { version: raw.version } : null;
  } catch { return null; }
}

async function listed(id: unknown): Promise<StoreAvatar> {
  if (typeof id !== 'string' || !ID.test(id)) throw new AvatarError(400, 'invalid_avatar');
  const item = (await readStoreAvatars()).find((a) => a.id === id);
  if (!item) throw new AvatarError(404, 'no_avatar');
  return item;
}

const covers = new Map<string, { type: string; data: string }>();
/** The card picture of a Store avatar that is not on this computer yet (checked like every Store file). */
export async function storeAvatarCover(id: unknown, get: PackageFetch = globalThis.fetch as unknown as PackageFetch): Promise<{ type: string; data: string }> {
  const item = await listed(id);
  const key = `${item.id}@${item.package.sha256}`;
  const hit = covers.get(key);
  if (hit) return hit;
  const pkg = captureReviewedFiles(item.package, parseAvatarPackage);
  const file = pkg.files.find((f) => f.path === 'cover.webp') ?? pkg.files.find((f) => f.path === 'cover.png');
  if (!file) throw new AvatarError(404, 'no_picture');
  const bytes = verifiedStoreFileBytes(await downloadReviewedStoreFile(file, `${storeBase()}/${item.path}/${file.path}`, get));
  const type = sniffAvatarImage(bytes);
  if (type !== 'image/webp' && type !== 'image/png') throw new AvatarError(404, 'no_picture');
  if (covers.size > 100) covers.clear();
  const out = { type, data: bytes.toString('base64') };
  covers.set(key, out);
  return out;
}

const running = new Map<string, Promise<LibraryAvatar>>();
/** Gets an avatar from the Store into the library (or a newer version of it). One at a time per avatar. */
export function installStoreAvatar(id: unknown, get?: PackageFetch): Promise<LibraryAvatar> {
  const key = typeof id === 'string' ? id : '';
  const busy = running.get(key);
  if (busy) return busy;
  const job = install(id, get).finally(() => running.delete(key));
  if (key) running.set(key, job);
  return job;
}

async function install(id: unknown, get: PackageFetch = globalThis.fetch as unknown as PackageFetch): Promise<LibraryAvatar> {
  const item = await listed(id);
  let pkg: Readonly<StorePackage>;
  try { pkg = captureReviewedFiles(item.package, parseAvatarPackage); } catch { throw new AvatarError(502, 'store_unavailable', 'The Girru Store list for this avatar does not match its checksum.'); }
  // 1. Every file, checked in memory against the reviewed size and SHA-256 before anything is written.
  const base = `${storeBase()}/${item.path}`;
  const files = [];
  try { for (const file of pkg.files) files.push(await downloadReviewedStoreFile(file, `${base}/${file.path}`, get)); }
  catch (error) { throw new AvatarError(502, 'store_unavailable', error instanceof Error ? error.message : 'The avatar could not be downloaded.'); }
  // 2. Its manifest must be this avatar, at the version the list gives.
  const manifest = files.find((f) => f.path === 'avatar.json')!;
  let avatar: LibraryAvatar | null = null;
  let manifestJson: Record<string, unknown> | null = null;
  try { manifestJson = JSON.parse(verifiedStoreFileBytes(manifest).toString('utf8')); avatar = parseAvatarManifest(manifestJson, item.storeId); } catch { avatar = null; }
  if (!avatar || !avatar.usable || avatar.version !== item.version) throw new AvatarError(502, 'store_unavailable', 'The avatar is not what the Girru Store lists.');
  for (const f of files) {
    if (f.path === 'layers/talk.json' && !cleanTalkIndex(verifiedStoreFileBytes(f))) throw new AvatarError(502, 'store_unavailable', 'The avatar’s talking numbers do not fit the rules.');
    if (!/\.(png|webp)$/.test(f.path)) continue;
    const type = sniffAvatarImage(verifiedStoreFileBytes(f));
    if (type !== (f.path.endsWith('.png') ? 'image/png' : 'image/webp')) throw new AvatarError(502, 'store_unavailable', 'A picture of the avatar is not the image its name says.');
  }
  // 3. Into the library: a new private folder, then one rename (the old version goes only after).
  const root = libraryRoot();
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  const incoming = fs.mkdtempSync(path.join(path.resolve(root), `.incoming-${item.id}-`));
  if (path.dirname(incoming) !== path.resolve(root)) throw new AvatarError(400, 'invalid_avatar');
  try {
    for (const f of files) {
      // Someone else's avatar is kept here as <owner>-<id>: its manifest says so, after every file was checked.
      if (f.path === 'avatar.json' && item.id !== item.storeId) fs.writeFileSync(path.join(incoming, 'avatar.json'), JSON.stringify({ ...manifestJson, id: item.id, own: undefined }), { mode: 0o600, flag: 'wx' });
      else writeVerifiedStoreFile(incoming, f);
    }
    fs.writeFileSync(path.join(incoming, '.girru-store.json'), JSON.stringify({ source: 'store', id: item.id, storeId: item.storeId, path: item.path, version: item.version, packageSha256: pkg.sha256 }), { mode: 0o600, flag: 'wx' });
    const dest = inLibrary(item.id), old = inLibrary(`.old-${item.id}-${Date.now()}`);
    const had = fs.existsSync(dest);
    // Replace a folder only when it is this same Store avatar (never an upload or another avatar of that name).
    if (had) {
      let before: { source?: unknown; id?: unknown; storeId?: unknown; path?: unknown } | null = null;
      try { before = JSON.parse(fs.readFileSync(path.join(dest, '.girru-store.json'), 'utf8')); } catch { before = null; }
      const sameStoreId = (typeof before?.storeId === 'string' ? before.storeId : before?.id) === item.storeId;
      const samePath = (typeof before?.path === 'string' ? before.path : `avatars/${String(before?.id)}`) === item.path;
      if (before?.source !== 'store' || !sameStoreId || !samePath) throw new AvatarError(409, 'avatar_taken', 'Another avatar already uses this name here.');
    }
    if (had) fs.renameSync(dest, old);
    try { fs.renameSync(incoming, dest); } catch (error) { if (had) fs.renameSync(old, dest); throw error; }
    fs.rmSync(old, { recursive: true, force: true });
  } catch (error) {
    fs.rmSync(incoming, { recursive: true, force: true });
    if (error instanceof AvatarError) throw error;
    throw new AvatarError(503, 'avatar_unavailable', 'The avatar could not be saved on this computer.');
  }
  return { ...avatar, id: item.id };
}
