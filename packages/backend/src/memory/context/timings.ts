/**
 * MEM-TRUST-01 Phase 0: where the time of one chat reply goes.
 *
 * Measurement only — nothing here changes what a reply does. One object per
 * turn, kept on the run's context while the reply runs and stored in the
 * reply trace (trace.ts, `context.timings`):
 *
 *  - provider and model of the reply, and whether a local model was already
 *    loaded (Ollama's `load_duration` of the first model call; null when the
 *    provider does not say);
 *  - the time of each step before the model is called: request arrival to
 *    the memory work (history, handoff), readable drawers, context pack,
 *    recall query, recall, then model setup (provider, budget, prompt);
 *  - the quality re-rank time and whether it fell back to the fast ranking;
 *  - the local scheduler's background work while the reply ran;
 *  - first visible answer and completion, both from request arrival.
 *
 * All times are whole milliseconds. No text, ids or paths are kept here.
 */

import { schedulerStats } from '../../llm/local-scheduler.js';

export type TurnStep = 'drawers' | 'pack' | 'query' | 'recall' | 'modelSetup';
export const TURN_STEPS: readonly TurnStep[] = ['drawers', 'pack', 'query', 'recall', 'modelSetup'];

/** A loaded model answers its first call with a load time under this. */
export const LOADED_UNDER_MS = 500;

export interface TurnTimings {
  v: 1;
  provider: string | null;
  model: string | null;
  /** true = the local model was already in memory; false = it was loaded for this reply; null = not known. */
  modelLoaded: boolean | null;
  /** Time the model spent loading before its first call (Ollama), else null. */
  modelLoadMs: number | null;
  /** Request accepted → memory work starts (history and handoff note are read in this time). */
  beforeTurnMs: number | null;
  steps: Partial<Record<TurnStep, number>>;
  rerankMs: number | null;
  fellBack: boolean | null;
  /** Background model work while the reply ran (local scheduler, deltas over the turn). */
  scheduler: { waitedMs: number; ranDuringReply: number } | null;
  /** Request accepted → first word shown. */
  firstVisibleMs: number | null;
  /** Request accepted → reply finished. */
  completeMs: number | null;
}

const ms = (n: number) => Math.max(0, Math.round(n));

/** A running measurement of one turn. `arrivedAt` is when the request was accepted (epoch ms). */
export class TurnClock {
  readonly t: TurnTimings;
  private last: number;
  private readonly sched0 = schedulerStats();
  constructor(readonly arrivedAt: number | null, now = Date.now()) {
    this.t = { v: 1, provider: null, model: null, modelLoaded: null, modelLoadMs: null,
      beforeTurnMs: arrivedAt === null ? null : ms(now - arrivedAt), steps: {}, rerankMs: null, fellBack: null,
      scheduler: null, firstVisibleMs: null, completeMs: null };
    this.last = now;
  }
  /** Close a step: the time since the previous mark. */
  mark(step: TurnStep, now = Date.now()): void {
    this.t.steps[step] = (this.t.steps[step] ?? 0) + ms(now - this.last);
    this.last = now;
  }
  /** Restart the step timer without counting (time that belongs to no step). */
  skip(now = Date.now()): void { this.last = now; }
  rerank(r: { rerankMs: number; fellBack: boolean } | undefined): void {
    if (r) { this.t.rerankMs = Math.round(r.rerankMs * 10) / 10; this.t.fellBack = r.fellBack; }
  }
  model(provider: string, model: string): void { this.t.provider = provider.slice(0, 40); this.t.model = model.slice(0, 120); }
  /** Ollama's load_duration (nanoseconds) of the first model call of the reply. */
  modelLoad(nanoseconds: unknown): void {
    if (this.t.modelLoadMs !== null || typeof nanoseconds !== 'number' || !Number.isFinite(nanoseconds) || nanoseconds < 0) return;
    this.t.modelLoadMs = ms(nanoseconds / 1e6);
    this.t.modelLoaded = this.t.modelLoadMs < LOADED_UNDER_MS;
  }
  /** `fromTurnStart` = time from the memory work's start to the first word (the trace's ttft). */
  firstVisible(fromTurnStart: number): void {
    if (this.t.firstVisibleMs === null) this.t.firstVisibleMs = ms(fromTurnStart + (this.t.beforeTurnMs ?? 0));
  }
  complete(now = Date.now()): TurnTimings {
    if (this.arrivedAt !== null && this.t.completeMs === null) this.t.completeMs = ms(now - this.arrivedAt);
    const s = schedulerStats();
    this.t.scheduler = { waitedMs: ms(s.waitedMs - this.sched0.waitedMs), ranDuringReply: Math.max(0, s.ranDuringReply - this.sched0.ranDuringReply) };
    return this.t;
  }
}

/** A stored timings object, checked field by field (older traces have none). */
export function readTimings(x: unknown): TurnTimings | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  if (o.v !== 1) return null;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
  const str = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : null);
  const steps: Partial<Record<TurnStep, number>> = {};
  const raw = o.steps && typeof o.steps === 'object' ? (o.steps as Record<string, unknown>) : {};
  for (const k of TURN_STEPS) { const v = num(raw[k]); if (v !== null) steps[k] = v; }
  const sch = o.scheduler && typeof o.scheduler === 'object' ? (o.scheduler as Record<string, unknown>) : null;
  return {
    v: 1, provider: str(o.provider, 40), model: str(o.model, 120),
    modelLoaded: typeof o.modelLoaded === 'boolean' ? o.modelLoaded : null, modelLoadMs: num(o.modelLoadMs),
    beforeTurnMs: num(o.beforeTurnMs), steps, rerankMs: num(o.rerankMs), fellBack: typeof o.fellBack === 'boolean' ? o.fellBack : null,
    scheduler: sch && num(sch.waitedMs) !== null && num(sch.ranDuringReply) !== null ? { waitedMs: num(sch.waitedMs)!, ranDuringReply: num(sch.ranDuringReply)! } : null,
    firstVisibleMs: num(o.firstVisibleMs), completeMs: num(o.completeMs),
  };
}

/** Memory work before the model: the sum of the steps (what the 250 ms target measures). */
export function beforeModelMs(t: TurnTimings): number {
  return TURN_STEPS.reduce((n, k) => n + (t.steps[k] ?? 0), 0);
}
