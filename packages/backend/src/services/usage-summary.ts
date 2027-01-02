/**
 * Settings > Models and replies > Usage: the tokens of this person's chat replies, by model and by project.
 * Read only, from the saved replies. "Counted" only when the app reported every reply of the row itself.
 * Both lists come from one read, so they always add up to the same totals; nothing is dropped from a long list.
 */
import { q } from '../repositories/sql-steps.js';

export const USAGE_DAYS = [1, 7, 30, 90] as const;
/** Rows per list; the smallest ones beyond it are added up in one last row (`others`: how many). */
export const USAGE_ROWS = 100;
export interface UsageRow { tokensIn: number; tokensOut: number; /** Reused from the provider's cache, kept apart; null when never reported. */ tokensCached: number | null; replies: number; exactReplies: number; others?: number }
export type ModelUsage = UsageRow & { model: string };
export type ProjectUsage = UsageRow & { id: string | null; name: string | null };
export interface UsageSummary { days: number; models: ModelUsage[]; projects: ProjectUsage[] }
/** What the database adds up: one row per project and saved model. */
export type UsageSums = { project_id: string | null; project: string | null; model: string; tokens_in: unknown; tokens_out: unknown; cached: unknown; replies: unknown; exact: unknown };

/** A coding app's model without the earlier session it continued: `subscription:codex:<32 hex>/gpt` is `subscription:codex/gpt`. */
export const plainModel = (model: string) => model.replace(/^(subscription:[a-z]+):[0-9a-f]{32}(?=\/|$)/, '$1');
const total = (r: UsageRow) => r.tokensIn + r.tokensOut;
const empty = (): UsageRow => ({ tokensIn: 0, tokensOut: 0, tokensCached: null, replies: 0, exactReplies: 0 });
function add(to: UsageRow, r: UsageRow): void {
  to.tokensIn += r.tokensIn; to.tokensOut += r.tokensOut; to.replies += r.replies; to.exactReplies += r.exactReplies;
  if (r.tokensCached !== null) to.tokensCached = (to.tokensCached ?? 0) + r.tokensCached;
}
function largest<T extends UsageRow>(rows: T[], rest: () => T): T[] {
  rows.sort((a, b) => total(b) - total(a));
  if (rows.length <= USAGE_ROWS) return rows;
  const tail = rows.splice(USAGE_ROWS - 1), last = rest();
  for (const r of tail) add(last, r);
  last.others = tail.length;
  return [...rows, last];
}

export function summarizeUsage(sums: readonly UsageSums[], days: number): UsageSummary {
  const models = new Map<string, ModelUsage>(), projects = new Map<string | null, ProjectUsage>();
  for (const s of sums) {
    const r: UsageRow = { tokensIn: Number(s.tokens_in ?? 0), tokensOut: Number(s.tokens_out ?? 0), tokensCached: s.cached === null ? null : Number(s.cached), replies: Number(s.replies), exactReplies: Number(s.exact ?? 0) };
    const model = plainModel(s.model);
    if (!models.has(model)) models.set(model, { model, ...empty() });
    if (!projects.has(s.project_id)) projects.set(s.project_id, { id: s.project_id, name: s.project, ...empty() });
    add(models.get(model)!, r); add(projects.get(s.project_id)!, r);
  }
  return { days, models: largest([...models.values()], () => ({ model: '', ...empty() })), projects: largest([...projects.values()], () => ({ id: '', name: null, ...empty() })) };
}

export async function usageSummary(userId: string, days: number, now = Date.now()): Promise<UsageSummary> {
  // created_at is UTC text, 'YYYY-MM-DD HH:MM:SS'. A project's name is read only when the project is this person's own.
  const since = new Date(now - days * 86_400_000).toISOString().slice(0, 19).replace('T', ' ');
  return summarizeUsage(await q.all<UsageSums>(
    `SELECT u.project_id, p.name AS project, u.model, u.tokens_in, u.tokens_out, u.cached, u.replies, u.exact FROM (
       SELECT s.project_id AS project_id, m.model AS model, SUM(m.tokens_in) AS tokens_in, SUM(m.tokens_out) AS tokens_out, SUM(m.tokens_cached) AS cached, COUNT(*) AS replies, SUM(m.tokens_exact) AS exact
       FROM chat_messages m JOIN chat_sessions s ON s.id = m.session_id
       WHERE s.user_id = ? AND m.role = 'assistant' AND m.model IS NOT NULL AND (m.tokens_in IS NOT NULL OR m.tokens_out IS NOT NULL) AND m.created_at >= ?
       GROUP BY s.project_id, m.model) u
     LEFT JOIN chat_projects p ON p.id = u.project_id AND p.user_id = ?`, userId, since, userId), days);
}
