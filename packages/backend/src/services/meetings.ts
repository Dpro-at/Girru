/** Owner-scoped meeting orchestration reuses saved chat turns and task-board cards. */
import { randomUUID, scrypt } from 'node:crypto';
import { q, sql, one, all, run, type Step, type SqlParam } from '../repositories/sql-steps.js';
import { createCardSteps } from './task-board.js';
import { chatRuns } from './chat-runs.js';
import { stopDelegations } from '../tools/tasks/team.js';
import { redactImportText } from '../memory/import/redact.js';
import { cleanHandoff, MAIN_AGENT } from '../memory/handoff/store.js';
export class MeetingError extends Error { constructor(public status: number, public code: string, message: string) { super(message); } }
const invalid = (message: string): never => { throw new MeetingError(400, 'invalid_meeting', message); };
const missing = (): never => { throw new MeetingError(404, 'not_found', 'Meeting not found'); };
const conflict = (message: string): never => { throw new MeetingError(409, 'meeting_conflict', message); };
const ID = /^[A-Za-z0-9_-]{1,64}$/;
export const meetingId = (v: unknown): v is string => typeof v === 'string' && ID.test(v);
const object = (v: unknown): Record<string, any> => v && typeof v === 'object' && !Array.isArray(v) ? v : invalid('Expected an object');
const keys = (v: unknown, allowed: string[]) => { const b = object(v); if (Object.keys(b).some(k => !allowed.includes(k))) invalid('Unknown meeting field'); return b; };
const text = (v: unknown, max: number, required = true): string => { if (typeof v !== 'string' || v.length > max || (required && !v.trim()) || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(v)) invalid('Invalid meeting text'); return redactImportText((v as string).trim()).text; };
// Request receipts may reflect low-entropy text; derive them asynchronously with a per-request salt.
const fingerprint = (value: unknown, requestId: string): Promise<string> => new Promise((resolve, reject) => {
 scrypt(JSON.stringify(value), `girru-meeting-v1:${requestId}`, 64, { N: 16384, r: 8, p: 1 }, (error, key) => error ? reject(error) : resolve(key.toString('hex')));
});
export type Selection = { mode: 'all' | 'departments' | 'agents'; departments: string[]; agentIds: string[]; headsOnly: boolean };
export type Meeting = { id: string; conversationId: string; title: string; objective: string; state: string; version: number; count: number; cursor: number; activeRunId: string | null; speaker: Agent | null; summary: string; selection: Selection; decisions: Decision[]; reviewReady: boolean; coordinator: Agent | null; inChat: boolean };
export type Agent = { id: string; name: string; department: string | null; role: string | null };
export type Decision = { id: string; title: string; description: string; agentId: string | null; department: string | null; dueDate: string | null; enabled: boolean; boardId: string | null; cardId: string | null };
type Row = { id: string; owner_id: string; conversation_id: string; request_hash: string; title: string; objective: string; state: string; version: number; cursor: number; active_run_id: string | null; summary: string; review_run_id: string | null; selection: string; coordinator_agent_id: string | null; in_chat?: number };
const locks = new Map<string, Promise<unknown>>();
export async function meetingLock<T>(id: string, work: () => Promise<T>): Promise<T> { const previous = locks.get(id) ?? Promise.resolve(); const next = previous.catch(() => {}).then(work); locks.set(id, next); try { return await next; } finally { if (locks.get(id) === next) locks.delete(id); } }
export function selectionInput(value: unknown): Selection {
 const b = keys(value, ['mode', 'departments', 'agentIds', 'headsOnly']);
 if (!['all', 'departments', 'agents'].includes(b.mode) || typeof b.headsOnly !== 'boolean') invalid('Choose participants');
 const departments = b.departments ?? [], agentIds = b.agentIds ?? [];
 if (!Array.isArray(departments) || departments.length > 100 || departments.some(x => typeof x !== 'string' || !/^[a-z0-9][a-z0-9 _-]{0,63}$/.test(x))) invalid('Invalid departments');
 if (!Array.isArray(agentIds) || agentIds.length > 5000 || agentIds.some(x => !meetingId(x))) invalid('Invalid agents');
 if (b.mode === 'departments' && !departments.length || b.mode === 'agents' && !agentIds.length) invalid('Select at least one participant group');
 if (b.mode !== 'departments' && departments.length || b.mode !== 'agents' && agentIds.length) invalid('Selection fields do not match the mode');
 if (b.mode === 'agents' && b.headsOnly) invalid('Select exact agents without a role filter');
 return { mode: b.mode, departments: [...new Set<string>(departments)].sort(), agentIds: [...new Set<string>(agentIds)].sort(), headsOnly: b.headsOnly };
}
function selectionWhere(selection: Selection): { where: string; args: SqlParam[] } {
 const terms = ['1 = 1'], args: SqlParam[] = [];
 if (selection.mode === 'departments') { terms.push(`lower(COALESCE(a.department,'')) IN (${selection.departments.map(() => '?').join(',')})`); args.push(...selection.departments); }
 if (selection.mode === 'agents') { terms.push(`a.id IN (${selection.agentIds.map(() => '?').join(',')})`); args.push(...selection.agentIds); }
 if (selection.headsOnly) terms.push("a.role IN ('manager', 'main')");
 return { where: terms.join(' AND '), args };
}
function* owned(owner: string, id: string): Step<Row> { const row = yield* one<Row>('SELECT * FROM meetings WHERE id = ? AND owner_id = ?', id, owner); return row ?? missing(); }
export async function meetingDepartments() { const departments = await q.all<{ name: string; total: number; heads: number }>("SELECT lower(COALESCE(department,'')) AS name, COUNT(*) AS total, SUM(CASE WHEN role IN ('manager','main') THEN 1 ELSE 0 END) AS heads FROM agents_config GROUP BY lower(COALESCE(department,'')) ORDER BY 1"); return { departments: departments.map(d => ({ name: d.name, total: Number(d.total), heads: Number(d.heads) })), totalAgents: departments.reduce((n, d) => n + Number(d.total), 0) }; }
export async function meetingRoster(owner: string, raw: Record<string, any>) {
 const b = keys(raw, ['meetingId', 'mode', 'departments', 'heads', 'q', 'offset', 'limit']);
 const offset = Number(b.offset ?? 0), limit = Number(b.limit ?? 50);
 if (!Number.isInteger(offset) || offset < 0 || offset > 1000000 || !Number.isInteger(limit) || limit < 1 || limit > 100) invalid('Invalid participant page');
 if (b.heads !== undefined && !['0','1'].includes(b.heads)) invalid('Invalid head filter');
 const search = b.q === undefined ? '' : text(b.q, 100, false).toLowerCase();
 const selection = selectionInput({ mode: b.mode ?? 'all', departments: b.departments ? String(b.departments).split(',') : [], agentIds: [], headsOnly: b.heads === '1' });
 let { where, args } = selectionWhere(selection), join = '';
 if (b.meetingId !== undefined) { where += ' AND p.attending=1'; if (!meetingId(b.meetingId)) missing(); await sql().read(owned(owner, b.meetingId)); join = ' JOIN meeting_participants p ON p.agent_id = a.id AND p.meeting_id = ?'; args = [b.meetingId, ...args]; }
 if (search) { where += " AND (lower(a.name) LIKE ? ESCAPE '!' OR lower(COALESCE(a.department,'')) LIKE ? ESCAPE '!')"; const pattern = '%' + search.replace(/[!%_]/g, c => '!' + c) + '%'; args.push(pattern, pattern); }
 const count = await q.one<{ n: number }>(`SELECT COUNT(*) AS n FROM agents_config a${join} WHERE ${where}`, ...args);
 const agents = await q.all<Agent>(`SELECT a.id, a.name, a.department, a.role FROM agents_config a${join} WHERE ${where} ORDER BY lower(a.name), a.id LIMIT ? OFFSET ?`, ...args, limit, offset);
 return { agents, total: Number(count?.n ?? 0), offset, nextOffset: offset + agents.length < Number(count?.n ?? 0) ? offset + agents.length : null };
}
export async function createMeeting(owner: string, raw: unknown) {
 const b = keys(raw, ['requestId', 'title', 'objective', 'selection', 'projectId', 'conversationId']);
 if (!meetingId(b.requestId)) invalid('A request id is required');
 // INVITE-ANY-CHAT-01: guests for an existing chat; the chat keeps its project and place.
 if (b.conversationId !== undefined) {
  if (['title', 'objective', 'selection', 'projectId'].some(k => b[k] !== undefined)) invalid('A chat keeps its own title and project');
  if (!meetingId(b.conversationId)) invalid('Invalid conversation');
  return (await startMeetingInChat(owner, b.conversationId, { requestId: b.requestId })).meeting;
 }
 // MEETING-JOIN-01: no selection = start at once with only the main agent; the topic and question come from the first message.
 const hostOnly = b.selection === undefined;
 const title = b.title === undefined ? MEETING_TITLE : text(b.title, 160), objective = b.objective === undefined ? '' : text(b.objective, 4000, !hostOnly);
 const selection: Selection = hostOnly ? { mode: 'agents', departments: [], agentIds: [], headsOnly: false } : selectionInput(b.selection);
 if (b.projectId !== undefined && b.projectId !== null && !meetingId(b.projectId)) invalid('Invalid project');
 const hash = await fingerprint({ title, objective, selection, projectId: b.projectId ?? null }, b.requestId);
 const id = b.requestId, conversationId = randomUUID(), now = new Date().toISOString();
 await sql().tx(function* () {
  const existing = yield* one<Row>('SELECT * FROM meetings WHERE id = ?', id);
  if (existing) { if (existing.owner_id !== owner) missing(); if (existing.request_hash !== hash) conflict('This request was already used for another meeting'); return; }
  if (b.projectId && !(yield* one('SELECT id FROM chat_projects WHERE id = ? AND user_id = ?', b.projectId, owner))) invalid('Project not found');
  const filter = selectionWhere(selection), agents = hostOnly ? [] : yield* all<Agent>(`SELECT a.id,a.name,a.department,a.role FROM agents_config a WHERE ${filter.where} ORDER BY lower(a.name),a.id`, ...filter.args);
  if (!hostOnly && (!agents.length || agents.length > 5000)) invalid('Select between 1 and 5000 agents');
  if (selection.mode === 'agents' && agents.length !== selection.agentIds.length) invalid('One or more selected agents are unavailable');
  if (selection.mode === 'departments' && selection.departments.some(d => !agents.some(a => a.department?.toLowerCase() === d))) invalid(selection.headsOnly ? 'One selected department has no head. Choose its agents instead.' : 'One selected department has no agents');
  const coordinator=(yield* one<Agent>('SELECT id,name,department,role FROM agents_config WHERE is_primary=1 ORDER BY id LIMIT 1'))??agents[0];
  if(!coordinator)invalid('Girru has no main agent to hold the meeting');
  if(!agents.some(a=>a.id===coordinator.id))agents.push(coordinator);
  if(agents.length>5000)invalid('A meeting supports at most 5000 participants including its coordinator');
  yield* run('INSERT INTO chat_sessions (id,user_id,title,model,agent_id,project_id,mode,thinking) VALUES (?,?,?,?,?,?,?,?)', conversationId, owner, title, 'default', coordinator.id, b.projectId ?? null, 'ask', null);
  yield* run('INSERT INTO meetings (id,owner_id,conversation_id,request_hash,title,objective,selection,created_at,updated_at,coordinator_agent_id) VALUES (?,?,?,?,?,?,?,?,?,?)', id, owner, conversationId, hash, title, objective, JSON.stringify(hostOnly ? { ...selection, agentIds: [coordinator.id] } : selection), now, now, coordinator.id);
  for (let i = 0; i < agents.length; i++) yield* run('INSERT INTO meeting_participants(meeting_id,agent_id,position) VALUES (?,?,?)', id, agents[i].id, i);
  // Only the main agent: no opening round to step through; the owner simply talks.
  if (hostOnly) yield* run('UPDATE meetings SET cursor = 1 WHERE id = ?', id);
 }, { immediate: true });
 return getMeeting(owner, id);
}
/**
 * INVITE-ANY-CHAT-01: the owner invites agents into an ordinary or project chat. The chat becomes
 * a live meeting on the SAME conversation (its history, project and sidebar place stay; in_chat=1
 * keeps it out of the Meetings list) with the chat's own agent as coordinator and, at first, the
 * only participant. Guests are then added by changeMeetingAttendance. One meeting per chat: a
 * repeated call returns the meeting already there (created=false).
 */
export async function startMeetingInChat(owner: string, conversationId: string, options: { requestId?: string; coordinatorId?: string } = {}): Promise<{ meeting: Meeting; created: boolean }> {
 if (!meetingId(conversationId)) missing();
 const id = options.requestId ?? randomUUID();
 if (!meetingId(id)) invalid('A request id is required');
 const hash = await fingerprint({ conversationId, inChat: true }, id), now = new Date().toISOString();
 const out = await sql().tx(function* (): Step<{ id: string; created: boolean }> {
  const existing = yield* one<Row>('SELECT * FROM meetings WHERE conversation_id = ?', conversationId);
  if (existing) { if (existing.owner_id !== owner) missing(); return { id: existing.id, created: false }; }
  if (yield* one('SELECT id FROM meetings WHERE id = ?', id)) conflict('This request was already used for another meeting');
  const chat = yield* one<{ title: string | null; agent_id: string | null; archived_at: string | null }>('SELECT title, agent_id, archived_at FROM chat_sessions WHERE id = ? AND user_id = ?', conversationId, owner);
  if (!chat) missing();
  if (chat!.archived_at) conflict('Restore the chat before inviting anyone');
  const wanted = options.coordinatorId ?? chat!.agent_id;
  const coordinator = (wanted ? yield* one<Agent>('SELECT id,name,department,role FROM agents_config WHERE id = ?', wanted) : undefined)
   ?? (yield* one<Agent>('SELECT id,name,department,role FROM agents_config WHERE is_primary=1 ORDER BY id LIMIT 1'));
  if (!coordinator) invalid('This chat has no agent to hold the meeting');
  const title = (chat!.title ?? '').trim().slice(0, 160) || 'Chat';
  // The objective is set, so the next owner message does not rename the chat (nameMeetingFromFirstMessage).
  yield* run('INSERT INTO meetings (id,owner_id,conversation_id,request_hash,title,objective,selection,cursor,created_at,updated_at,coordinator_agent_id,in_chat) VALUES (?,?,?,?,?,?,?,?,?,?,?,1)', id, owner, conversationId, hash, title, title, JSON.stringify({ mode: 'agents', departments: [], agentIds: [coordinator!.id], headsOnly: false }), 1, now, now, coordinator!.id);
  yield* run('INSERT INTO meeting_participants(meeting_id,agent_id,position) VALUES (?,?,0)', id, coordinator!.id);
  return { id, created: true };
 }, { immediate: true });
 return { meeting: await getMeeting(owner, out.id), created: out.created };
}
/** INVITE-ANY-CHAT-01: undo a meeting just started for a chat whose first invitation failed (nothing else happened in it). */
export async function dropUnusedChatMeeting(owner: string, id: string) {
 await q.run("DELETE FROM meetings WHERE id = ? AND owner_id = ? AND in_chat = 1 AND version = 1 AND active_run_id IS NULL AND NOT EXISTS (SELECT 1 FROM meeting_attendance_changes c WHERE c.meeting_id = meetings.id) AND NOT EXISTS (SELECT 1 FROM meeting_turns t WHERE t.meeting_id = meetings.id)", id, owner);
}
async function reconcile(owner: string, id: string) {
 const row = await sql().read(owned(owner, id)); if (!row.active_run_id) return row;
 const live = chatRuns.get(row.active_run_id); if (live?.status === 'running') return row;
 const stored = await q.one<{ status: string }>("SELECT status FROM chat_messages WHERE run_id = ? AND session_id = ? AND role = 'assistant'", row.active_run_id, row.conversation_id);
 const state = live?.status ?? stored?.status;
 // A reservation without a durable reply after restart is paused, never replayed automatically.
 if (!state) { const pending = await q.one<{ status: string }>('SELECT status FROM meeting_turns WHERE run_id = ?', row.active_run_id); if (pending?.status === 'starting' && locks.has(id)) return row; }
 await q.run('UPDATE meeting_turns SET status = ? WHERE run_id = ?', state ?? 'interrupted', row.active_run_id);
 await q.run("UPDATE meetings SET active_run_id = NULL, state = CASE WHEN ? = 1 AND state = 'active' THEN 'paused' ELSE state END, version = version + 1 WHERE id = ? AND owner_id = ? AND active_run_id = ?", !state || state === 'error' || state === 'stopped' ? 1 : 0, id, owner, row.active_run_id);
 return sql().read(owned(owner, id));
}
export async function getMeeting(owner: string, id: string): Promise<Meeting> {
 if (!meetingId(id)) missing(); const reconciled = await reconcile(owner, id);
 const row = await harvestProposals(owner, reconciled) ? await sql().read(owned(owner, id)) : reconciled;
 const count = await q.one<{ n: number }>('SELECT COUNT(*) AS n FROM meeting_participants WHERE meeting_id = ? AND attending=1', id);
 const speaker = row.active_run_id ? await q.one<Agent>('SELECT a.id,a.name,a.department,a.role FROM meeting_turns t JOIN agents_config a ON a.id=t.agent_id WHERE t.run_id = ?', row.active_run_id) : undefined;
 const decisions = await q.all<{ id: string; title: string; description: string; agent_id: string | null; department: string | null; due_date: string | null; enabled: number; board_id: string | null; card_id: string | null }>('SELECT * FROM meeting_decisions WHERE meeting_id = ? AND enabled <> ? ORDER BY position', id, DISMISSED);
 const ready = await q.one("SELECT run_id FROM meeting_turns WHERE meeting_id = ? AND kind = 'summary' AND status = 'complete' LIMIT 1", id);
 const passed = await q.one<{n:number}>('SELECT COUNT(*) AS n FROM meeting_participants WHERE meeting_id = ? AND attending=1 AND position < ?', id, Number(row.cursor));
 const coordinator=row.coordinator_agent_id?await q.one<Agent>('SELECT id,name,department,role FROM agents_config WHERE id=?',row.coordinator_agent_id):undefined;
 return { coordinator:coordinator??null, inChat: Number(row.in_chat ?? 0) === 1, id, conversationId: row.conversation_id, title: row.title, objective: row.objective, state: row.state, version: Number(row.version), count: Number(count?.n ?? 0), cursor: Number(passed?.n ?? 0), activeRunId: row.active_run_id, speaker: speaker ?? null, summary: row.summary, selection: JSON.parse(row.selection), reviewReady: !!ready, decisions: decisions.map(d => ({ id: d.id, title: d.title, description: d.description, agentId: d.agent_id, department: d.department, dueDate: d.due_date, enabled: !!d.enabled, boardId: d.board_id, cardId: d.card_id })) };
}
export async function meetingsFor(owner: string, conversationId?: string) {
 if (conversationId !== undefined && !meetingId(conversationId)) invalid('Invalid conversation');
 if (!conversationId) return { meetings: await q.all<{id:string;conversationId:string;title:string;state:string}>(`SELECT id, conversation_id AS "conversationId", title, state FROM meetings WHERE owner_id=? ORDER BY updated_at DESC LIMIT 50`,owner) };
 const rows=await q.all<{id:string}>('SELECT id FROM meetings WHERE owner_id=? AND conversation_id=?',owner,conversationId);
 return {meetings:await Promise.all(rows.map(r=>getMeeting(owner,r.id)))};
}

export async function changeMeetingState(owner: string, id: string, raw: unknown) {
 const b = keys(raw, ['expectedVersion', 'state']); if (!['active', 'paused', 'review'].includes(b.state) || !Number.isSafeInteger(b.expectedVersion)) invalid('Invalid state');
 const row = await sql().read(owned(owner, id)); if (row.state === 'completed') conflict('Meeting is already completed');
 const result = await q.run('UPDATE meetings SET state = ?, version = version+1 WHERE id = ? AND owner_id = ? AND version = ?', b.state, id, owner, b.expectedVersion);
 if (!result.changes) conflict('Meeting changed. Reload before editing');
 if (b.state !== 'active' && row.active_run_id) { chatRuns.get(row.active_run_id)?.requestStop('the meeting (it ended)'); stopDelegations(row.conversation_id); }
 return getMeeting(owner, id);
}
export type StartMeetingTurn = (input: { userId: string; role: string; c: any; runId: string; message: string; displayMessage?: string; model?: string; agentId: string; images?: string[]; ownModel?: boolean }) => Promise<{ code: number; body: Record<string, unknown> }>;
export async function nextMeetingTurn(owner: string, id: string, raw: unknown, start: StartMeetingTurn) {
 const b = keys(raw, ['requestId', 'agentId', 'message', 'kind', 'images']); if (!meetingId(b.requestId)) invalid('A turn request id is required');
 if (b.agentId !== undefined && !meetingId(b.agentId)) invalid('Invalid participant');
 const kind = b.kind ?? 'discussion'; if (!['discussion', 'summary'].includes(kind)) invalid('Invalid turn');
 const message = b.message === undefined ? '' : text(b.message, 12000, false);
 if (b.images !== undefined && (!Array.isArray(b.images) || b.images.length > 5 || b.images.some((x: unknown) => !meetingId(x)))) invalid('Invalid image references');
 const hash = await fingerprint({ agentId: b.agentId ?? null, message, kind, images: b.images ?? [] }, b.requestId);
 await reconcile(owner, id);
 const reserved = await sql().tx(function* () {
  const row = yield* owned(owner, id);
  const previous = yield* one<{ run_id: string; request_hash: string }>('SELECT * FROM meeting_turns WHERE meeting_id = ? AND request_id = ?', id, b.requestId);
  if (previous) { if (previous.request_hash !== hash) conflict('Turn request was already used'); return { replay: previous.run_id, row }; }
  if (row.state !== 'active' || row.active_run_id || chatRuns.activeFor(row.conversation_id)) conflict('Pause, busy or closed meeting');
  const agent = b.agentId ? yield* one<Agent & { position: number }>('SELECT a.id,a.name,a.department,a.role,p.position FROM agents_config a JOIN meeting_participants p ON p.agent_id=a.id WHERE p.meeting_id = ? AND p.attending=1 AND a.id = ?', id, b.agentId) : yield* one<Agent & { position: number }>('SELECT a.id,a.name,a.department,a.role,p.position FROM agents_config a JOIN meeting_participants p ON p.agent_id=a.id WHERE p.meeting_id = ? AND p.attending=1 AND p.position >= ? ORDER BY p.position LIMIT 1', id, kind === 'summary' ? 0 : Number(row.cursor));
  if (!agent) conflict(b.agentId ? 'The agent is not invited' : 'Every invited agent has had a turn. Select a participant to ask again');
  const runId = randomUUID();
  const changed = yield* run('UPDATE meetings SET active_run_id = ?, cursor = ?, version = version+1 WHERE id = ? AND version = ? AND state = ? AND active_run_id IS NULL', runId, !b.agentId && kind === 'discussion' ? Number(agent!.position) + 1 : Number(row.cursor), id, row.version, 'active');
  if (!changed.changes) conflict('Meeting changed. Try again');
  if(kind==='discussion')yield* run("UPDATE meeting_turns SET status='superseded' WHERE meeting_id=? AND kind='summary'",id);
  yield* run('INSERT INTO meeting_turns(meeting_id,request_id,request_hash,run_id,agent_id,kind,status) VALUES (?,?,?,?,?,?,?)', id, b.requestId, hash, runId, agent!.id, kind, 'starting');
  return { runId, agent, row };
 }, { immediate: true });
 if ('replay' in reserved) return { runId: reserved.replay, replayed: true };
 const { findConversation } = await import('../repositories/chat-conversations.js');
 const c = await findConversation(owner, reserved.row.conversation_id); if (!c) missing();
 const prompt = kind === 'summary' ? summaryPrompt(reserved.row, await realDepartments()) : `Meeting: ${reserved.row.title}\nObjective: ${reserved.row.objective}\nYou are ${reserved.agent!.name} from ${reserved.agent!.department ?? 'the team'}. Contribute as yourself, considering the prior participants' replies. Keep your contribution focused on this agenda. Do not impersonate other participants. Decisions are proposals until the owner approves them.${message ? '\nOwner: '+message : '\nGive your contribution to the discussion.'}`;
 try {
  const out = await start({ userId: owner, role: 'owner', c, runId: reserved.runId, message: prompt, displayMessage: kind === 'summary' ? 'Finish the meeting and prepare its decisions for review.' : message || `Invite ${reserved.agent!.name} to contribute to “${reserved.row.title}”.`, agentId: reserved.agent!.id, ownModel: true /* an attendee answers with its own model */, ...(c?.model ? { model: c.model } : {}), ...(b.images?.length ? { images: b.images } : {}) });
  if (out.code !== 202) throw new MeetingError(out.code, 'meeting_turn_failed', typeof out.body.error === 'string' ? out.body.error : 'The turn could not start');
  await q.run("UPDATE meeting_turns SET status = 'running' WHERE run_id = ?", reserved.runId);
  return { runId: reserved.runId, replayed: false };
 } catch (error) { await q.run("UPDATE meeting_turns SET status = 'error' WHERE run_id = ?", reserved.runId); await q.run("UPDATE meetings SET active_run_id = NULL, state = 'paused', version = version+1 WHERE id = ? AND active_run_id = ?", id, reserved.runId); throw error; }
}
function decisionInput(value: unknown): Decision {
 const b = keys(value, ['id','title','description','agentId','department','dueDate','enabled']);
 if (!meetingId(b.id) || typeof b.enabled !== 'boolean' || b.agentId != null && !meetingId(b.agentId)) invalid('Invalid decision');
 const department = b.department == null || b.department === '' ? null : text(b.department, 64).toLowerCase();
 if (department && !/^[a-z0-9][a-z0-9 _-]{0,63}$/.test(department)) invalid('Invalid department');
 const dueDate = b.dueDate == null || b.dueDate === '' ? null : text(b.dueDate, 10);
 if (dueDate && (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate) || !Number.isFinite(Date.parse(dueDate)) || new Date(dueDate).toISOString().slice(0,10) !== dueDate)) invalid('Invalid due date');
 return { id: b.id, title: text(b.title, 160), description: text(b.description ?? '', 8000, false), agentId: b.agentId ?? null, department, dueDate, enabled: b.enabled, cardId: null, boardId: null };
}
export async function saveMeetingDecisions(owner: string, id: string, raw: unknown) {
 const b = keys(raw, ['expectedVersion','summary','decisions']); if (!Number.isSafeInteger(b.expectedVersion) || !Array.isArray(b.decisions) || b.decisions.length > 200) invalid('Invalid decision list');
 const summary = text(b.summary, 20000, false), decisions: Decision[] = b.decisions.map(decisionInput);
 if (new Set(decisions.map(d=>d.id)).size !== decisions.length) invalid('Duplicate decisions');
 await sql().tx(function* () {
  const row = yield* owned(owner,id); if (row.state !== 'review' || row.active_run_id || row.version !== b.expectedVersion) conflict('Finish the discussion and reload the latest review');
  for(const d of decisions) if(d.agentId && !(yield* one('SELECT agent_id FROM meeting_participants WHERE meeting_id = ? AND agent_id = ?',id,d.agentId))) invalid('Assign decisions to an invited agent');
  const changed = yield* run('UPDATE meetings SET summary = ?, version = version+1 WHERE id = ? AND owner_id = ? AND version = ?',summary,id,owner,b.expectedVersion); if(!changed.changes)conflict('Review changed');
  // Approved (on the board) and dismissed proposals stay as they are; a stale draft cannot bring them back.
  yield* run('DELETE FROM meeting_decisions WHERE meeting_id = ? AND card_id IS NULL AND enabled <> ?',id,DISMISSED);
  for(let i=0;i<decisions.length;i++){const d=decisions[i];if(yield* one('SELECT id FROM meeting_decisions WHERE id = ?',d.id))continue;yield* run('INSERT INTO meeting_decisions(id,meeting_id,title,description,agent_id,department,due_date,enabled,position) VALUES(?,?,?,?,?,?,?,?,?)',d.id,id,d.title,d.description,d.agentId,d.department,d.dueDate,d.enabled?1:0,i);}
 },{immediate:true}); return getMeeting(owner,id);
}
export async function proposeMeetingReview(owner: string,id: string) {
 // getMeeting has already turned the latest summary into proposed tasks (harvestProposals).
 const meeting=await getMeeting(owner,id);if(meeting.activeRunId)conflict('Wait for the summary reply');
 if(meeting.state==='completed')return meeting;
 const answer=await latestSummary(meeting.conversationId,id);
 if(!answer)conflict('Ask for a meeting summary first');
 if(!parseMeetingSummary(answer!.content))invalid('The summary was not structured. You can write or edit the review yourself');
 if(meeting.state!=='review')await changeMeetingState(owner,id,{expectedVersion:meeting.version,state:'review'});
 return getMeeting(owner,id);
}
export async function approveMeeting(owner:string,id:string,raw:unknown) {
 const b=keys(raw,['expectedVersion','boardId']);if(!Number.isSafeInteger(b.expectedVersion)||!meetingId(b.boardId))invalid('Choose a task board');
 await sql().tx(function*(){
  const row=yield* owned(owner,id);if(row.state==='completed'){const previous=yield* one('SELECT id FROM meeting_decisions WHERE meeting_id=? AND card_id IS NOT NULL AND board_id<>? LIMIT 1',id,b.boardId);if(previous)conflict('The decisions were already approved on another board');return;}
  if(row.state!=='review'||row.active_run_id||row.version!==b.expectedVersion)conflict('Reload and review the latest decisions');
  if(!(yield* one('SELECT id FROM boards WHERE id=? AND owner_id=? AND archived=0',b.boardId,owner)))invalid('Task board not found');
  const column=yield* one<{id:string}>('SELECT id FROM board_columns WHERE board_id=? ORDER BY position LIMIT 1',b.boardId);if(!column)invalid('The task board has no column');
  const decisions=(yield* all<{id:string;title:string;description:string;agent_id:string|null;department:string|null;due_date:string|null;enabled:number;card_id:string|null}>('SELECT * FROM meeting_decisions WHERE meeting_id=? ORDER BY position',id)).filter(d=>Number(d.enabled)===1);
  // A proposal approved on its own already has its card.
  for(const d of decisions.filter(d=>!d.card_id)){
   if(!d.agent_id||!(yield* one('SELECT agent_id FROM meeting_participants WHERE meeting_id=? AND agent_id=?',id,d.agent_id)))invalid('Choose an invited agent for every selected task');
   const card=yield* createCardSteps(owner,b.boardId,{columnId:column!.id,title:d.title,description:d.description,agents:[d.agent_id],departments:d.department?[d.department]:[],...(d.due_date?{dueDate:d.due_date}:{})},{conversationId:row.conversation_id});
   yield* run('UPDATE meeting_decisions SET board_id=?,card_id=? WHERE id=? AND meeting_id=?',b.boardId,card.id,d.id,id);
  }
  const note=cleanHandoff({done:[row.title,row.summary.slice(0,300)],next:decisions.slice(0,8).map(d=>d.title),left:[],questions:[]});
  const agent=yield* one<{agent_id:string}>('SELECT agent_id FROM meeting_participants WHERE meeting_id=? ORDER BY position LIMIT 1',id);const agentId=agent?.agent_id??MAIN_AGENT;
  const top=yield* one<{v:number}>('SELECT MAX(version) AS v FROM agent_handoffs WHERE owner_id=? AND agent_id=? AND scope_kind=? AND scope_id=?',owner,agentId,'conversation',row.conversation_id);
  yield* run('INSERT INTO agent_handoffs(id,owner_id,agent_id,scope_kind,scope_id,version,done,remaining,next_steps,open_questions,source) VALUES(?,?,?,?,?,?,?,?,?,?,?)',randomUUID(),owner,agentId,'conversation',row.conversation_id,Number(top?.v??0)+1,JSON.stringify(note.done),JSON.stringify(note.left),JSON.stringify(note.next),JSON.stringify(note.questions),'owner');
  const done=yield* run("UPDATE meetings SET state='completed',version=version+1 WHERE id=? AND owner_id=? AND version=?",id,owner,b.expectedVersion);if(!done.changes)conflict('Meeting changed during approval');
 },{immediate:true});return getMeeting(owner,id);
}

export const MEETING_TITLE = 'Meeting';
/**
 * MEETING-JOIN-01: a meeting started in one click has no question yet; the owner's first
 * message becomes it, and names the meeting and its chat while they still carry the default title.
 * The version stays: naming is not an attendance or review change, so open panels need no reload.
 */
export async function nameMeetingFromFirstMessage(owner: string, conversation: string, message: string) {
 const question = message.trim().slice(0, 4000);
 if (!question || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(question)) return;
 const clean = redactImportText(question).text, line = clean.split('\n').find(l => l.trim())?.trim() ?? '';
 const title = line.length > 80 ? line.slice(0, 79).trimEnd() + '…' : line;
 await sql().tx(function* () {
  const row = yield* one<Row>("SELECT * FROM meetings WHERE owner_id=? AND conversation_id=? AND objective=''", owner, conversation);
  if (!row) return;
  yield* run("UPDATE meetings SET objective=?, title=CASE WHEN title=? AND ?<>'' THEN ? ELSE title END, updated_at=CURRENT_TIMESTAMP WHERE id=? AND objective=''", clean, MEETING_TITLE, title, title, row.id);
  if (title && row.title === MEETING_TITLE) yield* run('UPDATE chat_sessions SET title=? WHERE id=? AND user_id=? AND title=?', title, conversation, owner, MEETING_TITLE);
 });
}
/** The ordinary chat composer may address only an invited participant while a meeting is active. */
export async function assertMeetingWriter(owner: string, conversation: string, agentId?: string | null) {
 const row = await q.one<Row>('SELECT * FROM meetings WHERE owner_id = ? AND conversation_id = ?', owner, conversation);
 if (!row) return;
 if (row.state !== 'active') conflict('Resume the meeting before sending another message');
 const id = agentId || (await q.one<{agent_id:string}>('SELECT agent_id FROM chat_sessions WHERE id=?',conversation))?.agent_id;
 if (!id || !await q.one('SELECT agent_id FROM meeting_participants WHERE meeting_id=? AND agent_id=? AND attending=1',row.id,id)) invalid('Choose an invited meeting participant');
}

/** A new owner contribution invalidates the earlier generated summary, retaining the editable draft until the next review. */
export async function invalidateMeetingSummary(owner: string, conversation: string) {
 await sql().tx(function*(){const row=yield* one<Row>("SELECT * FROM meetings WHERE owner_id=? AND conversation_id=? AND state='active'",owner,conversation);if(!row)return;yield* run("UPDATE meeting_turns SET status='superseded' WHERE meeting_id=? AND kind='summary'",row.id);yield* run('UPDATE meetings SET version=version+1 WHERE id=?',row.id);},{immediate:true});
}

/*
 * MEET-TASKS-01: problems and decisions in a meeting become proposed tasks.
 * When a summary turn completes, its JSON reply is read once (review_run_id marks the run) and
 * every proposal is saved with a short why and one of the workspace's departments. A new summary
 * replaces the still-open proposals; approved (card created) and dismissed ones are kept and never
 * proposed again. Each proposal is approved (a card on the department's board) or dismissed on its
 * own, so the owner does not have to finish the meeting first.
 */
const DISMISSED = -1;
const DEPARTMENT = /^[a-z0-9][a-z0-9 _-]{0,63}$/;
const taskKey = (title: string) => title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const departmentKey = (name: string) => name.trim().toLowerCase().replace(/[\s_-]+/g, ' ');
const clean = (v: unknown, max: number): string | null => { if (typeof v !== 'string') return null; const t = v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/gu, ' ').trim().slice(0, max); return t ? redactImportText(t).text : null; };
/** The departments the workspace's agents belong to (the lower-case names meeting decisions use). */
export async function realDepartments(): Promise<string[]> {
 return (await q.all<{ name: string }>("SELECT DISTINCT lower(department) AS name FROM agents_config WHERE department IS NOT NULL AND department <> '' ORDER BY 1")).map(d => d.name).filter(d => DEPARTMENT.test(d)).slice(0, 200);
}
function summaryPrompt(row: Row, departments: string[]) {
 return `Meeting: ${row.title}\nObjective: ${row.objective}\nSummarize this meeting from the recorded discussion. Return only JSON with "summary" (text) and "decisions" (array, maximum 30 items). `
  + 'Every decision that was made and every problem, risk or open issue that was raised becomes one proposed task, even when nobody asked for a task. '
  + 'Each item has "title" (a short task to do), "description" (one or two sentences: why, naming the problem or decision from the discussion), "kind" ("decision" or "problem"), '
  + '"agentId" (only an exact participant id if known, otherwise null), "assigneeName" (exact recorded participant name, otherwise null), '
  + `"department" (${departments.length ? `exactly one of: ${departments.join(', ')}; null if unsure` : 'null'}). `
  + 'Do not repeat an item, and do not invent work that was not discussed. With no recorded discussion, return an empty decisions array. Do not execute actions or create tasks; the owner approves each proposal.';
}
/** Reads a summary reply: plain JSON, fenced JSON, or JSON with a sentence around it. Null when it is not a summary. */
export function parseMeetingSummary(content: string): { summary: string; items: Record<string, unknown>[] } | null {
 const raw = content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, ''), from = raw.indexOf('{'), to = raw.lastIndexOf('}');
 for (const candidate of from >= 0 && to > from && (from > 0 || to < raw.length - 1) ? [raw, raw.slice(from, to + 1)] : [raw]) {
  try {
   const v = JSON.parse(candidate);
   if (v && typeof v === 'object' && !Array.isArray(v) && typeof v.summary === 'string' && Array.isArray(v.decisions)) return { summary: v.summary, items: v.decisions.slice(0, 30).filter((x: unknown) => !!x && typeof x === 'object' && !Array.isArray(x)) };
  } catch { /* try the next reading */ }
 }
 return null;
}
function latestSummary(conversationId: string, id: string) {
 return q.one<{ content: string; run_id: string }>("SELECT m.content,t.run_id FROM meeting_turns t JOIN chat_messages m ON m.run_id=t.run_id AND m.session_id=? AND m.role='assistant' WHERE t.meeting_id=? AND t.kind='summary' AND t.status='complete' ORDER BY m.created_at DESC, m.id DESC LIMIT 1", conversationId, id);
}
/** Saves the proposals of a newly completed summary once. True when the meeting changed. */
async function harvestProposals(owner: string, row: Row): Promise<boolean> {
 if (row.active_run_id || row.state === 'completed') return false;
 const answer = await latestSummary(row.conversation_id, row.id);
 if (!answer || answer.run_id === row.review_run_id) return false;
 const parsed = parseMeetingSummary(answer.content), known = await realDepartments(), items: Omit<Decision, 'id' | 'enabled' | 'boardId' | 'cardId' | 'dueDate'>[] = [];
 for (const o of parsed?.items ?? []) {
  const title = clean(o.title, 160); if (!title) continue;
  let agent = meetingId(o.agentId) ? await q.one<Agent>('SELECT a.id,a.name,a.department,a.role FROM meeting_participants p JOIN agents_config a ON a.id=p.agent_id WHERE p.meeting_id=? AND a.id=?', row.id, o.agentId) : undefined;
  if (!agent && typeof o.assigneeName === 'string' && o.assigneeName.length <= 160) {
   const matches = await q.all<Agent>('SELECT a.id,a.name,a.department,a.role FROM meeting_participants p JOIN agents_config a ON a.id=p.agent_id WHERE p.meeting_id=? AND a.name=? LIMIT 2', row.id, o.assigneeName);
   if (matches.length === 1) agent = matches[0];
  }
  const asked = typeof o.department === 'string' ? known.find(k => departmentKey(k) === departmentKey(o.department as string)) : undefined;
  const own = agent?.department?.toLowerCase();
  items.push({ title, description: clean(o.description ?? o.why, 8000) ?? '', agentId: agent?.id ?? null, department: asked ?? (own && DEPARTMENT.test(own) ? own : null) });
 }
 return sql().tx(function* () {
  const fresh = yield* owned(owner, row.id);
  if (fresh.review_run_id === answer.run_id || fresh.active_run_id || fresh.state === 'completed') return false;
  // An unreadable reply changes nothing; the review explains it and the owner can write the tasks.
  if (!parsed) { yield* run('UPDATE meetings SET review_run_id=? WHERE id=?', answer.run_id, row.id); return false; }
  const kept = yield* all<{ title: string }>('SELECT title FROM meeting_decisions WHERE meeting_id=? AND (card_id IS NOT NULL OR enabled=?)', row.id, DISMISSED);
  const seen = new Set(kept.map(k => taskKey(k.title)));
  yield* run('DELETE FROM meeting_decisions WHERE meeting_id=? AND card_id IS NULL AND enabled<>?', row.id, DISMISSED);
  let position = Number((yield* one<{ p: number | null }>('SELECT MAX(position) AS p FROM meeting_decisions WHERE meeting_id=?', row.id))?.p ?? -1) + 1;
  for (const d of items) {
   const key = taskKey(d.title); if (!key || seen.has(key)) continue; seen.add(key);
   yield* run('INSERT INTO meeting_decisions(id,meeting_id,title,description,agent_id,department,due_date,enabled,position) VALUES(?,?,?,?,?,?,?,?,?)', randomUUID(), row.id, d.title, d.description, d.agentId, d.department, null, 1, position++);
  }
  yield* run('UPDATE meetings SET summary=?, review_run_id=?, version=version+1 WHERE id=?', clean(parsed.summary, 20000) ?? '', answer.run_id, row.id);
  return true;
 }, { immediate: true });
}
type DecisionRow = { id: string; title: string; description: string; agent_id: string | null; department: string | null; due_date: string | null; enabled: number; board_id: string | null; card_id: string | null };
function* proposal(owner: string, id: string, decisionId: unknown): Step<{ row: Row; d: DecisionRow }> {
 if (!meetingId(id)) missing();
 const row = yield* owned(owner, id);
 if (!meetingId(decisionId)) invalid('Invalid proposed task');
 const d = yield* one<DecisionRow>('SELECT * FROM meeting_decisions WHERE id=? AND meeting_id=?', decisionId as string, id);
 return { row, d: d ?? missing() };
}
/** The department's own board, else the company board, else the first open board. */
function* boardFor(owner: string, department: string | null): Step<string | null> {
 const own = department ? yield* one<{ id: string }>('SELECT b.id FROM boards b JOIN board_departments d ON d.board_id=b.id WHERE b.owner_id=? AND b.archived=0 AND lower(d.department)=? AND (SELECT COUNT(*) FROM board_departments x WHERE x.board_id=b.id)=1 ORDER BY b.created_at,b.id LIMIT 1', owner, department) : undefined;
 const company = own ?? (yield* one<{ id: string }>('SELECT b.id FROM boards b WHERE b.owner_id=? AND b.archived=0 AND NOT EXISTS (SELECT 1 FROM board_departments d WHERE d.board_id=b.id) ORDER BY b.created_at,b.id LIMIT 1', owner));
 return (company ?? (yield* one<{ id: string }>('SELECT id FROM boards WHERE owner_id=? AND archived=0 ORDER BY created_at,id LIMIT 1', owner)))?.id ?? null;
}
/** One click: the proposal becomes a card on the board of its department (or the board the owner names). Repeating it changes nothing. */
export async function approveMeetingDecision(owner: string, id: string, decisionId: string, raw: unknown = {}) {
 const b = keys(raw ?? {}, ['boardId']); if (b.boardId !== undefined && !meetingId(b.boardId)) invalid('Choose a task board');
 // The first board of a new workspace is made the same way the Tasks page makes it.
 if (!(await q.one('SELECT id FROM boards WHERE owner_id=? LIMIT 1', owner))) { const { listBoards } = await import('./task-board.js'); await listBoards(owner); }
 await sql().tx(function* () {
  const { row, d } = yield* proposal(owner, id, decisionId);
  if (d.card_id) return;
  if (Number(d.enabled) === DISMISSED) conflict('This proposed task was dismissed');
  const boardId = b.boardId ?? (yield* boardFor(owner, d.department));
  if (!boardId || !(yield* one('SELECT id FROM boards WHERE id=? AND owner_id=? AND archived=0', boardId, owner))) invalid('Task board not found');
  const column = yield* one<{ id: string }>('SELECT id FROM board_columns WHERE board_id=? ORDER BY position LIMIT 1', boardId); if (!column) invalid('The task board has no column');
  const agent = d.agent_id && (yield* one('SELECT agent_id FROM meeting_participants WHERE meeting_id=? AND agent_id=?', id, d.agent_id)) ? d.agent_id : null;
  const card = yield* createCardSteps(owner, boardId!, { columnId: column!.id, title: d.title, description: d.description, agents: agent ? [agent] : [], ...(d.department ? { departments: [d.department] } : {}), ...(d.due_date ? { dueDate: d.due_date } : {}) }, { conversationId: row.conversation_id });
  yield* run('UPDATE meeting_decisions SET board_id=?,card_id=?,enabled=1 WHERE id=? AND meeting_id=?', boardId, card.id, d.id, id);
 }, { immediate: true });
 return getMeeting(owner, id);
}
/** Dismiss hides a proposal; a later summary does not propose the same task again. */
export async function dismissMeetingDecision(owner: string, id: string, decisionId: string) {
 await sql().tx(function* () {
  const { d } = yield* proposal(owner, id, decisionId);
  if (d.card_id) conflict('This task is already on the board');
  yield* run('UPDATE meeting_decisions SET enabled=? WHERE id=? AND meeting_id=?', DISMISSED, d.id, id);
 }, { immediate: true });
 return getMeeting(owner, id);
}

/** CHAT-MENTION-01: the owner tagged agents with "@" in a meeting chat: those not present join it
 * (the owner asked for them by name), so they can answer there. Returns the ids that joined.
 */
export async function joinTaggedToMeeting(owner: string, conversation: string, agentIds: readonly string[]): Promise<string[]> {
  if (!agentIds.length) return [];
  return sql().tx(function* (): Step<string[]> {
    const row = yield* one<Row>("SELECT * FROM meetings WHERE owner_id=? AND conversation_id=? AND state='active'", owner, conversation);
    if (!row) return [];
    const before = yield* all<{ agent_id: string; position: number; attending: number }>('SELECT agent_id,position,attending FROM meeting_participants WHERE meeting_id=?', row.id);
    let position = before.reduce((max, p) => Math.max(max, Number(p.position)), -1) + 1;
    const joined: string[] = [];
    for (const id of new Set(agentIds)) {
      if (!(yield* one('SELECT id FROM agents_config WHERE id=?', id))) continue;
      const had = before.find(p => p.agent_id === id);
      if (had && Number(had.attending)) continue;
      if (had) yield* run('UPDATE meeting_participants SET attending=1 WHERE meeting_id=? AND agent_id=?', row.id, id);
      else yield* run('INSERT INTO meeting_participants(meeting_id,agent_id,position,attending) VALUES(?,?,?,1)', row.id, id, position++);
      joined.push(id);
    }
    if (joined.length) {
      yield* run('UPDATE meetings SET version=version+1,updated_at=CURRENT_TIMESTAMP WHERE id=?', row.id);
      yield* run("UPDATE meeting_turns SET status='superseded' WHERE meeting_id=? AND kind='summary'", row.id);
    }
    return joined;
  }, { immediate: true });
}
