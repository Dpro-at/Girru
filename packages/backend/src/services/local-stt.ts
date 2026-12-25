/**
 * Local speech-to-text for the chat microphone (CHAT-PRO-02 C): ffmpeg turns
 * the recorded clip into 16 kHz mono WAV, whisper.cpp (`whisper-cli`) turns
 * that into text. Nothing leaves this computer. One clip at a time.
 *
 * Paths: DPRO_WHISPER_CLI / DPRO_FFMPEG (else found on PATH or in Homebrew),
 * DPRO_WHISPER_MODEL (else ~/.local/share/dpro/whisper/ggml-large-v3-turbo-q5_0.bin).
 */
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { dataPath } from '../config/data-root.js';

export const MAX_AUDIO_BYTES = 6 * 1024 * 1024;
// VOICE-LANG-01: every language Girru speaks (Whisper understands all of them).
export const STT_LANGUAGES = ['auto', 'ar', 'bg', 'cs', 'da', 'de', 'el', 'en', 'es', 'et', 'fi', 'fr', 'he', 'hi', 'hr', 'hu', 'id', 'it', 'ja', 'ko', 'lt', 'lv', 'ms', 'nl', 'no', 'pl', 'pt', 'ro', 'ru', 'sk', 'sl', 'sv', 'sw', 'tr', 'uk', 'vi', 'zh'] as const;
export type SttLanguage = (typeof STT_LANGUAGES)[number];
export class SttError extends Error { constructor(readonly code: 'unavailable' | 'invalid' | 'busy' | 'failed', message: string) { super(message); } }

const SEARCH = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin'];
function find(envName: string, names: string[]): string | null {
  const own = process.env[envName];
  if (own) return path.isAbsolute(own) && existsSync(own) ? own : null;
  const dirs = [...(process.env.PATH ?? '').split(path.delimiter), ...SEARCH];
  for (const dir of dirs) for (const n of names) { const p = path.join(dir, n); if (dir && existsSync(p)) return p; }
  return null;
}
/** macOS's own audio converter (always installed); reads MP4/M4A/AAC and WAV, not WebM or Ogg. */
export const AFCONVERT = '/usr/bin/afconvert';
/** The kinds afconvert can read. */
export const AFCONVERT_KINDS = new Set(['mp4', 'wav']);
/** The Whisper models in order of preference (the first one found is used). */
export const WHISPER_MODELS = ['ggml-large-v3-q5_0.bin', 'ggml-large-v3-turbo-q5_0.bin'] as const;
export function sttSetup() {
  // STT-QUALITY-01 (Mohamed 2026-12-16): the full large-v3 understands dialects better than turbo; used once downloaded.
  const dir = process.env.GIRRU_WHISPER_MODELS || path.join(os.homedir(), '.local/share/dpro/whisper');
  // DOWNLOADS-01: App Store › Downloads keeps them in <data>/downloads/whisper-large{,-fast}/files.
  const fromDownloads = (name: string) => dataPath('downloads', name === WHISPER_MODELS[0] ? 'whisper-large' : 'whisper-large-fast', 'files', name);
  const model = process.env.DPRO_WHISPER_MODEL || WHISPER_MODELS.flatMap(name => [path.join(dir, name), fromDownloads(name)]).find(file => existsSync(file)) || path.join(dir, WHISPER_MODELS[WHISPER_MODELS.length - 1]);
  const whisper = find('DPRO_WHISPER_CLI', ['whisper-cli', 'whisper-cpp']);
  const ffmpeg = find('DPRO_FFMPEG', ['ffmpeg']);
  // A Mac converts the phone's recordings (MP4/AAC) and WAV with its own afconvert when ffmpeg is missing or broken.
  const afconvert = process.platform === 'darwin' && existsSync(AFCONVERT) ? AFCONVERT : null;
  const missing = [!whisper && 'whisper-cli', !ffmpeg && !afconvert && 'ffmpeg', !existsSync(model) && 'the whisper model'].filter(Boolean) as string[];
  return { whisper, ffmpeg, afconvert, model, available: missing.length === 0, missing };
}

/** Runs a tool; `input` (the recording) goes to its stdin, so the upload itself is never written to disk. */
export const runTool = (file: string, args: string[], timeout: number, input?: Buffer) => run(file, args, timeout, input);
const run = (file: string, args: string[], timeout: number, input?: Buffer) => new Promise<string>((resolve, reject) => {
  const child = execFile(file, args, { timeout, windowsHide: true, maxBuffer: 4 * 1024 * 1024, env: { PATH: [...SEARCH, process.env.PATH ?? ''].join(':'), HOME: os.homedir(), LC_ALL: 'C' } },
    (err, out) => (err ? reject(err) : resolve(String(out))));
  child.stdin?.on('error', () => {}); // the tool may stop reading early; its exit code decides
  child.stdin?.end(input);
});

/** Audio container sniffing: WebM/Matroska, Ogg, MP4/M4A, WAV, MP3. */
export function audioKind(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  if (buf.readUInt32BE(0) === 0x1a45dfa3) return 'webm';
  if (buf.toString('ascii', 0, 4) === 'OggS') return 'ogg';
  if (buf.toString('ascii', 4, 8) === 'ftyp') return 'mp4';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WAVE') return 'wav';
  if (buf.toString('ascii', 0, 3) === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)) return 'mp3';
  return null;
}

/** ffmpeg's demuxer for each sniffed container (stdin has no file name to guess from). */
const FFMPEG_FORMAT: Record<string, string> = { webm: 'matroska', ogg: 'ogg', mp4: 'mp4', wav: 'wav', mp3: 'mp3' };

let busy = false;
/** Text of one recorded clip. */
/**
 * The owner's own writing names the language of a short recording: Whisper's own guess on a
 * few seconds of a dialect is often wrong (3 s of Iraqi Arabic came back as English). Only
 * scripts that name one language count; Latin text leaves the guess to Whisper.
 */
const SCRIPT_LANGUAGE: [RegExp, SttLanguage][] = [[/[\u0600-\u06FF]/g, 'ar' as SttLanguage], [/[\u0590-\u05FF]/g, 'he' as SttLanguage], [/[\u0370-\u03FF]/g, 'el' as SttLanguage], [/[\uAC00-\uD7AF]/g, 'ko' as SttLanguage], [/[\u3040-\u30FF]/g, 'ja' as SttLanguage]];
export function languageFromWriting(texts: string[]): SttLanguage {
  // STT-LANG-02 (Mohamed 2026-12-16): one vote per message, so one long pasted English text no longer turns an
  // Arabic writer's recordings into Whisper's guess (which wrote Iraqi Arabic as Icelandic).
  const votes = new Map<string, number>();
  for (const text of texts) {
    const letters = (text.match(/\p{L}/gu) ?? []).length;
    if (letters < 2) continue;
    const found = SCRIPT_LANGUAGE.find(([re]) => (text.match(re) ?? []).length / letters >= 0.5);
    const key = found && (STT_LANGUAGES as readonly string[]).includes(found[1]) ? found[1] : 'latin';
    votes.set(key, (votes.get(key) ?? 0) + 1);
  }
  const best = [...votes].filter(([k]) => k !== 'latin').sort((a, b) => b[1] - a[1])[0];
  return best && best[1] > (votes.get('latin') ?? 0) ? best[0] as SttLanguage : 'auto';
}

export async function transcribe(audio: Buffer, language: SttLanguage = 'auto'): Promise<{ text: string; ms: number }> {
  const setup = sttSetup();
  if (!setup.available) throw new SttError('unavailable', `Speech-to-text is not set up on this computer (missing ${setup.missing.join(', ')})`);
  if (!audio.length || audio.length > MAX_AUDIO_BYTES) throw new SttError('invalid', 'The recording is empty or too long');
  const kind = audioKind(audio);
  if (!kind) throw new SttError('invalid', 'Not a supported audio recording');
  if (!(STT_LANGUAGES as readonly string[]).includes(language)) throw new SttError('invalid', 'Unknown language');
  if (busy) throw new SttError('busy', 'Another recording is being transcribed');
  busy = true;
  const started = Date.now();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dpro-stt-'));
  try {
    const wav = path.join(dir, 'clip.wav'), out = path.join(dir, 'clip');
    // The checked recording streams into ffmpeg; only ffmpeg's own converted output lands in the private folder.
    let converted = false;
    if (setup.ffmpeg) {
      try { await run(setup.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', FFMPEG_FORMAT[kind], '-i', 'pipe:0', '-t', '300', '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wav], 60_000, audio); converted = true; }
      catch { /* a broken ffmpeg (e.g. after a Homebrew update) falls back to afconvert below */ }
    }
    if (!converted) {
      if (!setup.afconvert || !AFCONVERT_KINDS.has(kind)) throw new SttError('failed', 'The recording could not be converted');
      // afconvert reads files only: the recording sits in this private folder until the finally below removes it.
      const input = path.join(dir, kind === 'wav' ? 'in.wav' : 'in.m4a');
      await fs.writeFile(input, audio, { mode: 0o600 });
      await run(setup.afconvert, ['-f', 'WAVE', '-d', 'LEI16@16000', '-c', '1', input, wav], 60_000);
    }
    const threads = String(Math.max(2, Math.min(8, os.cpus().length - 2)));
    await run(setup.whisper!, ['-m', setup.model, '-f', wav, '-l', language, '-t', threads, '-bs', '5', '-nt', '-np', '-otxt', '-of', out], 180_000);
    const text = (await fs.readFile(`${out}.txt`, 'utf8')).replace(/\s*\n\s*/g, ' ').replace(/\[(BLANK_AUDIO|Music|music|MUSIC)\]/g, '').trim();
    return { text, ms: Date.now() - started };
  } catch (err) {
    if (err instanceof SttError) throw err;
    throw new SttError('failed', 'The recording could not be transcribed');
  } finally {
    busy = false;
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
