/**
 * Tools System - Type Definitions
 *
 * Tools are executable functions that the LLM can call.
 * Unlike Skills (which are instructions), Tools actually DO things.
 */

export interface ToolParameter {
  /** JSON Schema type; may be absent when `oneOf` gives the alternatives. */
  type?: string;
  description?: string;
  enum?: string[];
  /** true for a required top-level parameter; inside an 'object' item, the list of required keys (JSON Schema). */
  required?: boolean | string[];
  /** Alternative schemas (JSON Schema `oneOf`). */
  oneOf?: ToolParameter[];
  /** Properties of an 'object' parameter (JSON Schema). */
  properties?: Record<string, ToolParameter>;
  /** Element schema of an 'array' parameter (JSON Schema `items`). */
  items?: ToolParameter;
  /** Bounds of a 'number' / 'integer' parameter (JSON Schema). */
  minimum?: number;
  maximum?: number;
}

export interface ToolParameters {
  type: 'object';
  additionalProperties?: boolean;
  properties: Record<string, ToolParameter>;
  required?: string[];
  examples?: Array<Record<string, any>>; // Professional examples for better AI understanding
}

export interface ToolResult {
  content: Array<{
    type: 'text' | 'image';
    text?: string;
    source?: {
      type: 'base64';
      media_type: string;
      data: string;
    };
  }>;
  details?: Record<string, any>;
  /** Structured result some tools also return (memory, browser, desktop tools). */
  data?: unknown;
  error?: string;
}

export interface Tool {
  name: string;
  description: string;
  input_schema: ToolParameters;
  execute: (params: Record<string, any>, context?: ToolExecutionContext) => Promise<ToolResult>;
  /** Touches nothing outside the run (no files, network or data): every agent has it, no grant needed. Built-in tools only. */
  selfOnly?: boolean;
  extensionId?: string; // Optional: tracks which extension registered this tool
  /** Set by the Extension SDK when the extension's manifest declares `process`/`exec`. */
  execClass?: boolean;
  /** Parameter holding the destination (chat id, channel, number) for destination scopes (S1.2). */
  destinationParam?: string;
  /** Extension tools may ask for one-time owner approval per call (S1.3); built-in risky tools always need it. */
  requiresApproval?: boolean;
  /**
   * Checked before an approval card is shown: a result here (an error) goes back to the agent at once,
   * so the owner is never asked to approve a call that cannot run (e.g. commands are off).
   */
  beforeApproval?: (params: Record<string, unknown>, context: ToolExecutionContext) => Promise<ToolResult | null>;
  /**
   * CORE-08: safe to run again with the same input after an interruption
   * (no external side effect, or the tool dedupes by context.taskRun.idempotencyKey).
   * Ignored for tools that need approval or are exec-class. Default: not idempotent.
   */
  idempotent?: boolean;
  /** M1: set for tools discovered on an owner-registered MCP server (name is mcp__<server>__<tool>). */
  mcp?: { serverId: string; serverName: string; toolName: string; qualifiedName: string };
}

export interface ToolExecutionContext {
  workspaceDir: string;
  /** Trusted server injection only; memory tool calls must never fall back to plaintext while bound. */
  encryptedMemory?:{execute:(toolName:string,params:Record<string,unknown>,context:ToolExecutionContext)=>Promise<ToolResult>};
  timeout?: number;
  userId?: string;
  /**
   * MEM-GAPS-02: the owner whose memory access policies narrow this run
   * (MEM-SCALE-01) when it is not `userId` — a board task run's owner (its
   * tool user is the agent). Absent = `userId`. MEM-OWNER-01: also the owner
   * of the run's memory (tools/memory/scope.ts toolMemoryUser,
   * repositories/actor.ts toolMemoryActor); the agent is the source.
   */
  accessOwnerId?: string;
  sessionId?: string;
  /** Agent the tools run for (agents_config.id). Its grants limit the tools (S1.2). */
  agentId?: string;
  /** Orchestrator task this run executes (cron runner); new tasks become its subtasks. */
  taskId?: string;
  /** Agents this run was delegated from (task spawners): grants are intersected with theirs. */
  delegatedFrom?: string[];
  /** Effective grants; computed by createToolsRegistry from agentId when absent (S1.2). */
  grants?: import('./grants.js').AgentToolGrants;
  /** Present for channel-originated turns: restricts which tools may be offered/run (S0-Q.8). */
  toolPolicy?: import('./channel-policy.js').ChannelToolPolicy;
  /**
   * CORE-PERMS-01: the agent's memory scope and permission modes, loaded by
   * createToolsRegistry / createAgentToolsRegistry from agentId when absent.
   */
  permissions?: import('./agent-permissions.js').AgentPermissions;
  /** Memory drawers this run may read (CORE-03, memory/drawers.ts selectDrawers). */
  memoryDrawers?: import('../memory/drawers.js').DrawerRef[];
  /** CORE-08: the durable task-run step this call belongs to (set by the run executor). */
  taskRun?: { runId: string; stepIndex: number; idempotencyKey: string };
  /**
   * S1.6 / MCP-01b: directory the `read` tool is confined to instead of the
   * agent's own workspace. Set only by trusted server code (e.g. the
   * owner-chosen directory of a small-agent run), never from model input.
   * `write` ignores it and always stays in the agent's workspace.
   */
  fileReadRoot?: string;
  /** CHAT-BUILD-01 stage 3: a project's added folders the `read` tool may also read (absolute paths). Server code only. */
  extraReadRoots?: string[];
  /** A chat run whose page shows the agent's live plan: self-only tools (plan_steps) are offered. */
  chatPlan?: boolean;
  /** CORE-MEM-HANDOFF: false = the handoff tools are not offered (a task contract that names its tools). */
  handoffTools?: boolean;
  /**
   * STORE-MAP-01 P8: the run's model is not on this computer (the Claude API or a
   * coding app). Only then are the P8 tool variants offered (run_note; blockers and
   * files on handoff_save; a handoff on team_delegate): a local model's tool list
   * never grows (LOCAL-ONLY-01). Set by trusted server code only.
   */
  remoteModel?: boolean;
  /**
   * STORE-MAP-01 P8 (D26): this run is a part a lead handed to this agent. Its
   * handoff names the lead (from_agent_id) and the task; its notes are kept under
   * the hand-off's run id. Set by team_delegate only.
   */
  delegation?: { leadAgentId: string; runId: string; cardId: string | null; taskNo: string | null; conversationId: string | null };
  /**
   * B1-core: the actor of this tool call, attached by the tools registry
   * (repositories/actor.ts actorFromToolContext). Repositories take it first.
   */
  actor?: import('../repositories/actor.js').Actor;
  /** Server-derived offering hint only; execution revalidates the owner and primary chat. */
  teamAdminAvailable?: boolean;
  /** MEETING-JOIN-01 / INVITE-ANY-CHAT-01: trusted registry flag — this run is the main agent of the owner's own chat or live meeting (meeting_attendance is offered). */
  meetingHost?: boolean;
  /** AVATAR-MAKE-01: trusted registry flag — this run is the chat's own agent in the owner's own "Make your own…" chat (avatar_design is offered). */
  avatarDesigner?: boolean;
  /** TEAM-FILES-01: trusted registry flag — the main agent may change files in the whole home folder (edit is offered without a project). */
  homeWork?: boolean;
  /** TEAM-FILES-01: trusted registry flag — the widest access of the folders given to this agent for this run; each call checks again. */
  givenPaths?: 'read' | 'edit' | null;
  /** LIVE-WALLPAPER-STEPS-01: trusted registry flag — this run is the chat's own agent in the owner's chat beside a live wallpaper (wallpaper_step is offered). */
  wallpaperMaker?: boolean;
}
