/**
 * Memory Save Tool
 *
 * Save important information to the agent's memory system
 * Information persists across conversations and can be recalled later
 */

import { recordHealthEvent } from '../../memory/health.js';
import { hideKeysInText, recordHiddenKeys } from '../../memory/hidden-keys.js';
import { drawerId } from '../../memory/drawers.js';
import type { Tool, ToolResult } from '../types.js';
import { SAVE_CRITERIA, storeP2Enabled } from '../../services/agent-context/switch.js';
import type { MemoryType } from '../../memory/types.js';
import type { ToolExecutionContext } from '../types.js';
import { toolMemoryUser, toolOwnerTurn } from './scope.js';
import { drawerWritable } from '../../repositories/scope.js';
import { repositories } from '../../repositories/index.js';
import { toolMemoryActor } from '../../repositories/actor.js';
import { isUserConversation, linkAgentProposal } from '../../services/chat-memory.js';
import { redactImportText } from '../../memory/import/redact.js';
import { sql } from '../../repositories/sql-steps.js';
import { projectStep } from '../../memory/scopes/store.js';

import { AGENT_SELF_IMPORTANCE } from '../../memory/learning.js';
/** Metadata keys only the owner or the system sets (pinning, origin). */
const RESERVED_METADATA = new Set(['pinned', 'pin', 'source', 'learned', 'origin', 'owner', 'importance']);
import { DrawerInputError, defaultDrawerForType, parseDrawerId, sameDrawer, type DrawerRef } from '../../memory/drawers.js';

/** The drawers open for this turn, for an error the model can act on (ids only, nothing from other drawers). */
export function openDrawersText(open: readonly DrawerRef[], writable?: (d: DrawerRef) => boolean): string {
  return open.length ? `Open drawers: ${open.map((d) => `"${drawerId(d)}"${writable && !writable(d) ? ' (read-only)' : ''}`).join(', ')}.` : 'No memory drawer is open for this conversation.';
}
/** The name of the one open project drawer (the owner's own project), or null. */
async function openProjectName(ownerId: string | undefined, open: readonly DrawerRef[]): Promise<string | null> {
  const projects = open.filter((d) => d.kind === 'project' && d.key);
  if (!ownerId || projects.length !== 1) return null;
  const p = await sql().read(projectStep(ownerId, projects[0].key!)).catch(() => null);
  return p?.name ?? null;
}
const slug = (s: string) => s.normalize('NFKC').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
/**
 * "project", "project:" or the project's name/slug ("My App", "project:My App")
 * names the project drawer when exactly one is open for this turn. Only an open
 * drawer is ever returned, so this never widens access.
 */
export function projectAlias(value: unknown, open: readonly DrawerRef[], projectName?: string | null): DrawerRef | null {
  if (typeof value !== 'string') return null;
  const projects = open.filter((d) => d.kind === 'project' && d.key);
  if (projects.length !== 1) return null;
  const raw = value.trim().replace(/^project\s*:\s*/i, '');
  const named = value.trim().toLowerCase();
  if (named === 'project' || named === 'project:' || named === 'the project') return projects[0];
  const want = slug(raw);
  return want && (want === projects[0].key || want === slug(projects[0].key!) || (!!projectName && want === slug(projectName))) ? projects[0] : null;
}

interface MemorySaveParams {
  /** The information to remember */
  content: string;
  /** Type of memory: fact, preference, task, conversation, goal */
  type?: MemoryType;
  /** How important is this information (1-10, default: 5) */
  importance?: number;
  /** Tags for categorization (optional) */
  tags?: string[];
  /** Additional metadata (optional) */
  metadata?: Record<string, any>;
  /** Ignored: the user comes from the run context (CORE-03) */
  userId?: unknown;
  /** Drawer id, e.g. "project:alpha" (only a drawer loaded for this turn) */
  drawer?: string;
  /** Stable topic key (CORE-MEM-TOPIC), e.g. "favorite-editor"; normalized */
  topic_key?: string;
}

const SAVE_DESCRIPTION = `Save important information to memory for future recall.

Use this tool when you learn something important about:
- User preferences (favorite color, language, etc.)
- Facts about the user (name, location, job, etc.)
- Tasks or goals the user mentioned
- Important conversation context
- User's habits or patterns

Routine facts are saved at once. Important items (owner identity or
preferences, people, money, credentials, health, legal, permissions,
decisions, or anything contradicting an existing memory) wait for the
owner's approval; the result then says "Waiting for owner approval".

Evolving facts: give a stable topic_key (e.g. "favorite-editor",
"project-alpha-status"). Saving the same topic_key again updates that memory
as a new version instead of adding a second one; a value that contradicts it
(negated or opposite) waits for the owner's decision (keep new / keep old /
keep both). Any title works as a key: "Favorite Editor" -> "favorite-editor".

The saved information will be:
- Stored in the memory system (every change is versioned)
- Searchable via memory_search tool
- Automatically recalled in relevant future conversations

Memory types:
- "fact": Factual information (user's name, location, etc.)
- "preference": User preferences (likes, dislikes, settings)
- "task": Tasks, TODOs, or goals
- "conversation": Important conversation context
- "goal": Long-term goals or objectives

Importance scale (1-10):
- 1-3: Low importance (minor details)
- 4-6: Medium importance (useful context)
- 7-9: High importance (critical facts)
- 10: Critical (user's name, core preferences)
Importance 8-10 is shown to the owner first and saved only if the owner accepts it. You cannot pin a memory yourself (metadata such as "pinned" is ignored). Secrets (keys, tokens, passwords) are removed before saving.

Examples:
- "User's name is Ahmed" (type: fact, importance: 10)
- "User prefers Arabic language" (type: preference, importance: 8)
- "User wants to learn Python" (type: goal, importance: 7)
- "User mentioned visiting Paris last summer" (type: conversation, importance: 4)`;

export const memorySaveTool: Tool = {
  name: 'memory_save',
  // STORE-MAP-01 P2 (MD4): with GIRRU_STORE_P2 on, the clear save criteria lead the description.
  get description() { return storeP2Enabled() ? `${SAVE_CRITERIA}\n\n${SAVE_DESCRIPTION}` : SAVE_DESCRIPTION; },

  input_schema: {
    type: 'object',
    properties: {
      content: {
        type: 'string',
        description: 'The information to remember',
      },
      type: {
        type: 'string',
        enum: ['fact', 'preference', 'task', 'conversation', 'goal'],
        description: 'Type of memory (default: conversation)',
      },
      importance: {
        type: 'number',
        minimum: 1,
        maximum: 10,
        description: 'Importance level 1-10 (default: 5)',
      },
      tags: {
        type: 'array',
        items: { type: 'string' },
        description: 'Tags for categorization',
      },
      metadata: {
        type: 'object',
        description: 'Additional metadata',
      },
      drawer: {
        type: 'string',
        description: 'Memory drawer: "owner", "experience", or one of the drawers open for this conversation such as "project:<slug>", "task:<id>", "people:<id>". Default: chosen by type.',
      },
      topic_key: {
        type: 'string',
        description: 'Stable topic of an evolving fact (e.g. "favorite-editor"). The same topic_key in the same drawer updates that memory as a new version.',
      },
    },
    required: ['content'],
    examples: [
      {
        content: 'User prefers dark mode and concise responses',
        type: 'preference',
        description: 'Save user preference to memory',
      },
      {
        content: 'Discussed implementing authentication using JWT tokens',
        type: 'conversation',
        tags: ['auth', 'jwt', 'security'],
        description: 'Save conversation topic with tags',
      },
      {
        content: 'User birthday is March 15th',
        type: 'fact',
        description: 'Save personal fact about user',
      },
    ],
  },

  async execute(rawParams, context?: ToolExecutionContext): Promise<ToolResult> {
    const params = rawParams as MemorySaveParams;
    try {
      // CORE-03: the run's own user; a drawer only from those open for this turn.
      if (!toolMemoryUser(context)) throw new Error('No user for this memory');
      const actor = await toolMemoryActor(context);
      const open = actor.drawers ?? [];
      let drawer: DrawerRef = defaultDrawerForType(params.type || 'conversation');
      if (params.drawer !== undefined && params.drawer !== null && params.drawer !== '') {
        let direct: DrawerRef | null = null;
        try {
          direct = parseDrawerId(params.drawer);
        } catch (err) {
          if (!(err instanceof DrawerInputError)) throw err;
        }
        if (direct && open.some((d) => sameDrawer(d, direct!))) drawer = direct;
        else {
          // "project" (or the project's own name) means the one project drawer open for this turn.
          const alias = projectAlias(params.drawer, open) ?? projectAlias(params.drawer, open, await openProjectName(actor.userId, open));
          if (alias) drawer = alias;
          else if (direct) drawer = direct;
          else throw new Error(`Invalid drawer. ${openDrawersText(open, (d) => drawerWritable(actor, d))}`);
        }
      }
      if (!open.some((d) => sameDrawer(d, drawer))) {
        throw new Error(`That memory drawer is not open for this conversation. ${openDrawersText(open, (d) => drawerWritable(actor, d))}`);
      }
      // CORE-PERMS-01: the owner may make a drawer read-only for this agent.
      if (!drawerWritable(actor, drawer)) {
        throw new Error(`This agent may not write to that memory drawer. ${openDrawersText(open, (d) => drawerWritable(actor, d))}`);
      }

      // Validate importance
      const importance = Math.max(1, Math.min(10, params.importance || 5));
      // CHAT-BUILD-01 (M1): high importance would put the memory in every reply's prompt: the owner decides it.
      const selfImportant = importance > AGENT_SELF_IMPORTANCE;
      // CHAT-BUILD-01 (M2) + MEM-READ-01 MR2: keys in what the agent saves are hidden (key store + lock chip)
      // before the memory is stored; if the key store fails, they are removed.
      const raw = String(params.content ?? '');
      const hidden = toolMemoryUser(context) ? await hideKeysInText(toolMemoryUser(context)!, raw, drawerId(drawer)).catch(() => null) : null;
      const content = redactImportText(hidden?.text ?? raw).text;
      const metadata = Object.fromEntries(Object.entries(params.metadata && typeof params.metadata === 'object' && !Array.isArray(params.metadata) ? params.metadata : {}).filter(([k]) => !RESERVED_METADATA.has(k)));
      const type = params.type || 'conversation';

      // CORE-05: routine facts are saved (versioned); important ones become a
      // proposal the owner approves. Outsider turns never auto-save (B1.6:
      // the memory repository sets user, drawers, origin and version actor).
      // CHAT-PRO-02 E: in a saved chat conversation the owner decides every
      // memory in the chat (Accept / Reject); nothing is saved by itself.
      const chat = context?.chatPlan === true && !context.toolPolicy && await isUserConversation(context.userId, context.sessionId);
      // MEM-OWNER-01: in a board task run (no owner turn) a topic_key save could
      // overwrite one of the owner's memories: it waits for the owner instead.
      const boardTopic = !toolOwnerTurn(context) && params.topic_key !== undefined && params.topic_key !== null && params.topic_key !== '';
      const outcome = await repositories.memory.learn(actor, {
        candidates: [{ content, type, importance, drawer, ...(params.topic_key !== undefined ? { topicKey: params.topic_key } : {}) }],
        metadata: { ...metadata, tags: params.tags || [], savedAt: new Date().toISOString() },
        ...(chat || boardTopic || selfImportant ? { review: true, ...(selfImportant && !chat && !boardTopic ? { reviewReason: 'high-importance' as const } : {}) } : {}),
      });
      const memory = outcome.saved[0];
      if (hidden?.hidden.length) await recordHiddenKeys(toolMemoryUser(context)!, memory?.id ?? null, drawerId(drawer), hidden.hidden).catch(() => undefined);
      const proposal = outcome.proposed[0];
      const updated = outcome.updated[0];

      if (updated) {
        return {
          content: [{ type: 'text', text: `Updated memory ${updated.id} (topic "${updated.topicKey}") as a new version.` }],
          data: { success: true, memoryId: updated.id, topicKey: updated.topicKey, updatedExisting: true },
        };
      }

      if (proposal && chat) {
        await linkAgentProposal(context!.userId!, context!.sessionId!, proposal);
        return {
          content: [{ type: 'text', text: `Proposed to the owner: the chat shows this memory with Accept and Reject. It is saved only if the owner accepts it (proposal ${proposal.id}).` }],
          data: { success: true, pendingApproval: true, proposalId: proposal.id, reasons: proposal.reasons },
        };
      }
      if (proposal?.conflictWith) {
        return {
          content: [{
            type: 'text',
            text: `Waiting for the owner: this contradicts memory ${proposal.conflictWith}. Nothing was overwritten; the owner keeps the new text, the old one, or both (proposal ${proposal.id}).`,
          }],
          data: { success: true, pendingApproval: true, conflict: true, conflictWith: proposal.conflictWith, proposalId: proposal.id, reasons: proposal.reasons },
        };
      }
      if (proposal) {
        return {
          content: [{
            type: 'text',
            text: `Waiting for owner approval: this memory touches ${proposal.reasons.filter((r) => !r.startsWith('conflicts-with:')).join(', ') || 'an important topic'}. ` +
              `It is saved only after the owner approves proposal ${proposal.id}.`,
          }],
          data: { success: true, pendingApproval: true, proposalId: proposal.id, reasons: proposal.reasons },
        };
      }
      if (!memory) {
        const reason = outcome.skipped[0]?.reason || 'not saved';
        if (reason === 'already known') {
          return { content: [{ type: 'text', text: 'Already in memory; nothing new saved.' }], data: { success: true, duplicate: true } };
        }
        throw new Error(reason === 'needs owner approval' ? 'This memory needs owner approval and was not saved' : reason);
      }
      const memoryLayer = memory.memoryLayer;
      const expiryTimestamp = memory.expiryTimestamp;

      // Layer display name
      const layerDisplay = memoryLayer === 'working'
        ? 'Working (24h)'
        : memoryLayer === 'experiential'
        ? 'Experiential (90 days)'
        : 'Factual (permanent)';

      return {
        content: [
          {
            type: 'text',
            text: `✓ Memory saved successfully!\n\nContent: ${content}\nType: ${memory.type}\nImportance: ${importance}/10 (${layerDisplay})\nID: ${memory.id}${
              params.tags && params.tags.length > 0 ? `\nTags: ${params.tags.join(', ')}` : ''
            }\n\nThis information will be recalled automatically in future relevant conversations.`,
          },
        ],
        data: {
          success: true,
          memoryId: memory.id,
          type: memory.type,
          importance,
          memoryLayer,
          expiryTimestamp,
          ...(memory.topicKey ? { topicKey: memory.topicKey } : {}),
        },
      };
    } catch (error: any) {
      // STORE-MAP-01 P9 (FAIL6): a save that did not happen is counted for the local health view.
      if (!/owner approval|drawer|invalid|required|too long|secret/i.test(String(error?.message))) void recordHealthEvent(context?.userId, 'save_failed', context?.agentId ?? null);
      return {
        content: [
          {
            type: 'text',
            text: `Error saving memory: ${error.message}`,
          },
        ],
        error: error.message,
      };
    }
  },
};
