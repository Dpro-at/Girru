/**
 * AVATAR-MAKE-01 (board AV15): avatar_design, the agent's hands in a "Make your own…" chat.
 * Offered only to the chat's own agent in the owner's own chat that started with the Avatar designer skill
 * (trusted registry flag avatarDesigner); execution checks the same again. It shows pictures in the reply
 * (the skill's examples, or pictures from the chat's show/ folder) and applies the kit from the chat's avatar/
 * folder: checked like a Store avatar, used at once, the old one kept for the owner's Undo.
 * It never reads a path from the model beyond a plain picture name, and never sends anything anywhere.
 */
import type { Tool, ToolResult, ToolExecutionContext } from './types.js';
import { currentChatRun } from '../services/chat-run-context.js';
import { DesignError, applyAvatarDesign, avatarDesigner, designChat, designPictures } from '../services/avatar-design.js';

const text = (t: string, error?: string): ToolResult => ({ content: [{ type: 'text', text: t }], ...(error ? { error } : {}) });
const OPS = ['show', 'apply'] as const;

/** The line the owner's window reads to show the usual Undo notice (agent, new version, version before or none). */
export const appliedLine = (name: string, agentId: string, version: string, previous: string | null) =>
  `Avatar changed for ${name} (agent ${agentId}, version ${version}; before: ${previous ?? 'none'}). It is in use now; the old one stays and the owner's Undo brings it back.`;

export const avatarDesignTool: Tool = {
  name: 'avatar_design',
  selfOnly: true,
  description: 'Only in a chat started with "Make your own…" (the Avatar designer skill). operation "show": show pictures in your reply as normal chat pictures — pictures: up to 8 of "example:photo", "style:realistic", "style:painted-3d", "style:cartoon", "style:anime", "style:pixel", or names of pictures you saved in this chat\'s show/ folder (e.g. "full-body.png"). operation "apply": put the finished kit from this chat\'s avatar/ folder in use for you: it is checked like a Girru Store avatar (avatar.json, layers/ and layers/expressions/ named by the layer kit, every face part present) and used at once; the old avatar stays and the owner\'s Undo brings it back. A failed check says what to fix.',
  input_schema: { type: 'object', properties: {
    operation: { type: 'string', enum: [...OPS], description: 'show or apply.' },
    pictures: { type: 'array', items: { type: 'string' }, description: 'For show: example keys or picture names in show/.' },
  }, required: ['operation'] },
  async execute(params, context?: ToolExecutionContext) {
    if (!context || !await avatarDesigner(context)) return text('avatar_design works only for the chat\'s own agent in a chat started with “Make your own…”.', 'not here');
    const op = params?.operation;
    try {
      if (op === 'show') {
        const list = await designPictures(context.sessionId!, params.pictures);
        const run = currentChatRun();
        if (!run?.images) return text('The pictures could not be shown in this reply.', 'no reply');
        run.images(list);
        return text(`Shown in your reply: ${list.map(i => i.name).join(', ')}. Do not repeat them as text or links.`);
      }
      if (op === 'apply') {
        const { c } = await designChat(context.userId!, context.sessionId!);
        const r = await applyAvatarDesign(context.userId!, context.sessionId!);
        const name = (c.title ?? '').replace(/^Avatar for /, '') || 'the agent';
        const missing = r.version.missing?.length ? ` Still missing for the face to move: ${r.version.missing.join(', ')}.` : '';
        return { content: [{ type: 'text', text: appliedLine(name, r.agentId, r.version.id, r.previous) + missing }], data: { success: true, agentId: r.agentId, version: r.version.id, previous: r.previous } } as ToolResult;
      }
      return text('operation must be show or apply.', 'bad operation');
    } catch (error) {
      if (error instanceof DesignError) return text(`Not done: ${error.message}`, error.code);
      throw error;
    }
  },
};
