/**
 * AI-HEALTH-01: a real connection check for a coding app.
 *
 * Files and `auth status` only say a login is saved; they cannot say the app answers. This sends the app
 * one tiny question ("Reply with the single word: yes") the same way the chat runs it (runSubscription:
 * same command, same restricted options, read-only), in an empty temporary folder, with a time limit.
 * Nothing from the reply is kept; only the outcome is returned.
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { AiTool } from './first-run.js';

export type AiToolId = 'claude' | 'codex' | 'gemini';
export type HealthState = 'ok' | 'not_installed' | 'not_signed_in' | 'plan_blocked' | 'no_answer';
export interface AiHealth { id: AiToolId; state: HealthState; ms: number }

export const HEALTH_PROMPT = 'Reply with the single word: yes';
export const HEALTH_TIMEOUT_MS = 60_000;

type Run = (model: string, folder: string, prompt: string, signal: AbortSignal, options: { readOnly?: boolean }) => Promise<string>;
type Deps = { tools?: () => Promise<readonly AiTool[]>; run?: Run; timeoutMs?: number; now?: () => number };

/** Checks one coding app; never throws for an app problem (the state says what happened). */
export async function checkAiTool(id: AiToolId, deps: Deps = {}): Promise<AiHealth> {
  const now = deps.now ?? Date.now, started = now();
  const done = (state: HealthState): AiHealth => ({ id, state, ms: Math.max(0, now() - started) });
  const tools = await (deps.tools ?? (async () => (await import('./first-run.js')).aiTools()))();
  const tool = tools.find(t => t.id === id);
  if (!tool?.installed) return done('not_installed');
  const run: Run = deps.run ?? (async (...a) => (await import('../services/subscription-chat.js')).runSubscription(...a));
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'girru-health-'));
  const abort = new AbortController(), timer = setTimeout(() => abort.abort(), deps.timeoutMs ?? HEALTH_TIMEOUT_MS);
  try {
    const answer = await run(`subscription:${id}`, folder, HEALTH_PROMPT, abort.signal, { readOnly: true });
    return done(/^\W*yes\W*$/i.test(answer) ? 'ok' : 'no_answer');
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message === 'subscription_org_blocked') return done('plan_blocked');
    return done(tool.signedIn ? 'no_answer' : 'not_signed_in');
  } finally {
    clearTimeout(timer);
    await fs.rm(folder, { recursive: true, force: true }).catch(() => {});
  }
}
