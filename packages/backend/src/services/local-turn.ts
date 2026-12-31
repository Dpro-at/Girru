/**
 * One local chat turn under STORE-MAP-01 P2b (LOCAL-ONLY-01; GIRRU_STORE_P2B):
 * the model's real window, the adaptive budget, tools on demand and the weak
 * tool calling rules, put together for the chat route (both its streamed and
 * its one-piece paths) so every local provider gets the same turn.
 */

import { LOCAL_PROVIDERS } from '../llm/provider-registry.js';
import { OLLAMA_URL } from '../llm/ollama.js';
import { lmStudioApiUrl, lmStudioModelName } from '../llm/lmstudio.js';
import { openAiLocalModelName, openAiLocalUrl } from '../llm/openai-local.js';
import { lmStudioWindow, ollamaWindow, openAiCompatWindow, FALLBACK_WINDOW, type ModelWindow } from '../llm/model-window.js';
import { capSystemText, fitLocalTurn, planLocalBudget, shrinkStep, toolOutputChars, toolTokens, type FitMessage, type FitResult, type LocalBudget } from '../memory/context/local-budget.js';
import { estimateTokens } from '../memory/context/budget.js';
import { CALLS_PER_STEP, OnDemandTools, STEPS_PER_TURN } from '../tools/on-demand.js';
import type { ToolDef } from '../tools/tool-doors.js';
import type { ToolResult } from '../tools/types.js';
import { storeP2bEnabled } from './store-p2b.js';

export const LOCAL_TURN_PROVIDERS = LOCAL_PROVIDERS;
export const isLocalTurnProvider = (provider: string | null | undefined): boolean => LOCAL_TURN_PROVIDERS.includes(String(provider));

/** P2b applies to this turn: the switch is on and the model runs on this computer. */
export const p2bLocalTurn = (provider: string | null | undefined): boolean => storeP2bEnabled() && isLocalTurnProvider(provider);

/** AG8: memory is never invented (said once, in the stable system text). */
export const NO_INVENTED_MEMORY = 'Memory rule: state a memory only when a memory tool returned it in this turn or it is in the recalled memory with the message. When it is not there, say you do not have it in memory. Never guess or invent a memory.';

/** The window of a local chat model (never throws; unknown → 8192). */
export async function localModelWindow(provider: string, model: string, fetchImpl?: typeof fetch): Promise<ModelWindow> {
  try {
    if (provider === 'lmstudio') return await lmStudioWindow(lmStudioApiUrl(), lmStudioModelName(model) || model, { fetchImpl });
    if (provider === 'openai-local') {
      const url = openAiLocalUrl();
      if (url) return await openAiCompatWindow(url, openAiLocalModelName(model) || model, { fetchImpl });
    }
    if (provider === 'ollama') return await ollamaWindow(OLLAMA_URL, model, { fetchImpl });
  } catch { /* fall through */ }
  return { tokens: FALLBACK_WINDOW, reported: null, source: 'fallback' };
}

export interface LocalTurn<M extends FitMessage> {
  window: ModelWindow;
  budget: LocalBudget;
  toolset: OnDemandTools;
  /** The system text: the given parts, the tool index and the memory rule, fitted. */
  system: string;
  messages: M[];
  fit: FitResult<M>;
  /** For the agent loops. */
  toolSet: { definitions(): ToolDef[] };
  execute(name: string, args: Record<string, unknown>): Promise<ToolResult>;
  callCap: number;
  maxSteps: number;
  /** Characters of one tool result for the model, and the per-step shrink that keeps every request in the window. */
  toolOutputChars: number;
  beforeStep(messages: { role: string; content: unknown }[]): void;
  numCtx: number;
  /** The reply limit: the owner's or the agent's when smaller, else the budget's reply room. */
  maxTokens: number;
}

/**
 * Build the turn. `systemHead` is the stable system text; `systemTail` goes
 * after the tool index (the UI spec); `messages` are the conversation without
 * the system text, the new message (with its recalled memory) last.
 */
export function prepareLocalTurn<M extends FitMessage>(input: {
  window: ModelWindow;
  tools: readonly ToolDef[];
  systemHead: string;
  systemTail?: string;
  messages: readonly M[];
  maxTokens?: number;
  run: (name: string, args: Record<string, unknown>) => Promise<ToolResult>;
}): LocalTurn<M> {
  const budget = planLocalBudget(input.window.tokens);
  const toolset = new OnDemandTools(input.tools, budget.tier, { fitTokens: budget.tools });
  const fit = fitLocalTurn({ system: fitSystem(input.systemHead, toolset.index(), input.systemTail ?? '', budget.system), messages: input.messages, tools: toolset.definitions(), budget });
  return {
    window: input.window, budget, toolset, system: fit.system, messages: fit.messages, fit,
    toolSet: { definitions: () => toolset.definitions() },
    execute: (name, args) => toolset.execute(name, args, input.run),
    callCap: CALLS_PER_STEP[budget.tier],
    maxSteps: STEPS_PER_TURN[budget.tier],
    toolOutputChars: toolOutputChars(budget),
    // The system message is part of `messages` in the loops; the tools are sent beside them.
    beforeStep: (messages) => { shrinkStep(messages, budget.promptTokens - toolTokens(toolset.definitions())); },
    numCtx: budget.window,
    maxTokens: input.maxTokens && input.maxTokens > 0 ? Math.min(input.maxTokens, budget.replyTokens) : budget.replyTokens,
  };
}

/**
 * The system text within its share, losing the least important part first:
 * the UI spec, then the last lines of the tool index, and only then the
 * middle of the core text (rules, persona, pinned facts keep their start and end).
 */
export function fitSystem(head: string, index: string, tail: string, tokens: number): string {
  const join = (h: string, i: string, t: string) => [h, i, NO_INVENTED_MEMORY, t].filter((p) => p && p.trim()).join('\n\n---\n\n');
  const fits = (text: string) => estimateTokens(text) <= tokens;
  if (fits(join(head, index, tail))) return join(head, index, tail);
  // The index shrinks by losing descriptions first (the last tools keep only their names); every tool stays listed.
  const lines = index ? index.split('\n') : [];
  const intro = lines.slice(0, 2);
  // Small models can already have a names-only suffix. Keep each name when compacting again.
  const items = lines.slice(2);
  const suffix = items.at(-1)?.startsWith('- Also: ') ? items.pop()!.slice(8).split(', ') : [];
  const nameOf = (l: string) => l.slice(2).split(':')[0];
  const names = [...items.map(nameOf), ...suffix];
  const build = (full: number, named = names.length - full) => {
    const rest = names.slice(full, full + named);
    const body = [...items.slice(0, full), ...(rest.length ? [`- Also: ${rest.join(', ')}`] : [])];
    return body.length ? [...intro, ...body].join('\n') : '';
  };
  for (const t of [tail, '']) {
    for (let full = items.length; full >= 0; full--) if (fits(join(head, build(full), t))) return join(head, build(full), t);
  }
  // Then the core text is cut by section (pinned facts, owner rules, the summary and the model stay whole),
  // leaving room for the names-only index; only if even that cannot fit do the last names go.
  let named = names.length;
  while (named > 0 && estimateTokens(join('', build(0, named), '')) > tokens / 2) named--;
  const idx = build(0, named);
  const room = Math.max(256, tokens - estimateTokens(join('', idx, '')) - 8);
  return join(capSystemText(head, room), idx, '');
}

/** Numbers only, for the log (no prompt text). */
export function localTurnLog(t: LocalTurn<FitMessage>): Record<string, unknown> {
  return { window: t.window.tokens, source: t.window.source, tier: t.budget.tier, toolCount: t.toolset.definitions().length, ...t.fit.tokens, budget: t.budget.promptTokens, cut: t.fit.cut, fits: t.fit.fits };
}
