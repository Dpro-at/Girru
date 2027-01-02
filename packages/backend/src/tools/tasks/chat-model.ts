/**
 * SUB-MODEL-01: a sub-session or a hand-off works on the model of the chat that starts it, so an agent never drops
 * to another model (its saved setting may have no key here) without anybody choosing that. The agent that gives the
 * work may name one of the coding apps for it instead (reply_source).
 */
import { CODING_APPS, codingAppOf, providerOfModel } from '../../llm/provider-registry.js';
import { findConversation } from '../../repositories/chat-conversations.js';
import { one, sql } from '../../repositories/sql-steps.js';
import { currentChatRun } from '../../services/chat-run-context.js';
import { subscriptionModel } from '../../services/subscription-chat.js';
import type { ToolExecutionContext } from '../types.js';

/** A chat may continue one exact coding-app session; other agents get the same app and model, never that session. */
export const withoutSession = (model: string): string => {
  const prefix = codingAppOf(model)?.modelPrefix;
  return prefix ? prefix + model.slice(prefix.length).replace(/^:[a-f0-9]{32}/, '') : model;
};

/** The model this chat works on: the running reply's, else the one picked in the chat, else the calling agent's own. */
export async function chatModel(context: ToolExecutionContext | undefined): Promise<string | undefined> {
  const running = currentChatRun()?.model;
  if (running) return withoutSession(running);
  if (!context?.userId || !context.sessionId) return undefined;
  const picked = (await findConversation(context.userId, context.sessionId))?.model;
  if (picked) return withoutSession(picked);
  const own = context.agentId ? (await sql().read(one<{ model: string | null }>('SELECT model FROM agents_config WHERE id = ?', context.agentId)))?.model?.trim() : undefined;
  return own ? withoutSession(own) : undefined;
}

/** A source the calling agent may name: a coding app, optionally with one of its own models; never a saved session of it. */
export const namedSource = (value: unknown): value is string => subscriptionModel(value) && withoutSession(value) === value;

/** The provider a hand-off calls for this model; null = a hand-off cannot use it (the agent's own model is used). */
export function handOffProvider(model: string | undefined): 'subscription' | 'claude' | 'ollama' | null {
  if (!model || model === 'auto') return null;
  if (subscriptionModel(model)) return 'subscription';
  const { saved } = providerOfModel(model);
  return saved === 'claude' || saved === 'ollama' ? saved : null;
}

export const REPLY_SOURCE_HELP = `Optional: run this task on a coding app instead of this chat's model: ${CODING_APPS.map((p) => p.modelPrefix).join(', ')}, optionally with one of its models (subscription:claude/opus). Leave it out to use the chat's model. Never changes the agent's settings.`;
