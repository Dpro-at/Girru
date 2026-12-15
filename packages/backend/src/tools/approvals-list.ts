/**
 * approvals_list (APPROVAL-CALM-01, Mohamed 2026-12-03 "its own only"): the requests THIS agent asked for that still
 * wait for the owner, in the same plain words the owner sees (summary + question). Read only. Never another agent's
 * requests, never the parameters, never a way to approve: only the owner decides, in the chat box or in Approvals.
 */
import type { Tool, ToolResult, ToolExecutionContext } from './types.js';
import { listApprovals } from './approvals.js';
import { approvalAsk } from './approval-ask.js';

/** The owner's words, told to the agent itself ("An agent wants to …" → "You want to …"). */
const ownWords = (a: { summary: string; question: string }) => ({ ...a, summary: a.summary.replace(/^An agent wants to /, 'You want to ') });

export const approvalsListTool: Tool = {
  name: 'approvals_list',
  description: 'List your own requests that still wait for the owner’s answer (read only): what each asks in plain words, its question, and when you asked. Only your own requests; you cannot approve, deny or change them. Use it to tell the owner briefly what waits; do not repeat the details.',
  input_schema: { type: 'object', properties: { thisChat: { type: 'boolean', description: 'Only requests from this chat.' } }, required: [] },
  async execute(params: Record<string, unknown>, context?: ToolExecutionContext): Promise<ToolResult> {
    const agentId = context?.agentId;
    if (!agentId) return { content: [{ type: 'text', text: 'Waiting requests: no agent for this run, so there is nothing of yours to list.' }], error: 'no agent' };
    let rows;
    try { rows = await listApprovals({ status: 'pending', agentId, limit: 50 }); }
    catch { return { content: [{ type: 'text', text: 'Waiting requests: could not be read now.' }], error: 'unavailable' }; }
    if (params?.thisChat === true) rows = rows.filter(r => !!context?.sessionId && r.sessionId === context.sessionId);
    const items = rows.filter(r => r.agentId === agentId).map(r => ({ id: r.id, ...ownWords(approvalAsk(r.toolName, r.category)), level: r.level, requestedAt: r.requestedAt, inThisChat: !!context?.sessionId && r.sessionId === context.sessionId }));
    const text = items.length
      ? items.map(i => `- ${i.summary} ${i.question} (${i.level === 'final' ? 'cannot be undone' : 'careful'}; asked ${i.requestedAt}${i.inThisChat ? ', in this chat' : ''})`).join('\n')
      : 'Nothing of yours waits for the owner.';
    return { content: [{ type: 'text', text }], data: { success: true, waiting: items } } as ToolResult;
  },
};
