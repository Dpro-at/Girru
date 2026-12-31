/**
 * The computer's own pages on a paired phone (MOBILE-CTRL-01 Task 5, PROTOCOL.md
 * "The computer's pages on the phone"). Three signed commands:
 *
 *   ui.get {path, part?}            one file of the verified core-ui build, base64, in parts
 *   api.call {method, path, body?}  one page request, run here as the owner
 *   api.stream {path}               a run's or a terminal's live events as stream frames
 *
 * api.call passes two gates: PHONE_ROUTES below (the phone's short list) and the
 * desktop bridge's own allow list and answer projection (core-ui
 * scripts/application-server.cjs › allowed, project), so there is one allow list
 * per route, made narrower here. The request runs through Fastify inject with a
 * short-lived owner token that never leaves this process, so every route rule
 * (owner tier, token version, revoked sign-ins) still applies.
 */

import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { logAudit } from '../services/audit-logger.js';
import { CommandError, type CommandContext } from './commands.js';

const require = createRequire(import.meta.url);
const CORE_UI = fileURLToPath(new URL('../../../core-ui/', import.meta.url));

/**
 * Raw bytes of one ui.get answer. The part is base64 in the JSON, then the
 * sealed JSON is base64 again in the envelope (about 16/9 of the part in all),
 * which must stay under the relay's 1 MiB: 512 KiB gives about 910 KiB.
 */
export const UI_PART_BYTES = 512 * 1024;
export const API_BODY_BYTES = 256 * 1024;
/** P57: a voice message from the phone (about 3 minutes of speech at 20 kbit/s, as base64) still fits one 1 MB envelope. */
export const VOICE_BODY_BYTES = 640 * 1024;
/** A projected answer (JSON) that still fits one sealed envelope. */
export const API_ANSWER_BYTES = 700 * 1024;
/** A terminal reader ends after this long (terminal-contract.js › TERMINAL_STREAM_MS). */
const TERMINAL_STREAM_MS = 10 * 60_000;
/** Per phone and minute: `get` page files, `read` api GETs (the page reads a lot while it is open), `call` api changes. */
export const LIMITS = { call: 120, read: 600, get: 600, streams: 4, windowMs: 60_000 };

type Body = Record<string, unknown>;
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

interface Gate {
  allowed(method: string, target: string, body: unknown): boolean;
  project(target: string, status: number, body: unknown): unknown;
}

let gate: Gate | null = null;
async function desktopGate(): Promise<Gate> {
  gate ??= require(`${CORE_UI}scripts/application-server.cjs`) as Gate;
  return gate;
}

let conversation: { conversationPath(p: string): { kind: string; run?: string; after?: number } | null; projectRunEvent(x: unknown): Record<string, unknown> | null } | null = null;
async function conversationContract() {
  conversation ??= await import(`${CORE_UI}src/conversation-contract.js`);
  return conversation!;
}

let terminalContract: { terminalPath(p: string): { kind: string; id?: string; after?: number } | null } | null = null;
async function terminalRoutes() {
  terminalContract ??= await import(`${CORE_UI}src/terminal-contract.js`);
  return terminalContract!;
}

let api: FastifyInstance | null = null;
/** server.ts binds the running app; tests bind their own. */
export function bindPhoneApi(app: FastifyInstance | null): void { api = app; }

// ---------- the phone's short list ----------

/** Conversation request kinds (conversation-contract.js › conversationPath) and the methods the phone may use. */
const CHAT_KINDS: Record<string, Method[]> = {
  list: ['GET', 'POST'],
  // The owner's decision (11 November): the phone's side panel is the desktop one, with Changes and Files, and deleting a chat.
  one: ['GET', 'PATCH', 'DELETE'],
  projects: ['GET'],
  'project-changes': ['GET'],
  'project-git': ['GET'],
  'project-pr': ['GET'],
  'project-diff': ['GET'],
  'project-tree': ['GET'],
  'project-file': ['GET'],
  messages: ['GET'],
  runs: ['POST'],
  stop: ['POST'],
  'chat-usage': ['GET'],
  'chat-team': ['GET'],
  'chat-schedule': ['GET'],
  'chat-stop': ['POST'],
  sidebar: ['GET', 'PUT'],
  panel: ['GET', 'PUT'],
  // The chat open last, on any device: the phone saves it too, so it reopens the chat the owner left.
  last: ['GET', 'PUT'],
  'chat-settings': ['GET'],
  // P57: voice messages from the phone (the computer writes out the words) and playing them back;
  // the phone only asks whether speech to text is on, it never sends audio for dictation.
  voices: ['POST'],
  voice: ['GET'],
  // P59 (owner, 2026-12-16): live talk on the phone sends what the owner says to be written out,
  // after the phone's own Face ID check (SessionCoreUISource › live talk).
  transcribe: ['GET', 'POST'],
};

/** Terminal request kinds (terminal-contract.js › terminalPath); `stream` only through api.stream. */
const TERMINAL_KINDS: Record<string, Method[]> = {
  info: ['GET'],
  prefs: ['GET', 'PUT'],
  create: ['POST'],
  input: ['POST'],
  resize: ['POST'],
  close: ['DELETE'],
};

const APPROVALS_READ = /^\/api\/approvals\?status=pending&limit=(?:[1-9]\d?|100)$/;
const STEER = /^\/api\/chat\/runs\/[A-Za-z0-9][A-Za-z0-9_.:-]{7,127}\/steer$/;
const AGENT = /^\/api\/agents\/[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;
/** AV18: an agent's round-face picture (read only), so the phone shows the same faces as the computer. */
const COMPANY_LOGO = /^\/api\/providers\/[a-z][a-z0-9-]{1,31}\/logo\/small$/;
const AGENT_FACE = /^\/api\/agents\/[A-Za-z0-9][A-Za-z0-9_.-]{0,127}\/avatar\/face$/;
/** The open chat's meetings, read only (phone board P29): starting, steering and reviewing stay on the computer. */
/** Owner's decision (11 November): export, Add to board and Remember work from the phone too. The desktop gate still checks each body. */
const ID = '[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}';
const CHAT_EXPORT = new RegExp(`^/api/chat/conversations/${ID}/export(?:\\?tools=1)?$`);
const CHAT_CARDS = new RegExp(`^/api/chat/conversations/${ID}/cards$`);
const BOARDS_READ = new RegExp(`^/api/boards(?:/${ID})?$`);
const CHAT_MEMORIES = new RegExp(`^/api/chat/conversations/${ID}/memories$`);
const PROPOSAL = new RegExp(`^/api/memory/proposals/${ID}$`);
const PROPOSAL_DECIDE = new RegExp(`^/api/memory/proposals/${ID}/(?:approve|reject)$`);
const MEETINGS_READ = /^\/api\/meetings\?conversationId=[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;

// Phone phase 1 (owner, 2026-12-16): Approvals, Board and Agents are the desktop pages on the phone too.
// Only what those pages ask is named here; the desktop gate still checks every call and body.
const UUID = '[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}';
const AGENT_ID = '[A-Za-z0-9][A-Za-z0-9_.-]{0,99}';
const APPROVALS_LIST = new RegExp(`^/api/approvals\\?(?:status=(?:pending|approved|denied|executed|failed|expired)&)?limit=100$|^/api/approvals\\?agentId=${AGENT_ID}&limit=100$`);
const APPROVAL_ONE = new RegExp(`^/api/approvals/${UUID}(?:\\?view=review)?$`, 'i');
/** Approve and Deny (with the owner's own check when the request needs it); changing a hand-off's task stays on the computer. */
const APPROVAL_DECIDE = new RegExp(`^/api/approvals/${UUID}/(?:approve|deny|verification|verification/complete)$`, 'i');
const BOARD_OVERVIEW = new RegExp(`^/api/boards/${ID}/overview$`);
const CARD = `/api/boards/${ID}/cards/${ID}`;
const CARD_READ = new RegExp(`^${CARD}/(?:page|schedule|activity|checklist|links|comments|activity/${ID}/diff)$`);
const CARD_NEW = new RegExp(`^/api/boards/${ID}/cards$`);
const CARD_EDIT = new RegExp(`^${CARD}$`);
const CARD_ADD = new RegExp(`^${CARD}/(?:comments|checklist|subtasks)$`);
const CARD_CHANGE = new RegExp(`^${CARD}/(?:checklist/${ID}|follow|people)$`);
/** The team on the phone is read only: hiring, editing and avatars are changed on the computer. */
const AGENT_LOOK = new RegExp(`^/api/(?:agents/${AGENT_ID}/avatar(?:/picture\\?version=[A-Za-z0-9_.-]{1,80}&part=[a-z0-9_]{1,40})?|agents/${AGENT_ID}/permissions|(?:personality-library|specialty-templates)/assigned/${AGENT_ID}|skill-library/agents/${AGENT_ID})$`);

/**
 * The phone's own list: what the chat page needs, and since phone phase 1 the
 * Approvals, Board and Agents pages (the owner's rule: the phone opens the same
 * pages as the computer, one section at a time). Anything not named here is refused before the
 * desktop gate is asked, whatever that gate allows.
 */
export async function phoneMayCall(method: string, target: string): Promise<boolean> {
  if (typeof target !== 'string' || !target.startsWith('/api/') || target.length > 2048) return false;
  if (method === 'GET' && (target === '/api/auth/me' || target === '/api/agents' || (AGENT.test(target) && !target.endsWith('/name-suggestion')))) return true;
  if (method === 'GET' && AGENT_FACE.test(target)) return true;
  // The message box's model button lists the models this computer offers (names only; keys never leave the computer).
  if (method === 'GET' && target === '/api/models') return true;
  // The logos of the companies in that list (small pictures from the Store); adding a company and its key stay on the computer.
  if (method === 'GET' && COMPANY_LOGO.test(target)) return true;
  // P59: live talk speaks the agent's answer with its voice on this computer (speak, job, cancel).
  if ((method === 'GET' || method === 'POST') && target === '/api/chat/voice') return true;
  // Bot mode's chat list: the agents to chat with (read), and pinning or hiding one in that list.
  if ((method === 'GET' && target === '/api/chat/agents') || (method === 'PUT' && target === '/api/chat/agents/prefs')) return true;
  if (method === 'POST' && STEER.test(target)) return true;
  // The page's approvals badge reads the pending count.
  if (method === 'GET' && APPROVALS_READ.test(target)) return true;
  if (method === 'GET' && MEETINGS_READ.test(target)) return true;
  if (method === 'GET' && (CHAT_EXPORT.test(target) || BOARDS_READ.test(target) || PROPOSAL.test(target))) return true;
  if ((method === 'GET' || method === 'POST') && (CHAT_CARDS.test(target) || CHAT_MEMORIES.test(target))) return true;
  if (method === 'POST' && PROPOSAL_DECIDE.test(target)) return true;
  // Phone phase 1: Approvals, Board and Agents.
  if (method === 'GET' && (APPROVALS_LIST.test(target) || APPROVAL_ONE.test(target))) return true;
  if (method === 'POST' && APPROVAL_DECIDE.test(target)) return true;
  if (method === 'POST' && target === '/api/boards/sync-departments') return true;
  if (method === 'GET' && (BOARD_OVERVIEW.test(target) || CARD_READ.test(target))) return true;
  if (method === 'POST' && (CARD_NEW.test(target) || CARD_ADD.test(target))) return true;
  // A task's Continue hands it to its agent, like sending a chat message from the phone.
  if (method === 'POST' && target === '/api/chat/task-continue') return true;
  if (method === 'PUT' && (CARD_EDIT.test(target) || CARD_CHANGE.test(target))) return true;
  if (method === 'GET' && (target === '/api/agent-rules' || target === '/api/me/agents-chart' || AGENT_LOOK.test(target))) return true;
  // The owner's decision: the terminal opens on the phone too, behind the phone's own biometric check
  // (the app asks for it before it opens or joins a terminal). Its stream goes through api.stream.
  const term = (await terminalRoutes()).terminalPath(target)?.kind;
  if (term) return (TERMINAL_KINDS[term] ?? []).includes(method as Method);
  const { conversationPath } = await conversationContract();
  const kind = conversationPath(target)?.kind;
  return !!kind && (CHAT_KINDS[kind] ?? []).includes(method as Method);
}

// ---------- limits ----------

const used = new Map<string, { at: number; call: number; read: number; get: number }>();
const streams = new Map<string, number>();

function spend(deviceId: string, what: 'call' | 'read' | 'get', now: number): void {
  let u = used.get(deviceId);
  if (!u || now - u.at >= LIMITS.windowMs) { u = { at: now, call: 0, read: 0, get: 0 }; used.set(deviceId, u); }
  if (++u[what] > LIMITS[what]) throw new CommandError('rate_limited');
}

export function forgetUiLimits(deviceId?: string): void {
  if (deviceId === undefined) { used.clear(); streams.clear(); return; }
  used.delete(deviceId); streams.delete(deviceId);
}

/** Every change the page makes from a phone is recorded with the phone, like the other phone commands. */
function audit(ctx: CommandContext, action: string, path: string, success: boolean, metadata: Record<string, unknown> = {}): void {
  logAudit({
    event_type: action === 'phone.api.stream' ? 'data.read' : 'data.update', event_category: action === 'phone.api.stream' ? 'data_access' : 'data_modification',
    severity: 'info', user_id: ctx.ownerId, resource_type: 'phone_command', resource_id: ctx.deviceId, action, success,
    metadata: { via: 'phone', device: ctx.deviceId, path: path.split('?')[0], ...metadata },
  });
}

/**
 * Terminal keystrokes come many to a second: one audit row per terminal and
 * phone a minute (with the count) instead of one per key.
 */
const inputAudited = new Map<string, { at: number; count: number }>();
const TERMINAL_INPUT = /^\/api\/terminal\/sessions\/[0-9a-f-]{36}\/input$/;
function quietInput(ctx: CommandContext, target: string, status: number): boolean {
  if (!TERMINAL_INPUT.test(target) || status >= 400) return false;
  const key = `${ctx.deviceId}|${target}`, now = ctx.now(), last = inputAudited.get(key);
  if (last && now - last.at < 60_000) { last.count++; return true; }
  if (inputAudited.size > 200) inputAudited.clear();
  inputAudited.set(key, { at: now, count: 1 });
  audit(ctx, 'phone.terminal.input', target, true, { keystrokesSinceLast: last?.count ?? 0 });
  return true;
}

function only(body: Body, keys: string[]): void {
  for (const k of Object.keys(body)) if (k !== 'type' && k !== 'ref' && !keys.includes(k)) throw new CommandError('bad_format');
}

// ---------- ui.get ----------

const PAGE_ROUTES = ['/', '/chat', '/agents', '/memory', '/tasks', '/settings', '/channels'];
const TYPES: Record<string, string> = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', gif: 'image/gif', txt: 'text/plain; charset=utf-8' };
const BUILD_RECHECK_MS = 30_000;

let build: { id: string; files: Map<string, Buffer>; checkedAt: number } | null = null;
let buildRoot = CORE_UI;
/** Tests point this at a throwaway package folder with its own dist/. */
export function setUiPackageRoot(root: string | null): void { buildRoot = root ?? CORE_UI; build = null; }

function currentBuild(now: number): { id: string; files: Map<string, Buffer> } {
  if (build && now - build.checkedAt < BUILD_RECHECK_MS) return build;
  const { readCurrent } = require(`${CORE_UI}scripts/build-artifacts.cjs`) as { readCurrent(root: string, channel: string): { manifest: { buildId: string }; files: Map<string, Buffer> } };
  // The desktop loads the candidate build; a plain checkout serves current.
  let read: { manifest: { buildId: string }; files: Map<string, Buffer> } | null = null;
  for (const channel of ['candidate', 'current']) {
    try { read = readCurrent(buildRoot, channel); break; } catch { /* next channel */ }
  }
  if (!read) throw new CommandError('ui_unavailable');
  build = build?.id === read.manifest.buildId ? { ...build, checkedAt: now } : { id: read.manifest.buildId, files: read.files, checkedAt: now };
  return build;
}

export async function uiGet(ctx: CommandContext, body: Body) {
  only(body, ['path', 'part']);
  if (typeof body.path !== 'string' || body.path.length > 256) throw new CommandError('bad_format');
  const part = body.part ?? 0;
  if (!Number.isSafeInteger(part) || (part as number) < 0) throw new CommandError('bad_format');
  spend(ctx.deviceId, 'get', ctx.now());
  const b = currentBuild(ctx.now());
  const name = PAGE_ROUTES.includes(body.path) ? 'index.html' : body.path.startsWith('/') ? body.path.slice(1) : '';
  // The build's own names only (index.html, the notices, assets/*.js|css|gif): a lookup, never a path on disk.
  const data = b.files.get(name);
  if (!data) return { status: 404, build: b.id };
  const parts = Math.max(1, Math.ceil(data.length / UI_PART_BYTES));
  if ((part as number) >= parts) throw new CommandError('bad_format');
  const slice = data.subarray((part as number) * UI_PART_BYTES, ((part as number) + 1) * UI_PART_BYTES);
  return { status: 200, type: TYPES[name.slice(name.lastIndexOf('.') + 1)] ?? 'application/octet-stream', size: data.length, parts, part, build: b.id, body: slice.toString('base64') };
}

// ---------- api.call ----------

const METHODS: Method[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

async function ownerHeaders(ownerId: string): Promise<Record<string, string>> {
  const { findTokenUser, generateToken } = await import('../auth/jwt.js');
  const { launchTokenFromEnv, LAUNCH_HEADER } = await import('../api/launch-token.js');
  const user = await findTokenUser(ownerId);
  if (!user || user.role !== 'owner' || user.status !== 'active') throw new CommandError('owner_changed');
  const launch = launchTokenFromEnv();
  // Lives for this one request inside this process; the phone never sees it.
  return { authorization: `Bearer ${generateToken(ownerId, user.token_version ?? 1, '60s')}`, ...(launch ? { [LAUNCH_HEADER]: launch } : {}) };
}

/**
 * One request to the computer's own API as the owner, for the phone's native screens
 * (settings.ts). The route list is fixed there; nothing from the phone picks the path.
 */
export async function ownerInject(ownerId: string, method: Method, url: string, payload?: unknown): Promise<{ status: number; body: unknown }> {
  if (!api) throw new CommandError('ui_unavailable');
  const res = await api.inject({
    method, url,
    headers: { ...(await ownerHeaders(ownerId)), accept: 'application/json', ...(payload !== undefined ? { 'content-type': 'application/json' } : {}) },
    ...(payload !== undefined ? { payload: JSON.stringify(payload) } : {}),
  });
  let body: unknown = null;
  try { body = res.body === '' ? null : JSON.parse(res.body); } catch { body = null; }
  return { status: res.statusCode, body };
}

export async function apiCall(ctx: CommandContext, body: Body) {
  only(body, ['method', 'path', 'body']);
  const method = body.method, target = body.path;
  if (typeof method !== 'string' || !METHODS.includes(method as Method) || typeof target !== 'string') throw new CommandError('bad_format');
  const voiceNote = method === 'POST' && (/^\/api\/chat\/conversations\/[^/?#]+\/voice(\/parts)?$/.test(target) || target === '/api/chat/transcribe');
  if (body.body !== undefined && (method === 'GET' || Buffer.byteLength(JSON.stringify(body.body)) > (voiceNote ? VOICE_BODY_BYTES : API_BODY_BYTES))) throw new CommandError(method === 'GET' ? 'bad_format' : 'too_large');
  if (!(await phoneMayCall(method, target))) throw new CommandError('not_allowed');
  spend(ctx.deviceId, method === 'GET' ? 'read' : 'call', ctx.now());
  const g = await desktopGate();
  if (!g.allowed(method, target, body.body)) return { status: 400, body: null };
  if (!api) throw new CommandError('ui_unavailable');
  const res = await api.inject({
    method: method as Method, url: target,
    headers: { ...(await ownerHeaders(ctx.ownerId)), accept: 'application/json', ...(body.body !== undefined ? { 'content-type': 'application/json' } : {}) },
    ...(body.body !== undefined ? { payload: JSON.stringify(body.body) } : {}),
  });
  if (method !== 'GET' && !quietInput(ctx, target, res.statusCode)) audit(ctx, 'phone.api.call', target, res.statusCode < 400, { method, status: res.statusCode });
  if (!/^application\/json/i.test(String(res.headers['content-type'] ?? '')) && res.body !== '') return { status: 502, body: null };
  let parsed: unknown;
  try { parsed = res.body === '' ? undefined : JSON.parse(res.body); } catch { return { status: 502, body: null }; }
  // The desktop's projection: only reviewed fields, never error text. A reply outside it fails closed.
  let projected: unknown;
  try { projected = g.project(target, res.statusCode, parsed) ?? null; } catch { return { status: 502, body: null }; }
  if (Buffer.byteLength(JSON.stringify(projected)) > API_ANSWER_BYTES) throw new CommandError('too_large');
  return { status: res.statusCode, body: projected };
}

// ---------- api.stream ----------

export async function apiStream(ctx: CommandContext, body: Body) {
  only(body, ['path']);
  if (typeof body.path !== 'string') throw new CommandError('bad_format');
  const { conversationPath, projectRunEvent } = await conversationContract();
  const term = (await terminalRoutes()).terminalPath(body.path);
  const route = conversationPath(body.path);
  if (term?.kind !== 'stream' && (route?.kind !== 'events' || !route.run)) throw new CommandError('not_allowed');
  const open = streams.get(ctx.deviceId) ?? 0;
  if (open >= LIMITS.streams) throw new CommandError('rate_limited');
  if (term?.kind === 'stream' && term.id) return terminalStream(ctx, body.path, term.id, term.after ?? 0, open);
  if (route?.kind !== 'events' || !route.run) throw new CommandError('not_allowed');
  const { chatRuns } = await import('../services/chat-runs.js');
  const run = chatRuns.get(route.run);
  if (!run || run.userId !== ctx.ownerId) throw new CommandError('not_found');
  streams.set(ctx.deviceId, open + 1);
  audit(ctx, 'phone.api.stream', body.path, true, { run: route.run });
  const after = route.after ?? 0;
  return { follow: () => followEvents(ctx, run, after, projectRunEvent) };
}

/** A terminal's output as GET /api/terminal/sessions/:id/stream sends it (`event: output` / `exit`). */
async function terminalStream(ctx: CommandContext, path: string, id: string, after: number, open: number) {
  const { terminalManager } = await import('../api/routes/terminal.js');
  const { TerminalError, terminalEnabled } = await import('../terminal/manager.js');
  // The same gates as the HTTP route: an active owner (current token version) and the terminal switched on.
  await ownerHeaders(ctx.ownerId);
  if (!terminalEnabled()) throw new CommandError('disabled');
  try {
    // Ownership first, as the route does, so a wrong id is not_found before anything streams.
    terminalManager.subscribe(ctx.ownerId, id, Number.MAX_SAFE_INTEGER, () => {})();
  } catch (err) {
    throw new CommandError(err instanceof TerminalError ? err.code : 'not_found');
  }
  streams.set(ctx.deviceId, open + 1);
  audit(ctx, 'phone.api.stream', path, true, { terminal: id });
  return {
    follow: () => new Promise<void>((resolve) => {
      let done = false;
      let stop: (() => void) | null = null;
      // Like the route's reader: it ends after a while and the page re-attaches with ?after=<seq>.
      const limit = setTimeout(() => finish('dropped'), TERMINAL_STREAM_MS);
      const finish = (status: 'complete' | 'dropped') => {
        if (done) return;
        done = true;
        clearTimeout(limit);
        stop?.();
        streams.set(ctx.deviceId, Math.max(0, (streams.get(ctx.deviceId) ?? 1) - 1));
        ctx.push({ type: 'stream.end', status });
        resolve();
      };
      stop = terminalManager.subscribe(ctx.ownerId, id, after > 0 ? after : 0, (event: { type: string; chunk?: unknown; exitCode?: unknown }) => {
        if (done) return;
        const frame = event.type === 'data' ? { type: 'stream', event: 'output', data: event.chunk } : { type: 'stream', event: 'exit', data: { exitCode: event.exitCode } };
        if (!ctx.push(frame)) return finish('dropped');
        if (event.type !== 'data') finish('complete');
      });
      if (done) stop?.();
    }),
  };
}

type Run = { status: string; since(after: number): Array<{ seq: number; frame: Record<string, unknown> }>; livePreview(): Record<string, unknown> | undefined; emitter: import('node:events').EventEmitter };

/** Same events and order as GET /api/chat/runs/:runId/events, each projected as the desktop page reads it. */
function followEvents(ctx: CommandContext, run: Run, after: number, project: (x: unknown) => Record<string, unknown> | null): Promise<void> {
  return new Promise((resolve) => {
    let last = after, done = false;
    const finish = (status: 'complete' | 'dropped') => {
      if (done) return;
      done = true;
      run.emitter.off('event', onEvent); run.emitter.off('preview', onPreview); run.emitter.off('end', onEnd);
      streams.set(ctx.deviceId, Math.max(0, (streams.get(ctx.deviceId) ?? 1) - 1));
      ctx.push({ type: 'stream.end', status });
      resolve();
    };
    const send = (data: Record<string, unknown>) => { if (!done && !ctx.push({ type: 'stream', data })) finish('dropped'); };
    const onEvent = (e: { seq: number; frame: Record<string, unknown> }) => {
      if (e.seq <= last) return;
      const data = project({ seq: e.seq, ...e.frame });
      if (!data) return;
      last = e.seq;
      send(data);
      if (data.type === 'end') finish('complete');
    };
    const onPreview = (p: Record<string, unknown>) => {
      if (p && p.type === 'preview' && typeof p.content === 'string') send({ seq: 0, type: 'preview', content: p.content.slice(0, 128 * 1024), ...(typeof p.tool === 'string' ? { tool: p.tool.slice(0, 128) } : {}), ...(Number.isSafeInteger(p.waitSec) ? { waitSec: p.waitSec } : {}) });
    };
    const onEnd = () => finish('complete');
    for (const e of run.since(after)) onEvent(e);
    if (done) return;
    if (run.status !== 'running') { finish('complete'); return; }
    run.emitter.on('event', onEvent);
    run.emitter.on('preview', onPreview);
    run.emitter.once('end', onEnd);
    // As on the computer: a screen that attaches late sees the work so far, and how long the model's company asked to wait.
    const live = run.livePreview(); if (live) onPreview(live);
  });
}
