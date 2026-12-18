/**
 * The one Downloads centre of this Girru (DOWNLOADS-01). Files live in Girru's data folder (D4):
 * `<data root>/downloads`, which agent file tools cannot reach (protected data folders).
 */
import { dataPath } from '../../config/data-root.js';
import { createDownloadCentre, type DownloadCentre } from './download-centre.js';
import { SHIPPED_DOWNLOADS } from './download-list.js';

let centre: DownloadCentre | null = null;

export function downloadCentre(): DownloadCentre {
  centre ??= createDownloadCentre({ folder: dataPath('downloads'), list: SHIPPED_DOWNLOADS });
  return centre;
}

/** Tests only. */
export function setDownloadCentreForTests(next: DownloadCentre | null): void {
  centre = next;
}
