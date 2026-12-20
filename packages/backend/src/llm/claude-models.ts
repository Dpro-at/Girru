/**
 * The one place for Claude model IDs. Every other file imports from here, so
 * moving to a new model is a change to this file only.
 */

export const CLAUDE_MODELS = {
  opus: 'claude-opus-5-5',
  sonnet: 'claude-sonnet-5-5',
  haiku: 'claude-haiku-5-5',
} as const;

export const DEFAULT_CLAUDE_MODEL = CLAUDE_MODELS.sonnet;
export const SUPPORTED_CLAUDE_MODELS: readonly string[] = Object.values(CLAUDE_MODELS);

// Previously selectable IDs remain valid when an owner resubmits setup.
export const SETUP_MODEL_IDS: readonly string[] = [
  ...SUPPORTED_CLAUDE_MODELS,
  'claude-opus-4-6',
  'claude-haiku-4-5-20251001',
];

// Retired ID -> replacement. Add a line here the next time a model is retired.
// Only IDs that Anthropic's model deprecations page lists as retired belong here.
export const RETIRED_CLAUDE_MODELS: Readonly<Record<string, string>> = {
  'claude-sonnet-4-5-20250929': CLAUDE_MODELS.sonnet, // retired 30 Nov 2026
  'claude-sonnet-4-5': CLAUDE_MODELS.sonnet, // the same model's ID without a date
  'claude-sonnet-4.5': CLAUDE_MODELS.sonnet, // written by migration 032 (public chat rooms)
};

/** A stored Claude model ID as it can be sent today: a retired ID becomes its replacement, empty becomes the default. */
export function currentClaudeModel(id?: string | null): string {
  if (!id) return DEFAULT_CLAUDE_MODEL;
  return Object.hasOwn(RETIRED_CLAUDE_MODELS, id) ? RETIRED_CLAUDE_MODELS[id] : id;
}
