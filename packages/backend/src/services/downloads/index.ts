/**
 * The one Downloads centre of this Girru (DOWNLOADS-01). Files live in Girru's data folder (D4):
 * `<data root>/downloads`, which agent file tools cannot reach (protected data folders).
 */
import { dataPath } from '../../config/data-root.js';
import { ensureMemoryHelper, memoryHelperStatus, memoryModelHere } from '../../memory/helper.js';
import { avatarSetDownloads } from './avatar-set-downloads.js';
import { installRuntime, runtimeInstallable, runtimeInstallStatus } from '../../memory/runtime-install.js';
import { createDownloadCentre, DownloadError, type DownloadCentre, type DownloadHandler } from './download-centre.js';
import { SHIPPED_DOWNLOADS } from './download-list.js';
import { wallpaperDownloads } from '../ready-wallpapers.js';
import { voiceElsewhere } from './voice-elsewhere.js';

let centre: DownloadCentre | null = null;

/** The memory helper model: its own code pulls it through Ollama and checks it (memory/helper.ts). */
export const memoryHelper: DownloadHandler = {
  async status() {
    const s = memoryHelperStatus();
    // What the runtime really has counts, not only what the last check wrote down.
    const here = await memoryModelHere();
    if (here || (here === null && (s.phase === 'ready' || s.phase === 'reembedding'))) return { state: 'added', size: s.sizeBytes };
    if (!s.enabled) return { state: 'available', size: s.sizeBytes, reason: 'off' };
    // The owner pressed Download here without Ollama: first the program, then its own job gets the model.
    const install = runtimeInstallStatus();
    if (['downloading', 'verifying', 'installing'].includes(install.phase)) return { state: 'downloading', received: install.completedBytes, size: install.sizeBytes };
    if (['checking', 'starting_runtime', 'downloading', 'verifying'].includes(s.phase)) return { state: 'downloading', received: s.completedBytes, size: s.sizeBytes };
    // Just installed: the helper's own check follows at once and takes the model.
    if (s.phase === 'fallback' && s.reason === 'runtime_missing' && install.phase === 'done') return { state: 'downloading', size: s.sizeBytes };
    if (s.phase === 'fallback' && s.reason === 'runtime_missing' && install.phase === 'failed') return { state: 'failed', reason: 'failed', size: s.sizeBytes };
    if (s.phase === 'fallback' && s.reason === 'runtime_missing' && runtimeInstallable()) return { state: 'failed', reason: 'needs-install', size: s.sizeBytes };
    if (s.phase === 'fallback' && (s.reason === 'runtime_missing' || s.reason === 'runtime_not_running')) return { state: 'failed', reason: 'needs-runner', size: s.sizeBytes };
    if (s.phase === 'fallback' && s.reason === 'download_failed') return { state: 'failed', reason: s.error ?? 'failed', received: s.completedBytes, size: s.sizeBytes };
    return { state: 'available', size: s.sizeBytes };
  },
  /** Owner only (POST /api/downloads/:id/add); agents cannot reach it, so the Ollama install keeps its owner's click. */
  async start() {
    void ensureMemoryHelper().then((s) => { if (s.reason === 'runtime_missing' && runtimeInstallable()) installRuntime(); }).catch(() => undefined);
  },
};

export function downloadCentre(): DownloadCentre {
  if (!centre) {
    const list = [...SHIPPED_DOWNLOADS], handlers: Record<string, DownloadHandler> = { 'memory-helper': memoryHelper };
    const sets = avatarSetDownloads(list, handlers), rooms = wallpaperDownloads(list);
    centre = createDownloadCentre({ folder: dataPath('downloads'), list, handlers, elsewhere: voiceElsewhere(), refresh: async starting => { await Promise.all([sets(), rooms(starting).catch(err => { if (err instanceof DownloadError) throw err; })]); } });
  }
  return centre;
}

/** Tests only. */
export function setDownloadCentreForTests(next: DownloadCentre | null): void {
  centre = next;
}
