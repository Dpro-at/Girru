import { discoveryFs, isolatedReadRegularFile } from '../../services/discovery-fs.js';
/**
 * Conversations other coding agents saved on this computer (MEM-IMPORT-01/02):
 *   claude-code   ~/.claude/projects/<project>/<session>.jsonl ($CLAUDE_CONFIG_DIR/projects when set)
 *   codex         ~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl(.zst) (Codex compresses
 *                 rollouts older than a week in place) and the archived ones,
 *                 ~/.codex/archived_sessions/rollout-*.jsonl(.zst) ($CODEX_HOME when set)
 *   antigravity   ~/.gemini/antigravity/conversation_summaries.db (its search
 *                 index holds each conversation's plain user and agent text; the
 *                 per-conversation step stores are binary and are not read)
 *   gemini-cli    ~/.gemini/tmp/<project>/chats/*.json (older), chats/session-*.jsonl
 *                 (an event log that is replayed) and …/logs.json
 * Only these exact files are opened (READABLE): never the credential, account or
 * settings files that sit next to them. Read-only: nothing is changed, moved or
 * deleted (a SQLite store is opened from a private temporary copy). Only the human and agent text turns are
 * kept (no tool calls, tool output, thinking or injected system text); the
 * result goes through the import pipeline's secret scan before anything is
 * stored. Sessions are named by an opaque id, never by their path, in every
 * response.
 *
 * MEM-IMPORT-03: every conversation belongs to a project root (its git root;
 * a worktree folder belongs to its repository; a folder that is gone, e.g. from
 * an older computer, is matched by its last folder names). The list reads only
 * the start of large files, so every conversation is listed, not only the newest.
 */
import { redactImportText } from './redact.js';
import { createHash } from 'node:crypto';
const readRegularFile = isolatedReadRegularFile;
import { fileURLToPath } from 'node:url';
import { type Dirent } from 'node:fs';
import { Readable } from 'node:stream';
import zlib from 'node:zlib';
import Database from 'better-sqlite3';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { isLibraryPath } from './library-folders.js';

export const LOCAL_SOURCES = ['claude-code', 'codex', 'antigravity', 'gemini-cli'] as const;
export type LocalSource = (typeof LOCAL_SOURCES)[number];
export const SOURCE_NAMES: Record<LocalSource, string> = { 'claude-code': 'Claude Code', codex: 'Codex', antigravity: 'Antigravity', 'gemini-cli': 'Gemini CLI' };
/** `older`: earlier context the app compressed away (Gemini CLI), kept but read as background. */
export type Turn = { role: 'user' | 'assistant'; text: string; older?: boolean };
/** One conversation: a file, or one conversation inside a file (`key`). */
export type SessionRef = { source: LocalSource; file: string; key?: string; legacyId?: string; aliases?: string[] };
type Found = SessionRef & { mtime: number; size: number };
/**
 * `turns` is null when only the start of a large file was read. `legacyId`, `aliases` (every id the
 * conversation was known by) and `fingerprint` (size and change time) stay on the server.
 * `parentId`: the conversation it was forked or spawned from, when the app says so.
 */
export type LocalSession = { id: string; legacyId: string; aliases: string[]; fingerprint: string; parentId: string | null; source: LocalSource; cwd: string | null; root: string | null; rootName: string | null; title: string; startedAt: string | null; updatedAt: string; bytes: number; turns: number | null };

/**
 * IMPORT-AGENTS-03: a conversation file is read in pieces (FILE_PIECE_BYTES at a time,
 * never whole), so a long one is imported instead of skipped. This is only an upper
 * safety bound; a single line longer than MAX_LINE_BYTES (e.g. an inline picture) is
 * skipped and counted, the rest of the conversation is read.
 */
export const MAX_SESSION_BYTES = 1024 * 1024 * 1024;
export const MAX_LINE_BYTES = 1024 * 1024;
const FILE_PIECE_BYTES = 4 * 1024 * 1024;
/** A Gemini CLI chat or log is one JSON document: read whole, so it keeps a smaller bound. */
const MAX_JSON_BYTES = 64 * 1024 * 1024;
/** Files up to this size are read in full to count their messages; larger ones only from the start. */
const FULL_READ_BYTES = 1024 * 1024;
const HEAD_CHARS = 512 * 1024;
/** The most the list reads of a chat that starts with copied records (a resumed chat, a fork) to find its own first message. */
const HEAD_SCAN_BYTES = 16 * 1024 * 1024;

/** Folders the owner set in an environment variable (absolute paths only; CLAUDE_CONFIG_DIR may list several, comma-separated). */
const envFolders = (name: 'CODEX_HOME' | 'CLAUDE_CONFIG_DIR' | 'GEMINI_CLI_HOME'): string[] => {
  const v = process.env[name]?.trim();
  if (!v) return [];
  return (name === 'CLAUDE_CONFIG_DIR' ? v.split(',') : [v]).map(s => s.trim()).filter(s => s && path.isAbsolute(s)).map(s => path.resolve(s));
};
/**
 * Where a source keeps its conversations, every place it may use. With the default
 * home, a moved folder (CODEX_HOME, CLAUDE_CONFIG_DIR, GEMINI_CLI_HOME) is followed;
 * an explicit `home` (tests, another profile) always uses the folders under it.
 * Claude Code also uses ~/.config/claude; Gemini CLI in its macOS sandbox ~/.cache/.gemini.
 */
export function sourceRoots(source: LocalSource, homeArg?: string): string[] {
  const home = homeArg ?? os.homedir();
  const env = (name: Parameters<typeof envFolders>[0]) => (homeArg === undefined ? envFolders(name) : []);
  if (source === 'claude-code') { const d = env('CLAUDE_CONFIG_DIR'); return (d.length ? d : [path.join(home, '.claude'), path.join(home, '.config', 'claude')]).map(x => path.join(x, 'projects')); }
  if (source === 'codex') return [env('CODEX_HOME')[0] ?? path.join(home, '.codex')];
  if (source === 'antigravity') return [path.join(home, '.gemini', 'antigravity')];
  const base = env('GEMINI_CLI_HOME')[0] ?? home;
  return [path.join(base, '.gemini', 'tmp'), path.join(base, '.cache', '.gemini', 'tmp')];
}
/** The first place of a source (the one most people have). */
export function sourceRoot(source: LocalSource, homeArg?: string): string { return sourceRoots(source, homeArg)[0]; }
/** The place a file lies in, if it lies in one of its source's places. */
function rootOf(source: LocalSource, file: string, home?: string): string | null {
  for (const r of sourceRoots(source, home)) { const rel = path.relative(r, file); if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) return r; }
  return null;
}

const UUID_RE = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
/** `rollout-<time>-<thread>.jsonl` or, after a revert, `rollout-<time>-<thread>_<rollout>.jsonl` (optionally .zst). */
const CODEX_ROLLOUT = new RegExp(`^rollout-\\d{4}-\\d{2}-\\d{2}T\\d{2}-\\d{2}-\\d{2}-(${UUID_RE})(?:_${UUID_RE})?\\.jsonl(?:\\.zst)?$`, 'i');
/**
 * The agent's own name for a conversation: a Codex thread id (every file of one thread,
 * after a revert or with .zst, is one conversation); a Gemini CLI chat without its
 * extension (Gemini copies session-x.json into session-x.jsonl on resume); else the file name.
 */
export function conversationName(source: LocalSource, file: string): string {
  const base = path.basename(file);
  if (source === 'codex') { const m = CODEX_ROLLOUT.exec(base); if (m) return m[1].toLowerCase(); }
  if (source === 'gemini-cli' && /\.jsonl?$/.test(base) && path.basename(path.dirname(file)) === 'chats') return base.replace(/\.jsonl?$/, '');
  return base.replace(/\.zst$/, '');
}
/** The id Claude Code or Codex itself uses for a saved conversation (also of a compressed or reverted Codex file), or null. Stays on the server. */
export function nativeSessionId(source: 'claude-code' | 'codex', file: string): string | null {
  const name = conversationName(source, file).replace(/\.jsonl$/, '');
  return new RegExp(`^${UUID_RE}$`, 'i').test(name) ? name : null;
}
/**
 * Opaque, stable id of a session (no path leaves the server): named by the agent's own
 * name for it (conversationName), so it survives a moved home folder, an archived or
 * compressed Codex session, a revert and a resumed Gemini chat.
 */
export const sessionId = (source: LocalSource, file: string, key?: string) => createHash('sha256').update(`v3\0${source}\0${conversationName(source, file)}${key ? `\0${key}` : ''}`).digest('hex').slice(0, 32);
/** The id 2026-11/12 versions used (by file name): imports, "came from" links and chat links saved under it still count. */
export const fileNameSessionId = (source: LocalSource, file: string, key?: string) => createHash('sha256').update(`v2\0${source}\0${path.basename(file).replace(/\.zst$/, '')}${key ? `\0${key}` : ''}`).digest('hex').slice(0, 32);
/** The id earlier versions used (by absolute path): imports and chat links saved under it still count. */
export const legacySessionId = (source: LocalSource, file: string, key?: string) => createHash('sha256').update(`${source}\0${file}${key ? `\0${key}` : ''}`).digest('hex').slice(0, 32);
/** Every id a file was ever known by (the current one first). Nothing is rewritten: old ids keep working as aliases. */
export const sessionAliases = (source: LocalSource, file: string, key?: string): string[] => [...new Set([sessionId(source, file, key), fileNameSessionId(source, file, key), legacySessionId(source, file, key)])];

/**
 * The only files this reader may open, relative to a source place. Credential,
 * account, settings and state files (e.g. ~/.gemini/oauth_creds.json) can never
 * match: they are outside these patterns.
 */
const READABLE: Record<LocalSource, RegExp> = {
  'claude-code': /^[^/]+\/[^/]+\.jsonl$/,
  codex: /^(?:sessions|archived_sessions)\/(?:[^/]+\/){0,4}[^/]+\.jsonl(?:\.zst)?$/,
  antigravity: /^conversation_summaries\.db$/,
  'gemini-cli': /^[^/]+\/(?:chats\/[^/]+\.jsonl?|logs\.json|\.project_root)$/,
};
export function readable(source: LocalSource, file: string, home?: string): boolean {
  const root = rootOf(source, file, home);
  return !!root && READABLE[source].test(path.relative(root, file).split(path.sep).join('/'));
}
function guard(source: LocalSource, file: string, home?: string) { if (!readable(source, file, home)) throw new Error('not a conversation file'); }

/**
 * A linked folder (a project folder kept on another disk, ~/.config/claude linked to
 * ~/.claude) is followed only when its real place is inside the home folder or the
 * source place, and each real folder is walked once (no loops, no double listing).
 */
async function followable(link: string, allowed: string[], seen: Set<string>): Promise<boolean> {
  let real: string; try { real = await discoveryFs.realpath(link); } catch { return false; }
  if (seen.has(real)) return false;
  if (!allowed.some(a => real === a || real.startsWith(a + path.sep))) return false;
  try { if (!(await discoveryFs.stat(real)).isDirectory()) return false; } catch { return false; }
  seen.add(real); return true;
}
/** What a look at the coding apps' folders could not read, so that "not seen" is not taken for "deleted". */
type Gaps = { sources: Set<LocalSource>; files: { source: LocalSource; file: string }[] };
/** Only "there is no such thing" proves absence; no permission or a lost disk does not. */
const notThere = (e: unknown) => ['ENOENT', 'ENOTDIR'].includes((e as NodeJS.ErrnoException)?.code ?? '');
async function walk(dir: string, depth: number, out: string[], allowed: string[], seen: Set<string>, unread?: () => void) {
  let entries; try { entries = await discoveryFs.readdir(dir, { withFileTypes: true }); } catch (e) { if (!notThere(e)) unread?.(); return; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isSymbolicLink()) { if (depth > 0) { if (await followable(p, allowed, seen)) await walk(p, depth - 1, out, allowed, seen, unread); else if (!await discoveryFs.realpath(p).then(r => seen.has(r), () => false)) unread?.(); } continue; }
    if (e.isDirectory() && depth > 0) await walk(p, depth - 1, out, allowed, seen, unread);
    else if (e.isFile() && (e.name.endsWith('.jsonl') || e.name.endsWith('.jsonl.zst'))) out.push(p);
  }
}
async function sessionFiles(source: 'claude-code' | 'codex', home?: string, gaps?: Gaps): Promise<string[]> {
  const unread = () => { gaps?.sources.add(source); };
  const out: string[] = []; const seen = new Set<string>();
  for (const root of sourceRoots(source, home)) {
    // ~/.config/claude is often a link to ~/.claude: each real folder is read once.
    let real: string; try { real = await discoveryFs.realpath(root); } catch (e) { if (!notThere(e)) unread(); continue; }
    if (seen.has(real)) continue; seen.add(real);
    const h = path.resolve(home ?? os.homedir());
    const allowed = [...new Set([h, await discoveryFs.realpath(h).catch(() => h), real, root])];
    if (source === 'claude-code') await walk(root, 1, out, allowed, seen, unread);
    else for (const sub of ['sessions', 'archived_sessions']) await walk(path.join(root, sub), 4, out, allowed, seen, unread);
  }
  return out;
}
async function statOf(file: string): Promise<{ mtime: number; size: number } | null> {
  try { const st = await discoveryFs.lstat(file); return st.isFile() && st.size > 0 ? { mtime: st.mtimeMs, size: st.size } : null; } catch { return null; }
}

/** Runs `fn` on a private read-only copy of a SQLite store (the original is never opened for writing or locked). */
async function withSqliteCopy<T>(file: string, fn: (db: Database.Database) => T): Promise<T> {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'dpro-read-'));
  try {
    const copy = path.join(tmp, 'copy.db');
    await discoveryFs.copyToTemp(file, copy);
    await discoveryFs.copyToTemp(`${file}-wal`, `${copy}-wal`).catch(() => {});
    const db = new Database(copy, { readonly: true, fileMustExist: true });
    try { return fn(db); } finally { db.close(); }
  } finally { await fs.rm(tmp, { recursive: true, force: true }); }
}

type AgyRow = { conversation_id: string; chunk_index: number; title: string | null; user_body: string | null; agent_body: string | null };
type AgySummary = { conversation_id: string; title: string; last_modified_time: string; workspace_uris: string };
type AgyConversation = { turns: Turn[]; cwd: string | null; startedAt: string | null; updatedAt: string | null; title: string };
let agyCache: { file: string; stamp: string; data: Map<string, AgyConversation> } | null = null;
/** Antigravity: the conversations in its search index (plain text), grouped by conversation (read once per change of the store). */
async function readAntigravity(file: string): Promise<Map<string, AgyConversation>> {
  const st = await discoveryFs.stat(file); const stamp = `${st.mtimeMs}:${st.size}`;
  if (agyCache?.file === file && agyCache.stamp === stamp) return agyCache.data;
  const data = await readAntigravityStore(file);
  agyCache = { file, stamp, data };
  return data;
}
async function readAntigravityStore(file: string): Promise<Map<string, AgyConversation>> {
  return withSqliteCopy(file, (db) => {
    const tables = new Set((db.prepare("SELECT name FROM sqlite_master WHERE type IN ('table', 'view')").all() as { name: string }[]).map(r => r.name));
    const out = new Map<string, { turns: Turn[]; cwd: string | null; startedAt: string | null; updatedAt: string | null; title: string }>();
    if (!tables.has('conversations_fts')) return out;
    const meta = new Map<string, AgySummary>();
    if (tables.has('conversation_summaries')) for (const r of db.prepare('SELECT conversation_id, title, last_modified_time, workspace_uris FROM conversation_summaries').all() as AgySummary[]) meta.set(r.conversation_id, r);
    const rows = db.prepare('SELECT conversation_id, CAST(chunk_index AS INTEGER) AS chunk_index, title, user_body, agent_body FROM conversations_fts ORDER BY conversation_id, CAST(chunk_index AS INTEGER)').all() as AgyRow[];
    for (const r of rows) {
      if (typeof r.conversation_id !== 'string' || !r.conversation_id) continue;
      let c = out.get(r.conversation_id);
      if (!c) {
        const m = meta.get(r.conversation_id);
        const uri = m?.workspace_uris?.match(/file:\/\/[^\s"',\]]+/)?.[0];
        let cwd: string | null = null; try { cwd = uri ? fileURLToPath(uri) : null; } catch { /* not a path */ }
        const when = m?.last_modified_time ? new Date(m.last_modified_time.replace(' ', 'T').replace(/\.(\d{3})\d*/, '.$1')) : null;
        c = { turns: [], cwd, startedAt: null, updatedAt: when && Number.isFinite(when.getTime()) ? when.toISOString() : null, title: m?.title ?? '' };
        out.set(r.conversation_id, c);
      }
      if (r.chunk_index < 0) { if (r.title && !c.title) c.title = r.title; continue; }
      for (const [role, text] of [['user', r.user_body], ['assistant', r.agent_body]] as const) {
        const t = typeof text === 'string' ? humanText(text) : null;
        if (t) pushTurn(c.turns, { role, text: t });
      }
    }
    return out;
  });
}

type GeminiChat = { turns: Turn[]; startedAt: string | null; key: string };
const partsText = (c: unknown): string => typeof c === 'string' ? c : Array.isArray(c) ? c.map((p: any) => typeof p?.text === 'string' && !p.thought ? p.text : '').filter(Boolean).join('\n') : '';
/** Gemini CLI: a recorded chat (chats/*.json: user and model messages). Messages marked `older` were compressed away by Gemini (kept as earlier context). */
export function geminiChat(o: any): GeminiChat | null {
  if (!o || typeof o !== 'object' || !Array.isArray(o.messages)) return null;
  const turns: Turn[] = [];
  for (const m of o.messages) {
    const role = m?.type === 'user' ? 'user' : m?.type === 'gemini' || m?.type === 'model' ? 'assistant' : null;
    const t = role ? humanText(partsText(m.content)) : null;
    if (role && t) pushTurn(turns, { role, text: t, ...(m.older === true ? { older: true } : {}) });
  }
  return { turns, startedAt: typeof o.startTime === 'string' ? o.startTime : null, key: typeof o.sessionId === 'string' ? o.sessionId : '' };
}
/** Gemini CLI: the prompt log (logs.json: the person's messages only), one entry per session. */
export function geminiLog(list: unknown): GeminiChat[] {
  if (!Array.isArray(list)) return [];
  const by = new Map<string, GeminiChat>();
  for (const e of list as any[]) {
    if (e?.type !== 'user' || typeof e.sessionId !== 'string' || typeof e.message !== 'string') continue;
    const t = humanText(e.message); if (!t || t.startsWith('/')) continue;
    let c = by.get(e.sessionId);
    if (!c) { c = { turns: [], startedAt: typeof e.timestamp === 'string' ? e.timestamp : null, key: e.sessionId }; by.set(e.sessionId, c); }
    pushTurn(c.turns, { role: 'user', text: t });
  }
  return [...by.values()];
}
/**
 * Gemini CLI: a session event log (chats/session-*.jsonl). The first line holds the
 * session, then each line is a message (by `id`) or an edit: `$set` (session fields;
 * an older `messages` list replaces the history), `$patch` (new content for messages
 * by id, `removeIds`, `orderIds`) or `$rewindTo` (drops that message and every later
 * one). Replayed in order; only the text of person and model messages is kept.
 * IMPORT-AGENTS-03: `$rewindTo` is the owner undoing turns, so they are dropped; text
 * that `removeIds` takes out is Gemini compressing its context, so it is kept as
 * earlier context (`older`) ahead of the rest. A later turn wins over an earlier one.
 */
export function geminiJsonl(text: string): GeminiChat | null {
  const meta: { sessionId?: unknown; startTime?: unknown } = {};
  const msgs = new Map<string, any>();
  const older = new Map<string, any>();
  const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let o: unknown; try { o = JSON.parse(line); } catch { continue; }
    if (!isObj(o)) continue;
    if (typeof o.$rewindTo === 'string') {
      let drop = false;
      for (const id of [...msgs.keys()]) { if (id === o.$rewindTo) drop = true; if (drop) msgs.delete(id); }
      if (!drop) msgs.clear();
    } else if (isObj(o.$patch)) {
      const p = o.$patch;
      for (const u of [...(typeof p.id === 'string' ? [p] : []), ...(Array.isArray(p.updates) ? p.updates : [])]) {
        const m = isObj(u) && typeof u.id === 'string' ? msgs.get(u.id) : undefined;
        if (m && 'content' in u) m.content = u.content;
      }
      if (Array.isArray(p.removeIds)) for (const id of p.removeIds) if (typeof id === 'string' && msgs.has(id)) { older.set(id, { ...msgs.get(id), older: true }); msgs.delete(id); }
      if (Array.isArray(p.orderIds)) for (const id of p.orderIds) { const m = typeof id === 'string' ? msgs.get(id) : undefined; if (m) { msgs.delete(id); msgs.set(id, m); } }
    } else if (typeof o.id === 'string') {
      older.delete(o.id);
      msgs.set(o.id, { ...o });
    } else if (isObj(o.$set)) {
      const set = o.$set;
      if (Array.isArray(set.messages)) { msgs.clear(); for (const m of set.messages) if (isObj(m) && typeof m.id === 'string') { older.delete(m.id); msgs.set(m.id, { ...m }); } }
      if ('sessionId' in set) meta.sessionId = set.sessionId;
      if ('startTime' in set) meta.startTime = set.startTime;
    } else if (typeof o.sessionId === 'string' && typeof o.projectHash === 'string') {
      meta.sessionId = o.sessionId; if ('startTime' in o) meta.startTime = o.startTime;
    }
  }
  if (typeof meta.sessionId !== 'string') return null;
  return geminiChat({ messages: [...older.values(), ...msgs.values()], sessionId: meta.sessionId, startTime: meta.startTime });
}
async function readGeminiFile(file: string, home?: string): Promise<string> {
  const { data } = await readRegularFile(file, MAX_JSON_BYTES, { root: rootOf('gemini-cli', file, home) ?? sourceRoot('gemini-cli', home) });
  return data.toString('utf8');
}
async function readJson(file: string, home?: string): Promise<unknown> {
  return JSON.parse(await readGeminiFile(file, home));
}
/** One recorded Gemini CLI chat: the older single JSON file or the newer event log. */
async function readGeminiChat(file: string, home?: string): Promise<GeminiChat | null> {
  return file.endsWith('.jsonl') ? geminiJsonl(await readGeminiFile(file, home)) : geminiChat(await readJson(file, home));
}
/** Gemini CLI's list of project folders (<gemini home>/projects.json: folder → short name), read once per change. */
const geminiProjects = new Map<string, { stamp: string; bySlug: Map<string, string>; byHash: Map<string, string> }>();
async function geminiProjectMap(tmpRoot: string) {
  const file = path.join(path.dirname(tmpRoot), 'projects.json');
  const st = await statOf(file); if (!st) return null;
  const stamp = `${st.mtime}:${st.size}`; const hit = geminiProjects.get(file); if (hit?.stamp === stamp) return hit;
  const bySlug = new Map<string, string>(), byHash = new Map<string, string>();
  try {
    const { data } = await readRegularFile(file, 10 * 1024 * 1024, { root: path.dirname(tmpRoot) });
    const projects = (JSON.parse(data.toString('utf8')) as { projects?: Record<string, unknown> })?.projects;
    if (projects && typeof projects === 'object') for (const [folder, slug] of Object.entries(projects)) {
      if (!path.isAbsolute(folder)) continue;
      if (typeof slug === 'string') bySlug.set(slug, folder);
      byHash.set(createHash('sha256').update(folder).digest('hex'), folder);
    }
  } catch { /* unreadable: the marker file alone */ }
  const value = { stamp, bySlug, byHash }; geminiProjects.set(file, value); return value;
}
async function geminiProjectRoot(dir: string, home?: string): Promise<string | null> {
  const f = path.join(dir, '.project_root');
  if (readable('gemini-cli', f, home)) {
    try { const { data } = await readRegularFile(f, 4096, { root: rootOf('gemini-cli', f, home) ?? sourceRoot('gemini-cli', home) }); const t = data.toString('utf8').trim(); if (path.isAbsolute(t)) return t; } catch { /* no marker */ }
  }
  const map = await geminiProjectMap(path.dirname(dir));
  const name = path.basename(dir);
  return map?.bySlug.get(name) ?? map?.byHash.get(name) ?? null;
}

/** Every conversation of one source, with the file it lives in. */
async function enumerate(source: LocalSource, home?: string, gaps?: Gaps): Promise<Found[]> {
  const skipped = (file: string) => { gaps?.files.push({ source, file }); }, unread = () => { gaps?.sources.add(source); };
  const out: Found[] = [];
  if (source === 'claude-code' || source === 'codex') {
    for (const file of await sessionFiles(source, home, gaps)) { const st = await statOf(file); if (st && readable(source, file, home)) out.push({ source, file, ...st }); else skipped(file); }
  } else if (source === 'antigravity') {
    const file = path.join(sourceRoot(source, home), 'conversation_summaries.db');
    const st = await statOf(file);
    if (st && st.size <= MAX_SESSION_BYTES) {
      try {
        for (const [key, c] of await readAntigravity(file)) {
          const at = c.updatedAt ? Date.parse(c.updatedAt) : st.mtime;
          out.push({ source, file, key, mtime: at, size: c.turns.reduce((n, t) => n + t.text.length, 0) });
        }
      } catch { unread(); /* unreadable: left out */ }
    } else unread();
  } else {
    const roots = new Set<string>();
    for (const root of sourceRoots(source, home)) {
      // The sandbox folder may be a link to the usual one: each real folder is read once.
      const real = await discoveryFs.realpath(root).catch((e) => { if (!notThere(e)) unread(); return null; }); if (!real || roots.has(real)) continue; roots.add(real);
      let dirs: Dirent[]; try { dirs = await discoveryFs.readdir(root, { withFileTypes: true }); } catch { unread(); dirs = []; }
      for (const d of dirs) {
        if (!d.isDirectory()) continue;
        const dir = path.join(root, d.name);
        const seen = new Set<string>();
        let chats: Dirent[]; try { chats = await discoveryFs.readdir(path.join(dir, 'chats'), { withFileTypes: true }); } catch (e) { if (!notThere(e)) unread(); chats = []; }
        for (const f of chats) {
          const file = path.join(dir, 'chats', f.name);
          if (!f.isFile() || !readable(source, file, home)) continue;
          const st = await statOf(file); if (!st) { skipped(file); continue; }
          try { const c = await readGeminiChat(file, home); if (c?.key) seen.add(c.key); } catch { unread(); /* skipped */ }
          out.push({ source, file, ...st });
        }
        const log = path.join(dir, 'logs.json');
        const st = await statOf(log);
        // No log is normal; one that is empty or closed to us may hold the conversation that is looked for.
        if (!st || !readable(source, log, home)) await discoveryFs.lstat(log).then(unread, (e) => { if (!notThere(e)) unread(); });
        if (st && readable(source, log, home)) {
          try { for (const c of geminiLog(await readJson(log, home))) if (!seen.has(c.key)) out.push({ source, file: log, key: c.key, mtime: st.mtime, size: c.turns.reduce((n, t) => n + t.text.length, 0) }); } catch { unread(); /* skipped */ }
        }
      }
    }
  }
  return out;
}

/**
 * Wrapper tags coding apps put around text they add to a conversation themselves
 * (reminders, command output, notices, pasted blocks, the app's context). Only these
 * are removed: a person may type a tag too ("<button> overlaps the footer"), and an
 * HTML snippet the owner pasted stays theirs. A new wrapper shows up in the drift
 * check (unknown record types) and is added here.
 */
const WRAPPER_TAGS = new Set([
  'system-reminder', 'task-notification', 'scheduled-task', 'side-sessions-event', 'cross-session-message', 'ci-monitor-event',
  'artifact-view-context', 'tools-used-before-summary', 'user-prompt-submit-hook', 'pasted_content', 'launch-selected-element',
  'pr-created', 'create-pr-command', 'teammate-message', 'channel', 'local-command-caveat',
  'environment_context', 'user_instructions', 'INSTRUCTIONS', 'recommended_plugins', 'codex_delegation', 'turn_aborted',
  'subagent_notification', 'user_shell_command', 'send_user_message_question_reply', 'external_browser_tabs',
]);
const WRAPPER_FAMILY = /^(?:external_|codex_|ide_|local-command-|bash-|command-)/;
const isWrapper = (tag: string) => WRAPPER_TAGS.has(tag) || WRAPPER_FAMILY.test(tag);

/** Text a person typed or an agent wrote; not injected tool, command or system text. */
export function humanText(raw: string): string | null {
  const t = raw.replace(/<([A-Za-z][A-Za-z0-9_-]{0,60})(\s[^>]*)?>[\s\S]*?<\/\1>/g, (whole, tag: string) => isWrapper(tag) ? '' : whole)
    .replace(/^\[Request interrupted by user[^\]]*\]\s*/gm, '').trim();
  if (!t) return null;
  const lead = /^<([A-Za-z][A-Za-z0-9_-]{0,60})[\s>]/.exec(t);
  if (lead && isWrapper(lead[1])) return null;
  if (/^(Caveat: The messages below|# AGENTS\.md instructions)/.test(t)) return null;
  return t;
}

/**
 * What one reading of a log found besides its text: lines that were not JSON (`bad`),
 * lines longer than MAX_LINE_BYTES (`long`, skipped) and record types this reader
 * does not know (`unknown`, by name only: a coding app changed its format).
 */
export type ReadStats = { lines: number; bad: number; long: number; unknown: Record<string, number> };
const newStats = (): ReadStats => ({ lines: 0, bad: 0, long: 0, unknown: {} });
/** Record types each app writes today (IMPORT-AGENTS-03 drift check). Others are counted by name, never read as text. */
const KNOWN_TYPES: Record<'claude-code' | 'codex', Set<string>> = {
  'claude-code': new Set(['user', 'assistant', 'attachment', 'system', 'summary', 'custom-title', 'ai-title', 'agent-name', 'last-prompt',
    'api-request', 'api-request-blob', 'api-request-route', 'api-request-shape', 'atis-latch', 'queue-operation', 'data-flow-records', 'mode',
    'bridge-session', 'pr-link', 'frame-link', 'file-history-snapshot', 'file-history-delta', 'relocated', 'tools-used',
    'artifact-autoreact-ledger', 'artifact-comment-monitor', 'cost-state', 'progress', 'tag', 'permission-mode']),
  codex: new Set(['session_meta', 'response_item', 'event_msg', 'turn_context', 'token_usage_record', 'compacted', 'world_state',
    'inter_agent_communication_metadata']),
};
function noteType(source: 'claude-code' | 'codex', type: unknown, stats: ReadStats) {
  if (typeof type !== 'string' || KNOWN_TYPES[source].has(type)) return;
  const name = /^[A-Za-z0-9_.:-]{1,40}$/.test(type) ? type : 'other';
  if (Object.keys(stats.unknown).length < 40 || name in stats.unknown) stats.unknown[name] = (stats.unknown[name] ?? 0) + 1;
}

/** The opaque id of a Codex thread (the id its file would get), for a link from a subagent or fork to its parent. */
export const codexThreadId = (thread: string) => createHash('sha256').update(`v3\0codex\0${thread.toLowerCase()}`).digest('hex').slice(0, 32);
const COPY_GAP_MS = 1000;

/**
 * Reading state of one Claude Code or Codex log.
 *  - Claude Code: compaction summaries, model-less `<synthetic>` replies, text another
 *    process wrote (origin other than a person: notifications, peers) and records of
 *    another conversation copied in on resume (when that conversation is on this
 *    computer) are not the owner's words. A prompt the owner queued while the agent
 *    worked is (attachment `queued_command`, mode prompt). `custom-title` names it.
 *  - Codex: a fork or subagent file starts with a copy of its parent, written in one
 *    burst; turns are skipped until the first pause of a second or more between two
 *    lines, or the settings line naming this thread. The parent is remembered.
 */
const TITLE_READ = 4096;
/**
 * The name shown for a conversation. Secrets go out before the cut: a key cut in half is no longer recognised. The rules
 * get slow on very long runs, so they see only the start; a word that reaches past that start is left out whole, since
 * its end (the @ of an address with a password, say) is what would give it away. When too little is left after the name to
 * see where a secret in it ends, there is no name ('' shows as an untitled session).
 */
const TITLE_ROOM = 600; // a quoted secret is at most 500 characters
const shownTitle = (text: string, max: number): string => {
  let head = text.replace(/\s+/g, ' ').trim(); const long = head.length > TITLE_READ;
  if (long) { head = head.slice(0, TITLE_READ + 1); head = head.slice(0, head.lastIndexOf(' ') + 1).replace(/"private_key"\s*:\s*"[^"]*$/, ''); } // the one rule without a length limit: its closing quote was cut off
  const clean = redactImportText(head).text;
  return long && clean.length < max + TITLE_ROOM ? '' : clean.slice(0, max).trim();
};
type LogState = { source: 'claude-code' | 'codex'; own: string | null; inCopy: boolean; lastMs?: number; parentId: string | null; title: string | null;
  others: (sid: string) => boolean; seenUser: Set<string>; stats: ReadStats };
const turnTexts = (c: unknown): string[] => typeof c === 'string' ? [c] : Array.isArray(c) ? c.filter((x: any) => x?.type === 'text' && typeof x.text === 'string').map((x: any) => x.text) : [];
function newState(source: 'claude-code' | 'codex', own: string | null = null, others: (sid: string) => boolean = () => false): LogState {
  return { source, own, inCopy: false, parentId: null, title: null, others, seenUser: new Set(), stats: newStats() };
}
function stateTurns(st: LogState, o: any): { turns: Turn[]; cwd?: string; at?: string } {
  if (!o || typeof o !== 'object') return { turns: [] };
  const at = typeof o.timestamp === 'string' ? o.timestamp : undefined;
  if (st.source === 'claude-code') {
    noteType('claude-code', o.type, st.stats);
    const cwd = typeof o.cwd === 'string' ? o.cwd : undefined;
    if (o.type === 'custom-title' && typeof o.customTitle === 'string' && o.customTitle.trim()) { st.title = shownTitle(o.customTitle, 200); return { turns: [] }; }
    if (o.type === 'attachment') {
      const a = o.attachment;
      const kind = typeof a?.origin === 'object' ? a?.origin?.kind : a?.origin;
      if (a?.type !== 'queued_command' || a.commandMode !== 'prompt' || a.isMeta === true || (kind !== undefined && kind !== 'human')) return { turns: [], cwd };
      return { turns: turnTexts(a.prompt).map(humanText).filter((t): t is string => !!t).map(text => ({ role: 'user' as const, text })), cwd, at };
    }
    if ((o.type !== 'user' && o.type !== 'assistant') || o.isSidechain || o.isMeta || o.isCompactSummary || !o.message) return { turns: [], cwd };
    if (o.type === 'user') { const kind = typeof o.origin === 'object' ? o.origin?.kind : o.origin; if (kind !== undefined && kind !== 'human') return { turns: [], cwd }; }
    if (o.type === 'assistant' && o.message.model === '<synthetic>') return { turns: [], cwd };
    if (typeof o.sessionId === 'string' && st.own && o.sessionId !== st.own && st.others(o.sessionId)) return { turns: [], cwd };
    const turns = turnTexts(o.message.content).map(humanText).filter((t): t is string => !!t).map(text => ({ role: o.type as Turn['role'], text }));
    return { turns, cwd, at };
  }
  noteType('codex', o.type, st.stats);
  const ms = at ? Date.parse(at) : NaN;
  if (st.inCopy && Number.isFinite(ms) && st.lastMs !== undefined && ms - st.lastMs >= COPY_GAP_MS) st.inCopy = false;
  if (Number.isFinite(ms)) st.lastMs = ms;
  const p = o.payload;
  if (o.type === 'session_meta' && p && typeof p === 'object') {
    if (st.own === null && typeof p.id === 'string') {
      st.own = p.id.toLowerCase();
      const parent = typeof p.forked_from_id === 'string' ? p.forked_from_id : typeof p.source?.subagent?.thread_spawn?.parent_thread_id === 'string' ? p.source.subagent.thread_spawn.parent_thread_id : null;
      if (parent && /^[0-9a-f-]{36}$/i.test(parent)) { st.parentId = codexThreadId(parent); st.inCopy = true; }
    }
    return typeof p.cwd === 'string' ? { turns: [], cwd: p.cwd, at } : { turns: [] };
  }
  if (o.type === 'event_msg' && p?.type === 'thread_settings_applied' && typeof p.thread_id === 'string' && p.thread_id.toLowerCase() === st.own) st.inCopy = false;
  if (o.type !== 'response_item' || !p || p.type !== 'message' || (p.role !== 'user' && p.role !== 'assistant') || !Array.isArray(p.content) || st.inCopy) return { turns: [] };
  const parts = p.content.filter((x: any) => (x?.type === 'input_text' || x?.type === 'output_text') && typeof x.text === 'string').map((x: any) => x.text);
  return { turns: parts.map(humanText).filter((t: string | null): t is string => !!t).map((text: string) => ({ role: p.role as Turn['role'], text })), at };
}
/** The human and agent text turns of one parsed log line, if any (one line on its own, without the reading state). */
export function lineTurns(source: LocalSource, o: any): { turns: Turn[]; cwd?: string; at?: string } {
  return source === 'claude-code' || source === 'codex' ? stateTurns(newState(source), o) : { turns: [] };
}

/** Consecutive turns of the same speaker become one turn (earlier, compressed context never merges with the rest). */
function pushTurn(turns: Turn[], t: Turn) {
  const last = turns.at(-1);
  if (last && last.role === t.role && !!last.older === !!t.older) last.text += `\n\n${t.text}`; else turns.push({ ...t });
}

/** `parentId`: the conversation this one was forked or spawned from; `stats`: what the reading skipped (health). */
export type SessionText = { turns: Turn[]; cwd: string | null; startedAt: string | null; title?: string; parentId?: string | null; stats?: ReadStats };

/** A file in pieces of `piece` bytes; refused when the file is replaced while it is read. */
async function* filePieces(file: string, piece: number): AsyncGenerator<Buffer> {
  let offset = 0; let id: string | null = null;
  for (;;) {
    const { data, stat, truncated } = await isolatedReadRegularFile(file, piece, { truncate: true, offset });
    const now = `${stat.dev}:${stat.ino}`; if (id !== null && id !== now) throw new Error('changed'); id = now;
    if (!data.length) return;
    offset += data.length;
    if (offset > MAX_SESSION_BYTES) throw new Error('too large');
    yield data;
    if (!truncated) return;
  }
}
/** Lines of a byte stream; a line longer than MAX_LINE_BYTES is skipped (counted), never held whole. */
async function* splitLines(chunks: AsyncIterable<Buffer>, stats: ReadStats): AsyncGenerator<string> {
  let parts: Buffer[] = []; let size = 0; let skipping = false;
  for await (const chunk of chunks) {
    let start = 0;
    for (;;) {
      const nl = chunk.indexOf(10, start); const end = nl === -1 ? chunk.length : nl;
      if (!skipping) {
        if (size + end - start > MAX_LINE_BYTES) { skipping = true; parts = []; size = 0; stats.long++; }
        else if (end > start) { parts.push(Buffer.from(chunk.subarray(start, end))); size += end - start; }
      }
      if (nl === -1) break;
      if (!skipping) { const line = Buffer.concat(parts, size).toString('utf8'); parts = []; size = 0; stats.lines++; yield line; }
      skipping = false; start = nl + 1;
    }
  }
  if (!skipping && size) { stats.lines++; yield Buffer.concat(parts, size).toString('utf8'); }
}

/** The lines of a JSONL log, read in pieces (a Codex archive is zstd-compressed; at most MAX_SESSION_BYTES unpacked). */
async function* logLines(file: string, stats: ReadStats, head = false): AsyncGenerator<string> {
  const piece = head ? HEAD_CHARS : FILE_PIECE_BYTES;
  if (!file.endsWith('.zst')) { yield* splitLines(filePieces(file, piece), stats); return; }
  if (typeof (zlib as any).createZstdDecompress !== 'function') throw new Error('unsupported');
  const raw = Readable.from(filePieces(file, piece));
  const unpack: NodeJS.ReadWriteStream & { destroy(e?: Error): void } = (zlib as any).createZstdDecompress();
  raw.on('error', (e) => unpack.destroy(e));
  raw.pipe(unpack);
  let used = 0;
  async function* capped(): AsyncGenerator<Buffer> {
    for await (const chunk of unpack as AsyncIterable<Buffer>) { used += chunk.length; if (used > MAX_SESSION_BYTES) throw new Error('too large'); yield chunk; }
  }
  try { yield* splitLines(capped(), stats); } finally { raw.destroy(); unpack.destroy(); }
}

/** Claude Code or Codex log: its turns, folder, start, title and parent (stops early with `head`, once the folder and first message are known). */
async function readLog(source: 'claude-code' | 'codex', file: string, head = false): Promise<SessionText> {
  const turns: Turn[] = []; let cwd: string | null = null; let startedAt: string | null = null;
  // Claude Code: a resumed conversation may hold copies of another conversation's records; those are read with that one.
  const dir = path.dirname(file); const known = new Map<string, boolean>();
  const others = (sid: string) => { if (!/^[0-9a-f-]{36}$/i.test(sid)) return false; if (!known.has(sid)) known.set(sid, false); return known.get(sid)!; };
  if (source === 'claude-code') { try { for (const n of await discoveryFs.readdir(dir)) if (n.endsWith('.jsonl')) known.set(n.slice(0, -6), true); } catch { /* none */ } }
  const st = newState(source, source === 'claude-code' ? path.basename(file, '.jsonl') : null, others);
  let scanned = 0;
  for await (const line of logLines(file, st.stats, head)) {
    // The list reads only the start: until the folder and the owner's first message are known (copies, summaries and
    // tool records come before it in resumed or forked chats), never more than HEAD_SCAN_BYTES.
    if (head && ((cwd && turns.some(t => t.role === 'user')) || (scanned += line.length) > HEAD_SCAN_BYTES)) break;
    if (!line.trim()) continue;
    let o: unknown; try { o = JSON.parse(line); } catch { st.stats.bad++; continue; }
    const r = stateTurns(st, o);
    if (r.cwd && !cwd) cwd = r.cwd;
    if (r.at && !startedAt) startedAt = r.at;
    for (const t of r.turns) {
      // A queued prompt is also written as a message once delivered: the owner said it once.
      if (t.role === 'user') { const k = t.text.replace(/\s+/g, ' ').trim(); if (st.seenUser.has(k)) continue; st.seenUser.add(k); }
      pushTurn(turns, t);
    }
  }
  return { turns, cwd, startedAt, ...(st.title ? { title: st.title } : {}), parentId: st.parentId, stats: st.stats };
}

/** Reads one conversation into turns plus its working folder. */
export async function readSession(ref: SessionRef, home?: string): Promise<SessionText> {
  const { source, file } = ref;
  guard(source, file, home);
  if (source === 'antigravity') {
    const c = (await readAntigravity(file)).get(ref.key ?? '');
    if (!c) throw new Error('gone');
    return { turns: c.turns, cwd: c.cwd, startedAt: c.updatedAt, title: c.title };
  }
  if (source === 'gemini-cli') {
    const c = ref.key ? geminiLog(await readJson(file, home)).find(x => x.key === ref.key) : await readGeminiChat(file, home);
    if (!c) throw new Error('gone');
    return { turns: c.turns, cwd: await geminiProjectRoot(path.dirname(ref.key ? file : path.dirname(file)), home), startedAt: c.startedAt };
  }
  const st = await discoveryFs.stat(file);
  if (st.size > MAX_SESSION_BYTES) throw new Error('too large');
  const s = await readLog(source, file);
  if (!s.cwd && source === 'claude-code') s.cwd = await claudeFolderCwd(path.dirname(file), home);
  return s;
}

type Head = { cwd: string | null; startedAt: string | null; title: string; turns: number | null; parentId: string | null };
const heads = new Map<string, { stamp: string; head: Head | null }>();
const headOfText = (s: SessionText, turns: number | null): Head | null => {
  const first = s.turns.find(t => t.role === 'user');
  return first ? { cwd: s.cwd, startedAt: s.startedAt, title: shownTitle(s.title || first.text, 120), turns, parentId: s.parentId ?? null } : null;
};
/** What the list shows of a conversation; small files are read in full, large ones only from the start. Kept until the file changes. */
async function headOf(f: Found, home?: string): Promise<Head | null> {
  const k = `${f.source}\0${f.file}\0${f.key ?? ''}`; const stamp = `${f.mtime}:${f.size}`;
  const hit = heads.get(k); if (hit?.stamp === stamp) return hit.head;
  let head: Head | null = null;
  try {
    guard(f.source, f.file, home);
    if (f.source === 'claude-code' || f.source === 'codex') {
      const full = f.size <= FULL_READ_BYTES && !f.file.endsWith('.zst');
      const s = await readLog(f.source, f.file, !full);
      head = headOfText(s, full ? s.turns.length : null);
    } else { const s = await readSession(f, home); head = headOfText(s, s.turns.length); }
  } catch { head = null; }
  heads.set(k, { stamp, head });
  return head;
}
/** A Claude Code log without a folder: the folder another conversation in the same Claude project folder ran in. */
export async function claudeFolderCwd(dir: string, home?: string): Promise<string | null> {
  let names: string[]; try { names = await discoveryFs.readdir(dir); } catch { return null; }
  for (const name of names.filter(n => n.endsWith('.jsonl')).sort()) {
    const file = path.join(dir, name); const st = await statOf(file);
    if (!st || !readable('claude-code', file, home)) continue;
    const h = await headOf({ source: 'claude-code', file, ...st }, home);
    if (h?.cwd) return h.cwd;
  }
  return null;
}

// ---- project roots ----
const segs = (p: string) => p.split(/[\\/]+/).filter(Boolean);
/** The last two folder names: the same project under another home or drive (e.g. an older Windows computer). */
export const tailKey = (p: string) => segs(p).slice(-2).join('/').toLowerCase();
/** A folder that is gone may be a subfolder of its project: its own last two names, then up to two levels up. */
const goneKeys = (p: string) => [0, 1, 2].map(up => segs(p).slice(0, segs(p).length - up)).filter(x => x.length >= 2).map(x => tailKey(x.join('/')));
const WORKTREE = [/^(.+)-wt[\\/][^\\/]+(?:[\\/].*)?$/, /^(.+)[\\/]\.claude[\\/]worktrees[\\/][^\\/]+(?:[\\/].*)?$/];
/** A Codex worktree, `~/.codex/worktrees/<name>/<repo>/…`: only the repository's folder name is known. */
const CODEX_WORKTREE = /[\\/]\.codex[\\/]worktrees[\\/][^\\/]+[\\/]([^\\/]+)/;
/**
 * A worktree folder belongs to its repository: `<repo>-wt/<name>/…` and `<repo>/.claude/worktrees/<name>/…`
 * (the innermost one). Used for folders that are gone; for a folder that exists, git says where its repository is.
 */
export function worktreeOwner(p: string): string { for (const re of WORKTREE) { const m = re.exec(p); if (m) return m[1]; } return p; }
const isDir = async (p: string) => (await discoveryFs.stat(p).catch(() => null))?.isDirectory() === true;
/** The git root above a folder; for a linked worktree, its main repository (never above the home folder). */
async function gitRoot(dir: string, home: string): Promise<string | null> {
  const top = await discoveryFs.realpath(home).catch(() => home);
  for (let d = dir; d !== top && d !== home; ) {
    const g = path.join(d, '.git');
    const st = await discoveryFs.lstat(g).catch(() => null);
    if (st?.isDirectory()) return d;
    if (st?.isFile()) {
      let text = ''; try { text = (await readRegularFile(g, 4096)).data.toString('utf8'); } catch { /* unreadable */ }
      const to = /^gitdir:\s*(.+?)\s*$/m.exec(text)?.[1];
      const main = to ? /^(.*)[\\/]\.git[\\/]worktrees[\\/][^\\/]+$/.exec(path.resolve(d, to)) : null;
      return main ? main[1] : d;
    }
    const up = path.dirname(d); if (up === d) return null; d = up;
  }
  return null;
}
export type ProjectRoot = { root: string; name: string; here: boolean };
/** The project a conversation's folder belongs to. */
export async function projectRoot(cwd: string | null, home = os.homedir()): Promise<ProjectRoot | null> {
  if (!cwd) return null;
  // A folder that is gone: a worktree folder stands for its repository, if that is here.
  const start = path.isAbsolute(cwd) && await isDir(cwd) ? cwd : worktreeOwner(cwd);
  if (!(path.isAbsolute(start) && await isDir(start))) return { root: start, name: segs(start).at(-1) ?? start, here: false };
  const real = await discoveryFs.realpath(start).catch(() => start);
  const root = await gitRoot(real, home) ?? real;
  return { root, name: segs(root).at(-1) ?? root, here: true };
}
const norm = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
/**
 * The owner's project for a conversation: its folder holds the conversation's
 * folder or root (deepest wins); else the only project inside the root; else the
 * same folder on another computer (last two names); else the only project named
 * like the root folder.
 */
export function matchProject<P extends { slug: string; name: string; folder: string | null }>(cwd: string | null, root: string | null, projects: P[]): P | undefined {
  const inside = (p: string | null, f: string) => !!p && (p === f || p.startsWith(f.endsWith(path.sep) ? f : f + path.sep));
  const one = (list: P[]) => (list.length === 1 ? list[0] : undefined);
  const withFolder = projects.filter(p => p.folder);
  const holding = withFolder.filter(p => inside(cwd, p.folder!) || inside(root, p.folder!)).sort((a, b) => b.folder!.length - a.folder!.length)[0];
  if (holding || !root) return holding;
  return one(withFolder.filter(p => inside(p.folder, root)))
    ?? goneKeys(root).map(k => one(withFolder.filter(p => tailKey(worktreeOwner(p.folder!)) === k))).find(Boolean)
    ?? (norm(segs(root).at(-1) ?? '') ? one(projects.filter(p => norm(p.slug) === norm(segs(root).at(-1)!) || norm(p.name) === norm(segs(root).at(-1)!))) : undefined);
}

const TEMPORARY = /(^|[\\/])(tmp|temp|var[\\/]folders|scratchpad)([\\/]|$)/i;
/**
 * The project drawer for a folder no Girru project claims (`project:<folder name>`),
 * so its project facts never land in the owner's own drawer. None for the home
 * folder, a drive or user folder, or a temporary folder.
 */
export function rootDrawerKey(root: string | null, home = os.homedir()): string | null {
  if (!root || root === home || isLibraryPath(root) || segs(root).length < 3 || segs(root).at(-1)!.startsWith('.') || /^(?:[a-z]:)?[\\/]*(?:users|home)[\\/][^\\/]+[\\/]*$/i.test(root)) return null;
  const rel = path.relative(home, root);
  if (TEMPORARY.test(rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel : root)) return null;
  const key = (segs(root).at(-1) ?? '').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
  return /^[a-z0-9][a-z0-9_-]{0,63}$/.test(key) ? key : null;
}

async function mapLimit<T, R>(list: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(list.length); let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (next < list.length) { const i = next++; out[i] = await fn(list[i]); } }));
  return out;
}
/** A plain file over its compressed copy (Codex), a Gemini event log over the JSON it was copied from. */
const preference = (f: Found) => (f.file.endsWith('.zst') || (f.source === 'gemini-cli' && f.file.endsWith('.json')) ? 0 : 1);
/** Every conversation once (by its stable id: the newest file of a Codex thread after a revert), newest first. */
async function everySession(home?: string, gaps?: Gaps): Promise<[string, Found][]> {
  const byId = new Map<string, Found>();
  for (const source of LOCAL_SOURCES) for (const f of await enumerate(source, home, gaps)) {
    const id = sessionId(f.source, f.file, f.key); const prev = byId.get(id);
    if (!prev || preference(f) > preference(prev) || (preference(f) === preference(prev) && prev.mtime < f.mtime)) byId.set(id, f);
  }
  return [...byId].sort((a, b) => b[1].mtime - a[1].mtime);
}

/**
 * Folders that are gone (an older computer, a removed worktree) mapped to the
 * same project here: the same last two folder names, a Codex worktree's repo
 * name, or the same path under a folder named like one of its parents.
 */
export async function relocateGoneRoots(roots: (ProjectRoot | null)[], home: string): Promise<Map<string, ProjectRoot | null>> {
  // A folder that is gone (older computer, removed worktree) joins the project here with the same last two folder names.
  const hereByTail = new Map<string, ProjectRoot | null>();
  for (const r of roots) if (r?.here) { const k = tailKey(r.root); const prev = hereByTail.get(k); hereByTail.set(k, prev === undefined || prev?.root === r.root ? r : null); }
  // …or the same folder found on this computer under a folder with the same name as one of its parents (e.g. C:\MAMP\htdocs\shop → ~/…/htdocs/shop).
  const anchors = new Map<string, Set<string>>();
  for (const r of roots) if (r?.here) for (let d = path.dirname(r.root), i = 0; i < 3 && d !== home && d !== path.dirname(d); d = path.dirname(d), i++) {
    const k = path.basename(d).toLowerCase(); if (!anchors.has(k)) anchors.set(k, new Set()); anchors.get(k)!.add(d);
  }
  const byName = new Map<string, ProjectRoot | null>();
  for (const r of roots) if (r?.here) { const k = r.name.toLowerCase(); const prev = byName.get(k); byName.set(k, prev === undefined || prev?.root === r.root ? r : null); }
  const moved = new Map<string, ProjectRoot | null>();
  for (const r of roots) if (r && !r.here && !moved.has(r.root)) {
    const gone = r.root;
    let found: ProjectRoot | null = goneKeys(gone).map(k => hereByTail.get(k)).find(Boolean) ?? null;
    const codexRepo = CODEX_WORKTREE.exec(gone)?.[1];
    if (!found && codexRepo) found = byName.get(codexRepo.toLowerCase()) ?? null;
    const parts = segs(gone);
    for (let i = parts.length - 2; !found && i >= Math.max(0, parts.length - 5); i--) {
      for (const a of anchors.get(parts[i].toLowerCase()) ?? []) {
        const candidate = path.join(a, ...parts.slice(i + 1));
        if (await isDir(candidate)) { found = await projectRoot(candidate, home); break; }
      }
    }
    moved.set(gone, found?.here ? found : null);
  }
  return moved;
}

/** Every conversation on this computer, newest first, with its project root (title = start of the first human message). */
export async function listLocalSessions(home?: string): Promise<LocalSession[]> {
  const found = (await everySession(home)).filter(([, f]) => f.size <= MAX_SESSION_BYTES);
  const read = await mapLimit(found, 16, async ([id, f]) => ({ id, f, h: await headOf(f, home) }));
  const listed = read.filter((x): x is typeof x & { h: Head } => x.h !== null);
  // A Claude Code log without a folder takes the folder of another log in the same Claude project folder.
  const dirCwd = new Map<string, string>();
  for (const x of listed) if (x.f.source === 'claude-code' && x.h.cwd && !dirCwd.has(path.dirname(x.f.file))) dirCwd.set(path.dirname(x.f.file), x.h.cwd);
  const roots = new Map<string, Promise<ProjectRoot | null>>();
  const rootOf = (cwd: string | null) => { if (!cwd) return Promise.resolve(null); if (!roots.has(cwd)) roots.set(cwd, projectRoot(cwd, home ?? os.homedir())); return roots.get(cwd)!; };
  const rows = await Promise.all(listed.map(async ({ id, f, h }) => {
    const cwd = h.cwd ?? (f.source === 'claude-code' ? dirCwd.get(path.dirname(f.file)) ?? null : null);
    return { id, f, h, cwd, root: await rootOf(cwd) };
  }));
  const moved = await relocateGoneRoots(rows.map(r => r.root), home ?? os.homedir());
  return rows.map(({ id, f, h, cwd, root }) => {
    const r = root && !root.here ? moved.get(root.root) ?? root : root;
    return { id, legacyId: legacySessionId(f.source, f.file, f.key), aliases: sessionAliases(f.source, f.file, f.key), fingerprint: `${Math.round(f.mtime)}:${f.size}`, parentId: h.parentId, source: f.source, cwd, root: r?.root ?? null, rootName: r?.name ?? null, title: h.title, startedAt: h.startedAt, updatedAt: new Date(f.mtime).toISOString(), bytes: f.size, turns: h.turns };
  });
}

/**
 * The conversation behind an opaque id, current or earlier form (only conversations under the known roots).
 * The id always leads to the file the list shows for it (the newest file of a Codex thread, the event log of a Gemini chat).
 */
export async function findSession(id: string, home?: string): Promise<SessionRef | null> {
  if (!/^[0-9a-f]{32}$/.test(id)) return null;
  // An earlier id may name a file that is no longer the newest of its conversation: it still leads to the conversation.
  let current: string | null = null;
  const all: Found[] = [];
  for (const source of LOCAL_SOURCES) for (const f of await enumerate(source, home)) { all.push(f); if (!current && sessionAliases(f.source, f.file, f.key).includes(id)) current = sessionId(f.source, f.file, f.key); }
  let hit: Found | null = null;
  for (const f of all) if (current && sessionId(f.source, f.file, f.key) === current && (!hit || preference(f) > preference(hit) || (preference(f) === preference(hit) && hit.mtime < f.mtime))) hit = f;
  if (!hit) return null;
  return { source: hit.source, file: hit.file, ...(hit.key ? { key: hit.key } : {}), legacyId: legacySessionId(hit.source, hit.file, hit.key), aliases: sessionAliases(hit.source, hit.file, hit.key) };
}
/**
 * Which of these conversations still have their history here (id -> last change), without reading any text. `sources` are
 * the apps whose folders were all read and hold at least one conversation: only for these "not found" means "gone".
 * `unsure` are conversations whose file is there and could not be read (or is empty just now).
 */
export async function sessionPresence(ids: readonly string[], home?: string): Promise<{ found: Map<string, string>; sources: Set<LocalSource>; unsure: Set<string> }> {
  const wanted = new Set(ids), found = new Map<string, string>(), sources = new Set<LocalSource>(), unsure = new Set<string>(), gaps: Gaps = { sources: new Set(), files: [] };
  for (const [, f] of await everySession(home, gaps)) {
    sources.add(f.source);
    for (const id of sessionAliases(f.source, f.file, f.key)) if (wanted.has(id)) found.set(id, new Date(f.mtime).toISOString());
  }
  for (const s of gaps.sources) sources.delete(s);
  for (const f of gaps.files) for (const id of sessionAliases(f.source, f.file)) if (wanted.has(id)) unsure.add(id);
  return { found, sources, unsure };
}
/** The home folder as ~ (in archives, logs and messages a person may read or share). */
export const tildePath = (p: string, home = os.homedir()) => (home && (p === home || p.startsWith(home + path.sep)) ? `~${p.slice(home.length)}` : p);

/** A transcript as Markdown (for the archive and the memory agent). */
export function transcriptMarkdown(source: LocalSource, s: { turns: Turn[]; cwd: string | null; startedAt: string | null }): string {
  const who = SOURCE_NAMES[source];
  return [`# ${who} conversation`, s.cwd ? `Folder: ${tildePath(s.cwd)}` : '', s.startedAt ? `Started: ${s.startedAt}` : '', '',
    ...s.turns.map(t => `## ${t.role === 'user' ? 'Owner' : who}${t.older ? ' (earlier, shortened by the app)' : ''}\n\n${t.text}`)].filter((l, i) => l !== '' || i > 2).join('\n\n');
}
