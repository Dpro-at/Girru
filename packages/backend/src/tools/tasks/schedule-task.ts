/**
 * AGENT-SCHEDULE-01: the agent keeps the owner's standing wishes ("every Thursday do …", "publish something every day"):
 * it makes a task that repeats, lists what repeats, and pauses, moves or stops one. Only in the owner's own Auto chat,
 * and only in the reply to a message the owner wrote, never from work that started by itself. Each run writes what happened back into this chat.
 */
import type { Tool, ToolExecutionContext, ToolResult } from '../types.js';
import { currentChatRun } from '../../services/chat-run-context.js';
import { all, sql } from '../../repositories/sql-steps.js';
import { autoOwnerTurn } from '../board/board-suggest.js';

const OPS = ['create', 'list', 'change', 'pause', 'resume', 'stop', 'quiet'];
const ok = (text: string, details?: Record<string, unknown>): ToolResult => ({ content: [{ type: 'text', text }], ...(details ? { details } : {}) });
const fail = (text: string): ToolResult => ({ content: [{ type: 'text', text }], error: text });

async function agentNamed(name: string): Promise<string | undefined> {
  const rows = await sql().read(all<{ id: string; name: string }>('SELECT id, name FROM agents_config'));
  return rows.find((a) => a.id === name || a.name.trim().toLowerCase() === name.trim().toLowerCase())?.id;
}

export const scheduleTaskTool: Tool = {
  name: 'schedule_task',
  description: 'quiet: the owner tells you in this chat to stop or to leave them alone; nothing more is written or started here until they write again. Remember and do something again and again for the owner: "every Thursday at 9 do this", "publish something every day". create makes a task on the board that an agent does at each time; what it did is written back into this chat. list shows everything that repeats, reminders too; change (another time), pause, resume and stop take an id from list. Use it only when the owner asked for it. To only remind the owner use create_reminder; for a rule about how agents work use rule_suggest. Work runs while Girru is open on this computer, with the same approvals as always.',
  selfOnly: true,
  input_schema: { type: 'object', properties: {
    operation: { type: 'string', enum: OPS },
    instructions: { type: 'string', description: 'create: what the agent does each time, complete on its own (it starts without this chat); the first line is the title. Up to 5000 characters.' },
    every: { type: 'string', enum: ['hourly', 'daily', 'weekly'], description: 'create, change' },
    at: { type: 'string', description: 'create, change: local time like 09:00 (hourly: only the minutes count)' },
    weekday: { type: 'number', description: 'weekly: 0 = Sunday to 6 = Saturday' },
    agent: { type: 'string', description: 'create: optional team agent name that does it; default is you' },
    id: { type: 'string', description: 'change, pause, resume, stop: the id from list' },
  }, required: ['operation'] },
  async execute(params, context?: ToolExecutionContext): Promise<ToolResult> {
    const p = (params ?? {}) as Record<string, unknown>, op = String(p.operation);
    if (!OPS.includes(op)) return fail(`operation must be one of ${OPS.join(', ')}.`);
    const auto = await autoOwnerTurn(context);
    if (!auto) return fail('Not here: only in the owner\'s own chat in Auto. The owner sets schedules in Runs › Scheduled.');
    if (op !== 'list' && currentChatRun()?.ownerTyped?.() !== true) return fail('Not changed: only in the reply to a message the owner wrote, never from work that started by itself. Tell the owner; when they answer, you can set it.');
    const S = await import('../../services/scheduled-tasks.js');
    const { BoardError } = await import('../../services/task-board.js');
    try {
      if (op === 'list') {
        const list = await S.ownedSchedules(auto.ownerId);
        return ok(list.length ? list.map((s) => `- ${s.id} · ${s.kind} · ${s.title} · ${s.when}${s.paused ? ' · paused' : ` · next ${new Date(s.next ?? '').toLocaleString('sv-SE').slice(0, 16)}`}`).join('\n') : 'Nothing repeats yet.');
      }
      if (op === 'create') {
        let agentId = context?.agentId;
        if (typeof p.agent === 'string' && p.agent.trim() && !(agentId = await agentNamed(p.agent))) return fail(`Not set: no team agent named "${p.agent}".`);
        const made = await S.scheduleTask(auto.ownerId, { instructions: p.instructions, every: p.every, at: p.at, ...(p.weekday !== undefined ? { weekday: p.weekday } : {}), ...(agentId ? { agentId } : {}) }, auto.conversationId);
        return ok(`Set: ${S.whenText(made.schedule.every, made.schedule.at, made.schedule.weekday)}. Next: ${new Date(made.schedule.nextRun).toLocaleString('sv-SE').slice(0, 16)}. Id task:${made.cardId}. What each run did is written into this chat. It runs while Girru is open.`, { cardId: made.cardId, boardId: made.boardId });
      }
      if (op === 'quiet') {
        await (await import('../../services/chat-quiet.js')).setChatQuiet(auto.conversationId, true);
        return ok('Quiet: after this reply nothing more is written or started in this chat until the owner writes again. Repeating tasks of this chat wait too; reminders still come. Say so in one short sentence and stop working.');
      }
      if (typeof p.id !== 'string') return fail('id is required (take it from list).');
      if (op === 'change' && p.every === undefined && p.at === undefined && p.weekday === undefined) return fail('change needs every, at or weekday.');
      const out = await S.changeSchedule(auto.ownerId, p.id, op === 'change' ? { ...(p.every !== undefined ? { every: p.every } : {}), ...(p.at !== undefined ? { at: p.at } : {}), ...(p.weekday !== undefined ? { weekday: p.weekday } : {}) } : op === 'stop' ? { stop: true } : { paused: op === 'pause' });
      if (!out) return fail('Nothing that repeats has that id; look at list again.');
      return ok(out === 'stopped' ? 'It does not repeat any more. A task\'s card stays on the board.' : `Now: ${out.title}, ${out.when}${out.paused ? ', paused' : ''}.`);
    } catch (err) {
      if (err instanceof BoardError) return fail(`Not set: ${err.message}.`);
      throw err;
    }
  },
};
