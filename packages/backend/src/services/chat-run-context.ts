import { AsyncLocalStorage } from 'node:async_hooks';
import type { ToolResult } from '../tools/types.js';
import type { TurnClock } from '../memory/context/timings.js';

/** Trusted execution context, never read from model arguments or HTTP bodies. */
/** CHAT-BUILD-01 stage 3 (CH3): how freely the team works in this chat; never looser than the agent's own rules. */
export type ChatMode = 'auto' | 'ask' | 'accept_edits' | 'plan';
export type ChatThinking = 'quick' | 'normal' | 'deep';
export interface ChatRunContext {
  reviewTools: boolean;
  /** RUNS-01: this reply's run id, so work it starts (hand-offs, coding apps, small helpers) shows as its sub-tasks. */
  runId?: string;
  /** AGENT-SCHEDULE-01: the owner wrote this very message (the chat or their phone). Unset for every turn Girru or a tool started; false once anybody else's words joined the reply. */
  ownerTyped?: () => boolean;
  /** NEEDS-ONE-01: the conversation this reply belongs to, so a memory question it raises can show in that chat. */
  conversationId?: string;
  chatMode?: ChatMode;
  /** SUB-MODEL-01: the model this reply runs on, so the work it gives to other agents runs on the same one. */
  model?: string;
  thinking?: ChatThinking;
  /** The project's added folders the agent may read (absolute paths). */
  readRoots?: string[];
  /** CHAT-BUILD-01 stage 4: the model that wrote this reply and its tokens (tokens by model). Estimated, unless `exact`: then the coding app counted them itself. */
  usage?: { model: string; tokensIn: number; tokensOut?: number; tokensCached?: number; exact?: boolean };
  /** CHAT-BUILD-01 stage 5: messages the owner sent while the agent works (taken at the next step). */
  takeSteers?: () => string[];
  /** True when such messages wait (without taking them). */
  hasSteers?: () => boolean;
  /** A notice shown in the chat (a tool result that tried to give orders, the chat summed up). */
  notice?: (code: string, text?: string) => void;
  /** AVATAR-MAKE-01: pictures (saved with this chat) the agent shows in this reply. */
  images?: (list: readonly { id: string; type: string; name: string }[]) => void;
  failed?: boolean;
  /** TEAM-LEAD-01: the primary agent leads a team in this reply: it plans and assigns; it changes files only with Girru's own tools. */
  coordinatorAgent?: string;
  /** MEM-TRUST-01 Phase 0: where this reply's time goes (measurement only). */
  clock?: TurnClock;
  beforeTool(name: string, params: Record<string, unknown>): Promise<string>;
  afterTool(id: string, result: ToolResult): Promise<void>;
}
const storage = new AsyncLocalStorage<ChatRunContext>();
export const currentChatRun = () => storage.getStore();
/** TEAM-LEAD-01: tools a leading agent never gets in its own chat turn: programs that change files past Girru's own file rules
 * (coding apps, free code, the screen). Since TEAM-FILES-01 it has Girru's own write, edit and commands. */
export const COORDINATOR_DROPPED_TOOLS: ReadonlySet<string> = new Set(['exec', 'execute_code', 'claude_cli', 'gemini_cli', 'ask_coding_app', 'open_in_code', 'desktop_control', 'screen_agent']);
export function withChatRun<T>(context: ChatRunContext, execute: () => T): T { return storage.run(context, execute); }
