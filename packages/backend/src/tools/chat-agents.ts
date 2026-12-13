/**
 * BOT-CHAT-01: agents use the Bot place the way the owner does — only in the owner's own chat.
 *  - chat_agents_list: read only; every agent with its department, mark (main / department head) and direct chat.
 *  - chat_open_with_agent: the owner's window shows the Bot place and opens the direct chat with one agent
 *    (or a new one); nothing is sent, nothing else changes.
 *  - chat_agent_pin: pin or hide an agent in the owner's Bot list (both undoable, like the owner's right-click).
 */
import type { Tool, ToolExecutionContext, ToolResult } from './types.js';
import { one, sql } from '../repositories/sql-steps.js';
import { listConversations } from '../repositories/chat-conversations.js';
import { changeBotPrefs, chatAgents } from '../services/chat-agents.js';

const text = (t: string, error?: string): ToolResult => ({ content: [{ type: 'text', text: t }], ...(error ? { error } : {}) });
const AGENT_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,119}$/;

/** The owner's own chat (not a channel, task, hand-off or delegated part): the owner's id, else null. */
async function ownerChat(c: ToolExecutionContext | undefined): Promise<string | null> {
  if (!c?.userId || !c.sessionId || c.toolPolicy || c.taskId || c.taskRun || c.delegation || c.delegatedFrom?.length) return null;
  try {
    const row = await sql().read(one<{ role: string }>('SELECT u.role FROM users u JOIN chat_sessions s ON s.user_id = u.id WHERE u.id = ? AND s.id = ?', c.userId, c.sessionId));
    return row?.role === 'owner' ? c.userId : null;
  } catch { return null; }
}
const NOT_HERE = 'Bot chats: only in the owner’s own chats.';

export const chatAgentsListTool: Tool = {
  name: 'chat_agents_list',
  description: 'List every agent as the owner sees them in Chat › Bot: name, department, whether it is the main agent or a department head, whether the owner already has a direct (one to one) chat with it, and what waits for the owner there. Optional department filters by department name. Read only.',
  input_schema: { type: 'object', properties: { department: { type: 'string', description: 'Optional: only this department (name, any case).' } }, required: [] },
  async execute(params, context) {
    const owner = await ownerChat(context);
    if (!owner) return text(NOT_HERE, 'not here');
    if (params?.department !== undefined && (typeof params.department !== 'string' || params.department.length > 80)) return text('department must be a short name.', 'bad department');
    const all = await chatAgents(owner, await listConversations(owner, 1000));
    const want = typeof params?.department === 'string' ? params.department.trim().toLowerCase() : '';
    const agents = all.agents.filter((a) => !want || (a.department ?? '').toLowerCase() === want);
    const line = (a: typeof agents[number]) => `- ${a.name} (${a.id}) · ${a.mark === 'main' ? 'main agent' : a.mark === 'head' ? `head of ${a.department}` : a.department ?? 'no department'}${a.chat ? ' · has a direct chat' : ''}${a.chat?.waiting ? ` · ${a.chat.waiting} waiting for the owner` : ''}${a.pinned ? ' · pinned' : ''}${a.hidden ? ' · hidden from the list' : ''}`;
    const body = agents.length ? agents.map(line).join('\n') : want ? `No agents in ${params.department}.` : 'No agents yet.';
    return { content: [{ type: 'text', text: body }], data: { success: true, agents, departments: all.departments } } as ToolResult;
  },
};

export const chatOpenWithAgentTool: Tool = {
  name: 'chat_open_with_agent',
  description: 'Show the owner Chat › Bot and open their direct (one to one) chat with an agent — the latest one, or a new empty chat when there is none or new is true. Without agent_id it only shows the Bot list. Use it when the owner asks to talk to an agent directly. It sends nothing and changes nothing else.',
  input_schema: { type: 'object', properties: {
    agent_id: { type: 'string', description: 'The agent (id from chat_agents_list).' },
    new: { type: 'boolean', description: 'Optional: start a new chat with the agent instead of opening the latest.' },
  }, required: [] },
  async execute(params, context) {
    const owner = await ownerChat(context);
    if (!owner) return text(NOT_HERE, 'not here');
    if (params?.new !== undefined && typeof params.new !== 'boolean') return text('new must be true or false.', 'bad input');
    if (params?.agent_id === undefined) return { content: [{ type: 'text', text: 'The owner’s window shows the Bot list.' }], data: { success: true } } as ToolResult;
    if (typeof params.agent_id !== 'string' || !AGENT_ID.test(params.agent_id)) return text('agent_id must be an agent id from chat_agents_list.', 'bad id');
    const found = (await chatAgents(owner, await listConversations(owner, 1000))).agents.find((a) => a.id === params.agent_id);
    if (!found) return text('No agent with that id.', 'not found');
    const fresh = params.new === true || !found.chat;
    return { content: [{ type: 'text', text: `The owner’s window shows ${fresh ? 'a new chat' : 'the direct chat'} with ${found.name}.` }], data: { success: true, agentId: found.id, chatId: fresh ? null : found.chat!.id } } as ToolResult;
  },
};

export const chatAgentPinTool: Tool = {
  name: 'chat_agent_pin',
  description: 'Pin an agent to the top of the owner’s Chat › Bot list, or hide it from that list (the agent stays in the team). Give pinned and/or hidden as true or false. Undoable by the owner with the same right-click.',
  input_schema: { type: 'object', properties: {
    agent_id: { type: 'string', description: 'The agent (id from chat_agents_list).' },
    pinned: { type: 'boolean' }, hidden: { type: 'boolean' },
  }, required: ['agent_id'] },
  async execute(params, context) {
    const owner = await ownerChat(context);
    if (!owner) return text(NOT_HERE, 'not here');
    if (typeof params?.agent_id !== 'string' || !AGENT_ID.test(params.agent_id)) return text('agent_id must be an agent id from chat_agents_list.', 'bad id');
    const pinned = params.pinned, hidden = params.hidden;
    if ((pinned === undefined && hidden === undefined) || (pinned !== undefined && typeof pinned !== 'boolean') || (hidden !== undefined && typeof hidden !== 'boolean')) return text('Give pinned and/or hidden as true or false.', 'bad input');
    const prefs = await changeBotPrefs(owner, { agentId: params.agent_id, ...(pinned !== undefined ? { pinned } : {}), ...(hidden !== undefined ? { hidden } : {}) });
    if (!prefs) return text('No agent with that id.', 'not found');
    return { content: [{ type: 'text', text: 'Saved. The owner’s Bot list shows the change.' }], data: { success: true, prefs } } as ToolResult;
  },
};
