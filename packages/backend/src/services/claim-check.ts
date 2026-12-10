/**
 * M44 live finding (2026-12-10): a small local model answered "I've created styles.css" without
 * calling any tool that writes a file, and its card run ended as if the work were done. This check
 * finds a reply that says it created or changed named files while no tool that can write files
 * succeeded in the same turn; the run then keeps a notice so neither the owner nor the lead agent
 * takes the claim as done.
 */
import type { TurnPart } from '../repositories/chat-conversations.js';

/** Tools that can create or change a file on this computer. */
export const FILE_WRITING_TOOLS: ReadonlySet<string> = new Set(['write', 'edit', 'execute_code', 'run_command', 'run_command_owner']);

// One word at a time, anchored and bounded, so a long reply cannot make the check slow.
const FILE = /^[`'"(]*([A-Za-z0-9_./-]{0,200}[A-Za-z0-9_-]\.(?:html?|css|js|mjs|cjs|ts|tsx|jsx|json|md|txt|py|svg|ya?ml|toml|sh|php|xml|csv))[`'"),.:;!?]*$/;
/** Only the last part of a long reply is checked (the claim of finished work comes at the end). */
const MAX_CHECKED_CHARS = 8_000;
const MAX_SENTENCE_CHARS = 1_000;
// "I've created", "I have written", "I created", "Created", "I wrote", "I updated", "I added", "I saved", "I built"
const CLAIM = /\b(?:i(?:'ve| have)?\s+)?(?:just\s+)?(?:created|written|wrote|updated|added|saved|built|made|generated)\b/i;

/** The file names a reply claims to have written without a successful file-writing tool call; [] when it is backed or makes no claim. */
export function unbackedFileClaims(answer: string, parts: readonly TurnPart[]): string[] {
  if (!answer) return [];
  const wrote = parts.some((p) => p.kind === 'tools' && p.calls.some((c) => FILE_WRITING_TOOLS.has(c.name) && !c.isError));
  if (wrote) return [];
  const names = new Set<string>();
  for (const sentence of answer.slice(-MAX_CHECKED_CHARS).split(/(?<=[.!?\n])\s+/)) {
    if (sentence.length > MAX_SENTENCE_CHARS) continue;
    // Only sentences that claim the work; "will create", "not created", "doesn't exist yet" are not claims.
    if (!CLAIM.test(sentence) || /\b(?:will|going to|not|n't|no|yet|next|should|could|would|plan)\b/i.test(sentence.split(CLAIM)[0] ?? '')) continue;
    for (const word of sentence.split(/\s+/)) { const m = FILE.exec(word); if (m) names.add(m[1].replace(/^\.?\//, '')); }
  }
  return [...names];
}

export function unbackedClaimText(names: readonly string[]): string {
  const list = names.slice(0, 5).join(', ');
  return `Not checked: this reply says it wrote ${list}, but no file was written in this turn. Treat that work as not done.`;
}
