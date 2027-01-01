/**
 * Girru Vault (VAULT-01, QSL-01 Q10): the owner's local secrets manager.
 *
 * Keys, from the outside in:
 *  - The Vault key (32 random bytes) is never stored in the clear. It is wrapped three ways,
 *    each with the shared gq1 envelope: by the owner's passphrase (Argon2id), by the recovery
 *    code (Argon2id; the code is shown once and never stored) and, when the owner turns on
 *    Touch ID, by a quick key that only the desktop app keeps (in the system keychain).
 *  - Every item has its own item key, wrapped by the Vault key. An item is two gq1 values
 *    under its item key: its details (name, kind, site, agents) and its secret fields. Both are
 *    bound to the Vault id and the item id, so a value moved to another item, another Vault or
 *    changed in any way does not open.
 *  - The agents that may use an item live inside its sealed details, so they cannot be added
 *    by writing to the file.
 *
 * While unlocked the Vault key and the item details are kept in this process only; secrets
 * are opened one at a time when used. The Vault locks after the owner's timeout (default
 * five minutes unused), on request and when the computer sleeps (the desktop app asks).
 * Nothing here logs a key, a passphrase, a code or a secret.
 */
import { providerApiHost } from '../llm/provider-registry.js';
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { dataPath } from '../config/data-root.js';
import { open, seal, SealingKey } from '../security/qsl/envelope.js';
import { decodePasswordKeyParams, derivePasswordKey, encodePasswordKeyParams, newPasswordKeyParams, type PasswordKeyParams } from '../security/qsl/password.js';
import { ALG } from '../security/qsl/algorithms.js';

export const VAULT_KINDS = ['login', 'aikey', 'card', 'ssh', 'database', 'note', 'token'] as const;
export type VaultKind = typeof VAULT_KINDS[number];
export type GrantMode = 'use' | 'ask';
/** The pseudo-agent for coding apps that reach Girru over MCP with the owner's session. */
export const MCP_AGENT = 'mcp';
export const LOCK_CHOICES = [1, 5, 15, 60, 0] as const; // minutes; 0 = when Girru closes

/** Which fields of each kind are secret (sealed apart, opened only when used). */
export const SECRET_FIELDS: Record<VaultKind, readonly string[]> = {
  login: ['password'], aikey: ['key'], card: ['number', 'code'], ssh: ['privateKey'],
  database: ['password'], note: ['text'], token: ['value'],
};
/** Plain detail fields of each kind (sealed with the details, shown in the inspector). */
export const DETAIL_FIELDS: Record<VaultKind, readonly string[]> = {
  login: ['site', 'user'], aikey: ['provider', 'site'], card: ['holder', 'expires'],
  ssh: ['host', 'user', 'publicKey'], database: ['engine', 'host', 'port', 'user', 'database'],
  note: [], token: ['site', 'expires'],
};

export interface Shared { to: string; canSee: boolean; version: number; at: string }
export interface Received { from: string; fromName: string; shareId: string; version: number; canSee: boolean; state: 'waiting' | 'kept' }
export interface ItemDetails {
  name: string; kind: VaultKind; fields: Record<string, string>; note: string;
  agents: Record<string, GrantMode>; createdAt: string; updatedAt: string;
  trashedAt: string | null; importedFrom: string | null; shared: Shared[]; received: Received | null;
}
export interface ItemView extends ItemDetails { id: string; hint: string }

interface StoredItem { key: string; details: string; secret: string }
interface VaultFile {
  v: 1; id: string; createdAt: string;
  kdf: string; passWrap: string;
  recKdf: string; recWrap: string; recCreatedAt: string;
  quickWrap: string | null; passAt: string;
  settings: { lockMinutes: number; lockOnSleep: boolean; touchId: boolean };
  identity: string | null; people: string | null; obs?:string|null;
  items: Record<string, StoredItem>;
}

export class VaultError extends Error {
  constructor(readonly code: 'no_vault' | 'exists' | 'locked' | 'wrong_passphrase' | 'wait' | 'weak_passphrase' | 'bad_code'
    | 'not_found' | 'bad_input' | 'damaged' | 'quick_expired' | 'refused' | 'not_allowed', message: string, readonly until?: number) {
    super(message); this.name = 'VaultError';
  }
}

// ---------------------------------------------------------------------------------- files
const dir = () => dataPath('vault');
const vaultFile = () => path.join(dir(), 'vault.json');
const triesFile = () => path.join(dir(), 'tries.json');
export const usesFile = () => path.join(dir(), 'uses.jsonl');
function writeAtomic(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, text, { mode: 0o600 });
  fs.renameSync(tmp, file);
}
function readVault(): VaultFile | null {
  let raw: string;
  try { raw = fs.readFileSync(vaultFile(), 'utf8'); } catch { return null; }
  const v = JSON.parse(raw) as VaultFile;
  if (!v || v.v !== 1 || typeof v.id !== 'string' || typeof v.passWrap !== 'string' || !v.items || typeof v.items !== 'object') throw new VaultError('damaged', 'The Vault file is damaged');
  return v;
}
function writeVault(v: VaultFile): void { writeAtomic(vaultFile(), JSON.stringify(v)); onWriteHooks.forEach((f) => { try { f(); } catch { /* ignore */ } }); }

// ------------------------------------------------------------------------- passphrases
let kdfOverride: Partial<Omit<PasswordKeyParams, 'salt'>> = {};
/** Tests only: cheaper Argon2id (never below the QSL minimum). */
export function setVaultKdfForTests(o: Partial<Omit<PasswordKeyParams, 'salt'>>): void { kdfOverride = o; }

const COMMON = new Set(['password', 'passwort', '123456789012', 'qwertyuiopas', 'iloveyou1234', 'correcthorsebatterystaple', 'girrugirrugirru', 'passwordpassword', 'letmeinletmein', 'adminadminadmin']);
/** Null when the passphrase is fine, else a plain reason. */
export function passphraseProblem(p: unknown): string | null {
  if (typeof p !== 'string') return 'Type a passphrase.';
  const s = p.normalize('NFC');
  if (s.length > 1024) return 'That passphrase is too long.';
  const words = s.trim().split(/[\s\-_.]+/).filter((w) => w.length >= 2);
  if (s.length < 12 && words.length < 4) return 'Use at least 12 characters or 4 words.';
  if (new Set(s.toLowerCase()).size < 5) return 'Use more different letters.';
  if (COMMON.has(s.toLowerCase().replace(/[\s\-_.]/g, ''))) return 'That passphrase is too common.';
  return null;
}

// Recovery code: the same look as the backup recovery code (24 characters, 6 groups of 4).
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export function normalizeVaultCode(input: unknown): string | null {
  if (typeof input !== 'string' || input.length > 80) return null;
  const s = input.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return s.length === 24 && [...s].every((c) => ALPHABET.includes(c)) ? s : null;
}
const newCode = () => Array.from({ length: 24 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
const formatCode = (s: string) => s.match(/.{4}/g)!.join('-');

async function wrapWith(secret: string, kdf: string, kid: string): Promise<SealingKey> {
  const k = await derivePasswordKey(secret, decodePasswordKeyParams(kdf));
  try { return new SealingKey(kid, k); } finally { k.fill(0); }
}
const vkScope = (vaultId: string, how: string) => ({ purpose: `vault.key.${how}`, context: [vaultId] as string[] });

// ------------------------------------------------------------------------- wrong tries
export const FREE_TRIES = 5;
export const FIRST_WAIT_MS = 15 * 60 * 1000;
function readTries(): { wrong: number; until: number | null } {
  try { const t = JSON.parse(fs.readFileSync(triesFile(), 'utf8')); return { wrong: Number.isSafeInteger(t.wrong) ? t.wrong : 0, until: Number.isSafeInteger(t.until) ? t.until : null }; }
  catch { return { wrong: 0, until: null }; }
}
function noteTry(ok: boolean, now: number): void {
  if (ok) { writeAtomic(triesFile(), JSON.stringify({ wrong: 0, until: null })); return; }
  const wrong = readTries().wrong + 1;
  const until = wrong >= FREE_TRIES ? now + Math.min(FIRST_WAIT_MS * 2 ** (wrong - FREE_TRIES), 24 * 3600_000) : null;
  writeAtomic(triesFile(), JSON.stringify({ wrong, until }));
}
function checkWait(now: number): void {
  const t = readTries();
  if (t.until !== null && t.until > now) throw new VaultError('wait', 'Too many tries. Try again later.', t.until);
}

// ------------------------------------------------------------------------- open state
interface Open { vk: SealingKey; vaultId: string; details: Map<string, ItemDetails>; lastUse: number }
let state: Open | null = null;
let clock: () => number = () => Date.now();
/** Tests only. */
export function setVaultClockForTests(fn: (() => number) | null): void { clock = fn ?? (() => Date.now()); }

const ikScope = (vaultId: string, id: string) => ({ purpose: 'vault.item-key', context: [vaultId, id] as string[] });
const detailScope = (vaultId: string, id: string) => ({ purpose: 'vault.item.details', context: [vaultId, id] as string[] });
const secretScope = (vaultId: string, id: string, kind: string) => ({ purpose: 'vault.item.secret', context: [vaultId, id, kind] as string[] });
const ITEM_ID = /^[A-Za-z0-9_-]{22}$/;
const ALLOW = [ALG.A256GCM];

function need(): Open {
  if (!state) throw new VaultError('locked', 'The Vault is locked');
  if (idleExpired(clock())) { lock(); throw new VaultError('locked', 'The Vault is locked'); }
  return state;
}
function itemKey(o: Open, id: string, s: StoredItem): SealingKey {
  if (!ITEM_ID.test(id)) throw new VaultError('damaged', 'An item is damaged');
  let raw: Buffer;
  try { raw = open(() => o.vk, s.key, { ...ikScope(o.vaultId, id), allow: ALLOW }); }
  catch { throw new VaultError('damaged', 'An item is damaged'); }
  try { return new SealingKey(`ik.${id}`, raw); } finally { raw.fill(0); }
}
function openDetails(o: Open, id: string, s: StoredItem): ItemDetails {
  const ik = itemKey(o, id, s);
  try { return JSON.parse(open(() => ik, s.details, { ...detailScope(o.vaultId, id), allow: ALLOW }).toString('utf8')) as ItemDetails; }
  catch { throw new VaultError('damaged', 'An item is damaged'); }
  finally { ik.destroy(); }
}
function loadAll(o: Open, v: VaultFile): void {
  o.details.clear();
  for (const [id, s] of Object.entries(v.items)) {
    try { o.details.set(id, openDetails(o, id, s)); } catch { /* a damaged item is left out; status reports it */ }
  }
}
export function damagedCount(): number {
  const v = readVault(); return v && state ? Object.keys(v.items).length - state.details.size : 0;
}

/** Marks the Vault as used now (the lock timer counts from here). */
export function touch(): void { if (state) state.lastUse = clock(); }
function lockMs(v: VaultFile | null): number { const m = v?.settings.lockMinutes ?? 5; return m > 0 ? m * 60_000 : Infinity; }
export function idleExpired(now: number): boolean {
  if (!state) return false;
  let v: VaultFile | null = null; try { v = readVault(); } catch { /* damaged: lock */ return true; }
  return now - state.lastUse >= lockMs(v);
}
/** Locks now: the Vault key and details leave memory. */
export function lock(): void {
  if (!state) return;
  state.vk.destroy(); state.details.clear(); state = null;
  onLockHooks.forEach((f) => { try { f(); } catch { /* ignore */ } });
}
const onLockHooks: Array<() => void> = [];
export function onLock(fn: () => void): void { onLockHooks.push(fn); }
/** Called by a timer: locks when the owner's timeout has passed. */
export function lockIfIdle(): boolean { if (state && idleExpired(clock())) { lock(); return true; } return false; }
export const isUnlocked = () => !!state && !idleExpired(clock());
export const vaultExists = () => { try { return !!readVault(); } catch { return true; } };

// ------------------------------------------------------------------------- setup and unlock
export async function setupVault(passphrase: unknown, opts: { touchId?: boolean } = {}): Promise<{ code: string; quickKey: string | null }> {
  if (vaultExists()) throw new VaultError('exists', 'A Vault already exists');
  const problem = passphraseProblem(passphrase);
  if (problem) throw new VaultError('weak_passphrase', problem);
  const id = randomBytes(16).toString('base64url');
  const vk = randomBytes(32);
  const now = new Date(clock()).toISOString();
  const kdf = encodePasswordKeyParams(newPasswordKeyParams(kdfOverride));
  const recKdf = encodePasswordKeyParams(newPasswordKeyParams(kdfOverride));
  const code = newCode();
  const pw = await wrapWith(passphrase as string, kdf, 'pass');
  const rc = await wrapWith(code, recKdf, 'rec');
  const v: VaultFile = {
    v: 1, id, createdAt: now, kdf, passWrap: seal(pw, vk, vkScope(id, 'pass')),
    recKdf, recWrap: seal(rc, vk, vkScope(id, 'rec')), recCreatedAt: now, quickWrap: null, passAt: now,
    settings: { lockMinutes: 5, lockOnSleep: true, touchId: false }, identity: null, people: null, items: {},
  };
  pw.destroy(); rc.destroy();
  writeVault(v);
  state = { vk: new SealingKey('vk', vk), vaultId: id, details: new Map(), lastUse: clock() };
  vk.fill(0);
  const quickKey = opts.touchId ? turnOnQuickUnlock() : null;
  return { code: formatCode(code), quickKey };
}

function openVk(v: VaultFile, k: SealingKey, how: string): Buffer {
  return open(() => k, how === 'pass' ? v.passWrap : how === 'rec' ? v.recWrap : v.quickWrap!, { ...vkScope(v.id, how), allow: ALLOW });
}
function enter(v: VaultFile, vk: Buffer): void {
  if (state) lock();
  state = { vk: new SealingKey('vk', vk), vaultId: v.id, details: new Map(), lastUse: clock() };
  vk.fill(0);
  loadAll(state, v);
  onUnlockHooks.forEach((f) => { try { f(); } catch { /* ignore */ } });
}
const onUnlockHooks: Array<() => void> = [];
/** Called each time the Vault was opened. */
export function onUnlock(fn: () => void): void { onUnlockHooks.push(fn); }
const onWriteHooks: Array<() => void> = [];
/** Called after an item, a grant or a setting was saved. */
export function onVaultWrite(fn: () => void): void { onWriteHooks.push(fn); }

export async function unlockVault(passphrase: unknown): Promise<void> {
  const v = readVault(); if (!v) throw new VaultError('no_vault', 'There is no Vault yet');
  const now = clock(); checkWait(now);
  if (typeof passphrase !== 'string' || !passphrase || passphrase.length > 1024) { noteTry(false, now); throw new VaultError('wrong_passphrase', 'That’s not the passphrase.'); }
  const k = await wrapWith(passphrase, v.kdf, 'pass');
  let vk: Buffer;
  try { vk = openVk(v, k, 'pass'); } catch { noteTry(false, now); checkWait(now); throw new VaultError('wrong_passphrase', 'That’s not the passphrase.'); }
  finally { k.destroy(); }
  noteTry(true, now);
  v.passAt = new Date(now).toISOString(); writeVault(v);
  enter(v, vk);
}

/** Touch ID: the desktop app hands back the quick key after the owner's fingerprint. The passphrase is asked once a week. */
export const QUICK_MAX_MS = 7 * 24 * 3600_000;
export function unlockQuick(quickKey: unknown): void {
  const v = readVault(); if (!v) throw new VaultError('no_vault', 'There is no Vault yet');
  const now = clock(); checkWait(now);
  if (!v.settings.touchId || !v.quickWrap) throw new VaultError('not_allowed', 'Touch ID is off');
  if (now - Date.parse(v.passAt) > QUICK_MAX_MS) throw new VaultError('quick_expired', 'Type the passphrase once this week.');
  if (typeof quickKey !== 'string' || !/^[0-9a-f]{64}$/.test(quickKey)) throw new VaultError('wrong_passphrase', 'Touch ID did not open the Vault');
  const raw = Buffer.from(quickKey, 'hex');
  const k = new SealingKey('quick', raw); raw.fill(0);
  let vk: Buffer;
  try { vk = openVk(v, k, 'quick'); } catch { noteTry(false, now); throw new VaultError('wrong_passphrase', 'Touch ID did not open the Vault'); }
  finally { k.destroy(); }
  noteTry(true, now);
  enter(v, vk);
}

/** Forgot the passphrase: the recovery code opens the Vault and a new passphrase replaces the old one. */
export async function recoverVault(codeInput: unknown, newPassphrase: unknown): Promise<void> {
  const v = readVault(); if (!v) throw new VaultError('no_vault', 'There is no Vault yet');
  const now = clock(); checkWait(now);
  const problem = passphraseProblem(newPassphrase); if (problem) throw new VaultError('weak_passphrase', problem);
  const code = normalizeVaultCode(codeInput);
  if (!code) { noteTry(false, now); throw new VaultError('bad_code', 'That is not a recovery code.'); }
  const k = await wrapWith(code, v.recKdf, 'rec');
  let vk: Buffer;
  try { vk = openVk(v, k, 'rec'); } catch { noteTry(false, now); checkWait(now); throw new VaultError('bad_code', 'The recovery code does not open this Vault.'); }
  finally { k.destroy(); }
  noteTry(true, now);
  await rewrapPass(v, vk, newPassphrase as string);
  v.quickWrap = null; // a forgotten passphrase also turns the old Touch ID key off
  writeVault(v);
  enter(v, vk);
}
async function rewrapPass(v: VaultFile, vk: Buffer, passphrase: string): Promise<void> {
  v.kdf = encodePasswordKeyParams(newPasswordKeyParams(kdfOverride));
  const k = await wrapWith(passphrase, v.kdf, 'pass');
  v.passWrap = seal(k, vk, vkScope(v.id, 'pass')); k.destroy();
  v.passAt = new Date(clock()).toISOString();
}
function vkBytes(o: Open): Buffer { return Buffer.from(o.vk.useForOpen()); }

export async function changePassphrase(oldPass: unknown, newPass: unknown): Promise<void> {
  const o = need(); const v = readVault()!;
  const problem = passphraseProblem(newPass); if (problem) throw new VaultError('weak_passphrase', problem);
  const now = clock(); checkWait(now);
  if (typeof oldPass !== 'string' || !oldPass) throw new VaultError('wrong_passphrase', 'That’s not the passphrase.');
  const k = await wrapWith(oldPass, v.kdf, 'pass');
  try { openVk(v, k, 'pass').fill(0); } catch { noteTry(false, now); throw new VaultError('wrong_passphrase', 'That’s not the passphrase.'); } finally { k.destroy(); }
  const vk = vkBytes(o);
  try { await rewrapPass(v, vk, newPass as string); } finally { vk.fill(0); }
  writeVault(v); touch();
}

/** Checks the owner again before a secret is shown on the page (passphrase or Touch ID quick key). */
export async function confirmOwner(proof: { passphrase?: unknown; quickKey?: unknown }): Promise<void> {
  need(); const v = readVault()!; const now = clock(); checkWait(now);
  if (typeof proof.quickKey === 'string' && v.quickWrap) {
    if (!/^[0-9a-f]{64}$/.test(proof.quickKey)) throw new VaultError('wrong_passphrase', 'Not confirmed');
    const raw = Buffer.from(proof.quickKey, 'hex'); const k = new SealingKey('quick', raw); raw.fill(0);
    try { openVk(v, k, 'quick').fill(0); return; } catch { noteTry(false, now); throw new VaultError('wrong_passphrase', 'Not confirmed'); } finally { k.destroy(); }
  }
  if (typeof proof.passphrase !== 'string' || !proof.passphrase) throw new VaultError('wrong_passphrase', 'That’s not the passphrase.');
  const k = await wrapWith(proof.passphrase, v.kdf, 'pass');
  try { openVk(v, k, 'pass').fill(0); noteTry(true, now); } catch { noteTry(false, now); throw new VaultError('wrong_passphrase', 'That’s not the passphrase.'); } finally { k.destroy(); }
}

export async function newRecoveryCode(): Promise<{ code: string; createdAt: string }> {
  const o = need(); const v = readVault()!;
  const code = newCode();
  v.recKdf = encodePasswordKeyParams(newPasswordKeyParams(kdfOverride));
  const k = await wrapWith(code, v.recKdf, 'rec');
  const vk = vkBytes(o);
  try { v.recWrap = seal(k, vk, vkScope(v.id, 'rec')); } finally { vk.fill(0); k.destroy(); }
  v.recCreatedAt = new Date(clock()).toISOString();
  writeVault(v); touch();
  return { code: formatCode(code), createdAt: v.recCreatedAt };
}

/** Turns Touch ID on: returns the quick key for the desktop keychain (once). */
export function turnOnQuickUnlock(): string {
  const o = need(); const v = readVault()!;
  const q = randomBytes(32); const k = new SealingKey('quick', q);
  const vk = vkBytes(o);
  try { v.quickWrap = seal(k, vk, vkScope(v.id, 'quick')); } finally { vk.fill(0); k.destroy(); }
  v.settings.touchId = true; writeVault(v);
  const hex = q.toString('hex'); q.fill(0);
  return hex;
}
export function turnOffQuickUnlock(): void {
  const v = readVault(); if (!v) throw new VaultError('no_vault', 'There is no Vault yet');
  v.quickWrap = null; v.settings.touchId = false; writeVault(v);
}

export function setLockSettings(s: { lockMinutes?: unknown; lockOnSleep?: unknown }): void {
  need(); const v = readVault()!;
  if (s.lockMinutes !== undefined) {
    // The stored values are our own constants, never the request's.
    const minutes = LOCK_CHOICES.find((m) => m === s.lockMinutes);
    if (minutes === undefined) throw new VaultError('bad_input', 'Pick 1, 5, 15 or 60 minutes, or when Girru closes');
    v.settings.lockMinutes = minutes;
  }
  if (s.lockOnSleep !== undefined) {
    if (typeof s.lockOnSleep !== 'boolean') throw new VaultError('bad_input', 'lockOnSleep is true or false');
    v.settings.lockOnSleep = s.lockOnSleep === true;
  }
  writeVault(v); touch();
}

/** Deletes the Vault (the owner typed the confirmation word in the app). */
export function deleteVault(confirmation: unknown): void {
  if (confirmation !== 'DELETE') throw new VaultError('bad_input', 'Type DELETE to start a new Vault');
  lock();
  fs.rmSync(dir(), { recursive: true, force: true });
}

export interface VaultStatus {
  exists: boolean; unlocked: boolean; lockMinutes: number; lockOnSleep: boolean; touchId: boolean;
  touchIdNeedsPassphrase: boolean; recoveryCreatedAt: string | null; waitUntil: string | null; damaged: number;
}
export function vaultStatus(): VaultStatus {
  let v: VaultFile | null = null;
  try { v = readVault(); } catch { return { exists: true, unlocked: false, lockMinutes: 5, lockOnSleep: true, touchId: false, touchIdNeedsPassphrase: false, recoveryCreatedAt: null, waitUntil: null, damaged: 1 }; }
  if (state && idleExpired(clock())) lock();
  const t = readTries(); const now = clock();
  return {
    exists: !!v, unlocked: !!state, lockMinutes: v?.settings.lockMinutes ?? 5, lockOnSleep: v?.settings.lockOnSleep ?? true,
    touchId: !!v?.settings.touchId && !!v.quickWrap, touchIdNeedsPassphrase: !!v && now - Date.parse(v.passAt) > QUICK_MAX_MS,
    recoveryCreatedAt: v?.recCreatedAt ?? null, waitUntil: t.until && t.until > now ? new Date(t.until).toISOString() : null,
    damaged: state && v ? Object.keys(v.items).length - state.details.size : 0,
  };
}

// ------------------------------------------------------------------------- items
const clean = (s: unknown, max: number) => (typeof s === 'string' ? s.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').slice(0, max) : '');
function cleanFields(kind: VaultKind, input: unknown, allowed: readonly string[], max: number): Record<string, string> {
  const out: Record<string, string> = {};
  const src = input && typeof input === 'object' && !Array.isArray(input) ? input as Record<string, unknown> : {};
  for (const k of Object.keys(src)) if (!allowed.includes(k)) throw new VaultError('bad_input', `${k} is not a field of this kind`);
  for (const k of allowed) { const val = kind === 'note' && k === 'text' ? clean(src[k], 200_000) : clean(src[k], max); if (val) out[k] = val; }
  return out;
}
/** Lower-case host name of a site field ("https://GitHub.com/login" → "github.com"), or ''. */
export function hostOf(site: string | undefined): string {
  if (!site) return '';
  try { return new URL(/^[a-z]+:\/\//i.test(site) ? site : `https://${site}`).hostname.toLowerCase(); } catch { return ''; }
}
export const providerHost = providerApiHost;
/** The one host this item may be sent to (exact match only). */
export function worksWithHost(d: ItemDetails): string {
  return hostOf(d.fields.site) || (d.kind === 'aikey' ? providerHost(d.fields.provider) : '') || (d.kind === 'ssh' || d.kind === 'database' ? (d.fields.host ?? '').toLowerCase() : '');
}
function hintOf(d: ItemDetails, secret: Record<string, string>): string {
  const s = secret[SECRET_FIELDS[d.kind][0]] ?? '';
  if (d.kind === 'card') return s ? `·· ${s.replace(/\D/g, '').slice(-4)}` : '';
  // A company's sign-in is kept as JSON: its last characters tell the owner nothing.
  if (d.kind === 'note' || d.kind === 'ssh' || !s || (d.kind === 'token' && s.startsWith('{'))) return '';
  return `…${s.slice(-3)}`;
}

function sealItem(o: Open, v: VaultFile, id: string, d: ItemDetails, secret: Record<string, string>, ik?: SealingKey): void {
  const fresh = !ik; const key = ik ?? SealingKey.generate(`ik.${id}`);
  try {
    let wrapped = v.items[id]?.key;
    if (fresh) { const raw = Buffer.from(key.useForOpen()); wrapped = seal(o.vk, raw, ikScope(o.vaultId, id)); raw.fill(0); }
    v.items[id] = { key: wrapped!, details: seal(key, JSON.stringify(d), detailScope(o.vaultId, id)), secret: seal(key, JSON.stringify(secret), secretScope(o.vaultId, id, d.kind)) };
  } finally { if (fresh) key.destroy(); }
}
function openSecret(o: Open, id: string, s: StoredItem, kind: string): Record<string, string> {
  const ik = itemKey(o, id, s);
  try { return JSON.parse(open(() => ik, s.secret, { ...secretScope(o.vaultId, id, kind), allow: ALLOW }).toString('utf8')); }
  catch { throw new VaultError('damaged', 'This item is damaged and can’t be opened'); }
  finally { ik.destroy(); }
}
function current(id: unknown): { o: Open; v: VaultFile; d: ItemDetails; s: StoredItem; id: string } {
  const o = need();
  if (typeof id !== 'string' || !ITEM_ID.test(id)) throw new VaultError('not_found', 'No such item');
  const v = readVault()!; const s = v.items[id]; const d = o.details.get(id);
  if (!s || !d) throw new VaultError('not_found', 'No such item');
  // The file may have changed since unlock: always check the stored details still open to the same item.
  const fresh = openDetails(o, id, s); o.details.set(id, fresh);
  return { o, v, d: fresh, s, id };
}

export interface ItemInput { name?: unknown; kind?: unknown; fields?: unknown; secret?: unknown; note?: unknown }
export function addItem(input: ItemInput, extra: Partial<Pick<ItemDetails, 'importedFrom' | 'agents' | 'received'>> = {}): ItemView {
  const o = need(); const v = readVault()!;
  if (!VAULT_KINDS.includes(input.kind as VaultKind)) throw new VaultError('bad_input', 'Pick a kind');
  const kind = input.kind as VaultKind;
  const name = clean(input.name, 120).trim(); if (!name) throw new VaultError('bad_input', 'Give the item a name');
  const fields = cleanFields(kind, input.fields, DETAIL_FIELDS[kind], 500);
  const secret = cleanFields(kind, input.secret, SECRET_FIELDS[kind], 20_000);
  if (!Object.keys(secret).length) throw new VaultError('bad_input', 'Fill in the secret');
  const now = new Date(clock()).toISOString();
  const agents: Record<string, GrantMode> = kind === 'card' ? {} : { ...(extra.agents ?? {}) };
  const d: ItemDetails = { name, kind, fields, note: clean(input.note, 4000), agents, createdAt: now, updatedAt: now, trashedAt: null, importedFrom: extra.importedFrom ?? null, shared: [], received: extra.received ?? null };
  const id = randomBytes(16).toString('base64url');
  sealItem(o, v, id, d, secret);
  writeVault(v); o.details.set(id, d); touch();
  return { ...d, id, hint: hintOf(d, secret) };
}
export function editItem(id: unknown, input: ItemInput): ItemView {
  const c = current(id);
  const d = { ...c.d };
  if (input.name !== undefined) { d.name = clean(input.name, 120).trim(); if (!d.name) throw new VaultError('bad_input', 'Give the item a name'); }
  if (input.fields !== undefined) {
    const next = cleanFields(d.kind, input.fields, DETAIL_FIELDS[d.kind], 500);
    // A can-use-only shared item keeps the sharer's site and user: changing them could send the secret elsewhere.
    if (d.received && !d.received.canSee && JSON.stringify(next) !== JSON.stringify(d.fields)) throw new VaultError('not_allowed', 'A shared item is changed by the person who shared it');
    // Where the secret goes changed: agents given this item must be given it again.
    if (worksWithHost({ ...d, fields: next }) !== worksWithHost(d) || (next.host ?? '') !== (d.fields.host ?? '') || (next.user ?? '') !== (d.fields.user ?? '')) d.agents = {};
    d.fields = next;
  }
  if (input.note !== undefined) d.note = clean(input.note, 4000);
  let secret = openSecret(c.o, c.id, c.s, d.kind);
  if (input.secret !== undefined) {
    if (d.received && !d.received.canSee) throw new VaultError('not_allowed', 'A shared item is changed by the person who shared it');
    const next = cleanFields(d.kind, input.secret, SECRET_FIELDS[d.kind], 20_000);
    secret = { ...secret, ...next };
  }
  d.updatedAt = new Date(clock()).toISOString();
  const ik = itemKey(c.o, c.id, c.s);
  try { sealItem(c.o, c.v, c.id, d, secret, ik); } finally { ik.destroy(); }
  writeVault(c.v); c.o.details.set(c.id, d); touch();
  return { ...d, id: c.id, hint: hintOf(d, secret) };
}
/** Saves new details for an item (agents, sharing); the secret is kept as it is. */
export function saveDetails(id: string, d: ItemDetails): void {
  const c = current(id);
  const secret = openSecret(c.o, c.id, c.s, c.d.kind);
  const ik = itemKey(c.o, c.id, c.s);
  try { sealItem(c.o, c.v, c.id, d, secret, ik); } finally { ik.destroy(); }
  writeVault(c.v); c.o.details.set(c.id, d); touch();
}
/** Stop sharing: the item gets a new item key, so older copies can't open what comes next. */
export function rotateItemKey(id: string): void {
  const c = current(id);
  const secret = openSecret(c.o, c.id, c.s, c.d.kind);
  delete c.v.items[c.id];
  sealItem(c.o, c.v, c.id, c.d, secret);
  writeVault(c.v); touch();
}
export function trashItem(id: unknown, trashed: boolean): ItemView {
  const c = current(id);
  const d = { ...c.d, trashedAt: trashed ? new Date(clock()).toISOString() : null };
  saveDetails(c.id, d);
  return viewOf(c.id, d);
}
export function deleteItemForever(id: unknown): void {
  const c = current(id);
  if (!c.d.trashedAt) throw new VaultError('bad_input', 'Move it to the Trash first');
  delete c.v.items[c.id]; writeVault(c.v); c.o.details.delete(c.id); touch();
}
function viewOf(id: string, d: ItemDetails): ItemView {
  let hint = '';
  try { const c = current(id); hint = hintOf(d, openSecret(c.o, c.id, c.s, d.kind)); } catch { /* keep empty */ }
  return { ...d, id, hint };
}
export function listItems(): ItemView[] {
  const o = need(); // a list refresh (the page polls it) is not use: it must not keep the Vault open
  const v = readVault()!;
  return [...o.details.entries()].map(([id, d]) => {
    let hint = '';
    try { hint = hintOf(d, openSecret(o, id, v.items[id], d.kind)); } catch { /* damaged */ }
    return { ...d, id, hint };
  }).sort((a, b) => a.name.localeCompare(b.name));
}
export function getItem(id: unknown): ItemView { const c = current(id); return viewOf(c.id, c.d); }
export function getDetails(id: unknown): ItemDetails { return current(id).d; }
/** The secret fields of one item. Callers decide who may receive them (the owner's page, a granted use). */
export function readSecret(id: unknown): Record<string, string> {
  const c = current(id); touch();
  return openSecret(c.o, c.id, c.s, c.d.kind);
}

/** Writes a new secret into one item, also while the Vault is locked. */
export interface SecretKeeper { save(secret: Record<string, string>): boolean; drop(): void }
/**
 * For a sign-in that the other side renews: the new one replaces the old one, which stops working, and
 * that can happen after the idle lock. The keeper holds this one item's key and nothing else, so it can
 * neither read nor change another item. It stops when the item is in the Trash, deleted or has a new key.
 */
export function secretKeeper(id: unknown): SecretKeeper {
  const c = current(id), ik = itemKey(c.o, c.id, c.s), vaultId = c.o.vaultId, wrapped = c.s.key, kind = c.d.kind;
  return {
    save(input) {
      const secret = cleanFields(kind, input, SECRET_FIELDS[kind], 20_000);
      try {
        const v = readVault(), s = v?.items[c.id];
        if (!v || !s || v.id !== vaultId || s.key !== wrapped) return false;
        const d = JSON.parse(open(() => ik, s.details, { ...detailScope(vaultId, c.id), allow: ALLOW }).toString('utf8')) as ItemDetails;
        if (d.trashedAt) return false;
        v.items[c.id] = { ...s, secret: seal(ik, JSON.stringify(secret), secretScope(vaultId, c.id, kind)) };
        writeVault(v);
        return true;
      } catch { return false; }
    },
    drop() { ik.destroy(); },
  };
}

// ------------------------------------------------------------------------- sealed extras (identity, people)
export function readSealedExtra(which: 'identity' | 'people' | 'obs'): string | null {
  const o = need(); const v = readVault()!; const text = v[which];
  if (!text) return null;
  try { return open(() => o.vk, text, { purpose: `vault.${which}`, context: [o.vaultId], allow: ALLOW }).toString('utf8'); }
  catch { throw new VaultError('damaged', `The Vault ${which} is damaged`); }
}
export function writeSealedExtra(which: 'identity' | 'people' | 'obs', plain: string): void {
  const o = need(); const v = readVault()!;
  v[which] = seal(o.vk, plain, { purpose: `vault.${which}`, context: [o.vaultId] });
  writeVault(v);
}
/** Whether something is kept there, also while the Vault is locked. Never what it is. */
export function hasSealedExtra(which: 'identity' | 'people' | 'obs'): boolean { try { return !!readVault()?.[which]; } catch { return false; } }
export const vaultIdNow = () => need().vaultId;

// ------------------------------------------------------------------------- use log
export interface UseEntry { at: string; itemId: string; agentId: string; action: string; how: 'auto' | 'once' | 'always' | 'denied' | 'owner' | 'see' | 'refused' | 'waiting' }
export function logUse(e: Omit<UseEntry, 'at'>): void {
  // Every caller logs an item that exists: the id written is the Vault's own key for it, never the caller's text.
  let items: Record<string, StoredItem> = {}; try { items = readVault()?.items ?? {}; } catch { /* damaged: nothing to log against */ }
  const itemId = Object.keys(items).find((k) => k === e.itemId);
  if (!itemId) return;
  fs.mkdirSync(dir(), { recursive: true, mode: 0o700 });
  fs.appendFileSync(usesFile(), JSON.stringify({ at: new Date(clock()).toISOString(), ...e, itemId, action: clean(e.action, 120) }) + '\n', { mode: 0o600 });
}
export function readUses(itemId?: string, limit = 200): UseEntry[] {
  let lines: string[] = [];
  try { lines = fs.readFileSync(usesFile(), 'utf8').trim().split('\n'); } catch { return []; }
  const out: UseEntry[] = [];
  for (let i = lines.length - 1; i >= 0 && out.length < limit; i--) {
    try { const e = JSON.parse(lines[i]) as UseEntry; if (!itemId || e.itemId === itemId) out.push(e); } catch { /* skip */ }
  }
  return out;
}

/** Constant-time compare for short tokens. */
export function sameToken(a: string, b: string): boolean {
  const x = createHash('sha256').update(a).digest(), y = createHash('sha256').update(b).digest();
  return timingSafeEqual(x, y);
}
