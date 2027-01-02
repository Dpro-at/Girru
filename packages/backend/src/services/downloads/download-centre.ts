/**
 * Downloads centre (DOWNLOADS-01, boards DL1–DL4).
 *
 * One queue for everything Girru brings to this computer: our own parts (required ones download by
 * themselves, D2) and outside items from a checked list (D3). A file is kept only when its size and
 * SHA-256 match the list. Downloads pause and resume (HTTP range), survive a restart (the part file
 * stays in .incoming), check the free space first, and are kept in Girru's data folder (D4).
 *
 * Owner only: add (accept + download), pause, stop, forget, restore, dismiss.
 * Agents (MCP): list and suggest; a suggestion waits in "Needs you" until the owner decides.
 */
import { cpus, totalmem } from 'node:os';
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readFile, readdir, rename, rm, stat, statfs, writeFile } from 'node:fs/promises';
import https from 'node:https';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { checkUrl, resolvePublicAddress } from '../net/safe-fetch.js';
import { CHARACTER_PACK } from './characters.js';
import { DOWNLOAD_ID, itemBytes, type DownloadItem } from './download-list.js';
import { safeEntryPath, unzipEntries } from './zip.js';

export interface OpenedDownload {
  status: number;
  headers: Record<string, string | undefined>;
  body: AsyncIterable<Buffer>;
}

export type OpenDownload = (url: string, opts: { start: number; signal: AbortSignal; hosts: readonly string[] }) => Promise<OpenedDownload>;

export type DownloadState = 'added' | 'downloading' | 'waiting' | 'paused' | 'failed' | 'available' | 'checking' | 'not-here';

export interface DownloadRow {
  id: string;
  name: string;
  publisher: string;
  summary: string;
  group: DownloadItem['group'];
  required: boolean;
  usedBy: string[];
  licence: DownloadItem['licence'];
  size: number | null;
  state: DownloadState;
  received?: number;
  reason?: string;
  addedAt?: string;
  accepted?: { at: string; by: string };
  suggested?: { by: string; why: string; at: string };
  /** Another part of Girru downloads it (handler items): no Pause or Stop here. */
  managed?: boolean;
}

/** A part another piece of Girru downloads itself (e.g. the memory helper model through Ollama). */
export interface DownloadHandler {
  status(): Promise<{ state: 'added' | 'downloading' | 'available' | 'failed'; received?: number; size?: number | null; reason?: string }>;
  /** Starts it (or does nothing when it already runs); never waits for the download. */
  start(): Promise<void>;
}

export interface DownloadCentreOptions {
  folder: string;
  list: DownloadItem[];
  open?: OpenDownload;
  /** Free bytes on the disk that holds `folder`. */
  freeBytes?: (folder: string) => Promise<number>;
  platform?: NodeJS.Platform;
  arch?: string;
  now?: () => Date;
  /** Downloads running at the same time; the rest wait. */
  parallel?: number;
  /** Handlers for `handler` items, by handler id. */
  handlers?: Record<string, DownloadHandler>;
  /** True when another part of Girru already has this item outside the Downloads folder (a voice model from Settings › Voice). */
  elsewhere?: (row: DownloadItem) => Promise<boolean>;
  /** Looks for new rows (avatar sets of the Store) and adds them to the end of `list`; called before the list is read. `starting` is the item a download starts or goes on for: then the list must be new, and a refusal stops it. */
  refresh?: (starting?: string) => Promise<void>;
}

interface Job {
  controller: AbortController;
  received: number;
  total: number;
  done: Promise<void>;
}

interface Saved {
  accepted: Record<string, { at: string; by: string; licence: string; terms?: string }>;
  suggestions: { id: string; by: string; why: string; at: string }[];
}

interface Kept {
  id: string;
  addedAt: string;
  bytes: number;
  sha256?: string;
  /** Set items: the pinned revision the files came from. */
  revision?: string;
  files: { path: string; bytes: number }[];
}

const MAX_SUGGESTIONS = 30;
const SPACE_MARGIN = 200 * 1024 * 1024;
const ZIP_MAX_BYTES = 1536 * 1024 * 1024; // unpacked in memory: keep zips under 1.5 GB

export class DownloadError extends Error {
  constructor(message: string, readonly code: 'unknown' | 'not-ready' | 'not-here' | 'accept' | 'space' | 'not-added' | 'required' | 'restore') {
    super(message);
    this.name = 'DownloadError';
  }
}

/** https GET pinned to a checked public address; redirects only to the item's own hosts. */
export const openPinned: OpenDownload = async (first, { start, signal, hosts }) => {
  let address = first;
  for (let hop = 0; hop <= 5; hop++) {
    const url = checkUrl(address, hosts);
    const pinned = await resolvePublicAddress(url.hostname);
    const response = await new Promise<import('node:http').IncomingMessage>((done, fail) => {
      const request = https.request({
        protocol: 'https:', hostname: url.hostname, port: 443, path: url.pathname + url.search, method: 'GET', signal,
        headers: { 'User-Agent': 'Girru-Downloads', Accept: 'application/octet-stream', ...(start > 0 ? { Range: `bytes=${start}-` } : {}) },
        lookup: ((_host: string, opts: { all?: boolean }, cb: (...args: unknown[]) => void) => {
          if (opts && opts.all) cb(null, [{ address: pinned.address, family: pinned.family }]);
          else cb(null, pinned.address, pinned.family);
        }) as never,
      }, done);
      request.setTimeout(60_000, () => request.destroy(new Error('The publisher stopped answering.')));
      request.on('error', fail);
      request.end();
    });
    const status = response.statusCode ?? 0;
    if (status >= 300 && status < 400 && response.headers.location) {
      response.resume();
      address = new URL(response.headers.location, url).toString();
      continue;
    }
    const headers: Record<string, string | undefined> = {};
    for (const [key, value] of Object.entries(response.headers)) headers[key] = Array.isArray(value) ? value.join(', ') : value;
    return { status, headers, body: response };
  }
  throw new Error('The publisher sent us around too many times.');
};

async function diskFree(folder: string): Promise<number> {
  let at = folder;
  for (;;) {
    try { const s = await statfs(at); return Number(s.bavail) * Number(s.bsize); } catch {
      const up = dirname(at);
      if (up === at) return Number.POSITIVE_INFINITY;
      at = up;
    }
  }
}

function sizeWords(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  return `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;
}

export function createDownloadCentre(options: DownloadCentreOptions) {
  const folder = resolve(options.folder);
  const list = options.list;
  const open = options.open ?? openPinned;
  const freeBytes = options.freeBytes ?? diskFree;
  const platform = options.platform ?? process.platform;
  const arch = options.arch ?? process.arch;
  const now = options.now ?? (() => new Date());
  const parallel = Math.max(1, options.parallel ?? 1);
  const handlers = options.handlers ?? {};
  const jobs = new Map<string, Job>();
  const queue: string[] = [];
  const failed = new Map<string, string>();
  let saved: Saved | null = null;

  const inside = (...parts: string[]) => {
    const path = resolve(folder, ...parts);
    const rel = relative(folder, path);
    if (rel.startsWith('..') || isAbsolute(rel)) throw new Error('Path outside the downloads folder.');
    return path;
  };
  const find = (id: unknown): DownloadItem => {
    if (typeof id !== 'string' || !DOWNLOAD_ID.test(id)) throw new DownloadError('Unknown download.', 'unknown');
    const row = list.find(item => item.id === id);
    if (!row) throw new DownloadError('Unknown download.', 'unknown');
    return row;
  };
  const here = (row: DownloadItem) => !row.platforms.length || (row.platforms as string[]).some(p => p === platform || p === `${platform}-${arch}`);

  async function load(): Promise<Saved> {
    if (saved) return saved;
    try {
      const raw = JSON.parse(await readFile(inside('state.json'), 'utf8')) as Partial<Saved>;
      saved = { accepted: raw.accepted && typeof raw.accepted === 'object' ? raw.accepted : {}, suggestions: Array.isArray(raw.suggestions) ? raw.suggestions : [] };
    } catch { saved = { accepted: {}, suggestions: [] }; }
    return saved;
  }
  async function save(): Promise<void> {
    await mkdir(folder, { recursive: true });
    const temp = inside(`.state-${randomBytes(4).toString('hex')}.json`);
    await writeFile(temp, JSON.stringify(saved, null, 2), { mode: 0o600 });
    await rename(temp, inside('state.json'));
  }
  /** The record of a kept item; none when one of its files was removed or cut short outside Girru. */
  async function kept(id: string): Promise<Kept | null> {
    try {
      const record = JSON.parse(await readFile(inside(id, 'item.json'), 'utf8')) as Kept;
      const whole = await Promise.all(record.files.map(file => stat(inside(id, 'files', file.path)).then(s => s.size === file.bytes, () => false)));
      return whole.every(Boolean) ? record : null;
    } catch { return null; }
  }
  const elsewhere = async (row: DownloadItem) => !!options.elsewhere && await options.elsewhere(row).catch(() => false);
  /** Our own pack in an earlier version: its files keep working, and the new version can be got. */
  const outdated = (row: DownloadItem, record: Kept) => defaults.has(row.id) && !!row.file && record.sha256 !== row.file.sha256;
  const partPath = (id: string) => inside('.incoming', `${id}.part`);
  const partNote = (id: string) => inside('.incoming', `${id}.json`);
  async function partSize(row: DownloadItem): Promise<number> {
    if (row.set) {
      try {
        const note = JSON.parse(await readFile(partNote(row.id), 'utf8')) as { revision?: string; done?: string[] };
        if (note.revision !== row.set.revision) return 0;
        let total = 0;
        for (const file of row.set.files) {
          if (note.done?.includes(file.path)) total += file.bytes;
          else total += (await stat(inside('.incoming', row.id, `${file.path}.part`)).catch(() => null))?.size ?? 0;
        }
        return total;
      } catch { return 0; }
    }
    if (!row.file) return 0;
    try {
      const note = JSON.parse(await readFile(partNote(row.id), 'utf8')) as { sha256?: string };
      if (note.sha256 !== row.file.sha256) return 0; // the list changed: start again
      return (await stat(partPath(row.id))).size;
    } catch { return 0; }
  }

  async function rowOf(row: DownloadItem, state: Saved): Promise<DownloadRow> {
    const base: DownloadRow = {
      id: row.id, name: row.name, publisher: row.publisher, summary: row.summary, group: row.group, required: row.required,
      usedBy: row.usedBy, licence: row.licence, size: itemBytes(row), state: 'available',
    };
    if (row.handler) base.managed = true;
    const accepted = state.accepted[row.id];
    if (accepted) base.accepted = { at: accepted.at, by: accepted.by };
    const suggestion = state.suggestions.find(entry => entry.id === row.id);
    if (suggestion) base.suggested = { by: suggestion.by, why: suggestion.why, at: suggestion.at };
    if (row.handler) {
      if (!here(row)) return { ...base, state: 'not-here' };
      const handler = handlers[row.handler.id];
      if (!handler) return { ...base, state: 'checking' };
      try {
        const now = await handler.status();
        return { ...base, state: now.state, size: now.size ?? base.size, ...(now.received !== undefined ? { received: now.received } : {}), ...(now.reason ? { reason: now.reason } : {}) };
      } catch { return { ...base, state: 'failed', reason: 'unavailable' }; }
    }
    const job = jobs.get(row.id);
    if (job) return { ...base, state: 'downloading', received: job.received };
    if (queue.includes(row.id)) return { ...base, state: 'waiting', received: await partSize(row) };
    const record = await kept(row.id);
    if (record && !outdated(row, record)) return { ...base, state: 'added', addedAt: record.addedAt };
    if (!here(row)) return { ...base, state: 'not-here' };
    // The part that put it here also removes it (Settings › Voice): no Forget on this page.
    if (await elsewhere(row)) return { ...base, state: 'added', managed: true };
    if (!row.file && !row.set) return { ...base, state: 'checking' };
    if (failed.has(row.id)) return { ...base, state: 'failed', reason: failed.get(row.id), received: await partSize(row) };
    const part = await partSize(row);
    if (part > 0) return { ...base, state: 'paused', received: part };
    return base;
  }

  async function fetchFile(row: DownloadItem, job: Job): Promise<void> {
    const file = row.file!;
    await mkdir(inside('.incoming'), { recursive: true });
    let start = await partSize(row);
    if (start > file.bytes) { await rm(partPath(row.id), { force: true }); start = 0; }
    await writeFile(partNote(row.id), JSON.stringify({ sha256: file.sha256, bytes: file.bytes }), { mode: 0o600 });
    let hash = createHash('sha256');
    if (start > 0) for await (const chunk of createReadStream(partPath(row.id), { end: start - 1 })) hash.update(chunk as Buffer);
    job.received = start;
    if (start < file.bytes) {
      const response = await open(file.url, { start, signal: job.controller.signal, hosts: file.hosts });
      if (start > 0 && response.status === 200) { // the publisher ignored the range: start again
        start = 0;
        job.received = 0;
        hash = createHash('sha256');
      } else if (!(response.status === 200 || (start > 0 && response.status === 206))) {
        throw new Error([404, 410].includes(response.status) ? 'not-published' : `The publisher answered ${response.status}.`);
      }
      await writeBody(partPath(row.id), job, response, [hash], start > 0, file.bytes);
    }
    await finish(row, hash.digest('hex'), job.received);
  }

  /** Git's blob id: SHA-1 of "blob <size>\0" followed by the content. */
  const gitHash = (bytes: number) => createHash('sha1').update(`blob ${bytes}\0`);

  /** A set: file by file into .incoming/<id>/, each checked before the next; done files survive a restart. */
  async function fetchSet(row: DownloadItem, job: Job): Promise<void> {
    const set = row.set!;
    const dir = inside('.incoming', row.id);
    const note = { revision: set.revision, done: [] as string[] };
    try {
      const old = JSON.parse(await readFile(partNote(row.id), 'utf8')) as { revision?: string; done?: unknown };
      if (old.revision === set.revision && Array.isArray(old.done)) note.done = set.files.map(file => file.path).filter(path => (old.done as unknown[]).includes(path));
      else await rm(dir, { recursive: true, force: true });
    } catch { await rm(dir, { recursive: true, force: true }); }
    await mkdir(dir, { recursive: true });
    await writeFile(partNote(row.id), JSON.stringify(note), { mode: 0o600 });
    job.received = set.files.filter(file => note.done.includes(file.path)).reduce((n, file) => n + file.bytes, 0);
    for (const file of set.files) {
      if (note.done.includes(file.path)) continue;
      const out = inside('.incoming', row.id, file.path), part = `${out}.part`;
      await mkdir(dirname(out), { recursive: true });
      let start = (await stat(part).catch(() => null))?.size ?? 0;
      if (start > file.bytes) { await rm(part, { force: true }); start = 0; }
      const before = job.received;
      let sha = createHash('sha256'), git = gitHash(file.bytes);
      if (start > 0) for await (const chunk of createReadStream(part, { end: start - 1 })) { sha.update(chunk as Buffer); git.update(chunk as Buffer); }
      job.received = before + start;
      if (file.bytes === 0) await writeFile(part, '', { mode: 0o600 });
      else if (start < file.bytes) {
        const response = await open((file.source?.base ?? set.base) + (file.source?.path ?? file.path).split('/').map(encodeURIComponent).join('/'), { start, signal: job.controller.signal, hosts: set.hosts });
        if (start > 0 && response.status === 200) {
          start = 0;
          job.received = before;
          sha = createHash('sha256');
          git = gitHash(file.bytes);
        } else if (!(response.status === 200 || (start > 0 && response.status === 206))) {
          throw new Error([404, 410].includes(response.status) ? 'not-published' : `The publisher answered ${response.status}.`);
        }
        await writeBody(part, job, response, [sha, git], start > 0, before + file.bytes);
      }
      const good = job.received - before === file.bytes && (file.sha256 ? sha.digest('hex') === file.sha256 : git.digest('hex') === file.git);
      if (!good) { await rm(part, { force: true }); throw new Error('not-expected'); }
      await rename(part, out);
      note.done.push(file.path);
      await writeFile(partNote(row.id), JSON.stringify(note), { mode: 0o600 });
    }
    const target = inside(`.${row.id}-${randomBytes(4).toString('hex')}`);
    try {
      await mkdir(target, { recursive: true });
      await rename(dir, join(target, 'files'));
      const record: Kept = { id: row.id, addedAt: now().toISOString(), bytes: itemBytes(row) ?? 0, revision: set.revision, files: set.files.map(file => ({ path: file.path, bytes: file.bytes })) };
      await writeFile(join(target, 'item.json'), JSON.stringify(record, null, 2));
      await rm(inside(row.id), { recursive: true, force: true });
      await rename(target, inside(row.id));
    } catch (error) {
      await rm(target, { recursive: true, force: true });
      throw error;
    }
    await rm(partNote(row.id), { force: true });
    const state = await load();
    state.suggestions = state.suggestions.filter(entry => entry.id !== row.id);
    await save();
  }

  /** Stop: nothing of this item's download stays. */
  async function dropPart(row: DownloadItem): Promise<void> {
    await rm(partPath(row.id), { force: true });
    await rm(partNote(row.id), { force: true });
    await rm(inside('.incoming', row.id), { recursive: true, force: true });
  }

  async function writeBody(path: string, job: Job, response: OpenedDownload, hashes: ReturnType<typeof createHash>[], append: boolean, limit: number): Promise<void> {
    const out = createWriteStream(path, { flags: append ? 'a' : 'w', mode: 0o600 });
    try {
      for await (const chunk of response.body) {
        job.received += chunk.length;
        if (job.received > limit) throw new Error('not-expected');
        for (const hash of hashes) hash.update(chunk);
        if (!out.write(chunk)) await new Promise<void>(done => out.once('drain', () => done()));
      }
    } finally {
      await new Promise<void>(done => out.end(() => done()));
    }
  }

  async function finish(row: DownloadItem, digest: string, received: number): Promise<void> {
    const file = row.file!;
    if (received !== file.bytes || digest !== file.sha256) {
      await rm(partPath(row.id), { force: true });
      await rm(partNote(row.id), { force: true });
      throw new Error('not-expected');
    }
    const target = inside(`.${row.id}-${randomBytes(4).toString('hex')}`);
    const files: Kept['files'] = [];
    try {
      if (file.kind === 'file') {
        await mkdir(join(target, 'files'), { recursive: true });
        await rename(partPath(row.id), join(target, 'files', file.name!));
        files.push({ path: file.name!, bytes: file.bytes });
      } else {
        const data = await readFile(partPath(row.id));
        let total = 0;
        for (const entry of unzipEntries(data)) {
          const path = safeEntryPath(entry.name);
          if (!path) continue;
          total += entry.size;
          if (total > Math.min(Math.max(file.bytes * 50, 64 * 1024 * 1024), 16 * 1024 ** 3) || files.length >= 20000) throw new Error('This ZIP file unpacks larger than we take.');
          const out = join(target, 'files', path);
          await mkdir(dirname(out), { recursive: true });
          await writeFile(out, entry.read());
          files.push({ path, bytes: entry.size });
        }
        if (!files.length) throw new Error('This download has no files we can use.');
      }
      const record: Kept = { id: row.id, addedAt: now().toISOString(), bytes: file.bytes, sha256: file.sha256, files };
      await writeFile(join(target, 'item.json'), JSON.stringify(record, null, 2));
      await rm(inside(row.id), { recursive: true, force: true });
      await rename(target, inside(row.id));
    } catch (error) {
      await rm(target, { recursive: true, force: true });
      throw error;
    }
    await rm(partPath(row.id), { force: true });
    await rm(partNote(row.id), { force: true });
    const state = await load();
    state.suggestions = state.suggestions.filter(entry => entry.id !== row.id);
    await save();
  }

  // Each optional pack has its own startup marker and retry timer. Remember explicit
  // pause/stop/removal even across restarts. Only interrupted automatic jobs retry.
  const setupState = (marker: string) => ({
    marker: inside(marker), automatic: false, attempts: 0,
    retry: undefined as ReturnType<typeof setTimeout> | undefined,
  });
  const defaults = new Map([
    ['genvr-look-covers', setupState('.genvr-covers-setup')],
    [CHARACTER_PACK, setupState('.characters-setup')],
  ]);

  async function finishSetup(id: string) {
    const setup = defaults.get(id);
    if (!setup) return;
    setup.automatic = false;
    clearTimeout(setup.retry);
    await mkdir(folder, { recursive: true });
    await writeFile(setup.marker, find(id).file?.sha256 ?? 'done', { mode: 0o600 });
  }

  async function startDefault(id: string) {
    const setup = defaults.get(id);
    const row = list.find(r => r.id === id);
    if (!setup || !row?.file || row.licence.accept || !here(row) || jobs.has(id) || queue.includes(id)) return;
    const marker = await readFile(setup.marker, 'utf8').catch(() => null), record = await kept(id);
    // A computer that kept an earlier version gets the new one once; a pause, stop or Forget of this version stays.
    if (marker !== null && !(record && outdated(row, record) && marker !== row.file.sha256)) return;
    if (record && !outdated(row, record)) return finishSetup(id);
    if ((await readdir(inside('.forgotten')).catch(() => [])).some(name => name.startsWith(id + '-'))) return finishSetup(id);
    setup.automatic = true;
    try { await begin(row, true); } catch { failed.set(id, 'unavailable'); }
  }

  async function startDefaults() {
    await Promise.all([...defaults.keys()].map(startDefault));
  }

  function pump(): void {
    while (jobs.size < parallel && queue.length) {
      const id = queue.shift()!;
      const row = find(id);
      const job: Job = { controller: new AbortController(), received: 0, total: itemBytes(row) ?? 0, done: Promise.resolve() };
      jobs.set(id, job);
      failed.delete(id);
      job.done = (row.set ? fetchSet(row, job) : fetchFile(row, job)).catch(async (error: unknown) => {
        const why = job.controller.signal.reason;
        if (why === 'stop') { await dropPart(row); return; }
        if (why === 'pause') return;
        const message = error instanceof Error ? error.message : 'failed';
        failed.set(id, message);
        const setup = defaults.get(id);
        if (setup?.automatic && message !== 'not-expected' && setup.attempts < 3) {
          setup.retry = setTimeout(() => {
            if (setup.automatic) void startDefault(id).catch(() => undefined);
          }, [5000, 30000, 120000][setup.attempts++]);
          setup.retry.unref();
        }
      }).finally(() => { jobs.delete(id); pump(); });
    }
  }

  // The page and the preflight use the same remaining bytes, ZIP allowance and safety margin.
  function spaceNeeded(row: DownloadItem, received: number) {
    return Math.max(0, (itemBytes(row) ?? 0) - received) + (row.file?.kind === 'zip' ? row.file.bytes : 0) + SPACE_MARGIN;
  }

  async function begin(row: DownloadItem, fromSetup = false): Promise<DownloadRow['state']> {
    if (jobs.has(row.id)) return 'downloading';
    if (queue.includes(row.id)) return 'waiting';
    const record = await kept(row.id);
    if ((record && !outdated(row, record)) || await elsewhere(row)) return 'added';
    const zip = row.file?.kind === 'zip' ? row.file.bytes : 0;
    if (zip > ZIP_MAX_BYTES) throw new DownloadError('This ZIP is larger than we unpack.', 'not-ready');
    const need = spaceNeeded(row, await partSize(row));
    const free = await freeBytes(folder);
    if (free < need) throw new DownloadError(`Not enough space: it needs ${sizeWords(need)} free, this computer has ${sizeWords(free)}.`, 'space');
    if (fromSetup && !defaults.get(row.id)?.automatic) return 'paused';
    if (jobs.has(row.id)) return 'downloading';
    if (queue.includes(row.id)) return 'waiting';
    queue.push(row.id);
    pump();
    return jobs.has(row.id) ? 'downloading' : 'waiting';
  }

  return {
    folder,

    /** Owner's Downloads page only. No hostname, serial number or local path. */
    async overview() {
      await options.refresh?.();
      const [rows, free] = await Promise.all([this.list(), freeBytes(folder).catch(() => NaN)]);
      const device = {
        platform, arch, cpu: cpus()[0]?.model.trim().slice(0, 100) ?? '', ram: totalmem(),
        free: Number.isSafeInteger(free) && free >= 0 ? free : null,
      };
      const items = rows.map(row => {
        const source = find(row.id); // the list may have changed since

        const needsSpace = !row.managed && ['available', 'failed', 'paused'].includes(row.state);
        return { ...row, platforms: source.platforms, needed: needsSpace ? spaceNeeded(source, row.received ?? 0) : null };
      });
      return { device, items };
    },

    /** Every listed item with its state here (the Downloads place and downloads_list). */
    async list(): Promise<DownloadRow[]> {
      await options.refresh?.();
      const state = await load();
      return Promise.all(list.map(row => rowOf(row, state)));
    },

    async item(id: string): Promise<DownloadRow> {
      return rowOf(find(id), await load());
    },

    /** Owner only. Accepting the publisher's terms is recorded once; the download starts or waits. */
    async add({ id, accept = false, by = 'owner' }: { id: string; accept?: boolean; by?: string }) {
      await options.refresh?.(id);
      const row = find(id);
      if (!here(row)) throw new DownloadError('This is not for this computer.', 'not-here');
      const handler = row.handler ? handlers[row.handler.id] : undefined;
      if (!row.file && !row.set && !handler) throw new DownloadError('This is still being checked; it cannot be added yet.', 'not-ready');
      const state = await load();
      if (row.licence.accept && !state.accepted[row.id]) {
        if (accept !== true) throw new DownloadError('Accept the publisher\'s terms first.', 'accept');
        state.accepted[row.id] = { at: now().toISOString(), by: String(by).slice(0, 60), licence: row.licence.id, ...(row.licence.terms ? { terms: row.licence.terms } : {}) };
        await save();
      }
      if (handler) {
        await handler.start();
        return { id: row.id, state: (await rowOf(row, state)).state };
      }
      return { id: row.id, state: await begin(row) };
    },

    startDefaults,

    /** Girru's required parts download without asking (D2). Call once after start. */
    async startRequired(): Promise<string[]> {
      const started: string[] = [];
      for (const row of list) {
        if (!row.required || !(row.file || row.set) || !here(row) || row.licence.accept) continue;
        if (await kept(row.id)) continue;
        try { await begin(row); started.push(row.id); } catch { /* space: shown in the list */ }
      }
      return started;
    },

    /** Owner only: Pause keeps what came; Resume (add) goes on from there. */
    async pause({ id }: { id: string }) {
      const row = find(id);
      if (row.handler) throw new DownloadError('This one finishes by itself.', 'not-ready');
      await finishSetup(id);
      const at = queue.indexOf(row.id);
      if (at >= 0) queue.splice(at, 1);
      const job = jobs.get(row.id);
      job?.controller.abort('pause');
      await job?.done;
      return { id: row.id, paused: Boolean(job) || at >= 0 };
    },

    /** Owner only: Stop keeps nothing. */
    async stop({ id }: { id: string }) {
      const row = find(id);
      if (row.handler) throw new DownloadError('This one finishes by itself.', 'not-ready');
      await finishSetup(id);
      const at = queue.indexOf(row.id);
      if (at >= 0) queue.splice(at, 1);
      const job = jobs.get(row.id);
      job?.controller.abort('stop');
      await job?.done;
      await dropPart(row);
      failed.delete(row.id);
      return { id: row.id, stopped: true };
    },

    /** Owner only: Forget moves the files to .forgotten (Undo = restore). Required parts have no Forget. */
    async forget({ id }: { id: string }) {
      const row = find(id);
      if (row.required) throw new DownloadError('Girru needs this; it cannot be forgotten.', 'required');
      if (row.handler) throw new DownloadError('This one is kept by the part of Girru that uses it.', 'not-ready');
      if (!(await kept(row.id))) throw new DownloadError('This is not on this computer.', 'not-added');
      await finishSetup(id);
      const name = `${row.id}-${now().getTime()}`;
      await mkdir(inside('.forgotten'), { recursive: true });
      await rename(inside(row.id), inside('.forgotten', name));
      return { id: row.id, kept: name };
    },

    async restore({ kept: name }: { kept: string }) {
      if (typeof name !== 'string' || !/^[a-z0-9][a-z0-9-]{1,59}-\d{13}$/.test(name)) throw new DownloadError('Nothing to bring back.', 'restore');
      const id = name.replace(/-\d{13}$/, '');
      find(id);
      if (await kept(id)) throw new DownloadError('This is already on this computer.', 'restore');
      try { await rename(inside('.forgotten', name), inside(id)); } catch { throw new DownloadError('Nothing to bring back.', 'restore'); }
      return { id };
    },

    /** Agents suggest; the owner sees it under "Needs you" and decides (DL2). */
    async suggest({ id, why = '', by = 'An agent' }: { id: string; why?: string; by?: string }) {
      await options.refresh?.();
      const row = find(id);
      if (await kept(row.id) || await elsewhere(row)) return { id: row.id, state: 'added' as const, asked: false };
      const state = await load();
      const entry = { id: row.id, why: String(why).slice(0, 200), by: String(by).slice(0, 60), at: now().toISOString() };
      state.suggestions = [entry, ...state.suggestions.filter(other => other.id !== row.id)].slice(0, MAX_SUGGESTIONS);
      await save();
      return { id: row.id, asked: true };
    },

    async dismiss({ id }: { id: string }) {
      const row = find(id);
      const state = await load();
      state.suggestions = state.suggestions.filter(entry => entry.id !== row.id);
      await save();
      return { id: row.id };
    },

    /** Absolute path of a kept file, or null. For Girru's own parts that use a download. */
    async file(id: string, path: string): Promise<string | null> {
      const record = await kept(find(id).id);
      if (!record || !record.files.some(entry => entry.path === path)) return null;
      const out = inside(id, 'files', path);
      return (await stat(out).catch(() => null))?.isFile() ? out : null;
    },

    /** Leftover staging folders from a crash. */
    async tidy(): Promise<void> {
      for (const name of await readdir(folder).catch(() => [] as string[])) {
        if (/^\.[a-z0-9-]+-[a-f0-9]{8}$/.test(name)) await rm(inside(name), { recursive: true, force: true });
      }
    },

    /** Wait for running downloads (tests, shutdown). */
    async settle(): Promise<void> {
      while (jobs.size) await Promise.all([...jobs.values()].map(job => job.done));
    },
  };
}

export type DownloadCentre = ReturnType<typeof createDownloadCentre>;
