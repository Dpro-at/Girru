export type NoticeKind = 'info' | 'needs-you' | 'question' | 'progress' | 'rich' | 'pointer';
export type NoticePriority = 'normal' | 'high' | 'security';
export type NoticeState = 'open' | 'answered' | 'expired' | 'withdrawn';
export type CardPosition = 'top-left' | 'top-center' | 'top-right' | 'bottom-left' | 'bottom-center' | 'bottom-right';
export type NoticeAction = { id: string; label: string; style: 'primary' | 'normal' | 'danger' };
export type NoticePayload = {
  actions?: NoticeAction[];
  question?: { choices?: Array<{ id: string; label: string }>; text?: { max: number; placeholder?: string } };
  progress?: { value: number | null; label?: string };
  display?: Record<string, unknown>;
  pointTo?: string;
  open?: { place: string; id?: string };
  expiresAt?: string;
};
export type JoinMeta = { deviceId: string; kind: 'add' | 'joined' | 'added'; label: string; osFamily: string | null };
export type Notice = {
  id: string; title: string; body: string; source: string; kind: NoticeKind; priority: NoticePriority;
  state: NoticeState; type: string; isRead: boolean; groupKey: string | null; payload: NoticePayload;
  /** `account`: what happened to this computer's own place in the account. */
  meta: { join?: JoinMeta; account?: { kind: 'removed' | 'silent' | 'silent-signed-out'; label: string } } | null;
  answer: { actionId?: string; choiceId?: string; text?: string; at: string } | null;
  createdAt: string; changedAt: number;
};
export type NoticeSettings = {
  cardPosition: CardPosition; dndUntil: string | null; dndEnabled: boolean; dndStart: string; dndEnd: string;
  channelSound: boolean; mutedSources: string[]; touchIdJoin: boolean;
};
export type NoticeAnswerInput = { actionId: string } | { choiceId: string } | { text: string };
export const NOTICE_BASE: '/api/notifications';
export const NOTICE_KINDS: readonly NoticeKind[];
export const NOTICE_PRIORITIES: readonly NoticePriority[];
export const NOTICE_STATES: readonly NoticeState[];
export const CARD_POSITIONS: readonly CardPosition[];
export const NOTICE_LIST_PATH: string;
export const NOTICE_SETTINGS_PATH: string;
export const NOTICE_CARDS_PATH: string;
export const NOTICE_READ_ALL_PATH: string;
export function noticeFeedPath(after: number, wait: boolean): string;
export function noticeRoute(path: string): boolean;
export function noticeSettingsChangeOk(x: unknown): boolean;
export function allowedNotice(method: string, path: string, body?: unknown): boolean;
export function cleanNoticeRow(n: unknown): Notice | null;
export function noticeResponse(status: number, body: unknown, path: string): { notices: Notice[]; cursor: number } | { notices: Notice[]; unreadCount: number } | { settings: NoticeSettings } | { notice: Notice | null } | { done: true } | { code: string };
