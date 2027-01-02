import type { LocalSource } from './local-import-contract.js';
export type LinkTask = { boardId: string; cardId: string; no: string | null; title: string; /** The name of its column. */ state: string; projectId: string | null; projectName: string | null; /** Finished or archived. */ closed: boolean };
/** `rev` names this exact link; a change is taken only while it is still the one that was shown. */
export type SessionLink = { rev: string | null; task: LinkTask | null };
/** found: its history is on this computer; missing: it is not, others of that app are; unknown: that app cannot be read; elsewhere: linked on another computer. */
export type LinkedSession = { id: string; source: LocalSource; title: string; state: 'found' | 'missing' | 'unknown' | 'elsewhere'; updatedAt: string | null; rev: string };
export const LINK_TASKS_PATH: string;
export function sessionLinkPath(id: string): string;
export function cardSessionsPath(boardId: string, cardId: string): string;
export function cardUnlinkPath(boardId: string, cardId: string): string;
export function sessionLinksRoute(path: string): boolean;
export function allowedSessionLinks(method: string, path: string, body?: unknown): boolean;
export function sessionLinksResponse(path: string, status: number, body: unknown): unknown;
