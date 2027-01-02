/**
 * NATIVE-SESSIONS step 5: one reply with Codex over one connection (up to 16 steps, one program start), behind the
 * server switch GIRRU_CODEX_SESSION=1. Only where Girru runs every tool itself; anything else, Windows included, keeps
 * the one-start-per-step way. When the connection cannot be proven safe before the first message, the reply uses that
 * way too; once something was sent, a failure is a failure.
 */
import path from 'node:path';
import { minimalChildEnv } from '../tools/exec-policy.js';
import { CODEX_SETUP_MS, CodexSession, codexSessionArgs, newPart } from './codex-session.js';
import { SUBSCRIPTION_TIMEOUT_MS, chatImageFiles, subscriptionBinary, subscriptionEffort, subscriptionEnabled, subscriptionFolder, subscriptionProcesses, subscriptionVariant } from './subscription-chat.js';
import { launchTrackedSubscription } from './subscription-launcher.js';
import type { SubscriptionUsage } from './subscription-report.js';

export const codexSessionOn = (model: string | undefined): boolean =>
  process.env.GIRRU_CODEX_SESSION === '1' && process.platform !== 'win32' && subscriptionEnabled()
  && /^subscription:codex(\/|$)/.test(model ?? ''); // never a continued outside session (subscription:codex:<id>)

export interface CodexReply { step(prompt: string, usage?: (u: SubscriptionUsage) => void): Promise<string>; end(): Promise<void> }

/** Opens the connection, or null when it is not available or not proven safe. Nothing was sent to a model then. */
export async function openCodexReply(model: string, folder: string, signal: AbortSignal, options: { images?: readonly string[]; thinking?: unknown } = {}): Promise<CodexReply | null> {
  if (!codexSessionOn(model)) return null;
  const cwd = await subscriptionFolder(folder), bin = await subscriptionBinary('codex');
  if (!bin) throw Error('cli_missing');
  if (signal.aborted) throw Error('cancelled');
  const env = minimalChildEnv({ NO_COLOR: '1', TERM: 'dumb' });
  env.PATH = [path.dirname(bin), env.PATH].filter(Boolean).join(path.delimiter);
  const launched = await launchTrackedSubscription(subscriptionProcesses(), bin, codexSessionArgs(), { cwd, env, keepInput: true, maxInputBytes: 1_300_000 });
  let first = true;
  const session = new CodexSession({ cwd, model: subscriptionVariant(model), effort: subscriptionEffort(options.thinking),
    write: (line) => { if (first) { first = false; launched.start(line); } else launched.write(line); } });
  const child = launched.child, kill = () => { if (child.connected) child.disconnect(); else child.kill('SIGTERM'); };
  const stop = () => { session.fail(Error('cancelled')); kill(); };
  child.stdout!.setEncoding('utf8'); child.stdout!.on('data', (chunk: string) => session.feed(chunk));
  child.stderr!.resume(); // its text is never kept
  child.on('error', () => session.fail(Error('cli_unavailable')));
  void launched.completion.then((code) => session.fail(Error(code ? `cli_exit_${code}` : 'cli_failed')));
  signal.addEventListener('abort', stop, { once: true });
  const end = async () => { signal.removeEventListener('abort', stop); session.fail(Error('cli_failed')); kill(); await launched.completion; };
  const within = async <T>(ms: number, work: Promise<T>): Promise<T> => {
    const timer = setTimeout(() => { session.fail(Error('cli_timeout')); kill(); }, ms);
    try { return await work; } finally { clearTimeout(timer); }
  };
  try { await within(CODEX_SETUP_MS, session.open()); }
  catch (error) {
    await end();
    if (signal.aborted) throw Error('cancelled');
    const code = error instanceof Error ? error.message : '';
    console.warn('codex_session_not_used', /^(codex_session_unsafe|cli_[a-z]+|cli_exit_-?\d{1,4})$/.test(code) ? code : 'unclassified');
    return null;
  }
  let sent = '';
  return {
    end,
    async step(prompt, usage) {
      if (typeof prompt !== 'string' || Buffer.byteLength(prompt, 'utf8') > 200_000) throw Error('cli_input_invalid');
      const text = newPart(sent, prompt), images = sent ? [] : chatImageFiles(options.images); sent = prompt;
      return within(SUBSCRIPTION_TIMEOUT_MS, session.turn(text, images, usage));
    },
  };
}
