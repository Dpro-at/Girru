/**
 * What a coding app reports about one call besides its answer: the tokens it counted, and why it ended.
 * Only numbers and fixed words leave this file. The app's own text (stderr, messages) is never kept, logged or shown.
 */
import type { CodingAppKind } from '../llm/provider-registry.js';

/** tokensIn: new input (cache writes included). tokensCached: input read from the provider's cache, kept apart. */
export interface SubscriptionUsage { tokensIn: number; tokensCached: number; tokensOut: number }

const count = (value: unknown): number | null => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 1e12 ? value as number : null;

/** Antigravity's count in a result: cached input stands beside input_tokens, and output_tokens holds the thinking too. */
export function geminiUsage(usage: any): SubscriptionUsage | null {
  const tokensIn = count(usage?.input_tokens), tokensCached = count(usage?.cache_read_tokens), tokensOut = count(usage?.output_tokens);
  return tokensIn === null || tokensCached === null || tokensOut === null ? null : { tokensIn, tokensCached, tokensOut };
}

/** The tokens the app itself counted, or null when it did not say (never a guess). */
export function subscriptionUsage(kind: CodingAppKind, stdout: string): SubscriptionUsage | null {
  const rows: any[] = [];
  for (const line of stdout.split('\n')) {
    if (!line.trim()) continue;
    try { rows.push(JSON.parse(line)); } catch { /* a cut or foreign line says nothing */ }
  }
  if (kind === 'gemini') { const results = rows.filter((r) => r?.event === 'result'); return results.length === 1 ? geminiUsage(results[0].result?.usage) : null; }
  // One call ends once: with two final reports it is not clear which one counts.
  const ends = rows.filter((r) => r?.type === (kind === 'claude' ? 'result' : 'turn.completed'));
  const usage = ends.length === 1 ? ends[0].usage : undefined;
  const input = count(usage?.input_tokens), out = count(usage?.output_tokens);
  const cached = count(kind === 'claude' ? usage?.cache_read_input_tokens : usage?.cached_input_tokens);
  const written = kind === 'claude' ? count(usage?.cache_creation_input_tokens) : 0;
  // A part that is missing or makes no sense is not a zero: the whole report is left out, and the reply stays an estimate.
  if (input === null || out === null || cached === null || written === null) return null;
  if (kind === 'claude') return { tokensIn: input + written, tokensCached: cached, tokensOut: out };
  // Codex counts the cached part inside its input.
  return cached > input ? null : { tokensIn: input - cached, tokensCached: cached, tokensOut: out };
}

export interface ReplyUsage { tokensIn: number; tokensOut?: number; tokensCached?: number; exact: boolean }

/**
 * Adds up the calls of one reply. Exact only while every call reported its own numbers; otherwise it is an
 * estimate, never below what was already counted.
 */
export function usageCounter(estimatedIn: number) {
  let calls = 0, reported = 0;
  const sum: SubscriptionUsage = { tokensIn: 0, tokensCached: 0, tokensOut: 0 };
  return {
    started() { calls++; },
    add(u: SubscriptionUsage) { reported++; sum.tokensIn += u.tokensIn; sum.tokensCached += u.tokensCached; sum.tokensOut += u.tokensOut; },
    total(): ReplyUsage {
      if (!reported) return { tokensIn: estimatedIn, exact: false };
      if (reported === calls) return { ...sum, exact: true };
      return { tokensIn: Math.max(estimatedIn, sum.tokensIn), tokensOut: sum.tokensOut, tokensCached: sum.tokensCached, exact: false };
    },
  };
}

/** How much of the end of stderr is looked at (never stored). */
export const STDERR_TAIL_BYTES = 8192;
const HINTS: readonly (readonly [string, RegExp])[] = [
  ['not_signed_in', /not (logged|signed) in|please (log|sign) ?in|run .{0,30}\blogin\b|\b401\b|unauthori[sz]ed|(token|session|credentials?) (has |have )?expired/i],
  ['usage_limit', /usage limit|limit reached|rate.?limit|quota|\b429\b/i],
  ['bad_option', /unknown (option|argument|flag)|unexpected argument|unrecognized (option|argument)|invalid value .{0,60} for/i],
  ['model', /model .{0,60}(not (found|supported|available)|does not exist)|unknown model/i],
  ['network', /ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|network (error|is unreachable)|could not resolve|connection (refused|reset|failed)/i],
  ['permission', /EACCES|EPERM|permission denied|operation not permitted/i],
  ['disk_full', /ENOSPC|no space left/i],
  ['memory', /out of memory|heap limit/i],
];
/** One fixed word for why the app ended, from the end of its stderr; a hint for the log, not a proven cause. */
export function failureHint(stderr: string): string {
  if (!stderr.trim()) return 'silent';
  return HINTS.find(([, pattern]) => pattern.test(stderr))?.[0] ?? 'unknown';
}

const WORDS = new Set([...HINTS.map(([word]) => word), 'silent', 'unknown', 'output_too_large', 'unreadable_answer', 'empty_answer']);
/** An error with its usual short code, plus the hint for the log. */
export function subscriptionError(code: string, hint?: string): Error {
  return hint && WORDS.has(hint) ? Object.assign(Error(code), { hint }) : Error(code);
}
/** The hint of an error, only when it is one of the fixed words. */
export function errorHint(error: unknown): string | undefined {
  const hint = (error as { hint?: unknown } | null)?.hint;
  return typeof hint === 'string' && WORDS.has(hint) ? hint : undefined;
}
