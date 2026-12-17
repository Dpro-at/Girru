/**
 * SCREEN-AGENT-01 P1: fast screen control on macOS through Girru's own helper.
 *
 * Instead of a screenshot and guessed pixel coordinates, the agent asks for a short numbered list of
 * what can be acted on in an app's front window (buttons, links, fields) and acts by number. The
 * helper (native/macos/screen-helper.swift) stays running, so each step costs milliseconds instead of
 * a new process. Every acting step can be a dry run that only says what it would do.
 *
 * Exec-class tool: off unless exec tools are on, like desktop_control. Typed text is never logged.
 */

import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync } from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Tool, ToolResult } from '../types.js';
import { execToolRefusal, isExecToolsEnabled, minimalChildEnv } from '../exec-policy.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** Where the built helper lives: next to the sources in a checkout, or set by the desktop app. */
export function screenHelperPath(env: NodeJS.ProcessEnv = process.env): string {
  if (env.GIRRU_SCREEN_HELPER) return env.GIRRU_SCREEN_HELPER;
  // src/tools/desktop or dist/tools/desktop → packages/backend/native/bin
  return path.resolve(HERE, '..', '..', '..', 'native', 'bin', 'girru-screen-helper');
}

const ACTIONS = ['apps', 'open', 'open_url', 'elements', 'press', 'set_text', 'key', 'type', 'scroll'] as const;
type Action = (typeof ACTIONS)[number];
const ACTING: ReadonlySet<string> = new Set(['open', 'open_url', 'press', 'set_text', 'key', 'type', 'scroll']);

/** Builds the one-line command for the helper, or explains what is missing. */
export function helperCommand(params: Record<string, unknown>): { cmd: Record<string, unknown> } | { error: string } {
  const action = String(params.action ?? '') as Action;
  if (!ACTIONS.includes(action)) return { error: `Unknown action. Use one of: ${ACTIONS.join(', ')}` };
  const cmd: Record<string, unknown> = { cmd: action };
  if (ACTING.has(action) && params.dry_run === true) cmd.dry_run = true;
  const need = (key: string, type: 'string' | 'number') => {
    const v = params[key];
    if (type === 'number' ? !Number.isInteger(v) : typeof v !== 'string' || !v) return `${action} needs ${key}`;
    cmd[key] = v;
    return null;
  };
  let missing: string | null = null;
  switch (action) {
    case 'open': missing = need('app', 'string'); break;
    case 'open_url':
      missing = need('url', 'string');
      if (!missing && !/^https?:\/\//i.test(String(params.url))) missing = 'open_url only opens web addresses (https://…)';
      if (typeof params.app === 'string' && params.app) cmd.app = params.app;
      break;
    case 'elements':
      if (typeof params.app === 'string' && params.app) cmd.app = params.app;
      if (typeof params.query === 'string' && params.query) cmd.query = params.query;
      cmd.max = Math.min(200, Math.max(5, Number.isInteger(params.max) ? (params.max as number) : 120));
      break;
    case 'press': missing = need('id', 'number'); break;
    case 'set_text':
      missing = need('id', 'number') ?? (typeof params.text === 'string' ? null : 'set_text needs text');
      cmd.text = params.text;
      cmd.submit = params.submit === true;
      break;
    case 'key': missing = need('keys', 'string'); break;
    case 'type': missing = typeof params.text === 'string' ? null : 'type needs text'; cmd.text = params.text; break;
    case 'scroll': cmd.amount = Number.isInteger(params.amount) ? params.amount : -5; break;
  }
  return missing ? { error: missing } : { cmd };
}

// ─── One long-running helper, answers in order ────────────────────────────────

type Waiter = { resolve: (v: Record<string, unknown>) => void; reject: (e: Error) => void; timer: NodeJS.Timeout };
let child: ChildProcessWithoutNullStreams | null = null;
let buffer = '';
const waiting: Waiter[] = [];

function stopHelper(reason: string) {
  child = null;
  buffer = '';
  while (waiting.length) { const w = waiting.shift()!; clearTimeout(w.timer); w.reject(new Error(reason)); }
}

function helper(): ChildProcessWithoutNullStreams {
  if (child && child.exitCode === null) return child;
  const bin = screenHelperPath();
  if (!existsSync(bin)) throw new Error('The screen helper is not built yet (npm run build:screen-helper)');
  const proc = spawn(bin, [], { env: minimalChildEnv(), stdio: ['pipe', 'pipe', 'pipe'] });
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', (chunk: string) => {
    buffer += chunk;
    let nl: number;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line) continue;
      let msg: Record<string, unknown>;
      try { msg = JSON.parse(line); } catch { continue; }
      // A permission notice at start comes before any request.
      const w = waiting.shift();
      if (w) { clearTimeout(w.timer); w.resolve(msg); }
    }
  });
  proc.stderr.on('data', () => { /* the helper writes nothing private; ignore */ });
  proc.on('exit', () => stopHelper('The screen helper stopped'));
  proc.on('error', () => stopHelper('The screen helper could not start'));
  child = proc;
  return proc;
}

function ask(cmd: Record<string, unknown>, timeoutMs = 8000): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let proc: ChildProcessWithoutNullStreams;
    try { proc = helper(); } catch (e) { return reject(e as Error); }
    const timer = setTimeout(() => {
      const i = waiting.findIndex(w => w.timer === timer);
      if (i >= 0) waiting.splice(i, 1);
      proc.kill();
      reject(new Error('The screen helper did not answer in time'));
    }, timeoutMs);
    waiting.push({ resolve, reject, timer });
    proc.stdin.write(JSON.stringify(cmd) + '\n');
  });
}

/** For tests and shutdown. */
export function stopScreenHelper() { child?.kill(); stopHelper('Stopped'); }

function describe(action: string, r: Record<string, unknown>): string {
  if (r.ok === false) {
    const permission = r.permission === 'accessibility'
      ? ' Turn on Girru under System Settings › Privacy & Security › Accessibility.' : '';
    return `Could not do it: ${String(r.error ?? 'unknown problem')}.${permission}`;
  }
  if (action === 'elements') {
    const rows = (r.elements as Array<Record<string, unknown>> | undefined) ?? [];
    const lines = rows.map(e => `#${e.id} ${e.role} "${e.label}"${e.value !== undefined ? ` = "${e.value}"` : ''}`);
    return [
      `${r.app} — ${r.window || 'front window'} (${r.count} items, ${r.ms} ms)`,
      ...lines,
      rows.length ? 'Act with press {id} or set_text {id, text}. Numbers are valid until the next list.' : 'Nothing to act on was found. Try another app or a query.',
    ].join('\n');
  }
  if (action === 'apps') return `Open apps: ${(r.apps as string[] | undefined)?.join(', ')}. In front: ${r.front}.`;
  if (r.dry_run) return `Dry run — would ${r.would}. Nothing was done.`;
  return `Done: ${r.did}${r.how ? ` (${r.how})` : ''}.`;
}

export const screenAgentTool: Tool = {
  name: 'screen_agent',
  execClass: true,
  description: `Fast control of apps on this Mac by the names of their buttons, links and fields (macOS only).

Faster and more exact than desktop_control screenshots: ask for the numbered list of what is in the
front window, then act by number.

Typical steps:
  1. open_url {url, app?} or open {app}  – bring the app or page up
  2. elements {app?, query?}             – numbered list (#id role "label"); query narrows it ("search", "play")
  3. set_text {id, text, submit:true}    – fill a field and press Return
  4. press {id}                          – press a button or link
  5. elements again after the page changes (numbers are only valid until the next list)
Other: key {keys:"cmd+l"}, type {text}, scroll {amount:-5 down / 5 up}, apps.
Add dry_run:true to any acting step to see what would happen without doing it.
Never use it to type passwords; password fields are never listed.`,
  input_schema: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: [...ACTIONS], description: 'What to do' },
      app: { type: 'string', description: 'App name, e.g. "Safari", "Google Chrome" (elements: defaults to the front app)' },
      url: { type: 'string', description: 'Web address for open_url (https only)' },
      query: { type: 'string', description: 'elements: only items whose words contain this' },
      max: { type: 'number', description: 'elements: most items to list (5–200, default 120)' },
      id: { type: 'number', description: 'press / set_text: the number from the last elements list' },
      text: { type: 'string', description: 'set_text / type: the text' },
      submit: { type: 'boolean', description: 'set_text: press Return after the text' },
      keys: { type: 'string', description: 'key: a key or shortcut, e.g. "return", "cmd+l", "space"' },
      amount: { type: 'number', description: 'scroll: lines, negative = down' },
      dry_run: { type: 'boolean', description: 'Say what would happen without doing it' },
    },
    required: ['action'],
    examples: [
      { action: 'open_url', url: 'https://www.youtube.com', app: 'Safari' },
      { action: 'elements', app: 'Safari', query: 'search' },
      { action: 'set_text', id: 3, text: 'lofi music', submit: true },
      { action: 'press', id: 12 },
    ],
  },

  async execute(params): Promise<ToolResult> {
    if (!isExecToolsEnabled()) return execToolRefusal('screen_agent');
    if (process.platform !== 'darwin') {
      return { content: [{ type: 'text', text: 'screen_agent works on macOS only for now. Use desktop_control.' }], error: 'unsupported platform' };
    }
    const built = helperCommand(params as Record<string, unknown>);
    if ('error' in built) return { content: [{ type: 'text', text: built.error }], error: built.error };
    const started = Date.now();
    try {
      const r = await ask(built.cmd);
      const text = describe(String(params.action), r);
      return {
        content: [{ type: 'text', text }],
        details: { ms: Date.now() - started },
        ...(r.ok === false ? { error: String(r.error ?? 'failed') } : {}),
      };
    } catch (e) {
      const message = (e as Error).message;
      return { content: [{ type: 'text', text: `Screen control failed: ${message}` }], error: message };
    }
  },
};
