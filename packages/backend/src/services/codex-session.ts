/**
 * One Codex conversation over one connection (`codex app-server` on stdin/stdout): the program starts once and each
 * step of a reply is one turn that sends only what is new. Protocol only; the process belongs to the caller.
 *
 * Codex reads the person's own config here (there is no switch to ignore it, as `codex exec` has), so nothing is sent
 * before it is proven that none of it takes part: every MCP server is off by name, the sandbox is read-only, and nothing
 * can ask for more. Whatever it does ask for is refused. A turn whose end was not seen is an error, never sent again.
 */
import type { SubscriptionUsage } from './subscription-report.js';

/** What the start line must switch off; an older Codex that does not know one of them refuses to start, which is fine. */
const OFF = ['shell_tool', 'unified_exec', 'plugins', 'skill_mcp_dependency_install', 'hooks', 'apps', 'computer_use', 'browser_use', 'browser_use_external', 'in_app_browser', 'multi_agent'];
export const codexSessionArgs = (): string[] => ['app-server', ...OFF.flatMap((name) => ['--disable', name]),
  '-c', 'web_search="disabled"', '-c', 'notify=[]', '-c', 'developer_instructions=""'];

const LINE_MAX = 8 * 1024 * 1024, TEXT_MAX = 1024 * 1024;
export const CODEX_SETUP_MS = 20_000;
/** Work of Codex itself that must not happen in this mode. */
const OWN_WORK = new Set(['commandExecution', 'mcpToolCall', 'dynamicToolCall', 'collabAgentToolCall', 'subAgentActivity', 'webSearch']);

export interface CodexSessionOptions {
  cwd: string; model?: string; effort?: 'low' | 'high';
  /** Writes one line to the program. */
  write(line: string): void;
}
interface Turn { id?: string; texts: string[]; size: number; before: Map<string, any[]>; done(error?: Error): void }
type Totals = { input: number; cached: number; output: number };

const int = (v: unknown): number | null => (Number.isSafeInteger(v) && (v as number) >= 0 ? v as number : null);
const limitReached = (e: any) => ['usageLimitExceeded', 'rateLimitExceeded', 'sessionBudgetExceeded'].includes(e?.codexErrorInfo);

export class CodexSession {
  #o: CodexSessionOptions; #next = 0; #buffer = ''; #thread = ''; #turn: Turn | null = null; #failed: Error | null = null;
  #waiting = new Map<number, { ok(v: any): void; no(e: Error): void }>();
  #totals: Totals = { input: 0, cached: 0, output: 0 }; #settled: Totals = { input: 0, cached: 0, output: 0 }; #reported = false;
  constructor(options: CodexSessionOptions) { this.#o = options; }

  /** What the program printed. A line that is not JSON, or an endless one, ends the session. */
  feed(chunk: string): void {
    if (this.#failed) return;
    this.#buffer += chunk;
    for (let at = this.#buffer.indexOf('\n'); at >= 0 && !this.#failed; at = this.#buffer.indexOf('\n')) {
      const line = this.#buffer.slice(0, at); this.#buffer = this.#buffer.slice(at + 1);
      if (!line.trim()) continue;
      let message: any; try { message = JSON.parse(line); } catch { this.fail(Error('cli_failed')); return; }
      if (message && typeof message === 'object') this.#take(message);
    }
    if (this.#buffer.length > LINE_MAX) this.fail(Error('cli_failed'));
  }

  /** Ends everything that waits; also called when the program is gone. */
  fail(error: Error): void {
    if (this.#failed) return;
    this.#failed = error; this.#buffer = '';
    for (const w of this.#waiting.values()) w.no(error);
    this.#waiting.clear(); this.#turn?.done(error);
  }

  #send(row: object) { if (this.#failed) throw this.#failed; this.#o.write(`${JSON.stringify(row)}\n`); }
  #call(method: string, params: object): Promise<any> {
    return new Promise((ok, no) => {
      const id = ++this.#next; this.#waiting.set(id, { ok, no });
      try { this.#send({ id, method, params }); } catch (e) { this.#waiting.delete(id); no(e as Error); }
    });
  }

  /** Before anything is sent to a model: the settings are read, every MCP server is switched off, and the result is checked. */
  async open(): Promise<void> {
    await this.#call('initialize', { clientInfo: { name: 'girru', title: 'Girru', version: '1' }, capabilities: null });
    this.#send({ method: 'initialized' });
    const config = (await this.#call('config/read', { includeLayers: false, cwd: this.#o.cwd }))?.config;
    if (!config || typeof config !== 'object' || config.notify?.length || config.developer_instructions) throw Error('codex_session_unsafe');
    const servers = Object.keys(config.mcp_servers ?? {});
    const started = await this.#call('thread/start', {
      cwd: this.#o.cwd, approvalPolicy: 'never', sandbox: 'read-only', ephemeral: true, ...(this.#o.model ? { model: this.#o.model } : {}),
      // An empty list would change nothing (settings are merged), so each one is switched off by its name.
      ...(servers.length ? { config: { mcp_servers: Object.fromEntries(servers.map((name) => [name, { enabled: false }])) } } : {}),
    });
    const id = started?.thread?.id;
    if (typeof id !== 'string' || !id || started.modelProvider !== 'openai' || started.approvalPolicy !== 'never' || started.sandbox?.type !== 'readOnly' || started.sandbox.networkAccess !== false) throw Error('codex_session_unsafe');
    let cursor: string | null = null;
    for (let page = 0; page < 20; page++) {
      const list: any = await this.#call('mcpServerStatus/list', { threadId: id, ...(cursor ? { cursor } : {}) });
      if (!Array.isArray(list?.data) || list.data.some((s: any) => s?.runtimeStatus !== 'disabled')) throw Error('codex_session_unsafe');
      cursor = typeof list.nextCursor === 'string' && list.nextCursor ? list.nextCursor : null;
      if (!cursor) { this.#thread = id; return; }
    }
    throw Error('codex_session_unsafe');
  }

  /** One turn. `usage` is called only when Codex counted this turn itself. */
  async turn(text: string, images: readonly string[] = [], usage?: (u: SubscriptionUsage) => void): Promise<string> {
    if (this.#failed) throw this.#failed;
    if (!this.#thread || this.#turn) throw Error('cli_failed');
    this.#reported = false;
    const turn: Turn = { texts: [], size: 0, before: new Map(), done: () => {} };
    const ended = new Promise<void>((ok, no) => { turn.done = (e) => (e ? no(e) : ok()); });
    ended.catch(() => {}); // it may end before it is waited for
    this.#turn = turn;
    try {
      const started = await this.#call('turn/start', { threadId: this.#thread, input: [{ type: 'text', text, text_elements: [] }, ...images.map((path) => ({ type: 'localImage', path }))], ...(this.#o.effort ? { effort: this.#o.effort } : {}) });
      if (typeof started?.turn?.id !== 'string' || !started.turn.id) throw Error('cli_failed');
      turn.id = started.turn.id;
      // What came before the answer to "start" counts only when it names this turn.
      for (const row of turn.before.get(started.turn.id) ?? []) this.#event(row);
      turn.before.clear();
      await ended;
      const answer = turn.texts.join('\n\n').trim();
      if (!answer) throw Error('cli_failed');
      return answer;
    } catch (error) {
      // After a turn that did not end well it is not known what Codex still holds: this session takes no further one.
      this.fail(error as Error); throw error;
    } finally {
      this.#turn = null;
      const now = this.#totals, was = this.#settled; this.#settled = { ...now };
      const input = now.input - was.input, cached = now.cached - was.cached, output = now.output - was.output;
      if (this.#reported && cached <= input) usage?.({ tokensIn: input - cached, tokensCached: cached, tokensOut: output });
    }
  }

  #take(row: any): void {
    if (row.method === undefined) {
      const w = this.#waiting.get(row.id); if (!w) return;
      this.#waiting.delete(row.id);
      if (row.error) w.no(Error('cli_failed')); else w.ok(row.result);
      return;
    }
    if (row.id !== undefined) { // Codex asks for something: always refused, whatever it is.
      try {
        if (row.method === 'item/commandExecution/requestApproval' || row.method === 'item/fileChange/requestApproval') this.#send({ id: row.id, result: { decision: 'decline' } });
        else this.#send({ id: row.id, error: { code: -32601, message: 'Not available here.' } });
      } catch { /* the session is gone */ }
      return;
    }
    const p = row.params, turn = this.#turn;
    if (!turn || !p || p.threadId !== this.#thread) return;
    const id = p.turnId ?? p.turn?.id;
    if (typeof id !== 'string') return;
    if (turn.id === undefined) { const list = turn.before.get(id) ?? []; if (list.length < 2000 && turn.before.size < 8) { list.push(row); turn.before.set(id, list); } else this.fail(Error('cli_failed')); return; }
    if (id === turn.id) this.#event(row);
  }

  #event({ method, params: p }: any): void {
    const turn = this.#turn; if (!turn) return;
    if (method === 'item/started' || method === 'item/completed') {
      if (OWN_WORK.has(p.item?.type)) { this.fail(Error('cli_failed')); return; }
      if (method === 'item/completed' && p.item?.type === 'agentMessage' && typeof p.item.text === 'string') {
        turn.size += p.item.text.length; if (turn.size > TEXT_MAX) { this.fail(Error('cli_failed')); return; }
        turn.texts.push(p.item.text);
      }
    } else if (method === 'thread/tokenUsage/updated') {
      // Running totals of the whole conversation: a repeated or late one adds nothing, and a missing number is not a zero.
      const t = p.tokenUsage?.total, input = int(t?.inputTokens), cached = int(t?.cachedInputTokens), output = int(t?.outputTokens);
      if (input === null || cached === null || output === null) return;
      const now = this.#totals;
      if (input < now.input || cached < now.cached || output < now.output) return;
      if (input > this.#settled.input || output > this.#settled.output) this.#reported = true;
      this.#totals = { input, cached, output };
    } else if (method === 'error') {
      if (p.willRetry !== true) turn.done(Error(limitReached(p.error) ? 'cli_usage_limit' : 'cli_failed'));
    } else if (method === 'turn/completed') {
      if (p.turn?.status === 'completed') turn.done();
      else turn.done(Error(limitReached(p.turn?.error) ? 'cli_usage_limit' : 'cli_failed'));
    }
  }
}

/** What is new since the last step. A prompt that does not continue the last one is sent whole. */
export const newPart = (before: string, now: string): string => (before && now.startsWith(before) && now.length > before.length ? now.slice(before.length) : now);
