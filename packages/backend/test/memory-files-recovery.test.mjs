import { fileURLToPath as backendFixtureFileURLToPath } from 'node:url';
// MEM-TRUST-01 part 2: an interrupted write of the Girru section (AGENTS.md /
// CLAUDE.md / GEMINI.md) is recovered and shown, never taken for an outside edit.
// Run: node --import tsx --import ../../scripts/test-temp-root.mjs --test test/memory-files-recovery.test.mjs
// Throwaway DB + HOME + data folder, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';

const backendDir = backendFixtureFileURLToPath(new URL('../', import.meta.url));
const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ap-memrecover-')));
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
const OWNER = 'mr-owner';
db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status) VALUES (?, 'mr@example.test', 'mr', 'x', 'owner', 'active')`).run(OWNER);
db.prepare('UPDATE agents_config SET is_primary = 0').run();
db.prepare(`INSERT INTO agents_config (id, name, is_primary) VALUES ('mr-agent', 'Mr Agent', 1)`).run();

const { getMemoryStorage } = await import(join(backendDir, 'src/memory/storage.ts'));
await getMemoryStorage().initialize();
const { newMemory, saveVersioned } = await import(join(backendDir, 'src/memory/learning.ts'));
const B = await import(join(backendDir, 'src/memory/bridge/service.ts'));
const S = await import(join(backendDir, 'src/memory/bridge/store.ts'));
const PF = await import(join(backendDir, 'src/memory/bridge/project-files.ts'));
const { syncMemoryBridge } = await import(join(backendDir, 'src/memory/bridge/sync.ts'));
const P = await import(join(backendDir, 'src/discovery/places.ts'));
const { setSafeFileHooksForTests } = await import(join(backendDir, 'src/services/safe-file.ts'));
const { createProject } = await import(join(backendDir, 'src/repositories/chat-conversations.ts'));
const { repositories } = await import(join(backendDir, 'src/repositories/index.ts'));
const { getMemoryIndexer } = await import(join(backendDir, 'src/memory/indexer.ts'));
B.setBridgeEnv({ home: dir, env: {} });

test.after(() => { setSafeFileHooksForTests(null); try { getMemoryIndexer().close(); } catch { /* not opened */ } closeDatabase(); process.chdir(backendDir); rmSync(dir, { recursive: true, force: true }); });

const ACTOR = { userId: OWNER, role: 'owner' };
await P.setPlaces(OWNER, { allow: [join(dir, 'work')] });

/** A project whose files are on, with one fact written into AGENTS.md. */
async function projectWithFact(name, fact) {
  const folder = join(dir, 'work', name.toLowerCase());
  mkdirSync(folder, { recursive: true });
  const project = await createProject(OWNER, { name, folder });
  await syncMemoryBridge();
  assert.ok(existsSync(join(folder, 'AGENTS.md')), `${name}: project files are on`);
  const m = newMemory(OWNER, { kind: 'project', key: project.id }, { type: 'fact', importance: 8, content: fact }, {});
  await saveVersioned(m, OWNER, 'test');
  await syncMemoryBridge();
  return { folder, project, memory: m, agents: () => readFileSync(join(folder, 'AGENTS.md'), 'utf8') };
}
const stateOf = async (projectId, path = 'AGENTS.md') => (await PF.projectFiles(OWNER, projectId)).files.find((f) => f.path === path);

/** A rename that lands and then fails, as if Girru stopped right after writing `name` (before the journal is closed). */
function crashAfterWriting(folder, name) {
  let crashes = 0;
  setSafeFileHooksForTests({ rename: (from, to) => {
    renameSync(from, to);
    if (to === join(folder, name)) { crashes++; throw Object.assign(new Error('simulated stop after the write'), { code: 'EIO' }); }
  } });
  return () => crashes;
}

test('interrupted write, then Undo: shown as Waiting (not Changed in both), then AGENTS.md follows the memory', async () => {
  const ORIGINAL = 'Gamma builds are signed before release.';
  const EDITED = 'Gamma builds are signed and notarised before release.';
  const g = await projectWithFact('Gamma', ORIGINAL);
  assert.ok(g.agents().includes(ORIGINAL));
  assert.equal((await stateOf(g.project.id)).state, 'up_to_date');

  // The edit is written into AGENTS.md, then Girru stops before it records that.
  await repositories.memory.update(ACTOR, g.memory.id, { content: EDITED }, 'api');
  const crashes = crashAfterWriting(g.folder, 'AGENTS.md');
  await syncMemoryBridge();
  setSafeFileHooksForTests(null);
  assert.equal(crashes(), 1, 'the write was interrupted once');
  assert.ok(g.agents().includes(EDITED), 'the edit reached the file before the stop');
  assert.ok((await S.writeState(OWNER, g.project.id)).pendingHash, 'the journal shows an unfinished write');

  // Undo before the next round: the memory is back to what was last recorded as written.
  await repositories.memory.update(ACTOR, g.memory.id, { content: ORIGINAL }, 'api');
  const during = await stateOf(g.project.id);
  assert.equal(during.state, 'waiting', 'Girru\'s own unfinished write is Waiting, not an outside edit');
  assert.equal((await PF.projectFiles(OWNER, g.project.id)).needsYou, false);

  // The next round (a restart's first round) finishes it.
  await syncMemoryBridge();
  assert.ok(!g.agents().includes(EDITED), 'AGENTS.md no longer holds the undone edit');
  assert.ok(g.agents().includes(ORIGINAL), 'AGENTS.md says what the memory says');
  assert.equal((await stateOf(g.project.id)).state, 'up_to_date');
  assert.deepEqual(await S.writeState(OWNER, g.project.id), { pendingHash: null, attempts: 0, error: null });
});

test('a folder that keeps failing stops after five tries, shows Could not write, never blocks other projects; ⌘R writes it', async () => {
  const d = await projectWithFact('Delta', 'Delta uses tabs.');
  const e = await projectWithFact('Epsilon', 'Epsilon uses spaces.');
  await repositories.memory.update(ACTOR, d.memory.id, { content: 'Delta uses tabs, width four.' }, 'api');
  await repositories.memory.update(ACTOR, e.memory.id, { content: 'Epsilon uses spaces, width two.' }, 'api');

  let tries = 0;
  setSafeFileHooksForTests({ rename: (from, to) => {
    if (to === join(d.folder, 'AGENTS.md')) { tries++; throw Object.assign(new Error('disk full'), { code: 'ENOSPC' }); }
    renameSync(from, to);
  } });
  for (let i = 0; i < S.MAX_WRITE_ATTEMPTS; i++) await syncMemoryBridge();
  assert.ok(e.agents().includes('width two'), 'the other project is written in the same rounds');
  assert.equal(tries, S.MAX_WRITE_ATTEMPTS);
  const stopped = await stateOf(d.project.id);
  assert.equal(stopped.state, 'could_not_write');
  assert.match(stopped.reason, /disk full/);
  assert.equal((await PF.projectFiles(OWNER, d.project.id)).needsYou, true);
  await syncMemoryBridge();
  assert.equal(tries, S.MAX_WRITE_ATTEMPTS, 'no sixth try of the same inputs');

  // The disk is fine again; the owner's "write again" (⌘R) tries once more.
  setSafeFileHooksForTests(null);
  const r = await PF.rewriteFiles(OWNER, d.project.id);
  assert.equal(r.project.files.find((f) => f.path === 'AGENTS.md').state, 'up_to_date');
  assert.ok(d.agents().includes('width four'));
  assert.equal((await S.writeState(OWNER, d.project.id)).pendingHash, null);
});

test('an owner edit after the preview: refused, nothing written, the journal unchanged', async () => {
  const z = await projectWithFact('Zeta', 'Zeta ships on Fridays.');
  await repositories.memory.update(ACTOR, z.memory.id, { content: 'Zeta ships on Thursdays.' }, 'api');
  const preview = await B.filesPreview(OWNER, z.project.id);
  writeFileSync(join(z.folder, 'AGENTS.md'), `${z.agents()}\nMy own note.\n`);
  await assert.rejects(B.filesApply(OWNER, z.project.id, { previewHash: preview.previewHash, confirm: true }), (err) => err.code === 'preview_stale');
  assert.ok(z.agents().includes('Fridays') && z.agents().includes('My own note.'), 'nothing written');
  assert.deepEqual(await S.writeState(OWNER, z.project.id), { pendingHash: null, attempts: 0, error: null });
  await syncMemoryBridge();
  assert.ok(z.agents().includes('Thursdays') && z.agents().includes('My own note.'), 'the round writes Girru\'s part and keeps the owner\'s note');
});

test('without the safe writer: temp files a crash left beside AGENTS.md are removed on the next write', async () => {
  process.env.GIRRU_STORE_P7 = '0';
  try {
    const t = await projectWithFact('Theta', 'Theta logs in UTC.');
    const stale = join(t.folder, `.AGENTS.md.${randomUUID()}.tmp`);
    const fresh = join(t.folder, `.AGENTS.md.${randomUUID()}.tmp`);
    const other = join(t.folder, `.notes.md.${randomUUID()}.tmp`);
    for (const f of [stale, fresh, other]) writeFileSync(f, 'half');
    const old = new Date(Date.now() - 5 * 60_000);
    utimesSync(stale, old, old); utimesSync(other, old, old);
    await repositories.memory.update(ACTOR, t.memory.id, { content: 'Theta logs in UTC with offsets.' }, 'api');
    await syncMemoryBridge();
    assert.ok(t.agents().includes('with offsets'));
    assert.equal(existsSync(stale), false, `${basename(stale)} removed`);
    assert.equal(existsSync(fresh), true, 'a temp file under a minute old is left (a write may be running)');
    assert.equal(existsSync(other), true, 'another file\'s temp file is not touched');
  } finally { delete process.env.GIRRU_STORE_P7; }
});
