// MEM-TRUST-01 (board RT1–RT2, approved 2026-11-29): where a reply's time went,
// in plain words. Pure functions over the trace's timings (memory-recall-contract
// ReplyTimings) and Health's reply speed; no text of the conversation is involved.
import type { ReplySpeed, ReplyTimings } from './memory-recall-contract.js';
import { tr } from './i18n';

/** Memory work above this is "slow" (the plan's target; D-REPLY-SPEED-BOARD 3). */
export const SLOW_MEMORY_MS = 250;

/** Seconds as people read them: 0.02 s under a second, 2.9 s above. */
export function seconds(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return '—';
  return ms < 1000 ? `${(ms / 1000).toFixed(2)} s` : `${(ms / 1000).toFixed(1)} s`;
}

const STEP_WORDS: Array<[keyof ReplyTimings['steps'] | 'before' | 'rerank', string]> = [
  ['before', 'reply.stepReadingTheChatAndHandoff'],
  ['drawers', 'reply.stepWhichMemoryPlaces'],
  ['pack', 'reply.stepRecentConversationAndSummaries'],
  ['query', 'reply.stepSearchWordsFromTheMessage'],
  ['recall', 'reply.stepFindingTheMemories'],
  ['rerank', 'reply.stepOrderingThemByMeaning'],
  ['modelSetup', 'reply.stepPreparingTheModel'],
];

/** Memory work before the model: the sum of the steps. */
export function memoryMs(t: ReplyTimings): number {
  return Object.values(t.steps).reduce<number>((n, v) => n + (typeof v === 'number' ? v : 0), 0);
}

export interface TimePart { key: 'memory' | 'start' | 'model'; label: string; ms: number }

/**
 * The parts of the bar until the first word: memory, starting the local model
 * (only when it was started for this reply), the model until its first word.
 * Null when the first word is not known.
 */
export function timeParts(t: ReplyTimings | null | undefined): TimePart[] | null {
  if (!t || t.firstVisibleMs === null) return null;
  const mem = memoryMs(t) + (t.beforeTurnMs ?? 0);
  const start = t.modelLoaded === false && t.modelLoadMs ? t.modelLoadMs : 0;
  const model = Math.max(0, t.firstVisibleMs - mem - start);
  const parts: TimePart[] = [{ key: 'memory', label: tr('reply.memory'), ms: mem }];
  if (start) parts.push({ key: 'start', label: tr('reply.startingTheLocalModel'), ms: start });
  parts.push({ key: 'model', label: tr('reply.theModelUntilItsFirst'), ms: model });
  return parts;
}

/** "Memory steps", in order, with times (the rerank as "fast order" when it fell back). */
export function memorySteps(t: ReplyTimings): Array<{ label: string; value: string }> {
  const out: Array<{ label: string; value: string }> = [];
  for (const [k, key] of STEP_WORDS) {
    const label = tr(key);
    if (k === 'before') { if (t.beforeTurnMs !== null) out.push({ label, value: `${t.beforeTurnMs} ms` }); continue; }
    if (k === 'rerank') { if (t.rerankMs !== null || t.fellBack) out.push({ label, value: t.fellBack ? tr('reply.fastOrder') : `${Math.round(t.rerankMs ?? 0)} ms` }); continue; }
    const v = t.steps[k];
    if (typeof v === 'number') out.push({ label, value: `${v} ms` });
  }
  if (t.scheduler && t.scheduler.waitedMs > 0) out.push({ label: tr('reply.backgroundWorkWaited'), value: seconds(t.scheduler.waitedMs) });
  return out;
}

/**
 * The quiet line under a reply: "First word 2.9 s", and a reason in brackets only
 * when it explains a slow reply (the model was started, or memory was slow).
 */
export function firstWordLine(t: ReplyTimings | null | undefined): { text: string; reason: string | null } | null {
  if (!t || t.firstVisibleMs === null) return null;
  const mem = memoryMs(t);
  const reason = t.modelLoaded === false ? tr('reply.theLocalModelWasStarted')
    : mem > SLOW_MEMORY_MS ? tr('reply.memoryTook', { time: seconds(mem) }) : null;
  return { text: tr('reply.firstWord', { time: seconds(t.firstVisibleMs) }), reason };
}

/** Health's "Reply speed" rows (board RT2); null until a reply has times. */
export function speedRows(s: ReplySpeed | null | undefined): Array<{ label: string; value: string }> | null {
  if (!s || !s.replies) return null;
  return [
    { label: tr('reply.memoryReadyUsualSlowest'), value: `${seconds(s.memoryMs.usual)} · ${seconds(s.memoryMs.slowest)}` },
    { label: tr('reply.firstWordUsualSlowOnes'), value: `${seconds(s.firstWordMs.usual)} · ${seconds(s.firstWordMs.slow)}` },
    { label: tr('reply.localModelStartedForA'), value: s.modelKnown ? `${s.modelStarted} of ${s.modelKnown}` : '—' },
    { label: tr('reply.backgroundWorkDuringAReply'), value: s.backgroundDuringReply ? `${s.backgroundDuringReply} ${s.backgroundDuringReply === 1 ? 'time' : 'times'}` : 'never' },
  ];
}
