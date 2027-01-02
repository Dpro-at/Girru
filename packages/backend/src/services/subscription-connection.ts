/**
 * A coding app that stays open for several steps of one reply (NATIVE-SESSIONS step 5): its tracked process, one line in,
 * text out, a time limit per wait, and its end. What the lines mean belongs to the app's own file.
 */
import { launchTrackedSubscription } from './subscription-launcher.js';
import { subscriptionProcesses } from './subscription-chat.js';

/** One reply with an open coding app. `step` takes the whole prompt; only what is new is sent. */
export interface OpenReply { step(prompt: string, usage?: (u: import('./subscription-report.js').SubscriptionUsage) => void): Promise<string>; end(): Promise<void> }
export const PROMPT_MAX = 200_000;
/** A prompt as one JSON line: escaping makes it at most six times longer. */
const LINE_BYTES = 6 * PROMPT_MAX + 100_000;

/** What is new since the last step. A prompt that does not continue the last one is sent whole. */
export const newPart = (before: string, now: string): string => (before && now.startsWith(before) && now.length > before.length ? now.slice(before.length) : now);

export interface Connection {
  write(line: string): void;
  /** Waits for `work`; when it takes longer, or the signal stopped it, the app is ended and the wait fails. */
  within<T>(ms: number, work: () => Promise<T>): Promise<T>;
  end(): Promise<void>;
}
/** `fail` is told once why nothing more will come; `feed` gets the printed text. */
export async function openConnection(bin: string, args: string[], options: { cwd: string; env: NodeJS.ProcessEnv; signal: AbortSignal; feed(text: string): void; fail(error: Error): void }): Promise<Connection> {
  const { signal, feed, fail } = options;
  const launched = await launchTrackedSubscription(subscriptionProcesses(), bin, args, { cwd: options.cwd, env: options.env, keepInput: true, maxInputBytes: LINE_BYTES });
  const child = launched.child, kill = () => { if (child.connected) child.disconnect(); else child.kill('SIGTERM'); };
  const stop = () => { fail(Error('cancelled')); kill(); };
  child.stdout!.setEncoding('utf8'); child.stdout!.on('data', feed);
  child.stderr!.resume(); // its text is never kept
  child.on('error', () => fail(Error('cli_unavailable')));
  void launched.completion.then((code) => fail(Error(code ? `cli_exit_${code}` : 'cli_failed')));
  signal.addEventListener('abort', stop, { once: true });
  const end = async () => { signal.removeEventListener('abort', stop); fail(Error('cli_failed')); kill(); await launched.completion; };
  if (signal.aborted) { await end(); throw Error('cancelled'); } // stopped while the process was starting
  let first = true;
  return {
    end,
    write(line) { if (first) { first = false; launched.start(line); } else launched.write(line); },
    async within(ms, work) {
      const timer = setTimeout(() => { fail(Error('cli_timeout')); kill(); }, ms);
      try { return await work(); } finally { clearTimeout(timer); }
    },
  };
}
