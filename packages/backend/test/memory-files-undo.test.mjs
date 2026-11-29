import { fileURLToPath as backendFixtureFileURLToPath } from 'node:url';
// MEM-TRUST-01 B1: after an edit and its Undo, every Girru-written project file
// says what the memory says (AGENTS.md section and .girru/brief.md alike).
// Run: node --import tsx --import ../../scripts/test-temp-root.mjs --test test/memory-files-undo.test.mjs
// Throwaway DB + HOME + data folder, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const backendDir = backendFixtureFileURLToPath(new URL('../', import.meta.url));
const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ap-memundo-')));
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
const OWNER = 'mu-owner';
db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status) VALUES (?, 'mu@example.test', 'mu', 'x', 'owner', 'active')`).run(OWNER);
db.prepare('UPDATE agents_config SET is_primary = 0').run();
db.prepare(`INSERT INTO agents_config (id, name, is_primary) VALUES ('mu-agent', 'Mu Agent', 1)`).run();

const { getMemoryStorage } = await import(join(backendDir, 'src/memory/storage.ts'));
await getMemoryStorage().initialize();
const { newMemory, saveVersioned } = await import(join(backendDir, 'src/memory/learning.ts'));
const B = await import(join(backendDir, 'src/memory/bridge/service.ts'));
const { syncMemoryBridge } = await import(join(backendDir, 'src/memory/bridge/sync.ts'));
const P = await import(join(backendDir, 'src/discovery/places.ts'));
const { createProject } = await import(join(backendDir, 'src/repositories/chat-conversations.ts'));
const { repositories } = await import(join(backendDir, 'src/repositories/index.ts'));
const { getMemoryIndexer } = await import(join(backendDir, 'src/memory/indexer.ts'));
B.setBridgeEnv({ home: dir, env: {} });

test.after(() => { try { getMemoryIndexer().close(); } catch { /* not opened */ } closeDatabase(); process.chdir(backendDir); rmSync(dir, { recursive: true, force: true }); });

const ACTOR = { userId: OWNER, role: 'owner' };

test('edit then Undo: AGENTS.md and brief.md both follow the memory', async () => {
  const folder = join(dir, 'work', 'beta');
  mkdirSync(folder, { recursive: true });
  const project = await createProject(OWNER, { name: 'Beta', folder });
  await P.setPlaces(OWNER, { allow: [join(dir, 'work')] });
  await syncMemoryBridge();
  assert.ok(existsSync(join(folder, 'AGENTS.md')), 'project files are on');

  const ORIGINAL = 'Beta release notes are written in English.';
  const EDITED = 'Beta release notes are written in English and German.';
  const m = newMemory(OWNER, { kind: 'project', key: project.id }, { type: 'fact', importance: 8, content: ORIGINAL }, {});
  await saveVersioned(m, OWNER, 'test');

  const files = () => {
    const agents = readFileSync(join(folder, 'AGENTS.md'), 'utf8');
    const briefPath = join(folder, '.girru', 'brief.md');
    return { agents, brief: existsSync(briefPath) ? readFileSync(briefPath, 'utf8') : null };
  };
  const says = (text) => {
    const f = files();
    const where = [];
    if (f.agents.includes(text)) where.push('AGENTS.md');
    if (f.brief !== null && f.brief.includes(text)) where.push('brief.md');
    return { where, brief: f.brief !== null };
  };

  await syncMemoryBridge();
  assert.ok(says(ORIGINAL).where.includes('AGENTS.md'), 'the fact reaches AGENTS.md');

  await repositories.memory.update(ACTOR, m.id, { content: EDITED }, 'api');
  await syncMemoryBridge();
  assert.ok(says(EDITED).where.includes('AGENTS.md'), 'the edit reaches AGENTS.md');

  // Undo = the same PUT with the text from before the edit.
  await repositories.memory.update(ACTOR, m.id, { content: ORIGINAL }, 'api');
  await syncMemoryBridge();
  const after = files();
  assert.ok(!after.agents.includes(EDITED), 'AGENTS.md no longer holds the undone edit');
  assert.ok(after.agents.includes(ORIGINAL), 'AGENTS.md holds the text after Undo');
  if (after.brief !== null) {
    assert.ok(!after.brief.includes(EDITED) && after.brief.includes(ORIGINAL), 'brief.md agrees with AGENTS.md');
  }
});

test('edit then Undo: AGENTS.md follows in the same tick as brief.md (no minute lag)', async () => {
  const { storeP6Enabled } = await import(join(backendDir, 'src/services/store-p6.ts'));
  if (!storeP6Enabled()) return; // the instant brief sync exists only with P6 (on by default)
  const { syncP6Scopes } = await import(join(backendDir, 'src/memory/outbox/p6.ts'));
  const { projectionTick } = await import(join(backendDir, 'src/memory/outbox/projection.ts'));
  const folder = join(dir, 'work', 'gamma');
  mkdirSync(folder, { recursive: true });
  const project = await createProject(OWNER, { name: 'Gamma', folder });
  await syncMemoryBridge();
  await syncP6Scopes();
  await projectionTick();

  const ORIGINAL = 'Gamma deploys from the release branch.';
  const EDITED = 'Gamma deploys from the main branch every Friday.';
  const m = newMemory(OWNER, { kind: 'project', key: project.id }, { type: 'fact', importance: 8, content: ORIGINAL }, {});
  await saveVersioned(m, OWNER, 'test');
  await projectionTick();
  const agents = () => readFileSync(join(folder, 'AGENTS.md'), 'utf8');
  const brief = () => readFileSync(join(folder, '.girru', 'brief.md'), 'utf8');
  assert.ok(brief().includes(ORIGINAL), 'brief.md has the new fact');
  assert.ok(agents().includes(ORIGINAL), 'AGENTS.md has it in the same tick');

  await repositories.memory.update(ACTOR, m.id, { content: EDITED }, 'api');
  await projectionTick();
  assert.ok(brief().includes(EDITED) && agents().includes(EDITED), 'both files take the edit at once');

  await repositories.memory.update(ACTOR, m.id, { content: ORIGINAL }, 'api'); // Undo
  await projectionTick();
  assert.ok(!brief().includes(EDITED) && brief().includes(ORIGINAL), 'brief.md is back');
  assert.ok(!agents().includes(EDITED) && agents().includes(ORIGINAL), 'AGENTS.md is back in the same tick (B1)');
});
