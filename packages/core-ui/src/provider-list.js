// The model providers the screens know: one list for the browser and the local bridge.
// Names and id shapes only; marks and words are in providers.tsx. The backend's list is
// packages/backend/src/llm/provider-registry.ts and a test there keeps both equal.

/** The owner's coding apps. `sessions`: an earlier session can be continued (`<id>:<32 hex>`). */
export const codingApps = [
  { id: 'subscription:claude', tool: 'claude', name: 'Claude Code', sessions: true, fileNames: ['claude code', 'claude'] },
  { id: 'subscription:codex', tool: 'codex', name: 'Codex', sessions: true, fileNames: ['codex'] },
  { id: 'subscription:gemini', tool: 'gemini', name: 'Antigravity', sessions: false, fileNames: ['gemini', 'antigravity'] },
];
/** Model servers on this computer and online APIs whose models can be picked; `agentDefault`: also as an agent's own model. */
export const modelProviders = [
  { id: 'ollama', name: 'Ollama', local: true, aliases: ['local'], prefix: '', agentDefault: true },
  { id: 'lmstudio', name: 'LM Studio', local: true, aliases: [], prefix: 'lmstudio:', agentDefault: false },
  { id: 'claude', name: 'Claude', local: false, aliases: [], prefix: 'claude-', agentDefault: true },
];

/** AI services whose key the Vault keeps, by the name saved with the key. */
export const keyServices = [
  { id: 'openai', name: 'OpenAI' }, { id: 'anthropic', name: 'Anthropic' }, { id: 'gemini', name: 'Gemini' }, { id: 'openrouter', name: 'OpenRouter' },
  { id: 'mistral', name: 'Mistral' }, { id: 'groq', name: 'Groq' }, { id: 'deepseek', name: 'DeepSeek' },
];

/** The coding app of a model id, with its session or its own model (`<id>`, `<id>:<session>`, `<id>/<model>`). */
export const codingAppOf = model => codingApps.find(a => model === a.id || model.startsWith(a.id + '/') || model.startsWith(a.id + ':'));
/** A coding app's id as the catalogue lists it: the app, or one earlier session. */
export const isCodingAppModel = id => codingApps.some(a => id === a.id || (a.sessions && id.startsWith(a.id + ':') && /^[a-f0-9]{32}$/.test(id.slice(a.id.length + 1))));
/** The same, optionally with one of the app's own models: the parts of a picked chat model. */
export function codingAppChoice(model) {
  const [base, variant, ...more] = model.split('/');
  return !more.length && isCodingAppModel(base) && (variant === undefined || /^[a-z0-9][a-z0-9.-]{0,40}$/.test(variant)) ? { app: codingAppOf(base), base, variant } : undefined;
}
/** The provider behind a saved name; undefined for a coding app or an unknown name. */
export const modelProvider = name => modelProviders.find(p => p.id === name || p.aliases.includes(name));
export const isLocalProvider = name => modelProvider(name)?.local === true;
/** The provider of a model id. A plain name is an Ollama model; `subscription:` and `provider:` ids are never local. */
export const providerOfModel = model => modelProviders.find(p => p.prefix && model.startsWith(p.prefix)) ?? (/^(subscription|provider):/.test(model) ? undefined : modelProviders[0]);
