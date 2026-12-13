// MEM-UNIFY-TEST-01 (board M44): the acceptance walk, scripted.
// A new project "Bakery website"; the agent working on it saves what it learns with
// memory_save and writes its tasks in .girru/tasks.md, the way a chat "build this website"
// does; one memory is an import. After one sync every trusted memory and every open task
// is in Codex (AGENTS.md), Claude Code (its memory folder; CLAUDE.md imports AGENTS.md) and
// Antigravity (GEMINI.md imports AGENTS.md); the import stays in Girru; the Memory page's
// source tabs and "Also in" say where each one is; the agent sees the same through MCP.
// Throwaway DB + HOME, random test-only secrets, no network, no model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

import { clearEnv } from './helpers/switches.mjs';
const backendDir = process.cwd();
const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ap-mem-unify-m44-')));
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
for (const k of ['GIRRU_STORE_PILOT', 'AGENT_PLAYER_DATA_DIR']) clearEnv(k);
delete process.env.GIRRU_STORE_P2; // on by default, as in the app
delete process.env.GIRRU_MEM_UNIFY; // on by default
globalThis.fetch = async (url) => { throw new Error(`unexpected network call in test: ${url}`); };
const quiet = () => {};
console.log = quiet; console.info = quiet; console.warn = quiet;

const { getDatabase } = await import(join(backendDir, 'src/db/database.ts'));
const { projectKeyOf } = await import(join(backendDir, 'src/memory/project-keys.ts'));
const db = getDatabase();
await db.initialize();
const OWNER = 'm44-owner';
db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status, email_verified) VALUES (?, ?, ?, 'x', 'owner', 'active', 1)`).run(OWNER, `${OWNER}@example.test`, OWNER);
const { createProject } = await import(join(backendDir, 'src/repositories/chat-conversations.ts'));
const { setBridgeEnv, filesPreview, filesApply, syncOwner } = await import(join(backendDir, 'src/memory/bridge/service.ts'));
const { newMemory, saveVersioned } = await import(join(backendDir, 'src/memory/learning.ts'));
const { claudeProjectDir } = await import(join(backendDir, 'src/memory/bridge/clients.ts'));
const { memorySaveTool } = await import(join(backendDir, 'src/tools/memory/save.ts'));
const { memoryScopesTool } = await import(join(backendDir, 'src/tools/memory/scopes.ts'));
const { memoryBridgeTool } = await import(join(backendDir, 'src/tools/memory/bridge.ts'));
const { TASK_HEADER, writeTask, emptyTask } = await import(join(backendDir, 'src/services/task-file-format.ts'));
setBridgeEnv({ home: dir, env: {} });

const folder = join(dir, 'bakery-site');
mkdirSync(folder, { recursive: true });
const project = await createProject(OWNER, { name: 'Bakery website', folder });
const key = projectKeyOf(project);
const ctx = { userId: OWNER, agentId: 'm44-lead', workspaceDir: dir, memoryDrawers: [{ kind: 'project', key }, { kind: 'owner', key: '' }] };
const read = (n) => readFileSync(join(folder, n), 'utf8');
const memDir = join(claudeProjectDir(folder, dir), 'memory');

const LEARNED = [
  'The bakery site is a static site: plain HTML and CSS, no framework.',
  'Brand colours: flour white #FAF7F2 and crust brown #8B5A2B.',
  'The menu page lists bread, cakes and pastries.',
  'Opening hours: Tuesday to Sunday, 07:00 to 18:00; closed on Monday.',
];

test('M44 1/4: the agent saves what it learns and writes its tasks, like a chat "build this website"', async () => {
  for (const content of LEARNED) {
    const r = await memorySaveTool.execute({ content, type: 'fact', importance: 7, drawer: 'project' }, ctx);
    assert.ok(!r.error, `memory_save: ${r.error}`);
  }
  // A memory about money waits for the owner (memory hardening): it reaches no app until approved.
  const money = await memorySaveTool.execute({ content: 'Prices on the menu are in euro, bread from 2.50.', type: 'fact', importance: 7, drawer: 'project' }, ctx);
  assert.match(money.content[0].text, /Waiting for owner approval/);
  // An import (a file the apps read already): it stays in Girru.
  await saveVersioned(newMemory(OWNER, { kind: 'project', key }, { type: 'fact', importance: 9, content: 'Imported: the old site used WordPress.' }, { trust: 'imported', source: 'import' }), 'test', 'test');
  mkdirSync(join(folder, '.girru'), { recursive: true });
  const tasks = [
    { ...emptyTask('T-1', 'Build the home page'), state: 'Open', next: ['Hero with the shop photo'] },
    { ...emptyTask('T-2', 'Build the menu page'), state: 'Open', next: ['Bread, cakes, pastries'] },
    { ...emptyTask('T-3', 'Contact page with opening hours'), state: 'Open', next: ['Map and hours'] },
  ];
  writeFileSync(join(folder, '.girru', 'tasks.md'), `${TASK_HEADER}\n${tasks.map(writeTask).join('\n')}\n`);
});

test('M44 2/4: one sync puts every trusted memory and open task into all three apps', async () => {
  const pv = await filesPreview(OWNER, project.id);
  await filesApply(OWNER, project.id, { previewHash: pv.previewHash, confirm: true });
  db.prepare("UPDATE memory_bridge_folders SET brief_hash = 'stale' WHERE project_id = ?").run(project.id);
  await syncOwner(OWNER);
  const agents = read('AGENTS.md');
  for (const m of LEARNED) assert.ok(agents.includes(m), `Codex has: ${m}`);
  for (const t of ['T-1 · Build the home page', 'T-2 · Build the menu page', 'T-3 · Contact page with opening hours']) assert.ok(agents.includes(t), `Codex has task ${t}`);
  assert.doesNotMatch(agents, /WordPress/, 'the import stays in Girru');
  assert.doesNotMatch(agents, /2\.50/, 'a memory waiting for the owner reaches no app');
  assert.match(agents, /1 more in Girru/);
  assert.match(read('CLAUDE.md'), /@AGENTS\.md/, 'Claude Code reads AGENTS.md');
  assert.match(read('GEMINI.md'), /@\.\/AGENTS\.md/, 'Antigravity reads AGENTS.md');
  const files = readdirSync(memDir).filter((n) => n.startsWith('girru_'));
  assert.equal(files.length, LEARNED.length, 'Claude Code: one memory file per trusted memory');
  const all = files.map((n) => readFileSync(join(memDir, n), 'utf8')).join('\n');
  for (const m of LEARNED) assert.ok(all.includes(m), `Claude Code memory has: ${m}`);
  assert.doesNotMatch(all, /WordPress/);
  assert.match(readFileSync(join(memDir, 'MEMORY.md'), 'utf8'), /girru_/, "Claude Code's MEMORY.md lists Girru's files");
});

test('M44 3/4: the Memory page source tabs and "Also in" show where each memory is', async () => {
  const girru = await memoryScopesTool.execute({ action: 'memories', scope: `project:${key}`, app: 'girru' }, ctx);
  assert.ok(!girru.error, girru.error);
  const items = girru.data?.items ?? girru.data?.memories ?? [];
  assert.ok(items.length >= LEARNED.length, 'the Girru tab lists what the agent saved');
  const one = items.find((i) => String(i.preview).includes('Brand colours'));
  assert.ok(one, 'the brand colours memory is on the Girru tab');
  assert.equal(one.originApp, 'girru');
  assert.deepEqual(one.alsoIn, ['claude-code', 'codex', 'antigravity'], '"Also in": all three apps');
  const claudeTab = await memoryScopesTool.execute({ action: 'memories', scope: `project:${key}`, app: 'claude-code' }, ctx);
  assert.ok(!(claudeTab.data?.items ?? []).some((i) => i.originApp === 'girru'), 'the Claude Code tab lists only what came from Claude Code');
});

test('M44 4/4: the agent sees the same through MCP (coding apps, all on)', async () => {
  const r = await memoryBridgeTool.execute({ action: 'coding_apps' }, ctx);
  assert.ok(r.data?.success, r.error);
  assert.deepEqual(r.data.apps.filter((a) => a.on).map((a) => a.id), ['claude-code', 'codex', 'antigravity']);
  assert.equal(r.data.unify, true, 'on by default');
});
