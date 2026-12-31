/**
 * Avatar sets in App Store › Downloads: one row per set of the signed Store list, whose Download button gets every
 * character of the set. The set code itself downloads, checks and installs each file (store-avatar-sets.ts); here it
 * only runs them one after the other. A stopped or failed set goes on with the missing characters.
 */
import type { SetLicense } from '../avatar-library.js';
import { avatarSetJob, listAvatarSets, readAvatarSet, startAvatarSetInstall } from '../store-avatar-sets.js';
import type { DownloadHandler } from './download-centre.js';
import { DOWNLOAD_ID, parseDownloadList, type DownloadItem } from './download-list.js';

const PREFIX = 'avatar-set-';
/** How long the Downloads page waits for the Store before it shows what it already knows. */
const SHARE_MS = 5000, WAIT_MS = 1500, POLL_MS = 150, AGAIN_MS = 30_000;
/** Plain words for the owner, as in the set window; the Creative Commons text itself is the terms link. */
const LICENCE: Record<SetLicense, { words: string; terms?: string }> = {
  'CC0-1.0': { words: 'Open to everyone: use, change and share it, also in your own products.', terms: 'https://creativecommons.org/publicdomain/zero/1.0/' },
  'CC-BY-4.0': { words: 'Open to everyone. Name the designer when you share it.', terms: 'https://creativecommons.org/licenses/by/4.0/' },
  'own-art': { words: "The designer's own art. Use it for your own agents in Girru and GenVR; do not sell it or publish it on its own." },
  'private-preview': { words: 'Private preview on this computer. Do not share it.' },
};
type Sets = Awaited<ReturnType<typeof listAvatarSets>>['items'];
type Run = { state: 'downloading' | 'failed'; received: number; size: number; reason?: string };

const sizeOf = (options: Sets[number]['options']) => options.reduce((n, option) => n + option.size, 0);
const missing = (set: Sets[number]) => set.options.filter(option => !set.installed.some(item => item.option === option.id));

export function avatarSetItem(set: Pick<Sets[number], 'id' | 'name' | 'summary' | 'maker' | 'license' | 'options'>): DownloadItem | null {
  const id = PREFIX + set.id;
  if (!DOWNLOAD_ID.test(id)) return null;
  return parseDownloadList([{
    id, name: set.name.slice(0, 80), publisher: set.maker, summary: set.summary.slice(0, 160), group: 'characters', usedBy: ['Avatars'],
    licence: { id: set.license, ...LICENCE[set.license] }, handler: { id, bytes: sizeOf(set.options) },
  }])[0]!;
}

/** Adds a row and its handler for every set of the Store list that has none yet; rows are only added, never moved. */
export function avatarSetDownloads(list: DownloadItem[], handlers: Record<string, DownloadHandler>) {
  const runs = new Map<string, Run>();
  // The page asks every second while something moves; the avatar library has hundreds of files, so all rows share one read.
  let shared: { at: number; items: Promise<Sets> } | null = null;
  const now = async (id: string) => {
    if (!shared || Date.now() - shared.at > SHARE_MS) shared = { at: Date.now(), items: listAvatarSets().then(list => list.items) };
    const set = (await shared.items).find(item => item.id === id);
    if (!set) throw new Error('unavailable');
    return set;
  };
  let checked = 0, asking: Promise<void> | null = null;

  async function getAll(id: string, run: Run) {
    const wanted = missing(await readAvatarSet(id));
    run.size = sizeOf(wanted);
    let before = 0;
    for (const option of wanted) {
      const owner = `downloads:${id}`, { job } = await startAvatarSetInstall(owner, id, option.id);
      for (;;) {
        const step = avatarSetJob(owner, job);
        if (step.state === 'downloading') run.received = before + step.received;
        if (step.state === 'done') break;
        if (step.state === 'failed') throw new Error(step.code);
        if (step.state === 'cancelled') throw new Error('cancelled');
        await new Promise(resolve => setTimeout(resolve, POLL_MS));
      }
      await new Promise(resolve => setImmediate(resolve)); // the finished install lets go of its owner first
      before += option.size;
      run.received = before;
    }
  }

  const handlerFor = (id: string): DownloadHandler => ({
    async status() {
      const run = runs.get(id);
      if (run?.state === 'downloading') return { ...run };
      const set = await now(id), left = missing(set);
      if (!left.length) return { state: 'added', size: sizeOf(set.options) };
      // Only what is still to come: characters already here are not got again.
      return run ? { ...run, size: sizeOf(left), received: 0 } : { state: 'available', size: sizeOf(left) };
    },
    async start() {
      if (runs.get(id)?.state === 'downloading') return;
      const run: Run = { state: 'downloading', received: 0, size: 0 };
      runs.set(id, run);
      void getAll(id, run).finally(() => { shared = null; }).then(() => { runs.delete(id); }, (error: unknown) => {
        runs.set(id, { ...run, state: 'failed', reason: error instanceof Error ? error.message : 'failed' });
      });
    },
  });

  async function read() {
    const { items } = await listAvatarSets();
    checked = Date.now();
    for (const set of items) {
      const item = avatarSetItem(set);
      // A set that came with the characters file is that row; it needs none of its own.
      if (set.onComputer || !item || list.some(row => row.id === item.id)) continue;
      handlers[item.id] = handlerFor(set.id);
      list.push(item);
    }
  }

  /** Never fails and never holds the page: without the Store the other downloads still show. */
  return async function refresh(): Promise<void> {
    if (Date.now() - checked < AGAIN_MS) return;
    asking ??= read().catch(() => { checked = Date.now(); }).finally(() => { asking = null; });
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([asking, new Promise<void>(resolve => { timer = setTimeout(resolve, WAIT_MS); })]);
    clearTimeout(timer);
  };
}
