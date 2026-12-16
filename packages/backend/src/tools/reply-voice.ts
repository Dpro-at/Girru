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
export const VOICE_SETUP = 'voice_setup';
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

/**
 * VOICE-SETUP-01 (Mohamed 2026-12-16: the agent does it, not explains it): the agent offers one voice change and the
 * owner's chat shows it as a card; only the owner's press downloads an engine, switches the engine or picks the voice,
 * through the voice page's own route and job (same gate, same checks). The tool itself changes nothing.
 * Output line read by the chat card: "- [engine:<id>] download|use", "- [voice:<id>] use" or "- [dialect:<id>|none] use".
 */
export const voiceSetupTool: Tool = {
  name: VOICE_SETUP,
  selfOnly: true,
  description: 'Fix or change your own voice: offer the owner one change as a card in this chat — download a speech engine, use an installed engine, '
    + 'use one of the owner\'s saved voices, or speak an Arabic dialect (Iraqi, Saudi, …; Multilingual Voice only). The owner presses the card; nothing changes until then. Call voice_status first for the engine ids, '
    + 'sizes and saved voice ids. Use it whenever the owner asks you to download, switch or fix your voice; never send the owner to Settings for it.',
  input_schema: {
    type: 'object',
    properties: {
      change: { type: 'string', enum: ['download_engine', 'use_engine', 'use_voice', 'use_dialect'] },
      dialect: { type: 'string', description: 'Dialect id from voice_status, or "none" for the engine\'s own Arabic (for use_dialect).' },
      engine: { type: 'string', description: 'Engine id (for download_engine and use_engine).' },
      voiceId: { type: 'string', description: 'Saved voice id (for use_voice).' },
    },
    required: ['change'],
    additionalProperties: false,
  },
  async execute(params, context) {
    const status = await readVoiceStatus(ownerOf(context)).catch(() => null);
    if (!status) return { ...text('The voice settings on this computer could not be read.'), isError: true };
    const change = String(params.change ?? '');
    if (change === 'use_voice') {
      const v = status.voices.find((x) => x.id === params.voiceId);
      if (!v) return { ...text('No saved voice has that id. Saved voices: ' + (status.voices.map((x) => `${x.name} [${x.id}]`).join('; ') || 'none') + '.'), isError: true };
      return text(`Card shown: the owner can press Use to make ${v.name} your voice.\n- [voice:${v.id}] use\nTell the owner in one short sentence that the card is below; do not repeat it.`);
    }
    if (change === 'use_dialect') {
      const id = String(params.dialect ?? '');
      const d = status.dialects.find((x) => x.id === id);
      if (id !== 'none' && !d) return { ...text('That dialect is not installed here. Installed: ' + (status.dialects.map((x) => `${x.name} [${x.id}]`).join('; ') || 'none') + ', or none.'), isError: true };
      if ((d?.id ?? '') === status.dialect) return text(`You already speak ${d ? d.name : "the engine's own Arabic"}.`);
      const note = status.engine?.id === 'chatterbox-multilingual-v3' ? '' : ' It applies when Multilingual Voice is your engine.';
      return text(`Card shown: the owner can press Use to make you speak ${d ? d.name : "the engine's own Arabic"}.${note}\n- [dialect:${d ? d.id : 'none'}] use\nTell the owner in one short sentence that the card is below; do not repeat it.`);
    }
    const e = status.engines.find((x) => x.id === params.engine);
    if (!e || !e.runsHere) return { ...text('Unknown engine here. Engine ids: ' + status.engines.filter((x) => x.runsHere).map((x) => x.id).join(', ') + '.'), isError: true };
    if (change === 'download_engine') {
      if (e.installed) return text(`${e.name} is already downloaded; offer use_engine instead if it is not in use.`);
      const gb = e.downloadBytes ? ` (about ${(e.downloadBytes / 1e9).toFixed(1)} GB)` : '';
      return text(`Card shown: the owner can press Download for ${e.name}${gb}; when it finishes it becomes your voice engine.\n- [engine:${e.id}] download\nTell the owner in one short sentence that the card is below; do not repeat it.`);
    }
    if (change === 'use_engine') {
      if (!e.installed) return text(`${e.name} is not downloaded yet; offer download_engine instead.`);
      return text(`Card shown: the owner can press Use to make ${e.name} your voice engine.\n- [engine:${e.id}] use\nTell the owner in one short sentence that the card is below; do not repeat it.`);
    }
    return { ...text('change must be download_engine, use_engine, use_voice or use_dialect.'), isError: true };
  },
};
