// CHAT-BUILD-01 stage 2 (CH9): which sections the chat sidebar shows and in what order.
// Per person (saved by the backend); Reset restores Girru's order. Agents never change it.
import type { UiIconName } from './ui-icons';
import { tr, dateLocale } from './i18n';

export type ChatSection = 'scheduled' | 'running' | 'pinned' | 'projects' | 'other' | 'meetings' | 'archived';
export const CHAT_SECTIONS: readonly { id: ChatSection; name: string; note: string; icon: UiIconName }[] = [
  { id: 'scheduled', get name() { return tr('chat.sectionScheduled'); }, get note() { return tr('chat.chatsThatRunOnA'); }, icon: 'clock' },
  { id: 'running', get name() { return tr('chat.sectionRunningNow'); }, get note() { return tr('chat.chatsWhereSomeoneIsWorking'); }, icon: 'pulse' },
  { id: 'pinned', get name() { return tr('chat.sectionPinned'); }, get note() { return tr('chat.chatsYouKeepOnTop'); }, icon: 'pin' },
  { id: 'projects', get name() { return tr('chat.sectionProjects'); }, get note() { return tr('chat.eachProjectAndItsChats'); }, icon: 'folder' },
  { id: 'other', get name() { return tr('chat.sectionOtherChats'); }, get note() { return tr('chat.chatsWithoutAProject'); }, icon: 'message' },
  { id: 'meetings', get name() { return tr('chat.sectionMeetings'); }, get note() { return tr('chat.meetingsWithYourTeamBy'); }, icon: 'users' },
  { id: 'archived', get name() { return tr('chat.sectionArchived'); }, get note() { return tr('chat.oldChatsStillSearchable'); }, icon: 'archive' },
];
export type SidebarPrefs = { order: ChatSection[]; hidden: ChatSection[]; folded: string[] };
export const DEFAULT_PREFS: SidebarPrefs = { order: CHAT_SECTIONS.map(s => s.id), hidden: ['running', 'archived'], folded: [] };
const ids = new Set<string>(CHAT_SECTIONS.map(s => s.id));

/** A saved value made whole: unknown ids dropped, missing sections added at the end. */
export function readPrefs(raw: unknown): SidebarPrefs {
  let v: unknown = raw;
  if (typeof raw === 'string') { try { v = JSON.parse(raw); } catch { return DEFAULT_PREFS; } }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return DEFAULT_PREFS;
  const o = v as Record<string, unknown>;
  const isSection = (x: unknown): x is ChatSection => typeof x === 'string' && ids.has(x);
  const unique: ChatSection[] = [...new Set((Array.isArray(o.order) ? o.order as unknown[] : []).filter(isSection))];
  // Missing sections go at the end; Meetings (added 2026-12-02) goes right after Other chats.
  for (const s of DEFAULT_PREFS.order) if (!unique.includes(s)) { const at = s === 'meetings' ? unique.indexOf('other') : -1; if (at >= 0) unique.splice(at + 1, 0, s); else unique.push(s); }
  const hidden: ChatSection[] = Array.isArray(o.hidden) ? [...new Set((o.hidden as unknown[]).filter(isSection))] : DEFAULT_PREFS.hidden;
  const folded: string[] = [...new Set((Array.isArray(o.folded) ? o.folded as unknown[] : []).filter((x): x is string => typeof x === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(x)))].slice(0, 200);
  return { order: unique, hidden, folded };
}

/** Moves one section up (-1) or down (+1) in the order. */
export function moveSection(order: readonly ChatSection[], id: ChatSection, by: -1 | 1): ChatSection[] {
  const i = order.indexOf(id), j = i + by;
  if (i < 0 || j < 0 || j >= order.length) return [...order];
  const next = [...order]; [next[i], next[j]] = [next[j], next[i]];
  return next;
}

/** Short time for a sidebar row: now, 5m, 2h, Mon, Oct 12. */
export function shortTime(updatedAt: string, now: Date = new Date()): string {
  const raw = updatedAt.includes('T') ? updatedAt : `${updatedAt.replace(' ', 'T')}Z`;
  const t = new Date(raw);
  if (Number.isNaN(t.getTime())) return '';
  const ms = now.getTime() - t.getTime();
  if (ms < 60_000) return tr('conversation-list.timeNow');
  if (ms < 3_600_000) return tr('conversation-list.timeMinutes', { n: Math.floor(ms / 60_000) });
  if (ms < 86_400_000) return tr('conversation-list.timeHours', { n: Math.floor(ms / 3_600_000) });
  const locale = dateLocale() ?? 'en';
  if (ms < 6 * 86_400_000) return t.toLocaleDateString(locale, { weekday: 'short' });
  return t.toLocaleDateString(locale, { month: 'short', day: 'numeric' });
}
