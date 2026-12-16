/**
 * CHAT-VOICE-01: an answer spoken with the Main Agent's voice and kept as a voice message.
 * The voice library runs inside the desktop app's own server on this computer (see
 * voice-settings-bridge.ts); it checks the caller is the owner again. The window speaks its own
 * answers; this service speaks for callers without a window: agents (MCP) and the channels.
 */
import { localSend, voiceTarget, type Send } from '../api/routes/voice-settings-bridge.js';
import { listConversationMessages } from '../repositories/chat-conversations.js';
import { q } from '../repositories/sql-steps.js';
import { saveChatVoice, MAX_VOICE_BYTES, MAX_VOICE_SECONDS, type ChatVoiceNote } from './chat-voice-notes.js';
import { avatarStatus } from './agent-avatar.js';

export class SpokenAnswerError extends Error { constructor(readonly code: 'voice_unavailable' | 'no_voice' | 'no_answer' | 'voice_exists' | 'too_long' | 'voice_failed', message: string) { super(message); } }
const CHAT_VOICE_PATH = '/api/chat/voice';
/** The longest answer spoken as one voice message (about three minutes of speech). */
export const MAX_SPOKEN_CHARS = 2400;

/** Plain speech text from an answer: no code, links, markup or tables. */
export function speechText(text: string, max = MAX_SPOKEN_CHARS): string {
  return text.replace(/```[\s\S]*?```/g, ' ').replace(/`([^`]*)`/g, '$1').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/https?:\/\/\S+/g, '')
    .replace(/^[#>*\-\s]+/gm, '').replace(/[*_~|]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
}

/** Pieces of at most `max` characters, cut at sentence ends (or spaces). */
export function speechPieces(text: string, max = 580): string[] {
  const out: string[] = []; let rest = text.trim();
  while (rest.length > max) {
    const cut = Math.max(rest.lastIndexOf('. ', max), rest.lastIndexOf('؟ ', max), rest.lastIndexOf('? ', max), rest.lastIndexOf('! ', max), rest.lastIndexOf('، ', max));
    const at = cut > max / 3 ? cut + 1 : rest.lastIndexOf(' ', max) > 0 ? rest.lastIndexOf(' ', max) : max;
    out.push(rest.slice(0, at).trim()); rest = rest.slice(at).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/** The language of a piece: the fixed reply language, else Arabic for Arabic script, else the first other language spoken. */
export function pieceLanguage(piece: string, fixed: string, languages: readonly string[]): string {
  if (/^[a-z]{2}$/.test(fixed) && languages.includes(fixed)) return fixed;
  const arabic = (piece.match(/[؀-ۿ]/g) ?? []).length, latin = (piece.match(/[A-Za-z]/g) ?? []).length;
  if (arabic > latin && languages.includes('ar')) return 'ar';
  return languages.find(l => l !== 'ar') ?? languages[0] ?? 'en';
}

const ascii = (b: Buffer, at: number, n: number) => b.subarray(at, at + n).toString('latin1');
/** Joins WAVs of the same format into one (PCM or float samples); null when they differ. */
export function joinWavs(list: Buffer[]): { bytes: Buffer; seconds: number } | null {
  const parts = list.map(b => {
    if (b.length < 44 || ascii(b, 0, 4) !== 'RIFF' || ascii(b, 8, 4) !== 'WAVE') return null;
    let fmt: Buffer | null = null, data: Buffer | null = null;
    for (let at = 12; at + 8 <= b.length;) {
      const id = ascii(b, at, 4), size = b.readUInt32LE(at + 4), body = at + 8;
      if (id === 'fmt ' && size >= 16) fmt = b.subarray(body, body + 16);
      if (id === 'data') { data = b.subarray(body, Math.min(b.length, body + size)); break; }
      at = body + size + (size % 2);
    }
    return fmt && data && [1, 3].includes(fmt.readUInt16LE(0)) ? { fmt, data } : null;
  });
  if (!parts.length || parts.some(p => !p)) return null;
  const first = parts[0]!.fmt;
  if (parts.some(p => !p!.fmt.subarray(0, 4).equals(first.subarray(0, 4)) || p!.fmt.readUInt32LE(4) !== first.readUInt32LE(4) || p!.fmt.readUInt16LE(14) !== first.readUInt16LE(14))) return null;
  const byteRate = first.readUInt32LE(8), size = parts.reduce((n, p) => n + p!.data.length, 0);
  if (!byteRate) return null;
  const head = Buffer.alloc(44);
  head.write('RIFF', 0, 'latin1'); head.writeUInt32LE(36 + size, 4); head.write('WAVE', 8, 'latin1');
  head.write('fmt ', 12, 'latin1'); head.writeUInt32LE(16, 16); first.copy(head, 20, 0, 16);
  head.write('data', 36, 'latin1'); head.writeUInt32LE(size, 40);
  return { bytes: Buffer.concat([head, ...parts.map(p => p!.data)]), seconds: size / byteRate };
}

type Call = (method: 'GET' | 'POST', body?: unknown) => Promise<Record<string, any>>;
/** Calls the desktop app's chat voice with the owner's sign-in (`Bearer …`). */
export function voiceCaller(authorization: string, options: { target?: () => URL | null; send?: Send } = {}): Call {
  return async (method, body) => {
    const base = (options.target ?? (() => voiceTarget()))();
    if (!base || !/^Bearer [A-Za-z0-9._~-]{1,8192}$/.test(authorization)) throw new SpokenAnswerError('voice_unavailable', 'The voice runs in the Girru app, which is not reachable now.');
    const payload = body === undefined ? undefined : JSON.stringify(body);
    let answer: { status: number; text: string };
    try { answer = await (options.send ?? localSend)(new URL(CHAT_VOICE_PATH, base), { method, headers: { Authorization: authorization, Origin: base.origin, Accept: 'application/json', ...(payload ? { 'Content-Type': 'application/json' } : {}) }, body: payload }); }
    catch { throw new SpokenAnswerError('voice_unavailable', 'The voice runs in the Girru app, which is not reachable now.'); }
    let parsed: unknown = null; try { parsed = answer.text ? JSON.parse(answer.text) : null; } catch { /* checked below */ }
    if (answer.status !== 200 || !parsed || typeof parsed !== 'object') throw new SpokenAnswerError(answer.status === 409 ? 'voice_failed' : 'voice_unavailable', answer.status === 409 ? 'The voice is busy with another answer. Try again in a moment.' : 'The voice could not speak now.');
    return parsed as Record<string, any>;
  };
}

/** Speaks `text` with the Main Agent's voice: one WAV and its length. */
export async function speak(call: Call, text: string, wait = (ms: number) => new Promise(r => setTimeout(r, ms)), agentVoice: string | null = null): Promise<{ bytes: Buffer; seconds: number }> {
  const setup = await call('GET');
  // AV17 (D4): an agent with its own saved voice speaks with it; otherwise the Main Agent's voice.
  if (agentVoice && setup.available === true) setup.selectedVoiceId = agentVoice;
  if (setup.available !== true || typeof setup.selectedVoiceId !== 'string' || !setup.selectedVoiceId) throw new SpokenAnswerError('no_voice', 'Choose the Main Agent’s voice in Settings › Voice first.');
  const languages: string[] = Array.isArray(setup.languages) ? setup.languages.filter((l: unknown) => typeof l === 'string' && /^[a-z]{2}$/.test(l)) : ['en'];
  const wavs: Buffer[] = [];
  for (const piece of speechPieces(text)) {
    let job = await call('POST', { action: 'speak', text: piece, voiceId: setup.selectedVoiceId, language: pieceLanguage(piece, String(setup.language ?? 'auto'), languages) });
    if (typeof job.id !== 'string') throw new SpokenAnswerError('voice_failed', 'The voice could not start.');
    const id = job.id, until = Date.now() + 120_000;
    while (job.status === 'working') {
      if (Date.now() > until) { await call('POST', { action: 'cancel', id }).catch(() => undefined); throw new SpokenAnswerError('voice_failed', 'The voice took too long.'); }
      await wait(700); job = await call('POST', { action: 'job', id });
    }
    if (job.status !== 'done' || typeof job.audio !== 'string') throw new SpokenAnswerError('voice_failed', 'The voice could not speak this answer.');
    wavs.push(Buffer.from(job.audio, 'base64'));
  }
  const joined = joinWavs(wavs);
  if (!joined) throw new SpokenAnswerError('voice_failed', 'The voice could not speak this answer.');
  if (joined.seconds > MAX_VOICE_SECONDS) throw new SpokenAnswerError('too_long', 'The answer is too long for one voice message (3 minutes).');
  // VOICE-LONG-01: a long answer is made smaller (16 kHz mono) so up to 3 minutes fit the size cap.
  const bytes = fitVoiceWav(joined.bytes, MAX_VOICE_BYTES);
  if (!bytes || bytes.length > MAX_VOICE_BYTES) throw new SpokenAnswerError('too_long', 'The answer is too long for one voice message (3 minutes).');
  return { bytes, seconds: joined.seconds };
}

/** The WAV as it is when it fits maxBytes, else 16 kHz 16-bit mono (same as core-ui wav-join.js fitWav); null when unreadable. */
export function fitVoiceWav(wav: Buffer, maxBytes: number): Buffer | null {
  if (wav.length <= maxBytes) return wav;
  if (wav.length < 44 || wav.toString('latin1', 0, 4) !== 'RIFF' || wav.toString('latin1', 8, 12) !== 'WAVE') return null;
  let fmt: Buffer | null = null, data: Buffer | null = null;
  for (let at = 12; at + 8 <= wav.length;) {
    const id = wav.toString('latin1', at, at + 4), size = wav.readUInt32LE(at + 4), body = at + 8;
    if (id === 'fmt ' && size >= 16) fmt = wav.subarray(body, body + 16);
    if (id === 'data') { data = wav.subarray(body, Math.min(wav.length, body + size)); break; }
    at = body + size + (size % 2);
  }
  if (!fmt || !data) return null;
  const format = fmt.readUInt16LE(0), channels = fmt.readUInt16LE(2), rate = fmt.readUInt32LE(4), bits = fmt.readUInt16LE(14);
  if ((format !== 1 && format !== 3) || !channels || !rate || ![8, 16, 24, 32, 64].includes(bits)) return null;
  const step = bits / 8, frame = step * channels, frames = Math.floor(data.length / frame);
  const sample = (i: number, c: number) => {
    const at = i * frame + c * step;
    if (format === 3) return bits === 64 ? data!.readDoubleLE(at) : data!.readFloatLE(at);
    if (bits === 8) return (data!.readUInt8(at) - 128) / 128;
    if (bits === 16) return data!.readInt16LE(at) / 32768;
    if (bits === 24) return data!.readIntLE(at, 3) / 8388608;
    return data!.readInt32LE(at) / 2147483648;
  };
  const outRate = Math.min(16000, rate), n = Math.floor(frames * outRate / rate), ratio = rate / outRate;
  const out = Buffer.alloc(44 + n * 2);
  out.write('RIFF', 0, 'latin1'); out.writeUInt32LE(36 + n * 2, 4); out.write('WAVEfmt ', 8, 'latin1'); out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22); out.writeUInt32LE(outRate, 24); out.writeUInt32LE(outRate * 2, 28); out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34);
  out.write('data', 36, 'latin1'); out.writeUInt32LE(n * 2, 40);
  for (let k = 0; k < n; k++) {
    const from = Math.floor(k * ratio), to = Math.max(from + 1, Math.min(frames, Math.floor((k + 1) * ratio)));
    let sum = 0;
    for (let i = from; i < to; i++) { let m = 0; for (let c = 0; c < channels; c++) m += sample(i, c); sum += m / channels; }
    out.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(sum / (to - from) * 32767))), 44 + k * 2);
  }
  return out;
}

/** A spoken answer (WAV) as a voice note for Telegram and WhatsApp: OGG/Opus, written in the Girru app. */
export async function voiceNote(call: Call, wav: Buffer): Promise<{ data: Buffer; type: 'audio/ogg' }> {
  if (wav.length > MAX_VOICE_BYTES) throw new SpokenAnswerError('too_long', 'The answer is too long for one voice message (3 minutes).');
  const answer = await call('POST', { action: 'encode', audio: wav.toString('base64') });
  if (answer.type !== 'audio/ogg' || typeof answer.note !== 'string' || !answer.note) throw new SpokenAnswerError('voice_failed', 'The answer could not be made into a voice note.');
  const data = Buffer.from(answer.note, 'base64');
  if (!data.length || data.length > MAX_VOICE_BYTES || data.toString('latin1', 0, 4) !== 'OggS') throw new SpokenAnswerError('voice_failed', 'The answer could not be made into a voice note.');
  return { data, type: 'audio/ogg' };
}

/** Keeps a spoken answer with its message (a finished answer of the chat that has none yet). */
export async function attachSpokenAnswer(conversationId: string, messageId: string, bytes: Buffer, seconds: number): Promise<ChatVoiceNote> {
  const m = (await listConversationMessages(conversationId)).find(x => x.id === messageId);
  if (!m || m.role !== 'assistant' || m.status !== 'complete') throw new SpokenAnswerError('no_answer', 'That is not a finished answer in this chat.');
  if ((m.parts ?? []).some((p: any) => p?.kind === 'voice')) throw new SpokenAnswerError('voice_exists', 'This answer already has a voice message.');
  const note = saveChatVoice(conversationId, bytes.toString('base64'), Math.min(seconds, MAX_VOICE_SECONDS), 'agent');
  await q.run('UPDATE chat_messages SET parts = ? WHERE id = ? AND session_id = ?', JSON.stringify([...(m.parts ?? []), { kind: 'voice', id: note.id, seconds: note.seconds, from: 'agent' }]), m.id, conversationId);
  return note;
}

/** Speaks an answer of a chat (the newest finished one when `messageId` is not given) and keeps it. */
export async function speakAnswer(call: Call, conversationId: string, messageId?: string): Promise<{ messageId: string; voice: ChatVoiceNote }> {
  const all = await listConversationMessages(conversationId);
  const m = messageId ? all.find(x => x.id === messageId) : all.filter(x => x.role === 'assistant' && x.status === 'complete').at(-1);
  if (!m || m.role !== 'assistant' || m.status !== 'complete') throw new SpokenAnswerError('no_answer', 'There is no finished answer to speak.');
  if ((m.parts ?? []).some((p: any) => p?.kind === 'voice')) throw new SpokenAnswerError('voice_exists', 'This answer already has a voice message.');
  const text = speechText(m.content ?? '');
  if (!text) throw new SpokenAnswerError('no_answer', 'This answer has nothing to say aloud.');
  const agentVoice = m.agentId ? await avatarStatus(m.agentId).then(x => x.voice, () => null) : null;
  const wav = await speak(call, text, undefined, agentVoice);
  return { messageId: m.id, voice: await attachSpokenAnswer(conversationId, m.id, wav.bytes, wav.seconds) };
}
