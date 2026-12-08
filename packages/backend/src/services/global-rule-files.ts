/**
 * INSTR-01 (board IN, approved 2026-12-08): one set of instructions for every coding app.
 *
 * IN1 — the rules that apply everywhere (Agents › Rules, all agents, no project) go into each
 * coding app's own file in the home folder, the files they read in every folder:
 *   ~/.claude/CLAUDE.md (Claude Code) · $CODEX_HOME or ~/.codex/AGENTS.md (Codex) · ~/.gemini/GEMINI.md
 *   (Gemini CLI and Antigravity).
 * Girru writes only its marked part (the same part a project's AGENTS.md gets); the owner's own
 * text stays byte for byte. The first write is the owner's button; each file's earlier bytes are
 * kept so Undo puts them back. After that, a rule change re-writes them by itself, except when
 * Girru runs from source (a developer copy never rewrites the real home files on its own).
 *
 * IN2 — what the owner already wrote in those files (and in linked projects' CLAUDE.md, AGENTS.md
 * and GEMINI.md, outside Girru's parts) is offered as suggested rules: one per list item, the same
 * text once even when it is in several files. Girru never edits the owner's own text (Q-IN-1).
 */
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { q } from '../repositories/sql-steps.js';
import { listRules, suggestRule, type AgentRule } from './agent-rules.js';
import { appPart, readPlain, rulesText, withPart, writeAtomic, RuleFilesError, type FileAction } from './agent-rule-files.js';
import { outsideManaged } from '../memory/bridge/managed-files.js';

export interface GlobalFile { app: 'claude-code' | 'codex' | 'gemini'; label: string; file: string; shown: string; action: FileAction }
export interface GlobalState { written: boolean; upToDate: boolean; canUndo: boolean; files: GlobalFile[]; rules: string }

let env: { home?: string; codexHome?: string } = {};
/** Tests: a throwaway home. */
export function setGlobalRuleEnv(next: { home?: string; codexHome?: string }): void { env = next; }
const home = () => env.home ?? os.homedir();

export function globalFiles(): Omit<GlobalFile, 'action'>[] {
  const h = home();
  const codex = env.codexHome ?? process.env.CODEX_HOME ?? path.join(h, '.codex');
  const list = [
    { app: 'claude-code' as const, label: 'Claude Code', file: path.join(h, '.claude', 'CLAUDE.md') },
    { app: 'codex' as const, label: 'Codex', file: path.join(codex, 'AGENTS.md') },
    { app: 'gemini' as const, label: 'Gemini CLI and Antigravity', file: path.join(h, '.gemini', 'GEMINI.md') },
  ];
  return list.map((f) => ({ ...f, shown: f.file.startsWith(h + path.sep) ? `~${f.file.slice(h.length)}` : f.file }));
}

let ready: Promise<void> | undefined;
function init() {
  return ready ??= (async () => {
    await q.run('CREATE TABLE IF NOT EXISTS agent_rule_global (id INTEGER PRIMARY KEY CHECK (id = 1), written_at TEXT, backup TEXT)');
    await q.run('CREATE TABLE IF NOT EXISTS agent_rule_file_seen (hash TEXT PRIMARY KEY, seen_at TEXT NOT NULL)');
  })().catch((e) => { ready = undefined; throw e; });
}

/** The everywhere rules, as the coding apps read them. */
async function everywhere(): Promise<AgentRule[]> {
  return (await listRules()).rules.filter((r) => !r.paused && r.who === 'all' && !r.projectId);
}
const partOf = async () => appPart('AGENTS.md', rulesText(await everywhere()));

export async function globalState(): Promise<GlobalState> {
  await init();
  const row = await q.one<{ written_at: string | null; backup: string | null }>('SELECT written_at, backup FROM agent_rule_global WHERE id = 1');
  const part = await partOf();
  const files: GlobalFile[] = [];
  for (const f of globalFiles()) {
    let cur: string | null | 'link';
    try { cur = await readPlain(f.file); } catch { cur = 'link'; }
    if (cur === 'link') { files.push({ ...f, action: 'link' }); continue; }
    const next = withPart(cur, part);
    files.push({ ...f, action: cur === null ? 'create' : cur === next ? 'unchanged' : cur.includes('<!-- girru:rules') ? 'update' : 'add' });
  }
  return { written: !!row?.written_at, upToDate: !!row?.written_at && files.every((f) => f.action === 'unchanged' || f.action === 'link'), canUndo: !!row?.backup, files, rules: rulesText(await everywhere()) };
}

let writing: Promise<unknown> = Promise.resolve();
const oneAtATime = <T>(fn: () => Promise<T>): Promise<T> => { const next = writing.catch(() => undefined).then(fn); writing = next; return next; };

async function writeAll(keepBackup: boolean): Promise<GlobalState> {
  const part = await partOf();
  const before: Record<string, string | null> = {};
  for (const f of globalFiles()) {
    const cur = await readPlain(f.file).catch(() => 'link' as const);
    if (cur === 'link') continue;
    const next = withPart(cur, part);
    if (cur === next) continue;
    const dir = path.dirname(f.file);
    const st = await fs.lstat(dir).catch(() => null);
    if (st && (st.isSymbolicLink() || !st.isDirectory())) continue;
    if (!st) await fs.mkdir(dir, { recursive: true, mode: 0o755 });
    before[f.file] = cur;
    await writeAtomic(f.file, next, dir);
  }
  const stamp = new Date().toISOString();
  if (keepBackup) await q.run('INSERT INTO agent_rule_global (id, written_at, backup) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET written_at = excluded.written_at, backup = excluded.backup', stamp, JSON.stringify(before));
  else await q.run('UPDATE agent_rule_global SET written_at = ? WHERE id = 1', stamp);
  return globalState();
}

/** The owner's button: write the three files now; their earlier bytes are kept for Undo. */
export function writeGlobalFiles(): Promise<GlobalState> {
  return oneAtATime(async () => { await init(); return writeAll(true); });
}

/** Undo the owner's last write: each file gets its earlier bytes back (a file Girru created goes). Writing stops until the owner writes again. */
export function undoGlobalFiles(): Promise<GlobalState> {
  return oneAtATime(async () => {
    await init();
    const row = await q.one<{ backup: string | null }>('SELECT backup FROM agent_rule_global WHERE id = 1');
    if (!row?.backup) throw new RuleFilesError('not_found', 'Nothing to undo');
    const before = JSON.parse(row.backup) as Record<string, string | null>;
    const known = new Set(globalFiles().map((f) => f.file));
    for (const [file, text] of Object.entries(before)) {
      if (!known.has(file)) continue;
      const cur = await readPlain(file).catch(() => 'link' as const);
      if (cur === 'link') continue;
      if (text === null) { if (cur !== null) await fs.rm(file, { force: true }); }
      else await writeAtomic(file, text, path.dirname(file));
    }
    await q.run('UPDATE agent_rule_global SET written_at = NULL, backup = NULL WHERE id = 1');
    return globalState();
  });
}

/** After a rule changes: keep the files the owner wrote in step (never from a source run). */
export async function syncGlobalFiles(): Promise<void> {
  if (process.env.GIRRU_SOURCE_RUN === '1') return;
  try {
    await oneAtATime(async () => { await init(); const s = await globalState(); if (s.written && !s.upToDate) await writeAll(false); });
  } catch { /* the next change tries again */ }
}

// ---- IN2: the owner's own instructions become suggested rules ----

/** The list items of the owner's own text (outside Girru's parts and code blocks), as plain sentences. */
export function ownInstructions(text: string): string[] {
  const out: string[] = [];
  let fence = false;
  for (const raw of outsideManaged(text).split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(raw)) { fence = !fence; continue; }
    if (fence) continue;
    const m = /^\s{0,3}(?:[-*+]|\d{1,2}[.)])\s+(.+)$/.exec(raw);
    if (!m) continue;
    const line = m[1].replace(/\*\*|__|`/g, '').replace(/\s+/g, ' ').trim();
    if (line.length < 15 || line.length > 300 || /^\[[ x]\]/i.test(line) || /^https?:\/\/\S+$/.test(line)) continue;
    out.push(/[.!?:)]$/.test(line) ? line : `${line}.`);
  }
  return out;
}
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

let lastLook = 0;
/**
 * Offer the owner's own instructions as suggested rules (at most every 10 minutes). Returns how
 * many were offered. A text the owner accepted or dismissed is never offered again.
 */
export async function suggestFromOwnFiles(ownerId: string, force = false): Promise<number> {
  if (!force && Date.now() - lastLook < 10 * 60_000) return 0;
  lastLook = Date.now();
  await init();
  const sources: { file: string; shown: string; projectId: string | null }[] = globalFiles().map((f) => ({ file: f.file, shown: f.shown, projectId: null }));
  const projects = await q.all<{ id: string; name: string; folder: string | null }>('SELECT id, name, folder FROM chat_projects WHERE user_id = ? AND folder IS NOT NULL', ownerId).catch(() => []);
  for (const p of projects.slice(0, 200)) for (const n of ['CLAUDE.md', 'AGENTS.md', 'GEMINI.md']) sources.push({ file: path.join(p.folder!, n), shown: `${p.name}/${n}`, projectId: p.id });
  const found = new Map<string, { text: string; projectId: string | null; from: string[] }>();
  for (const s of sources) {
    const text = await readPlain(s.file).catch(() => null);
    if (typeof text !== 'string' || text.length > 1024 * 1024) continue;
    for (const line of ownInstructions(text)) {
      const key = `${s.projectId ?? ''}:${norm(line)}`;
      const hit = found.get(key);
      if (hit) { if (!hit.from.includes(s.shown)) hit.from.push(s.shown); }
      else found.set(key, { text: line, projectId: s.projectId, from: [s.shown] });
    }
  }
  const existing = new Set((await q.all<{ text: string }>("SELECT text FROM agent_rules WHERE status IN ('active','suggested','dismissed')")).map((r) => norm(r.text)));
  let offered = 0;
  for (const [key, f] of found) {
    const hash = createHash('sha256').update(key).digest('hex');
    if (existing.has(norm(f.text)) || await q.one('SELECT hash FROM agent_rule_file_seen WHERE hash = ?', hash)) continue;
    try {
      await suggestRule({ text: f.text, projectId: f.projectId }, null, `From ${f.from.slice(0, 3).join(' and ')}`, 'file');
      offered++;
    } catch (e) {
      if (/20 suggestions/.test((e as Error).message)) break; // the owner's queue is full: try again later
      // Refused (an Outside project, a rule that does not pass the checks): never offered, never retried.
    }
    await q.run('INSERT INTO agent_rule_file_seen (hash, seen_at) VALUES (?, ?) ON CONFLICT(hash) DO NOTHING', hash, new Date().toISOString());
  }
  return offered;
}
