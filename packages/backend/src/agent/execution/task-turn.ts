import {storedRunModelPolicyHash} from '../../memory/encryption/stored-run-control.js';
import {drawerId} from '../../memory/drawers.js';
import {isEncryptedMemoryProfileSelected} from '../../memory/encryption/consumer-host.js';
import {currentStoredRunPrincipal} from '../../memory/encryption/stored-run-principal.js';
import {withStoredRunControl,withStoredRunClaim,withStoredRunHeartbeat,canClaimStoredRun,StoredRunConsentUnavailable,StoredRunOperationInterrupted,releaseStoredRunForConsent,markStoredRunExecutionStarted} from './stored-run-entry.js';
import {scopeAdmittedMemory} from './run-admission-entry.js';
import {withRunAdmission,beforeAdmittedModel,executeAdmittedTool,admitToolBatch,runInputDigest} from './run-admission-entry.js';
import { agentSkillsPrompt } from '../../skills/central-store.js';
import { frameToolResultForModel, frameResultBlocksForModel } from './tool-step.js';
import { HANDOFF_NOTE } from '../../memory/handoff/store.js';
import { isPilotAgent } from '../../memory/outbox/pilot.js';
import { resolveAgentContext } from '../context/resolve.js';
import { renderSystemPrompt } from '../context/render.js';
import { oneContextEnabled } from '../context/switch.js';
import { taskHandoffText, taskRunOwner } from '../../memory/handoff/scope.js';
import { taskRunPinnedFacts } from '../../memory/scopes/task-facts.js';
import { storeP9Enabled } from '../../services/store-p9.js';
import { cloudSafeDrawers, providerIsLocal } from '../../memory/stays-local.js';
/**
 * Durable task-run executor + startup recovery (CORE-08, R2).
 *
 * executeTaskRun() claims a run's lease and walks the agentic tool loop as
 * durable steps (services/task-runs.ts): every model call and every tool
 * call is recorded before and after it runs, so after a crash or restart
 * the same loop is replayed from stored results and only the first
 * incomplete step actually runs. Permissions are re-checked on every
 * attempt (the tools registry is built from the agent's current grants).
 *
 * R1: a run with a task contract is verified when the loop ends
 * (task-contracts.ts); a failed verdict starts another round in the same run
 * (bounded by the contract) where every completed step is replayed, so side
 * effects never repeat. Verdicts are stored per round. R2: every fresh
 * model call goes through the cost budget gate (cost-budget.ts).
 *
 * startTaskRunRecovery() runs once at boot and then on an interval: queued
 * runs (new, approval decided, owner resolved) and running runs whose lease
 * expired are claimed again (one worker per run via the atomic claim).
 */

import { one, sql } from '../../repositories/sql-steps.js';
import { outsidePgTransaction } from '../../db/pg/pool.js';
import { getOrchestrator } from '../../multi-agent/index.js';
import { ClaudeClient } from '../../llm/claude-client.js';
import { taskWorkEnds, taskWorkStarts } from '../../services/file-reservations.js';
import { createAgentToolsRegistry, useRemoteModelTools } from '../../tools/index.js';
import { storeP8Enabled } from '../../services/store-p8.js';
import { approvalCategory } from '../../tools/approvals.js';
import type { ToolResult } from '../../tools/types.js';
import { UNKNOWN_PRINCIPAL } from '../../tools/grants.js';
import { logActivity } from '../../services/activity-logger.js';
import { resolveProviderApiKey } from '../../credentials/authority.js';
import { ollamaToolChat } from '../../llm/ollama-tool-chat.js';
import { storeP2bEnabled } from '../../services/store-p2b.js';
import { fitSystem, localModelWindow } from '../../services/local-turn.js';
import { planLocalBudget, toolOutputChars } from '../../memory/context/local-budget.js';
import { OnDemandTools } from '../../tools/on-demand.js';
import { DEFAULT_OLLAMA_MODEL } from '../../llm/ollama.js';
import { resolveLocalModel } from '../../llm/local-models.js';
import { SMALL_AGENT_ID, smallAgentCard, smallAgentRunScope, smallAgentSystemPrompt } from '../../services/small-agent.js';
import { intersectGrants, staticGrants } from '../../tools/grants.js';
import { toolMemoryDrawers } from '../../tools/memory/scope.js';
import { CostBudgetError } from '../../services/cost-budget.js';
import { gatedModelCall } from '../../llm/model-call.js';
import { contractRunDrawers, retryFeedback, verifyResult, type TaskContract } from '../../services/task-contracts.js';
import {
  BudgetExceededError,
  LeaseLostError,
  RunCancelledError,
  RunPausedError,
  WORKER_ID,
  claimRun,
  claimableRunIds,
  durableStep,
  finishAttempt,
  getRun,
  heartbeat,
  isIdempotentTool,
  getVerification,
  markRunNeedsReview,
  recordStepUsage,
  runContract,
  setRunVerification,
  storeVerification,
  successfulToolCalls,
  requeueDecidedApprovalRuns,
  runDefaults,
  runPrompt,
  setRecoveryKick,
  settleCancelledDeadRuns,
  reviewRun,
  type Lease,
  type ReviewDecision,
} from '../../services/task-runs.js';

export interface AgentRow {
  id: string;
  name: string;
  model: string;
  provider: string;
  system_prompt: string | null;
  temperature: number;
  max_tokens: number;
  cron_schedule: string;
  cron_enabled: number;
}

/** Model calls per attempt walk (unchanged from the previous cron loop). */
const MAX_ITERATIONS = 15;

/**
 * Agents a task was delegated from (S1.2), from server-recorded fields only:
 * the spawner of the task and of every parent task, plus the parent tasks'
 * assignees. A task in the chain without a spawner that was not created by
 * the owner through the API (origin 'owner') counts as delegated from an
 * unknown principal: the run gets at most the minimal default set.
 */
export function delegatingAgents(taskId: string): string[] {
  const orchestrator = getOrchestrator();
  const out = new Set<string>();
  let task: any = orchestrator.getTask(taskId);
  if (!task) return [UNKNOWN_PRINCIPAL];
  for (let depth = 0; task; depth++) {
    if (depth >= 16) { out.add(UNKNOWN_PRINCIPAL); break; }
    if (typeof task.spawnedBy === 'string' && task.spawnedBy) out.add(task.spawnedBy);
    else if (task.origin !== 'owner') out.add(UNKNOWN_PRINCIPAL);
    if (depth > 0 && typeof task.assignedTo === 'string' && task.assignedTo) out.add(task.assignedTo);
    if (!task.parentId) break;
    const parent = orchestrator.getTask(task.parentId);
    if (!parent) { out.add(UNKNOWN_PRINCIPAL); break; }
    task = parent;
  }
  return [...out];
}

export interface AttemptResult {
  status: 'completed' | 'failed' | 'cancelled' | 'waiting_approval' | 'not_claimed' | 'lease_lost';
  output?: string;
  reason?: string;
  /** R1: verdict of a run with a contract. */
  verification?: 'verified' | 'failed_verification' | 'needs_review';
}

interface StoredModelResponse {
  content: string;
  toolCalls?: Array<{ id: string; tool: string; arguments: Record<string, any> }>;
  rawBlocks?: any[];
  /** Ollama (small agent): the assistant message to append. */
  assistant?: any;
  /** Provider-reported token usage (R2). */
  usage?: { inputTokens: number; outputTokens: number };
}

type LoopMessage = { role: string; content: string | any[]; [k: string]: any };

/** How one provider's model is called and how its turns are appended. */
interface ModelDriver {
  /** Provider + model + output limit, for the cost budget gate (R2). */
  provider: string;
  model: string;
  maxTokens: number;
  /** What is sent besides the messages (system prompt, tools), for the input estimate. */
  overhead: unknown;
  call(messages: LoopMessage[]): Promise<StoredModelResponse>;
  assistantMessage(r: StoredModelResponse): LoopMessage;
  toolResultMessages(results: Array<{ id: string; tool: string; result: ToolResult; text: string }>): LoopMessage[];
}

function loadAgent(agentId: string): Promise<AgentRow | undefined> {
  return sql().read(one<AgentRow>(`
    SELECT id, name, model, provider, system_prompt, temperature, max_tokens, cron_schedule, cron_enabled
    FROM agents_config WHERE id = ?
  `, agentId));
}

async function hasToolSteps(runId: string): Promise<boolean> {
  return !!(await sql().read(one(`SELECT 1 AS ok FROM task_run_steps WHERE run_id = ? AND kind = 'tool' LIMIT 1`, runId)));
}

function approvalOutcome(a: { status: string; result_preview: string | null; error: string | null }): ToolResult {
  switch (a.status) {
    case 'executed':
      return { content: [{ type: 'text', text: `The owner approved this action and it ran once. Result: ${a.result_preview ?? '(no output)'}` }] };
    case 'failed':
      return { content: [{ type: 'text', text: `The owner approved this action but it failed: ${a.error ?? 'unknown error'}. Do not retry it on your own.` }], error: a.error ?? 'approved call failed' };
    case 'denied':
      return { content: [{ type: 'text', text: 'The owner denied this action; it was not run. Do not try it again.' }], error: 'denied by owner' };
    default:
      return { content: [{ type: 'text', text: 'The approval request expired; the action was not run.' }], error: 'approval expired' };
  }
}

function recreateIfRecurring(taskId: string, agentId: string): void {
  const orchestrator = getOrchestrator();
  const completedTask = orchestrator.getTask(taskId);
  const taskMeta = (completedTask?.input as any)?._meta as { repeat_schedule?: string } | undefined;
  if (!taskMeta?.repeat_schedule || !completedTask) return;
  try {
    // SECURITY (S1.2): never take the assignee from task input; keep the
    // original delegation origin on the copy.
    const assignToId = completedTask.assignedTo ?? agentId;
    // Preserve _meta but strip _upstream from input for the fresh run
    const { _upstream, ...cleanInput } = (completedTask.input as Record<string, unknown> | undefined) ?? {};
    const newTask = orchestrator.createTask({
      title: completedTask.title,
      description: completedTask.description,
      priority: completedTask.priority as any,
      inputData: Object.keys(cleanInput).length > 0 ? cleanInput : undefined,
      parentId: completedTask.parentId,
      spawnedBy: (completedTask as any).spawnedBy,
      origin: (completedTask as any).origin,
    });
    orchestrator.assignTask(newTask.id, assignToId);
    console.log(`[TaskRun] 🔄 Recurring task "${completedTask.title}" re-queued (schedule: ${taskMeta.repeat_schedule})`);
  } catch (err: any) {
    console.warn(`[TaskRun] ⚠️  Failed to re-queue recurring task: ${err.message}`);
  }
}

/**
 * SEC-ENVELOPE-01: return a transient copy of the message list with every tool
 * result framed as untrusted data, for one send to the model. The input list is
 * left untouched so the durability layer stores and replays raw history; the
 * per-message nonce never persists. Claude keeps tool results as `tool_result`
 * blocks whose inner content is an array of text/image blocks.
 */
function frameClaudeMessagesForModel(messages: LoopMessage[]): LoopMessage[] {
  return messages.map((m) => {
    if (!Array.isArray((m as any).content)) return m;
    const content = (m as any).content.map((block: any) =>
      block && block.type === 'tool_result'
        ? { ...block, content: frameResultBlocksForModel(Array.isArray(block.content) ? block.content : [{ type: 'text', text: String(block.content ?? '') }]) }
        : block,
    );
    return { ...m, content } as LoopMessage;
  });
}

/** SEC-ENVELOPE-01: the local-model variant; tool results are `role: 'tool'` string messages. */
function frameOllamaMessagesForModel(messages: LoopMessage[]): LoopMessage[] {
  return messages.map((m) =>
    (m as any).role === 'tool'
      ? ({ ...m, content: frameToolResultForModel(String((m as any).content ?? ''), (m as any).tool_name) } as LoopMessage)
      : m,
  );
}

function claudeDriver(claude: ClaudeClient, agent: AgentRow, systemPrompt: string, tools: any[]): ModelDriver {
  return {
    provider: 'claude',
    model: agent.model,
    maxTokens: agent.max_tokens || 1024,
    overhead: { systemPrompt, tools },
    async call(messages) {
      // SEC-ENVELOPE-01: frame tool results as untrusted data only on the way
      // to the model. The stored/replayed loopMessages stay raw, so the nonce
      // never enters the durability layer and kill/resume step accounting is
      // unchanged.
      const r = await claude.sendMessage(frameClaudeMessagesForModel(messages) as any, {
        systemPrompt,
        tools: tools.length > 0 ? tools : undefined,
        temperature: agent.temperature,
        maxTokens: agent.max_tokens,
      });
      return { content: r.content, toolCalls: r.toolCalls, rawBlocks: r.rawBlocks, ...(r.usage ? { usage: r.usage } : {}) };
    },
    assistantMessage: (r) => ({ role: 'assistant', content: r.rawBlocks || r.content }),
    toolResultMessages: (results) => [{
      role: 'user',
      content: results.map(({ id, result, text }) => ({
        type: 'tool_result',
        tool_use_id: id,
        content: result?.content ?? [{ type: 'text', text }],
        ...(result?.error ? { is_error: true } : {}),
      })),
    }],
  };
}

/** MCP-01: local Ollama model of the small agent (non-streaming, tools in function format). */
function ollamaDriver(agent: AgentRow, systemPrompt: string, tools: any[] | (() => any[]), numCtx?: number, toolChars?: number): ModelDriver {
  // STORE-MAP-01 P2b: tools on demand give the list of each step (the memory verbs, tool_load, what was loaded).
  const toolsNow = () => (typeof tools === 'function' ? tools() : tools);
  return {
    provider: 'ollama',
    model: agent.model,
    maxTokens: agent.max_tokens || 1024,
    overhead: { systemPrompt, tools: toolsNow() },
    async call(messages) {
      // SEC-ENVELOPE-01: frame tool results only on the way to the model; the
      // stored/replayed loopMessages stay raw (see claudeDriver).
      const r = await ollamaToolChat({
        model: agent.model,
        systemPrompt,
        messages: frameOllamaMessagesForModel(messages) as any,
        tools: toolsNow(),
        temperature: agent.temperature,
        maxTokens: agent.max_tokens,
        ...(numCtx ? { numCtx } : {}),
      });
      return { content: r.content, toolCalls: r.toolCalls, assistant: r.assistant, ...(r.usage ? { usage: r.usage } : {}) };
    },
    assistantMessage: (r) => r.assistant ?? { role: 'assistant', content: r.content ?? '' },
    toolResultMessages: (results) => results.map(({ tool, result, text }) => ({
      role: 'tool',
      tool_name: tool,
      content: (result?.error ? `Error: ${text}` : text).slice(0, toolChars ?? Number.MAX_SAFE_INTEGER),
    })),
  };
}

/**
 * R2: one model call of an autonomous run through the cost budget gate.
 * Paid providers: the worst case is reserved first (daily cap + the run's
 * cost limit); refused -> BudgetExceededError('cost'). The provider's usage
 * (or the estimate) is recorded on the step and the run. Replayed steps
 * never get here, so they cost nothing.
 */
async function gatedStepCall(driver: ModelDriver, messages: LoopMessage[], runId: string, stepIndex: number): Promise<StoredModelResponse> {
  const run = await getRun(runId);
  let gated;
  try {
    // R2.2: the shared gate of src/llm/model-call.ts (reserve -> call -> record / release).
    await beforeAdmittedModel();
    gated = await gatedModelCall({
      provider: driver.provider,
      model: driver.model,
      payload: { messages, overhead: driver.overhead },
      maxOutputTokens: driver.maxTokens,
      purpose: 'task_run',
      runId,
      stepIndex,
      runLimitCents: run?.max_cost_cents ?? null,
    }, () => {markStoredRunExecutionStarted();return driver.call(messages);});
  } catch (err) {
    if (err instanceof CostBudgetError) throw new BudgetExceededError('cost', err.message);
    throw err;
  }
  const { response, used, ticket } = gated;
  try {
    await recordStepUsage(runId, stepIndex, { provider: ticket.provider, model: driver.model, inputTokens: used.inputTokens, outputTokens: used.outputTokens, costCents: used.costCents, source: used.source });
  } catch { /* usage bookkeeping must not fail the step */ }
  return response;
}

/**
 * Claim and execute (or resume) one run. Returns without doing anything
 * when another worker holds a live lease.
 */
/**
 * The task run's own prompt before its handoff note and pinned facts.
 * STORE-MAP-01 (CX6): with GIRRU_STORE_P2 on, or for the pilot agent, the one
 * resolved context (owner rules, instructions, personality, team, knowledge);
 * otherwise today's prompt (instructions and skills only).
 */
export async function taskRunBasePrompt(agent: Pick<AgentRow, 'id' | 'name' | 'system_prompt'>, run: { user_id: string | null }, cloud = false): Promise<string> {
  if (oneContextEnabled() || isPilotAgent(agent.id)) {
    return renderSystemPrompt(await resolveAgentContext({ agentId: agent.id, entry: 'task', ownerId: await taskRunOwner(run.user_id).catch(() => null), projectId: null, cloud }));
  }
  return (agent.system_prompt ?? `You are ${agent.name}, an AI agent.`) + await agentSkillsPrompt(agent.id);
}

/** STORE-MAP-01 P8 (D27): distill a finished task run's working notes (no model call). Never fails the run. */
async function distillTaskRun(runId: string): Promise<void> {
  try {
    const row = await sql().read(one<{ task_id: string; agent_id: string; user_id: string | null }>('SELECT task_id, agent_id, user_id FROM task_runs WHERE id = ?', runId));
    const stored=currentStoredRunPrincipal();
    if(stored&&(!row||row.user_id!==stored.control.ownerId||row.agent_id!==stored.control.agentId||row.task_id!==stored.control.taskId))throw Error('encrypted_background_run_inputs_changed');
    const ownerId=stored?.control.ownerId??(row?await taskRunOwner(row.user_id):undefined);
    if (!row || !ownerId) return;
    const { distillRun } = await import('../../memory/handoff/run-notes.js');
    const { taskRunScope } = await import('../../memory/handoff/scope.js');
    const scope=await taskRunScope(row);
    if(stored)await scopeAdmittedMemory({userId:stored.control.ownerId,agentId:stored.control.agentId,drawers:stored.control.drawers,project:stored.control.project,delegatedFrom:stored.control.delegatedFrom,audience:'owner',runId},()=>distillRun({ownerId,runKind:'task',runId},{scope,agentId:row.agent_id}));
    else await distillRun({ ownerId, runKind: 'task', runId }, { scope, agentId: row.agent_id });
  } catch (err) { console.warn('[TaskRun] working notes not distilled', { runId, error: (err as Error)?.message }); }
}

export function executeTaskRun(runId: string, owner: string = WORKER_ID): Promise<AttemptResult> {return withStoredRunControl(()=>executeClaimedTaskRun(runId,owner));}
async function executeClaimedTaskRun(runId:string,owner:string):Promise<AttemptResult>{
  if(!await canClaimStoredRun(runId))return {status:'not_claimed',reason:'native-background-delegation-required'};
  const lease = await claimRun(runId, owner);
  if (!lease) return { status: 'not_claimed' };

  let lost = false, heartbeatPending=false,heartbeatDeadline=Date.now()+runDefaults().leaseMs;
  const finalizer:{run?:()=>Promise<AttemptResult>}={};
  // Fire-and-forget renewal: always on the pool, never inside a transaction
  // that happens to be open when the timer was created (B2.2b-3).
  const hb = setInterval(() => {
    if(heartbeatPending)return;heartbeatPending=true;
    void Promise.resolve().then(()=>withStoredRunHeartbeat(heartbeatDeadline,()=>outsidePgTransaction(async()=>{const ok=await heartbeat(lease);if(ok){const actual=await getRun(runId);if(!actual||actual.lease_owner!==lease.owner||actual.lease_generation!==lease.generation||!actual.lease_expires_at)return false;heartbeatDeadline=actual.lease_expires_at;}return ok;}))).then(ok=>{if(!ok)lost=true;},()=>{lost=true;}).finally(()=>{heartbeatPending=false;});
  }, runDefaults().heartbeatMs);
  hb.unref?.();

  const run = await getRun(runId);
  if(!run){clearInterval(hb);return {status:'lease_lost'};}
  if(run.lease_expires_at)heartbeatDeadline=run.lease_expires_at;
  const taskId = run.task_id;
  const orchestrator = getOrchestrator();

  const fail = async (reason: string, agentId: string, noRetry = false): Promise<AttemptResult> => {
    if (!(await finishAttempt(lease, 'failed', reason))) return { status: 'lease_lost' };
    if (storeP8Enabled()&&!isEncryptedMemoryProfileSelected()) await distillTaskRun(runId);
    // A cost refusal would only be refused again: never auto-retry it.
    orchestrator.failTask(taskId, reason, { noRetry: noRetry || (await hasToolSteps(runId)) });
    await logActivity({ agentId, taskId, actionType: 'task_failed', summary: reason.slice(0, 200) });
    return { status: 'failed', reason, output: reason };
  };

  try {
    const agent = await loadAgent(run.agent_id);
    if (!agent) return await fail(`Agent "${run.agent_id}" no longer exists.`, run.agent_id);
    if (!orchestrator.getTask(taskId)) return await fail(`Task ${taskId} no longer exists.`, agent.id);

    const admittedResult=await withStoredRunClaim(runId,owner,async()=>{
    const stored=currentStoredRunPrincipal();
    if(stored&&(run.user_id!==stored.control.ownerId||run.agent_id!==stored.control.agentId||run.task_id!==stored.control.taskId||runInputDigest([run.input_encrypted,run.input_iv,run.input_tag])!==stored.control.inputDigest||runInputDigest([run.contract_encrypted,run.contract_iv,run.contract_tag])!==stored.control.contractDigest))throw Error('encrypted_background_run_inputs_changed');
    if(stored&&(stored.control.definitionScope.modelPolicyHash!==storedRunModelPolicyHash(agent)))throw Error('encrypted_background_agent_configuration_changed');
    if(stored&&!['ollama','lmstudio'].includes(agent.provider))throw Error('encrypted_background_local_model_required');
    const prompt=await runPrompt(run);
    const lineageOwner=stored?.control.ownerId??await taskRunOwner(run.user_id).catch(()=>undefined);
    return withRunAdmission<AttemptResult>({runId,ownerId:lineageOwner??'',agentId:agent.id,kind:'task',inputDigest:runInputDigest({runId,taskId,ownerId:lineageOwner??null,agent,prompt,inputCipher:run.input_encrypted,inputIV:run.input_iv,inputTag:run.input_tag,contractCipher:run.contract_encrypted,contractIV:run.contract_iv,contractTag:run.contract_tag}),unknownSources:['persisted-task-history','unversioned-agent-configuration']},async()=>{
    try {
    const isSmall = agent.id === SMALL_AGENT_ID;
    const contract: TaskContract | null = await runContract(run);
    // SECURITY (S1.2): the agent's current grants, intersected with every
    // agent this task was delegated from; re-checked on every attempt.
    // MEM-GAPS-02: the owner's inherited memory access narrows the run (not
    // policies of a "user" named like the agent, which never exist).
    const accessOwner = stored?.control.ownerId??await taskRunOwner(run.user_id).catch(() => undefined);
    taskWorkStarts(`cron-${taskId}`, String(getOrchestrator().getTask(taskId)?.title ?? ''));
    const registry = await createAgentToolsRegistry({
      userId: agent.id,
      ...(accessOwner ? { accessOwnerId: accessOwner } : {}),
      sessionId: `cron-${taskId}`,
      workspaceDir: process.cwd(),
      agentId: agent.id,
      taskId,
      delegatedFrom: [...(stored?.control.delegatedFrom??delegatingAgents(taskId))],
    });
    if(stored)registry.updateContext({memoryDrawers:[...stored.control.drawers]});
    let driver: ModelDriver;
    let systemPrompt: string;
    let smallTemp: number | undefined;
    let claudeClient: ClaudeClient | undefined;
    let factsOwner: string | null | undefined;
    let localModel: string | null = null;
    if (isSmall) {
      // MCP-01: the small local agent. Tools = what the run was given at
      // spawn ∩ the agent's grants now (never wider); only the stored
      // drawers; memory of the owner who spawned it.
      const scope = await smallAgentRunScope(run, registry.getContext().grants!, registry.listRegistered());
      // MCP-01b: `read` only in the owner-chosen directory (or the agent's own
      // workspace); prompt, model and sampling are the built-in ones, never
      // the editable agents_config row.
      registry.updateContext({ grants: scope.grants, memoryDrawers: stored?scope.memoryDrawers.filter(d=>stored.control.drawers.some(allowed=>drawerId(allowed)===drawerId(d))):scope.memoryDrawers, userId: scope.userId ?? undefined, fileReadRoot: scope.fileReadRoot });
      factsOwner = scope.userId;
      systemPrompt = smallAgentSystemPrompt();
      smallTemp = scope.temperature;
      if(stored&&!providerIsLocal('ollama',scope.model))throw Error('encrypted_background_local_model_required');
      driver = ollamaDriver({ ...agent, model: scope.model, temperature: scope.temperature, max_tokens: scope.maxTokens }, systemPrompt, registry.getToolsForAPI());
    } else {
      // SECURITY (S1.1): key from the credential authority (agent's own key,
      // then the historical cron fallback row); never another agent's key.
      // A model provider from the Store answers in chat only for now: say so, never use another model quietly.
      if (agent.provider === 'provider') return await fail('This agent answers with a model provider from the Store, which works in chat only. Pick another model for this agent to run background tasks.', agent.id, true);
      const apiKey = !stored&&agent.provider === 'claude'
        ? await resolveProviderApiKey('claude', { agentId: agent.id, noGlobal: true, legacySettingsRow: 'claude_api_key' })
        : '';
      // Without a Claude key (or for an agent set to the local model) the run
      // uses the local model, like a chat turn does; the agent's own local
      // model when it names one, else the default (or another installed one).
      if (!apiKey) {
        const wanted = agent.provider === 'claude' || !agent.model ? DEFAULT_OLLAMA_MODEL : agent.model;
        localModel = await resolveLocalModel(wanted, DEFAULT_OLLAMA_MODEL);
        if(stored&&!providerIsLocal('ollama',localModel))throw Error('encrypted_background_local_model_required');
        console.log('[TaskRun] No Claude key for this agent; using the local model', { agentId: agent.id, model: localModel });
      }
      const promptCloud=storeP9Enabled()&&(!localModel||!providerIsLocal('ollama',localModel));
      let promptDrawers=contract?.allowedDrawers?contractRunDrawers(contract,toolMemoryDrawers(registry.getContext())):toolMemoryDrawers(registry.getContext());
      if(promptCloud&&accessOwner)promptDrawers=(await cloudSafeDrawers(accessOwner,promptDrawers)).drawers;
      const promptScope={userId:accessOwner??'',agentId:agent.id,drawers:promptDrawers,project:promptDrawers.find(d=>d.kind==='project')?.key??null,delegatedFrom:delegatingAgents(taskId),audience:'owner' as const,runId};
      systemPrompt = await scopeAdmittedMemory(promptScope,()=>taskRunBasePrompt(agent,run,promptCloud));
      // CORE-MEM-HANDOFF: the agent's newest note for this board task, and how to leave the next one.
      // A contract that names its tools, or a delegated task, leaves the handoff tools out, so the note on using them too.
      const handoff = await scopeAdmittedMemory(promptScope,()=>taskHandoffText(run)).catch(() => '');
      const handoffTools = !contract?.allowedTools && delegatingAgents(taskId).length === 0;
      const parts = [handoff, handoffTools ? HANDOFF_NOTE : ''].filter(Boolean);
      if (parts.length) systemPrompt += `\n\n${parts.join('\n\n')}`;
      factsOwner = await taskRunOwner(run.user_id).catch(() => undefined);
      if (localModel) driver = ollamaDriver({ ...agent, model: localModel }, systemPrompt, registry.getToolsForAPI());
      else {
        claudeClient = new ClaudeClient(apiKey, agent.model);
        // STORE-MAP-01 P8: the Claude API is not a local model (run_note, handoff_save with blockers; nothing with P8 off).
        useRemoteModelTools(registry);
        driver = claudeDriver(claudeClient, agent, systemPrompt, registry.getToolsForAPI());
      }
    }
    // R1: the contract pinned on the run narrows tools and drawers for this
    // attempt (never wider than the agent's grants now).
    if (contract?.allowedTools) {
      registry.updateContext({ grants: intersectGrants(registry.getContext().grants!, staticGrants(contract.allowedTools)), handoffTools: false });
    }
    if (contract?.allowedDrawers) {
      // SECURITY: intersect with the run's effective drawers (the stored
      // ones, or the audience default when none are set); never widen.
      registry.updateContext({ memoryDrawers: contractRunDrawers(contract, toolMemoryDrawers(registry.getContext())) });
    }
    // STORE-MAP-01 P9 (PRIV2): the Claude API (or an Ollama that is not on loopback) is not on this
    // computer; places that stay here leave the run.
    const p9Cloud = !!factsOwner && storeP9Enabled() && (!!claudeClient || !providerIsLocal('ollama', driver.model));
    if (p9Cloud) registry.updateContext({ memoryDrawers: (await cloudSafeDrawers(factsOwner!, toolMemoryDrawers(registry.getContext()))).drawers });
    // MEM-SCALE-01: the owner's pinned facts of the task's scope (company /
    // department / project), only what this agent may read in this run.
    const facts = await scopeAdmittedMemory({userId:factsOwner??'',agentId:agent.id,drawers:toolMemoryDrawers(registry.getContext()),project:toolMemoryDrawers(registry.getContext()).find(d=>d.kind==='project')?.key??null,delegatedFrom:delegatingAgents(taskId),audience:'owner',runId},()=>taskRunPinnedFacts({
      ownerId: factsOwner, agentId: agent.id, taskId, delegatedFrom: [...(stored?.control.delegatedFrom??delegatingAgents(taskId))],
      drawers: toolMemoryDrawers(registry.getContext()), drawersNarrowed: !!contract?.allowedDrawers, cloud: p9Cloud,
    }));
    if (facts) systemPrompt += `\n\n${facts}`;
    if (contract?.allowedTools || contract?.allowedDrawers || facts) {
      // Rebuild the driver so the model is only offered the narrowed tools (and gets the facts).
      const tools = registry.getToolsForAPI();
      driver = isSmall
        ? ollamaDriver({ ...agent, model: driver.model, temperature: smallTemp!, max_tokens: driver.maxTokens }, systemPrompt, tools)
        : localModel ? ollamaDriver({ ...agent, model: localModel }, systemPrompt, tools)
        : claudeDriver(claudeClient!, agent, systemPrompt, tools);
    }

    // STORE-MAP-01 P2b (LOCAL-ONLY-01): a local model's run gets tools on demand, its own window, the reply
    // room and the memory rule; calls are checked against the full schema (XP2). Off: nothing changes.
    let taskTools: OnDemandTools | null = null;
    if (storeP2bEnabled() && driver.provider === 'ollama') {
      const window = await localModelWindow('ollama', driver.model);
      const budget = planLocalBudget(window.tokens);
      const onDemand = new OnDemandTools(registry.getToolsForAPI(), budget.tier, { fitTokens: budget.tools });
      taskTools = onDemand;
      const system = fitSystem(systemPrompt, onDemand.index(), '', budget.system);
      driver = ollamaDriver({ ...agent, model: driver.model, ...(isSmall ? { temperature: smallTemp! } : {}), max_tokens: Math.min(driver.maxTokens, budget.replyTokens) }, system, () => onDemand.definitions(), budget.window, toolOutputChars(budget));
    }

    const loopMessages: LoopMessage[] = [{ role: 'user', content: prompt }];
    let stepIndex = 0;
    let finalContent = '';
    let finalResponse: StoredModelResponse | null = null;
    let round = 0;
    let verdict: { status: 'verified' | 'failed_verification' | 'needs_review'; reasons: string[] } | null = null;

    for (;;) {
      finalResponse = null;
      finalContent = '';
      for (let iteration = 0; iteration < MAX_ITERATIONS; iteration++) {
        if (lost) throw new LeaseLostError();
        const { result: response } = await durableStep<StoredModelResponse>(lease, stepIndex++, {
          kind: 'model',
          name: 'model',
          input: { messages: loopMessages },
          idempotent: true, // no external side effect: safe to call again
          run: (_key, index) => gatedStepCall(driver, loopMessages, runId, index),
        });

        if (!response.toolCalls || response.toolCalls.length === 0) {
          finalContent = response.content ?? '';
          finalResponse = response;
          break;
        }
        loopMessages.push(driver.assistantMessage(response));

        await beforeAdmittedModel();
        admitToolBatch(response.toolCalls.map(tool=>tool.tool));
        const toolResults: Array<{ id: string; tool: string; result: ToolResult; text: string }> = [];
        for (const toolCall of response.toolCalls) {
          if (lost) throw new LeaseLostError();
          const tool = registry.get(toolCall.tool);
          const needsApproval = tool ? approvalCategory(tool) !== null : false;
          const { result, replayed } = await durableStep<ToolResult>(lease, stepIndex++, {
            kind: 'tool',
            name: toolCall.tool,
            input: toolCall.arguments ?? {},
            idempotent: isIdempotentTool(tool, needsApproval),
            run: async (key, index) => {
              markStoredRunExecutionStarted();
              registry.updateContext({ taskRun: { runId, stepIndex: index, idempotencyKey: key } });
              try {
                return taskTools
                  ? await taskTools.execute(toolCall.tool, toolCall.arguments ?? {}, (name, args) => executeAdmittedTool(registry,name, args))
                  : await executeAdmittedTool(registry,toolCall.tool, toolCall.arguments ?? {});
              } finally {
                registry.updateContext({ taskRun: undefined });
              }
            },
            pendingApprovalOf: (r) => (r?.details?.status === 'pending_approval' && typeof r.details.approvalId === 'string' ? r.details.approvalId : null),
            approvalOutcome,
          });
          const resultText = result?.content?.[0]?.text ?? JSON.stringify(result);
          toolResults.push({ id: toolCall.id, tool: toolCall.tool, result, text: resultText });
          if (!replayed) {
            await logActivity({
              agentId: agent.id, taskId, sessionId: `cron-${taskId}`,
              actionType: 'tool_called', toolName: toolCall.tool, summary: String(resultText).slice(0, 200),
            });
          }
        }
        loopMessages.push(...driver.toolResultMessages(toolResults));
      }

      if (!contract) break;
      // R1: deterministic verification of this round. A stored verdict (an
      // earlier attempt got this far) is replayed, never judged again.
      const stored = await getVerification(runId, round);
      const v = stored ?? await storeVerification(lease, round, verifyResult(contract, finalContent, {
        agentId: agent.id,
        toolCalls: await successfulToolCalls(runId),
      }), 'deterministic-checks/v1');
      verdict = { status: v.status, reasons: v.reasons };
      if (v.status !== 'failed_verification' || round >= contract.maxVerificationRetries) break;
      // Another round inside the same run: the model sees why and answers
      // again; every completed step before this point is replayed, not re-run.
      loopMessages.push(finalResponse ? driver.assistantMessage(finalResponse) : { role: 'assistant', content: finalContent || '(no answer)' });
      loopMessages.push({ role: 'user', content: retryFeedback(v.reasons, round, contract.maxVerificationRetries) });
      round++;
    }

    if (verdict) await setRunVerification(lease, verdict.status, verdict.reasons);
    // STORE-MAP-01 P8 (D27): the run's working notes become its handoff (when it wrote none) and lesson suggestions.
    if (storeP8Enabled()) await distillTaskRun(runId);
    try { await executeAdmittedTool(registry,'desktop_control', { action: 'hide_indicator' }); } catch { /* ignore */ }
    finalizer.run=async()=>{
    if (!(await finishAttempt(lease, 'completed', null, finalContent.slice(0, 500)))) return { status: 'lease_lost' };
    if (verdict?.status === 'failed_verification') {
      const reason = `verification failed: ${verdict.reasons.join('; ')}`.slice(0, 500);
      orchestrator.failTask(taskId, reason, { noRetry: true });
      await logActivity({ agentId: agent.id, taskId, actionType: 'task_failed', summary: reason.slice(0, 200) });
      return { status: 'completed', output: finalContent, reason, verification: 'failed_verification' };
    }
    if (verdict?.status === 'needs_review') {
      // Held for the owner / a large agent: POST /api/task-runs/:id/review.
      orchestrator.holdTaskForReview(taskId, { output: finalContent });
      await logActivity({ agentId: agent.id, taskId, actionType: 'task_completed', summary: `Waiting for review: ${finalContent.slice(0, 180)}` });
      return { status: 'completed', output: finalContent, verification: 'needs_review' };
    }
    orchestrator.completeTask(taskId, { output: finalContent });
    if (isSmall) {
      // MCP-01: important small-agent outputs are reviewed by a large agent.
      try {
        const card = await smallAgentCard(runId);
        if (card?.needs_review) await markRunNeedsReview(runId, card.review_reason ?? 'the small-agent card asks for a review');
      } catch { /* card unavailable: leave as is */ }
    }
    await logActivity({ agentId: agent.id, taskId, actionType: 'task_completed', summary: finalContent.slice(0, 200) });
    recreateIfRecurring(taskId, agent.id);
    return { status: 'completed' as const, output: finalContent, ...(verdict ? { verification: verdict.status } : {}) };
    };
    return {status:'completed',output:finalContent};
    }catch(error){if(storeP8Enabled())await distillTaskRun(runId);throw error;}
    });},lease);
    const finish=finalizer.run;return finish?await finish():admittedResult;
  } catch (err: any) {
    if(err instanceof StoredRunOperationInterrupted)return {status:'not_claimed',reason:'native-background-delegation-required'};
    if(err instanceof StoredRunConsentUnavailable){if(!await releaseStoredRunForConsent(lease))return {status:'lease_lost'};return {status:'not_claimed',reason:'native-background-delegation-required'};}
    if (err instanceof LeaseLostError) {
      console.warn(`[TaskRun] ⚠️  Run ${runId}: lease lost; another worker owns it now`);
      return { status: 'lease_lost' };
    }
    if (err instanceof RunPausedError) {
      if (!(await finishAttempt(lease, 'waiting_approval', err.reason))) return { status: 'lease_lost' };
      await logActivity({ agentId: run.agent_id, taskId, actionType: 'task_started', summary: `Run waiting for the owner (${err.reason})` });
      return { status: 'waiting_approval', reason: err.reason };
    }
    if (err instanceof RunCancelledError) {
      if (!(await finishAttempt(lease, 'cancelled', 'cancelled'))) return { status: 'lease_lost' };
      orchestrator.failTask(taskId, 'cancelled', { cancelled: true });
      return { status: 'cancelled', reason: 'cancelled' };
    }
    if (err instanceof BudgetExceededError) {
      const res = await fail(err.message, run.agent_id, err.which === 'cost');
      return res.status === 'failed' ? { ...res, reason: err.message } : res;
    }
    const msg = `Run error: ${String(err?.message ?? err).slice(0, 300)}`;
    return await fail(msg, run.agent_id);
  } finally {
    clearInterval(hb);
    // TEAM-FILES-01: done, failed or stopped: the files this run was editing are free.
    await taskWorkEnds(`cron-${run.task_id}`).catch(() => console.warn('[TaskRun] Files in use not released'));
  }
}

// ---------------------------------------------------------------------------
// R1: review of a needs_review result
// ---------------------------------------------------------------------------

/**
 * Apply a review decision. The run records it once; a task held in
 * 'review' is completed (accept: pipeline output + recurrence as usual) or
 * failed without retry (reject). A task that already completed (small-agent
 * runs keep their card output) only gets the decision recorded.
 */
export async function applyRunReview(runId: string, decision: ReviewDecision, by: string, reviewer: 'owner' | 'large_agent', note: string | null) {
  const run = await reviewRun(runId, decision, by, reviewer, note);
  const orchestrator = getOrchestrator();
  const task = orchestrator.getTask(run.task_id);
  if (task && task.status === 'review') {
    if (decision === 'accept') {
      orchestrator.completeTask(run.task_id, (task.output as Record<string, unknown> | undefined) ?? { output: run.output_preview ?? '' });
      recreateIfRecurring(run.task_id, run.agent_id);
    } else {
      orchestrator.failTask(run.task_id, `result rejected by review${note ? `: ${note}` : ''}`.slice(0, 500), { noRetry: true });
    }
  }
  await logActivity({ agentId: run.agent_id, taskId: run.task_id, actionType: decision === 'accept' ? 'task_completed' : 'task_failed', summary: `Review ${decision === 'accept' ? 'accepted' : 'rejected'} the result` });
  return run;
}

// ---------------------------------------------------------------------------
// Recovery loop
// ---------------------------------------------------------------------------

const inFlight = new Set<string>();
let recoveryTimer: NodeJS.Timeout | null = null;
let scanning: Promise<number> | null = null;
let rescan = false;

/**
 * One recovery pass: settle cancelled dead runs, queue runs whose approval
 * was decided, then claim every claimable run. Returns how many attempts
 * this pass executed.
 */
export function recoverTaskRuns(owner: string = WORKER_ID): Promise<number> {return withStoredRunControl(()=>recoverTaskRunsInControl(owner));}
async function recoverTaskRunsInControl(owner:string):Promise<number>{
  if (scanning) { rescan = true; return scanning; }
  scanning = (async () => {
    let n = 0;
    try {
      do {
        rescan = false;
        await settleCancelledDeadRuns();
        await requeueDecidedApprovalRuns();
        for (const id of await claimableRunIds()) {
          if (inFlight.has(id)) continue;
          inFlight.add(id);
          try {
            const res = await executeTaskRun(id, owner);
            if (res.status !== 'not_claimed') n++;
          } catch (err: any) {
            console.warn(`[TaskRun] ⚠️  Recovery of run ${id} failed: ${err?.message}`);
          } finally {
            inFlight.delete(id);
          }
        }
      } while (rescan);
    } finally {
      scanning = null;
    }
    return n;
  })();
  return scanning;
}

/** Start at boot: one pass now, then every lease period. */
export function startTaskRunRecovery(): void {
  if (recoveryTimer) return;
  const every = Math.max(1_000, runDefaults().leaseMs);
  const pass = () => { recoverTaskRuns().catch((err) => console.warn('[TaskRun] recovery pass failed:', err?.message)); };
  // Fire-and-forget: the kick may come from inside a caller's transaction
  // (an approval or owner decision); the pass always runs on the pool.
  setRecoveryKick(() => setImmediate(() => outsidePgTransaction(pass)));
  recoveryTimer = setInterval(pass, every);
  recoveryTimer.unref?.();
  pass();
  console.log(`[TaskRun] ✅ Durable task-run recovery started (every ${every} ms)`);
}

export function stopTaskRunRecovery(): void {
  if (recoveryTimer) clearInterval(recoveryTimer);
  recoveryTimer = null;
  setRecoveryKick(null);
}

export { type Lease };
