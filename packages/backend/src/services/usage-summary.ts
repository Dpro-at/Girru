/**
 * Settings > Models and replies > Usage: the tokens of this person's chat replies, by model and by project.
 * Read only, from the saved replies. "Counted" only when the app reported every reply of the row itself.
 */
import { q } from '../repositories/sql-steps.js';

export const USAGE_DAYS = [1, 7, 30, 90] as const;
export interface UsageRow { tokensIn: number; tokensOut: number; /** Reused from the provider's cache, kept apart; null when never reported. */ tokensCached: number | null; replies: number; exactReplies: number }
export interface UsageSummary { days: number; models: (UsageRow & { model: string })[]; projects: (UsageRow & { id: string | null; name: string | null })[] }

type Sums = { tokens_in: unknown; tokens_out: unknown; cached: unknown; replies: unknown; exact: unknown };
const SUMS = 'SUM(m.tokens_in) AS tokens_in, SUM(m.tokens_out) AS tokens_out, SUM(m.tokens_cached) AS cached, COUNT(*) AS replies, SUM(m.tokens_exact) AS exact';
const FROM = "FROM chat_messages m JOIN chat_sessions s ON s.id = m.session_id WHERE s.user_id = ? AND m.role = 'assistant' AND m.model IS NOT NULL AND (m.tokens_in IS NOT NULL OR m.tokens_out IS NOT NULL) AND m.created_at >= ?";
const row = (r: Sums): UsageRow => ({ tokensIn: Number(r.tokens_in ?? 0), tokensOut: Number(r.tokens_out ?? 0), tokensCached: r.cached === null ? null : Number(r.cached), replies: Number(r.replies), exactReplies: Number(r.exact ?? 0) });
const total = (r: UsageRow) => r.tokensIn + r.tokensOut;

export async function usageSummary(userId: string, days: number, now = Date.now()): Promise<UsageSummary> {
  // created_at is UTC text, 'YYYY-MM-DD HH:MM:SS'.
  const since = new Date(now - days * 86_400_000).toISOString().slice(0, 19).replace('T', ' ');
  const models = await q.all<Sums & { model: string }>(`SELECT m.model AS model, ${SUMS} ${FROM} GROUP BY m.model`, userId, since);
  const projects = await q.all<Sums & { id: string | null; name: string | null }>(
    `SELECT u.project_id AS id, p.name AS name, u.tokens_in, u.tokens_out, u.cached, u.replies, u.exact FROM (SELECT s.project_id AS project_id, ${SUMS} ${FROM} GROUP BY s.project_id) u LEFT JOIN chat_projects p ON p.id = u.project_id`, userId, since);
  return {
    days,
    models: models.map((r) => ({ model: r.model, ...row(r) })).sort((a, b) => total(b) - total(a)),
    projects: projects.map((r) => ({ id: r.id, name: r.name, ...row(r) })).sort((a, b) => total(b) - total(a)).slice(0, 100),
  };
}
