/**
 * MEM-UNIFY-01 (board M38/M40): the Memory page's source tabs.
 *
 *   girru        saved in Girru: by you, an agent, a chat, a task, a pin
 *   claude-code  collected from Claude Code (its memory files, CLAUDE.md, its chats)
 *   codex        collected from Codex (AGENTS.md, its memories, its chats)
 *   antigravity  collected from Antigravity (GEMINI.md, .agents/rules, its chats)
 *   files        collected from other files on this computer (project notes)
 *
 * An imported memory carries the app it came from in its metadata
 * (`originApp`, `originFile` = the file's name). Older imports are labelled
 * once from where they came from (discovery's memory sources).
 */
import { q } from '../repositories/sql-steps.js';
import { selectedMemoryExecution } from './encryption/execution-context.js';

export const ORIGIN_TABS = ['girru', 'claude-code', 'codex', 'antigravity', 'files'] as const;
export type OriginTab = (typeof ORIGIN_TABS)[number];
const APPS = ['claude-code', 'codex', 'antigravity'] as const;
const APP_NAME: Record<(typeof APPS)[number], string> = { 'claude-code': 'Claude Code', codex: 'Codex', antigravity: 'Antigravity' };

const like = (s: string) => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
const L = "metadata LIKE ? ESCAPE '\\'";
const COLLECTED = ['"source":"import"', '"source":"memory_file"', '"source":"coding_app"'];

/** SQL condition (and its parameters) for one tab. */
export function originCondition(tab: OriginTab): { sql: string; params: string[] } {
  if (tab === 'girru') return { sql: `(metadata IS NULL OR (${COLLECTED.map(() => `metadata NOT LIKE ? ESCAPE '\\'`).join(' AND ')}))`, params: COLLECTED.map(like) };
  if (tab === 'files') {
    const apps = APPS.map((a) => `"originApp":"${a}"`);
    return { sql: `((${L} OR ${L}) AND ${apps.map(() => `metadata NOT LIKE ? ESCAPE '\\'`).join(' AND ')})`, params: [like(COLLECTED[0]), like(COLLECTED[1]), ...apps.map(like)] };
  }
  const keys = [`"originApp":"${tab}"`, `"client":"${tab}"`, `"app":"${APP_NAME[tab]}"`];
  return { sql: `(${keys.map(() => L).join(' OR ')})`, params: keys.map(like) };
}

/** The tab and file name a memory shows (from its metadata). */
export function originOf(metadata: string | null): { originApp?: OriginTab; originFile?: string } {
  if (!metadata) return { originApp: 'girru' };
  try {
    const v = JSON.parse(metadata) as Record<string, unknown>;
    const file = typeof v.originFile === 'string' && v.originFile ? { originFile: v.originFile.slice(0, 120) } : {};
    if (typeof v.originApp === 'string' && (ORIGIN_TABS as readonly string[]).includes(v.originApp)) return { originApp: v.originApp as OriginTab, ...file };
    if (v.source === 'coding_app') {
      const app = APPS.find((a) => v.client === a || v.app === APP_NAME[a]);
      return app ? { originApp: app } : {};
    }
    if (v.source === 'import' || v.source === 'memory_file') return { ...file };
    return { originApp: 'girru' };
  } catch { return {}; }
}

const lastRun = new Map<string, number>();
const EVERY_MS = 5 * 60_000;

/**
 * Labels imported memories that do not carry their app yet: 500 a batch, batch after batch for up to a few
 * seconds, so a large install has its tabs right on the first open (5,000+ memories: one or two opens).
 * Once nothing is left it looks again only every few minutes per owner. Never throws; never runs while
 * encrypted memory is selected.
 */
export async function labelOrigins(ownerId: string, now = Date.now()): Promise<number> {
  if (selectedMemoryExecution()) return 0;
  if (now - (lastRun.get(ownerId) ?? 0) < EVERY_MS) return 0;
  let n = 0;
  const until = Date.now() + BUDGET_MS;
  try {
    for (;;) {
      const rows = await q.all<{ id: string; metadata: string }>(
        `SELECT id, metadata FROM memories WHERE user_id = ? AND (${L} OR ${L}) AND metadata NOT LIKE ? ESCAPE '\\' LIMIT ${BATCH}`,
        ownerId, like(COLLECTED[0]), like(COLLECTED[1]), like('"originApp"'));
      if (rows.length) n += await labelBatch(ownerId, rows);
      // All done: rest for a while. Time used up with more left: the next open goes on.
      if (rows.length < BATCH) { lastRun.set(ownerId, now); return n; }
      if (Date.now() > until) return n;
    }
  } catch (err) {
    lastRun.set(ownerId, now);
    console.warn('[Memory] origins not labelled:', (err as Error)?.message?.slice(0, 160));
    return n;
  }
}
const BATCH = 500;
const BUDGET_MS = 4000;
async function labelBatch(ownerId: string, rows: Array<{ id: string; metadata: string }>): Promise<number> {
  const { memorySources } = await import('../discovery/service.js');
  const sources = new Map((await memorySources(ownerId, rows.map((r) => r.id))).map((s) => [s.memoryId, s]));
  let n = 0;
  for (const r of rows) {
    const s = sources.get(r.id);
    const app = s?.app && (APPS as readonly string[]).includes(s.app) ? s.app : 'files';
    const file = s?.file ? s.file.replace(/\\/g, '/').split('/').slice(-2).join('/') : undefined;
    let meta: Record<string, unknown>;
    try { meta = JSON.parse(r.metadata) as Record<string, unknown>; } catch { meta = {}; }
    // A row whose metadata cannot be read still gets its tab, so the loop never meets it again.
    meta.originApp = app; if (file) meta.originFile = file;
    await q.run('UPDATE memories SET metadata = ? WHERE id = ? AND user_id = ?', JSON.stringify(meta), r.id, ownerId);
    n++;
  }
  return n;
}
/** Test hook: forget when each owner was last labelled. */
export function resetOriginLabels(): void { lastRun.clear(); }
