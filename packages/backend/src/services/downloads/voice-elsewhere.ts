/**
 * Voice models that Settings › Voice put on this computer, outside the Downloads folder (they are shared by every
 * Girru data folder). The rules are the ones the voice services use, so both pages always say the same:
 * - Apple-chip models: the marker `<voices>/<model>.installed.json` and a snapshot in the model cache (local-voice.mjs).
 * - Listening models (Whisper): the folder listening looks in first (local-stt.ts), the file at its size.
 * - Portable models: `model-ready.json` at the pinned revision and every file at its size (portable-voice-host.cjs).
 */
import { readFile, readdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import type { DownloadItem } from './download-list.js';

const PREFIX = 'voice-';

export function voiceElsewhere(env: NodeJS.ProcessEnv = process.env) {
  const home = join(homedir(), '.genvr');
  const voices = resolve(env.DPRO_GENVR_VOICES || join(home, 'voices'));
  const models = resolve(env.DPRO_GENVR_VOICE_MODELS || join(home, 'voice-models'));
  const portable = resolve(env.DPRO_PORTABLE_VOICES || join(home, 'portable-voices'));
  const whisper = resolve(env.GIRRU_WHISPER_MODELS || join(homedir(), '.local/share/dpro/whisper'));
  const there = (path: string) => stat(path).then(() => true, () => false);

  return async (row: DownloadItem): Promise<boolean> => {
    if (row.id.startsWith('whisper-') && row.file?.kind === 'file') return stat(join(whisper, row.file.name!)).then(s => s.size === row.file!.bytes, () => false);
    if (!row.set || !row.id.startsWith(PREFIX)) return false;
    const model = row.id.slice(PREFIX.length);
    if (await there(join(voices, `${model}.installed.json`))) {
      const repo = /^\/([\w.-]+)\/([\w.-]+)\/resolve\//.exec(new URL(row.set.base).pathname);
      const snapshots = repo ? join(models, `models--${repo[1]}--${repo[2]}`, 'snapshots') : '';
      for (const revision of snapshots ? await readdir(snapshots).catch(() => []) : [])
        if ((await readdir(join(snapshots, revision)).catch(() => [])).length) return true;
    }
    const ready = await readFile(join(portable, model, 'model-ready.json'), 'utf8').then(text => JSON.parse(text) as { revision?: string }, () => null).catch(() => null);
    if (ready?.revision !== row.set.revision) return false;
    const sizes = await Promise.all(row.set.files.map(file => stat(join(portable, model, 'model', file.path)).then(s => s.size === file.bytes, () => false)));
    return sizes.every(Boolean);
  };
}
