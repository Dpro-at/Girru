// Board MS (MS1, MS2) and INSTR-01: the small picture of a coding app (Claude Code, Codex, Cursor…),
// a letter tile in the app's colour, so a row shows at a glance which app a file belongs to.
const APPS: Readonly<Record<string, { name: string; letter: string; color: string }>> = {
  'claude-code': { name: 'Claude Code', letter: 'C', color: '#d97757' },
  'claude-desktop': { name: 'Claude Desktop', letter: 'C', color: '#d97757' },
  codex: { name: 'Codex', letter: 'X', color: '#10a37f' },
  antigravity: { name: 'Antigravity', letter: 'A', color: '#5b6cf0' },
  gemini: { name: 'Gemini', letter: 'G', color: '#4285f4' },
  cursor: { name: 'Cursor', letter: 'Cu', color: '#3b3b3b' },
  copilot: { name: 'Copilot', letter: 'Co', color: '#6e40c9' },
  windsurf: { name: 'Windsurf', letter: 'W', color: '#0e9f8e' },
};
/** The app's name as people say it, or null when the id is not a known coding app. */
export const codingAppName = (app: string | null | undefined): string | null => (app ? APPS[app]?.name ?? null : null);
/** The app's tile; null when the app is unknown (the caller shows its own icon). */
export function CodingAppTile({ app, size = 18, title }: { app: string | null | undefined; size?: number; title?: string }) {
  const a = app ? APPS[app] : undefined;
  if (!a) return null;
  return <span className="coding-app-tile" data-app={app} title={title ?? a.name} aria-hidden={title ? undefined : true}
    style={{ inlineSize: size, blockSize: size, background: a.color, fontSize: Math.round(size * (a.letter.length > 1 ? 0.45 : 0.55)) }}>{a.letter}</span>;
}
