/**
 * Chat runs that outlive the page (CHAT-REBUILD-01).
 *
 * A run is one assistant turn in a saved conversation. It starts on a POST,
 * keeps going when the browser tab closes or reloads, and numbers every
 * event it produces so a client can (re)attach at any point with
 * `after=<seq>`. Stop aborts the turn and keeps what was written so far,
 * marked "stopped". When the run ends its turn is stored with its work
 * (reasoning, tool calls, text) and kept in memory a few minutes for late
 * readers.
 *
 * The turn itself is the same code as POST /api/chat (executeChatTurn): the
 * run hands it a reply whose raw stream feeds the run's event log, so agent
 * resolution, prompt, memory drawers, tool grants and approvals are
 * identical.
 */

import { PROVIDER_CODES } from '../llm/provider-registry.js';
import { EventEmitter } from 'node:events';
import type { FastifyReply } from 'fastify';
import { addAssistantMessage, type ToolCallPart, type TurnPart, type TurnStatus } from '../repositories/chat-conversations.js';
import { vaultRunSecrets } from './chat-secrets.js';
import { chunkText } from './chat-sse.js';
import { ownTagLength, runStopText } from './chat-reply-text.js';
import { hideOpenSecret, redactImportText } from '../memory/import/redact.js';
import { q } from '../repositories/sql-steps.js';
import { storeP8Enabled } from './store-p8.js';
import { unbackedClaimText, unbackedFileClaims } from './claim-check.js';

/** CHAT-BUILD-01 stage 5: how often a running reply sends its live preview. */
export const PREVIEW_MS = 250;
/** Characters of the newest text a preview shows (the full reply comes with the checked events at the end). */
export const PREVIEW_CHARS = 16_000;
/**
 * Text for the live preview, scanned whole; the caller cuts it. A quoted value not closed yet goes first: a rule that
 * takes only its first word, quote included, would leave the rest without a sign that it is one.
 */
const liveText = (text: string): string => redactImportText(hideOpenSecret(text)).text;
/**
 * The live preview of text written so far: secrets redacted, and the last
 * unfinished word held back so a half-written key never shows. Scanned whole:
 * a value whose name was cut off is not recognised. A quoted value still being
 * written is hidden until it is closed. Never stored;
 * the checked events replace it when the reply ends.
 */
export function previewText(text: string): string {
  let cut = text.length;
  while (cut > 0 && !/\s/.test(text[cut - 1])) cut--; // from the end: a search from the start gets slow on a long text without spaces
  return liveText(text.slice(0, cut)).slice(-PREVIEW_CHARS);
}

/** CHAT-LIVE-01: steps one live preview lists (the newest ones). */
export const PREVIEW_STEPS = 12;
/**
 * A step's input as it is shown: scanned whole, then cut, since a value without its closing quote is not recognised.
 * The preview runs several times a second, so an input is scanned once.
 */
const shownInputs = new WeakMap<object, { raw: string; shown: string }>();
function shownInput(call: { input?: unknown }): string {
  const raw = String(call.input ?? ''), known = shownInputs.get(call);
  if (known?.raw === raw) return known.shown;
  const shown = liveText(raw).slice(0, 300);
  shownInputs.set(call, { raw, shown });
  return shown;
}
const PLAN_TOOL = 'plan_steps';
const LIVE_HIDDEN = new Set([PLAN_TOOL]);
type LiveStep = { name: string; input: string; done: boolean; failed: boolean; ms?: number };
type LivePlanStep = { title: string; status: string; parent?: number };
/**
 * CHAT-LIVE-01 (LW1/LW3): what the reply is doing, for the live preview only:
 * its tool steps (inputs redacted and short) and its newest plan. Never
 * stored and never numbered; the checked events replace it at the end.
 */
export function liveWork(parts: readonly TurnPart[]): { steps?: LiveStep[]; plan?: LivePlanStep[] } {
  const calls = parts.flatMap((p) => (p.kind === 'tools' ? p.calls : []));
  const steps = calls.filter((c) => !LIVE_HIDDEN.has(c.name)).slice(-PREVIEW_STEPS).map((c) => ({
    name: c.name.slice(0, 64), input: shownInput(c), done: c.output !== undefined, failed: c.isError === true, ...(Number.isFinite(c.ms) ? { ms: c.ms } : {}),
  }));
  let plan: LivePlanStep[] | undefined, newest: unknown[] = [];
  for (const c of calls) {
    if (c.name !== PLAN_TOOL || c.isError) continue;
    let raw: unknown; try { raw = JSON.parse(String(c.input ?? '')); } catch { continue; }
    const list = (raw as { steps?: unknown })?.steps;
    if (!Array.isArray(list) || !list.length) continue;
    newest = list;
  }
  if (newest.length) {
    plan = newest.slice(0, 20).filter((x) => x && typeof x === 'object' && typeof (x as { title?: unknown }).title === 'string').map((x: any) => ({
      title: liveText(String(x.title).replace(/\s+/g, ' ').trim()).slice(0, 120),
      status: ['pending', 'active', 'done', 'skipped'].includes(x.status) ? x.status : 'pending',
      ...(Number.isInteger(x.parent) && x.parent > 0 ? { parent: x.parent } : {}),
    }));
  }
  return { ...(steps.length ? { steps } : {}), ...(plan?.length ? { plan } : {}) };
}

export type { AgentRunFrame as RunFrame, AgentRunEvent as RunEvent } from '../agent/contracts/events.js';
import type { AgentRunFrame as RunFrame, AgentRunEvent as RunEvent } from '../agent/contracts/events.js';
export type RunStatus = 'running' | TurnStatus;

/** Notices a turn may show (CHAT-BUILD-01). */
export const NOTICE_SUMMARY_CHARS = 2400;
export const NOTICE_CODES = new Set(['rate_limited', 'claude_key_missing', 'local_model_slow', 'injection', 'summarized', 'plan_limit', 'images_not_seen', 'not_signed_in', 'run_stopped', 'claim_unchecked']);
export { PROVIDER_CODES };
/** Notices kept with the stored reply (CH10): the owner sees them again when the chat opens. */
const KEPT_NOTICES = new Set(['injection', 'summarized', 'plan_limit', 'images_not_seen', 'not_signed_in', 'run_stopped', 'claim_unchecked']);
/** Runs one user may have running at the same time. */
export const MAX_RUNNING_PER_USER = 3;
/** How long a finished run stays attachable in memory. */
export const FINISHED_TTL_MS = 10 * 60_000;
/** Events kept per run; older text/reasoning deltas are merged once over it. */
export const MAX_EVENTS = 20_000;
/** Stored answer text cap (the stream itself is not cut). */
export const MAX_ANSWER_CHARS = 1_000_000;

/** Untaken messages of others come back through the owner's window: they stay marked as not the owner's words. */
const foreignTexts = new Map<string, string[]>();
function rememberForeign(sessionId: string, text: string) { const l = foreignTexts.get(sessionId) ?? []; l.push(text); foreignTexts.set(sessionId, l.slice(-50)); }
export const holdsForeignText = (sessionId: string, message: string): boolean => (foreignTexts.get(sessionId) ?? []).some((t) => message.includes(t));

export class ChatRun {
  /** Only checked frames are visible to SSE readers. */
  readonly events: RunEvent[] = [];
  private readonly pendingEvents: RunEvent[] = [];
  private bufferedChars = 0;
  private published = false;
  readonly parts: TurnPart[] = [];
  /** CHAT-PRO-02 I: the agent writing this reply (null = the conversation's agent). */
  agentId: string | null = null;
  status: RunStatus = 'running';
  answer = '';
  readonly startedAt: number;
  /** M44: when this reply last started or finished a tool step (the lead reads it to tell working from stuck). */
  lastStepAt: number;
  endedAt?: number;
  readonly emitter = new EventEmitter();
  /** Fires 'close' on the fake response: the turn's own abort path stops model calls and tools. */
  readonly raw: FakeRaw;
  private seq = 0;
  private stopRequested = false;
  private reasoningFrom?: number;
  private openReasoning?: Extract<TurnPart, { kind: 'reasoning' }>;
  private readonly clock: () => number;

  constructor(readonly id: string, readonly userId: string, readonly sessionId: string, now: number, clock: () => number = Date.now) {
    this.startedAt = now;
    this.lastStepAt = now;
    this.clock = clock;
    this.emitter.setMaxListeners(50);
    this.raw = new FakeRaw((frame) => this.push(frame));
  }

  get stopping() { return this.stopRequested; }

  /** CHAT-BUILD-01 stage 5 (CH10 Steer now): messages the owner sent while the agent works; the loop takes them at its next step. */
  private steers: string[] = [];
  private steerStep = 0;
  /** False as soon as somebody else's words (another agent, Girru) joined this reply: then it is no longer only the owner speaking. */
  onlyOwner = true;
  private foreign = new Set<string>();
  steer(text: string, byOwner = false): boolean {
    if (this.status !== 'running' || this.stopRequested || this.steers.length >= 5) return false;
    if (!byOwner) { this.onlyOwner = false; this.foreign.add(text); }
    this.steers.push(text);
    return true;
  }
  /**
   * APPROVAL-IN-CHAT-01: an approval asked by work this reply started outside its own model loop (an agent it handed a
   * task to) shows as a card in this chat too, not only on the Approvals page. Same gate text as the registry's, so the
   * card is bound to the stored request's id and tool; shown once per request.
   */
  private cardStep = 100000;
  approvalCard(approvalId: string, toolName: string, by?: string | null) {
    if (this.status !== 'running' || !/^[A-Za-z0-9-]{8,64}$/.test(approvalId) || !/^[A-Za-z0-9_.:-]{1,128}$/.test(toolName)) return;
    if (this.parts.some((p) => p.kind === 'tools' && p.calls.some((c) => c.approvalId === approvalId))) return;
    const step = ++this.cardStep, id = `approval-${approvalId}`;
    this.push({ type: 'tool_start', step, tools: [{ id, name: toolName, input: JSON.stringify(by ? { by } : {}) }] });
    this.push({ type: 'tool_result', step, results: [{ id, name: toolName, output: `Waiting for owner approval: "${toolName}" was NOT run. Approval request ${approvalId} is pending; the owner decides it here or in Approvals.` }] });
  }
  /** True when the owner's messages wait for the next step. */
  hasSteers(): boolean { return this.steers.length > 0; }
  /** Called by the model loop before each step: the waiting steer messages (shown in the reply, sent to the model). */
  takeSteers(): string[] {
    if (!this.steers.length) return [];
    const taken = this.steers.splice(0);
    const step = ++this.steerStep;
    for (const text of taken) { this.parts.push({ kind: 'steer', text, step }); this.emit({ type: 'steer', content: text, step }); }
    return taken;
  }
  /** A notice from outside the turn's stream (a tool result that tried to give orders). */
  notice(code: string, text?: string) { this.push({ type: 'notice', code, ...(text ? { text } : {}) }); }
  /** AVATAR-MAKE-01: pictures the agent shows in its reply (images saved with this chat), kept with the reply like the owner's own. */
  images(list: readonly { id: string; type: string; name: string }[]) {
    if (this.status !== 'running' || this.published || !list.length) return;
    const images = list.slice(0, 8).map(i => ({ id: i.id, type: i.type, name: i.name }));
    this.parts.push({ kind: 'images', images });
    this.emit({ type: 'images', images });
  }

  /** Adds one frame from the turn; frames after the end are ignored. */
  push(frame: RunFrame) {
    if (this.status !== 'running' || this.published || this.error === 'content_limit') return;
    const size = JSON.stringify(frame).length;
    if (this.bufferedChars + size > MAX_ANSWER_CHARS * 4) { this.error = 'content_limit'; this.requestStop(); return; }
    this.bufferedChars += size;
    const type = frame.type === undefined && typeof frame.content === 'string' ? 'text' : String(frame.type);
    if (type === 'done' || (frame.done === true && type === 'text')) {
      if (type === 'text' && frame.content) this.addText('text', String(frame.content));
      return; // the run's own 'end' event closes the stream
    }
    if (type === 'error') { this.error = ['model_unavailable', 'local_model_missing', 'lmstudio_not_running', 'usage_limit', 'subscription_org_blocked', ...PROVIDER_CODES].includes(String(frame.code)) ? String(frame.code) : 'failed'; return; }
    if (type === 'text' || type === 'reasoning') {
      const content = typeof frame.content === 'string' ? frame.content : '';
      if (!content) return;
      this.addText(type, content);
      return;
    }
    if (type === 'tool_start' || type === 'tool_result') { this.addTools(type, frame); this.previewSoon(); return; }
    // CHAT-BUILD-01: notices (rate limit wait, key missing) are shown, never stored as answer text.
    if (type === 'notice' && NOTICE_CODES.has(String(frame.code))) {
      const code = String(frame.code);
      // The summary notice carries the summary itself (Read the summary); other notices are one line.
      const text = typeof frame.text === 'string' ? redactImportText(frame.text).text.slice(0, code === 'summarized' ? NOTICE_SUMMARY_CHARS : 300) : undefined;
      if (KEPT_NOTICES.has(code) && !this.parts.some((p) => p.kind === 'notice' && p.code === code)) this.parts.push({ kind: 'notice', code, ...(text ? { text } : {}) });
      this.emit({ type: 'notice', code, ...(Number.isFinite(frame.waitSec) ? { waitSec: Number(frame.waitSec) } : {}), ...(typeof frame.model === 'string' ? { model: frame.model.slice(0, 100) } : {}), ...(text ? { text } : {}) });
      // Events wait until the reply is checked; a wait is only useful while it lasts, so it also goes out live (numbers only).
      if (code === 'rate_limited' && Number.isFinite(frame.waitSec) && !this.published && this.status === 'running') {
        this.waitUntil = this.clock() + Math.max(0, Math.min(600, Number(frame.waitSec))) * 1000;
        this.emitter.emit('preview', this.livePreview());
      }
      return;
    }
    // Unknown frames (provider notes, metadata) are not shown or stored.
  }

  error?: string;

  /** Every event carries `at`: milliseconds since the run started (durations survive a re-attach). */
  private emit(frame: RunFrame) {
    const at = Math.max(0, this.clock() - this.startedAt);
    if (frame.type !== 'reasoning') this.closeReasoning(at);
    const event = { seq: ++this.seq, frame: { ...frame, at } };
    this.pendingEvents.push(event);
    if (this.pendingEvents.length > MAX_EVENTS) this.compact();
  }

  private closeReasoning(at: number) {
    if (this.openReasoning && this.reasoningFrom !== undefined) this.openReasoning.ms = at - this.reasoningFrom;
    this.openReasoning = undefined; this.reasoningFrom = undefined;
  }

  private addText(kind: 'text' | 'reasoning', content: string) {
    const last = this.parts.at(-1);
    if (last && last.kind === kind) last.text += content;
    else {
      const part: TurnPart = { kind, text: content };
      if (part.kind === 'reasoning') { this.reasoningFrom = Math.max(0, this.clock() - this.startedAt); this.openReasoning = part; }
      this.parts.push(part);
    }
    if (kind === 'text') { this.answer += content; this.previewSoon(); }
    this.emit({ type: kind, content });
  }

  /** The newest text part, shown live while the run works (CHAT-BUILD-01 stage 5). */
  private lastPreview = 0;
  /** CHAT-LIVE-01: the newest preview, sent at once to a reader that (re)attaches while the run works. */
  latestPreview?: Record<string, unknown>;
  /** When the model's company may be asked again (it asked to wait); cleared by the next work. */
  private waitUntil?: number;
  /** What a reader sees when it (re)attaches: the newest preview, with the seconds still to wait. */
  livePreview(): Record<string, unknown> | undefined {
    const left = this.waitUntil === undefined ? 0 : Math.ceil((this.waitUntil - this.clock()) / 1000);
    return left > 0 ? { ...(this.latestPreview ?? { type: 'preview', content: '' }), waitSec: left } : this.latestPreview;
  }
  private previewTimer?: ReturnType<typeof setTimeout>;
  private previewSoon() {
    if (this.previewTimer || this.published) return;
    const wait = Math.max(0, PREVIEW_MS - (this.clock() - this.lastPreview));
    this.previewTimer = setTimeout(() => {
      this.previewTimer = undefined;
      if (this.published || this.status !== 'running') return;
      this.waitUntil = undefined;
      const last = this.parts.at(-1);
      const tool = [...this.parts].reverse().find((p): p is Extract<TurnPart, { kind: 'tools' }> => p.kind === 'tools');
      this.latestPreview = { type: 'preview', content: last?.kind === 'text' ? previewText(last.text) : '', ...(tool && last?.kind === 'tools' ? { tool: tool.calls.at(-1)?.name ?? '' } : {}), ...liveWork(this.parts) };
      this.lastPreview = this.clock(); // after the scan, so a slow one is not followed by the next at once
      this.emitter.emit('preview', this.latestPreview);
    }, wait);
    this.previewTimer.unref?.();
  }

  private addTools(type: 'tool_start' | 'tool_result', frame: RunFrame) {
    this.lastStepAt = this.clock();
    const step = Number.isSafeInteger(frame.step) ? (frame.step as number) : 0;
    type ToolsPart = Extract<TurnPart, { kind: 'tools' }>;
    let part = [...this.parts].reverse().find((p): p is ToolsPart => p.kind === 'tools' && p.step === step);
    if (type === 'tool_start') {
      const tools = Array.isArray(frame.tools) ? frame.tools : [];
      const calls: ToolCallPart[] = tools.map((t: any, i: number) => ({
        id: typeof t?.id === 'string' ? t.id : `s${step}-${i}`,
        name: typeof t?.name === 'string' ? t.name : 'tool',
        input: typeof t?.input === 'string' ? t.input : JSON.stringify(t?.input ?? {}),
      }));
      if (!part) { part = { kind: 'tools', step, calls: [] }; this.parts.push(part); }
      part.calls.push(...calls);
      this.emit({ type: 'tool_start', step, tools: calls });
      return;
    }
    const results = Array.isArray(frame.results) ? frame.results : [];
    const out = results.map((r: any, i: number) => {
      const call = part?.calls.find((c: ToolCallPart) => c.id === r?.id) ?? part?.calls[i];
      const output = typeof r?.output === 'string' ? r.output : '';
      // CHAT-BUILD-01 stage 5: a call waiting for the owner carries its approval id, so the chat can show Allow once / Deny.
      // Only the approval gate's own text for this very tool counts (a page cannot make a card for another request);
      // the card also checks the stored request's tool and chat before Allow once.
      const toolName = typeof r?.name === 'string' ? r.name : call?.name ?? '';
      const gate = /^Waiting for owner approval: "([^"]{1,128})" was NOT run\. Approval request ([A-Za-z0-9-]{8,64}) is pending;/.exec(output);
      const approvalId = gate && gate[1] === toolName ? gate[2] : undefined;
      const res = { id: call?.id ?? (typeof r?.id === 'string' ? r.id : `s${step}-${i}`), name: typeof r?.name === 'string' ? r.name : call?.name ?? 'tool',
        output, isError: r?.isError === true, ms: Number.isFinite(r?.ms) ? Number(r.ms) : undefined, ...(approvalId ? { approvalId } : {}) };
      if (call) Object.assign(call, { output: res.output, isError: res.isError, ...(res.ms !== undefined ? { ms: res.ms } : {}), ...(approvalId ? { approvalId } : {}) });
      return res;
    });
    this.emit({ type: 'tool_result', step, results: out });
  }

  /** Over the event cap: merge adjacent text/reasoning deltas (sequence numbers stay). */
  private compact() {
    for (let i = this.pendingEvents.length - 2; i >= 0 && this.pendingEvents.length > MAX_EVENTS * 0.8; i--) {
      const a = this.pendingEvents[i], b = this.pendingEvents[i + 1];
      if ((a.frame.type === 'text' || a.frame.type === 'reasoning') && a.frame.type === b.frame.type) {
        b.frame = { ...b.frame, content: String(a.frame.content) + String(b.frame.content) };
        this.pendingEvents.splice(i, 1);
      }
    }
  }

  /** Check the complete turn before exposing model-controlled bytes. This
   * also catches secrets split across chunks. Unexpected failure drops all.
   */
  async publishChecked(check: typeof vaultRunSecrets = vaultRunSecrets) {
    if (this.published) return;
    try {
      const target = { userId: this.userId, sessionId: this.sessionId, answer: this.answer, parts: this.parts, events: this.pendingEvents };
      await check(target);
      this.answer = target.answer.slice(0, MAX_ANSWER_CHARS);
    } catch {
      this.answer = ''; this.parts.length = 0; this.pendingEvents.length = 0;
      this.error = 'secret_check_failed';
    }
    this.published = true;
    this.seq = 0;
    for (const event of this.pendingEvents) {
      const frames = event.frame.type === 'text' || event.frame.type === 'reasoning'
        ? chunkText(String(event.frame.content ?? ''), 16_000).map(content => ({ ...event.frame, content }))
        : [event.frame];
      for (const frame of frames) {
        const checked = { seq: ++this.seq, frame };
        this.events.push(checked);
        this.emitter.emit('event', checked);
      }
    }
    this.pendingEvents.length = 0;
  }

  /** Ends the run once: emits the closing event and resolves the final status. */
  finish(status: TurnStatus, now: number) {
    if (this.status !== 'running') return;
    this.closeReasoning(now - this.startedAt);
    this.endedAt = now;
    // Steer now: messages the run never took go back to the owner's window, which sends them as the next message (never lost).
    const unused = this.steers.splice(0);
    for (const text of unused) if (this.foreign.has(text)) rememberForeign(this.sessionId, text);
    const event = { seq: ++this.seq, frame: { type: 'end', status, ms: now - this.startedAt, at: now - this.startedAt, ...(this.error ? { code: this.error } : {}), ...(unused.length ? { unusedSteers: unused } : {}) } };
    this.status = status;
    this.events.push(event);
    this.emitter.emit('event', event);
    this.emitter.emit('end');
  }

  /**
   * A reply that starts with the writer's own "[Name]" tag (copied from the named history) is stored and shown without it.
   * Runs before the checked publish, so the tag never reaches a reader.
   */
  stripOwnTag(names: readonly string[]) {
    if (this.published) return;
    const first = this.parts.find((p): p is Extract<TurnPart, { kind: 'text' }> => p.kind === 'text');
    if (!first) return;
    const cut = ownTagLength(first.text, names);
    if (!cut || !this.answer.startsWith(first.text.slice(0, cut))) return;
    first.text = first.text.slice(cut);
    this.answer = this.answer.slice(cut);
    let left = cut;
    for (const event of this.pendingEvents) {
      if (left <= 0) break;
      if (event.frame.type !== 'text') continue;
      const content = String(event.frame.content ?? '');
      const take = Math.min(left, content.length);
      event.frame = { ...event.frame, content: content.slice(take) };
      left -= take;
    }
  }

  /** A reply that did not complete keeps one short reason (unless the turn already gave one). */
  noteStopReason() {
    if (!this.error && !this.stopRequested) return;
    if (this.parts.some((p) => p.kind === 'notice' && p.code === 'run_stopped')) return;
    this.notice('run_stopped', runStopText(this.error, this.stopRequested, this.stoppedBy));
  }

  /** M44: a reply that says it wrote files with no file-writing tool call keeps a notice (claim-check.ts). */
  noteUnbackedClaim() {
    const names = unbackedFileClaims(this.answer, this.parts);
    if (names.length && !this.parts.some((p) => p.kind === 'notice' && p.code === 'claim_unchecked')) this.notice('claim_unchecked', unbackedClaimText(names));
  }

  /** Who asked this run to stop (named in its stop notice); the owner when not said. */
  stoppedBy?: string;

  /** Closes an open thinking part before the turn is stored. */
  settle(now: number) { this.closeReasoning(now - this.startedAt); }

  /** `by`: who stops it when it is not the owner (an agent's name, "the meeting", …); shown in the stop notice. */
  requestStop(by?: string) {
    if (this.status !== 'running' || this.stopRequested) return;
    this.stopRequested = true;
    if (by) this.stoppedBy = by;
    this.raw.close();
  }

  /** Events after `after`; the caller then listens for new ones. */
  since(after: number): RunEvent[] {
    if (after <= 0) return [...this.events];
    const i = this.events.findIndex((e) => e.seq > after);
    return i < 0 ? [] : this.events.slice(i);
  }
}

/**
 * The response object a run hands to executeChatTurn: it parses the SSE
 * `data:` frames the turn writes and drops heartbeats; `close()` stands for
 * the client going away, which every turn path already treats as abort.
 */
export class FakeRaw extends EventEmitter {
  headersSent = false;
  writableEnded = false;
  destroyed = false;
  statusCode = 200;
  constructor(private readonly onFrame: (frame: RunFrame) => void) { super(); }
  writeHead(status: number) { this.statusCode = status; this.headersSent = true; return this; }
  flushHeaders() { this.headersSent = true; }
  setHeader() { return this; }
  getHeader() { return undefined; }
  write(chunk: unknown) {
    if (this.writableEnded) return false;
    if (typeof chunk !== 'string') return true;
    for (const block of chunk.split(/\n\n/)) {
      const data = block.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).replace(/^ /, '')).join('\n');
      if (!data) continue;
      try { const f = JSON.parse(data); if (f && typeof f === 'object' && !Array.isArray(f)) this.onFrame(f); } catch { /* not a frame */ }
    }
    return true;
  }
  end(chunk?: unknown) { if (chunk) this.write(chunk); if (!this.writableEnded) { this.writableEnded = true; this.emit('finish'); } return this; }
  close() { if (!this.destroyed) { this.destroyed = true; this.emit('close'); } }
}

/** A FastifyReply stand-in over a FakeRaw: a refusal before the stream becomes the run's error. */
export function runReply(run: ChatRun): FastifyReply {
  let status = 200;
  const reply: any = {
    raw: run.raw,
    sent: false,
    statusCode: 200,
    header() { return reply; },
    headers() { return reply; },
    code(c: number) { status = c; reply.statusCode = c; return reply; },
    status(c: number) { return reply.code(c); },
    send(body: any) {
      reply.sent = true;
      if (status >= 400) run.push({ type: 'error', code: typeof body?.code === 'string' ? body.code : `http_${status}` });
      else if (body && typeof body.content === 'string') run.push({ type: 'text', content: body.content });
      return reply;
    },
  };
  return reply as FastifyReply;
}

export interface StartRunInput {
  runId: string;
  userId: string;
  sessionId: string;
  /** CHAT-PRO-02 I: the agent writing this reply (stored with it). */
  agentId?: string | null;
  execute: (reply: FastifyReply) => Promise<unknown>;
  onPersisted?: (status: TurnStatus) => Promise<void>;
  /** Called only after the stored run is closed, so a next participant can acquire the writer. */
  onFinished?: (status: TurnStatus) => Promise<void>;
  /** The writer's own names: a leading "[Name]" tag with one of them is removed from the reply before it is stored. */
  ownNames?: string[];
  /** CHAT-BUILD-01: the turn could not be stored; the caller must still close its journal row. */
  onUnstored?: () => Promise<void>;
}

export class ChatRunRegistry {
  private readonly runs = new Map<string, ChatRun>();
  constructor(private readonly now: () => number = Date.now, private readonly persist = addAssistantMessage) {}

  get(runId: string): ChatRun | undefined { this.sweep(); return this.runs.get(runId); }

  /** The running run of a conversation, if any. */
  activeFor(sessionId: string): ChatRun | undefined {
    for (const r of this.runs.values()) if (r.sessionId === sessionId && r.status === 'running') return r;
    return undefined;
  }

  runningCount(userId: string): number {
    let n = 0;
    for (const r of this.runs.values()) if (r.userId === userId && r.status === 'running') n++;
    return n;
  }

  /** Starts the turn in the background; resolves when the run is registered (not when it ends). */
  start(input: StartRunInput): ChatRun {
    this.sweep();
    const run = new ChatRun(input.runId, input.userId, input.sessionId, this.now(), this.now);
    run.agentId = input.agentId ?? null;
    this.runs.set(run.id, run);
    void (async () => {
      try { await input.execute(runReply(run)); }
      catch (err) { if (!run.error) run.error = 'failed'; console.error('[ChatRuns] Turn failed', { runId: run.id, name: (err as Error)?.name ?? 'Error' }); }
      run.settle(this.now());
      if (input.ownNames?.length) run.stripOwnTag(input.ownNames);
      run.noteStopReason();
      run.noteUnbackedClaim();
      await run.publishChecked();
      const status: TurnStatus = run.error ? 'error' : run.stopping ? 'stopped' : 'complete';
      let durableStatus = status;
      try {
        await this.persist(run.sessionId, { runId: run.id, content: run.answer, parts: run.parts, status, durationMs: this.now() - run.startedAt, agentId: input.agentId ?? null, ...(run.error ? { errorCode: run.error } : {}) });
        await input.onPersisted?.(status);
      } catch (err) {
        durableStatus = 'error';
        console.error('[ChatRuns] Could not store the turn', { runId: run.id, name: (err as Error)?.name ?? 'Error' });
        await input.onUnstored?.().catch(() => undefined);
      }
      run.raw.end();
      run.finish(status, this.now());
      // STORE-MAP-01 P8 (D27): the reply's working notes become its handoff (when it wrote none) and lesson suggestions.
      if (storeP8Enabled()) await distillChatRun(run.id, input.userId, input.sessionId, input.agentId ?? null).catch(() => console.warn('[ChatRuns] Working notes not distilled', { runId: run.id }));
      try { await input.onFinished?.(durableStatus); }
      catch { console.error('[ChatRuns] Follow-up paused', { runId: run.id }); }
    })();
    return run;
  }

  /** Drops finished runs older than the TTL. */
  sweep() {
    const t = this.now();
    for (const [id, r] of this.runs) if (r.endedAt !== undefined && t - r.endedAt > FINISHED_TTL_MS) this.runs.delete(id);
  }
}

/** P8: a chat reply's working notes, distilled without a model (memory/handoff/run-notes.ts). */
async function distillChatRun(runId: string, userId: string, sessionId: string, agentId: string | null): Promise<void> {
  const { distillRun } = await import('../memory/handoff/run-notes.js');
  if (!(await q.one('SELECT 1 AS x FROM run_notes WHERE owner_id = ? AND run_kind = ? AND run_id = ? LIMIT 1', userId, 'chat', runId))) return;
  const { conversationScope } = await import('../memory/handoff/scope.js');
  const scope = await conversationScope(userId, sessionId, agentId);
  const project = scope?.projectId ? await q.one<{ id: string; slug: string }>('SELECT id, slug FROM chat_projects WHERE id = ? AND user_id = ?', scope.projectId, userId) : undefined;
  const { projectDrawer } = await import('../memory/bridge/brief.js');
  await distillRun({ ownerId: userId, runKind: 'chat', runId }, { scope, agentId: scope?.agentId ?? agentId ?? '_main', drawer: project ? projectDrawer(project) : null });
}

export const chatRuns = new ChatRunRegistry();
