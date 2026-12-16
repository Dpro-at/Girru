/**
 * Voice messages in a chat (CHAT-VOICE-01, boards CV1–CV3, Mohamed 2026-12-05): the owner's recording
 * and the agent's spoken answer are kept with the conversation in Girru's own data folder, next to its
 * text. At most 6 MB and 3 minutes each; WebM, Ogg, MP4 or WAV only (checked by their first bytes,
 * never by a name). They are removed with the chat. Nothing here reads a path given by a caller.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { dataPath } from '../config/data-root.js';
import { runTool, sttSetup } from './local-stt.js';

export const MAX_VOICE_BYTES = 6 * 1024 * 1024;
export const MAX_VOICE_SECONDS = 180;
export type VoiceType = 'audio/webm' | 'audio/ogg' | 'audio/mp4' | 'audio/wav';
export type VoiceFrom = 'owner' | 'agent';
export type ChatVoiceNote = { id: string; type: VoiceType; size: number; seconds: number; from: VoiceFrom };
export class ChatVoiceError extends Error {}

const ID = /^[a-f0-9]{32}$/;
const CHAT = /^[A-Za-z0-9][A-Za-z0-9_.:-]{7,127}$/;
const EXT: Record<VoiceType, string> = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/wav': 'wav' };

/** The audio type from its first bytes, or null. */
export function sniffVoice(b: Buffer): VoiceType | null {
  if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'audio/webm';
  if (b.length >= 4 && b.subarray(0, 4).toString('latin1') === 'OggS') return 'audio/ogg';
  if (b.length >= 12 && b.subarray(4, 8).toString('latin1') === 'ftyp') return 'audio/mp4';
  if (b.length >= 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WAVE') return 'audio/wav';
  return null;
}

const inside = (...parts: string[]) => {
  const base = path.resolve(dataPath('chat-voice'));
  const full = path.resolve(base, ...parts);
  if (!full.startsWith(base + path.sep)) throw new ChatVoiceError('bad path');
  return full;
};
const folder = (conversationId: string) => {
  if (!CHAT.test(conversationId)) throw new ChatVoiceError('bad chat');
  return inside(conversationId);
};
const fileOf = (conversationId: string, name: string) => inside(path.basename(folder(conversationId)), path.basename(name));

/** Saves one voice message of a chat (the caller checked the chat is the owner's). */
export function saveChatVoice(conversationId: string, base64: unknown, seconds: unknown, from: VoiceFrom): ChatVoiceNote {
  if (typeof base64 !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64) || base64.length > Math.ceil(MAX_VOICE_BYTES / 3) * 4) throw new ChatVoiceError('A voice message can be up to 6 MB.');
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0 || seconds > MAX_VOICE_SECONDS) throw new ChatVoiceError('A voice message can be up to 3 minutes.');
  const bytes = Buffer.from(base64, 'base64');
  if (!bytes.length || bytes.length > MAX_VOICE_BYTES) throw new ChatVoiceError('A voice message can be up to 6 MB.');
  const type = sniffVoice(bytes);
  if (!type) throw new ChatVoiceError('Only WebM, Ogg, MP4 and WAV recordings can be sent.');
  const id = randomUUID().replace(/-/g, '');
  const dir = folder(conversationId);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const note: ChatVoiceNote = { id, type, size: bytes.length, seconds: Math.round(seconds * 10) / 10, from };
  writeFileSync(fileOf(conversationId, `${id}.${EXT[type]}`), bytes, { mode: 0o600, flag: 'wx' });
  writeFileSync(fileOf(conversationId, `${id}.json`), JSON.stringify({ type, size: bytes.length, seconds: note.seconds, from }), { mode: 0o600, flag: 'wx' });
  return note;
}

/** One saved voice message of a chat with its bytes, or null. */
export function readChatVoice(conversationId: string, id: unknown): (ChatVoiceNote & { bytes: Buffer }) | null {
  if (typeof id !== 'string' || !ID.test(id)) return null;
  try {
    const meta = JSON.parse(readFileSync(fileOf(conversationId, `${id}.json`), 'utf8')) as { type: VoiceType; seconds: number; from: VoiceFrom };
    if (!EXT[meta.type] || (meta.from !== 'owner' && meta.from !== 'agent')) return null;
    const bytes = readFileSync(fileOf(conversationId, `${id}.${EXT[meta.type]}`));
    if (sniffVoice(bytes) !== meta.type) return null;
    return { id, type: meta.type, size: bytes.length, seconds: Number(meta.seconds) || 0, from: meta.from, bytes };
  } catch { return null; }
}

/** Removes every voice message of a chat (when the chat is deleted). */
export function deleteChatVoices(conversationId: string) {
  try { const dir = folder(conversationId); if (existsSync(dir)) rmSync(dir, { recursive: true, force: true }); } catch { /* nothing to remove */ }
}

/**
 * The owner's recording as plain AAC in a non-fragmented MP4, which every player plays (P57 follow-up,
 * 2026-12-16): the iPhone records fragmented MP4 and Chromium WebM, and the iPhone's player can play
 * neither from the chat. Made once with ffmpeg on this computer and kept beside the original; without
 * ffmpeg the original is served as before.
 */
export async function playableChatVoice(conversationId: string, v: ChatVoiceNote & { bytes: Buffer }): Promise<{ type: VoiceType; bytes: Buffer }> {
  if (v.from !== 'owner' || v.type === 'audio/wav') return v;
  const out = fileOf(conversationId, `${v.id}.play.m4a`);
  try { const kept = readFileSync(out); if (sniffVoice(kept) === 'audio/mp4') return { type: 'audio/mp4', bytes: kept }; } catch { /* not made yet */ }
  const { ffmpeg, afconvert } = sttSetup();
  if (!ffmpeg && !(afconvert && v.type === 'audio/mp4')) return v;
  const tmp = fileOf(conversationId, `${v.id}.play.tmp.m4a`), src = fileOf(conversationId, `${v.id}.${EXT[v.type]}`);
  try {
    let made = false;
    if (ffmpeg) {
      try { await runTool(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', src, '-vn', '-ac', '1', '-c:a', 'aac', '-b:a', '64k', '-movflags', '+faststart', '-f', 'mp4', tmp], 60_000); made = true; }
      catch { /* a broken ffmpeg falls back to macOS's afconvert for the phone's MP4 */ }
    }
    // afconvert writes a plain (non-fragmented) M4A the iPhone's player plays.
    if (!made && afconvert && v.type === 'audio/mp4') await runTool(afconvert, ['-f', 'm4af', '-d', 'aac', '-b', '64000', '-c', '1', src, tmp], 60_000);
    const bytes = readFileSync(tmp);
    if (sniffVoice(bytes) !== 'audio/mp4') throw new Error('not mp4');
    renameSync(tmp, out);
    return { type: 'audio/mp4', bytes };
  } catch { try { rmSync(tmp, { force: true }); } catch { /* nothing */ } return v; }
}
