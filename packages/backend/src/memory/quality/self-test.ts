/**
 * Memory plan Phase 4, step 7: the night self-test from verified memories.
 *
 * Every question an agent asked the owner because memory had no reliable answer, and that the
 * owner then answered (memory_open_questions resolved -> a verified memory), becomes a test:
 * a real question with a known right answer. Each night the self-test asks memory the same
 * question again, the way a chat does, and checks that the owner's answer is among the first
 * three recalled. A failure keeps one reason:
 *
 *   no_reliable_memory   recall found nothing it trusts
 *   not_found            the answer is not recalled at all
 *   older_memory_first   an older memory ranks above the answer
 *   other_project_first  a memory of another place ranks above it
 *   other_memory_first   something else ranks above it
 *
 * memory_self_test_runs keeps ids and results only (the open question's id, the memory id, the last
 * result, reason and rank): never the question text, which is read from memory_open_questions at run
 * time, so encryption and forgetting stay with that table. A test whose memory or open question is
 * gone (forgotten, deleted, or cleaned after QUESTION_KEEP_DAYS) is dropped. Reads and ranks only: it never changes a
 * memory. At most SELF_TEST_LIMIT tests a night, oldest run first; it stops when asked to.
 */
import { all, one, run, sql } from '../../repositories/sql-steps.js';
import { getMemoryStorage } from '../storage.js';
import type { DrawerRef } from '../drawers.js';
import { qualityRecall } from './recall.js';

export const SELF_TEST_LIMIT = 50;
/** Passing: the answer is among the first this many recalled. */
export const SELF_TEST_TOP = 3;
export type SelfTestReason = 'no_reliable_memory' | 'not_found' | 'older_memory_first' | 'other_project_first' | 'other_memory_first';
export interface SelfTestReport { tests: number; passed: number; failed: number; reasons: Partial<Record<SelfTestReason, number>> }

function* ensure() {
  // An early unreleased build kept the question text in memory_self_tests: that table is dropped, never read.
  yield* run('DROP TABLE IF EXISTS memory_self_tests');
  yield* run(`CREATE TABLE IF NOT EXISTS memory_self_test_runs (owner_id TEXT NOT NULL, id TEXT NOT NULL, memory_id TEXT NOT NULL,
    source TEXT NOT NULL, created_at TEXT NOT NULL, last_run_at TEXT, last_result TEXT, reason TEXT, rank INTEGER, PRIMARY KEY (owner_id, id))`);
}

/** New tests from the questions the owner answered since the last night. */
export async function harvestSelfTests(ownerId: string): Promise<number> {
  const answered = await sql().read(all<{ id: string; resolved_memory_id: string }>(
    `SELECT id, resolved_memory_id FROM memory_open_questions WHERE user_id = ? AND status = 'resolved' AND resolved_memory_id IS NOT NULL`, ownerId)).catch(() => []);
  if (!answered.length) return 0;
  const at = new Date().toISOString();
  return sql().tx(function* () {
    yield* ensure();
    let n = 0;
    for (const q of answered) {
      const r = yield* run(`INSERT INTO memory_self_test_runs (owner_id, id, memory_id, source, created_at) VALUES (?, ?, ?, 'answered', ?) ON CONFLICT (owner_id, id) DO NOTHING`,
        ownerId, q.id, q.resolved_memory_id, at);
      n += r.changes;
    }
    return n;
  });
}

export interface SelfTestRow { id: string; question: string; memoryId: string; lastResult: 'pass' | 'fail' | null; reason: SelfTestReason | null; rank: number | null; lastRunAt: string | null }

export async function selfTests(ownerId: string): Promise<SelfTestRow[]> {
  return sql().tx(function* () {
    yield* ensure();
    // The question text stays in memory_open_questions (its own encryption and forgetting); a test without it is gone.
    const rows = yield* all<{ id: string; question: string | null; memory_id: string; last_result: string | null; reason: string | null; rank: number | null; last_run_at: string | null }>(
      `SELECT t.id, q.question, t.memory_id, t.last_result, t.reason, t.rank, t.last_run_at FROM memory_self_test_runs t
         LEFT JOIN memory_open_questions q ON q.id = t.id AND q.user_id = t.owner_id AND q.status = 'resolved'
        WHERE t.owner_id = ? ORDER BY COALESCE(t.last_run_at, '') ASC, t.created_at ASC`, ownerId);
    return rows.map((r) => ({ id: r.id, question: r.question ?? '', memoryId: r.memory_id, lastResult: (r.last_result as 'pass' | 'fail' | null) ?? null,
      reason: (r.reason as SelfTestReason | null) ?? null, rank: r.rank === null ? null : Number(r.rank), lastRunAt: r.last_run_at }));
  });
}

const sameDrawer = (a?: DrawerRef | null, b?: DrawerRef | null) => (a?.kind ?? '') === (b?.kind ?? '') && (a?.key ?? '') === (b?.key ?? '');

type M = { id: string; drawer?: DrawerRef | null; createdAt: Date | string };
/** Pass, or the one reason a test failed (pure): its rank among the recalled memories (0 = not recalled). */
export function judge(reliable: boolean, recalled: readonly M[], answer: M): { rank: number; reason: SelfTestReason | null } {
  const rank = recalled.findIndex((x) => x.id === answer.id) + 1;
  if (!reliable) return { rank, reason: 'no_reliable_memory' };
  if (rank === 0) return { rank, reason: 'not_found' };
  if (rank <= SELF_TEST_TOP) return { rank, reason: null };
  const top = recalled[0];
  return { rank, reason: !sameDrawer(top.drawer, answer.drawer) && top.drawer?.kind === 'project' ? 'other_project_first'
    : new Date(top.createdAt).getTime() < new Date(answer.createdAt).getTime() ? 'older_memory_first' : 'other_memory_first' };
}

/** Runs the night's self-test: asks each question again and records pass or the reason it failed. */
export async function runSelfTest(ownerId: string, opts: { limit?: number; shouldStop?: () => boolean } = {}): Promise<SelfTestReport> {
  await harvestSelfTests(ownerId);
  const report: SelfTestReport = { tests: 0, passed: 0, failed: 0, reasons: {} };
  const storage = getMemoryStorage();
  for (const t of (await selfTests(ownerId)).slice(0, opts.limit ?? SELF_TEST_LIMIT)) {
    if (opts.shouldStop?.()) break;
    const m = t.question ? await storage.getOwned(ownerId, t.memoryId).catch(() => null) : null;
    if (!m || !m.drawer) { await sql().tx(function* () { yield* ensure(); yield* run('DELETE FROM memory_self_test_runs WHERE owner_id = ? AND id = ?', ownerId, t.id); }); continue; }
    // The drawers a chat about it would open: the answer's own place and the owner's.
    const drawers: DrawerRef[] = [m.drawer, ...(m.drawer.kind === 'owner' ? [] : [{ kind: 'owner' } as DrawerRef])];
    const r = await qualityRecall({ userId: ownerId, drawers, query: t.question, limit: 6, ask: false });
    const { rank, reason } = judge(r.reliable, r.items.map((x) => x.memory), m);
    report.tests++;
    if (reason) { report.failed++; report.reasons[reason] = (report.reasons[reason] ?? 0) + 1; } else report.passed++;
    const at = new Date().toISOString();
    await sql().tx(function* () {
      yield* ensure();
      yield* run('UPDATE memory_self_test_runs SET last_run_at = ?, last_result = ?, reason = ?, rank = ? WHERE owner_id = ? AND id = ?',
        at, reason ? 'fail' : 'pass', reason, rank || null, ownerId, t.id);
    });
  }
  return report;
}

/** The night report's line, in plain words (no question text). */
export function selfTestLine(r: SelfTestReport): string | null {
  if (!r.tests) return null;
  if (!r.failed) return r.tests === 1 ? 'Self-test: the answered question still finds its answer' : `Self-test: all ${r.tests} answered questions still find their answers`;
  return `Self-test: ${r.passed} of ${r.tests} answered questions still find their answers · ${r.failed} ${r.failed === 1 ? 'needs' : 'need'} a look`;
}

/** Tests: the stored row of one test. */
export async function selfTestRow(ownerId: string, id: string) {
  return sql().tx(function* () { yield* ensure(); return yield* one<{ last_result: string | null; reason: string | null; rank: number | null }>('SELECT last_result, reason, rank FROM memory_self_test_runs WHERE owner_id = ? AND id = ?', ownerId, id); });
}
