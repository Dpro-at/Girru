/**
 * Registering the girru-memory MCP server in a CLI's own config file
 * (MEM-BRIDGE-01). Three steps, each one an owner action:
 *
 *   preview   the exact new file text (and a diff of the server entry); nothing written
 *   apply     only with the preview hash and confirm: the original file is copied
 *             first (0600, Girru data folder), then the new text replaces it atomically
 *   undo      restores the backup byte for byte when the file is still exactly what
 *             Girru wrote; if the CLI changed the file since, only Girru's entry is
 *             taken out and everything else the CLI wrote stays
 *
 * Formats (official docs, 2026-10-21): JSON `mcpServers` for Claude Code
 * (~/.claude.json, user scope, `type: "stdio"`), Gemini CLI (settings.json)
 * and Antigravity (mcp_config.json); TOML `[mcp_servers.<name>]` for Codex.
 * With P7 also Cursor (~/.cursor/mcp.json) and GitHub Copilot CLI
 * (~/.copilot/mcp-config.json, `type: "local"`), and every write goes through
 * the one safe file writer, rooted at the config's own folder.
 * The TOML table goes between Girru's comment markers so undo can find it.
 * No token or secret is ever written: the server fetches its own token from
 * the backend at start (auth.ts).
 */
import fs from 'node:fs';
import { readRegularFile } from './regular-file.js';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { dataPath } from '../../config/data-root.js';
import { CLIENT_NAMES, clientConfigFile, LEGACY_SERVER_NAME, launchReady, SERVER_NAME, serverLaunch, type BridgeClient, type BridgeEnv, type ServerLaunch } from './clients.js';
import { addRegistration, getRegistration, listRegistrations, markUndone, type Registration } from './store.js';
import { storeP7Enabled } from '../../services/store-p7.js';
import { safeWriteAt } from '../../services/safe-file.js';

export class RegistrationError extends Error {
  constructor(message: string, readonly status = 400, readonly code = 'invalid_request') { super(message); }
}

const MAX_CONFIG_BYTES = 8 * 1024 * 1024;
const TOML_START = `# >>> ${SERVER_NAME} (managed by Girru; Girru's undo removes this block)`;
const TOML_END = `# <<< ${SERVER_NAME}`;
/** The block Girru wrote under the old name (before 1.7); only the start line's prefix is fixed. */
const LEGACY_TOML_START = `# >>> ${LEGACY_SERVER_NAME} (`;
const LEGACY_TOML_END = `# <<< ${LEGACY_SERVER_NAME}`;
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');

export interface RegistrationPreview {
  client: BridgeClient;
  name: string;
  configPath: string;
  action: 'create' | 'update' | 'unchanged' | 'conflict';
  reason?: string;
  /** The server entry Girru adds (no secret in it). */
  entry: Record<string, unknown>;
  /** Server entry before (-) and after (+). */
  diff: string;
  beforeSha256: string | null;
  afterSha256: string | null;
  previewHash: string;
  warnings: string[];
}

function readConfig(file: string): { bytes: Buffer | null; mode: number | null; problem?: string } {
  try { return readRegularFile(path.dirname(file), path.basename(file), MAX_CONFIG_BYTES); }
  catch (e: any) {
    return e.code === 'ENOENT' ? { bytes: null, mode: null } : { bytes: null, mode: null, problem: 'is unreadable, changed, oversized or not a regular file' };
  }
}

function jsonEntry(client: BridgeClient, l: ServerLaunch): Record<string, unknown> {
  if (client === 'claude-code') return { type: 'stdio', command: l.command, args: l.args, env: l.env };
  if (client === 'gemini-cli') return { command: l.command, args: l.args, env: l.env, timeout: 30000, trust: false };
  if (client === 'copilot') return { type: 'local', command: l.command, args: l.args, env: l.env, tools: ['*'] };
  return { command: l.command, args: l.args, env: l.env };
}

const indentOf = (text: string): string | number => { const m = text.match(/^\{\s*\n([ \t]+)"/); return m ? m[1] : 2; };

function jsonPlan(text: string | null, entry: Record<string, unknown>): { after: string; before: unknown } {
  let obj: any = {};
  if (text !== null && text.trim()) {
    try { obj = JSON.parse(text); } catch { throw new RegistrationError('The config file is not plain JSON (comments or a syntax error); add the server by hand or fix the file first', 409, 'config_unparsable'); }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new RegistrationError('The config file is not a JSON object', 409, 'config_unparsable');
  }
  const servers = obj.mcpServers;
  if (servers !== undefined && (!servers || typeof servers !== 'object' || Array.isArray(servers))) throw new RegistrationError('"mcpServers" in the config file is not an object', 409, 'config_unparsable');
  const before = servers?.[SERVER_NAME] ?? (ownLegacy(servers?.[LEGACY_SERVER_NAME]) ? servers[LEGACY_SERVER_NAME] : undefined);
  const kept = { ...(servers ?? {}) };
  // The entry Girru wrote under the old name goes, so the memory server is never listed twice.
  if (ownLegacy(kept[LEGACY_SERVER_NAME])) delete kept[LEGACY_SERVER_NAME];
  const next = { ...obj, mcpServers: { ...kept, [SERVER_NAME]: entry } };
  const after = JSON.stringify(next, null, text ? indentOf(text) : 2) + (text === null || text.endsWith('\n') ? '\n' : '');
  return { after, before };
}

/** True for an old-name entry that starts Girru's own stdio script; any other server with that name is the owner's. */
function ownLegacy(v: unknown): boolean {
  const args = (v as { args?: unknown } | null)?.args;
  return Array.isArray(args) && scriptsIn(args).length > 0;
}

const tomlString = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\u0000-\u001f\u007f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)}"`;

export function tomlBlock(l: ServerLaunch): string {
  return [TOML_START, `[mcp_servers.${SERVER_NAME}]`, `command = ${tomlString(l.command)}`, `args = [${l.args.map(tomlString).join(', ')}]`, 'startup_timeout_sec = 20', '',
    `[mcp_servers.${SERVER_NAME}.env]`, ...Object.entries(l.env).map(([k, v]) => `${k} = ${tomlString(v)}`), TOML_END].join('\n');
}

function tomlRange(text: string, start = TOML_START, end = TOML_END, name = SERVER_NAME): { start: number; end: number } | null {
  const s = text.indexOf(start), e = text.indexOf(end);
  if (s < 0 && e < 0) return null;
  if (s < 0 || e < s || text.indexOf(start, s + 1) >= 0) throw new RegistrationError(`Girru's markers in the Codex config are broken; remove the ${name} block by hand`, 409, 'markers_broken');
  return { start: s, end: e + end.length };
}
const legacyTomlRange = (text: string) => tomlRange(text, LEGACY_TOML_START, LEGACY_TOML_END, LEGACY_SERVER_NAME);

/**
 * Girru's own old-name entry in a Codex config: its marked block, or its bare tables
 * when Codex rewrote the file without comments (only when they start Girru's stdio script).
 */
function ownLegacyTomlRange(text: string): { start: number; end: number } | null {
  const marked = legacyTomlRange(text);
  if (marked) return marked;
  const bare = bareTomlRange(text, LEGACY_SERVER_NAME);
  return bare && tomlScripts(text.slice(bare.start, bare.end)).length > 0 ? bare : null;
}
/** The stdio script paths named in a piece of a Codex config. */
const tomlScripts = (piece: string): string[] => [...piece.matchAll(/"((?:[^"\\]|\\.)*)"|'([^']*)'/g)].map((m) => m[2] ?? m[1].replace(/\\(.)/g, '$1')).filter((a) => /mcp-stdio\.(ts|js)$/.test(a));

/** The text without Girru's old-name block (and the blank line before it). */
function withoutLegacyToml(text: string): { text: string; removed: string | null } {
  const r = ownLegacyTomlRange(text);
  if (!r) return { text, removed: null };
  let start = r.start, end = r.end;
  if (text[end] === '\n') end++;
  if (start >= 2 && text.slice(start - 2, start) === '\n\n') start--;
  return { text: text.slice(0, start) + text.slice(end), removed: text.slice(r.start, r.end) };
}

const serverTable = (name: string) => new RegExp(`^[ \\t]*\\[[ \\t]*mcp_servers[ \\t]*\\.[ \\t]*(?:"${name}"|'${name}'|${name})[ \\t]*[\\].]`);
const TABLE_HEADER = /^[ \t]*\[/;

/**
 * The memory server's tables in a Codex config written without Girru's markers
 * (Codex rewrites config.toml and drops comments): from the first
 * `[mcp_servers.girru-memory…]` header to the next other table. Null when
 * there is none, or when other tables sit between its parts.
 */
function bareTomlRange(text: string, name: string = SERVER_NAME): { start: number; end: number } | null {
  const SERVER_TABLE = serverTable(name);
  const lines = text.split('\n');
  let offset = 0, start = -1, end = -1, closed = false;
  for (const line of lines) {
    const next = offset + line.length + 1;
    if (SERVER_TABLE.test(line)) {
      if (closed) return null;
      if (start < 0) start = offset;
      end = Math.min(next, text.length);
    } else if (start >= 0 && TABLE_HEADER.test(line)) closed = true;
    else if (start >= 0 && !closed) end = Math.min(next, text.length);
    offset = next;
  }
  if (start < 0) return null;
  while (end > start && /\s/.test(text[end - 1])) end--;
  return { start, end };
}

/** The arguments of a memory server entry that name its stdio script. */
const scriptsIn = (args: unknown[]): string[] => args.filter((a): a is string => typeof a === 'string' && /mcp-stdio\.(ts|js)$/.test(a));

/**
 * True when the config has a memory server entry whose stdio script is gone
 * (a removed copy of the app, or an old source folder): the coding app then
 * starts a server that no longer exists, so the entry may be written again.
 * An entry that starts something else, or a script that still exists, is not stale.
 */
export function staleEntry(client: BridgeClient, where: BridgeEnv = {}): boolean {
  const cur = readConfig(clientConfigFile(client, where));
  if (cur.problem || !cur.bytes) return false;
  const text = cur.bytes.toString('utf8');
  let scripts: string[];
  if (client === 'codex') {
    let range: { start: number; end: number } | null;
    try { range = tomlRange(text) ?? ownLegacyTomlRange(text) ?? bareTomlRange(text); } catch { return false; }
    if (!range) return false;
    scripts = tomlScripts(text.slice(range.start, range.end));
  } else {
    let obj: any;
    try { obj = JSON.parse(text); } catch { return false; }
    const args = (obj?.mcpServers?.[SERVER_NAME] ?? obj?.mcpServers?.[LEGACY_SERVER_NAME])?.args;
    scripts = Array.isArray(args) ? scriptsIn(args) : [];
  }
  return scripts.length > 0 && scripts.every((f) => path.isAbsolute(f) && !fs.existsSync(f));
}

/**
 * True when the config still has Girru's own entry under the old name (dpro-memory,
 * before 1.7) and none under the new one: the next automatic connection writes the
 * new name in its place. An owner's own server that happens to use the old name is not counted.
 */
export function legacyEntry(client: BridgeClient, where: BridgeEnv = {}): boolean {
  const cur = readConfig(clientConfigFile(client, where));
  if (cur.problem || !cur.bytes) return false;
  const text = cur.bytes.toString('utf8');
  if (client === 'codex') {
    try { return !tomlRange(text) && !bareTomlRange(text) && ownLegacyTomlRange(text) !== null; } catch { return false; }
  }
  let obj: any;
  try { obj = JSON.parse(text); } catch { return false; }
  return obj?.mcpServers?.[SERVER_NAME] === undefined && ownLegacy(obj?.mcpServers?.[LEGACY_SERVER_NAME]);
}

function tomlPlan(text: string | null, l: ServerLaunch, replaceStale = false): { after: string; before: string | null } {
  const legacy = withoutLegacyToml(text ?? '');
  const cur = legacy.text;
  const block = tomlBlock(l);
  const range = tomlRange(cur);
  if (range) return { after: cur.slice(0, range.start) + block + cur.slice(range.end), before: cur.slice(range.start, range.end) };
  // Girru's old-name block is replaced by the new one at its place.
  if (legacy.removed !== null) {
    const at = (text ?? '').indexOf(legacy.removed);
    const head = (text ?? '').slice(0, at), tail = (text ?? '').slice(at + legacy.removed.length);
    return { after: head + block + tail, before: legacy.removed };
  }
  // A stale entry Codex rewrote without the markers is replaced in place; any other own entry stays the owner's.
  const bare = replaceStale ? bareTomlRange(cur) : null;
  if (bare) return { after: cur.slice(0, bare.start) + block + cur.slice(bare.end), before: cur.slice(bare.start, bare.end) };
  const outside = new RegExp(`^\\s*\\[\\s*mcp_servers\\s*\\.\\s*(?:"${SERVER_NAME}"|'${SERVER_NAME}'|${SERVER_NAME})\\s*[\\].]`, 'm');
  if (outside.test(cur)) throw new RegistrationError(`The Codex config already has its own "${SERVER_NAME}" server; remove or rename it first`, 409, 'name_taken');
  return { after: `${cur}${cur && !cur.endsWith('\n') ? '\n' : ''}${cur ? '\n' : ''}${block}\n`, before: null };
}

const linesOf = (prefix: string, v: unknown) => (v === undefined || v === null ? [] : (typeof v === 'string' ? v : JSON.stringify(v, null, 2)).split('\n').map((x) => `${prefix}${x}`));

type Plan = RegistrationPreview & { after: string | null };

/**
 * The exact change for one CLI; nothing is written. The whole new file text
 * stays on the server (a CLI config can hold other servers' keys); the
 * preview shows the server entry and the hashes of the file before/after.
 */
export function previewRegistration(client: BridgeClient, where: BridgeEnv = {}, launch?: ServerLaunch): RegistrationPreview {
  const { after: _, ...p } = planRegistration(client, where, launch);
  return p;
}

function planRegistration(client: BridgeClient, where: BridgeEnv = {}, launch: ServerLaunch = serverLaunch(client)): Plan {
  const configPath = clientConfigFile(client, where);
  const warnings: string[] = [];
  if (!launchReady(launch)) warnings.push('The girru-memory server entry file was not found in this install; build the backend first.');
  const entry = client === 'codex' ? { command: launch.command, args: launch.args, env: launch.env, startup_timeout_sec: 20 } : jsonEntry(client, launch);
  const base = { client, name: CLIENT_NAMES[client], configPath, entry, warnings };
  const cur = readConfig(configPath);
  const conflict = (reason: string): Plan => ({ ...base, action: 'conflict', reason, diff: '', after: null, beforeSha256: cur.bytes ? sha(cur.bytes) : null, afterSha256: null, previewHash: sha(JSON.stringify([client, configPath, 'conflict', reason])) });
  if (cur.problem) return conflict(`${configPath} ${cur.problem}`);
  const text = cur.bytes === null ? null : cur.bytes.toString('utf8');
  let after: string; let before: unknown;
  try {
    ({ after, before } = client === 'codex' ? tomlPlan(text, launch, staleEntry(client, where)) : jsonPlan(text, entry));
  } catch (err) {
    if (err instanceof RegistrationError) return conflict(err.message);
    throw err;
  }
  const beforeSha256 = cur.bytes ? sha(cur.bytes) : null;
  const afterSha256 = sha(after);
  const action = text === null ? 'create' : beforeSha256 === afterSha256 ? 'unchanged' : 'update';
  const diff = action === 'unchanged' ? '' : [...linesOf('-', before), ...linesOf('+', client === 'codex' ? tomlBlock(launch) : entry)].join('\n');
  return { ...base, action, diff, after, beforeSha256, afterSha256, previewHash: sha(JSON.stringify([client, configPath, beforeSha256, afterSha256])) };
}

function backupDir(): string {
  const dir = dataPath('memory-bridge', 'backups');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

function writeAtomic(file: string, data: Buffer | string, mode: number): void {
  if (storeP7Enabled()) {
    // SEC2-6: no links, atomic, re-checked; a config may be larger than a project file.
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    safeWriteAt(path.dirname(file), path.basename(file), data, { mode, maxBytes: MAX_CONFIG_BYTES });
    return;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${randomUUID()}.tmp`);
  fs.writeFileSync(tmp, data, { flag: 'wx', mode });
  try { fs.chmodSync(tmp, mode); fs.renameSync(tmp, file); } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
}

/** Writes the previewed change after the owner's confirm; the original is backed up first. */
export async function applyRegistration(ownerId: string, client: BridgeClient, input: { previewHash?: unknown; confirm?: unknown }, where: BridgeEnv = {}, launch?: ServerLaunch): Promise<{ registration: Registration | null; preview: RegistrationPreview }> {
  if (input.confirm !== true) throw new RegistrationError('Send confirm: true after reviewing the preview', 400, 'confirm_required');
  const { after, ...p } = planRegistration(client, where, launch);
  if (typeof input.previewHash !== 'string' || input.previewHash !== p.previewHash) throw new RegistrationError('The config file changed since the preview; preview again', 409, 'preview_stale');
  if (p.action === 'conflict') throw new RegistrationError(p.reason ?? 'conflict', 409, 'conflict');
  if (p.action === 'unchanged') return { registration: null, preview: p };
  const cur = readConfig(p.configPath);
  if ((cur.bytes ? sha(cur.bytes) : null) !== p.beforeSha256) throw new RegistrationError('The config file changed since the preview; preview again', 409, 'preview_stale');
  let backupPath: string | null = null;
  if (cur.bytes) {
    backupPath = path.join(backupDir(), `${client}-${Date.now()}-${randomUUID().slice(0, 8)}.bak`);
    fs.writeFileSync(backupPath, cur.bytes, { flag: 'wx', mode: 0o600 });
  }
  writeAtomic(p.configPath, after!, cur.mode ?? 0o600);
  const registration = await addRegistration(ownerId, { client, configPath: p.configPath, backupPath, existed: cur.bytes !== null, beforeSha256: p.beforeSha256, afterSha256: p.afterSha256! });
  return { registration, preview: p };
}

/** Only Girru's entry taken out of the current text (the CLI changed the file after Girru wrote it). */
function withoutEntry(client: BridgeClient, text: string): string {
  if (client === 'codex') {
    text = withoutLegacyToml(text).text;
    const r = tomlRange(text);
    if (!r) return text;
    let start = r.start, end = r.end;
    if (text[end] === '\n') end++;
    if (start >= 2 && text.slice(start - 2, start) === '\n\n') start--;
    return text.slice(0, start) + text.slice(end);
  }
  let obj: any;
  try { obj = JSON.parse(text); } catch { throw new RegistrationError(`The config file is no longer plain JSON; remove the ${SERVER_NAME} entry by hand`, 409, 'config_unparsable'); }
  if (!obj?.mcpServers || !(SERVER_NAME in obj.mcpServers || ownLegacy(obj.mcpServers[LEGACY_SERVER_NAME]))) return text;
  const { [SERVER_NAME]: _, ...rest } = obj.mcpServers;
  if (ownLegacy(rest[LEGACY_SERVER_NAME])) delete rest[LEGACY_SERVER_NAME];
  const next = { ...obj, mcpServers: rest };
  if (!Object.keys(rest).length) delete next.mcpServers;
  return JSON.stringify(next, null, indentOf(text)) + (text.endsWith('\n') ? '\n' : '');
}

export interface UndoResult { registration: Registration; mode: 'restored' | 'entry-removed' | 'already-gone' }

/** Undo an applied registration. */
export async function undoRegistration(ownerId: string, id: string): Promise<UndoResult> {
  const reg = await getRegistration(ownerId, id);
  if (!reg) throw new RegistrationError('Not found', 404, 'not_found');
  if (reg.status === 'undone') throw new RegistrationError('This registration was already undone', 409, 'already_undone');
  const cur = readConfig(reg.configPath);
  if (cur.problem) throw new RegistrationError(`${reg.configPath} ${cur.problem}`, 409, 'conflict');
  let mode: UndoResult['mode'];
  if (cur.bytes && sha(cur.bytes) === reg.afterSha256) {
    if (reg.existed) {
      if (!reg.backupPath) throw new RegistrationError('The backup is missing', 409, 'backup_missing');
      const backup = fs.readFileSync(reg.backupPath);
      if (reg.beforeSha256 && sha(backup) !== reg.beforeSha256) throw new RegistrationError('The backup does not match the original; nothing restored', 409, 'backup_changed');
      writeAtomic(reg.configPath, backup, cur.mode ?? 0o600);
    } else {
      fs.rmSync(reg.configPath);
    }
    mode = 'restored';
  } else if (cur.bytes) {
    const text = cur.bytes.toString('utf8');
    const next = withoutEntry(reg.client, text);
    if (next === text) mode = 'already-gone';
    else { writeAtomic(reg.configPath, next, cur.mode ?? 0o600); mode = 'entry-removed'; }
  } else {
    mode = 'already-gone';
  }
  await markUndone(ownerId, id);
  return { registration: (await getRegistration(ownerId, id))!, mode };
}

/**
 * OPS8: leave the computer clean. Every applied registration (or one tool's)
 * is undone: the backup comes back when the file is still Girru's text, else
 * only Girru's entry is taken out. A file that cannot be undone is reported,
 * the others still go on.
 */
export async function undoAllRegistrations(ownerId: string, client?: BridgeClient): Promise<{ undone: UndoResult[]; failed: Array<{ id: string; client: BridgeClient; error: string }> }> {
  const out = { undone: [] as UndoResult[], failed: [] as Array<{ id: string; client: BridgeClient; error: string }> };
  for (const r of await listRegistrations(ownerId)) {
    if (r.status !== 'applied' || (client && r.client !== client)) continue;
    try { out.undone.push(await undoRegistration(ownerId, r.id)); }
    catch (e) { out.failed.push({ id: r.id, client: r.client, error: e instanceof Error ? e.message : String(e) }); }
  }
  return out;
}
