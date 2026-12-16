/**
 * VOICE-STATUS-01: what the agent may know about its own voice, read from the files the voice service keeps on this
 * computer (no token, nothing sent anywhere): the engine and voice the owner chose, which engines are installed and
 * which are missing. A model counts as installed only when its files are on disk, not just its marker (see
 * core-ui/scripts/voice-engine/local-voice.mjs and portable-voice-host.cjs, which use the same folders).
 */
import { readFile, readdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

export type VoiceEngine = Readonly<{ id: string; name: string; languages: readonly string[]; downloadBytes?: number; platforms: readonly string[] }>;

/** The large Apple Silicon models (local-voice.mjs VOICE_MODELS). */
export const LARGE_ENGINES: readonly (VoiceEngine & { repo: string })[] = [
  { id: 'chatterbox-multilingual-v3', name: 'Multilingual Voice', repo: 'mlx-community/chatterbox-multilingual-v3', downloadBytes: 3208000000, platforms: ['darwin-arm64'],
    languages: ['ar', 'da', 'de', 'el', 'en', 'es', 'fi', 'fr', 'he', 'hi', 'it', 'ja', 'ko', 'ms', 'nl', 'no', 'pl', 'pt', 'ru', 'sv', 'sw', 'tr', 'zh'] },
  { id: 'voice-design-4bit', name: 'Voice Designer', repo: 'mlx-community/Qwen3-TTS-12Hz-1.7B-VoiceDesign-4bit', downloadBytes: 2313000000, platforms: ['darwin-arm64'],
    languages: ['en', 'zh', 'ja', 'ko', 'de', 'fr', 'ru', 'pt', 'es', 'it'] },
];

/** The portable engines (core-ui/scripts/portable-voice-models.json; a test keeps both lists equal). */
export const PORTABLE_ENGINES: readonly VoiceEngine[] = [
  { id: 'chatterbox-torch', name: 'Chatterbox Multilingual v2 · CPU / GPU', platforms: ['darwin-arm64', 'win32-x64', 'linux-x64'],
    languages: ['ar', 'da', 'de', 'el', 'en', 'es', 'fi', 'fr', 'he', 'hi', 'it', 'ja', 'ko', 'ms', 'nl', 'no', 'pl', 'pt', 'ru', 'sv', 'sw', 'tr', 'zh'] },
  { id: 'supertonic-3', name: 'Supertonic 3 · Compact multilingual', platforms: ['darwin-arm64', 'darwin-x64', 'win32-x64', 'linux-x64'],
    languages: ['ar', 'bg', 'hr', 'cs', 'da', 'nl', 'en', 'et', 'fi', 'fr', 'de', 'el', 'hi', 'hu', 'id', 'it', 'ja', 'ko', 'lv', 'lt', 'pl', 'pt', 'ro', 'ru', 'sk', 'sl', 'es', 'sv', 'tr', 'uk', 'vi'] },
  { id: 'kitten-nano', name: 'KittenTTS Nano · English', platforms: ['darwin-arm64', 'darwin-x64', 'win32-x64', 'linux-x64'], languages: ['en'] },
  { id: 'piper-voices', name: 'Piper · Arabic and English', platforms: ['darwin-arm64', 'darwin-x64', 'win32-x64', 'linux-x64'], languages: ['ar', 'en'] },
];

export type EngineState = Readonly<{ id: string; name: string; languages: readonly string[]; installed: boolean; runsHere: boolean; downloadBytes?: number }>;
export type VoiceStatus = Readonly<{
  ready: boolean;
  /** Why the voice cannot speak now (absent when ready). */
  problem?: 'no_engine' | 'no_voice' | 'engine_missing' | 'engine_unsupported';
  engine: EngineState | null;
  voice: Readonly<{ id: string; name: string; language?: string }> | null;
  engines: readonly EngineState[];
  /** The owner's saved voices (library), for voice_setup's voice offer. */
  voices: readonly Readonly<{ id: string; name: string; language?: string; engine: string }>[];
  /** VOICE-DIALECTS-01: Arabic dialects installed here (Multilingual only) and the one in use ('' = the engine's own). */
  dialects: readonly Readonly<{ id: string; name: string }>[];
  dialect: string;
}>;

/** The dialects a voice can speak (same list as core-ui scripts/voice-dialects.cjs). */
export const VOICE_DIALECTS: readonly Readonly<{ id: string; name: string }>[] = [
  { id: 'ar', name: 'Standard Arabic' }, { id: 'ar-iq', name: 'Iraqi Arabic' }, { id: 'ar-sa', name: 'Saudi Arabic' }, { id: 'ar-kw', name: 'Kuwaiti Arabic' },
  { id: 'ar-ae', name: 'Emirati Arabic' }, { id: 'ar-qa', name: 'Qatari Arabic' }, { id: 'ar-om', name: 'Omani Arabic' },
];

export type VoicePaths = Readonly<{ voices: string; models: string; portable: string; platform: string }>;

export function voicePaths(env: NodeJS.ProcessEnv = process.env): VoicePaths {
  return {
    voices: resolve(env.DPRO_GENVR_VOICES || join(homedir(), '.genvr/voices')),
    models: resolve(env.DPRO_GENVR_VOICE_MODELS || join(homedir(), '.genvr/voice-models')),
    portable: resolve(env.DPRO_PORTABLE_VOICES || join(homedir(), '.genvr/portable-voices')),
    platform: process.platform + '-' + process.arch,
  };
}

const exists = (p: string) => stat(p).then(() => true, () => false);
const json = async (p: string): Promise<unknown> => { try { return JSON.parse(await readFile(p, 'utf8')); } catch { return null; } };
const record = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {});

async function largeInstalled(paths: VoicePaths, engine: typeof LARGE_ENGINES[number]): Promise<boolean> {
  if (!(await exists(join(paths.voices, engine.id + '.installed.json')))) return false;
  const snapshots = join(paths.models, 'models--' + engine.repo.replace('/', '--'), 'snapshots');
  for (const revision of await readdir(snapshots).catch(() => [] as string[]))
    if ((await readdir(join(snapshots, revision)).catch(() => [] as string[])).length) return true;
  return false;
}

async function portableInstalled(paths: VoicePaths, engine: VoiceEngine): Promise<boolean> {
  const root = join(paths.portable, engine.id);
  const python = join(root, 'runtime', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  return (await exists(join(root, 'model-ready.json'))) && (await exists(join(root, 'runtime-ready.json'))) && exists(python);
}

export async function readVoiceStatus(ownerId: string, paths: VoicePaths = voicePaths()): Promise<VoiceStatus> {
  const engines: EngineState[] = [
    ...await Promise.all(LARGE_ENGINES.map(async (e) => ({ id: e.id, name: e.name, languages: e.languages, downloadBytes: e.downloadBytes, runsHere: e.platforms.includes(paths.platform), installed: await largeInstalled(paths, e) }))),
    ...await Promise.all(PORTABLE_ENGINES.map(async (e) => ({ id: e.id, name: e.name, languages: e.languages, runsHere: e.platforms.includes(paths.platform), installed: await portableInstalled(paths, e) }))),
  ];
  const mine = record(record(await json(join(paths.voices, 'girru-settings.json')))[ownerId]);
  const engineId = typeof mine.engineId === 'string' ? mine.engineId : '';
  const voiceId = typeof mine.voiceId === 'string' ? mine.voiceId : '';
  const engine = engines.find((e) => e.id === engineId) ?? null;
  const library = record(await json(join(paths.voices, 'library.json')));
  const saved = (Array.isArray(library.voices) ? library.voices : []).map(record).find((v) => v.id === voiceId);
  const names = record(mine.names);
  const voice = voiceId ? { id: voiceId, name: String(names[voiceId] ?? saved?.name ?? voiceId), ...(typeof saved?.language === 'string' ? { language: saved.language } : {}) } : null;
  const problem = !engine ? 'no_engine' : !engine.runsHere ? 'engine_unsupported' : !engine.installed ? 'engine_missing' : !voice ? 'no_voice' : undefined;
  const forgotten = record(mine.forgotten);
  const voices = (Array.isArray(library.voices) ? library.voices : []).map(record)
    .filter((v) => typeof v.id === 'string' && typeof v.model === 'string' && !(String(v.id) in forgotten)).slice(0, 30)
    .map((v) => ({ id: String(v.id), name: String(names[String(v.id)] ?? v.name ?? v.id).slice(0, 80), engine: String(v.model), ...(typeof v.language === 'string' ? { language: v.language } : {}) }));
  const dialects = [];
  for (const d of VOICE_DIALECTS) if (await stat(join(paths.voices, 'dialects', d.id + '.safetensors')).then((s) => s.isFile() && s.size > 0, () => false)) dialects.push(d);
  const dialect = typeof mine.dialect === 'string' && dialects.some((d) => d.id === mine.dialect) ? mine.dialect : '';
  return { ready: !problem, ...(problem ? { problem } : {}), engine, voice, engines, voices, dialects, dialect };
}

/** Plain words for the agent (and through it, the owner). */
export function describeVoiceStatus(s: VoiceStatus): string {
  const gb = (n?: number) => (n ? ` (about ${(n / 1e9).toFixed(1)} GB to download)` : '');
  const usable = s.engines.filter((e) => e.installed && e.runsHere).map((e) => `${e.name} [${e.languages.includes('ar') ? 'speaks Arabic' : e.languages.join(', ')}]`);
  const missing = s.engines.filter((e) => !e.installed && e.runsHere).map((e) => e.name + gb(e.downloadBytes));
  const lines = [
    s.ready ? `Your voice is ready: ${s.voice?.name} on ${s.engine?.name}.`
      : s.problem === 'no_engine' ? 'No voice engine is chosen yet for the owner.'
      : s.problem === 'engine_unsupported' ? `The chosen engine ${s.engine?.name} does not run on this computer.`
      : s.problem === 'engine_missing' ? `Your voice cannot speak now: the chosen engine ${s.engine?.name} is not downloaded on this computer${gb(s.engine?.downloadBytes)}.`
      : 'An engine is chosen but no voice is picked yet.',
    `Installed and usable here: ${usable.length ? usable.join('; ') : 'none'}.`,
    `Not downloaded: ${missing.length ? missing.join('; ') : 'none'}.`,
    `Engine ids: ${s.engines.filter((e) => e.runsHere).map((e) => e.id).join(', ')}.`,
    `Arabic dialect: ${s.dialect ? (s.dialects.find((d) => d.id === s.dialect)?.name ?? s.dialect) : "the engine's own"}${s.dialects.length ? `; installed dialects (Multilingual Voice only): ${s.dialects.map((d) => `${d.name} [${d.id}]`).join('; ')}` : ''}.`,
    `Saved voices: ${s.voices.length ? s.voices.map((v) => `${v.name} [${v.id}${v.language ? ', ' + v.language : ''}, ${v.engine}]`).join('; ') : 'none'}.`,
  ];
  if (!s.ready) lines.push('To fix it, call voice_setup (download or use an engine, or use a saved voice): it shows the owner a card in this chat and the owner presses it. Never claim you are speaking when the voice is not ready.');
  return lines.join('\n');
}
