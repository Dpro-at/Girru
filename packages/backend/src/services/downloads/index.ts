/**
 * The one Downloads centre of this Girru (DOWNLOADS-01). Files live in Girru's data folder (D4):
 * `<data root>/downloads`, which agent file tools cannot reach (protected data folders).
 */
import { dataPath } from '../../config/data-root.js';
import { ensureMemoryHelper, memoryHelperStatus, memoryModelHere } from '../../memory/helper.js';
import { avatarSetDownloads } from './avatar-set-downloads.js';
import { createDownloadCentre, type DownloadCentre, type DownloadHandler } from './download-centre.js';
import { SHIPPED_DOWNLOADS } from './download-list.js';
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
    if (['checking', 'starting_runtime', 'downloading', 'verifying'].includes(s.phase)) return { state: 'downloading', received: s.completedBytes, size: s.sizeBytes };
    if (s.phase === 'fallback' && (s.reason === 'runtime_missing' || s.reason === 'runtime_not_running')) return { state: 'failed', reason: 'needs-runner', size: s.sizeBytes };
    if (s.phase === 'fallback' && s.reason === 'download_failed') return { state: 'failed', reason: s.error ?? 'failed', received: s.completedBytes, size: s.sizeBytes };
    return { state: 'available', size: s.sizeBytes };
  },
  async start() { void ensureMemoryHelper().catch(() => undefined); },
};

export function downloadCentre(): DownloadCentre {
  if (!centre) {
    const list = [...SHIPPED_DOWNLOADS], handlers: Record<string, DownloadHandler> = { 'memory-helper': memoryHelper };
    centre = createDownloadCentre({ folder: dataPath('downloads'), list, handlers, elsewhere: voiceElsewhere(), refresh: avatarSetDownloads(list, handlers) });
  }
  return centre;
}

/** Tests only. */
export function setDownloadCentreForTests(next: DownloadCentre | null): void {
  centre = next;
}
