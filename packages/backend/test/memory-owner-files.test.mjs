import { fileURLToPath as backendFixtureFileURLToPath } from 'node:url';
// MemorySearchProject S1e part 2: a memory in the owner's own project files.
// Found by meaning in the files Girru reads for memory, the closest line compared
// (same / something else / mentions it); "Update the file" replaces that one line
// after a preview, refuses a file changed since, and Undo puts it back.
// Run: node --import tsx --import ../../scripts/test-temp-root.mjs --test test/memory-owner-files.test.mjs
// Throwaway DB + HOME + data folder, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const backendDir = backendFixtureFileURLToPath(new URL('../', import.meta.url));
const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ap-ownerfiles-')));
mkdirSync(join(dir, '.data'), { recursive: true });
process.chdir(dir);
process.env.HOME = dir;
process.env.AGENT_PLAYER_CONFIG_DIR = join(dir, 'cli-config');
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
process.env.MEMORY_GRAPH_MODEL = 'off';
process.env.MEMORY_EMBEDDINGS = 'hash';
process.env.OLLAMA_URL = 'http://127.0.0.1:9';
process.env.GIRRU_DOC_INDEX = '1';
for (const k of ['CODEX_HOME', 'AGENT_PLAYER_DATA_DIR']) delete process.env[k];
globalThis.fetch = async (url) => { throw new Error(`unexpected network call in test: ${url}`); };
const quiet = () => {};
console.log = quiet; console.info = quiet; console.warn = quiet;

const { getDatabase, closeDatabase } = await import(join(backendDir, 'src/db/database.ts'));
const db = getDatabase();
await db.initialize();
const OWNER = 'of-owner';
db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status) VALUES (?, 'of@example.test', 'of', 'x', 'owner', 'active')`).run(OWNER);
db.prepare('UPDATE agents_config SET is_primary = 0').run();
db.prepare(`INSERT INTO agents_config (id, name, is_primary) VALUES ('of-agent', 'Of Agent', 1)`).run();

const { getMemoryStorage } = await import(join(backendDir, 'src/memory/storage.ts'));
await getMemoryStorage().initialize();
const { newMemory, saveVersioned } = await import(join(backendDir, 'src/memory/learning.ts'));
const B = await import(join(backendDir, 'src/memory/bridge/service.ts'));
const W = await import(join(backendDir, 'src/memory/bridge/where.ts'));
const O = await import(join(backendDir, 'src/memory/bridge/owner-files.ts'));
const PF = await import(join(backendDir, 'src/memory/bridge/project-files.ts'));
const L = await import(join(backendDir, 'src/memory/bridge/owner-file-links.ts'));
const { getProposal } = await import(join(backendDir, 'src/memory/memory-files.ts'));
const IX = await import(join(backendDir, 'src/memory/docs/indexer.ts'));
const { clearDocRecallCache } = await import(join(backendDir, 'src/memory/docs/recall.ts'));
const { syncMemoryBridge } = await import(join(backendDir, 'src/memory/bridge/sync.ts'));
const P = await import(join(backendDir, 'src/discovery/places.ts'));
const { createProject, findProject } = await import(join(backendDir, 'src/repositories/chat-conversations.ts'));
const { getMemoryIndexer } = await import(join(backendDir, 'src/memory/indexer.ts'));
B.setBridgeEnv({ home: dir, env: {} });

test.after(() => { try { getMemoryIndexer().close(); } catch { /* not opened */ } closeDatabase(); process.chdir(backendDir); rmSync(dir, { recursive: true, force: true }); });
await P.setPlaces(OWNER, { allow: [join(dir, 'work')] });

const CONTRIBUTING = '# Contributing\n\nThanks for helping.\n\n## Releases\n\n- Release notes are written in Arabic and English for every release.\n- Run the backend tests before each push.\n';

async function project(name, fact, files) {
  const folder = join(dir, 'work', name.toLowerCase());
  mkdirSync(join(folder, 'docs'), { recursive: true });
  for (const [rel, text] of Object.entries(files)) writeFileSync(join(folder, rel), text);
  const created = await createProject(OWNER, { name, folder });
  await syncMemoryBridge();
  const m = newMemory(OWNER, { kind: 'project', key: created.id }, { type: 'fact', importance: 8, content: fact }, {});
  await saveVersioned(m, OWNER, 'test');
  for (const id of await IX.ensureProjectSources(OWNER)) await IX.indexSource(id);
  clearDocRecallCache();
  return { folder, project: await findProject(OWNER, created.id), memory: m };
}

test('lines: list markers kept apart; closest line outside Girru\'s markers; same / something else / mentions it', () => {
  assert.deepEqual(O.splitLine('  - [x] Ship it'), { prefix: '  - [x] ', text: 'Ship it' });
  assert.deepEqual(O.splitLine('12. Ship it'), { prefix: '12. ', text: 'Ship it' });
  const text = '# Notes\n<!-- girru:start x -->\n- Release notes are written in English. <!-- girru:m=a v=1 -->\n<!-- girru:end -->\n- Release notes are written in Arabic and English.\n';
  assert.deepEqual(O.closestLine(text, 'Release notes are written in English'), { line: 5, text: 'Release notes are written in Arabic and English.' });
  assert.equal(O.closestLine('Nothing related here at all.', 'Release notes are written in English'), null);
  assert.equal(O.compareLine('Release notes are written in English.', 'Release notes are written in English'), 'same');
  assert.equal(O.compareLine('Release notes are written in Arabic and English.', 'Release notes are written in English only'), 'different');
  assert.equal(O.compareLine('The backend does not use SQLite.', 'The backend uses SQLite'), 'different');
  assert.equal(O.compareLine('Release notes are written in Arabic and English for every release.', 'Release notes are written in English for every release.'), 'different');
  assert.equal(O.compareLine('Run the backend tests before each push and after each merge.', 'Run the backend tests'), 'mentions');
  assert.equal(O.compareLine('See the release page for notes.', 'Release notes are written in English'), 'mentions');
});

test('Where it appears lists the owner\'s file with its line; another project and Girru\'s files are not listed', async () => {
  const k = await project('Sigma', 'Release notes are written in English for every release.', { 'docs/CONTRIBUTING.md': CONTRIBUTING, 'notes.pdf': 'x' });
  const w = await W.memoryWhere(OWNER, k.project, k.memory.id);
  const mine = w.ownerFiles.find((f) => f.path === 'docs/CONTRIBUTING.md');
  assert.ok(mine, JSON.stringify(w.ownerFiles));
  assert.equal(mine.line, 7);
  assert.equal(mine.state, 'different');
  assert.ok(!w.ownerFiles.some((f) => f.path.startsWith('.girru/') || f.path.endsWith('.pdf')));
  assert.match(W.whereText(w), /docs\/CONTRIBUTING\.md line 7 \(says something else\)/);
});

test('Update the file: preview, write only as previewed, Undo puts it back; refusals', async () => {
  const k = await project('Tau', 'Release notes are written in English for every release.', { 'docs/CONTRIBUTING.md': CONTRIBUTING });
  const file = join(k.folder, 'docs/CONTRIBUTING.md');
  const { preview } = await PF.updateFilePreview(OWNER, k.project.id, { id: k.memory.id, path: 'docs/CONTRIBUTING.md', line: '7' });
  assert.equal(preview.before, '- Release notes are written in Arabic and English for every release.');
  assert.equal(preview.after, '- Release notes are written in English for every release.');
  assert.equal(readFileSync(file, 'utf8'), CONTRIBUTING, 'a preview writes nothing');

  await assert.rejects(PF.updateFileApply(OWNER, k.project.id, { id: k.memory.id, path: 'docs/CONTRIBUTING.md', line: 7, previewHash: 'nope' }), (e) => e.code === 'changed');
  const done = await PF.updateFileApply(OWNER, k.project.id, { id: k.memory.id, path: 'docs/CONTRIBUTING.md', line: 7, previewHash: preview.previewHash });
  assert.equal(readFileSync(file, 'utf8'), CONTRIBUTING.replace('in Arabic and English', 'in English'));
  assert.ok((await L.ownerFileLinks(OWNER)).some((l) => l.memoryId === k.memory.id), 'the update is remembered');
  await PF.updateFileUndo(OWNER, k.project.id, done.undo);
  assert.equal(readFileSync(file, 'utf8'), CONTRIBUTING);
  assert.ok(!(await L.ownerFileLinks(OWNER)).some((l) => l.memoryId === k.memory.id), 'Undo forgets it: no question later');
  await assert.rejects(PF.updateFileUndo(OWNER, k.project.id, done.undo), (e) => e.code === 'undo_expired');

  // The file changed after the preview: nothing is written.
  const again = (await PF.updateFilePreview(OWNER, k.project.id, { id: k.memory.id, path: 'docs/CONTRIBUTING.md', line: 7 })).preview;
  writeFileSync(file, CONTRIBUTING + '\nMore.\n');
  await assert.rejects(PF.updateFileApply(OWNER, k.project.id, { id: k.memory.id, path: 'docs/CONTRIBUTING.md', line: 7, previewHash: again.previewHash }), (e) => e.code === 'changed');
  assert.equal(readFileSync(file, 'utf8'), CONTRIBUTING + '\nMore.\n');

  // Girru's own files, paths outside, other kinds of files, other projects' memories.
  for (const path of ['.girru/brief.md', '../x.md', '/etc/hosts', 'docs/a.pdf']) {
    await assert.rejects(PF.updateFilePreview(OWNER, k.project.id, { id: k.memory.id, path, line: 1 }), (e) => e.code === 'bad_path', path);
  }
  const other = await project('Upsilon', 'Upsilon deploys on Fridays.', { 'README.md': '# U\n' });
  await assert.rejects(PF.updateFilePreview(OWNER, k.project.id, { id: other.memory.id, path: 'docs/CONTRIBUTING.md', line: 7 }), (e) => e.status === 404);
});

test('part 3: a line that said the same and changed comes back to Needs you once, as an update of the memory', async () => {
  const SAME = '# Notes\n\n- Phi deploys from the main branch every Monday.\n- Other things.\n';
  const k = await project('Phi', 'Phi deploys from the main branch every Monday.', { 'docs/NOTES.md': SAME });
  const w = await W.memoryWhere(OWNER, k.project, k.memory.id);
  assert.equal(w.ownerFiles.find((f) => f.path === 'docs/NOTES.md')?.state, 'same');
  const link = (await L.ownerFileLinks(OWNER)).find((l) => l.memoryId === k.memory.id);
  assert.deepEqual([link?.path, link?.lineText], ['docs/NOTES.md', 'Phi deploys from the main branch every Monday.']);

  // Unchanged: nothing asked.
  assert.equal((await L.checkOwnerFileLinks(OWNER)).proposals, 0);
  // The owner's file now says something else: one proposal that would update this memory.
  writeFileSync(join(k.folder, 'docs/NOTES.md'), SAME.replace('every Monday', 'every Monday and Thursday'));
  const c = await L.checkOwnerFileLinks(OWNER);
  assert.equal(c.proposals, 1);
  const pr = await getProposal(OWNER, c.proposalIds[0]);
  assert.equal(pr.status, 'pending');
  assert.equal(pr.changes[0].op, 'update');
  assert.equal(pr.changes[0].id, k.memory.id);
  assert.match(pr.changes[0].after.content, /every Monday and Thursday/);
  // Asked once per change.
  assert.equal((await L.checkOwnerFileLinks(OWNER)).proposals, 0);
});

test('part 3: Update the file remembers the link; a gone memory drops it', async () => {
  const k = await project('Chi', 'Release notes are written in English for every release.', { 'docs/CONTRIBUTING.md': CONTRIBUTING });
  const { preview } = await PF.updateFilePreview(OWNER, k.project.id, { id: k.memory.id, path: 'docs/CONTRIBUTING.md', line: 7 });
  await PF.updateFileApply(OWNER, k.project.id, { id: k.memory.id, path: 'docs/CONTRIBUTING.md', line: 7, previewHash: preview.previewHash });
  assert.equal((await L.ownerFileLinks(OWNER)).find((l) => l.memoryId === k.memory.id)?.lineText, 'Release notes are written in English for every release.');
  await getMemoryStorage().delete(k.memory.id);
  await L.checkOwnerFileLinks(OWNER);
  assert.equal((await L.ownerFileLinks(OWNER)).some((l) => l.memoryId === k.memory.id), false);
});
