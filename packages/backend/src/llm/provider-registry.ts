/**
 * The one list of model providers Girru knows (provider kit, step 0).
 *
 * It describes a provider: its name, how its model ids look, which runner
 * answers, where a key belongs and whether the text leaves this computer. It
 * holds no keys, reads no settings and runs nothing: the runners, sign-ins and
 * security checks stay in their own files and ask this list.
 *
 * Unknown names get no entry. A caller then treats the provider as online and
 * paid, never as local or free.
 *
 * The screens keep names and marks in packages/core-ui/src/providers.tsx;
 * test/provider-registry.test.mjs keeps both lists equal.
 */

/** subscription = the owner's coding app; local = a server on this computer; key = an online API with a key; store = every model provider the owner added from the Girru Store. */
export type ProviderKind = 'subscription' | 'local' | 'key' | 'store';
export type ProviderRunner = 'coding-app' | 'ollama' | 'openai-format' | 'anthropic';
export type CodingAppKind = 'claude' | 'codex' | 'gemini';

export interface ProviderEntry {
  readonly id: string;
  readonly name: string;
  readonly kind: ProviderKind;
  /** What answers a chat turn; null = Girru only knows the service (its key can be kept in the Vault). */
  readonly runner: ProviderRunner | null;
  /** The `provider` value of its models and agents. */
  readonly saved: string;
  /** Other names the same provider has in settings, the Vault or older data. */
  readonly aliases?: readonly string[];
  /** How its chat model ids begin. Ollama has none: its ids are plain model names. */
  readonly modelPrefix?: string;
  /** Offered by the model catalogue, so it may be picked. */
  readonly pickable?: true;
  /** The provider's own API host: a key goes there only, and calls to it are paid. */
  readonly host?: string;
  /** Replies can use a key saved in Settings or on an agent. */
  readonly replyKey?: true;
  /** How the provider takes a key, when it is not `Authorization: Bearer`, and where it lists its models. */
  readonly keyHeader?: 'x-api-key' | 'x-goog-api-key';
  readonly modelsPath?: string;
  /** Offered by the terminal setup, under the name saved there. */
  readonly setup?: { readonly name: 'anthropic' | 'openai' | 'google' | 'ollama'; readonly label: string; readonly hint: string; readonly asks: string; readonly keyUrl?: string };
  /** One line for the model itself: where it runs. */
  readonly where?: string;
  /** Coding apps only. */
  readonly app?: { readonly kind: CodingAppKind; readonly command: string; readonly label: string; readonly taskName: string; readonly sessions: boolean };
}

export const PROVIDERS: readonly ProviderEntry[] = [
  { id: 'claude-code', name: 'Claude Code', kind: 'subscription', runner: 'coding-app', saved: 'subscription', modelPrefix: 'subscription:claude', pickable: true,
    app: { kind: 'claude', command: 'claude', label: 'Claude Code · existing account', taskName: 'Claude Code', sessions: true } },
  { id: 'codex', name: 'Codex', kind: 'subscription', runner: 'coding-app', saved: 'subscription', modelPrefix: 'subscription:codex', pickable: true,
    app: { kind: 'codex', command: 'codex', label: 'Codex · existing ChatGPT account', taskName: 'Codex', sessions: true } },
  // Its ids and task files still say Gemini: saved chats and .girru/tasks.md files depend on them.
  { id: 'antigravity', name: 'Antigravity', kind: 'subscription', runner: 'coding-app', saved: 'subscription', modelPrefix: 'subscription:gemini', pickable: true,
    app: { kind: 'gemini', command: 'agy', label: 'Google Gemini · Antigravity account', taskName: 'Gemini', sessions: false } },
  { id: 'ollama', name: 'Ollama', kind: 'local', runner: 'ollama', saved: 'ollama', aliases: ['local'], pickable: true, where: 'Ollama on this computer',
    setup: { name: 'ollama', label: 'Local LLM (Ollama)', hint: 'Free, offline', asks: 'Ollama' } },
  { id: 'lmstudio', name: 'LM Studio', kind: 'local', runner: 'openai-format', saved: 'lmstudio', modelPrefix: 'lmstudio:', pickable: true, where: 'LM Studio on this computer' },
  { id: 'openai-local', name: 'Local model server', kind: 'local', runner: 'openai-format', saved: 'openai-local', modelPrefix: 'openai-local:' },
  { id: 'claude', name: 'Claude', kind: 'key', runner: 'anthropic', saved: 'claude', aliases: ['anthropic'], modelPrefix: 'claude-', pickable: true, replyKey: true, host: 'api.anthropic.com', keyHeader: 'x-api-key', where: 'Anthropic Claude (cloud API)',
    setup: { name: 'anthropic', label: 'Claude (Anthropic)', hint: 'Recommended ⭐', asks: 'Claude', keyUrl: 'https://console.anthropic.com' } },
  { id: 'openai', name: 'OpenAI', kind: 'key', runner: null, saved: 'openai', replyKey: true, host: 'api.openai.com',
    setup: { name: 'openai', label: 'ChatGPT (OpenAI)', hint: 'Popular', asks: 'OpenAI', keyUrl: 'https://platform.openai.com/api-keys' } },
  { id: 'gemini', name: 'Gemini', kind: 'key', runner: null, saved: 'gemini', aliases: ['google'], replyKey: true, host: 'generativelanguage.googleapis.com', keyHeader: 'x-goog-api-key', modelsPath: '/v1beta/models',
    setup: { name: 'google', label: 'Gemini (Google)', hint: 'Fast', asks: 'Google', keyUrl: 'https://makersuite.google.com/app/apikey' } },
  // One entry for all of them: which company answers is in the model id (`provider:<company>/<model>`), see services/store-providers.ts.
  { id: 'provider', name: 'Model provider', kind: 'store', runner: 'openai-format', saved: 'provider', modelPrefix: 'provider:', pickable: true, where: 'an online model provider the owner added from the Girru Store' },
  { id: 'mistral', name: 'Mistral', kind: 'key', runner: null, saved: 'mistral', host: 'api.mistral.ai' },
  { id: 'groq', name: 'Groq', kind: 'key', runner: null, saved: 'groq', host: 'api.groq.com' },
  { id: 'openrouter', name: 'OpenRouter', kind: 'key', runner: null, saved: 'openrouter', host: 'openrouter.ai' },
  { id: 'deepseek', name: 'DeepSeek', kind: 'key', runner: null, saved: 'deepseek', host: 'api.deepseek.com' },
  { id: 'xai', name: 'xAI', kind: 'key', runner: null, saved: 'xai', host: 'api.x.ai' },
];

type CodingApp = ProviderEntry & { readonly app: NonNullable<ProviderEntry['app']>; readonly modelPrefix: string };
export const CODING_APPS = PROVIDERS.filter((p): p is CodingApp => !!p.app && !!p.modelPrefix);

const byName = new Map(PROVIDERS.filter((p) => p.kind !== 'subscription').flatMap((p) => [p.saved, ...(p.aliases ?? [])].map((n) => [n, p] as const)));

/** The provider behind a saved name ("claude", "anthropic", "local"). Coding apps share one name, so ask codingAppOf(model) for those. */
export const providerNamed = (name: string | null | undefined): ProviderEntry | undefined => byName.get(String(name ?? '').trim().toLowerCase());

/** The coding app a model id belongs to (`subscription:codex:<session>/<model>`). */
export const codingAppOf = (model: string | null | undefined): CodingApp | undefined =>
  typeof model === 'string' ? CODING_APPS.find((p) => model.startsWith(p.modelPrefix)) : undefined;

/** The provider of a chat model id. A plain name is an Ollama model. */
export function providerOfModel(model: string): ProviderEntry {
  return PROVIDERS.find((p) => p.modelPrefix && model.startsWith(p.modelPrefix)) ?? byName.get('ollama')!;
}

/** A model id that names another server or API, so it must never be sent to Ollama. */
export const notAnOllamaModel = (model: string): boolean => PROVIDERS.some((p) => p.kind !== 'subscription' && !!p.modelPrefix && model.startsWith(p.modelPrefix));

/** Names a chat selection may have after the catalogue ("ollama", "claude", "lmstudio", "subscription"). */
export const PICKABLE_PROVIDERS: ReadonlySet<string> = new Set(PROVIDERS.filter((p) => p.pickable).map((p) => p.saved));

/** Names of the model servers on this computer. */
export const LOCAL_PROVIDERS: readonly string[] = PROVIDERS.filter((p) => p.kind === 'local').map((p) => p.saved);

/** Names a sub-agent's own provider may have: saved reply keys and the local models that can be picked. */
export const AGENT_PROVIDERS: ReadonlySet<string> = new Set(PROVIDERS.filter((p) => p.replyKey || (p.kind === 'local' && p.pickable)).flatMap((p) => [p.saved, ...(p.kind === 'local' ? p.aliases ?? [] : [])]));

/** The one host a provider's key belongs to, or ''. */
export const providerApiHost = (name: string | null | undefined): string => providerNamed(name)?.host ?? '';

/** Hosts of online APIs: a call there costs money. */
export const PAID_API_HOSTS: readonly string[] = PROVIDERS.flatMap((p) => (p.host ? [p.host] : []));

/** The terminal setup's choices: online providers first, then this computer. */
export const SETUP_CHOICES = PROVIDERS.flatMap((p) => (p.setup ? [{ ...p.setup, local: p.kind === 'local' }] : [])).sort((a, b) => Number(a.local) - Number(b.local));
export type SetupProvider = NonNullable<ProviderEntry['setup']>['name'];

/** The request that checks a key: the provider's model list, with the key where that provider expects it. */
export function keyCheckRequest(name: string | undefined, key: string): { path: string; headers: Record<string, string> } {
  const p = providerNamed(name);
  return {
    path: p?.modelsPath ?? '/v1/models',
    headers: p?.keyHeader ? { [p.keyHeader]: key, ...(p.runner === 'anthropic' ? { 'anthropic-version': '2023-06-01' } : {}) } : { Authorization: `Bearer ${key}` },
  };
}

/** A coding app's model id: the app, one earlier session of it when it keeps sessions, and one of its own models. */
export const CODING_APP_MODEL = new RegExp(`^(?:${CODING_APPS.map((p) => p.modelPrefix + (p.app.sessions ? '(?::[a-f0-9]{32})?' : '')).join('|')})(?:/[a-z0-9][a-z0-9.-]{0,40})?$`);

/** `provider:<company>/<model>` → its two parts; null for any other model id. */
export function storeModelParts(model: string | null | undefined): { company: string; model: string } | null {
  const m = /^provider:([a-z][a-z0-9-]{1,31})\/([A-Za-z0-9][A-Za-z0-9_.:@/-]{0,79})$/.exec(String(model ?? ''));
  return m ? { company: m[1], model: m[2] } : null;
}

/** Why a model provider from the Store did not answer; the chat shows one plain card for each. */
export const PROVIDER_CODES = ['provider_key_refused', 'provider_no_credit', 'provider_busy', 'provider_unavailable', 'provider_unreachable', 'provider_timeout', 'provider_rejected', 'provider_bad_answer', 'provider_cut', 'provider_gone', 'provider_off', 'provider_changed', 'provider_vault_locked', 'provider_needs_key', 'provider_signin_ended', 'provider_no_images'] as const;
