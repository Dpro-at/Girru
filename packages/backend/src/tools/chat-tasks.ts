/**
 * CHAT-TASKS-01 (CH14): agents read a chat's tasks the way the owner sees them in the Tasks tab (chat_tasks), and may
 * open that tab for the owner (ui_open_panel). Only in the owner's own chat; chat_tasks reads this chat or a session
 * it started, never another chat. ui_open_panel changes nothing: the owner's window shows the tab once.
 */
import type { Tool, ToolResult, ToolExecutionContext } from './types.js';
import { findConversation } from '../repositories/chat-conversations.js';
import { chatTasks, tasksText } from '../services/chat-tasks.js';

const text = (t: string, error?: string): ToolResult => ({ content: [{ type: 'text', text: t }], ...(error ? { error } : {}) });
const own = (context?: ToolExecutionContext) => !!context?.userId && !!context.sessionId && !context.toolPolicy;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const chatTasksTool: Tool = {
  name: 'chat_tasks',
  description: 'Read the tasks of this chat as the owner sees them in the Tasks tab: each plan with its steps (done, now, waiting, skipped), who does it, and what waits for the owner; sessions this chat started are included. Optional chat_id: a session this chat started. Read only.',
  input_schema: { type: 'object', properties: { chat_id: { type: 'string', description: 'Optional: a session this chat started.' } }, required: [] },
  async execute(params, context) {
    if (!own(context)) return text('Tasks: only in the owner’s own chats.', 'not here');
    let id = context!.sessionId!;
    if (params?.chat_id !== undefined) {
      if (typeof params.chat_id !== 'string' || !UUID.test(params.chat_id)) return text('Tasks: chat_id must be a session id.', 'bad id');
      const child = await findConversation(context!.userId!, params.chat_id);
      if (!child || (child.id !== id && child.parentId !== id)) return text('Tasks: only this chat or a session it started.', 'not here');
      id = child.id;
    }
    const t = await chatTasks(context!.userId!, id);
    if (!t) return text('Tasks: this chat was not found.', 'not found');
    return { content: [{ type: 'text', text: tasksText(t, id) }], data: { success: true, waits: t.waits, tasks: t.tasks } } as ToolResult;
  },
};

export const PANEL_TABS = ['tasks', 'details', 'changes', 'files'] as const;
export const uiOpenPanelTool: Tool = {
  name: 'ui_open_panel',
  description: 'Show the owner a tab of this chat’s side panel: "tasks" (the plan and what waits), "details", "changes" or "files". Use it once when pointing the owner at something there, instead of pasting it into the reply. It changes nothing else.',
  input_schema: { type: 'object', properties: { tab: { type: 'string', enum: [...PANEL_TABS], description: 'The tab to show.' } }, required: ['tab'] },
  async execute(params, context) {
    if (!own(context)) return text('The side panel shows only in the owner’s own chats.', 'not here');
    if (!(PANEL_TABS as readonly string[]).includes(params?.tab as string)) return text('tab must be tasks, details, changes or files.', 'bad tab');
    return { content: [{ type: 'text', text: `The owner’s window shows the ${params.tab} tab.` }], data: { success: true, tab: params.tab } } as ToolResult;
  },
};
