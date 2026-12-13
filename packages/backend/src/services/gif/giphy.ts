/**
 * GIF-01: GIFs in agent replies.
 *
 * Search: only the search word leaves the computer. By default it goes to
 * Girru's relay (`/v1/gif/search`), which holds the GIPHY key, so no key is
 * shipped in the app. An owner may save their own GIPHY key (credential
 * store, encrypted); then this computer asks GIPHY directly.
 *
 * Pictures: the chat never loads a GIF from the internet itself (the app's
 * content rules allow only its own server). The backend fetches the small
 * GIPHY rendition by id on request, keeps a few in memory, and returns it as
 * data. Nothing is written to disk.
 *
 * Content is always filtered to rating "g". Every failure is quiet: the agent
 * just replies without a GIF.
 */
import { getCredentialManager } from '../../credentials/manager.js';
import { getCredentialStorage } from '../../credentials/storage.js';
import { CredentialType } from '../../credentials/types.js';

export const GIF_RELAY_SEARCH_URL = process.env.GIRRU_GIF_RELAY_URL || 'https://relay.girru.net/v1/gif/search';
const OWN_KEY_NAME = 'gif:giphy';
const OWN_KEY_SKILL = 'gif';
export const GIF_ID_RE = /^[A-Za-z0-9]{4,64}$/;
const MAX_JSON = 512 * 1024;
// Base64 grows a file by a third; the app server passes answers up to 4 MB, so a GIF stays under 2.8 MB.
const MAX_GIF = 2_800_000;
const TIMEOUT_MS = 8000;
const CACHE_SIZE = 40;

export interface GifHit { id: string; title: string }
export interface GifDeps { fetchImpl?: typeof fetch; ownKey?: (userId: string) => Promise<string | null> }
export const gifDeps: GifDeps = {};

let ready: Promise<void> | null = null;
const storeReady = () => (ready ??= getCredentialStorage().initialize().catch((err) => { ready = null; throw err; }));

async function readOwnKey(userId: string): Promise<string | null> {
  if (gifDeps.ownKey) return gifDeps.ownKey(userId);
  try {
    await storeReady();
    const c = await getCredentialManager().getByName(OWN_KEY_NAME, userId);
    return c ? await getCredentialManager().getValue(c.id) : null;
  } catch { return null; }
}

/** Where searches go for this owner: Girru's relay, or their own GIPHY key. Never returns the key. */
export async function gifSource(userId: string): Promise<'girru' | 'own'> {
  return (await readOwnKey(userId)) ? 'own' : 'girru';
}

/** Save (or with null remove) the owner's own GIPHY key, encrypted in the credential store. */
export async function setOwnGiphyKey(userId: string, key: string | null): Promise<void> {
  await storeReady();
  const manager = getCredentialManager();
  const existing = await manager.getByName(OWN_KEY_NAME, userId);
  if (existing) await manager.delete(existing.id);
  if (key === null) return;
  const value = key.trim();
  if (!/^[A-Za-z0-9]{16,64}$/.test(value)) throw Object.assign(new Error('invalid_key'), { code: 'invalid_key' });
  await manager.create({ name: OWN_KEY_NAME, type: CredentialType.API_KEY, value, description: 'GIPHY key for GIFs in replies', skillId: OWN_KEY_SKILL, userId });
}

async function timedFetch(url: string): Promise<Response> {
  const fetchImpl = gifDeps.fetchImpl ?? fetch;
  return fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'follow', headers: { accept: 'application/json, image/gif' } });
}

async function readCapped(response: Response, max: number): Promise<Uint8Array> {
  const length = Number(response.headers.get('content-length') || 0);
  if (length > max) throw new Error('too_large');
  const body = new Uint8Array(await response.arrayBuffer());
  if (body.byteLength > max) throw new Error('too_large');
  return body;
}

/** The search word as it may leave the computer: one short line, nothing else. */
export function cleanGifQuery(query: unknown): string {
  return typeof query === 'string' ? query.replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 50) : '';
}

/** Up to six safe GIFs for a word. Throws only on bad input; network trouble gives an empty list. */
export async function searchGifs(userId: string, query: unknown): Promise<GifHit[]> {
  const q = cleanGifQuery(query);
  if (!q) throw Object.assign(new Error('query_required'), { code: 'query_required' });
  const key = await readOwnKey(userId);
  const url = key
    ? `https://api.giphy.com/v1/gifs/search?api_key=${encodeURIComponent(key)}&q=${encodeURIComponent(q)}&limit=6&rating=g`
    : `${GIF_RELAY_SEARCH_URL}?q=${encodeURIComponent(q)}`;
  try {
    const response = await timedFetch(url);
    if (!response.ok) return [];
    const json = JSON.parse(new TextDecoder().decode(await readCapped(response, MAX_JSON))) as { data?: unknown };
    return parseHits(json.data);
  } catch { return []; }
}

export function parseHits(data: unknown): GifHit[] {
  if (!Array.isArray(data)) return [];
  const hits: GifHit[] = [];
  for (const row of data) {
    if (!row || typeof row !== 'object') continue;
    const { id, title, rating } = row as { id?: unknown; title?: unknown; rating?: unknown };
    if (typeof id !== 'string' || !GIF_ID_RE.test(id)) continue;
    if (rating !== undefined && rating !== 'g') continue;
    hits.push({ id, title: typeof title === 'string' ? title.replace(/\s+GIF.*$/i, '').slice(0, 80) : '' });
    if (hits.length >= 6) break;
  }
  return hits;
}

const cache = new Map<string, Uint8Array>();

/** One GIF (GIPHY's small 200 px rendition) by id, or null. Only GIPHY's own media hosts are accepted. */
export async function fetchGif(id: string): Promise<Uint8Array | null> {
  if (!GIF_ID_RE.test(id)) return null;
  const hit = cache.get(id);
  if (hit) { cache.delete(id); cache.set(id, hit); return hit; }
  try {
    const response = await timedFetch(`https://media.giphy.com/media/${id}/200.gif`);
    const host = new URL(response.url || 'https://media.giphy.com/').hostname;
    if (!response.ok || !(host === 'giphy.com' || host.endsWith('.giphy.com'))) return null;
    const body = await readCapped(response, MAX_GIF);
    if (!(body[0] === 0x47 && body[1] === 0x49 && body[2] === 0x46)) return null; // "GIF"
    cache.set(id, body);
    while (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!);
    return body;
  } catch { return null; }
}

export function clearGifCache(): void { cache.clear(); }
