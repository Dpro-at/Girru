/**
 * Model providers the owner added from the Store (provider kit, steps 2, 4, 6 and 7).
 *
 * What is kept here: which companies are on, the rules the owner agreed to, which Vault item holds
 * the key, and the last model list. Never the key. A sign-in on the company's page (provider-sign-in.ts)
 * is kept the same way instead of a key; Girru renews it by itself. The key stays in the Vault; once the owner has
 * opened the Vault, the keys of the companies that are on stay ready in memory until Girru closes,
 * the owner locks the Vault by hand, or the company is turned off, so a reply does not ask again.
 *
 * A reply never moves to another model by itself: when a company cannot answer, the caller gets a code.
 */
import { changesToAgree, rulesOf, signInRule, type AgreedRules, type ManifestModel, type ProviderManifest, type RuleChange } from '../llm/store-providers/manifest.js';
import { checkProviderKey, listProviderModels, onlineModel, ProviderError, providerRequest, type OnlineModel, type ProviderProblem } from '../llm/store-providers/client.js';
import { asBearer, endAtCompany, renewTokens, type Tokens } from '../llm/store-providers/sign-in.js';
import { storeModelParts } from '../llm/provider-registry.js';
import * as G from '../vault/gate.js';
import * as S from '../vault/store.js';
import { readAppSetting, writeAppSetting } from './app-setting.js';
import { listedProvider, providerList } from './provider-list.js';

const STATE_KEY = 'providers.added', MODELS_KEY = (id: string) => `providers.models.${id}`;
const MODELS_AGE_MS = 10 * 60_000, FAVOURITES = 50;

interface Added {
  id: string; name: string; on: boolean; itemId: string; agreed: AgreedRules; addedAt: string;
  removedAt?: string; problem?: 'provider_key_refused' | 'provider_no_credit' | 'provider_signin_ended'; favourites: string[];
  /** Removed for good at the company too: its sign-in no longer works. */
  ended?: true;
}
/** The owner signed in on the company's page (no key). */
const signedIn = (a: Added) => a.agreed.signIn !== undefined;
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
/** For a key: the key. For a sign-in: what the Vault item holds (see sealTokens), with the keeper that saves a renewed one. */
const held = new Map<string, { itemId: string; key: string; keeper?: S.SecretKeeper }>();
/** The short access of a sign-in, in memory only; `from` is the sign-in it came from. */
const access = new Map<string, { from: string; token: string; exp: number | null }>();
const hold = (a: Added, key: string): void => {
  const old = held.get(a.id);
  if (old?.key === key && old.itemId === a.itemId) return;
  old?.keeper?.drop();
  held.set(a.id, { itemId: a.itemId, key, ...(signedIn(a) ? { keeper: S.secretKeeper(a.itemId) } : {}) });
};
const letGo = (id: string): void => { held.get(id)?.keeper?.drop(); held.delete(id); };
/** Drops the keys kept ready ("Lock everything", a company turned off). */
export function forgetHeldKeys(id?: string): void {
  for (const x of id ? [id] : [...held.keys()]) letGo(x);
  if (id) access.delete(id); else { access.clear(); for (const t of ending.values()) clearTimeout(t); ending.clear(); }
}
const hostOf = (baseUrl: string) => new URL(baseUrl).hostname.toLowerCase();
/** Where the Vault item's secret may go: a key to the company's API, a sign-in to the address that renews it. */
const siteOf = (g: AgreedRules): string => { const url = g.signIn === undefined ? g.baseUrl : g.signIn.split(' ')[5]; return url ? hostOf(url) : ''; };
const kindOf = (signIn: boolean) => (signIn ? 'token' as const : 'aikey' as const);

/** The key, only when the owner's grant is still on the item and the item belongs to the company's own address. */
function keyFromVault(a: Added): string | null {
  const d = S.getDetails(a.itemId);
  if (d.trashedAt || d.kind !== kindOf(signedIn(a)) || d.agents[vaultAgentOf(a.id)] !== 'use' || S.worksWithHost(d) !== siteOf(a.agreed)) return null;
  const secret = S.readSecret(a.itemId);
  return (signedIn(a) ? secret.value : secret.key) || null;
}
/** While the Vault is open: takes the keys of the companies that are on, and drops every other one. */
function refreshHeld(): void {
  if (!S.isUnlocked() || !current) return;
  const on = current.filter((a) => a.on && !a.removedAt);
  for (const id of [...held.keys()]) if (!on.some((a) => a.id === id)) letGo(id);
  for (const a of on) {
    let key: string | null = null;
    try { key = keyFromVault(a); } catch { key = null; }
    if (key) hold(a, key); else letGo(a.id);
  }
  endOldRemoved();
}
S.onUnlock(() => { if (current) refreshHeld(); else void readAdded().then(refreshHeld).catch(() => undefined); });
// An item was edited, trashed or taken back: the old copies go at once, the new ones are taken right after that change.
S.onVaultWrite(() => { if (!S.isUnlocked()) return; for (const id of [...held.keys()]) letGo(id); queueMicrotask(refreshHeld); });

async function keyOf(a: Added): Promise<string | 'locked' | null> {
  if (!S.vaultExists()) { forgetHeldKeys(); return null; }
  if (S.isUnlocked()) { try { const key = keyFromVault(a); if (key) hold(a, key); else letGo(a.id); return key; } catch { letGo(a.id); return null; } }
  return held.get(a.id)?.key ?? 'locked';
}

// ---------------------------------------------------------------- a sign-in instead of a key
/** In the Vault: the part that renews the sign-in, or, when the company gives none, the access itself. */
const sealTokens = (t: Tokens): string => JSON.stringify(t.refresh ? { refresh: t.refresh } : { access: t.access, exp: t.exp });
function readTokens(raw: string): { refresh?: string; access?: string; exp?: number | null } {
  try { const v = JSON.parse(raw); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
const renewing = new Map<string, Promise<string>>();
/** The access to send now. It is renewed a minute before it ends, or at once when the company refused it (`refused`). */
async function accessOf(m: ProviderManifest, a: Added, refused?: string): Promise<string> {
  const raw = await keyOf(a);
  if (raw === 'locked') throw new ProviderError('provider_vault_locked');
  const v = raw ? readTokens(raw) : {}, now = Date.now();
  const have = v.refresh ? access.get(a.id) : v.access ? { from: raw!, token: v.access, exp: v.exp ?? null } : undefined;
  if (have && have.from === raw && have.token !== refused && (have.exp === null || have.exp > now + (v.refresh ? 60_000 : 0))) return have.token;
  if (!raw || !v.refresh) { if (raw) await signInEnded(a, raw); throw new ProviderError('provider_signin_ended'); }
  const running = renewing.get(a.id); if (running) return running;
  const run = (async () => {
    let t: Tokens;
    try { t = await renewTokens(m, v.refresh!); }
    catch (err) { if (err instanceof ProviderError && err.code === 'provider_signin_ended') await signInEnded(a, raw); throw err; }
    // Some companies give a new sign-in each time and stop the old one: it is saved at once, also after the idle lock.
    const next = t.refresh && t.refresh !== v.refresh ? sealTokens(t) : raw, h = held.get(a.id);
    if (next !== raw) {
      if (h?.key !== raw) throw new ProviderError('provider_vault_locked'); // locked, turned off or replaced meanwhile
      h.key = next;
      if (!h.keeper?.save({ value: next })) console.warn('[Providers] A renewed sign-in could not be saved', { company: a.id });
    }
    if (h) access.set(a.id, { from: next, token: t.access, exp: t.exp });
    return t.access;
  })().finally(() => renewing.delete(a.id));
  renewing.set(a.id, run);
  return run;
}
/** Kept for Settings, unless the owner signed in again meanwhile. */
async function signInEnded(a: Added, raw: string): Promise<void> {
  access.delete(a.id);
  await change(a.id, (x) => (x.itemId === a.itemId && signedIn(x) && (held.get(a.id)?.key ?? raw) === raw ? { ...x, problem: 'provider_signin_ended' } : x));
}
/** One call to the company with the owner's key, or with the sign-in; a refused access is renewed once. */
async function withKey<T>(m: ProviderManifest, a: Added, key: string, call: (m: ProviderManifest, key: string) => Promise<T>): Promise<T> {
  // Last gate: a key or sign-in only goes to the addresses the owner agreed to, whoever asks.
  if (changesToAgree(a.agreed, rulesOf(m, true)).includes('address')) throw new ProviderError('provider_rejected');
  if (!signedIn(a)) return call(m, key);
  const refusedKey = (err: unknown) => err instanceof ProviderError && err.code === 'provider_key_refused';
  const first = await accessOf(m, a);
  try { return await call(asBearer(m), first); } catch (err) { if (!refusedKey(err)) throw err; }
  const second = await accessOf(m, a, first);
  try { return await call(asBearer(m), second); } catch (err) { throw refusedKey(err) ? new ProviderError('provider_signin_ended') : err; }
}
/** Ends a sign-in Girru does not keep. In the background and only once: without internet the company's own page can still end it. */
export function giveBack(m: ProviderManifest, t: Tokens): void { void endAtCompany(m, t.refresh ?? t.access, t.refresh ? 'refresh_token' : 'access_token').catch(() => undefined); }
/** Ends a kept sign-in at the company, only at the address the owner agreed to. False: no answer, try again later. */
async function endSignIn(a: Added, raw: string): Promise<boolean> {
  const m = (await listedProvider(a.id))?.manifest, v = readTokens(raw), token = v.refresh ?? v.access;
  if (!m || !token || signInRule(m) !== a.agreed.signIn) return true;
  try { await endAtCompany(m, token, v.refresh ? 'refresh_token' : 'access_token'); return true; } catch { return false; }
}
/** After Remove, the time for Undo; then the sign-in ends at the company too. */
let undoMs = 60_000;
/** Tests only. */
export function setUndoTimeForTests(ms: number | null): void { undoMs = ms ?? 60_000; }
const ending = new Map<string, NodeJS.Timeout>();
function endLater(a: Added, raw: string): void {
  clearTimeout(ending.get(a.id));
  const t = setTimeout(() => { ending.delete(a.id); void endSignIn(a, raw).then((ok) => { if (ok) return change(a.id, (x) => (x.removedAt === a.removedAt ? { ...x, ended: true } : x)); }).catch(() => undefined); }, undoMs);
  t.unref(); ending.set(a.id, t);
}
/** Girru closed (or everything was locked) before the time for Undo was over: done when the Vault is open again. */
function endOldRemoved(): void {
  for (const a of current ?? []) {
    if (!a.removedAt || a.ended || !signedIn(a) || ending.has(a.id) || Date.now() - Date.parse(a.removedAt) < undoMs) continue;
    try { const raw = S.readSecret(a.itemId).value; if (raw) endLater(a, raw); } catch { /* deleted for good */ }
  }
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
function loadModels(m: ProviderManifest, a: Added, key: string): Promise<ManifestModel[]> {
  const running = loading.get(m.id); if (running) return running;
  const run = withKey(m, a, key, listProviderModels).then(async (list) => {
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
  if (changesToAgree(a.agreed, rulesOf(m, true)).length) return kept?.list ?? []; // nothing goes out before the owner agreed
  const key = await keyOf(a);
  if (!key || key === 'locked') return kept?.list ?? [];
  const next = loadModels(m, a, key).catch(() => kept?.list ?? []);
  return kept ? kept.list : next;
}

// ---------------------------------------------------------------- what the screens see
function publicManifest(m: ProviderManifest) {
  return { summary: m.summary, maker: m.maker, version: m.version, updated: m.updated, website: m.website, supportUrl: m.supportUrl, statusUrl: m.statusUrl ?? null, keyPageUrl: m.api.auth.keyPageUrl ?? null, signIn: m.api.auth.signIn?.flow ?? null,
    privacy: m.privacy, pricing: { model: m.pricing.model, url: m.pricing.url }, capabilities: { tools: m.capabilities.tools, imageInput: m.capabilities.imageInput, reasoning: m.capabilities.reasoning } };
}
export interface ProviderView {
  id: string; name: string; state: ProviderState; /** How the owner is connected. */ way: 'key' | 'signin' | null; problem: string | null; changes: RuleChange[];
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
  const changes = m && a ? changesToAgree(a.agreed, rulesOf(m, true)) : [];
  let state: ProviderState = 'available';
  if (a && !m) state = 'gone';
  else if (a && !a.on) state = 'off';
  else if (a && changes.length) state = 'changed';
  else if (a) { const key = await keyOf(a); state = key === 'locked' ? 'locked' : key ? 'ready' : 'needs_key'; }
  const list = m && a && withModels && a.on ? await modelsOf(m, a) : [];
  return {
    id, name: m?.name ?? a!.name, state, way: a ? (signedIn(a) ? 'signin' : 'key') : null, problem: a?.problem ?? null, changes,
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
    for (const x of await modelsOf(m, a)) out.push({ id: `provider:${a.id}/${x.id}`, name: x.name, provider: 'provider', company: a.id, companyName: m.name, companyState: v.problem === 'provider_key_refused' || v.problem === 'provider_signin_ended' ? 'needs_key' as const : v.state, ...(a.favourites.includes(x.id) ? { favourite: true as const } : {}), size: '', available: true });
  }
  return out;
}

// ---------------------------------------------------------------- the owner's actions
export const refuse = (status: number, code: string, message: string): never => { throw new ProviderActionError(status, code, message); };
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
  if (!m.api.auth.keyPageUrl) return refuse(400, 'bad_input', 'This company takes no keys');
  const k = typeof key === 'string' ? key.trim() : '';
  if (k.length < 4 || k.length > 4000 || /[^\x21-\x7e]/.test(k)) return refuse(400, 'provider_key_refused', 'Paste the whole key');
  try { const r = await checkProviderKey(m, k); return r.problem ? { key: k, problem: r.problem } : { key: k }; }
  catch (err) { return refuse(err instanceof ProviderError && err.code === 'provider_key_refused' ? 400 : 502, err instanceof ProviderError ? err.code : 'provider_unreachable', 'The company did not accept this key'); }
}
const fieldsOf = (m: ProviderManifest, g: AgreedRules): Record<string, string> => (g.signIn === undefined ? { provider: m.id, site: siteOf(g) } : { site: siteOf(g) });
/** The key or sign-in goes into the item this company already has, or into a new one; the company alone gets the use of it. The item of the other way goes to the Trash. */
function putInVault(m: ProviderManifest, g: AgreedRules, value: string, itemId?: string): string {
  const kind = kindOf(g.signIn !== undefined), secret: Record<string, string> = kind === 'token' ? { value } : { key: value };
  let id = itemId;
  if (id) {
    try {
      const d = S.getDetails(id);
      if (d.received) id = undefined;
      else if (d.kind !== kind) { if (!d.trashedAt) S.trashItem(id, true); id = undefined; }
      else if (d.trashedAt) S.trashItem(id, false);
    } catch { id = undefined; }
  }
  if (id) S.editItem(id, { fields: fieldsOf(m, g), secret }); else id = S.addItem({ kind, name: m.name, fields: fieldsOf(m, g), secret }).id;
  G.setAgentGrant(id, vaultAgentOf(m.id), 'use');
  return id;
}
/** Saves the way the owner is connected now: the accepted key or sign-in in the Vault, the agreed rules, on. */
async function connect(m: ProviderManifest, by: string | Tokens, problem?: 'provider_no_credit' | null): Promise<ProviderView> {
  const { id } = m, signIn = typeof by !== 'string', value = signIn ? sealTokens(by) : by;
  await inLine(async () => {
    const list = await readAdded(), old = list.find((a) => a.id === id), agreed = rulesOf(m, signIn);
    clearTimeout(ending.get(id)); ending.delete(id);
    // From a sign-in to a key: the old sign-in ends at the company. A new sign-in replaces the old one there by itself.
    if (old && signedIn(old) && !signIn && !old.ended) { try { const raw = S.readSecret(old.itemId).value; if (raw) void endSignIn(old, raw); } catch { /* nothing kept */ } }
    letGo(id); access.delete(id);
    const next: Added = { id, name: m.name, on: true, itemId: putInVault(m, agreed, value, old?.itemId), agreed, addedAt: old?.addedAt ?? new Date().toISOString(), favourites: old?.favourites ?? [], ...(problem ? { problem } : {}) };
    await save([...list.filter((a) => a.id !== id), next]);
  });
  if (signIn && by.refresh) access.set(id, { from: value, token: by.access, exp: by.exp });
  refreshHeld();
  return (await viewOf(id, await need(id)))!;
}

/** Get and Turn on: the rules were read, the company accepted the key, the key is in the Vault. Nothing is saved before that. */
export async function turnOn(id: string, input: { version?: unknown; key?: unknown }): Promise<ProviderView> {
  const m = await manifestFor(id, input.version ?? null);
  openVault();
  const { key, problem } = await tryKey(m, input.key);
  openVault();
  models.delete(id);
  return connect(m, key, problem);
}
export async function changeKey(id: string, key: unknown): Promise<ProviderView> {
  const a = await need(id), m = await manifestFor(id);
  if (changesToAgree(a.agreed, rulesOf(m, true)).length) refuse(409, 'provider_changed', 'The company changed its rules. Read them first.');
  openVault();
  const checked = await tryKey(m, key);
  openVault();
  return connect(m, checked.key, checked.problem);
}
/** Before the company's page opens: the rules on the screen are the current ones and the Vault can take the sign-in. */
export async function readyToSignIn(id: string, version: unknown): Promise<ProviderManifest> {
  const m = await manifestFor(id, version ?? null), a = (await readAdded()).find((x) => x.id === id && !x.removedAt);
  if (!m.api.auth.signIn) refuse(400, 'bad_input', 'This company has no sign-in');
  if (a && changesToAgree(a.agreed, rulesOf(m, true)).length) refuse(409, 'provider_changed', 'The company changed its rules. Read them first.');
  openVault();
  return m;
}
/** The company's page allowed it. Like a key: one test message first, then the Vault, then on. */
export async function saveSignIn(id: string, m: ProviderManifest, t: Tokens): Promise<ProviderView> {
  await manifestFor(id, m.version);
  openVault();
  let problem: 'provider_no_credit' | null;
  try { ({ problem } = await checkProviderKey(asBearer(m), t.access)); }
  catch (err) { return refuse(502, err instanceof ProviderError ? (err.code === 'provider_key_refused' ? 'provider_signin_ended' : err.code) : 'provider_unreachable', 'The company did not accept the sign-in'); }
  openVault();
  models.delete(id);
  return connect(m, t, problem);
}
export async function setOn(id: string, on: boolean): Promise<ProviderView> {
  await need(id);
  await change(id, (a) => ({ ...a, on }));
  if (!on) forgetHeldKeys(id); else if (S.isUnlocked()) refreshHeld();
  return (await viewOf(id, await need(id)))!;
}
/** Agree to the changed rules. A new address also moves the key's item to it, so the Vault has to be open for that. */
export async function agree(id: string, version: unknown): Promise<ProviderView> {
  const a = await need(id), m = await manifestFor(id, version ?? null);
  const next = rulesOf(m, signedIn(a));
  if (siteOf(next) && siteOf(a.agreed) !== siteOf(next)) {
    openVault();
    try { S.editItem(a.itemId, { fields: fieldsOf(m, next) }); G.setAgentGrant(a.itemId, vaultAgentOf(id), 'use'); }
    catch { /* the item is gone: the company then asks for its key */ }
  }
  access.delete(id);
  await change(id, (x) => ({ ...x, name: m.name, agreed: rulesOf(m, signedIn(x)) }));
  if (S.isUnlocked()) refreshHeld();
  return (await viewOf(id, await need(id)))!;
}
/** Remove takes the key out of the Vault too (into its Trash), so Undo can bring both back. */
export async function remove(id: string): Promise<void> {
  const a = await need(id);
  openVault();
  const raw = signedIn(a) ? await keyOf(a) : null, removedAt = new Date().toISOString();
  forgetHeldKeys(id);
  await change(id, (x) => ({ ...x, on: false, removedAt }));
  if (raw && raw !== 'locked') endLater({ ...a, removedAt }, raw);
  try { S.trashItem(a.itemId, true); } catch { /* the owner already took it out */ }
}
export async function undoRemove(id: string): Promise<ProviderView> {
  const a = (await readAdded()).find((x) => x.id === id && x.removedAt) ?? refuse(404, 'not_found', 'Nothing to bring back');
  openVault();
  clearTimeout(ending.get(id)); ending.delete(id);
  try { S.trashItem(a.itemId, false); } catch { /* deleted for good: the company asks for its key */ }
  await change(id, ({ removedAt: _gone, ended, ...x }) => ({ ...x, on: true, ...(ended ? { problem: 'provider_signin_ended' as const } : {}) }));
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
export type StoreModelRefusal = 'provider_gone' | 'provider_off' | 'provider_changed' | 'provider_vault_locked' | 'provider_needs_key' | 'provider_signin_ended' | 'invalid_model';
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
  if (changesToAgree(a.agreed, rulesOf(m, true)).length) return no('provider_changed');
  const key = await keyOf(a);
  if (key === 'locked') return no('provider_vault_locked');
  if (!key) return no(signedIn(a) ? 'provider_signin_ended' : 'provider_needs_key');
  const info = (m.models.source === 'manifest' ? m.models.list! : (await keptModels(m.id))?.list ?? []).find((x) => x.id === parts.model);
  S.logUse({ itemId: a.itemId, agentId: vaultAgentOf(a.id), action: 'chat reply', how: 'auto' });
  return { ok: true, model: {
    company: a.id, companyName: m.name, model: parts.model, online: signedIn(a) ? { send: (body, signal) => withKey(m, a, key, (as, k) => providerRequest(as, k, '/chat/completions', body, signal)) } : onlineModel(m, key), tools: m.capabilities.tools && info?.tools !== false, images: m.capabilities.imageInput && info?.imageInput !== false,
    ...(info?.contextTokens ? { contextTokens: info.contextTokens } : {}), stallMs: { first: (m.limits?.firstTokenSeconds ?? 60) * 1000, idle: 60_000 },
  } };
}
/** After a reply: a refused key or an empty account stays visible in Settings until a reply works again. */
export async function noteReply(company: string, problem: ProviderProblem | null): Promise<void> {
  if (problem === null) await change(company, ({ problem: _old, ...a }) => a);
  else if (problem === 'provider_key_refused' || problem === 'provider_no_credit' || problem === 'provider_signin_ended') await change(company, (a) => ({ ...a, problem }));
}
/** Names for the Vault's "who may use this" list. */
export async function vaultNames(): Promise<Array<{ id: string; name: string }>> { return (await readAdded()).filter((a) => !a.removedAt).map((a) => ({ id: vaultAgentOf(a.id), name: a.name })); }
