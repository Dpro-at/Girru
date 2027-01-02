import type { ProviderCode } from './providers-contract.js';
export const CONVERSATIONS_PATH: '/api/chat/conversations';
export const PROJECTS_PATH: '/api/chat/projects';
export type WireProject = { id: string; name: string; slug: string; folder: string | null; repoUrl: string | null; folders?: { path: string; write: boolean; addedBy?: string }[]; description?: string; departments?: string[]; readers?: string[] };
export const PROJECT_PROPOSE_PATH: '/api/chat/projects/propose';
export const PROJECT_OPTIONS_PATH: '/api/chat/project-options';
/** PROJECT-CHAT-01: what a folder would become; `everyone` = every agent reads it. */
export type WireNamed = { id: string; name: string };
export type WireProjectProposal = { folder: string; name: string; description: string; departments: WireNamed[]; readers: WireNamed[]; everyone: boolean; existing: WireNamed | null; unknown: string[]; kinds: string[] };
export type WireProjectOptions = { departments: WireNamed[]; agents: (WireNamed & { departmentId: string | null; primary: boolean })[] };
export type ChatMode = 'auto' | 'ask' | 'accept_edits' | 'plan';
export type ChatThinking = 'quick' | 'normal' | 'deep';
export const CHAT_MODES: readonly ChatMode[];
export const CHAT_THINKING: readonly ChatThinking[];
export type WireGit = { branch: string | null; remote: string | null; dirty: boolean | null; added?: number | null; removed?: number | null; files?: number | null;
  upstream?: string | null; ahead?: number | null; behind?: number | null; defaultBranch?: string | null;
  lastCommit?: { hash: string; subject: string; author: string; date: string } | null;
  github?: { owner: string; repo: string; repoUrl: string; branchUrl: string | null; compareUrl: string | null } | null };
export type WireChange = { path: string; status: 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked'; added: number | null; removed: number | null; from?: string };
export type WireChanges = { branch: string | null; truncated: boolean; notGit: boolean; changes: WireChange[] };
export type WireDiff = { path: string; diff: string; truncated: boolean; binary: boolean; hidden: boolean };
export type WireEntry = { name: string; kind: 'dir' | 'file'; size: number | null };
export type WireTree = { path: string; truncated: boolean; entries: WireEntry[] };
export type WireFile = { path: string; text: string | null; size: number; binary: boolean; hidden: boolean; truncated: boolean };
export function panePath(id: string, kind: 'diff' | 'tree' | 'file' | 'pdf' | 'media' | 'office', rel?: string): string;
export function chatPanePath(id: string, kind: 'changes' | 'diff' | 'tree' | 'file' | 'pdf' | 'media' | 'office', rel?: string): string;
export const TRANSCRIBE_PATH: '/api/chat/transcribe';
export const MAX_AUDIO_CHARS: number;
export const MAX_VOICE_CHARS: number;
export const VOICE_PART_CHARS: number;
export const MAX_VOICE_PARTS: number;
export const MAX_IMAGE_CHARS: number;
export const MAX_IMAGES: number;
export const STT_LANGUAGES: readonly string[];
export const MAX_MESSAGE: number;
export const SIDEBAR_PATH: string;
export const MAX_MESSAGE_BYTES: number;
export const MAX_TITLE: number;
export const RUN_STREAM_MS: number;
export const RUN_IDLE_MS: number;
export const RUN_FRAME_BYTES: number;
export function validRunId(x: unknown): x is string;
export type ConversationPath =
  | { kind: 'list' | 'projects' | 'transcribe' | 'approval' | 'folder-picker' | 'sidebar' | 'panel' | 'last' | 'usage-all' | 'chat-settings' | 'project-propose' | 'project-options' } | { kind: 'chat-usage' | 'chat-team' | 'chat-schedule' | 'chat-stop' | 'chat-tasks' | 'chat-branches'; id: string } | { kind: 'app-stop'; id: string; run: string } | { kind: 'variables'; id: string } | { kind: 'variable'; id: string; name: string } | { kind: 'one' | 'messages' | 'runs' | 'project'; id: string } | { kind: 'project-git' | 'project-pr'; id: string; chat?: true }
  | { kind: 'images'; id: string } | { kind: 'image'; id: string; image: string } | { kind: 'voices'; id: string } | { kind: 'voice'; id: string; voice: string } | { kind: 'events'; run: string; after: number } | { kind: 'stop'; run: string }
  | {kind:'reply-changes';id:string;messageId:string} | {kind:'reply-diff';id:string;messageId:string;rel:string}
  | { kind: 'project-changes'; id: string; chat?: true } | { kind: 'project-diff' | 'project-tree' | 'project-file' | 'project-pdf'; id: string; rel: string; chat?: true };
export function conversationPath(path: string): ConversationPath | null;
export function conversationRoute(path: string): boolean;
export function allowedConversation(method: string, path: string, body?: unknown): boolean;
export function conversationResponse(path: string, status: number, body: unknown): unknown;

export type BrowserOrigin = { kind: 'browser'; title: string; url: string };
export function browserOrigin(value: unknown): BrowserOrigin | null;
export type WireConversation = { origin?: BrowserOrigin; model?: string; id: string; title: string | null; agentId: string | null; projectId: string | null; pinned: boolean; preview: string; createdAt: string; updatedAt: string; archived?: boolean; parentId?: string; running?: boolean; waiting?: number; mode?: ChatMode; thinking?: ChatThinking; queued?: { key: string; text: string }[]; schedule?: { next: string; paused: boolean }; meeting?: { id: string; state: 'active' | 'paused' | 'review' | 'completed'; inChat?: true } };
export type WireToolCall = { id: string; name: string; input: string; output?: string; isError?: boolean; ms?: number; approvalId?: string };
export type WirePart = { kind: 'text'; text: string } | { kind: 'reasoning'; text: string; ms?: number } | { kind: 'tools'; step: number; calls: WireToolCall[] }
  | { kind: 'steer'; text: string; step: number } | { kind: 'notice'; code: 'injection' | 'summarized' | 'plan_limit' | 'images_not_seen' | 'not_signed_in' | 'run_stopped' | 'claim_unchecked'; text?: string }
  | { kind: 'images'; images: { id: string; type: string; name: string }[] }
  | { kind: 'voice'; id: string; seconds: number; from: 'owner' | 'agent' }
  | { kind: 'news'; from: string; code: string; title?: string; chatId?: string; posts?: string[]; count?: number; total?: number };
export type WireMessage = { id: string; role: 'user' | 'assistant' | 'system'; content: string; parts: WirePart[] | null; status: 'complete' | 'stopped' | 'error'; runId: string | null; durationMs: number | null; createdAt: string; agentId?: string; model?: string; code?: 'run_interrupted' | 'model_unavailable' | 'local_model_missing' | 'lmstudio_not_running' | 'subscription_org_blocked' | 'usage_limit' | ProviderCode; changes?: { files: number; undone: boolean; unavailable?: boolean; added?: number; removed?: number } };
export type RunEvent = ({ seq: number; at?: number }) & (
  | { type: 'text' | 'reasoning'; content: string }
  | { type: 'tool_start'; step: number; tools: { id: string; name: string; input: string }[] }
  | { type: 'tool_result'; step: number; results: { id: string; name: string; output: string; isError: boolean; ms?: number; approvalId?: string }[] }
  | { type: 'preview'; content: string; tool?: string; /** The model's company asked to wait this many seconds. */ waitSec?: number; steps?: LiveStep[]; plan?: LivePlanStep[] }
  | { type: 'notice'; code: 'rate_limited' | 'claude_key_missing' | 'local_model_slow' | 'injection' | 'summarized' | 'plan_limit' | 'images_not_seen' | 'not_signed_in' | 'run_stopped' | 'claim_unchecked'; waitSec?: number; model?: string; text?: string }
  | { type: 'steer'; content: string; step: number }
  | { type: 'images'; images: { id: string; type: string; name: string }[] }
  | { type: 'end'; status: 'complete' | 'stopped' | 'error'; ms: number; code?: 'model_unavailable' | 'local_model_missing' | 'lmstudio_not_running' | 'subscription_org_blocked' | 'usage_limit' | ProviderCode; unusedSteers?: string[] });
export function projectRunEvent(x: unknown): RunEvent | undefined;
export class RunEventParser {
  constructor(after?: number);
  last: number;
  ended: boolean;
  push(bytes: Uint8Array): RunEvent[];
  finish(): void;
}

/** CHAT-LIVE-01: a step of a running reply, from its live preview. */
export type LiveStep = { name: string; input: string; done: boolean; failed: boolean; ms?: number };
export type LivePlanStep = { title: string; status: 'pending' | 'active' | 'done' | 'skipped'; parent?: number };
export function previewWork(raw: Record<string, unknown>): { steps?: LiveStep[]; plan?: LivePlanStep[] };
