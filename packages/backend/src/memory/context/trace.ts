import {selectedEncryptedOwnerRuntime,consumeCurrentEncryptedMemoryScope} from '../encryption/consumer-host.js';
import {selectedMemoryExecution} from '../encryption/execution-context.js';
/**
 * Reply recall trace (MEM-CACHE-01, migration 111): what one chat turn put
 * into its context — the owner's pinned scope facts, memories (pinned /
 * topic / graph / meaning / keyword), the handoff note — and how the context was built (turns kept in full or
 * summarised, cache hit, size, time to first word).
 *
 * Stored per run, linked to the assistant message through
 * chat_messages.run_id. Ids, drawers and reasons only; the read joins the
 * current memory (a forgotten memory shows as forgotten, without text).
 * Turns that answer an outside sender store nothing (the caller does not
 * call saveTrace for them).
 *
 * MEM-GAPS-02: every memory a reply used is also a row of
 * memory_recall_uses (migration 121): "used in N replies" per memory
 * without reading trace JSON (older traces are indexed on first read). The
 * trace keeps the drawers the reply loaded; the read lists the owner's
 * drawers that were not loaded and why (no access, archived, not open).
 */

import path from 'node:path';
import { all, columnExists, one, run, sql, tableExists, type Step } from '../../repositories/sql-steps.js';
import { percentile } from './metrics.js';
import type { TraceItem } from './pack.js';
import { parseDrawerId, drawerId as drawerIdOf } from '../drawers.js';
import { beforeModelMs, readTimings, type TurnTimings } from './timings.js';

export interface TraceContext {
  /** Messages of the conversation sent to the model in full. */
  keptTurns: number;
  /** Older messages given as summaries. */
  summarisedTurns: number;
  /** Summary rows used (ids), oldest first. */
  summaries: Array<{ id: string; turns: number; source: 'model' | 'fallback' | 'inline' }>;
  /** Messages left out entirely (over budget even as summaries). */
  droppedTurns: number;
  fromCache: { pack: boolean; recall: boolean };
  budgetTokens: number;
  numCtx: number;
  /** Drawers the reply loaded, and open drawers the agent may not read (MEM-GAPS-02). Absent on older traces. */
  drawers?: { loaded: string[]; noAccess: string[] };
  /** MEM-TRUST-01 Phase 0: where the reply's time went (timings.ts). Absent on older traces. */
  timings?: TurnTimings | null;
}

/** Why a drawer of the owner was not loaded into a reply. */
export type NotLoadedWhy = 'no_access' | 'archived' | 'not_open';
/** At most this many not-loaded drawers are listed (`more` counts the rest). */
export const MAX_NOT_LOADED = 20;

export interface TraceRecord {
  runId: string;
  userId: string;
  sessionId: string;
  agentId: string | null;
  items: TraceItem[];
  context: TraceContext;
  packHit: boolean;
  packChars: number;
  promptTokens: number;
}

const ID = /^[A-Za-z0-9_.:-]{1,128}$/;
let ready: boolean | null = null;
async function tableReady(): Promise<boolean> {
  if (ready) return true;
  ready = await sql().read(tableExists('memory_recall_traces')).catch(() => false);
  return ready;
}
let usesReady: boolean | null = null;
/** True when migration 121 ran (memory_recall_uses + memory_recall_traces.uses_indexed). */
async function usesTableReady(): Promise<boolean> {
  if (usesReady) return true;
  usesReady = await sql().read((function* () {
    return (yield* tableExists('memory_recall_uses')) && (yield* columnExists('memory_recall_traces', 'uses_indexed'));
  })()).catch(() => false);
  return usesReady;
}
export function resetTraceForTests(): void { ready = null; usesReady = null; }

/** The memory ids of a trace's items (each once). */
const memoryIdsOf = (items: TraceItem[]): string[] => [...new Set(items.filter((i) => i.kind === 'memory' && ID.test(i.id)).map((i) => i.id))];

/** Replace the use rows of one run (inside the caller's transaction). */
function* writeUsesStep(runId: string, userId: string, agentId: string | null, items: TraceItem[], createdAt: string): Step<void> {
  yield* run('DELETE FROM memory_recall_uses WHERE run_id = ?', runId);
  for (const id of memoryIdsOf(items)) {
    yield* run('INSERT INTO memory_recall_uses (run_id, memory_id, user_id, agent_id, created_at) VALUES (?, ?, ?, ?, ?)', runId, id, userId, agentId, createdAt);
  }
  yield* run('UPDATE memory_recall_traces SET uses_indexed = 1 WHERE run_id = ? AND user_id = ?', runId, userId);
}

/** Index the use rows of this user's traces stored before migration 121 (in batches; idempotent). */
export async function indexTraceUses(userId: string, batch = 500): Promise<number> {
  if (!(await tableReady()) || !(await usesTableReady())) return 0;
  let n = 0;
  for (;;) {
    const rows = await sql().read(all<{ run_id: string; agent_id: string | null; items: string; created_at: string }>(
      'SELECT run_id, agent_id, items, created_at FROM memory_recall_traces WHERE user_id = ? AND uses_indexed = 0 ORDER BY created_at, run_id LIMIT ?', userId, batch));
    if (!rows.length) return n;
    await sql().tx(function* () {
      for (const r of rows) yield* writeUsesStep(r.run_id, userId, r.agent_id, parse<TraceItem[]>(r.items, []), r.created_at);
    });
    n += rows.length;
    if (rows.length < batch) return n;
  }
}

/** How many replies of this user used each memory (ids not used are left out). */
export async function memoryUseCounts(userId: string, memoryIds: readonly string[]): Promise<Map<string, number>> {
  const encrypted=await selectedEncryptedOwnerRuntime(userId);if(encrypted){const result=new Map<string,number>(),requested=[...new Set(memoryIds)].filter(id=>ID.test(id)).slice(0,500);for(let offset=0;offset<requested.length;offset+=200)for(const row of await encrypted.ownerTrust(requested.slice(offset,offset+200)))if(row.uses>0)result.set(row.id,row.uses);return result;}
  const ids = [...new Set(memoryIds)].filter((id) => ID.test(id)).slice(0, 500);
  if (!ids.length || !(await usesTableReady())) return new Map();
  await indexTraceUses(userId);
  const rows = await sql().read(all<{ memory_id: string; n: number }>(
    `SELECT memory_id, COUNT(*) AS n FROM memory_recall_uses WHERE user_id = ? AND memory_id IN (${ids.map(() => '?').join(', ')}) GROUP BY memory_id`, userId, ...ids));
  return new Map(rows.map((r) => [r.memory_id, Number(r.n)]));
}

export interface MemoryUsage {
  usedIn: number;
  lastUsedAt: string | null;
  /** Newest replies first: the run, its conversation and agent (no text). */
  recent: Array<{ runId: string; sessionId: string | null; agentId: string | null; at: string }>;
}

/** The replies of this user that used one memory. */
export async function memoryUsage(userId: string, memoryId: string, limit = 10): Promise<MemoryUsage> {
  const encrypted=await selectedEncryptedOwnerRuntime(userId);if(encrypted)return encrypted.ownerMemoryUsage(memoryId,Math.max(1,Math.min(50,limit)));
  if (!ID.test(memoryId) || !(await usesTableReady())) return { usedIn: 0, lastUsedAt: null, recent: [] };
  await indexTraceUses(userId);
  const n = Number((await sql().read(one<{ n: number }>('SELECT COUNT(*) AS n FROM memory_recall_uses WHERE user_id = ? AND memory_id = ?', userId, memoryId)))?.n ?? 0);
  const rows = await sql().read(all<{ run_id: string; session_id: string | null; agent_id: string | null; created_at: string }>(`
    SELECT u.run_id, t.session_id, u.agent_id, u.created_at FROM memory_recall_uses u
      LEFT JOIN memory_recall_traces t ON t.run_id = u.run_id AND t.user_id = u.user_id
     WHERE u.user_id = ? AND u.memory_id = ? ORDER BY u.created_at DESC, u.run_id DESC LIMIT ?`, userId, memoryId, Math.max(1, Math.min(50, limit))));
  return { usedIn: n, lastUsedAt: rows[0]?.created_at ?? null, recent: rows.map((r) => ({ runId: r.run_id, sessionId: r.session_id, agentId: r.agent_id, at: r.created_at })) };
}

async function saveTraceCurrent(t: TraceRecord): Promise<void> {
  // MEM-TRUST-01 Phase 0: the encrypted store accepts only its reviewed trace fields; timings stay out of it.
  const selected=selectedMemoryExecution();if(selected){await selected.trace(t?.context && 'timings' in t.context ? { ...t, context: (({ timings: _t, ...rest }) => rest)(t.context) } : t);return;}
  if (!ID.test(t.runId) || !(await tableReady())) return;
  const createdAt = new Date().toISOString();
  const uses = await usesTableReady();
  await sql().tx(function* () {
    yield* run(`
    INSERT INTO memory_recall_traces (run_id, user_id, session_id, agent_id, items, context, pack_hit, pack_chars, prompt_tokens, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (run_id) DO UPDATE SET items = excluded.items, context = excluded.context, pack_hit = excluded.pack_hit,
      pack_chars = excluded.pack_chars, prompt_tokens = excluded.prompt_tokens
    WHERE memory_recall_traces.user_id = excluded.user_id`,
    t.runId, t.userId, t.sessionId.slice(0, 200), t.agentId, JSON.stringify(t.items.slice(0, 64)), JSON.stringify(t.context),
    t.packHit ? 1 : 0, Math.round(t.packChars), Math.round(t.promptTokens), createdAt);
    // Only this user's row (another user's run id is never touched).
    if (uses && (yield* one('SELECT 1 AS x FROM memory_recall_traces WHERE run_id = ? AND user_id = ?', t.runId, t.userId))) {
      yield* writeUsesStep(t.runId, t.userId, t.agentId, t.items.slice(0, 64), createdAt);
    }
  });
}

/** Time to the first word of the reply, once per run. */
/**
 * MEM-TRUST-01 Phase 0: the reply's finished timings (first visible answer,
 * completion, scheduler) go into the trace's context. This user's row only.
 * The encrypted store keeps the timings saved with the trace (no update yet).
 */
async function setTraceTimingsCurrent(userId: string, runId: string, timings: TurnTimings): Promise<void> {
  if (selectedMemoryExecution()) return;
  if (!ID.test(runId) || !(await tableReady())) return;
  await sql().tx(function* () {
    const row = yield* one<{ context: string }>('SELECT context FROM memory_recall_traces WHERE run_id = ? AND user_id = ?', runId, userId);
    if (!row) return;
    const context = parse<Record<string, unknown>>(row.context, {});
    yield* run('UPDATE memory_recall_traces SET context = ? WHERE run_id = ? AND user_id = ?', JSON.stringify({ ...context, timings }), runId, userId);
  });
}

async function setTraceTtftCurrent(runId: string, ms: number): Promise<void> {
  const selected=selectedMemoryExecution();if(selected){await selected.traceTiming(runId,ms);return;}
  if (!ID.test(runId) || !(await tableReady())) return;
  await sql().read(run('UPDATE memory_recall_traces SET ttft_ms = ? WHERE run_id = ? AND ttft_ms IS NULL', Math.max(0, Math.round(ms)), runId));
}

interface TraceRow {
  run_id: string; user_id: string; session_id: string; agent_id: string | null; items: string; context: string;
  pack_hit: number; pack_chars: number; prompt_tokens: number; ttft_ms: number | null; created_at: string;
}

export interface TraceView {
  runId: string;
  messageId: string | null;
  sessionId: string;
  agentId: string | null;
  createdAt: string;
  items: Array<TraceItem & {
    /** active = as used; changed = edited since; moved = now in another drawer; deleted; forgotten (no text). */
    state: 'active' | 'changed' | 'moved' | 'deleted' | 'forgotten';
    type?: string;
    /** Current text, one line, at most 300 characters (memories still present). */
    preview?: string;
    /** Current drawer when it moved. */
    nowIn?: string;
  }>;
  context: TraceContext & { packChars: number; promptTokens: number; ttftMs: number | null };
  /**
   * The owner's drawers this reply did not load and why (MEM-GAPS-02):
   * open but not readable by the agent, an archived project, or not open in
   * this conversation. Null for traces stored before it was recorded.
   */
  notLoaded: { drawers: Array<{ drawer: string; why: NotLoadedWhy }>; more: number } | null;
}

/** Drawers of the owner that hold memories or are archived projects, minus the loaded ones. */
async function notLoadedOf(userId: string, d: NonNullable<TraceContext['drawers']>): Promise<NonNullable<TraceView['notLoaded']>> {
  const loaded = new Set(d.loaded);
  const out: Array<{ drawer: string; why: NotLoadedWhy }> = [];
  const seen = new Set<string>();
  const push = (drawer: string, why: NotLoadedWhy) => { if (!loaded.has(drawer) && !seen.has(drawer)) { seen.add(drawer); out.push({ drawer, why }); } };
  for (const x of d.noAccess) push(x, 'no_access');
  const archived = await sql().read(all<{ slug: string }>('SELECT slug FROM memory_project_scopes WHERE owner_id = ? AND archived_at IS NOT NULL ORDER BY slug LIMIT 500', userId)).catch(() => []);
  for (const a of archived) push(`project:${a.slug}`, 'archived');
  const rows = await sql().read(all<{ kind: string | null; key: string | null }>(
    'SELECT DISTINCT drawer_kind AS kind, drawer_key AS key FROM memories WHERE user_id = ? ORDER BY drawer_kind, drawer_key LIMIT 1000', userId)).catch(() => []);
  for (const r of rows) {
    let id: string;
    try { id = drawerIdOf(parseDrawerId(r.key ? `${r.kind}:${r.key}` : (r.kind || 'owner'))); } catch { continue; }
    push(id, 'not_open');
  }
  return { drawers: out.slice(0, MAX_NOT_LOADED), more: Math.max(0, out.length - MAX_NOT_LOADED) };
}

const parse = <T>(s: string, fallback: T): T => { try { return JSON.parse(s) as T; } catch { return fallback; } };
const oneLine = (s: string, n: number) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

async function view(row: TraceRow): Promise<TraceView> {
  const items = parse<TraceItem[]>(row.items, []);
  const memIds = items.filter((i) => i.kind === 'memory').map((i) => i.id);
  const mems = memIds.length ? await sql().read(all<{ id: string; type: string; content: string; drawer_kind: string | null; drawer_key: string | null; status: string | null; created_at: string }>(
    `SELECT id, type, content, drawer_kind, drawer_key, status, created_at FROM memories WHERE user_id = ? AND id IN (${memIds.map(() => '?').join(', ')})`,
    row.user_id, ...memIds)) : [];
  const byId = new Map(mems.map((m) => [m.id, m]));
  const forgotten = memIds.length ? new Set((await sql().read(all<{ memory_id: string }>(
    `SELECT memory_id FROM memory_versions WHERE user_id = ? AND change = 'forget' AND memory_id IN (${memIds.map(() => '?').join(', ')})`,
    row.user_id, ...memIds)).catch(() => [])).map((r) => r.memory_id)) : new Set<string>();
  const changedSince = memIds.length ? new Set((await sql().read(all<{ memory_id: string }>(
    `SELECT DISTINCT memory_id FROM memory_versions WHERE user_id = ? AND change = 'update' AND created_at > ? AND memory_id IN (${memIds.map(() => '?').join(', ')})`,
    row.user_id, row.created_at, ...memIds)).catch(() => [])).map((r) => r.memory_id)) : new Set<string>();
  const handoffIds = items.filter((i) => i.kind === 'handoff').map((i) => i.id);
  const handoffs = handoffIds.length ? new Set((await sql().read(all<{ id: string }>(
    `SELECT id FROM agent_handoffs WHERE owner_id = ? AND id IN (${handoffIds.map(() => '?').join(', ')})`, row.user_id, ...handoffIds)).catch(() => [])).map((r) => r.id)) : new Set<string>();
  const factIds = items.filter((i) => i.kind === 'fact').map((i) => i.id);
  const facts = factIds.length ? new Map((await sql().read(all<{ id: string; text: string; updated_at: string }>(
    `SELECT id, text, updated_at FROM memory_pinned_facts WHERE owner_id = ? AND id IN (${factIds.map(() => '?').join(', ')})`, row.user_id, ...factIds)).catch(() => []))
    .map((f) => [f.id, f])) : new Map<string, { id: string; text: string; updated_at: string }>();
  // KNOW-INDEX-01: a document chunk of this owner; gone when its file changed or was removed since.
  const docIds = items.filter((i) => i.kind === 'document' && ID.test(i.id)).map((i) => i.id);
  const chunks = docIds.length ? new Map((await sql().read(all<{ id: string; content: string; root: string; rel_path: string }>(
    `SELECT c.id, c.content, f.root, f.rel_path FROM doc_index_chunks c JOIN doc_index_files f ON f.id = c.file_id
      WHERE c.owner_id = ? AND c.id IN (${docIds.map(() => '?').join(', ')})`, row.user_id, ...docIds)).catch(() => []))
    .map((c) => [c.id, c])) : new Map<string, { id: string; content: string; root: string; rel_path: string }>();
  const out: TraceView['items'] = items.map((i) => {
    if (i.kind === 'document') {
      const c = chunks.get(i.id);
      // The file on this computer (the owner's own folder), so the chat can open it or show it in Finder.
      return c ? { ...i, preview: oneLine(c.content, 300), state: 'active', ...(i.cite ? { cite: { ...i.cite, path: path.join(c.root, c.rel_path) } } : {}) } : { ...i, state: 'changed' };
    }
    if (i.kind === 'fact') {
      const f = facts.get(i.id);
      if (!f) return { ...i, state: 'deleted' };
      return { ...i, preview: oneLine(f.text, 300), state: f.updated_at > row.created_at ? 'changed' : 'active' };
    }
    if (i.kind === 'handoff') return { ...i, state: handoffs.has(i.id) ? 'active' : 'deleted' };
    const m = byId.get(i.id);
    if (!m) return { ...i, state: forgotten.has(i.id) ? 'forgotten' : 'deleted' };
    let now: string | null = null;
    try { now = drawerIdOf(parseDrawerId(m.drawer_key ? `${m.drawer_kind}:${m.drawer_key}` : (m.drawer_kind ?? 'owner'))); } catch { now = null; }
    const moved = !!(i.drawer && now && now !== i.drawer);
    return {
      ...i, type: m.type, preview: oneLine(m.content, 300),
      state: moved ? 'moved' : changedSince.has(i.id) ? 'changed' : 'active',
      ...(moved ? { nowIn: now! } : {}),
    };
  });
  const message = await sql().read(one<{ id: string }>("SELECT id FROM chat_messages WHERE run_id = ? AND role = 'assistant'", row.run_id)).catch(() => undefined);
  const context = parse<TraceContext>(row.context, {} as TraceContext);
  context.timings = readTimings(context.timings);
  const drawers = context.drawers && Array.isArray(context.drawers.loaded) && Array.isArray(context.drawers.noAccess) ? context.drawers : null;
  return {
    runId: row.run_id, messageId: message?.id ?? null, sessionId: row.session_id, agentId: row.agent_id, createdAt: row.created_at,
    items: out,
    context: { ...context, packChars: row.pack_chars, promptTokens: row.prompt_tokens, ttftMs: row.ttft_ms },
    notLoaded: drawers ? await notLoadedOf(row.user_id, drawers) : null,
  };
}

/** The trace of one run of this user, or undefined. */
export async function traceForRun(userId: string, runId: string): Promise<TraceView | undefined> {
  const encrypted=await selectedEncryptedOwnerRuntime(userId);if(encrypted)return encrypted.ownerTrace(runId);
  if (!ID.test(runId) || !(await tableReady())) return undefined;
  const row = await sql().read(one<TraceRow>('SELECT * FROM memory_recall_traces WHERE run_id = ? AND user_id = ?', runId, userId));
  return row ? view(row) : undefined;
}

/** The trace of one assistant message of this user's own conversation, or undefined. */
export async function traceForMessage(userId: string, messageId: string): Promise<TraceView | undefined> {
  const encrypted=await selectedEncryptedOwnerRuntime(userId);if(encrypted)return encrypted.ownerMessageTrace(messageId);
  if (!ID.test(messageId) || !(await tableReady())) return undefined;
  const msg = await sql().read(one<{ run_id: string | null }>(`
    SELECT m.run_id FROM chat_messages m JOIN chat_sessions s ON s.id = m.session_id
     WHERE m.id = ? AND m.role = 'assistant' AND s.user_id = ?`, messageId, userId));
  return msg?.run_id ? traceForRun(userId, msg.run_id) : undefined;
}

/** Numbers over the user's last `limit` stored turns. */
export async function traceMetrics(userId: string, limit = 200) {
  const encrypted=await selectedEncryptedOwnerRuntime(userId);if(encrypted)return encrypted.ownerTraceMetrics(limit);
  if (!(await tableReady())) return { turns: 0, packHitRate: null, avgPackChars: null, avgPromptTokens: null, ttftMs: { p50: null, p90: null } };
  const rows = await sql().read(all<{ pack_hit: number; pack_chars: number; prompt_tokens: number; ttft_ms: number | null }>(
    'SELECT pack_hit, pack_chars, prompt_tokens, ttft_ms FROM memory_recall_traces WHERE user_id = ? ORDER BY created_at DESC, run_id DESC LIMIT ?', userId, limit));
  const n = rows.length;
  const avg = (f: (r: (typeof rows)[number]) => number) => (n ? Math.round(rows.reduce((a, r) => a + f(r), 0) / n) : null);
  const ttft = rows.map((r) => r.ttft_ms).filter((v): v is number => typeof v === 'number');
  return {
    turns: n,
    packHitRate: n ? rows.filter((r) => r.pack_hit).length / n : null,
    avgPackChars: avg((r) => r.pack_chars),
    avgPromptTokens: avg((r) => r.prompt_tokens),
    ttftMs: { p50: percentile(ttft, 50), p90: percentile(ttft, 90) },
  };
}

/** Memory work above this on most replies turns Health's speed line amber (MEMORY_PLAN target; D-REPLY-SPEED-BOARD 3). */
export const SLOW_MEMORY_MS = 250;
export interface ReplySpeed {
  /** Replies of the window that carry timings (older traces have none). */
  replies: number;
  /** Memory work before the model: the middle value and the slowest. */
  memoryMs: { usual: number | null; slowest: number | null };
  /** Request accepted → first word: the middle value and the one 9 in 10 were faster than. */
  firstWordMs: { usual: number | null; slow: number | null };
  /** Replies for which the local model was started (not in memory yet), of those that say. */
  modelStarted: number;
  modelKnown: number;
  /** Background jobs that ran while a reply was written (should stay 0). */
  backgroundDuringReply: number;
  /** Memory work was over SLOW_MEMORY_MS on most of these replies. */
  slow: boolean;
}

/**
 * MEM-TRUST-01 (board RT2): times only over the owner's last `limit` replies
 * with timings, for Health and memory_doctor. No text, no ids. Null while
 * encrypted memory is selected (its traces keep no timings).
 */
export async function replySpeed(userId: string, limit = 50): Promise<ReplySpeed | null> {
  if (selectedMemoryExecution() || (await selectedEncryptedOwnerRuntime(userId))) return null;
  if (!(await tableReady())) return null;
  const rows = await sql().read(all<{ context: string | null }>(
    'SELECT context FROM memory_recall_traces WHERE user_id = ? ORDER BY created_at DESC, run_id DESC LIMIT ?', userId, Math.max(limit * 4, limit)));
  const list: TurnTimings[] = [];
  for (const r of rows) {
    let t: TurnTimings | null = null;
    try { t = readTimings(r.context ? JSON.parse(r.context)?.timings : null); } catch { t = null; }
    if (t) list.push(t);
    if (list.length >= limit) break;
  }
  const mem = list.map(beforeModelMs);
  const first = list.map((t) => t.firstVisibleMs).filter((v): v is number => typeof v === 'number');
  const known = list.filter((t) => t.modelLoaded !== null);
  const slowCount = mem.filter((v) => v > SLOW_MEMORY_MS).length;
  return {
    replies: list.length,
    memoryMs: { usual: mem.length ? percentile(mem, 50) : null, slowest: mem.length ? Math.max(...mem) : null },
    firstWordMs: { usual: first.length ? percentile(first, 50) : null, slow: first.length ? percentile(first, 90) : null },
    modelStarted: known.filter((t) => t.modelLoaded === false).length,
    modelKnown: known.length,
    backgroundDuringReply: list.reduce((n, t) => n + (t.scheduler?.ranDuringReply ?? 0), 0),
    slow: list.length > 0 && slowCount * 2 > list.length,
  };
}

/** The four lines of Health's "Reply speed" in plain words (memory_doctor prints the same). */
export function replySpeedText(s: ReplySpeed | null): string {
  if (!s || !s.replies) return 'Reply speed: no reply has times yet.';
  const sec = (ms: number | null) => (ms === null ? '—' : ms < 1000 ? `${(ms / 1000).toFixed(2)} s` : `${(ms / 1000).toFixed(1)} s`);
  return [
    `Reply speed, last ${s.replies} replies:`,
    `- Memory ready: usually ${sec(s.memoryMs.usual)}, slowest ${sec(s.memoryMs.slowest)}${s.slow ? ` (over ${SLOW_MEMORY_MS / 1000} s on most replies)` : ''}`,
    `- First word: usually ${sec(s.firstWordMs.usual)}, slow ones ${sec(s.firstWordMs.slow)}`,
    `- Local model started for a reply: ${s.modelKnown ? `${s.modelStarted} of ${s.modelKnown}` : 'not known'}`,
    `- Background work during a reply: ${s.backgroundDuringReply ? `${s.backgroundDuringReply} time(s)` : 'never'}`,
  ].join('\n');
}

/** Remove the traces of a conversation (it was deleted). */
export async function deleteSessionTraces(sessionId: string): Promise<void> {
  if (!(await tableReady())) return;
  if (await usesTableReady()) await sql().read(run('DELETE FROM memory_recall_uses WHERE run_id IN (SELECT run_id FROM memory_recall_traces WHERE session_id = ?)', sessionId));
  await sql().read(run('DELETE FROM memory_recall_traces WHERE session_id = ?', sessionId));
}

export function saveTrace(...args:Parameters<typeof saveTraceCurrent>):ReturnType<typeof saveTraceCurrent>{return consumeCurrentEncryptedMemoryScope(()=>saveTraceCurrent(...args));}
export function setTraceTtft(...args:Parameters<typeof setTraceTtftCurrent>):ReturnType<typeof setTraceTtftCurrent>{return consumeCurrentEncryptedMemoryScope(()=>setTraceTtftCurrent(...args));}
export function setTraceTimings(...args:Parameters<typeof setTraceTimingsCurrent>):ReturnType<typeof setTraceTimingsCurrent>{return consumeCurrentEncryptedMemoryScope(()=>setTraceTimingsCurrent(...args));}
