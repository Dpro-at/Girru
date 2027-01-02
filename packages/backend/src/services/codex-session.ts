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

/** Settings of the person that may stay: they say nothing about where a message goes or what is added to it, or are
 * switched off or set again here. Any other one (an address, a provider, telemetry, instructions, a new name) means
 * the connection is not used. */
const HARMLESS = new Set(['mcp_servers', 'hooks', 'plugins', 'marketplaces', 'notify', 'service_tier', 'approval_policy', 'sandbox_mode', 'sandbox_workspace_write', 'projects', 'desktop', 'tui', 'notice', 'history', 'file_opener', 'hide_agent_reasoning', 'check_for_update_on_startup', 'cli_auth_credentials_store', 'mcp_oauth_credentials_store', 'web_search']);
/** `chosen`: what the chat itself picked; without it the person's own default would apply unseen. */
export function harmlessSettings(layers: unknown, chosen: { model?: string; effort?: string }): boolean {
  if (!Array.isArray(layers)) return false;
  return layers.every((layer) => {
    if (layer?.name?.type === 'sessionFlags') return true; // Girru's own start line
    if (!layer?.config || typeof layer.config !== 'object') return false;
    return Object.entries(layer.config as Record<string, unknown>).every(([key, value]) => HARMLESS.has(key)
      || (key === 'model' && !!chosen.model) || (key === 'model_reasoning_effort' && !!chosen.effort)
      || (key === 'features' && !!value && typeof value === 'object' && !Array.isArray(value) && Object.entries(value).every(([name, on]) => on === false || OFF.includes(name))));
  });
}

/** The settings as they really apply, whatever the list of their sources says: Codex's own address and provider, nothing
 * that reports elsewhere, no added instructions. A new default address of a later Codex also means "not used". */
export function standardSettings(config: any): boolean {
  if (!config || typeof config !== 'object') return false;
  const unset = (v: unknown) => v === undefined || v === null || v === '' || (typeof v === 'object' && !Object.keys(v as object).length);
  return ['notify', 'developer_instructions', 'instructions', 'model_instructions_file', 'openai_base_url', 'model_providers', 'otel', 'profile'].every((key) => unset(config[key]))
    && (unset(config.model_provider) || config.model_provider === 'openai')
    && (unset(config.chatgpt_base_url) || config.chatgpt_base_url === 'https://chatgpt.com/backend-api/');
}

const LINE_MAX = 4 * 1024 * 1024, TEXT_MAX = 1024 * 1024;
export const CODEX_SETUP_MS = 20_000;
/** Work of Codex itself that must not happen in this mode. */
const OWN_WORK = new Set(['commandExecution', 'fileChange', 'mcpToolCall', 'dynamicToolCall', 'collabAgentToolCall', 'subAgentActivity', 'webSearch']);

export interface CodexSessionOptions {
  cwd: string; model?: string; effort?: 'low' | 'high';
  /** Writes one line to the program. */
  write(line: string): void;
}
interface Turn { id?: string; ended: boolean; texts: Map<unknown, { text: string; final: boolean }>; size: number; queued: number; before: Map<string, any[]>; done(error?: Error): void }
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
    if (this.#buffer.length + chunk.length > 2 * LINE_MAX) { this.fail(Error('cli_failed')); return; }
    this.#buffer += chunk;
    for (let at = this.#buffer.indexOf('\n'); at >= 0 && !this.#failed; at = this.#buffer.indexOf('\n')) {
      const line = this.#buffer.slice(0, at); this.#buffer = this.#buffer.slice(at + 1);
      if (!line.trim()) continue;
      if (line.length > LINE_MAX) { this.fail(Error('cli_failed')); return; }
      let message: any; try { message = JSON.parse(line); } catch { this.fail(Error('cli_failed')); return; }
      if (message && typeof message === 'object') this.#take(message, line.length);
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
    const read = await this.#call('config/read', { includeLayers: true, cwd: this.#o.cwd }), config = read?.config;
    if (!standardSettings(config) || !harmlessSettings(read.layers, this.#o)) throw Error('codex_session_unsafe');
    const servers = Object.keys(config.mcp_servers ?? {});
    const started = await this.#call('thread/start', {
      cwd: this.#o.cwd, approvalPolicy: 'never', sandbox: 'read-only', ephemeral: true, serviceTier: 'default', ...(this.#o.model ? { model: this.#o.model } : {}),
      // An empty list would change nothing (settings are merged), so each one is switched off by its name.
      ...(servers.length ? { config: { mcp_servers: Object.fromEntries(servers.map((name) => [name, { enabled: false }])) } } : {}),
    });
    const id = started?.thread?.id;
    if (typeof id !== 'string' || !id || started.modelProvider !== 'openai' || started.approvalPolicy !== 'never' || started.sandbox?.type !== 'readOnly' || started.sandbox.networkAccess !== false || (started.serviceTier ?? 'default') !== 'default' || (this.#o.model && started.model !== this.#o.model)) throw Error('codex_session_unsafe');
    let cursor: string | null = null; const off = new Set<string>();
    for (let page = 0; page < 20; page++) {
      const list: any = await this.#call('mcpServerStatus/list', { threadId: id, ...(cursor ? { cursor } : {}) });
      if (!Array.isArray(list?.data) || list.data.some((s: any) => s?.runtimeStatus !== 'disabled')) throw Error('codex_session_unsafe');
      for (const s of list.data) off.add(s.name);
      cursor = typeof list.nextCursor === 'string' && list.nextCursor ? list.nextCursor : null;
      if (!cursor) { if (servers.some((name) => !off.has(name))) break; this.#thread = id; return; } // every known one was reported
    }
    throw Error('codex_session_unsafe');
  }

  /** One turn. `usage` is called only when Codex counted this turn itself. */
  async turn(text: string, images: readonly string[] = [], usage?: (u: SubscriptionUsage) => void): Promise<string> {
    if (this.#failed) throw this.#failed;
    if (!this.#thread || this.#turn) throw Error('cli_failed');
    this.#reported = false;
    const turn: Turn = { ended: false, texts: new Map(), size: 0, queued: 0, before: new Map(), done: () => {} };
    const ended = new Promise<void>((ok, no) => { turn.done = (e) => { turn.ended = true; if (e) no(e); else ok(); }; });
    ended.catch(() => {}); // it may end before it is waited for
    this.#turn = turn;
    try {
      const started = await this.#call('turn/start', { threadId: this.#thread, input: [{ type: 'text', text, text_elements: [] }, ...images.map((path) => ({ type: 'localImage', path }))], ...(this.#o.effort ? { effort: this.#o.effort } : {}) });
      if (typeof started?.turn?.id !== 'string' || !started.turn.id) throw Error('cli_failed');
      turn.id = started.turn.id;
      // What came before the answer to "start" counts only when it names this turn.
      for (const row of turn.before.get(started.turn.id) ?? []) { if (this.#failed) break; this.#event(row); }
      turn.before.clear();
      await ended;
      // Remarks on the way are not the answer when Codex marks which message is.
      const said = [...turn.texts.values()], final = said.filter((m) => m.final);
      const answer = (final.length ? final : said).map((m) => m.text).join('\n\n').trim();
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

  #take(row: any, size: number): void {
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
    if (turn.id === undefined) { const list = turn.before.get(id) ?? []; turn.queued += size; if (list.length < 2000 && turn.before.size < 8 && turn.queued <= LINE_MAX) { list.push(row); turn.before.set(id, list); } else this.fail(Error('cli_failed')); return; }
    if (id === turn.id) this.#event(row);
  }

  #event({ method, params: p }: any): void {
    const turn = this.#turn; if (!turn || turn.ended) return; // what follows the end does not belong to the answer
    if (method === 'item/started' || method === 'item/completed') {
      if (OWN_WORK.has(p.item?.type)) { this.fail(Error('cli_failed')); return; }
      if (method === 'item/completed' && p.item?.type === 'agentMessage' && typeof p.item.text === 'string') {
        const key = typeof p.item.id === 'string' && p.item.id ? p.item.id : Symbol('no id'); if (turn.texts.has(key)) return; // the same message told twice
        turn.size += p.item.text.length; if (turn.size > TEXT_MAX) { this.fail(Error('cli_failed')); return; }
        turn.texts.set(key, { text: p.item.text, final: p.item.phase === 'final_answer' });
      }
    } else if (method === 'thread/tokenUsage/updated') {
      // Running totals of the whole conversation: a repeated or late one adds nothing, and a missing number is not a zero.
      const t = p.tokenUsage?.total, input = int(t?.inputTokens), cached = int(t?.cachedInputTokens), output = int(t?.outputTokens);
      if (input === null || cached === null || output === null || cached > input) return;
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
