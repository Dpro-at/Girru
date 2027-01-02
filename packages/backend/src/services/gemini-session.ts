/**
 * One Antigravity conversation over one start: its stream-json input runs one turn per line in the same conversation.
 * Same start line and same rules as a single call: plan mode, sandbox, no tool of its own. Protocol only.
 * Every result carries the number of its turn (`num_turns`: 1, 2, …) and the running token totals of the conversation.
 */
import { geminiUsage, type SubscriptionUsage } from './subscription-report.js';

const LINE_MAX = 4 * 1024 * 1024, TEXT_MAX = 1024 * 1024;
const NOTE = 'Use no native tools, MCP, files, browser, shell, agents or schedules. Return only the requested text/JSON. Girru executes its own tools separately.\n';

export class GeminiSession {
  #write: (line: string) => void; #buffer = ''; #failed: Error | null = null; #ready = false; #conversation = ''; #turns = 0;
  #totals: SubscriptionUsage = { tokensIn: 0, tokensCached: 0, tokensOut: 0 };
  #turn: { ok(text: string): void; no(e: Error): void; usage?: (u: SubscriptionUsage) => void } | null = null;
  constructor(options: { write(line: string): void }) { this.#write = options.write; }

  feed(chunk: string): void {
    if (this.#failed) return;
    if (this.#buffer.length + chunk.length > 2 * LINE_MAX) { this.fail(Error('cli_failed')); return; }
    this.#buffer += chunk;
    for (let at = this.#buffer.indexOf('\n'); at >= 0 && !this.#failed; at = this.#buffer.indexOf('\n')) {
      const line = this.#buffer.slice(0, at); this.#buffer = this.#buffer.slice(at + 1);
      if (!line.trim()) continue;
      let row: any; try { row = line.length > LINE_MAX ? null : JSON.parse(line); } catch { row = null; }
      if (!row || typeof row !== 'object') { this.fail(Error('cli_failed')); return; }
      this.#take(row);
    }
    if (this.#buffer.length > LINE_MAX) this.fail(Error('cli_failed'));
  }
  fail(error: Error): void { if (this.#failed) return; this.#failed = error; this.#buffer = ''; const t = this.#turn; this.#turn = null; t?.no(error); }

  /** `usage` is called only when Antigravity counted this turn itself. */
  turn(text: string, usage?: (u: SubscriptionUsage) => void): Promise<string> {
    return new Promise((ok, no) => {
      if (this.#failed || this.#turn) { no(this.#failed ?? Error('cli_failed')); return; }
      this.#turn = { ok, no, usage }; this.#turns++;
      try { this.#write(`${JSON.stringify({ event: 'user', message: { content: NOTE + text } })}\n`); } catch (e) { this.fail(e as Error); }
    });
  }

  #take(row: any): void {
    if (row.event === 'init') { if (this.#ready || row.init?.permission_mode !== 'request-review') this.fail(Error('cli_failed')); else this.#ready = true; return; }
    if (row.event === 'step_update') { if (row.step_update?.step_type === 'tool') this.fail(Error('cli_failed')); return; }
    if (row.event !== 'result') return;
    const r = row.result, turn = this.#turn, id = r?.conversation_id;
    // A result nobody waits for, a repeated one of an earlier turn, or one of another conversation: it is no longer clear what belongs where.
    if (!turn || !this.#ready || r?.num_turns !== this.#turns || r.status !== 'SUCCESS' || r.error || r.finished_reason || typeof r.response !== 'string' || !r.response.trim() || r.response.length > TEXT_MAX
      || typeof id !== 'string' || !id || (this.#conversation && id !== this.#conversation)) { this.fail(Error('cli_failed')); return; }
    this.#conversation = id;
    const now = geminiUsage(r.usage), was = this.#totals;
    if (now && now.tokensIn >= was.tokensIn && now.tokensCached >= was.tokensCached && now.tokensOut >= was.tokensOut) {
      this.#totals = now;
      if (now.tokensIn > was.tokensIn || now.tokensCached > was.tokensCached || now.tokensOut > was.tokensOut) turn.usage?.({ tokensIn: now.tokensIn - was.tokensIn, tokensCached: now.tokensCached - was.tokensCached, tokensOut: now.tokensOut - was.tokensOut });
    }
    this.#turn = null; turn.ok(r.response.trim());
  }
}
