import { fileURLToPath as backendFixtureFileURLToPath } from 'node:url';
// MEM-TRUST-01 per-fact ids: each line Girru writes carries the id of its memory
// (with the version) or pinned fact, and memory_where finds it in the files.
// Run: node --import tsx --import ../../scripts/test-temp-root.mjs --test test/memory-where.test.mjs
// Throwaway DB + HOME + data folder, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const backendDir = backendFixtureFileURLToPath(new URL('../', import.meta.url));
const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ap-memwhere-')));
mkdirSync(join(dir, '.data'), { recursive: true });
process.chdir(dir);
process.env.HOME = dir;
process.env.AGENT_PLAYER_CONFIG_DIR = join(dir, 'cli-config');
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
process.env.MEMORY_GRAPH_MODEL = 'off';
for (const k of ['CODEX_HOME', 'AGENT_PLAYER_DATA_DIR']) delete process.env[k];
globalThis.fetch = async (url) => { throw new Error(`unexpected network call in test: ${url}`); };
const quiet = () => {};
console.log = quiet; console.info = quiet; console.warn = quiet;

const { getDatabase, closeDatabase } = await import(join(backendDir, 'src/db/database.ts'));
const db = getDatabase();
await db.initialize();
const OWNER = 'mw-owner';
db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status) VALUES (?, 'mw@example.test', 'mw', 'x', 'owner', 'active')`).run(OWNER);
db.prepare('UPDATE agents_config SET is_primary = 0').run();
db.prepare(`INSERT INTO agents_config (id, name, is_primary) VALUES ('mw-agent', 'Mw Agent', 1)`).run();

const { getMemoryStorage } = await import(join(backendDir, 'src/memory/storage.ts'));
await getMemoryStorage().initialize();
const { newMemory, saveVersioned } = await import(join(backendDir, 'src/memory/learning.ts'));
const B = await import(join(backendDir, 'src/memory/bridge/service.ts'));
const W = await import(join(backendDir, 'src/memory/bridge/where.ts'));
const PF = await import(join(backendDir, 'src/memory/bridge/project-files.ts'));
const { factMarks, withoutFactMarks } = await import(join(backendDir, 'src/memory/bridge/brief.ts'));
const { addPinnedFact } = await import(join(backendDir, 'src/memory/scopes/pinned.ts'));
const { projectKeyOf } = await import(join(backendDir, 'src/memory/project-keys.ts'));
const { syncMemoryBridge } = await import(join(backendDir, 'src/memory/bridge/sync.ts'));
const P = await import(join(backendDir, 'src/discovery/places.ts'));
const { createProject, findProject } = await import(join(backendDir, 'src/repositories/chat-conversations.ts'));
const { repositories } = await import(join(backendDir, 'src/repositories/index.ts'));
const { getMemoryIndexer } = await import(join(backendDir, 'src/memory/indexer.ts'));
B.setBridgeEnv({ home: dir, env: {} });

test.after(() => { try { getMemoryIndexer().close(); } catch { /* not opened */ } closeDatabase(); process.chdir(backendDir); rmSync(dir, { recursive: true, force: true }); });

const ACTOR = { userId: OWNER, role: 'owner' };
await P.setPlaces(OWNER, { allow: [join(dir, 'work')] });

async function projectWith(name, fact) {
  const folder = join(dir, 'work', name.toLowerCase());
  mkdirSync(folder, { recursive: true });
  const created = await createProject(OWNER, { name, folder });
  await syncMemoryBridge();
  const m = newMemory(OWNER, { kind: 'project', key: created.id }, { type: 'fact', importance: 8, content: fact }, {});
  await saveVersioned(m, OWNER, 'test');
  await syncMemoryBridge();
  return { folder, project: await findProject(OWNER, created.id), memory: m, agents: () => readFileSync(join(folder, 'AGENTS.md'), 'utf8') };
}

test('each line of AGENTS.md names its memory and version; an edit moves the version, memory_where tells which copy is older', async () => {
  const k = await projectWith('Kappa', 'Kappa answers support mail within a day.');
  const marks = factMarks(k.agents());
  assert.deepEqual(marks.filter((x) => x.id === k.memory.id), [{ kind: 'memory', id: k.memory.id, version: 1 }]);
  assert.ok(k.agents().includes(`Kappa answers support mail within a day. <!-- girru:m=${k.memory.id} v=1 -->`));

  let w = await W.memoryWhere(OWNER, k.project, k.memory.id);
  assert.deepEqual(w.files, [{ path: 'AGENTS.md', version: 1, current: true }]);
  assert.equal(w.inBrief, true);
  assert.equal(W.whereText(w), 'This memory (version 1) appears in AGENTS.md (version 1).');

  await repositories.memory.update(ACTOR, k.memory.id, { content: 'Kappa answers support mail within four hours.' }, 'api');
  w = await W.memoryWhere(OWNER, k.project, k.memory.id);
  assert.equal(w.version, 2);
  assert.deepEqual(w.files, [{ path: 'AGENTS.md', version: 1, current: false }]);
  assert.match(W.whereText(w), /AGENTS\.md \(version 1, older\)\. Girru rewrites the older copy/);

  await syncMemoryBridge();
  w = await W.memoryWhere(OWNER, k.project, k.memory.id);
  assert.deepEqual(w.files, [{ path: 'AGENTS.md', version: 2, current: true }]);
});

test('a pinned fact carries its own id; another project\'s memory is "not found"; a bad id is refused', async () => {
  const l = await projectWith('Lambda', 'Lambda builds with make.');
  const m = await projectWith('Mu', 'Mu builds with gradle.');
  const fact = await addPinnedFact(OWNER, { kind: 'project', id: projectKeyOf(l.project) }, 'Lambda never deploys on Fridays.', OWNER);
  await syncMemoryBridge();
  assert.ok(l.agents().includes(`Lambda never deploys on Fridays. <!-- girru:p=${fact.id} -->`));
  const w = await W.memoryWhere(OWNER, l.project, fact.id);
  assert.equal(w.kind, 'pinned');
  assert.deepEqual(w.files, [{ path: 'AGENTS.md', version: null, current: true }]);
  assert.equal(W.whereText(w), 'This pinned fact appears in AGENTS.md.');

  assert.equal(await W.memoryWhere(OWNER, l.project, m.memory.id), null, 'Mu\'s memory is not Lambda\'s');
  assert.equal(W.whereText(null), 'Not found in this project\'s memory or pinned facts.');
  await assert.rejects(W.memoryWhere(OWNER, l.project, '../AGENTS.md'), (err) => err.code === 'invalid_request');
});

test('a memory outside the files, and markers stripped from a copied line', async () => {
  const n = await projectWith('Nu', 'Nu uses Postgres.');
  // The folder's AGENTS.md is replaced by hand without Girru's section: the memory is in the brief, not in the files.
  writeFileSync(join(n.folder, 'AGENTS.md'), '# Notes\n');
  const w = await W.memoryWhere(OWNER, n.project, n.memory.id);
  assert.deepEqual(w.files, []);
  assert.match(W.whereText(w), /in the brief but not yet in the project files/);
  assert.equal(withoutFactMarks(`- Nu uses Postgres. <!-- girru:m=${n.memory.id} v=3 -->\n- Other`), '- Nu uses Postgres.\n- Other');
});

test('S1e: the details panel asks the same for the owner\'s project; another project\'s memory and a bad id are refused', async () => {
  const x = await projectWith('Xi', 'Xi ships on Tuesdays.');
  const y = await projectWith('Omicron', 'Omicron ships on Mondays.');
  const { where } = await PF.projectWhere(OWNER, x.project.id, x.memory.id);
  assert.equal(where.kind, 'memory');
  assert.deepEqual(where.files, [{ path: 'AGENTS.md', version: 1, current: true }]);
  await assert.rejects(PF.projectWhere(OWNER, x.project.id, y.memory.id), (err) => err.status === 404);
  await assert.rejects(PF.projectWhere(OWNER, x.project.id, '../x'), (err) => err.status === 400);
  await assert.rejects(PF.projectWhere(OWNER, 'no-such-project', x.memory.id), (err) => err.status === 404);
});
