import { CODING_APPS, PICKABLE_PROVIDERS, providerNamed, storeModelParts } from '../llm/provider-registry.js';
import {subscriptionEnabled,subscriptionBinary,subscriptionVariants,subscriptionModel} from './subscription-chat.js';
import { getSettingsManager } from '../settings/index.js';
import { listLocalModels } from '../llm/local-models.js';
import { LMSTUDIO_PREFIX, listLmStudioModels, isLmStudioModelId, lmStudioModelName } from '../llm/lmstudio.js';
import { hasGlobalProviderApiKey } from '../credentials/authority.js';
import { CLAUDE_MODELS } from '../llm/claude-models.js';
import { storeModels } from './store-providers.js';

/** "claude-sonnet-5-5" -> "Claude Sonnet 5.5", so the shown name follows the ID. */
function claudeModelName(id: string): string {
  const m = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?/.exec(id);
  return m ? `Claude ${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] ? '.' + m[3] : ''}` : id;
}

/** Existing model enumeration, shared by display and server-resolved selection. */
export async function loadModelCatalogue() {
  const settingsManager = getSettingsManager();
  const settings = await settingsManager.getSettings();

  const allModels: any[] = [];
  if(subscriptionEnabled())for(const {modelPrefix,app:{kind,label,sessions}} of CODING_APPS)if(await subscriptionBinary(kind))allModels.push({id:modelPrefix,provider:'subscription',...(sessions?{sessionPrefix:modelPrefix+':'}:{}),label,size:'',variants:await subscriptionVariants(kind),think:true});

  // 1. Add Ollama chat models (if available). Embedding models are left
  // out: they cannot answer a chat (CORE-MODEL-01).
  try {
    const ollamaModels = (await listLocalModels()).filter((m) => m.chat).map((m) => ({
      id: m.name,
      name: `🏠 ${m.name}`,
      provider: 'local',
      size: formatSize(m.size),
      modifiedAt: m.modifiedAt,
      details: m.details,
      // CH3: only a model that says it can think gets the Thinking choice.
      ...(m.capabilities.includes('thinking') ? { think: true } : {}),
      available: true,
    }));
    allModels.push(...ollamaModels);
  } catch (error) {
    console.log('[Models] Ollama not available');
  }

  // 1b. LM Studio models on this computer (CHAT-PRO-02 G): listed only
  // while its local server answers; ids carry the `lmstudio:` prefix.
  const lmStudio = await listLmStudioModels();
  allModels.push(...lmStudio.models.map((id) => ({
    id: `${LMSTUDIO_PREFIX}${id}`,
    name: id,
    provider: 'lmstudio',
    size: '',
    available: true,
  })));

  // 2. Add Claude models (if API key configured)
  if (await hasGlobalProviderApiKey('claude')) {
    const claudeModels = [
      {
        id: CLAUDE_MODELS.opus,
        name: `🧠 ${claudeModelName(CLAUDE_MODELS.opus)}`,
        provider: 'claude',
        description: 'Most powerful, best for complex tasks',
        size: 'API',
        think: true,
        available: true,
      },
      {
        id: CLAUDE_MODELS.sonnet,
        name: `🧠 ${claudeModelName(CLAUDE_MODELS.sonnet)}`,
        provider: 'claude',
        description: 'Balanced performance and speed',
        size: 'API',
        think: true,
        available: true,
      },
      {
        id: CLAUDE_MODELS.haiku,
        name: `🧠 ${claudeModelName(CLAUDE_MODELS.haiku)}`,
        provider: 'claude',
        description: 'Fastest, great for simple tasks',
        size: 'API',
        think: true,
        available: true,
      },
    ];
    allModels.push(...claudeModels);
  }

  // 3. Add OpenAI models (if API key configured)
  if (await hasGlobalProviderApiKey('openai')) {
    const openaiModels = [
      {
        id: 'gpt-4-turbo',
        name: '🤖 GPT-4 Turbo',
        provider: 'openai',
        description: 'Most capable OpenAI model',
        size: 'API',
        available: true,
      },
      {
        id: 'gpt-4',
        name: '🤖 GPT-4',
        provider: 'openai',
        description: 'Standard GPT-4 model',
        size: 'API',
        available: true,
      },
      {
        id: 'gpt-3.5-turbo',
        name: '🤖 GPT-3.5 Turbo',
        provider: 'openai',
        description: 'Fast and efficient',
        size: 'API',
        available: true,
      },
    ];
    allModels.push(...openaiModels);
  }

  // 4. Models of the companies the owner added from the Store
  try { allModels.push(...await storeModels()); } catch { console.log('[Models] Store providers not available'); }

  // Return all models with active provider info
  return {
    models: allModels,
    activeProvider: settings.provider,
    defaultModel: settings[settings.provider]?.model || allModels[0]?.id,
  };
}

function formatSize(bytes: number): string {
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(1)}GB`;
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(0)}MB`;
}

export class ModelSelectionError extends Error {}
/** Exact trusted catalogue membership, never inference from a client model name. */
export function canonicalModelSelection(id: unknown, models: readonly { id: string; provider: string; available?: boolean }[]): { model: string; provider: string } {
  if (typeof id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:@\/-]{0,127}$/.test(id)) throw new ModelSelectionError('invalid_model');
  const matches = models.filter(m => m.id === id && m.available !== false);
  if (matches.length !== 1) throw new ModelSelectionError('invalid_model');
  const selected = matches[0];
  const provider = selected.provider === 'subscription' ? 'subscription' : providerNamed(selected.provider)?.saved ?? '';
  if (!PICKABLE_PROVIDERS.has(provider)) throw new ModelSelectionError('invalid_model');
  if (subscriptionModel(id) !== (provider === 'subscription') || (provider === 'lmstudio' && !lmStudioModelName(id)) || isLmStudioModelId(id) !== (provider === 'lmstudio') || !!storeModelParts(id) !== (provider === 'provider')) throw new ModelSelectionError('invalid_model');
  return { model: selected.id, provider };
}
