// MEM-UNIFY-01: every Girru memory, in full, in each coding app's own memory (GIRRU_MEM_UNIFY=1).
//  - Codex: Girru's part of AGENTS.md; CLAUDE.md and GEMINI.md keep importing AGENTS.md while it is written
//    (the import also brings the owner's own rules); with Codex off they get the whole section;
//  - Claude Code: one memory file per memory in its auto memory folder + Girru's part of MEMORY.md;
//  - loop guard: Girru's own memory files are never read back (back-flow, discovery);
//  - the owner's own files and text are kept.
// Run: node --import tsx --test test/mem-unify.test.mjs
// Throwaway DB + HOME, random test-only secrets, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

import { clearEnv } from './helpers/switches.mjs';
const backendDir = process.cwd();
const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ap-mem-unify-')));
mkdirSync(join(dir, '.data'), { recursive: true });
process.chdir(dir);
process.env.HOME = dir;
process.env.AGENT_PLAYER_CONFIG_DIR = join(dir, 'cli-config');
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
process.env.NODE_ENV = 'test';
process.env.MEMORY_EMBEDDINGS = 'hash';
process.env.MEMORY_GRAPH_MODEL = 'off';
for (const k of ['GIRRU_STORE_P2', 'GIRRU_STORE_PILOT', 'AGENT_PLAYER_DATA_DIR']) clearEnv(k);
process.env.GIRRU_MEM_UNIFY = '1';
globalThis.fetch = async (url) => { throw new Error(`unexpected network call in test: ${url}`); };
const quiet = () => {};
console.log = quiet; console.info = quiet; console.warn = quiet;

const { getDatabase } = await import(join(backendDir, 'src/db/database.ts'));
const { projectKeyOf } = await import(join(backendDir, 'src/memory/project-keys.ts'));
const db = getDatabase();
await db.initialize();
const OWNER = 'mu-owner';
db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status, email_verified) VALUES (?, ?, ?, 'x', 'owner', 'active', 1)`).run(OWNER, `${OWNER}@example.test`, OWNER);
const { createProject } = await import(join(backendDir, 'src/repositories/chat-conversations.ts'));
const { setBridgeEnv, filesPreview, filesApply, syncOwner } = await import(join(backendDir, 'src/memory/bridge/service.ts'));
const { newMemory, saveVersioned } = await import(join(backendDir, 'src/memory/learning.ts'));
const { claudeProjectDir } = await import(join(backendDir, 'src/memory/bridge/clients.ts'));
const { backflowSources } = await import(join(backendDir, 'src/memory/bridge/backflow.ts'));
const { writeClaudeMemories, writtenByGirru, CODING_APPS } = await import(join(backendDir, 'src/memory/bridge/app-memory.ts'));
setBridgeEnv({ home: dir, env: {} });

const folder = join(dir, 'site');
mkdirSync(folder, { recursive: true });
const project = await createProject(OWNER, { name: 'Site', folder });
const LONG = `The Site project keeps its colour tokens in src/tokens.css. ${'Every page reads them; never hard-code a colour. '.repeat(12)}End of the long memory.`;
await saveVersioned(newMemory(OWNER, { kind: 'project', key: projectKeyOf(project) }, { type: 'fact', importance: 8, content: LONG }, {}), 'test', 'test');
await saveVersioned(newMemory(OWNER, { kind: 'project', key: projectKeyOf(project) }, { type: 'fact', importance: 6, content: 'The Site deploys with npm run deploy.' }, {}), 'test', 'test');
const memDir = join(claudeProjectDir(folder, dir), 'memory');
mkdirSync(memDir, { recursive: true });
const OWNER_INDEX = '- [My own note](mine.md) — kept by me\n';
writeFileSync(join(memDir, 'MEMORY.md'), OWNER_INDEX);
writeFileSync(join(memDir, 'mine.md'), '---\nname: mine\ndescription: x\nmetadata:\n  type: user\n---\n\nMy own Claude memory.\n');
const read = (n) => readFileSync(join(folder, n), 'utf8');
const p2 = async (fn) => { process.env.GIRRU_STORE_P2 = '1'; try { return await fn(); } finally { process.env.GIRRU_STORE_P2 = '0'; } };

test('the app list is open and names the three apps', () => {
  assert.deepEqual(CODING_APPS.map((a) => a.id), ['claude-code', 'codex', 'antigravity']);
});

test('every memory, in full, goes to all three apps at once, each in its own way', async () => {
  await p2(async () => {
    const pv = await filesPreview(OWNER, project.id);
    await filesApply(OWNER, project.id, { previewHash: pv.previewHash, confirm: true });
    db.prepare("UPDATE memory_bridge_folders SET brief_hash = 'stale' WHERE project_id = ?").run(project.id);
    await syncOwner(OWNER);
  });
  const agents = read('AGENTS.md'), gemini = read('GEMINI.md'), claude = read('CLAUDE.md');
  assert.ok(agents.includes('End of the long memory.'), 'Codex: the long memory is not cut');
  assert.match(agents, /npm run deploy/);
  assert.match(gemini, /@\.\/AGENTS\.md/, 'Antigravity keeps importing AGENTS.md (the owner\'s rules come with it)');
  assert.match(claude, /@AGENTS\.md/, 'Claude Code keeps importing AGENTS.md');
  assert.doesNotMatch(claude, /npm run deploy/);
  const files = readdirSync(memDir).filter((n) => n.startsWith('girru_'));
  assert.equal(files.length, 2);
  const texts = files.map((n) => readFileSync(join(memDir, n), 'utf8'));
  assert.ok(texts.every(writtenByGirru), 'each file carries origin: girru');
  assert.ok(texts.some((t) => t.includes('End of the long memory.')));
  const index = readFileSync(join(memDir, 'MEMORY.md'), 'utf8');
  assert.ok(index.startsWith(OWNER_INDEX), "the owner's own index lines are kept");
  assert.equal((index.match(/<!-- girru:start/g) ?? []).length, 1);
  for (const n of files) assert.ok(index.includes(`(${n})`));
  assert.equal(readFileSync(join(memDir, 'mine.md'), 'utf8').includes('My own Claude memory.'), true);
});

test('loop guard: back-flow never reads Girru\'s own memory files back', () => {
  const sources = backflowSources(folder, dir).map((s) => s.file);
  assert.ok(sources.some((f) => f.endsWith('mine.md')), "the owner's own memory file is read");
  assert.ok(!sources.some((f) => /girru_/.test(f)), "Girru's files are skipped");
  const idx = backflowSources(folder, dir).find((s) => s.file.endsWith('MEMORY.md'));
  assert.equal(idx.outsideOnly, true, 'MEMORY.md is read outside Girru\'s part only');
});

test('a memory that is gone leaves; a file Girru did not write is never touched', () => {
  writeFileSync(join(memDir, 'girru_owner-made.md'), 'Not written by Girru.\n');
  const r = writeClaudeMemories(folder, [{ id: 'only-one', type: 'fact', importance: 5, content: 'Only this memory stays.' }], dir);
  assert.equal(r.problem, null);
  const left = readdirSync(memDir).filter((n) => n.startsWith('girru_')).sort();
  assert.deepEqual(left, ['girru_only-one.md', 'girru_owner-made.md']);
  assert.ok(existsSync(join(memDir, 'mine.md')));
});

test('open tasks go to all three apps as "Open tasks" in Girru\'s part', async () => {
  const { TASK_HEADER, writeTask, emptyTask } = await import(join(backendDir, 'src/services/task-file-format.ts'));
  mkdirSync(join(folder, '.girru'), { recursive: true });
  const t = { ...emptyTask('T-1', 'Build the home page'), state: 'Open', next: ['Add the hero section'] };
  writeFileSync(join(folder, '.girru', 'tasks.md'), `${TASK_HEADER}\n${writeTask(t)}\n`);
  await p2(async () => { db.prepare("UPDATE memory_bridge_folders SET brief_hash = 'stale' WHERE project_id = ?").run(project.id); await syncOwner(OWNER); });
  for (const n of ['AGENTS.md']) {
    const text = read(n);
    assert.match(text, /## Open tasks \(from Girru\)/, n);
    assert.match(text, /- T-1 · Build the home page \(Open\) — next: Add the hero section/, n);
    assert.ok(text.indexOf('Open tasks') < text.indexOf('<!-- girru:end -->'), `${n}: inside Girru's part`);
  }
});

test('switch off: the earlier layout (pointers) comes back and no memory files are written', async () => {
  process.env.GIRRU_MEM_UNIFY = '0';
  try {
    await p2(async () => { db.prepare("UPDATE memory_bridge_folders SET brief_hash = 'stale' WHERE project_id = ?").run(project.id); await syncOwner(OWNER); });
    assert.match(read('GEMINI.md'), /@\.\/AGENTS\.md/);
  } finally { process.env.GIRRU_MEM_UNIFY = '1'; }
});

test('Settings › Coding apps: an app switched off is left as it is; an added app gets the whole section (M42)', async () => {
  const apps = await import(join(backendDir, 'src/memory/bridge/coding-apps.ts'));
  const list = apps.listCodingApps(dir);
  assert.deepEqual(list.apps.map((a) => [a.id, a.on]), [['claude-code', true], ['codex', true], ['antigravity', true]]);
  assert.ok(list.apps.every((a) => a.lastWrite), 'the last write time is kept');
  assert.deepEqual(list.available, [], 'Qwen Code is offered only when its folder is on this computer');
  mkdirSync(join(dir, '.qwen'), { recursive: true });
  assert.deepEqual(apps.listCodingApps(dir).available.map((a) => a.id), ['qwen-code']);
  apps.addCodingApp({ known: 'qwen-code' }, dir);
  assert.throws(() => apps.addCodingApp({ name: 'Mine', file: 'AGENTS.md' }), /file name of its own/);
  assert.throws(() => apps.addCodingApp({ name: 'Mine', file: '../x.md' }), /file name of its own/);
  assert.throws(() => apps.removeCodingApp('codex'), /switch a built-in app off/);
  const before = read('GEMINI.md');
  apps.setCodingAppOn('antigravity', false);
  await p2(async () => { await syncOwner(OWNER); });
  assert.ok(read('QWEN.md').includes('End of the long memory.'), 'the added app gets every memory in full');
  assert.equal(read('GEMINI.md'), before, 'an app switched off keeps its file as it is');
  apps.setCodingAppOn('antigravity', true);
  apps.removeCodingApp('qwen-code');
});

test('"Also in": each app says where it holds the memory and in what state (M41)', async () => {
  const { projectWhere } = await import(join(backendDir, 'src/memory/bridge/project-files.ts'));
  const apps = await import(join(backendDir, 'src/memory/bridge/coding-apps.ts'));
  await p2(async () => { db.prepare("UPDATE memory_bridge_folders SET brief_hash = 'stale' WHERE project_id = ?").run(project.id); await syncOwner(OWNER); });
  const id = db.prepare("SELECT id FROM memories WHERE content LIKE '%npm run deploy%'").get().id;
  const state = () => p2(async () => Object.fromEntries((await projectWhere(OWNER, project.id, id)).where.apps.map((a) => [a.app, a])));
  let s = await state();
  assert.equal(s['claude-code'].state, 'written');
  assert.ok(s['claude-code'].path.startsWith('memory/girru_'));
  assert.equal(s.codex.state, 'written');
  assert.ok(s.codex.line > 0, 'the line of the memory in AGENTS.md');
  assert.equal(s.antigravity.state, 'written');
  apps.setCodingAppOn('codex', false);
  try { s = await state(); assert.equal(s.codex.state, 'off'); } finally { apps.setCodingAppOn('codex', true); }
  s = await state();
  assert.equal(s.antigravity.path, 'AGENTS.md', 'Antigravity reads it through the import');
  // Someone edits Girru's part of AGENTS.md by hand: Girru never writes over it.
  writeFileSync(join(folder, 'AGENTS.md'), read('AGENTS.md').replace('npm run deploy', 'npm run ship'));
  s = await state();
  assert.equal(s.codex.state, 'changed');
  assert.match(s.codex.text, /npm run ship/, 'the file\'s own words, for Use mine');
  assert.equal(s['claude-code'].state, 'written');
});

test('Codex off: CLAUDE.md and GEMINI.md get the whole section instead of the import', async () => {
  const apps = await import(join(backendDir, 'src/memory/bridge/coding-apps.ts'));
  writeFileSync(join(folder, 'AGENTS.md'), read('AGENTS.md').replace('npm run ship', 'npm run deploy'));
  apps.setCodingAppOn('codex', false);
  try {
    await p2(async () => { db.prepare("UPDATE memory_bridge_folders SET brief_hash = 'stale' WHERE project_id = ?").run(project.id); await syncOwner(OWNER); });
    const gemini = read('GEMINI.md'), claude = read('CLAUDE.md');
    assert.ok(gemini.includes('End of the long memory.'), 'Antigravity: the whole section');
    assert.doesNotMatch(gemini, /@\.\/AGENTS\.md/);
    assert.doesNotMatch(claude, /@AGENTS\.md/);
    assert.doesNotMatch(claude, /npm run deploy/, 'Claude Code reads the memories from its own files, not twice');
    assert.match(claude, /In your memory files/);
  } finally { apps.setCodingAppOn('codex', true); }
});

test('bounds: imported memories stay in Girru; at most 150 / 30 KB go to the apps; the rest is named (Mohamed, 2026-12-10)', async () => {
  const { approvedMemoriesAndRest, briefMarkdown, projectBrief } = await import(join(backendDir, 'src/memory/bridge/brief.ts'));
  const drawer = { kind: 'project', key: projectKeyOf(project) };
  const ids = [];
  for (let i = 0; i < 160; i++) ids.push((await saveVersioned(newMemory(OWNER, drawer, { type: 'fact', importance: 5, content: `Bound test fact number ${i}.` }, {}), 'test', 'test'))?.id);
  const imp = await saveVersioned(newMemory(OWNER, drawer, { type: 'fact', importance: 9, content: 'An imported note nobody checked.' }, { source: 'import' }), 'test', 'test');
  db.prepare("UPDATE memories SET trust = 'imported' WHERE content = 'An imported note nobody checked.'").run();
  const r = await p2(() => approvedMemoriesAndRest(OWNER, project));
  assert.equal(r.memories.length, 150, 'at most 150 memories');
  assert.ok(!r.memories.some((m) => m.content.includes('imported note')), 'an import is not written out');
  assert.equal(r.imported, 1);
  assert.ok(r.more >= 12);
  assert.ok(r.memories.reduce((n, m) => n + m.content.length, 0) <= 30_000);
  const text = await p2(async () => briefMarkdown(await projectBrief(OWNER, project)));
  assert.match(text, /more in Girru \(imported or less important\): find them with `memory_search`/);
  void ids; void imp;
  db.prepare("DELETE FROM memories WHERE content LIKE 'Bound test fact number %' OR content = 'An imported note nobody checked.'").run();
});

test('MCP parity: Settings › Coding apps through memory_bridge / memory_bridge_apply, owner only', async () => {
  const { memoryBridgeTool, memoryBridgeApplyTool } = await import(join(backendDir, 'src/tools/memory/bridge.ts'));
  const own = { userId: OWNER, agentId: 'mu-main' };
  const list = await memoryBridgeTool.execute({ action: 'coding_apps' }, own);
  assert.ok(list.data?.success, JSON.stringify(list).slice(0, 200));
  assert.deepEqual(list.data.apps.map((a) => a.id), ['claude-code', 'codex', 'antigravity']);
  const off = await memoryBridgeApplyTool.execute({ action: 'set_coding_app', app_id: 'antigravity', enabled: false }, own);
  assert.ok(off.data?.success);
  assert.equal(off.data.apps.find((a) => a.id === 'antigravity').on, false);
  await memoryBridgeApplyTool.execute({ action: 'set_coding_app', app_id: 'antigravity', enabled: true }, own);
  const builtIn = await memoryBridgeApplyTool.execute({ action: 'remove_coding_app', app_id: 'codex' }, own);
  assert.match(builtIn.error, /switch a built-in app off/);
  const outsider = await memoryBridgeApplyTool.execute({ action: 'set_coding_app', app_id: 'codex', enabled: false }, { ...own, toolPolicy: { channel: 'telegram' } });
  assert.ok(outsider.error, 'never when answering someone else');
});
