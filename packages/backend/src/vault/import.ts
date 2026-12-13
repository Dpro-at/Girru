/**
 * Bring in the API keys Girru already holds (VAULT-01 board V7).
 *
 * Finds the Settings provider keys, each agent's own provider key and the other saved
 * credentials, and copies the chosen ones into the Vault as items. The originals stay where
 * they are, so Girru's own replies keep working while the Vault is locked; Settings › Keys
 * shows them as "Also in the Vault". With "keep using" ticked, the agents that use a key today
 * may use the Vault item without asking (they still never see it).
 * Values never leave the backend: find() returns names and places only.
 */
import { all, sql } from '../repositories/sql-steps.js';
import { getCredentialManager } from '../credentials/manager.js';
import { getSettingsManager } from '../settings/index.js';
import { addItem, listItems, VaultError, type GrantMode, type VaultKind } from './store.js';

export interface Found { source: string; name: string; kind: VaultKind; place: string; provider: string; agents: string[]; already: boolean }
interface AgentRow { id: string; name: string; provider: string | null; api_key_credential_id: string | null }

async function agentsRows(): Promise<AgentRow[]> {
  try { return await sql().read(all<AgentRow>('SELECT id, name, provider, api_key_credential_id FROM agents_config')); } catch { return []; }
}
const providerOf = (p: string | null | undefined) => { const s = (p ?? '').toLowerCase(); return s === 'claude' ? 'anthropic' : s; };
const PROVIDER_NAMES: Record<string, string> = { anthropic: 'Anthropic', openai: 'OpenAI', gemini: 'Google Gemini', google: 'Google' };

/** Keys Girru holds that could come into the Vault (names and places only). */
export async function findKeys(): Promise<Found[]> {
  const taken = new Set(listItems().map((i) => i.importedFrom).filter(Boolean) as string[]);
  const agents = await agentsRows();
  const out: Found[] = [];
  const settings = getSettingsManager();
  for (const p of ['claude', 'openai'] as const) {
    let v: string | undefined; try { v = await settings.getApiKey(p); } catch { v = undefined; }
    if (!v || !v.trim()) continue;
    const provider = providerOf(p);
    out.push({ source: `settings:${p}`, name: `${PROVIDER_NAMES[provider]} API key`, kind: 'aikey', place: 'Settings › Keys', provider,
      agents: agents.filter((a) => providerOf(a.provider) === provider && !a.api_key_credential_id).map((a) => a.id), already: taken.has(`settings:${p}`) });
  }
  let creds: Awaited<ReturnType<ReturnType<typeof getCredentialManager>['list']>> = [];
  try { creds = await getCredentialManager().list(); } catch { creds = []; }
  for (const c of creds) {
    const m = /^agent:(.+):api_key$/.exec(c.name);
    const agent = m ? agents.find((a) => a.id === m[1]) : undefined;
    const provider = agent ? providerOf(agent.provider) : '';
    out.push({
      source: `credential:${c.id}`,
      name: agent ? `${agent.name || agent.id} — ${PROVIDER_NAMES[provider] ?? 'provider'} key` : c.name.slice(0, 120),
      kind: agent || c.type === 'api_key' ? 'aikey' : 'token', place: agent ? `Agent: ${agent.name || agent.id}` : 'Saved keys',
      provider, agents: agent ? [agent.id] : [], already: taken.has(`credential:${c.id}`),
    });
  }
  return out;
}

/** Copies the chosen keys into the Vault. Returns how many came in. */
export async function bringKeys(sources: unknown, keepAgents: unknown): Promise<{ brought: number; skipped: number }> {
  if (!Array.isArray(sources) || !sources.length || sources.some((s) => typeof s !== 'string')) throw new VaultError('bad_input', 'Pick the keys to bring in');
  const found = new Map((await findKeys()).map((f) => [f.source, f]));
  let brought = 0, skipped = 0;
  for (const s of sources as string[]) {
    const f = found.get(s);
    if (!f || f.already) { skipped++; continue; }
    let value = '';
    try {
      if (s.startsWith('settings:')) value = (await getSettingsManager().getApiKey(s.slice(9) as 'claude' | 'openai')) ?? '';
      else value = await getCredentialManager().getValue(s.slice(11));
    } catch { value = ''; }
    if (!value.trim()) { skipped++; continue; }
    const agents: Record<string, GrantMode> = {};
    if (keepAgents === true) for (const a of f.agents) agents[a] = 'use';
    addItem(f.kind === 'aikey'
      ? { name: f.name, kind: 'aikey', fields: f.provider ? { provider: f.provider } : {}, secret: { key: value.trim() }, note: `Brought in from ${f.place}.` }
      : { name: f.name, kind: 'token', fields: {}, secret: { value: value.trim() }, note: `Brought in from ${f.place}.` },
    { importedFrom: s, agents });
    brought++;
  }
  return { brought, skipped };
}

/** Which Settings keys are also in the Vault (for "Also in the Vault" in Settings › Keys). Works only while unlocked. */
export function keptInVault(): string[] {
  try { return listItems().map((i) => i.importedFrom).filter((x): x is string => !!x && x.startsWith('settings:')).map((x) => x.slice(9)); } catch { return []; }
}
