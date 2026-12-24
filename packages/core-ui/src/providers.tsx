/** One place for a provider's mark and words; every screen asks here (ids and names: provider-list.js). */
import { CompanyMark } from './company-marks';
import type { ReactElement } from 'react';
import type { CodingApp } from './AppsAddons';
import { ClaudeCodeIcon, CodexIcon, GeminiIcon, LmStudioIcon, OllamaIcon } from './brand-icons';
import { codingApps, type CodingAppEntry, type CodingAppId } from './provider-list.js';
import { UiIcon } from './ui-icons';
import { tr } from './i18n';

type Mark = (p: { size?: number; title?: string }) => ReactElement;
type AppWords = Readonly<{ Icon: Mark; plugins: CodingApp | null; settingsName: string; chatName: string; description: string; signIn: string }>;
const WORDS: Record<CodingAppId, AppWords> = {
  'subscription:claude': { Icon: ClaudeCodeIcon, plugins: 'claude-code', settingsName: 'Claude Code', get chatName() { return tr('chat-view.claudeCode'); }, get description() { return tr('reply.useYourExistingClaudeAccount'); }, get signIn() { return tr('reply.runClaudeInYourTerminal'); } },
  'subscription:codex': { Icon: CodexIcon, plugins: 'codex', settingsName: 'Codex', chatName: 'Codex', get description() { return tr('reply.useYourExistingChatgptAccount'); }, get signIn() { return tr('reply.runCodexLoginInYourTerminal'); } },
  'subscription:gemini': { Icon: GeminiIcon, plugins: null, settingsName: 'Google Gemini', get chatName() { return tr('chat-view.googleGemini'); }, get description() { return tr('reply.installTheOfficialGeminiCommand'); }, get signIn() { return tr('reply.antigravityRunAgyInYourTerminal'); } },
};
export type CodingAppView = CodingAppEntry & Readonly<{ Icon: Mark; words: AppWords }>;
/** The coding apps in the order every screen lists them. */
export const CODING_APPS: readonly CodingAppView[] = codingApps.map(a => ({ ...a, Icon: WORDS[a.id].Icon, words: WORDS[a.id] }));

const MARKS: Record<string, Mark> = { ollama: OllamaIcon, lmstudio: LmStudioIcon, claude: ClaudeCodeIcon };
/** A provider's mark at any size: a coding app, a model provider, or the plain chip for "a model on this computer". */
export function ProviderMark({ id, size = 14 }: { id: string; size?: number }) {
  if (id.startsWith('provider:')) return <CompanyMark id={id.slice(9)} size={size}/>;
  const Icon = CODING_APPS.find(a => a.id === id || a.tool === id)?.Icon ?? MARKS[id];
  return Icon ? <Icon size={size}/> : <UiIcon name="cpu" size={size}/>;
}
