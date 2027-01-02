/**
 * CHAT-ORCH-01 (LW4): the main agent runs other chats as sub-sessions.
 *
 * session_start opens a new chat under this one (parent_id) with the chosen
 * agent and the task as its first message; it works on its own, in the same
 * project, on this chat's model (SUB-MODEL-01) with that agent's own rules and
 * grants. session_list /
 * session_read watch them, session_message talks to one (Steer while it
 * works, else a new message), session_stop stops it.
 *
 * Gates: only in the owner's own chat (never a channel, a delegated child or
 * a task run), only for an agent that may coordinate (the main agent, or a
 * manager for its own people: coordinator + mayDelegate, as team_delegate).
 * Starting one asks the owner (approval card). Everything a sub-session does
 * goes through its own approvals as usual. Depth stops at 2, and at most
 * MAX_SESSIONS of one chat's family run at the same time.
 */
import { wallpaperPicturesOn } from '../../services/wallpaper-switch.js';
import { isNewsRun } from '../../services/chat-news.js';
import { randomUUID } from 'node:crypto';
import type { Tool, ToolExecutionContext, ToolResult } from '../types.js';
import { one, sql } from '../../repositories/sql-steps.js';
import { createConversation, findConversation, listConversationMessages, listConversations, type Conversation } from '../../repositories/chat-conversations.js';
import { chatRuns } from '../../services/chat-runs.js';
import { mayDelegate } from '../../services/agent-org.js';
import { appSignedIn, coordinator } from './team.js';
import { chatModel, namedSource, REPLY_SOURCE_HELP } from './chat-model.js';

export const SESSION_TOOLS = ['session_start', 'session_list', 'session_read', 'session_message', 'session_stop'] as const;
/** Sub-sessions of one chat's family running at the same time (more wait for the owner to start them again). */
export const MAX_SESSIONS = 3;
/** A sub-session may itself start sub-sessions down to this depth (the parent chat is depth 0). */
export const MAX_DEPTH = 2;
const TASK_CHARS = 12_000;

const text = (t: string, details?: Record<string, unknown>, error?: string): ToolResult => ({ content: [{ type: 'text', text: t }], ...(details ? { details } : {}), ...(error ? { error } : {}) });
const refused = (why: string) => text(`Not done: ${why}.`, undefined, 'session_refused');

type Family = { me: Conversation; all: Conversation[]; children: Conversation[]; depth: number };

/** This chat, the owner's chats, this chat's descendants and how deep this chat is. */
async function family(context: ToolExecutionContext): Promise<Family | null> {
  const me = await findConversation(context.userId!, context.sessionId!);
  if (!me) return null;
  const chats = await listConversations(context.userId!, 500);
  const byId = new Map(chats.map(c => [c.id, c]));
  let depth = 0;
  for (let p = me.parentId ? byId.get(me.parentId) : undefined; p && depth < 10; p = p.parentId ? byId.get(p.parentId) : undefined) depth++;
  const out: Conversation[] = [];
  const walk = (id: string, d: number) => { if (d > MAX_DEPTH + 1) return; for (const c of chats) if (c.parentId === id) { out.push(c); walk(c.id, d + 1); } };
  walk(me.id, 1);
  return { me, all: chats, children: out, depth };
}

/** Sub-sessions of this chat's whole family (from its top chat down) that are working now. */
function familyWorking(f: Family): number {
  const byId = new Map(f.all.map(x => [x.id, x]));
  let root = f.me;
  for (let i = 0; i < 10 && root.parentId && byId.get(root.parentId); i++) root = byId.get(root.parentId)!;
  const under = (c: Conversation) => { for (let p: Conversation | undefined = c, i = 0; p && i < 10; p = p.parentId ? byId.get(p.parentId) : undefined, i++) if (p.id === root.id) return c.id !== root.id; return false; };
  return f.all.filter(c => under(c) && chatRuns.activeFor(c.id)).length;
}

/** The chat a session tool may act on: one of this chat's descendants. */
function target(f: Family, id: unknown): Conversation | null {
  return typeof id === 'string' ? f.children.find(c => c.id === id) ?? null : null;
}

/** Files a run's own calls wrote (write/edit paths). */
const WRITES = new Set(['write', 'edit']);
/**
 * M44 live finding: the lead stopped a sub-session after two minutes because no reply or file showed yet, although
 * it was working. A working run says how long it runs, how many tool steps it made, its last step and the files it
 * wrote, so the lead can tell working from stuck.
 */
export function runProgress(run: { startedAt: number; lastStepAt: number; parts: readonly any[] }, now = Date.now()) {
  const calls = run.parts.filter((p) => p?.kind === 'tools').flatMap((p) => p.calls ?? []);
  const files: string[] = [];
  for (const call of calls) {
    if (!WRITES.has(call.name)) continue;
    try { const f = JSON.parse(call.input ?? '{}'); const pth = f.path ?? f.file_path ?? f.file; if (typeof pth === 'string' && !files.includes(pth)) files.push(pth.slice(0, 200)); } catch { /* not JSON */ }
  }
  const lastCall = calls.at(-1);
  const minutes = (ms: number) => Math.max(0, Math.round(ms / 60000));
  return {
    runningMinutes: minutes(now - run.startedAt),
    toolSteps: calls.length,
    lastStep: lastCall ? lastCall.name : null,
    minutesSinceLastStep: minutes(now - run.lastStepAt),
    filesWritten: files.slice(-10),
    hint: now - run.lastStepAt < 5 * 60000
      ? 'Moving: it made a step in the last 5 minutes. Do not stop it; you are woken when it finishes.'
      : 'No step for 5 minutes or more: it may be slow (one long model call) or stuck; ask the owner before stopping it.',
  };
}

async function state(c: Conversation): Promise<{ state: 'working' | 'needs_you' | 'done' | 'stopped' | 'failed' | 'new'; last: string; at?: string; progress?: ReturnType<typeof runProgress> }> {
  const run = chatRuns.activeFor(c.id);
  const waiting = (await sql().read(one<{ n: number }>("SELECT COUNT(*) AS n FROM tool_approvals WHERE session_id = ? AND status = 'pending'", c.id)).catch(() => undefined))?.n ?? 0;
  const msgs = await listConversationMessages(c.id);
  const reply = [...msgs].reverse().find(m => m.role === 'assistant' && !isNewsRun(m.runId));
  const last = (reply?.content ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (run) return { state: waiting ? 'needs_you' : 'working', last, progress: runProgress(run) };
  if (waiting) return { state: 'needs_you', last, at: reply?.createdAt };
  if (!reply) return { state: 'new', last };
  return { state: reply.status === 'complete' ? 'done' : reply.status === 'stopped' ? 'stopped' : 'failed', last, at: reply.createdAt };
}

const agentName = async (id: string | null) => id ? (await sql().read(one<{ name: string }>('SELECT name FROM agents_config WHERE id = ?', id)))?.name ?? id : 'the main agent';

const PICTURES = { type: 'array', items: { type: 'string' }, description: 'Only in the chat beside a live wallpaper: names of up to 4 of its pictures (wallpaper_pictures "list"). The agent sees them with this message, when its model can see pictures (Codex and Claude can). A file path in the text does not show it a picture.' } as const;
/** Pictures of this chat's live wallpaper for another session: checked first, copied into its chat only when it starts. */
async function picturesFor(names: unknown, context: ToolExecutionContext): Promise<{ copy(sessionId: string): Promise<string[] | undefined> } | string> {
  if (names === undefined || (Array.isArray(names) && !names.length)) return { copy: async () => undefined };
  if (!wallpaperPicturesOn()) return 'pictures cannot be sent to a session';
  const { wallpaperOfChat } = await import('../../services/wallpaper-worlds.js');
  const { picturesForChat, wallpaperPictures } = await import('../../services/wallpaper-pictures.js');
  const projectId = await wallpaperOfChat(context);
  if (!projectId) return 'pictures can only be sent from the chat beside a live wallpaper';
  const at = { userId: context.userId!, projectId }, known = new Set((await wallpaperPictures(at)).map(p => p.name));
  if (!Array.isArray(names) || names.length > 4 || !names.every(n => known.has(n as string))) return 'pictures: up to 4 names from wallpaper_pictures "list"';
  return { copy: async sessionId => (await picturesForChat({ ...at, sessionId }, names)).map(i => i.id) };
}

/** The owner's own chat with an agent that may coordinate; else the reason. */
async function gate(context?: ToolExecutionContext): Promise<{ rows: NonNullable<Awaited<ReturnType<typeof coordinator>>>; f: Family } | string> {
  const rows = await coordinator(context);
  if (!rows) return 'sessions are only for the main agent or a manager, in the owner\'s own chat';
  const f = await family(context!);
  if (!f) return 'this chat is not available';
  return { rows, f };
}

export const sessionStartTool: Tool = {
  name: 'session_start',
  requiresApproval: true,
  selfOnly: true,
  description: `Start a sub-session: a new chat under this one where one agent works on one self-contained task on its own (its own rules and approvals), in this chat's project and on this chat's model; name another coding app with reply_source only when it fits the task better or the owner asks. Use it to split bigger work into parts that can run side by side; keep small things to yourself. The owner approves each start (in Auto it starts at once). It keeps working when your reply ends. At most ${MAX_SESSIONS} run at the same time. It returns at once with the session id; watch it with session_list / session_read, talk to it with session_message, stop it with session_stop. Its final reply is its report.`,
  input_schema: {
    type: 'object',
    properties: {
      agent_id: { type: 'string', description: 'An agent you may give work to (team_list)' },
      task: { type: 'string', description: `The task, what to deliver and how to report (up to ${TASK_CHARS} characters)` },
      title: { type: 'string', description: 'A short name for the session (shown in the sidebar)' },
      reply_source: { type: 'string', description: REPLY_SOURCE_HELP },
      ...(wallpaperPicturesOn() ? { pictures: PICTURES } : {}),
    },
    required: ['agent_id', 'task'],
  },
  async execute(params, context) {
    const g = await gate(context);
    if (typeof g === 'string') return refused(g);
    const { rows, f } = g;
    const agentId = typeof params?.agent_id === 'string' ? params.agent_id : '';
    const task = typeof params?.task === 'string' ? params.task.trim() : '';
    if (!task || task.length > TASK_CHARS) return refused(`give the task in 1 to ${TASK_CHARS} characters`);
    if (!agentId || agentId === context!.agentId || !mayDelegate(context!.agentId!, agentId, rows)) return refused('pick an agent you may give work to (see team_list)');
    if (f.depth + 1 > MAX_DEPTH) return refused('a sub-session cannot start more sessions this deep');
    if (familyWorking(f) >= MAX_SESSIONS) return refused(`${MAX_SESSIONS} sessions of this chat are already working; wait for one to finish`);
    const pictures = await picturesFor(params?.pictures, context!);
    if (typeof pictures === 'string') return refused(pictures);
    // SUB-MODEL-01: the named coding app, else this chat's model; kept on the session, so its later messages use it too.
    const named = params?.reply_source;
    if (named !== undefined && !namedSource(named)) return refused('reply_source is not one of the coding apps (see its description)');
    if (named !== undefined && !await appSignedIn(named)) return refused(`${named} is not signed in on this computer; leave reply_source out to use this chat's model`);
    const model: string | undefined = named ?? await chatModel(context);
    const owner = await sql().read(one<{ role: string }>('SELECT role FROM users WHERE id = ?', context!.userId!));
    const title = (typeof params?.title === 'string' && params.title.trim() ? params.title : task).replace(/\s+/g, ' ').trim().slice(0, 80);
    // AUTO-MODE-01: a sub-session of an "Auto" chat works in Auto too (the owner already approved the work; the hard list
    // still asks in that session's own chat). Any other chat's sub-session gets "Ask me" (Plan first stays Plan first).
    const mode = f.me.mode === 'plan' ? 'plan' : (f.me.mode ?? 'auto') === 'auto' ? 'auto' : 'ask';
    const made = await createConversation(context!.userId!, { title, agentId, projectId: f.me.projectId ?? null, parentId: f.me.id, mode, ...(model ? { model } : {}) });
    const c = await findConversation(context!.userId!, made.id);
    if (!c) return refused('the session could not be made');
    const by = await agentName(context!.agentId ?? null);
    const message = `${task}\n\n(Started by ${by} from the chat "${f.me.title ?? 'Chat'}". Work on your own; when you are done, end with a short report of what you did and what is left.)`;
    // Late import: the chat routes import the tools, so the tools load the routes only when a session starts.
    const { startTurn } = await import('../../api/routes/chat-conversations.js');
    const out = await startTurn({ userId: context!.userId!, role: owner?.role ?? 'owner', c, runId: `session-${randomUUID()}`, message, displayMessage: task, images: await pictures.copy(c.id), ...(model ? { model } : {}) });
    if (out.code !== 202) return refused(`the session could not start (${String((out.body as { code?: string }).code ?? out.code)})`);
    const name = await agentName(agentId);
    return text(`Started the session "${title}" with ${name}${model ? ` on ${model}` : ''} (id ${c.id}). It works on its own; check it with session_list.`, { session: { id: c.id, title, agentId, agentName: name, ...(model ? { model } : {}) } });
  },
};

export const sessionListTool: Tool = {
  name: 'session_list',
  selfOnly: true,
  description: 'List the sub-sessions of this chat (and theirs) with who works on each, its state (working, needs_you, done, stopped, failed) and its last line; a working one also has progress (minutes running, tool steps, last step, files written).',
  input_schema: { type: 'object', properties: {} },
  async execute(_params, context) {
    const g = await gate(context);
    if (typeof g === 'string') return refused(g);
    const rows = await Promise.all(g.f.children.slice(0, 30).map(async c => ({ id: c.id, title: c.title ?? 'Chat', parentId: c.parentId, agent: await agentName(c.agentId), ...(await state(c)) })));
    return text(rows.length ? JSON.stringify(rows) : 'No sub-sessions in this chat yet.', { sessions: rows });
  },
};

export const sessionReadTool: Tool = {
  name: 'session_read',
  selfOnly: true,
  description: 'Read one sub-session: its state, its progress while it works (minutes running, tool steps, last step, files written) and its newest replies (its report when it is done). No reply yet is normal while it works: judge by progress, and you are woken when it finishes.',
  input_schema: { type: 'object', properties: { session_id: { type: 'string' } }, required: ['session_id'] },
  async execute(params, context) {
    const g = await gate(context);
    if (typeof g === 'string') return refused(g);
    const c = target(g.f, params?.session_id);
    if (!c) return refused('that is not a sub-session of this chat');
    const s = await state(c);
    const replies = (await listConversationMessages(c.id)).filter(m => m.role === 'assistant').slice(-3).map(m => ({ status: m.status, text: m.content.slice(0, 4000) }));
    return text(JSON.stringify({ id: c.id, title: c.title, agent: await agentName(c.agentId), state: s.state, ...(s.progress ? { progress: s.progress } : {}), replies }), { session: { id: c.id, state: s.state } });
  },
};

export const sessionMessageTool: Tool = {
  name: 'session_message',
  requiresApproval: true,
  selfOnly: true,
  description: 'Send a message to one sub-session (the owner approves each message): while it works it sees it at its next step (Steer); otherwise it answers it as a new message. It reads as a message from you, the agent, not from the owner.',
  input_schema: { type: 'object', properties: { session_id: { type: 'string' }, text: { type: 'string' }, ...(wallpaperPicturesOn() ? { pictures: { ...PICTURES, description: `${PICTURES.description} Not while it works.` } } : {}) }, required: ['session_id', 'text'] },
  async execute(params, context) {
    const g = await gate(context);
    if (typeof g === 'string') return refused(g);
    const c = target(g.f, params?.session_id);
    const t = typeof params?.text === 'string' ? params.text.trim() : '';
    if (!c) return refused('that is not a sub-session of this chat');
    if (!t || t.length > 4000) return refused('give the message in 1 to 4000 characters');
    const pictures = await picturesFor(params?.pictures, context!);
    if (typeof pictures === 'string') return refused(pictures);
    const by = await agentName(context!.agentId ?? null);
    const from = `(A message from ${by}, the agent that started this session; not from the owner.)\n${t}`;
    const run = chatRuns.activeFor(c.id);
    if (run && Array.isArray(params?.pictures) && params.pictures.length) return refused('a working session takes no pictures; wait until it is done');
    if (run) return run.steer(from) ? text('Sent; the session sees it at its next step.') : refused('the session cannot take more messages right now');
    if (familyWorking(g.f) >= MAX_SESSIONS) return refused(`${MAX_SESSIONS} sessions of this chat are already working; wait for one to finish`);
    const owner = await sql().read(one<{ role: string }>('SELECT role FROM users WHERE id = ?', context!.userId!));
    const { startTurn } = await import('../../api/routes/chat-conversations.js');
    const out = await startTurn({ userId: context!.userId!, role: owner?.role ?? 'owner', c, runId: `session-${randomUUID()}`, message: from, displayMessage: t, images: await pictures.copy(c.id), ...(c.model ? { model: c.model } : {}) });
    return out.code === 202 ? text('Sent; the session is answering.') : refused(`the session could not answer (${String((out.body as { code?: string }).code ?? out.code)})`);
  },
};

export const sessionStopTool: Tool = {
  name: 'session_stop',
  selfOnly: true,
  description: 'Stop one sub-session that is working, only when the owner asks or its task is no longer needed (it keeps working when your reply ends, so never stop it to wait). What it did so far is kept; you can message it again later. Its chat says that you stopped it.',
  input_schema: { type: 'object', properties: { session_id: { type: 'string' } }, required: ['session_id'] },
  async execute(params, context) {
    const g = await gate(context);
    if (typeof g === 'string') return refused(g);
    const c = target(g.f, params?.session_id);
    if (!c) return refused('that is not a sub-session of this chat');
    const run = chatRuns.activeFor(c.id);
    if (!run) return text('It was not working.');
    // The session's stop line names who stopped it (never "you stopped this reply" for the owner).
    run.requestStop(`${await agentName(context!.agentId ?? null)} (session_stop)`);
    // The stop is a request: a command that is already running may still finish.
    return text(`Asked "${c.title ?? 'the session'}" to stop; it is stopping now. session_list shows when it has stopped. What it did so far is kept.`);
  },
};

export const sessionTools: Tool[] = [sessionStartTool, sessionListTool, sessionReadTool, sessionMessageTool, sessionStopTool];
