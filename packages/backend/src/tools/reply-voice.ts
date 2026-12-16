/**
 * VOICE-REPLY-01: reply_with_voice, the agent's own voice in the owner's chat.
 * The owner chose a voice for the agent; when the owner asks for a spoken answer the agent calls this once and
 * writes its answer as usual. The owner's chat window sees the call in the reply and, when the reply finishes,
 * speaks it with the agent's voice and keeps it as a voice message under the answer (the same path as an answer
 * to the owner's own voice message). Self-only, no grant; it reads only the local voice settings and sends nothing anywhere.
 */
import type { Tool, ToolExecutionContext, ToolResult } from './types.js';
import { describeVoiceStatus, readVoiceStatus } from '../services/voice-status.js';

export const REPLY_WITH_VOICE = 'reply_with_voice';
export const VOICE_STATUS = 'voice_status';
const ownerOf = (c?: ToolExecutionContext) => c?.accessOwnerId ?? c?.userId ?? '';

const text = (t: string): ToolResult => ({ content: [{ type: 'text', text: t }] });

export const replyWithVoiceTool: Tool = {
  name: REPLY_WITH_VOICE,
  selfOnly: true,
  description: 'You have your own voice (the owner chose it in Settings › Voice). Call this once when the owner asks you to answer by voice, '
    + 'send a voice message, speak, or read your answer aloud. Then write your answer as normal text: when it finishes, Girru speaks it with your '
    + 'voice and keeps it as a voice message under the answer. Keep that answer short and plain (no tables or code). Never say you cannot speak or send voice.',
  input_schema: { type: 'object', properties: {}, additionalProperties: false },
  async execute(_params, context) {
    // VOICE-STATUS-01: only promise a voice that can really speak; otherwise the agent tells the owner why.
    const status = await readVoiceStatus(ownerOf(context)).catch(() => null);
    if (status && !status.ready) return text('Not spoken: ' + describeVoiceStatus(status) + '\nAnswer as text and say in one short sentence why there is no voice message.');
    return text('Done: when this answer finishes it is spoken with your voice and kept as a voice message under it. Now write the answer as normal text; do not mention this tool.');
  },
};

/** VOICE-STATUS-01: the agent can say which voice engines are installed, missing or usable on this computer. */
export const voiceStatusTool: Tool = {
  name: VOICE_STATUS,
  selfOnly: true,
  description: 'Check your own voice on this computer: the voice and engine the owner chose, whether it can speak now, which speech engines are '
    + 'installed and usable, and which are not downloaded (with their size). Use it when the owner asks about your voice, voice models or why '
    + 'no voice message came. Reads local settings only.',
  input_schema: { type: 'object', properties: {}, additionalProperties: false },
  async execute(_params, context) {
    try { return text(describeVoiceStatus(await readVoiceStatus(ownerOf(context)))); }
    catch { return text('The voice settings on this computer could not be read.'); }
  },
};
