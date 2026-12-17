/**
 * How well Girru reads the chats of coding apps (IMPORT-AGENTS-03), for Settings › Memory
 * health and the memory_doctor tool: one plain line, no text from any chat.
 *
 *  - Every full reading of a Claude Code or Codex chat adds what it skipped: lines that are
 *    not JSON, lines too long to read (an inline picture) and record types this reader does
 *    not know (by name only: a coding app changed how it saves chats).
 *  - Chats read by an older version of the reader can be read again, only when the owner
 *    asks (Read again). Few chats start at once; many wait for the night work.
 * Kept in the data folder (chat-reading-health.json, 0600); the numbers reset when the
 * reader's version changes.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { dataPath } from '../../config/data-root.js';
import { q } from '../../repositories/sql-steps.js';
import { LOCAL_SOURCES, SOURCE_NAMES, type LocalSource, type ReadStats } from './local-agents.js';

/** Version of the chat reader: 2 = IMPORT-AGENTS-03 (thread ids, copies skipped, queued prompts, long chats). */
export const READER_VERSION = 2;
/** More chats than this are read again in the night window, not at once. */
export const REREAD_NOW_LIMIT = 20;

type SourceHealth = { chats: number; skipped: number; unknown: Record<string, number>; at: string };
// gone: chats an older reader imported whose files are no longer on this computer (found by Read again), so they are not offered again.
type Saved = { v: 1; reader: number; sources: Partial<Record<LocalSource, SourceHealth>>; queued?: Record<string, string[]>; gone?: Record<string, string[]> };
const file = () => dataPath('chat-reading-health.json');
let tail: Promise<unknown> = Promise.resolve();

async function load(): Promise<Saved> {
  try {
    const s = JSON.parse(await fs.readFile(file(), 'utf8')) as Saved;
    if (s?.v === 1 && s.reader === READER_VERSION && s.sources && typeof s.sources === 'object') return s;
  } catch { /* none yet */ }
  return { v: 1, reader: READER_VERSION, sources: {} };
}
async function save(s: Saved) {
  await fs.mkdir(path.dirname(file()), { recursive: true });
  const temp = `${file()}.${randomUUID()}.tmp`;
  await fs.writeFile(temp, JSON.stringify(s), { mode: 0o600, flag: 'wx' });
  await fs.rename(temp, file());
}
function change(fn: (s: Saved) => void): Promise<void> {
  const next = tail.catch(() => {}).then(async () => { const s = await load(); fn(s); await save(s); });
  tail = next; return next;
}

/** Adds one reading of a chat (only counts and record type names). Never fails the import. */
export function recordReading(source: LocalSource, stats: ReadStats | undefined, now = new Date()): Promise<void> {
  if (!stats) return Promise.resolve();
  return change((s) => {
    const h = s.sources[source] ?? { chats: 0, skipped: 0, unknown: {}, at: now.toISOString() };
    h.chats++; if (stats.bad + stats.long > 0) h.skipped++;
    for (const [k, n] of Object.entries(stats.unknown)) if (Object.keys(h.unknown).length < 40 || k in h.unknown) h.unknown[k] = (h.unknown[k] ?? 0) + n;
    h.at = now.toISOString(); s.sources[source] = h;
  }).catch(() => {});
}

/** Session ids imported by an older reader (current or earlier ids; the import finds the chat by any of them). */
export async function olderReadings(userId: string): Promise<string[]> {
  const rows = await q.all<{ session_id: string }>("SELECT session_id FROM local_agent_imports WHERE user_id = ? AND source <> 'project-files' AND COALESCE(reader_version, 1) < ? ORDER BY imported_at DESC", userId, READER_VERSION).catch(() => []);
  return rows.map(r => r.session_id).filter(id => /^[0-9a-f]{32}$/.test(id));
}

/** Older readings whose chat is still on this computer as far as Girru knows (Read again found the rest gone). */
export async function readableAgain(userId: string): Promise<string[]> {
  const gone = new Set((await load()).gone?.[userId] ?? []);
  return (await olderReadings(userId)).filter(id => !gone.has(id));
}
/** Read again found no chat file for these older readings: stop offering them. */
export async function markGone(userId: string, ids: string[]): Promise<void> {
  if (!ids.length) return;
  await change((s) => { s.gone = { ...(s.gone ?? {}), [userId]: [...new Set([...(s.gone?.[userId] ?? []), ...ids])].slice(-5000) }; });
}
/** Chats waiting for the night work to be read again. */
export async function queueReread(userId: string, ids: string[]): Promise<void> { await change((s) => { s.queued = { ...(s.queued ?? {}), [userId]: [...new Set([...(s.queued?.[userId] ?? []), ...ids])] }; }); }
export async function takeQueuedReread(userId: string): Promise<string[]> {
  let ids: string[] = [];
  await change((s) => { ids = s.queued?.[userId] ?? []; if (s.queued) delete s.queued[userId]; });
  return ids;
}

export type ChatReadingRow = { id: 'coding_chats'; state: 'ok' | 'needs_you'; word: string; note: string; detail: { read: number; withSkips: number; changedFormat: string[]; canReadAgain: number; waitingForNight: number } };
/** The Memory health line: plain words, at most one thing to do. */
export async function chatReadingHealth(userId: string): Promise<ChatReadingRow> {
  const s = await load();
  const older = (await readableAgain(userId)).length;
  const waiting = s.queued?.[userId]?.length ?? 0;
  let read = 0, withSkips = 0; const changed: string[] = [];
  for (const source of LOCAL_SOURCES) {
    const h = s.sources[source]; if (!h) continue;
    read += h.chats; withSkips += h.skipped;
    if (Object.keys(h.unknown).length) changed.push(SOURCE_NAMES[source]);
  }
  const detail = { read, withSkips, changedFormat: changed, canReadAgain: older, waitingForNight: waiting };
  if (changed.length) return { id: 'coding_chats', state: 'needs_you', word: `${changed.join(' and ')} changed how it saves chats`, note: 'Girru still reads what it knows. Parts it does not know yet are left out until Girru is updated.', detail };
  if (waiting) return { id: 'coding_chats', state: 'ok', word: 'Reading again tonight', note: 'Chats you asked to read again are read in the night, while the computer rests.', detail };
  if (older) return { id: 'coding_chats', state: 'ok', word: 'A better reader is ready', note: 'Chats you imported before can be read again. Facts you forgot or changed stay as they are.', detail };
  if (withSkips) return { id: 'coding_chats', state: 'ok', word: 'Read well', note: 'A few very long parts, like pictures, were left out. Everything else was read.', detail };
  return { id: 'coding_chats', state: 'ok', word: read ? 'Read well' : 'Nothing read yet', note: read ? 'Chats from your coding apps were read completely.' : 'Import chats from your coding apps to see this.', detail };
}
