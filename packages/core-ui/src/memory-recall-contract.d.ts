export const MAX_CORRECTION: number;
export type RecallReason = 'pinned' | 'topic' | 'graph' | 'meaning' | 'keyword' | 'handoff' | 'document';
export const RECALL_REASONS: readonly RecallReason[];
export type RecallState = 'active' | 'changed' | 'moved' | 'deleted' | 'forgotten';
export const RECALL_STATES: readonly RecallState[];
export type SummarySource = 'model' | 'fallback' | 'inline';
export const SUMMARY_SOURCES: readonly SummarySource[];
export type NotLoadedWhy = 'no_access' | 'archived' | 'not_open';
export const NOT_LOADED_WHY: readonly NotLoadedWhy[];
export const CACHE_METRICS_PATH: string;
export type RecallItem = {
  /** fact = an owner-pinned scope fact; its drawer is 'company', 'department:<id>' or 'project:<slug>'. */
  kind: 'memory' | 'handoff' | 'fact' | 'document'; id: string; drawer: string | null; why: RecallReason; state: RecallState;
  score?: number; type?: string; preview?: string; nowIn?: string;
  /** KNOW-INDEX-01: a document line's file (relative to its folder), PDF page or Markdown heading. */
  cite?: { file: string; page: number | null; heading: string | null; path?: string };
};
export type RecallTrace = {
  runId: string; messageId: string | null; agentId: string | null; createdAt: string; items: RecallItem[];
  context: {
    keptTurns: number; summarisedTurns: number; droppedTurns: number;
    summaries: Array<{ id: string; turns: number; source: SummarySource }>;
    fromCache: { pack: boolean; recall: boolean };
    budgetTokens: number; numCtx: number; packChars: number; promptTokens: number; ttftMs: number | null;
    /** MEM-TRUST-01 Phase 0: where the reply's time went (absent on older traces). */
    timings?: ReplyTimings;
    /** Drawers the reply loaded; open drawers this agent may not read. Absent on older traces. */
    drawers?: { loaded: string[]; noAccess: string[] };
  };
  /** The owner's drawers the reply did not load and why (at most 20 named, `more` counts the rest); null on older traces. */
  notLoaded: { drawers: Array<{ drawer: string; why: NotLoadedWhy }>; more: number } | null;
};
export type CacheCounter = { hits: number; misses: number; hitRate: number | null };
export type CacheMetrics = {
  process: {
    since: string;
    caches: { pack: CacheCounter; recall: CacheCounter; embedding: CacheCounter };
    packChars: { last: number | null; avg: number | null; samples: number };
    ttftMs: { last: number | null; p50: number | null; p90: number | null; samples: number };
  };
  recent: { turns: number; packHitRate: number | null; avgPackChars: number | null; avgPromptTokens: number | null; ttftMs: { p50: number | null; p90: number | null } };
  budget: { numCtx: number; promptTokens: number; summaryTokens: number; keepAlive: string };
  /** MEM-TRUST-01 (board RT2): reply speed over the last 50 replies with times; null when none. */
  speed: ReplySpeed | null;
};
export type ReplySpeed = {
  replies: number;
  memoryMs: { usual: number | null; slowest: number | null };
  firstWordMs: { usual: number | null; slow: number | null };
  modelStarted: number; modelKnown: number;
  backgroundDuringReply: number;
  /** Memory work was over 0.25 s on most of these replies. */
  slow: boolean;
};
export type TurnSummary = { id: string; level: number; firstTurn: number; lastTurn: number; turns: number; text: string; source: SummarySource; createdAt: string };
export function recallMessagePath(id: string): string;
export function recallRunPath(id: string): string;
export function recallCorrectPath(id: string): string;
export function recallForgetPath(id: string): string;
export function conversationSummariesPath(id: string): string;
export function memoryMovePath(id: string): string;
export function memoryRecallPath(path: string): { route: 'metrics' | 'message' | 'correct' | 'forget' | 'run' | 'summaries' | 'move'; id?: string } | null;
export function memoryRecallRoute(path: string): boolean;
export function allowedMemoryRecall(method: string, path: string, body?: unknown): boolean;
export function memoryRecallResponse(path: string, status: number, body: unknown): unknown;

/** MEM-TRUST-01 Phase 0: one reply's timings, in milliseconds (memory/context/timings.ts). */
export interface ReplyTimings {
  v: 1;
  provider: string | null; model: string | null;
  /** true = the local model was already loaded; false = loaded for this reply; null = not known. */
  modelLoaded: boolean | null; modelLoadMs: number | null;
  /** Request accepted → memory work starts. */
  beforeTurnMs: number | null;
  steps: Partial<Record<'drawers' | 'pack' | 'query' | 'recall' | 'modelSetup', number>>;
  rerankMs: number | null; fellBack: boolean | null;
  scheduler: { waitedMs: number; ranDuringReply: number } | null;
  /** Request accepted → first word shown / reply finished. */
  firstVisibleMs: number | null; completeMs: number | null;
}
