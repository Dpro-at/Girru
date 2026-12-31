/**
 * The Store's list of model providers on this computer (provider kit, step 1).
 *
 * Read from the Girru Store repository when a screen asks (at most every six hours), used only
 * with a valid signature, and kept so everything works without internet. The kept copy is checked
 * again each time Girru starts: whoever changes the database cannot change where a key is sent.
 * Logos are listed with their checksum, downloaded once and kept, so showing one never calls the company.
 */
import fs from 'node:fs';
import { dataPath } from '../config/data-root.js';
import { isLogoFile, logoIsFine, parseProviderList, type ListedProvider, type LogoFile } from '../llm/store-providers/manifest.js';
import { checkProviderList, PROVIDER_LIST_FILE, PROVIDER_SIG_FILE } from '../security/qsl/provider-list-signature.js';
import { type StoreSignatureState } from '../security/qsl/store-signature.js';
import { STORE_INDEX_KEYS, type TrustedKey } from '../security/qsl/trust-roots.js';
import { createHash } from 'node:crypto';
import { readAppSetting, writeAppSetting } from './app-setting.js';
import { storeBase } from './store-repo.js';

const KEY = 'store.providers';
const MAX_AGE_MS = 6 * 3_600_000, RETRY_MS = 60_000, MAX_BYTES = 2 * 1024 * 1024;
export interface ProviderList { providers: ListedProvider[]; asOf: string | null; fresh: boolean }
interface Kept { fetchedAt: string; listText: string; sigText: string; state: StoreSignatureState }

let memory: ProviderList | null = null;
let nextTry = 0;
let keys: readonly TrustedKey[] = STORE_INDEX_KEYS;
let get: typeof fetch = (...a) => fetch(...a);
/** Tests only: other pinned keys and a stand-in for GitHub. Forgets what was read. */
export function setProviderListForTests(o: { keys?: readonly TrustedKey[]; fetch?: typeof fetch } = {}): void { keys = o.keys ?? STORE_INDEX_KEYS; get = o.fetch ?? ((...a) => fetch(...a)); memory = null; nextTry = 0; reading = null; }

const off = () => (process.env.GIRRU_STORE_REPO ?? '').trim().toLowerCase() === 'off';
async function download(name: string, max: number): Promise<Buffer | null> {
  const res = await get(`${storeBase()}/${name}`, { signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'Girru' } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`status ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > max) throw new Error('too large');
  return buf;
}

async function readKept(): Promise<Kept | null> {
  try {
    const k = JSON.parse((await readAppSetting(KEY)) ?? 'null') as Kept | null;
    if (!k || typeof k.listText !== 'string' || typeof k.sigText !== 'string' || Number.isNaN(Date.parse(k.fetchedAt))) return null;
    const state = checkProviderList({ listText: k.listText, sigText: k.sigText, keys, state: null, now: new Date(), kept: true });
    return { ...k, state };
  } catch { return null; }
}

async function read(now: Date, fresh: boolean): Promise<ProviderList> {
  const kept = await readKept();
  const usable = (k: Kept, isFresh: boolean): ProviderList => ({ providers: parseProviderList(k.listText).providers, asOf: k.fetchedAt, fresh: isFresh });
  if (off()) return kept ? usable(kept, true) : { providers: [], asOf: null, fresh: true };
  if (kept && !fresh && now.getTime() - Date.parse(kept.fetchedAt) < MAX_AGE_MS) return usable(kept, true);
  try {
    const [list, sig] = await Promise.all([download(PROVIDER_LIST_FILE, MAX_BYTES), download(PROVIDER_SIG_FILE, 64 * 1024)]);
    // No list published yet, and none ever seen here: an empty Store place, not an error.
    if (!list && !kept) return { providers: [], asOf: now.toISOString(), fresh: true };
    if (!list || !sig) throw new Error('provider list missing');
    const listText = list.toString('utf8'), sigText = sig.toString('utf8');
    const state = checkProviderList({ listText, sigText, keys, state: kept?.state ?? null, now });
    const { providers, skipped } = parseProviderList(listText);
    if (skipped.length) console.warn('[Providers] Store entries left out', skipped);
    await writeAppSetting(KEY, JSON.stringify({ fetchedAt: now.toISOString(), listText, sigText, state } satisfies Kept));
    return { providers, asOf: now.toISOString(), fresh: true };
  } catch (err) {
    console.warn('[Providers] Store list not updated', { reason: (err as { reason?: string }).reason ?? 'unreachable' });
    return kept ? usable(kept, false) : { providers: [], asOf: null, fresh: false };
  }
}

let reading: Promise<ProviderList> | null = null;
/** The checked list. `fresh` asks GitHub again now (the owner opened the Store place). */
export async function providerList(o: { fresh?: boolean; now?: Date } = {}): Promise<ProviderList> {
  const now = o.now ?? new Date();
  const young = memory && (memory.fresh ? !memory.asOf || now.getTime() - Date.parse(memory.asOf) < MAX_AGE_MS : now.getTime() < nextTry);
  if (memory && young && !o.fresh) return memory;
  reading ??= read(now, !!o.fresh).then((r) => { memory = r; nextTry = now.getTime() + RETRY_MS; return r; }).finally(() => { reading = null; });
  // An older list answers at once; the new one is there for the next question.
  if (memory && !o.fresh) { void reading.catch(() => undefined); return memory; }
  return reading;
}
export async function listedProvider(id: string): Promise<ListedProvider | undefined> { return (await providerList()).providers.find((p) => p.manifest.id === id); }

/** One logo file, from this computer when it was fetched before. Null = this provider has none (the screens show its first letter). */
export async function providerLogo(id: string, file: unknown): Promise<Buffer | null> {
  if (!isLogoFile(file)) return null;
  const listed = await listedProvider(id);
  const name: LogoFile = file, sum = listed?.logos[name];
  if (!sum) return null;
  // Named by checksum only: nothing from the request becomes a path.
  const dir = dataPath('provider-logos'), at = dataPath('provider-logos', `${sum}.png`);
  const good = (b: Buffer) => createHash('sha256').update(b).digest('hex') === sum && logoIsFine(name, b);
  try { const b = fs.readFileSync(at); if (good(b)) return b; } catch { /* not kept yet */ }
  if (off()) return null;
  try {
    const b = await download(`providers/${listed!.manifest.id}/${name}`, 128 * 1024);
    if (!b || !good(b)) return null;
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${at}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, b); fs.renameSync(tmp, at);
    return b;
  } catch { return null; }
}
