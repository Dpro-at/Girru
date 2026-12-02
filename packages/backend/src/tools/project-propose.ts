/**
 * PROJECT-CHAT-01: the agent proposes a project for a folder the owner named in chat.
 * It makes nothing: the chat shows one card (name, description, departments, readers)
 * with Confirm, Edit and Cancel, and only the owner's Confirm creates the project,
 * through the same owner-only route as New project. Reading the folder is read only
 * (services/project-proposal.ts), so it is self-only like computer_offer, but it runs
 * only in the owner's own chat with the main conversation agent.
 */
import type { Tool, ToolExecutionContext, ToolResult } from './types.js';
import { one, sql } from '../repositories/sql-steps.js';

export const PROJECT_PROPOSE_TOOL = 'project_propose';
const fail = (text: string): ToolResult => ({ content: [{ type: 'text', text }], error: text });

/** The owner's own chat, not a channel, task, hand-off or delegated part. */
async function ownerChat(c: ToolExecutionContext | undefined): Promise<string | null> {
  if (!c?.userId || !c.sessionId || c.chatPlan !== true || c.toolPolicy || c.taskId || c.taskRun || c.delegation || c.delegatedFrom?.length) return null;
  try {
    const row = await sql().read(one<{ role: string }>('SELECT u.role FROM users u JOIN chat_sessions s ON s.user_id = u.id WHERE u.id = ? AND s.id = ?', c.userId, c.sessionId));
    return row?.role === 'owner' ? c.userId : null;
  } catch { return null; }
}

export const projectProposeTool: Tool = {
  name: PROJECT_PROPOSE_TOOL,
  selfOnly: true,
  description: 'Propose a new project for a folder on this computer when the owner asks for one (e.g. "make a project for ~/code/shop"). Reads the folder (top-level names, README, package files; never secrets) and returns a name, a description, departments and readers (agents that may read it), filled from the folder and from what you pass. Nothing is created: the owner sees one card with Confirm, Edit and Cancel. Call it once with only `folder`; call again with your own name/description/departments/readers only if the first result is clearly wrong. Then stop and wait for the owner.',
  input_schema: {
    type: 'object',
    properties: {
      folder: { type: 'string', description: 'Full path of the folder, "~/" allowed, e.g. "~/code/shop"' },
      name: { type: 'string', description: 'Project name (up to 80 characters); leave out to take it from the folder' },
      description: { type: 'string', description: 'One or two plain sentences on what the project is' },
      departments: { type: 'array', items: { type: 'string' }, description: 'Department names or ids from the workspace (the first is the main one)' },
      readers: { type: 'array', items: { type: 'string' }, description: 'Agent names or ids that may read the project; leave out to use the departments\' agents and the main agent' },
    },
    required: ['folder'],
  },
  idempotent: true,
  async execute(params, context): Promise<ToolResult> {
    const owner = await ownerChat(context);
    if (!owner) return fail('Not proposed: only the owner can make a project, in their own chat.');
    if (typeof params.folder !== 'string' || !params.folder.trim()) return fail('Not proposed: folder is required.');
    const { proposeProject } = await import('../services/project-proposal.js');
    const { ProjectInputError } = await import('../repositories/chat-conversations.js');
    try {
      const p = await proposeProject(owner, { folder: params.folder, name: params.name, description: params.description, departments: params.departments, readers: params.readers });
      if (p.existing) return { content: [{ type: 'text', text: `This folder is already the project "${p.existing.name}". Nothing new was proposed; tell the owner.` }], details: { projectProposal: { existing: p.existing } } };
      const lines = [
        `Proposal shown to the owner as a card. Nothing is created until they press Confirm; wait for their reply.`,
        `Name: ${p.name}`,
        `Description: ${p.description || '(none)'}`,
        `Departments: ${p.departments.map((d) => d.name).join(', ')}`,
        `Readers: ${p.everyone ? 'every agent' : p.readers.map((r) => r.name).join(', ')}`,
        ...(p.unknown.length ? [`Not found (left out): ${p.unknown.join(', ')}`] : []),
        `Folder looks like: ${p.facts.kinds.join(', ') || 'unknown'}; top-level: ${p.facts.files.slice(0, 30).join(' ')}`,
        ...(p.facts.readme ? [`README says: ${p.facts.readme}`] : []),
        `Workspace departments: ${p.options.departments.map((d) => d.name).join(', ')}`,
      ];
      return { content: [{ type: 'text', text: lines.join('\n') }], details: { projectProposal: { folder: p.folder, name: p.name, description: p.description, departments: p.departments, readers: p.readers, everyone: p.everyone } } };
    } catch (err) {
      if (err instanceof ProjectInputError) return fail(`Not proposed: ${err.message}.`);
      throw err;
    }
  },
};
