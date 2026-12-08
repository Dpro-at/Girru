// MEM-SYNC-02: a Girru project without a folder is linked to the one project
// folder found with its name; Undo takes it off, cleans Girru's sections out of
// the project files, and the project is never linked by itself again.
// Run: node --import tsx --test test/memory-bridge-folder-links.test.mjs
// Throwaway DB + HOME, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const backendDir = fileURLToPath(new URL('../', import.meta.url));
const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ap-folder-links-')));
mkdirSync(join(dir, '.data'), { recursive: true });
process.chdir(dir);
process.env.HOME = dir;
process.env.AGENT_PLAYER_CONFIG_DIR = join(dir, 'cli-config');
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
process.env.MEMORY_GRAPH_MODEL = 'off';
for (const k of ['CODEX_HOME', 'AGENT_PLAYER_DATA_DIR', 'GIRRU_SOURCE_RUN']) delete process.env[k];
globalThis.fetch = async (url) => { throw new Error(`unexpected network call in test: ${url}`); };
const quiet = () => {};
console.log = quiet; console.info = quiet; console.warn = quiet;

const { getDatabase, closeDatabase } = await import(join(backendDir, 'src/db/database.ts'));
const db = getDatabase();
await db.initialize();
const OWNER = 'fl-owner';
db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status) VALUES (?, 'fl@example.test', 'fl', 'x', 'owner', 'active')`).run(OWNER);
const L = await import(join(backendDir, 'src/memory/bridge/folder-links.ts'));
const B = await import(join(backendDir, 'src/memory/bridge/service.ts'));
const C = await import(join(backendDir, 'src/repositories/chat-conversations.ts'));
const { removeGirruSections } = await import(join(backendDir, 'src/memory/bridge/managed-files.ts'));
const { getMemoryIndexer } = await import(join(backendDir, 'src/memory/indexer.ts'));
B.setBridgeEnv({ home: dir, env: {} });
test.after(() => { try { getMemoryIndexer().close(); } catch { /* not opened */ } closeDatabase(); process.chdir(backendDir); rmSync(dir, { recursive: true, force: true }); });

const folder = (...p) => { const f = join(dir, ...p); mkdirSync(f, { recursive: true }); return f; };

test('only a single, plain folder with the project\'s name is linked', async () => {
  const shop = folder('code', 'Shop-App');
  folder('code', '.claude', 'worktrees', 'shop-app'); // a copy, never a project
  const twinA = folder('a', 'twin'); const twinB = folder('b', 'twin');
  const taken = folder('code', 'taken');
  const p1 = await C.createProject(OWNER, { name: 'Shop App' });
  const p2 = await C.createProject(OWNER, { name: 'Twin' });
  await C.createProject(OWNER, { name: 'Owner set', folder: taken });
  const p4 = await C.createProject(OWNER, { name: 'Taken' });
  const linked = await L.linkProjectFolders(OWNER, [shop, join(dir, 'code', '.claude', 'worktrees', 'shop-app'), twinA, twinB, taken, dir]);
  assert.deepEqual(linked, [p1.id]);
  assert.equal((await C.findProject(OWNER, p1.id)).folder, shop);
  assert.equal((await C.findProject(OWNER, p2.id)).folder, null, 'two folders named twin: the owner chooses');
  assert.equal((await C.findProject(OWNER, p4.id)).folder, null, 'a folder another project has is not taken');
  assert.deepEqual((await L.folderLinks(OWNER)).map((l) => l.projectId), [p1.id]);
  assert.deepEqual(await L.linkProjectFolders(OWNER, [shop]), [], 'running again changes nothing');
});

test('Undo takes the folder off, cleans the files and never links the project again', async () => {
  const p = (await C.listProjects(OWNER)).find((x) => x.name === 'Shop App');
  const shop = p.folder;
  const M = await import(join(backendDir, 'src/memory/bridge/managed-files.ts'));
  writeFileSync(join(shop, 'AGENTS.md'), `# Mine\n\nKeep this.\n\n${M.GIRRU_START}\nGirru text\n${M.GIRRU_END}\n`);
  writeFileSync(join(shop, 'CLAUDE.md'), `${M.GIRRU_START}\nGirru text\n${M.GIRRU_END}\n`);
  const r = await B.folderLinkUndo(OWNER, p.id);
  assert.equal(r.undone, true);
  assert.equal((await C.findProject(OWNER, p.id)).folder, null);
  assert.equal(readFileSync(join(shop, 'AGENTS.md'), 'utf8').trim(), '# Mine\n\nKeep this.', 'the owner\'s own text stays');
  assert.equal(existsSync(join(shop, 'CLAUDE.md')), false, 'a file that held only our section is gone');
  assert.equal(r.filesChanged, 2);
  assert.deepEqual(await L.folderLinks(OWNER), []);
  assert.deepEqual(await L.linkProjectFolders(OWNER, [shop]), [], 'not linked by itself again');
  await assert.rejects(B.folderLinkUndo(OWNER, p.id), /no folder|not linked/);
});

test('removing Girru sections keeps the owner\'s text and deletes a file that held only ours', () => {
  const f = folder('clean');
  writeFileSync(join(f, 'AGENTS.md'), '# Mine\n');
  assert.equal(removeGirruSections(f), 0);
  assert.equal(readFileSync(join(f, 'AGENTS.md'), 'utf8'), '# Mine\n');
  assert.equal(existsSync(join(f, 'CLAUDE.md')), false);
});
