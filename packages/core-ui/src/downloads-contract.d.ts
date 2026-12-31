export type DownloadGroup = 'girru' | 'phones' | 'characters' | 'models' | 'pictures';
export type DownloadState = 'added' | 'downloading' | 'waiting' | 'paused' | 'failed' | 'available' | 'checking' | 'not-here';
export type DownloadRow = {
  id: string; name: string; publisher: string; summary: string; group: DownloadGroup; required: boolean; usedBy: string[];
  licence: { words: string; terms: string | null; accept: boolean };
  platforms?: string[]; needed?: number | null;
  size: number | null; state: DownloadState; received: number; reason: 'not-expected' | 'not-published' | 'needs-runner' | 'needs-install' | 'other' | null;
  /** Another part of Girru downloads it: no Pause, Stop or Forget here. */
  managed: boolean; addedAt: string | null;
  accepted: { at: string | null } | null;
  suggested: { by: string; why: string; at: string | null } | null;
};
export type DownloadDevice = { platform: string; arch: string; cpu: string; ram: number; free: number | null };
export type DownloadsReply = { items: DownloadRow[]; device?: DownloadDevice };
export type DownloadActionReply = { id: string; state?: DownloadState; kept?: string };
export const DOWNLOADS_PATH: '/api/downloads';
export const DOWNLOADS_RESTORE_PATH: '/api/downloads/restore';
export const DOWNLOAD_GROUPS: readonly DownloadGroup[];
export const DOWNLOAD_STATES: readonly DownloadState[];
export function downloadActionPath(id: string, action: 'add' | 'pause' | 'stop' | 'forget' | 'dismiss'): string;
export function downloadsRoute(path: string): boolean;
export function allowedDownloads(method: string, path: string, body?: unknown): boolean;
export function downloadRow(x: unknown): DownloadRow;
export function downloadsResponse(path: string, status: number, body: unknown): DownloadsReply | DownloadActionReply | { code: string };
