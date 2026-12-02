/**
 * About you holds facts about the owner only (owner decision 2026-12-02):
 *
 *   1 what each connected coding app answers to "what do you know about me"
 *     (askAppsAboutMe; saved with the app as its source)
 *   2 personal facts our own model reads from files (local import, personalFact)
 *
 * Nothing else. Older imports put project and work notes there, and filled
 * Lessons with notes that never came from a real outcome. A one-time cleanup
 * puts that right, automatically, once per owner:
 *
 *   About you item, personal or written by the owner or a coding app   stays
 *   About you item that names one of the owner's projects               moves to that project
 *   any other About you item                                            goes to the Trash
 *   Lessons item that came from an import                               goes to the Trash
 *
 * Nothing is hard-deleted: Trash keeps every item restorable, and the whole
 * batch is recorded (app_settings) so Undo reverses exactly that batch.
 */

import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { q } from '../repositories/sql-steps.js';
import { getMemoryStorage } from './storage.js';
import { deleteVersioned, moveVersioned, newMemory, saveVersioned } from './learning.js';
import { restoreMemory } from './trash.js';
import { listProjects as listScopeProjects } from './scopes/store.js';
import { personalFact } from './import/local-import.js';
import { drawerId, sameDrawer, type DrawerRef } from './drawers.js';
import type { Memory } from './types.js';

const OWNER: DrawerRef = { kind: 'owner' };
const EXPERIENCE: DrawerRef = { kind: 'experience' };
const APP_SETTINGS_SQL = 'CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL)';
const CLEANUP_KEY = (ownerId: string) => `memory.about-you-cleanup:${ownerId}`;
const ASKED_KEY = (ownerId: string) => `memory.about-you-asked:${ownerId}`;
export const CLEANUP_REASON = 'about-you-cleanup:';

// ---------------------------------------------------------------------------
// Small key-value record (app_settings, both drivers)
// ---------------------------------------------------------------------------

async function readSetting<T>(key: string): Promise<T | null> {
  try {
    const row = await q.one<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', key);
    return row ? JSON.parse(row.value) as T : null;
  } catch { return null; }
}

async function writeSetting(key: string, value: unknown): Promise<void> {
  if (q.dialect === 'sqlite') await q.run(APP_SETTINGS_SQL);
  await q.run('INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
    key, JSON.stringify(value), Date.now());
}

// ---------------------------------------------------------------------------
// Which project does a text name?
// ---------------------------------------------------------------------------

export interface ProjectTerms { key: string; terms: string[] }

/** Words too common to name a project by themselves. */
const COMMON = new Set(['app', 'apps', 'web', 'api', 'test', 'tests', 'docs', 'doc', 'core', 'main', 'src', 'home', 'work', 'project', 'projects',
  'memory', 'agent', 'agents', 'chat', 'data', 'site', 'server', 'backend', 'frontend', 'mobile', 'new', 'demo', 'code', 'files', 'notes', 'tools', 'the', 'and']);
const UUIDISH = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;
const flat = (s: string) => ` ${s.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;

/** A name, slug or folder name as a match term ('' when too short, too common or an id). */
export function projectTerm(raw: string | null | undefined): string {
  if (!raw || UUIDISH.test(raw.trim())) return '';
  const t = flat(raw).trim();
  if (t.length < 3 || COMMON.has(t)) return '';
  return t;
}

/**
 * The project a text names: its name, slug or a folder name as whole words
 * ("agent_player", "Agent Player" and "agent-player" all match). The longest
 * matching term wins; null when no project is named.
 */
export function matchProjectByText(text: string, projects: readonly ProjectTerms[]): string | null {
  const t = flat(text);
  let best: { key: string; len: number } | null = null;
  for (const p of projects) {
    for (const term of p.terms) {
      if (!term || !t.includes(` ${term} `)) continue;
      if (!best || term.length > best.len) best = { key: p.key, len: term.length };
    }
  }
  return best?.key ?? null;
}

/** The owner's projects with the words that name them (name, slug, folder names). Trashed and library folders are left out. */
export async function projectTerms(ownerId: string): Promise<ProjectTerms[]> {
  const scopes = await listScopeProjects(ownerId);
  const chats = await q.all<{ id: string; slug: string; name: string; folder: string | null; extra_folders: string | null }>(
    'SELECT id, slug, name, folder, extra_folders FROM chat_projects WHERE user_id = ?', ownerId).catch(() => []);
  const byChat = new Map(chats.map((c) => [c.id, c]));
  const out: ProjectTerms[] = [];
  for (const p of scopes) {
    if (p.trashedAt || p.notProject) continue;
    const key = p.mergedInto || p.slug;
    const chat = p.chatProjectId ? byChat.get(p.chatProjectId) : undefined;
    const folders: string[] = [];
    if (chat?.folder) folders.push(chat.folder);
    try { for (const f of JSON.parse(chat?.extra_folders ?? '[]')) if (f && typeof f.path === 'string') folders.push(f.path); } catch { /* none */ }
    const terms = [...new Set([p.name, p.slug, chat?.slug, chat?.name, ...folders.map((f) => path.basename(f))].map(projectTerm).filter(Boolean))];
    if (terms.length) out.push({ key, terms });
  }
  return out;
}

// ---------------------------------------------------------------------------
// The one-time cleanup
// ---------------------------------------------------------------------------

export interface CleanupRecord {
  v: 1; batchId: string; ranAt: string;
  moved: Array<{ id: string; to: string }>;
  trashed: string[];
  lessons: string[];
  /** The notice was shown once (or the owner closed it). */
  seen: boolean;
  undoneAt: string | null;
  /** False while the run is under way: a run stopped half-way (the app closed) continues the same batch. */
  complete?: boolean;
}

export interface CleanupStatus {
  ran: boolean; batchId: string | null; ranAt: string | null;
  moved: number; trashed: number; lessons: number; total: number;
  /** True while the one notice should be shown (something moved, not yet seen, not undone). */
  notice: boolean; undone: boolean;
}

const meta = (m: Memory): Record<string, unknown> => (m.metadata && typeof m.metadata === 'object' ? m.metadata as Record<string, unknown> : {});

/** Where a stored item says it came from: metadata.source, and the provenance column when present. */
async function sourceColumns(ownerId: string): Promise<Map<string, string>> {
  try {
    const rows = await q.all<{ id: string; source: string | null }>("SELECT id, source FROM memories WHERE user_id = ? AND drawer_kind IN ('owner', 'experience')", ownerId);
    return new Map(rows.filter((r) => r.source).map((r) => [r.id, r.source!]));
  } catch { return new Map(); }
}

export type AboutYouVerdict = { action: 'keep' } | { action: 'move'; to: string } | { action: 'trash' };

/** What happens to one About you item (pure). */
export function classifyAboutYou(m: { content: string; source?: string | null; column?: string | null; client?: unknown }, projects: readonly ProjectTerms[]): AboutYouVerdict {
  const src = m.source ?? null;
  // Written by the owner by hand, or an app's answer about the owner: stays.
  if (src === 'coding_app' || (typeof m.client === 'string' && m.client)) return { action: 'keep' };
  if (src === 'owner' || src === 'memory_file' || (!src && m.column === 'owner')) return { action: 'keep' };
  if (personalFact(m.content)) return { action: 'keep' };
  const key = matchProjectByText(m.content, projects);
  return key ? { action: 'move', to: key } : { action: 'trash' };
}

/** True for a Lessons item an import wrote (no real tried outcome behind it). */
export function importedLesson(m: { source?: string | null; column?: string | null }): boolean {
  return m.source === 'import' || m.column === 'import';
}

export async function cleanupRecord(ownerId: string): Promise<CleanupRecord | null> {
  return readSetting<CleanupRecord>(CLEANUP_KEY(ownerId));
}

function statusOf(r: CleanupRecord | null): CleanupStatus {
  if (!r || r.complete === false) return { ran: false, batchId: null, ranAt: null, moved: 0, trashed: 0, lessons: 0, total: 0, notice: false, undone: false };
  const total = r.moved.length + r.trashed.length + r.lessons.length;
  return { ran: true, batchId: r.batchId, ranAt: r.ranAt, moved: r.moved.length, trashed: r.trashed.length, lessons: r.lessons.length, total,
    notice: total > 0 && !r.seen && !r.undoneAt, undone: !!r.undoneAt };
}

const running = new Map<string, Promise<CleanupRecord>>();

/**
 * Runs the cleanup once for this owner (idempotent: a recorded run is returned
 * as it is). Each item is handled on its own; one that cannot move (its topic
 * is taken in the project) goes to the Trash instead, still restorable.
 */
export function runAboutYouCleanup(ownerId: string, actor = 'system:about-you-cleanup'): Promise<CleanupRecord> {
  const busy = running.get(ownerId);
  if (busy) return busy;
  const p = (async () => {
    const done = await cleanupRecord(ownerId);
    if (done && done.complete !== false) return done;
    const storage = getMemoryStorage();
    const columns = await sourceColumns(ownerId);
    const projects = await projectTerms(ownerId);
    const record: CleanupRecord = done ?? { v: 1, batchId: randomUUID(), ranAt: new Date().toISOString(), moved: [], trashed: [], lessons: [], seen: false, undoneAt: null, complete: false };
    const reason = `${CLEANUP_REASON}${record.batchId}`;
    // Recorded before anything moves, and every few items, so Undo always covers what was moved.
    await writeSetting(CLEANUP_KEY(ownerId), record);
    let since = 0;
    const progress = async () => { if (++since >= 20) { since = 0; await writeSetting(CLEANUP_KEY(ownerId), record); } };
    for (const m of await storage.getByDrawers(ownerId, [OWNER])) {
      const md = meta(m);
      const verdict = classifyAboutYou({ content: m.content, source: typeof md.source === 'string' ? md.source : null, column: columns.get(m.id) ?? null, client: md.client }, projects);
      if (verdict.action === 'keep') continue;
      if (verdict.action === 'move') {
        try {
          if (await moveVersioned(ownerId, m.id, { kind: 'project', key: verdict.to }, actor, reason)) { record.moved.push({ id: m.id, to: `project:${verdict.to}` }); await progress(); continue; }
        } catch { /* topic taken there: to the Trash instead */ }
      }
      try { if (await deleteVersioned(ownerId, m.id, actor, reason)) record.trashed.push(m.id); } catch { /* left where it is */ }
      await progress();
    }
    for (const m of await storage.getByDrawers(ownerId, [EXPERIENCE])) {
      const md = meta(m);
      if (!importedLesson({ source: typeof md.source === 'string' ? md.source : null, column: columns.get(m.id) ?? null })) continue;
      try { if (await deleteVersioned(ownerId, m.id, actor, reason)) record.lessons.push(m.id); } catch { /* left where it is */ }
      await progress();
    }
    record.complete = true;
    await writeSetting(CLEANUP_KEY(ownerId), record);
    return record;
  })().finally(() => running.delete(ownerId));
  running.set(ownerId, p);
  return p;
}

export async function aboutYouCleanupStatus(ownerId: string): Promise<CleanupStatus> {
  return statusOf(await cleanupRecord(ownerId));
}

/** The one notice was shown: it is not shown again. */
export async function markCleanupSeen(ownerId: string): Promise<CleanupStatus> {
  const r = await cleanupRecord(ownerId);
  if (r && !r.seen) { r.seen = true; await writeSetting(CLEANUP_KEY(ownerId), r); }
  return statusOf(r);
}

export class CleanupUndoError extends Error {
  constructor(message: string, readonly status: number, readonly code: string) { super(message); }
}

/** Undo: every moved item goes back to About you, every trashed one comes back. Only this batch. */
export async function undoAboutYouCleanup(ownerId: string, actor: string): Promise<{ restored: number; failed: number; status: CleanupStatus }> {
  const r = await cleanupRecord(ownerId);
  if (!r) throw new CleanupUndoError('Nothing was moved out of About you', 404, 'not_found');
  if (r.undoneAt) throw new CleanupUndoError('This was undone already', 409, 'already_undone');
  const storage = getMemoryStorage();
  let restored = 0, failed = 0;
  for (const m of r.moved) {
    try {
      const live = await storage.getOwned(ownerId, m.id);
      if (live && sameDrawer(live.drawer ?? OWNER, OWNER)) { restored++; continue; }
      if (live && drawerId(live.drawer!) === m.to && await moveVersioned(ownerId, m.id, OWNER, actor, `undo ${CLEANUP_REASON}${r.batchId}`)) restored++;
      else failed++;
    } catch { failed++; }
  }
  for (const id of [...r.trashed, ...r.lessons]) {
    try { await restoreMemory(ownerId, id, actor); restored++; }
    catch (err) { if ((err as { code?: string })?.code === 'not_in_trash') restored++; else failed++; }
  }
  r.undoneAt = new Date().toISOString();
  r.seen = true;
  await writeSetting(CLEANUP_KEY(ownerId), r);
  return { restored, failed, status: statusOf(r) };
}

/** On start: the cleanup for every active owner account, in the background (never throws). */
export async function runAboutYouCleanupForOwners(): Promise<void> {
  try {
    const owners = await q.all<{ id: string }>("SELECT id FROM users WHERE role = 'owner' AND status = 'active'");
    for (const o of owners) {
      const r = await runAboutYouCleanup(o.id).catch((err) => { console.warn('[Memory] About you cleanup did not run:', (err as Error)?.message); return null; });
      if (r && r.moved.length + r.trashed.length + r.lessons.length) console.log(`[Memory] About you cleanup: moved ${r.moved.length}, to Trash ${r.trashed.length}, lessons to Trash ${r.lessons.length}`);
    }
  } catch (err) { console.warn('[Memory] About you cleanup did not run:', (err as Error)?.message); }
}

// ---------------------------------------------------------------------------
// "What do you know about me?" — asked of each connected coding app
// ---------------------------------------------------------------------------

export const ASK_PROMPT = 'What do you know about me, the person you work with? Answer as short facts, one per line. Only facts about me, not about projects.';
export const ASK_TIMEOUT_MS = 120_000;
const MAX_FACTS_PER_APP = 30;
const MAX_FACT_CHARS = 300;
/** Ask again after an import only when the last ask is older than this. */
export const ASK_AFTER_IMPORT_EVERY_MS = 7 * 24 * 60 * 60 * 1000;

type AppId = 'claude' | 'codex' | 'gemini';
type AppTool = { id: AppId; name: string; installed: boolean; signedIn: boolean };
type Run = (model: string, folder: string, prompt: string, signal: AbortSignal, options: { readOnly?: boolean }) => Promise<string>;
export interface AskDeps { tools?: () => Promise<readonly AppTool[]>; run?: Run; timeoutMs?: number }
export interface AskResult { apps: Array<{ id: AppId; name: string; state: 'saved' | 'not_connected' | 'no_answer'; saved: number }>; saved: number }

/** "Nothing known" answers carry no fact. */
const NO_FACT = /^(?:i (?:don'?t|do not) (?:know|have)|i have no|no (?:information|facts|memory)|nothing|i(?:'m| am) not (?:aware|sure)|as an ai|i cannot|i can'?t)\b/i;

/** The answer as facts: one per line, bullets and numbers removed, headings and "nothing known" lines left out. */
export function answerFacts(answer: string): string[] {
  const out: string[] = [];
  for (const raw of answer.split(/\r?\n/)) {
    const line = raw.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').replace(/\*\*/g, '').trim();
    if (line.length < 4 || line.length > MAX_FACT_CHARS || /^#/.test(line) || /:$/.test(line) || NO_FACT.test(line)) continue;
    out.push(line);
    if (out.length >= MAX_FACTS_PER_APP) break;
  }
  return out;
}

const norm = (s: string) => s.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * Asks every installed, signed-in coding app the question (read only, in an
 * empty temporary folder, with a time limit) and saves each new fact into
 * About you with the app as its source. Apps that are missing or signed out
 * are skipped; a fact already in About you is not saved again.
 */
export async function askAppsAboutMe(ownerId: string, deps: AskDeps = {}): Promise<AskResult> {
  const sub = await import('../services/subscription-chat.js');
  if (!deps.run && !sub.subscriptionEnabled()) return { apps: [], saved: 0 };
  const tools = await (deps.tools ?? (async () => (await import('../onboarding/first-run.js')).aiTools()))();
  const run: Run = deps.run ?? ((...a) => sub.runSubscription(...a));
  const known = new Set((await getMemoryStorage().getByDrawers(ownerId, [OWNER])).map((m) => norm(m.content)));
  const result: AskResult = { apps: [], saved: 0 };
  for (const tool of tools) {
    if (!tool.installed || !tool.signedIn) { result.apps.push({ id: tool.id, name: tool.name, state: 'not_connected', saved: 0 }); continue; }
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'girru-about-you-'));
    const abort = new AbortController(), timer = setTimeout(() => abort.abort(), deps.timeoutMs ?? ASK_TIMEOUT_MS);
    let answer = '';
    try { answer = await run(`subscription:${tool.id}`, folder, ASK_PROMPT, abort.signal, { readOnly: true }); }
    catch { answer = ''; }
    finally { clearTimeout(timer); await fs.rm(folder, { recursive: true, force: true }).catch(() => {}); }
    const facts = answerFacts(answer);
    if (!facts.length) { result.apps.push({ id: tool.id, name: tool.name, state: 'no_answer', saved: 0 }); continue; }
    let saved = 0;
    for (const fact of facts) {
      const n = norm(fact);
      if (!n || known.has(n)) continue;
      known.add(n);
      const m = newMemory(ownerId, OWNER, { type: 'fact', content: fact, importance: 6 }, { source: 'coding_app', client: tool.id, app: tool.name });
      await saveVersioned(m, `coding_app:${tool.id}`, `asked ${tool.name}: what do you know about me`);
      saved++;
    }
    result.apps.push({ id: tool.id, name: tool.name, state: 'saved', saved });
    result.saved += saved;
  }
  await writeSetting(ASKED_KEY(ownerId), { at: new Date().toISOString(), saved: result.saved }).catch(() => {});
  return result;
}

/** After an import finishes: ask the apps when that was not done in the last week (background; never throws). */
export async function askAppsAfterImport(ownerId: string, deps: AskDeps = {}): Promise<AskResult | null> {
  try {
    const last = await readSetting<{ at: string }>(ASKED_KEY(ownerId));
    if (last && Date.now() - Date.parse(last.at) < ASK_AFTER_IMPORT_EVERY_MS) return null;
    return await askAppsAboutMe(ownerId, deps);
  } catch { return null; }
}
