/**
 * NATIVE-SESSIONS step 5: one reply with Codex or Antigravity over one start of the app (up to 16 steps), each behind
 * its own server switch, GIRRU_CODEX_SESSION=1 and GIRRU_GEMINI_SESSION=1, both off by default. Only where Girru runs
 * every tool itself; anything else, Windows included, keeps the one-start-per-step way. When Codex cannot be proven safe
 * before the first message, the reply uses that way too; once something was sent, a failure is a failure.
 */
import path from 'node:path';
import { minimalChildEnv } from '../tools/exec-policy.js';
import { CODEX_SETUP_MS, CodexSession, codexSessionArgs } from './codex-session.js';
import { GeminiSession } from './gemini-session.js';
import { SUBSCRIPTION_TIMEOUT_MS, chatImageFiles, geminiReplyConfig, subscriptionArgs, subscriptionBinary, subscriptionEffort, subscriptionEnabled, subscriptionFolder, subscriptionVariant } from './subscription-chat.js';
import { PROMPT_MAX, newPart, openConnection, type Connection, type OpenReply } from './subscription-connection.js';

// Never a continued outside session (subscription:codex:<id>).
const appOf = (model: string | undefined) => /^subscription:(codex|gemini)(\/|$)/.exec(model ?? '')?.[1] as 'codex' | 'gemini' | undefined;
export function openReplyOn(model: string | undefined): boolean {
  const app = appOf(model);
  return !!app && process.env[app === 'codex' ? 'GIRRU_CODEX_SESSION' : 'GIRRU_GEMINI_SESSION'] === '1' && process.platform !== 'win32' && subscriptionEnabled();
}
const checked = (prompt: string) => { if (typeof prompt !== 'string' || Buffer.byteLength(prompt, 'utf8') > PROMPT_MAX) throw Error('cli_input_invalid'); return prompt; };
function appEnv(bin: string) { const env = minimalChildEnv({ NO_COLOR: '1', TERM: 'dumb' }); env.PATH = [path.dirname(bin), env.PATH].filter(Boolean).join(path.delimiter); return env; }

/** Opens the app, or null when this way is not available or not proven safe. Nothing was sent to a model then.
 * `admit` is asked again after the attempt, whatever came of it: opening takes a while, and the permission may be gone. */
export async function openReply(model: string, folder: string, signal: AbortSignal, options: { images?: readonly string[]; thinking?: unknown; admit?: () => Promise<unknown> } = {}): Promise<OpenReply | null> {
  if (!openReplyOn(model)) return null;
  const app = appOf(model)!, cwd = await subscriptionFolder(folder), bin = await subscriptionBinary(app);
  if (!bin) throw Error('cli_missing');
  if (signal.aborted) throw Error('cancelled');
  const open = app === 'codex' ? await openCodex(model, cwd, bin, signal, options) : await openGemini(model, bin, signal, options.thinking);
  try { await options.admit?.(); } catch (error) { await open?.end(); throw error; }
  return open;
}

async function openCodex(model: string, cwd: string, bin: string, signal: AbortSignal, options: { images?: readonly string[]; thinking?: unknown }): Promise<OpenReply | null> {
  let link: Connection | undefined;
  const session = new CodexSession({ cwd, model: subscriptionVariant(model), effort: subscriptionEffort(options.thinking), write: (line) => link!.write(line) });
  link = await openConnection(bin, codexSessionArgs(), { cwd, env: appEnv(bin), signal, feed: (t) => session.feed(t), fail: (e) => session.fail(e) });
  try { await link.within(CODEX_SETUP_MS, () => session.open()); }
  catch (error) {
    await link.end();
    if (signal.aborted) throw Error('cancelled');
    const code = error instanceof Error ? error.message : '';
    console.warn('codex_session_not_used', /^(codex_session_unsafe|cli_[a-z_]+|cli_exit_-?\d{1,4})$/.test(code) ? code : 'unclassified');
    return null;
  }
  let sent = '';
  return {
    end: link.end,
    async step(prompt, usage) {
      const text = newPart(sent, checked(prompt)), images = sent ? [] : chatImageFiles(options.images); sent = prompt;
      return link!.within(SUBSCRIPTION_TIMEOUT_MS, () => session.turn(text, images, usage));
    },
  };
}

/** Antigravity reports tokens per result, but what they cover in a longer conversation is not proven: nothing is claimed. */
async function openGemini(model: string, bin: string, signal: AbortSignal, thinking: unknown): Promise<OpenReply> {
  const config = await geminiReplyConfig();
  try {
    const args = subscriptionArgs('gemini', undefined, subscriptionVariant(model), true, false, false, [], [], thinking);
    const limit = args.indexOf('--print-timeout'); if (limit < 0) throw Error('cli_failed');
    args[limit + 1] = '0'; // Girru's own limit per step counts; tools may take longer in between
    const env = { ...appEnv(bin), AGY_CLI_DISABLE_AUTO_UPDATE: '1', AGY_CLI_NONINTERACTIVE_HEADLESS: '1' };
    let link: Connection | undefined;
    const session = new GeminiSession({ write: (line) => link!.write(line) });
    link = await openConnection(bin, args, { cwd: config.dir, env, signal, feed: (t) => session.feed(t), fail: (e) => session.fail(e) });
    let sent = '';
    return {
      end: async () => { try { await link!.end(); } finally { await config.cleanup(); } },
      async step(prompt) { const text = newPart(sent, checked(prompt)); sent = prompt; return link!.within(SUBSCRIPTION_TIMEOUT_MS, () => session.turn(text)); },
    };
  } catch (error) { await config.cleanup(); throw error; }
}
