// CHAT-REBUILD-01: the chat transcript model. Pure functions only: a saved
// message or a live run's events become a Turn; tool calls become one short
// human line ("Ran npm test", "Read config.ts"); a finished turn splits into
// its work (reasoning, tools, interim notes) and its final answer.
import type { ProviderCode } from './providers-contract.js';
import type { LivePlanStep, LiveStep, RunEvent, WireMessage, WirePart } from './conversation-contract.js';
import { tr } from './i18n';

export type ToolCall = Readonly<{ id: string; name: string; input: string; output?: string; isError?: boolean; ms?: number; running: boolean; approvalId?: string }>;
export type Part =
  | Readonly<{ kind: 'reasoning'; text: string; startedAt?: number; endedAt?: number }>
  | Readonly<{ kind: 'text'; text: string }>
  | Readonly<{ kind: 'tools'; step: number; calls: readonly ToolCall[] }>
  | Readonly<{ kind: 'steer'; text: string; step: number }>
  | Readonly<{ kind: 'notice'; code: 'injection' | 'summarized' | 'plan_limit' | 'images_not_seen' | 'choices' | 'not_signed_in' | 'run_stopped' | 'claim_unchecked'; text?: string }>
  | Readonly<{ kind: 'images'; images: readonly Readonly<{ id: string; type: string; name: string }>[] }>
  /** CHAT-VOICE-01: a voice message (the owner's recording or the agent's spoken answer); `id` is empty while it uploads. */
  | Readonly<{ kind: 'voice'; id: string; seconds: number; from: 'owner' | 'agent' }>
  | Readonly<{ kind: 'news'; from: string; code: string; title?: string; chatId?: string; posts?: readonly string[]; count?: number; total?: number }>;
export type TurnStatus = 'running' | 'complete' | 'stopped' | 'error';
export type Turn = Readonly<{
  key: string; role: 'user' | 'assistant'; content: string; parts: readonly Part[]; status: TurnStatus;
  runId: string | null; durationMs: number | null; startedAt?: number; code?: 'model_unavailable' | 'local_model_missing' | 'lmstudio_not_running' | 'run_interrupted' | 'subscription_org_blocked' | 'usage_limit' | ProviderCode; lastSeq: number; pending?: boolean;
  /** Client clock time of the run's start, from the first event's `at` (keeps durations right after a re-attach). */
  base?: number;
  /** CHAT-PRO-02 I: the agent that wrote this reply (absent = the conversation's agent). */
  agentId?: string;
  /** The model of a company from the Store that wrote it (its logo and name show above the reply). */
  model?: string;
  /** CHAT-BUILD-01 stage 5: files this reply changed (Undo / Redo). */
  changes?: Readonly<{ files: number; undone: boolean; unavailable?: boolean; added?: number; removed?: number }>;
  /** CHAT-BUILD-01 stage 5: what the reply has written so far, shown live until its checked events arrive. */
  preview?: string;
  /** The tool it runs right now (live). */
  previewTool?: string;
  /** CHAT-LIVE-01: its steps so far and its plan, live (the checked parts replace them at the end). */
  previewSteps?: readonly LiveStep[];
  previewPlan?: readonly LivePlanStep[];
  /** CH2: when the message was saved (ISO), for the author line. */
  at?: string;
}>;

export function userTurn(key: string, content: string, runId: string | null, pending = false): Turn {
  return Object.freeze({ key, role: 'user', content, parts: [], status: 'complete', runId, durationMs: null, lastSeq: 0, ...(pending ? { pending } : {}) });
}

export function liveTurn(runId: string, now: number, agentId?: string): Turn {
  return Object.freeze({ key: `run:${runId}`, role: 'assistant', content: '', parts: [], status: 'running', runId, durationMs: null, startedAt: now, lastSeq: 0, ...(agentId ? { agentId } : {}) });
}

function fromWirePart(p: WirePart): Part {
  if (p.kind === 'tools') return { kind: 'tools', step: p.step, calls: p.calls.map(c => ({ ...c, running: false })) };
  if (p.kind === 'reasoning') return p.ms !== undefined ? { kind: 'reasoning', text: p.text, startedAt: 0, endedAt: p.ms } : { kind: 'reasoning', text: p.text };
  if (p.kind === 'steer' || p.kind === 'notice' || p.kind === 'images' || p.kind === 'voice' || p.kind === 'news') return p;
  return { kind: 'text', text: p.text };
}

/** A stored message as a transcript turn. */
export function fromWire(m: WireMessage): Turn {
  // A message you sent keeps only its images and voice (CHAT-GAPS-01, CHAT-VOICE-01); a reply keeps all its parts.
  const parts = m.role === 'assistant' ? (m.parts?.length ? m.parts.map(fromWirePart) : m.content ? [{ kind: 'text' as const, text: m.content }] : []) : (m.parts ?? []).filter(p => p.kind === 'images' || p.kind === 'voice').map(fromWirePart);
  return Object.freeze({ key: m.id, role: m.role === 'user' ? 'user' : 'assistant', content: m.content, parts, status: m.status, runId: m.runId, durationMs: m.durationMs, lastSeq: 0, ...(m.code ? { code: m.code } : {}), ...(m.createdAt ? { at: m.createdAt } : {}), ...(m.agentId ? { agentId: m.agentId } : {}), ...(m.model ? { model: m.model } : {}), ...(m.changes ? { changes: m.changes } : {}) });
}

/** Applies one run event to the live assistant turn (events at or below lastSeq are ignored). */
export function applyEvent(turn: Turn, e: RunEvent, received: number): Turn {
  if (e.type === 'preview') return turn.status === 'running' ? Object.freeze({ ...turn, preview: e.content, previewTool: e.tool, ...(e.steps ? { previewSteps: e.steps } : {}), ...(e.plan ? { previewPlan: e.plan } : {}) }) : turn;
  if (e.seq <= turn.lastSeq) return turn;
  // Server time when known: replayed events keep their real spacing.
  const base = turn.base ?? (e.at !== undefined ? received - e.at : undefined);
  const now = e.at !== undefined && base !== undefined ? base + e.at : received;
  if (base !== undefined && turn.base === undefined) turn = { ...turn, base, startedAt: base };
  const parts = [...turn.parts];
  const last = parts.at(-1);
  let content = turn.content;
  // Thinking ends when anything else arrives.
  const closeReasoning = () => {
    const i = parts.length - 1;
    const p = parts[i];
    if (p?.kind === 'reasoning' && p.endedAt === undefined) parts[i] = { ...p, endedAt: now };
  };
  switch (e.type) {
    case 'reasoning':
      if (last?.kind === 'reasoning' && last.endedAt === undefined) parts[parts.length - 1] = { ...last, text: last.text + e.content };
      else parts.push({ kind: 'reasoning', text: e.content, startedAt: now });
      break;
    case 'text':
      closeReasoning();
      if (last?.kind === 'text') parts[parts.length - 1] = { ...last, text: last.text + e.content };
      else parts.push({ kind: 'text', text: e.content });
      content += e.content;
      break;
    case 'tool_start': {
      closeReasoning();
      const calls = e.tools.map(t => ({ id: t.id, name: t.name, input: t.input, running: true }));
      const i = parts.findIndex(p => p.kind === 'tools' && p.step === e.step);
      if (i >= 0) { const p = parts[i] as Extract<Part, { kind: 'tools' }>; parts[i] = { ...p, calls: [...p.calls, ...calls] }; }
      else parts.push({ kind: 'tools', step: e.step, calls });
      break;
    }
    case 'tool_result': {
      const i = parts.findIndex(p => p.kind === 'tools' && p.step === e.step);
      if (i >= 0) {
        const p = parts[i] as Extract<Part, { kind: 'tools' }>;
        parts[i] = { ...p, calls: p.calls.map((c, k) => {
          const r = e.results.find(x => x.id === c.id) ?? e.results[k];
          return r ? { ...c, output: r.output, isError: r.isError, ms: r.ms, running: false, ...(r.approvalId ? { approvalId: r.approvalId } : {}) } : c;
        }) };
      }
      break;
    }
    case 'steer':
      closeReasoning();
      parts.push({ kind: 'steer', text: e.content, step: e.step });
      break;
    case 'images':
      closeReasoning();
      if (e.images.length) parts.push({ kind: 'images', images: e.images });
      break;
    case 'notice':
      if ((e.code === 'injection' || e.code === 'summarized' || e.code === 'plan_limit' || e.code === 'images_not_seen' || e.code === 'not_signed_in' || e.code === 'run_stopped' || e.code === 'claim_unchecked') && !parts.some(p => p.kind === 'notice' && p.code === e.code)) parts.push({ kind: 'notice', code: e.code, ...(e.text ? { text: e.text } : {}) });
      break;
    case 'end':
      closeReasoning();
      return Object.freeze({ ...turn, parts: parts.map(p => (p.kind === 'tools' ? { ...p, calls: p.calls.map(c => (c.running ? { ...c, running: false } : c)) } : p)),
        content, status: e.status, durationMs: e.ms, lastSeq: e.seq, preview: undefined, previewTool: undefined, previewSteps: undefined, previewPlan: undefined, ...(e.code ? { code: e.code } : {}) });
  }
  return Object.freeze({ ...turn, parts, content, lastSeq: e.seq });
}

/**
 * The finished turn's work (everything up to the last tool step, plus any
 * thinking) and its answer (the text after the last tool step).
 */
export function splitWork(parts: readonly Part[]): { work: Part[]; answer: Part[] } {
  const lastTools = parts.map(p => p.kind).lastIndexOf('tools');
  const work: Part[] = []; const answer: Part[] = [];
  parts.forEach((p, i) => {
    // AVATAR-MAKE-01: pictures the agent shows always belong to the answer, even when it worked on after showing them.
    if (p.kind === 'images') answer.push(p);
    else if (p.kind === 'reasoning' || i <= lastTools) work.push(p);
    else answer.push(p);
  });
  return { work, answer };
}

export const toolCount = (parts: readonly Part[]) => parts.reduce((n, p) => n + (p.kind === 'tools' ? p.calls.length : 0), 0);

function args(input: string): Record<string, unknown> {
  try { const v = JSON.parse(input); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; }
}
const first = (a: Record<string, unknown>, keys: string[]) => { for (const k of keys) if (typeof a[k] === 'string' && (a[k] as string).trim()) return (a[k] as string).trim(); return ''; };
const base = (p: string) => p.split(/[\\/]/).filter(Boolean).at(-1) ?? p;
const oneLine = (s: string, n = 80) => { const l = s.split('\n')[0]; return l.length > n ? `${l.slice(0, n - 1)}…` : l; };

export type ToolKind = 'command' | 'read' | 'write' | 'edit' | 'search' | 'web' | 'browser' | 'memory' | 'board' | 'other';
export type ToolView = { kind: ToolKind; verb: string; target: string; command?: string; args: Record<string, unknown> };

/** How a tool call reads in the transcript; verbs change tense while it runs. */
export function toolView(call: Pick<ToolCall, 'name' | 'input' | 'running'>): ToolView {
  const a = args(call.input); const n = call.name.toLowerCase(); const live = call.running;
  const v = (now: string, done: string) => tr(live ? now : done);
  if (/^(exec|terminal|bash|shell|run_command|execute_code|sandbox)/.test(n)) {
    const cmd = first(a, ['command', 'cmd', 'script', 'code']);
    return { kind: 'command', verb: v('chat.toolRunning', 'chat.toolRan'), target: oneLine(cmd || n), command: cmd, args: a };
  }
  if (/read|cat_file|open_file|view_file/.test(n) && !/browser/.test(n)) return { kind: 'read', verb: v('chat.toolReading', 'chat.toolRead'), target: base(first(a, ['path', 'file', 'file_path', 'filename'])) || n, args: a };
  if (/edit|patch|replace/.test(n)) return { kind: 'edit', verb: v('chat.toolEditing', 'chat.toolEdited'), target: base(first(a, ['path', 'file', 'file_path'])) || n, args: a };
  if (/write|create_file|save_file/.test(n)) return { kind: 'write', verb: v('chat.toolWriting', 'chat.toolWrote'), target: base(first(a, ['path', 'file', 'file_path', 'filename'])) || n, args: a };
  if (/memory/.test(n)) return { kind: 'memory', verb: /save|store|remember|write|add/.test(n) ? v('chat.toolSavingToMemory', 'chat.toolSavedToMemory') : v('chat.toolSearchingMemory', 'chat.toolSearchedMemory'), target: oneLine(first(a, ['query', 'text', 'content', 'key'])), args: a };
  if (/^board_/.test(n)) return { kind: 'board', verb: v('chat.toolUpdatingTheBoard', 'chat.toolUpdatedTheBoard'), target: oneLine(first(a, ['title', 'cardId', 'text'])), args: a };
  if (/search|grep|find/.test(n)) { const q = first(a, ['query', 'q', 'pattern', 'text']); return { kind: 'search', verb: v('chat.toolSearching', 'chat.toolSearched'), target: q ? `“${oneLine(q, 60)}”` : n, args: a }; }
  if (/browser|navigate|screenshot|click/.test(n)) return { kind: 'browser', verb: v('chat.toolBrowsing', 'chat.toolBrowsed'), target: oneLine(first(a, ['url', 'selector', 'action']) || n), args: a };
  if (/web|url|download|http|curl|wget/.test(n) || typeof a.url === 'string') { const u = first(a, ['url', 'href', 'uri']); return { kind: 'web', verb: v('chat.toolOpening', 'chat.toolOpened'), target: u ? oneLine(u.replace(/^[a-z]+:\/\//i, ''), 70) : n, args: a }; }
  return { kind: 'other', verb: v('chat.toolUsing', 'chat.toolUsed'), target: n.replace(/_/g, ' '), args: a };
}

const KIND_LABEL: Record<ToolKind, string> = {
  command: 'chat.kindRanCommands', read: 'chat.kindReadFiles', write: 'chat.kindWroteFiles', edit: 'chat.kindEditedFiles',
  search: 'chat.kindSearchedTimes', web: 'chat.kindOpenedPages', browser: 'chat.kindUsedTheBrowserTimes',
  memory: 'chat.kindUsedMemoryTimes', board: 'chat.kindUpdatedTheBoardTimes', other: 'chat.kindUsedTools',
};
const kindCount = (k: ToolKind, n: number) => tr(KIND_LABEL[k], { count: n });
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : '');
const kindOf = (c: ToolCall) => toolView({ ...c, running: false }).kind;

/** One line for a group of finished tool calls: "Ran 3 commands, read 2 files, searched 1 time". */
export function workSummary(parts: readonly Part[]): string {
  const counts = new Map<ToolKind, number>();
  for (const p of parts) if (p.kind === 'tools') for (const c of p.calls) { const k = kindOf(c); counts.set(k, (counts.get(k) ?? 0) + 1); }
  return cap([...counts].map(([k, n]) => kindCount(k, n)).join(', '));
}

/** "Ran 6 commands", "Read 1 file". */
export const groupLabel = (kind: ToolKind, n: number) => cap(kindCount(kind, n));

export type ReasoningPart = Extract<Part, { kind: 'reasoning' }>;
export type WorkSegment = Readonly<{ kind: ToolKind | 'thought'; label: string; failed: number }>;
/** CH10 item 10: the folded work row's parts, first-seen order: "Thought for 12s · Ran 6 commands · Read 4 files". */
export function workSegments(parts: readonly Part[]): WorkSegment[] {
  const thoughts = parts.filter((p): p is ReasoningPart => p.kind === 'reasoning' && !!p.text.trim());
  const timed = thoughts.filter(p => p.startedAt !== undefined && p.endedAt !== undefined);
  const secs = Math.round(timed.reduce((n, p) => n + (p.endedAt! - p.startedAt!), 0) / 1000);
  const out: WorkSegment[] = thoughts.length ? [{ kind: 'thought', label: !timed.length ? tr('chat.thought') : secs < 1 ? tr('chat.thoughtBriefly') : tr('chat.thoughtFor', { duration: String(duration(secs * 1000)) }), failed: 0 }] : [];
  const counts = new Map<ToolKind, { n: number; failed: number }>();
  // CHAT-LIVE-01 (LW6): a call that waits for the owner is not counted as done ("Edited 1 file"); its card says it waits.
  for (const p of parts) if (p.kind === 'tools') for (const c of p.calls) { if (c.approvalId || /^Waiting for owner approval/.test(c.output ?? '')) continue; const k = kindOf(c); const e = counts.get(k) ?? { n: 0, failed: 0 }; e.n++; if (c.isError) e.failed++; counts.set(k, e); }
  for (const [k, e] of counts) out.push({ kind: k, label: groupLabel(k, e.n), failed: e.failed });
  return out;
}

export type WorkItem = Readonly<{ kind: 'part'; part: Part }> | Readonly<{ kind: 'group'; tool: ToolKind; calls: readonly ToolCall[]; entries: readonly (ToolCall | ReasoningPart)[] }>;
/**
 * CH2 item 4: a finished reply's work in its order, with back-to-back calls of
 * one kind in one group ("Ran 6 commands"). Thinking between two calls of the
 * same kind stays inside that group, in place; anything else ends the group.
 */
export function workGroups(parts: readonly Part[]): WorkItem[] {
  const out: WorkItem[] = []; let held: ReasoningPart[] = [];
  const flush = () => { for (const part of held) out.push({ kind: 'part', part }); held = []; };
  for (const p of parts) {
    if ((p.kind === 'text' && !p.text.trim()) || p.kind === 'images') continue;
    if (p.kind === 'reasoning' && out.at(-1)?.kind === 'group') { held.push(p); continue; }
    if (p.kind !== 'tools') { flush(); out.push({ kind: 'part', part: p }); continue; }
    for (const c of p.calls) {
      const k = kindOf(c); const last = out.at(-1);
      if (last?.kind === 'group' && last.tool === k) { out[out.length - 1] = { ...last, calls: [...last.calls, c], entries: [...last.entries, ...held, c] }; held = []; }
      else { flush(); out.push({ kind: 'group', tool: k, calls: [c], entries: [c] }); }
    }
  }
  flush();
  return out;
}

/** "12s", "1m 05s", "1h 02m". */
export function duration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return tr('common.durationSeconds', { s });
  const m = Math.floor(s / 60), r = s % 60;
  if (m < 60) return tr('common.durationMinutes', { m, s: String(r).padStart(2, '0') });
  return tr('common.durationHours', { h: Math.floor(m / 60), m: String(m % 60).padStart(2, '0') });
}

/** Files the agent wrote or edited in these turns (newest last, no duplicates). */
export function turnOutputs(turns: readonly Turn[]): { path: string; kind: 'write' | 'edit' }[] {
  const out = new Map<string, 'write' | 'edit'>();
  for (const t of turns) for (const p of t.parts) if (p.kind === 'tools') for (const c of p.calls) {
    if (c.isError || c.running) continue;
    const v = toolView({ ...c, running: false });
    if (v.kind !== 'write' && v.kind !== 'edit') continue;
    // CHAT-LIVE-01 (LW6): only real files of the folder: not a private draft, not a call that waits for the owner.
    if (/private draft|^Waiting for owner approval/.test(c.output ?? '')) continue;
    const path = ['path', 'file', 'file_path', 'filename'].map(k => v.args[k]).find(x => typeof x === 'string') as string | undefined;
    if (path) { out.delete(path); out.set(path, v.kind); }
  }
  return [...out].map(([path, kind]) => ({ path, kind }));
}

/** A rough size of the conversation in tokens (about 4 characters each). */
export function approxTokens(turns: readonly Turn[]): number {
  let chars = 0;
  for (const t of turns) { chars += t.content.length; for (const p of t.parts) if (p.kind === 'tools') for (const c of p.calls) chars += c.input.length + (c.output?.length ?? 0); }
  return Math.round(chars / 4);
}

/** The agent's live task plan (CHAT-PRO-02 H): its latest plan_steps call. */
export const PLAN_TOOL = 'plan_steps';
/** VOICE-REPLY-01: the agent asks for its answer to be spoken; the voice message shows instead of a step. */
export const VOICE_TOOL = 'reply_with_voice';
export type PlanStatus = 'pending' | 'active' | 'done' | 'skipped';
export type PlanStep = Readonly<{ title: string; status: PlanStatus; parent?: number }>;
const PLAN_STATUS: readonly string[] = ['pending', 'active', 'done', 'skipped'];

/** The newest plan in this turn (a refused call does not replace the last good plan), or null. */
export function turnPlan(parts: readonly Part[]): PlanStep[] | null {
  let plan: PlanStep[] | null = null;
  for (const p of parts) if (p.kind === 'tools') for (const c of p.calls) {
    if (c.name !== PLAN_TOOL || c.isError) continue;
    const steps = args(c.input).steps;
    if (!Array.isArray(steps) || !steps.length) continue;
    const clean = steps.slice(0, 20).filter((s): s is { title: string; status?: string; parent?: unknown } => !!s && typeof s === 'object' && typeof (s as { title?: unknown }).title === 'string' && !!(s as { title: string }).title.trim())
      .map(s => ({ title: s.title.trim().slice(0, 120), status: (PLAN_STATUS.includes(s.status ?? '') ? s.status : 'pending') as PlanStatus, ...(Number.isInteger(s.parent) && (s.parent as number) > 0 ? { parent: s.parent as number } : {}) }));
    if (clean.length) plan = clean;
  }
  return plan;
}

/** CHAT-PRO-02 I step 2: an agent's suggestion to put the task on the board (the owner decides). */
export const SUGGEST_TOOL = 'board_suggest_card';
/** `created`: in the owner's Auto chat the card was made at once (TEAM-AUTO-CARDS); nothing waits for the owner. */
export type CardSuggestion = Readonly<{ title: string; description: string; agents: readonly string[]; priority: 'low' | 'normal' | 'high' | 'urgent'; created?: Readonly<{ cardId: string; boardId: string }> }>;
/** The tool's answer when the card was created in Auto: its card and board ids. */
const CREATED = /^Card created on the board \(Auto\): .*, card id ([A-Za-z0-9_-]{1,64}), board ([A-Za-z0-9_-]{1,64})\./s;

/** The card's description limit (the backend refuses a longer suggestion, so nothing is cut here in practice). */
const MAX_SUGGEST_DESCRIPTION = 5000;
/** The suggestion's description as the backend tool builds it: the free text, then the structured sections. */
function suggestionDescription(a: Record<string, unknown>): string {
  const one = (v: unknown) => typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
  const text = (v: unknown) => typeof v === 'string' ? v.replace(/\r\n?/g, '\n').trim() : '';
  const lines = (v: unknown) => Array.isArray(v) ? v.map(one).filter(Boolean).slice(0, 30) : [];
  const list = (xs: string[]) => xs.map(x => `- ${x}`).join('\n');
  const work = Array.isArray(a.assignments) ? a.assignments.slice(0, 20).flatMap(x => {
    if (!x || typeof x !== 'object') return [];
    const r = x as Record<string, unknown>, agent = one(r.agent).replace(/^@/, ''), what = one(r.work), reviewer = one(r.reviewer).replace(/^@/, '');
    return agent && what ? [`${agent}: ${what}${reviewer ? ` (reviewer: ${reviewer})` : ''}`] : [];
  }) : [];
  const parts = [
    text(a.description),
    text(a.problem) ? `## Problem\n${text(a.problem)}` : '', text(a.goal) ? `## Goal\n${text(a.goal)}` : '',
    work.length ? `## Assignments\n${list(work)}` : '',
    lines(a.doneWhen).length ? `## Done when\n${list(lines(a.doneWhen))}` : '',
    lines(a.limits).length ? `## Limits\n${list(lines(a.limits))}` : '',
    lines(a.openQuestions).length ? `## Open questions\n${list(lines(a.openQuestions))}` : '',
  ];
  return [...parts.filter(Boolean).join('\n\n')].slice(0, MAX_SUGGEST_DESCRIPTION).join('');
}

/** The card suggestions in this turn (successful calls only), at most 3. */
export function turnSuggestions(parts: readonly Part[]): CardSuggestion[] {
  const out: CardSuggestion[] = [];
  for (const p of parts) if (p.kind === 'tools') for (const c of p.calls) {
    if (c.name !== SUGGEST_TOOL || c.isError || c.output === undefined) continue;
    const a = args(c.input);
    const title = typeof a.title === 'string' ? a.title.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
    if (!title || out.length >= 3) continue;
    // The agents of the assignments (and their reviewers) work on the card too.
    const made = CREATED.exec(c.output);
    const assigned = Array.isArray(a.assignments) ? a.assignments.flatMap(x => x && typeof x === 'object' ? [(x as Record<string, unknown>).agent, (x as Record<string, unknown>).reviewer] : []) : [];
    out.push(Object.freeze({
      title, description: suggestionDescription(a),
      agents: [...new Set([...(Array.isArray(a.agents) ? a.agents : []), ...assigned].filter((x): x is string => typeof x === 'string').map(x => x.trim().replace(/^@/, '')).filter(Boolean))].slice(0, 10),
      priority: (['low', 'normal', 'high', 'urgent'] as const).find(x => x === a.priority) ?? 'normal',
      ...(made ? { created: Object.freeze({ cardId: made[1]!, boardId: made[2]! }) } : {}),
    }));
  }
  return out;
}

/** CP11a: an agent's offer to run steps on the owner's other computers (the newest successful one). */
export const OFFER_TOOL = 'computer_offer';
export type ComputerOffer = Readonly<{ why: string; steps: readonly Readonly<{ title: string; computer: string; text: string }>[] }>;
export function turnOffer(parts: readonly Part[]): ComputerOffer | null {
  let offer: ComputerOffer | null = null;
  for (const p of parts) if (p.kind === 'tools') for (const c of p.calls) {
    if (c.name !== OFFER_TOOL || c.isError || c.output === undefined) continue;
    const a = args(c.input), raw = Array.isArray(a.steps) ? a.steps : [];
    const steps = raw.slice(0, 6).filter((x): x is {title: string; computer: string; text: string} => !!x && typeof x === 'object' && ['title', 'computer', 'text'].every(k => typeof (x as Record<string, unknown>)[k] === 'string' && ((x as Record<string, string>)[k]).trim().length > 0))
      .map(x => ({ title: x.title.trim().slice(0, 120), computer: x.computer.trim().slice(0, 64), text: x.text.trim().slice(0, 8000) }));
    if (steps.length) offer = { why: typeof a.why === 'string' ? a.why.trim().slice(0, 300) : '', steps };
  }
  return offer;
}

/** PROJECT-CHAT-01: the agent's project proposal for a folder (the newest successful one): what it asked for. The card reads the folder's proposal itself. */
export const PROJECT_TOOL = 'project_propose';
export type ProjectAsk = Readonly<{ folder: string; name?: string; description?: string; departments?: readonly string[]; readers?: readonly string[] }>;
export function turnProjectAsk(parts: readonly Part[]): ProjectAsk | null {
  let ask: ProjectAsk | null = null;
  const list = (v: unknown) => Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0 && x.length <= 128).map(x => x.trim()).slice(0, 100) : undefined;
  for (const p of parts) if (p.kind === 'tools') for (const c of p.calls) {
    if (c.name !== PROJECT_TOOL || c.isError || c.output === undefined || /already the project/.test(c.output)) continue;
    const a = args(c.input);
    if (typeof a.folder !== 'string' || !a.folder.trim() || a.folder.length > 1024) continue;
    ask = { folder: a.folder.trim(), ...(typeof a.name === 'string' && a.name.trim() ? { name: a.name.trim().slice(0, 80) } : {}), ...(typeof a.description === 'string' && a.description.trim() ? { description: a.description.trim().slice(0, 500) } : {}),
      ...(list(a.departments)?.length ? { departments: list(a.departments) } : {}), ...(list(a.readers)?.length ? { readers: list(a.readers) } : {}) };
  }
  return ask;
}

/** The parts without plan updates and card suggestions: both are shown on their own, not as tool work. */
export function withoutPlan(parts: readonly Part[]): Part[] {
  const out: Part[] = [];
  for (const p of parts) {
    if (p.kind !== 'tools') { out.push(p); continue; }
    const calls = p.calls.filter(c => c.name !== PLAN_TOOL && c.name !== VOICE_TOOL && c.name !== SUGGEST_TOOL && c.name !== CHOICE_TOOL && c.name !== SESSION_START && c.name !== OFFER_TOOL && !(c.name === PROJECT_TOOL && !c.isError && c.output !== undefined && !/already the project/.test(c.output)));
    if (calls.length) out.push(calls.length === p.calls.length ? p : { ...p, calls });
  }
  return out;
}

/** CHAT-LIVE-01 (LW1): the live row's words: what the reply does right now, in plain words. */
export function livePhase(turn: Pick<Turn, 'preview' | 'previewSteps'>): { verb: string; target: string } {
  const now = [...(turn.previewSteps ?? [])].reverse().find(s => !s.done);
  if (now) {
    if (now.name === CHOICE_TOOL) return { verb: tr('chat.liveWaitingForYou'), target: '' };
    if (/^team_delegate|^session_/.test(now.name)) return { verb: tr('chat.liveAskingATeammate'), target: '' };
    const v = toolView({ name: now.name, input: now.input, running: true });
    const verb = v.kind === 'search' && /web/.test(now.name) ? tr('chat.liveSearchingTheWeb') : v.kind === 'web' ? tr('chat.toolOpening') : v.verb;
    return { verb, target: v.kind === 'other' ? '' : v.target };
  }
  return turn.preview ? { verb: tr('chat.liveAnswering'), target: '' } : { verb: tr('chat.liveThinking'), target: '' };
}

/** CHAT-LIVE-01 (LW1): the live steps as tool calls (for the same step lines as a finished reply). */
export function liveCalls(steps: readonly LiveStep[] | undefined): ToolCall[] {
  return (steps ?? []).filter(s => s.name !== CHOICE_TOOL).map((s, i) => ({ id: `live-${i}`, name: s.name, input: s.input, running: !s.done, ...(s.done ? { output: '' } : {}), ...(s.failed ? { isError: true } : {}), ...(s.ms !== undefined ? { ms: s.ms } : {}) }));
}

/** VOICE-SETUP-01: the one voice change an agent offered (voice_setup), newest first; the owner's press does it. */
export const VOICE_SETUP_TOOL = 'voice_setup';
export type VoiceSetupOffer = Readonly<{ kind: 'engine' | 'voice' | 'dialect'; id: string; change: 'download' | 'use' }>;
const VOICE_SETUP_LINE = /^- \[(engine|voice|dialect):([A-Za-z0-9._-]{1,80})\] (download|use)$/;
export function turnVoiceSetup(parts: readonly Part[]): VoiceSetupOffer | null {
  let out: VoiceSetupOffer | null = null;
  for (const p of parts) if (p.kind === 'tools') for (const c of p.calls) {
    if (c.name !== VOICE_SETUP_TOOL || c.isError || !c.output) continue;
    for (const line of c.output.split('\n')) {
      const m = VOICE_SETUP_LINE.exec(line.trim());
      if (m && !(m[1] !== 'engine' && m[3] === 'download')) out = Object.freeze({ kind: m[1] as 'engine' | 'voice' | 'dialect', id: m[2], change: m[3] as 'download' | 'use' });
    }
  }
  return out;
}

/** STORE-SUGGEST-01: the Store apps and skills an agent showed for a tool it lacks (lines "- [id] Name · kind · state — summary"). */
export const STORE_SUGGEST_TOOL = 'store_suggest';
export type StoreSuggestion = Readonly<{ id: string; kind: 'app' | 'skill' | 'mcp' | 'specialty'; name: string; summary: string; state: 'available' | 'installed' | 'included' }>;
const STORE_LINE = /^- \[([a-z0-9][a-z0-9._@:-]{0,319})\] (.{1,60}?) · (app|skill|mcp|specialty) · (available|installed|included) — (.{0,160})$/i;
export function turnStoreCards(parts: readonly Part[]): StoreSuggestion[] {
  // CHAT-STORE-01: an agent may search more than once in a reply; the card shows its newest search that found something.
  let out: StoreSuggestion[] = [];
  for (const p of parts) if (p.kind === 'tools') for (const c of p.calls) {
    if (c.name !== STORE_SUGGEST_TOOL || c.isError || !c.output) continue;
    const found: StoreSuggestion[] = [];
    for (const line of c.output.split('\n')) {
      const m = STORE_LINE.exec(line.trim());
      if (m && !found.some(x => x.id === m[1]) && found.length < 3) found.push(Object.freeze({ id: m[1], name: m[2].trim(), kind: m[3].toLowerCase() as StoreSuggestion['kind'], state: m[4].toLowerCase() as StoreSuggestion['state'], summary: m[5].trim() }));
    }
    if (found.length) out = found;
  }
  return out;
}

/** Content Planner (board P9): the posts an agent wrote or put in front of the owner in this reply, newest last. */
const PLANNER_TOOLS = new Set(['planner_save_post', 'planner_ask_review', 'planner_show']);
export function turnPlannerPosts(parts: readonly Part[]): string[] {
  const out: string[] = [];
  const add = (id: string) => { const at = out.indexOf(id); if (at >= 0) out.splice(at, 1); out.push(id); };
  for (const p of parts) if (p.kind === 'news' && p.from === 'content-planner') p.posts?.forEach(add);
  else if (p.kind === 'tools') for (const c of p.calls) {
    if (!PLANNER_TOOLS.has(c.name) || c.isError || !c.output) continue;
    // The answer may be cut for the chat, so only its start is read.
    const id = /"post":\s*\{\s*"id":\s*"([A-Za-z0-9_-]{1,80})"/.exec(c.output)?.[1];
    if (id) add(id);
    else if (c.name === 'planner_show') for (const m of (/^\s*\{\s*"show":\s*\[([^\]]*)/.exec(c.output)?.[1] ?? '').matchAll(/"([A-Za-z0-9_-]{1,80})"/g)) add(m[1]);
  }
  return out;
}

/** CHAT-STORE-01: what the agent searched the Store for in its newest search that found something ("Show all in the Store"). */
export function turnStoreQuery(parts: readonly Part[]): string {
  let q = '';
  for (const p of parts) if (p.kind === 'tools') for (const c of p.calls) {
    if (c.name !== STORE_SUGGEST_TOOL || c.isError || !c.output || !c.output.split('\n').some(l => STORE_LINE.test(l.trim()))) continue;
    try {
      const input = JSON.parse(c.input || '{}') as { query?: unknown; need?: unknown };
      const v = typeof input.query === 'string' && input.query.trim() ? input.query : input.need;
      if (typeof v === 'string' && v.trim()) q = v.trim().slice(0, 80);
    } catch { /* keep the one before */ }
  }
  return q;
}

/** CHAT-LIVE-01 (LW2): the agent's question with buttons. */
export const CHOICE_TOOL = 'ask_choice';
export type ChoiceAsk = Readonly<{ question: string; options: readonly string[]; reasons?: readonly string[]; multiple: boolean; suggested?: number }>;
/** The newest question in this turn that the agent really asked (a refused call shows nothing). */
export function turnChoice(parts: readonly Part[]): ChoiceAsk | null {
  let out: ChoiceAsk | null = null;
  for (const p of parts) if (p.kind === 'tools') for (const c of p.calls) {
    if (c.name !== CHOICE_TOOL || c.isError || c.output === undefined) continue;
    const a = args(c.input);
    const question = typeof a.question === 'string' ? a.question.replace(/\s+/g, ' ').trim().slice(0, 300) : '';
    // CHAT-CONTENT-01: an answer is a text or { label, reason }; reasons may also come as their own list.
    const raw = Array.isArray(a.options) ? a.options : [];
    const given = Array.isArray(a.reasons) ? a.reasons : [];
    const items: { label: string; reason: string }[] = [];
    raw.forEach((o, i) => {
      const label = (typeof o === 'string' ? o : o && typeof o === 'object' && typeof (o as { label?: unknown }).label === 'string' ? (o as { label: string }).label : '').replace(/\s+/g, ' ').trim().slice(0, 80);
      const r = o && typeof o === 'object' && typeof (o as { reason?: unknown }).reason === 'string' ? (o as { reason: string }).reason : typeof given[i] === 'string' ? given[i] as string : '';
      if (label && !items.some(x => x.label === label)) items.push({ label, reason: r.replace(/\s+/g, ' ').trim().slice(0, 140) });
    });
    const options = items.slice(0, 5).map(x => x.label), reasons = items.slice(0, 5).map(x => x.reason);
    if (!question || options.length < 2) continue;
    const n = Number(a.suggested);
    out = Object.freeze({ question, options, ...(reasons.some(Boolean) ? { reasons } : {}), multiple: a.multiple === true, ...(Number.isInteger(n) && n >= 1 && n <= options.length ? { suggested: n } : {}) });
  }
  return out;
}

/** The live plan of a running reply, else the newest finished plan (LW3). */
export function planOf(turn: Pick<Turn, 'status' | 'parts' | 'previewPlan'>): PlanStep[] | null {
  if (turn.status === 'running' && turn.previewPlan?.length) return turn.previewPlan.map(s => ({ ...s }));
  return turnPlan(turn.parts);
}

/** CHAT-ORCH-01 (LW4): the sub-sessions this reply started (successful starts only). */
export const SESSION_START = 'session_start';
export type StartedSession = Readonly<{ id: string; title: string; agentId: string }>;
export function turnSessions(parts: readonly Part[]): StartedSession[] {
  const out: StartedSession[] = [];
  for (const p of parts) if (p.kind === 'tools') for (const c of p.calls) {
    if (c.name !== SESSION_START || c.isError || !c.output) continue;
    const id = /\(id ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\)/.exec(c.output)?.[1];
    if (!id || out.some(x => x.id === id)) continue;
    const a = args(c.input);
    const title = (typeof a.title === 'string' && a.title.trim() ? a.title : typeof a.task === 'string' ? a.task : tr('chat.sessionTitle')).replace(/\s+/g, ' ').trim().slice(0, 80);
    out.push(Object.freeze({ id, title, agentId: typeof a.agent_id === 'string' ? a.agent_id : '' }));
  }
  return out.slice(0, 10);
}
