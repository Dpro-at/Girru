/**
 * Model providers the owner added from the Store (provider kit, steps 2, 4, 6 and 7).
 *
 * What is kept here: which companies are on, the rules the owner agreed to, which Vault item holds
 * the key, and the last model list. Never the key. The key stays in the Vault; once the owner has
 * opened the Vault, the keys of the companies that are on stay ready in memory until Girru closes,
 * the owner locks the Vault by hand, or the company is turned off, so a reply does not ask again.
 *
 * A reply never moves to another model by itself: when a company cannot answer, the caller gets a code.
 */
import { changesToAgree, rulesOf, type AgreedRules, type ManifestModel, type ProviderManifest, type RuleChange } from '../llm/store-providers/manifest.js';
import { checkProviderKey, listProviderModels, onlineModel, ProviderError, type OnlineModel, type ProviderProblem } from '../llm/store-providers/client.js';
import { storeModelParts } from '../llm/provider-registry.js';
import * as G from '../vault/gate.js';
import * as S from '../vault/store.js';
import { readAppSetting, writeAppSetting } from './app-setting.js';
import { listedProvider, providerList } from './provider-list.js';

const STATE_KEY = 'providers.added', MODELS_KEY = (id: string) => `providers.models.${id}`;
const MODELS_AGE_MS = 10 * 60_000, FAVOURITES = 50;

interface Added {
  id: string; name: string; on: boolean; itemId: string; agreed: AgreedRules; addedAt: string;
  removedAt?: string; problem?: 'provider_key_refused' | 'provider_no_credit'; favourites: string[];
}
export type ProviderState = 'available' | 'ready' | 'off' | 'locked' | 'needs_key' | 'changed' | 'gone';
export class ProviderActionError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); this.name = 'ProviderActionError'; }
}

// ---------------------------------------------------------------- what was added
let line: Promise<unknown> = Promise.resolve();
/** Changes run one after another, so two windows cannot undo each other. */
function inLine<T>(fn: () => Promise<T>): Promise<T> { const next = line.then(fn, fn); line = next.catch(() => undefined); return next; }
/** The list as last read or saved: this process is its only writer. Null until the first read. */
let current: Added[] | null = null;
async function readAdded(): Promise<Added[]> {
  if (current) return [...current];
  const text = await readAppSetting(STATE_KEY);
  let v: unknown;
  try { v = JSON.parse(text ?? '[]'); } catch { v = []; }
  current ??= Array.isArray(v) ? (v as Added[]).filter((a) => a && typeof a.id === 'string' && typeof a.itemId === 'string' && !!a.agreed) : [];
  return [...current];
}
async function save(list: Added[]): Promise<void> { await writeAppSetting(STATE_KEY, JSON.stringify(list)); current = [...list]; }
const change = (id: string, fn: (a: Added) => Added | null) => inLine(async () => {
  const list = await readAdded(); const at = list.findIndex((a) => a.id === id); if (at < 0) return;
  const next = fn(list[at]); if (!next) list.splice(at, 1); else if (JSON.stringify(next) === JSON.stringify(list[at])) return; else list[at] = next;
  await save(list);
});

// ---------------------------------------------------------------- the key, from the Vault only
/** The name a company has in the Vault's "who may use this" list. */
export const vaultAgentOf = (id: string) => `provider:${id}`;
const held = new Map<string, { itemId: string; key: string }>();
/** Drops the keys kept ready ("Lock everything", a company turned off). */
export function forgetHeldKeys(id?: string): void { if (id) held.delete(id); else held.clear(); }
const hostOf = (baseUrl: string) => new URL(baseUrl).hostname.toLowerCase();

/** The key, only when the owner's grant is still on the item and the item belongs to the company's own address. */
function keyFromVault(a: Added): string | null {
  const d = S.getDetails(a.itemId);
  if (d.trashedAt || d.kind !== 'aikey' || d.agents[vaultAgentOf(a.id)] !== 'use' || S.worksWithHost(d) !== hostOf(a.agreed.baseUrl)) return null;
  return S.readSecret(a.itemId).key || null;
}
/** While the Vault is open: takes the keys of the companies that are on, and drops every other one. */
function refreshHeld(): void {
  if (!S.isUnlocked() || !current) return;
  const on = current.filter((a) => a.on && !a.removedAt);
  for (const id of [...held.keys()]) if (!on.some((a) => a.id === id)) held.delete(id);
  for (const a of on) {
    let key: string | null = null;
    try { key = keyFromVault(a); } catch { key = null; }
    if (key) held.set(a.id, { itemId: a.itemId, key }); else held.delete(a.id);
  }
}
S.onUnlock(() => { if (current) refreshHeld(); else void readAdded().then(refreshHeld).catch(() => undefined); });
// An item was edited, trashed or taken back: the old copies go at once, the new ones are taken right after that change.
S.onVaultWrite(() => { if (!S.isUnlocked()) return; held.clear(); queueMicrotask(refreshHeld); });

async function keyOf(a: Added): Promise<string | 'locked' | null> {
  if (!S.vaultExists()) { held.clear(); return null; }
  if (S.isUnlocked()) { try { const key = keyFromVault(a); if (key) held.set(a.id, { itemId: a.itemId, key }); else held.delete(a.id); return key; } catch { held.delete(a.id); return null; } }
  return held.get(a.id)?.key ?? 'locked';
}

// ---------------------------------------------------------------- models
interface Models { at: number; list: ManifestModel[] }
const models = new Map<string, Models>();
const loading = new Map<string, Promise<ManifestModel[]>>();
async function keptModels(id: string): Promise<Models | null> {
  const m = models.get(id); if (m) return m;
  try {
    const v = JSON.parse((await readAppSetting(MODELS_KEY(id))) ?? 'null') as Models | null;
    if (v && Array.isArray(v.list)) { const kept = { at: 0, list: v.list }; models.set(id, kept); return kept; }
  } catch { /* read again from the company */ }
  return null;
}
function loadModels(m: ProviderManifest, key: string): Promise<ManifestModel[]> {
  const running = loading.get(m.id); if (running) return running;
  const run = listProviderModels(m, key).then(async (list) => {
    models.set(m.id, { at: Date.now(), list });
    await writeAppSetting(MODELS_KEY(m.id), JSON.stringify({ at: Date.now(), list }));
    return list;
  }).finally(() => loading.delete(m.id));
  loading.set(m.id, run);
  return run;
}
/** The company's models: what is known now; a missing or old list is asked for with the key kept ready. */
async function modelsOf(m: ProviderManifest, a: Added): Promise<ManifestModel[]> {
  if (m.models.source === 'manifest') return m.models.list!;
  const kept = await keptModels(m.id);
  if (kept && Date.now() - kept.at < MODELS_AGE_MS) return kept.list;
  const key = await keyOf(a);
  if (!key || key === 'locked') return kept?.list ?? [];
  const next = loadModels(m, key).catch(() => kept?.list ?? []);
  return kept ? kept.list : next;
}

// ---------------------------------------------------------------- what the screens see
function publicManifest(m: ProviderManifest) {
  return { summary: m.summary, maker: m.maker, version: m.version, updated: m.updated, website: m.website, supportUrl: m.supportUrl, statusUrl: m.statusUrl ?? null, keyPageUrl: m.api.auth.keyPageUrl,
    privacy: m.privacy, pricing: { model: m.pricing.model, url: m.pricing.url }, capabilities: { tools: m.capabilities.tools, imageInput: m.capabilities.imageInput, reasoning: m.capabilities.reasoning } };
}
export interface ProviderView {
  id: string; name: string; state: ProviderState; problem: string | null; changes: RuleChange[];
  before: { regions: string[]; retentionDays: number | null; trains: string; forwards: boolean; pricing: string } | null;
  logos: { v: string; dark: boolean } | null; info: ReturnType<typeof publicManifest> | null;
  models: { id: string; name: string }[]; modelCount: number; favourites: string[];
  /** The Vault item that holds its key (the Vault shows there that the key is ready). */
  vaultItem: string | null;
}
async function viewOf(id: string, added: Added | undefined, withModels = true): Promise<ProviderView | null> {
  const listed = await listedProvider(id);
  const m = listed?.manifest, a = added?.removedAt ? undefined : added;
  if (!m && !a) return null;
  const changes = m && a ? changesToAgree(a.agreed, rulesOf(m)) : [];
  let state: ProviderState = 'available';
  if (a && !m) state = 'gone';
  else if (a && !a.on) state = 'off';
  else if (a && changes.length) state = 'changed';
  else if (a) { const key = await keyOf(a); state = key === 'locked' ? 'locked' : key ? 'ready' : 'needs_key'; }
  const list = m && a && withModels && a.on ? await modelsOf(m, a) : [];
  return {
    id, name: m?.name ?? a!.name, state, problem: a?.problem ?? null, changes,
    before: a && changes.length ? { regions: a.agreed.regions, retentionDays: a.agreed.retentionDays, trains: a.agreed.trains, forwards: a.agreed.forwards, pricing: a.agreed.pricing } : null,
    logos: listed?.logos['logo.png'] && listed.logos['logo-small.png'] ? { v: listed.logos['logo-small.png'].slice(0, 12), dark: !!listed.logos['logo-dark.png'] && !!listed.logos['logo-small-dark.png'] } : null,
    info: m ? publicManifest(m) : null, models: list.slice(0, 3).map(({ id: mid, name }) => ({ id: mid, name })), modelCount: list.length, favourites: a?.favourites ?? [], vaultItem: a?.itemId ?? null,
  };
}
export async function listProviders(o: { fresh?: boolean } = {}): Promise<{ providers: ProviderView[]; asOf: string | null; fresh: boolean; vault: { exists: boolean; unlocked: boolean } }> {
  const [list, added] = await Promise.all([providerList({ fresh: o.fresh }), readAdded()]);
  const ids = new Set([...list.providers.map((p) => p.manifest.id), ...added.filter((a) => !a.removedAt).map((a) => a.id)]);
  const views = await Promise.all([...ids].map((id) => viewOf(id, added.find((a) => a.id === id))));
  return { providers: views.filter((v): v is ProviderView => !!v).sort((a, b) => a.name.localeCompare(b.name)), asOf: list.asOf, fresh: list.fresh, vault: { exists: S.vaultExists(), unlocked: S.isUnlocked() } };
}
/** Entries for the model catalogue: the companies that are on, their models with `provider:<company>/<model>` ids. */
export async function storeModels(): Promise<Array<{ id: string; name: string; provider: 'provider'; company: string; companyName: string; companyState: ProviderState; favourite?: true; size: string; available: boolean; think?: true }>> {
  const out: Awaited<ReturnType<typeof storeModels>> = [];
  for (const a of await readAdded()) {
    if (!a.on || a.removedAt) continue;
    const v = await viewOf(a.id, a, false), m = (await listedProvider(a.id))?.manifest;
    if (!v || !m) continue;
    for (const x of await modelsOf(m, a)) out.push({ id: `provider:${a.id}/${x.id}`, name: x.name, provider: 'provider', company: a.id, companyName: m.name, companyState: v.problem === 'provider_key_refused' ? 'needs_key' as const : v.state, ...(a.favourites.includes(x.id) ? { favourite: true as const } : {}), size: '', available: true });
  }
  return out;
}

// ---------------------------------------------------------------- the owner's actions
const refuse = (status: number, code: string, message: string): never => { throw new ProviderActionError(status, code, message); };
async function need(id: string): Promise<Added> { return (await readAdded()).find((a) => a.id === id && !a.removedAt) ?? refuse(404, 'not_found', 'This company is not added'); }
async function manifestFor(id: string, version?: unknown): Promise<ProviderManifest> {
  const m = (await listedProvider(id))?.manifest ?? refuse(404, 'provider_gone', 'This company is not in the Store');
  // The owner agrees to what was on the screen, not to something that changed since.
  if (version !== undefined && version !== m.version) refuse(409, 'version_changed', 'The company changed its entry. Read it again.');
  return m;
}
function openVault(): void {
  if (!S.vaultExists()) refuse(409, 'no_vault', 'Set up the Vault first');
  if (!S.isUnlocked()) refuse(423, 'provider_vault_locked', 'Unlock the Vault first');
}
async function tryKey(m: ProviderManifest, key: unknown): Promise<{ key: string; problem?: 'provider_no_credit' }> {
  const k = typeof key === 'string' ? key.trim() : '';
  if (k.length < 4 || k.length > 4000 || /[^\x21-\x7e]/.test(k)) return refuse(400, 'provider_key_refused', 'Paste the whole key');
  try { const r = await checkProviderKey(m, k); return r.problem ? { key: k, problem: r.problem } : { key: k }; }
  catch (err) { return refuse(err instanceof ProviderError && err.code === 'provider_key_refused' ? 400 : 502, err instanceof ProviderError ? err.code : 'provider_unreachable', 'The company did not accept this key'); }
}
const itemInput = (m: ProviderManifest, key?: string) => ({ name: m.name, fields: { provider: m.id, site: hostOf(m.api.baseUrl) }, ...(key ? { secret: { key } } : {}) });
/** The key goes into the item this company already has, or into a new one; the company alone gets the use of it. */
function putInVault(m: ProviderManifest, key: string, itemId?: string): string {
  let id = itemId;
  if (id) { try { const d = S.getDetails(id); if (d.kind !== 'aikey' || d.received) id = undefined; else if (d.trashedAt) S.trashItem(id, false); } catch { id = undefined; } }
  if (id) S.editItem(id, { fields: itemInput(m).fields, secret: { key } }); else id = S.addItem({ kind: 'aikey', ...itemInput(m, key) }).id;
  G.setAgentGrant(id, vaultAgentOf(m.id), 'use');
  return id;
}

/** Get and Turn on: the rules were read, the company accepted the key, the key is in the Vault. Nothing is saved before that. */
export async function turnOn(id: string, input: { version?: unknown; key?: unknown }): Promise<ProviderView> {
  const m = await manifestFor(id, input.version ?? null);
  openVault();
  const { key, problem } = await tryKey(m, input.key);
  openVault();
  await inLine(async () => {
    const list = await readAdded(); const old = list.find((a) => a.id === id);
    const next: Added = { id, name: m.name, on: true, itemId: putInVault(m, key, old?.itemId), agreed: rulesOf(m), addedAt: old?.addedAt ?? new Date().toISOString(), favourites: old?.favourites ?? [], ...(problem ? { problem } : {}) };
    await save([...list.filter((a) => a.id !== id), next]);
  });
  models.delete(id); refreshHeld();
  return (await viewOf(id, await need(id)))!;
}
export async function changeKey(id: string, key: unknown): Promise<ProviderView> {
  const a = await need(id), m = await manifestFor(id);
  if (changesToAgree(a.agreed, rulesOf(m)).length) refuse(409, 'provider_changed', 'The company changed its rules. Read them first.');
  openVault();
  const checked = await tryKey(m, key);
  openVault();
  const itemId = putInVault(m, checked.key, a.itemId);
  await change(id, (x) => { const { problem: _old, ...rest } = x; return { ...rest, itemId, on: true, ...(checked.problem ? { problem: checked.problem } : {}) }; });
  refreshHeld();
  return (await viewOf(id, await need(id)))!;
}
export async function setOn(id: string, on: boolean): Promise<ProviderView> {
  await need(id);
  await change(id, (a) => ({ ...a, on }));
  if (!on) held.delete(id); else if (S.isUnlocked()) refreshHeld();
  return (await viewOf(id, await need(id)))!;
}
/** Agree to the changed rules. A new address also moves the key's item to it, so the Vault has to be open for that. */
export async function agree(id: string, version: unknown): Promise<ProviderView> {
  const a = await need(id), m = await manifestFor(id, version ?? null);
  if (hostOf(a.agreed.baseUrl) !== hostOf(m.api.baseUrl)) {
    openVault();
    try { S.editItem(a.itemId, { fields: itemInput(m).fields }); G.setAgentGrant(a.itemId, vaultAgentOf(id), 'use'); }
    catch { /* the item is gone: the company then asks for its key */ }
  }
  await change(id, (x) => ({ ...x, name: m.name, agreed: rulesOf(m) }));
  if (S.isUnlocked()) refreshHeld();
  return (await viewOf(id, await need(id)))!;
}
/** Remove takes the key out of the Vault too (into its Trash), so Undo can bring both back. */
export async function remove(id: string): Promise<void> {
  const a = await need(id);
  openVault();
  held.delete(id);
  await change(id, (x) => ({ ...x, on: false, removedAt: new Date().toISOString() }));
  try { S.trashItem(a.itemId, true); } catch { /* the owner already took it out */ }
}
export async function undoRemove(id: string): Promise<ProviderView> {
  const a = (await readAdded()).find((x) => x.id === id && x.removedAt) ?? refuse(404, 'not_found', 'Nothing to bring back');
  openVault();
  try { S.trashItem(a.itemId, false); } catch { /* deleted for good: the company asks for its key */ }
  await change(id, ({ removedAt: _gone, ...x }) => ({ ...x, on: true }));
  refreshHeld();
  return (await viewOf(id, await need(id)))!;
}
export async function setFavourite(id: string, model: unknown, on: boolean): Promise<string[]> {
  await need(id);
  if (typeof model !== 'string' || !storeModelParts(`provider:${id}/${model}`)) refuse(400, 'invalid_model', 'Pick a model');
  await change(id, (a) => ({ ...a, favourites: on ? [...new Set([...a.favourites, model as string])].slice(-FAVOURITES) : a.favourites.filter((x) => x !== model) }));
  return (await need(id)).favourites;
}

// ---------------------------------------------------------------- a reply
export type StoreModelRefusal = 'provider_gone' | 'provider_off' | 'provider_changed' | 'provider_vault_locked' | 'provider_needs_key' | 'invalid_model';
export interface StoreModel { company: string; companyName: string; model: string; online: OnlineModel; tools: boolean; images: boolean; contextTokens?: number; stallMs: { first: number; idle: number } }
/** What answers a `provider:` model id now, or the one reason why it cannot. */
export async function resolveStoreModel(modelId: string): Promise<{ ok: true; model: StoreModel } | { ok: false; code: StoreModelRefusal; company: string }> {
  const parts = storeModelParts(modelId);
  if (!parts) return { ok: false, code: 'invalid_model', company: '' };
  const a = (await readAdded()).find((x) => x.id === parts.company && !x.removedAt);
  const m = (await listedProvider(parts.company))?.manifest;
  const no = (code: StoreModelRefusal) => ({ ok: false as const, code, company: m?.name ?? a?.name ?? parts.company });
  if (!m) return no('provider_gone');
  if (!a || !a.on) return no('provider_off');
  if (changesToAgree(a.agreed, rulesOf(m)).length) return no('provider_changed');
  const key = await keyOf(a);
  if (key === 'locked') return no('provider_vault_locked');
  if (!key) return no('provider_needs_key');
  const info = (m.models.source === 'manifest' ? m.models.list! : (await keptModels(m.id))?.list ?? []).find((x) => x.id === parts.model);
  S.logUse({ itemId: a.itemId, agentId: vaultAgentOf(a.id), action: 'chat reply', how: 'auto' });
  return { ok: true, model: {
    company: a.id, companyName: m.name, model: parts.model, online: onlineModel(m, key), tools: m.capabilities.tools && info?.tools !== false, images: m.capabilities.imageInput && info?.imageInput !== false,
    ...(info?.contextTokens ? { contextTokens: info.contextTokens } : {}), stallMs: { first: (m.limits?.firstTokenSeconds ?? 60) * 1000, idle: 60_000 },
  } };
}
/** After a reply: a refused key or an empty account stays visible in Settings until a reply works again. */
export async function noteReply(company: string, problem: ProviderProblem | null): Promise<void> {
  if (problem === null) await change(company, ({ problem: _old, ...a }) => a);
  else if (problem === 'provider_key_refused' || problem === 'provider_no_credit') await change(company, (a) => ({ ...a, problem }));
}
/** Names for the Vault's "who may use this" list. */
export async function vaultNames(): Promise<Array<{ id: string; name: string }>> { return (await readAdded()).filter((a) => !a.removedAt).map((a) => ({ id: vaultAgentOf(a.id), name: a.name })); }
