import { fileURLToPath as backendFixtureFileURLToPath } from 'node:url';
// Memory plan Phase 4 step 7: the night self-test. A question the owner answered becomes a test;
// each night it is asked again and must find its answer among the first three, else one reason.
// Run: node --import tsx --import ../../scripts/test-temp-root.mjs --test test/memory-self-test.test.mjs
// Throwaway DB + HOME + data folder, no network (hash vectors).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const backendDir = backendFixtureFileURLToPath(new URL('../', import.meta.url));
const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ap-selftest-')));
mkdirSync(join(dir, '.data'), { recursive: true });
process.chdir(dir);
process.env.HOME = dir;
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
process.env.MEMORY_GRAPH_MODEL = 'off';
process.env.MEMORY_EMBEDDINGS = 'hash';
process.env.OLLAMA_URL = 'http://127.0.0.1:9';
process.env.GIRRU_STORE_P9B = '1';
for (const k of ['CODEX_HOME', 'AGENT_PLAYER_DATA_DIR']) delete process.env[k];
globalThis.fetch = async (url) => { throw new Error(`unexpected network call in test: ${url}`); };
const quiet = () => {};
console.log = quiet; console.info = quiet; console.warn = quiet;

const { getDatabase, closeDatabase } = await import(join(backendDir, 'src/db/database.ts'));
const db = getDatabase();
await db.initialize();
const OWNER = 'st-owner';
db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status) VALUES (?, 'st@example.test', 'st', 'x', 'owner', 'active')`).run(OWNER);
const { getMemoryStorage } = await import(join(backendDir, 'src/memory/storage.ts'));
await getMemoryStorage().initialize();
const { newMemory, saveVersioned } = await import(join(backendDir, 'src/memory/learning.ts'));
db.prepare('CREATE TABLE memory_self_tests (owner_id TEXT, id TEXT, question TEXT)').run(); // an early build's table
const S = await import(join(backendDir, 'src/memory/quality/self-test.ts'));
const { getMemoryIndexer } = await import(join(backendDir, 'src/memory/indexer.ts'));
test.after(() => { try { getMemoryIndexer().close(); } catch { /* not opened */ } closeDatabase(); process.chdir(backendDir); rmSync(dir, { recursive: true, force: true }); });

let n = 0;
async function answered(question, fact, drawer = { kind: 'project', key: 'falcon' }) {
  const m = newMemory(OWNER, drawer, { type: 'fact', importance: 8, content: fact }, {});
  await saveVersioned(m, OWNER, 'test');
  const id = `oq-test-${++n}`;
  db.prepare(`INSERT INTO memory_open_questions (id, user_id, agent_id, question_hash, question, status, resolved_memory_id, asked_at, resolved_at) VALUES (?, ?, NULL, ?, ?, 'resolved', ?, ?, ?)`)
    .run(id, OWNER, `h${n}`, question, m.id, '2026-11-01T10:00:00Z', '2026-11-01T11:00:00Z');
  return { id, memory: m };
}

test('an answered question becomes a test and passes while its answer comes first; the line says so', async () => {
  const a = await answered('Which database does the Falcon server use?', 'Falcon: the server database is ClickHouse.');
  await answered('Who is the Falcon client contact?', 'Falcon: the client contact is Rana Saleh.');
  const r = await S.runSelfTest(OWNER);
  assert.equal(r.tests, 2); assert.equal(r.passed, 2); assert.equal(r.failed, 0);
  const row = await S.selfTestRow(OWNER, a.id);
  assert.equal(row.last_result, 'pass'); assert.equal(row.reason, null); assert.ok(row.rank >= 1 && row.rank <= 3);
  assert.equal(S.selfTestLine(r), 'Self-test: all 2 answered questions still find their answers');
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'memory_self_tests'").get().n, 0, 'the early table with question text is gone');
  assert.equal(await S.harvestSelfTests(OWNER), 0, 'a question becomes a test once');
});

test('a failure keeps one reason (pure); a test whose memory is gone is dropped', async () => {
  const ans = { id: 'a', drawer: { kind: 'project', key: 'falcon' }, createdAt: '2026-05-01' };
  const m = (id, drawer, at) => ({ id, drawer, createdAt: at });
  const p = { kind: 'project', key: 'falcon' }, q = { kind: 'project', key: 'harbor' };
  assert.deepEqual(S.judge(false, [], ans), { rank: 0, reason: 'no_reliable_memory' });
  assert.deepEqual(S.judge(true, [m('x', p, '2026-01-01')], ans), { rank: 0, reason: 'not_found' });
  assert.deepEqual(S.judge(true, [m('x', p, '2026-01-01'), ans], ans), { rank: 2, reason: null });
  const four = (top) => [top, m('y', p, '2026-06-01'), m('z', p, '2026-06-02'), ans];
  assert.equal(S.judge(true, four(m('x', p, '2026-01-01')), ans).reason, 'older_memory_first');
  assert.equal(S.judge(true, four(m('x', q, '2026-07-01')), ans).reason, 'other_project_first');
  assert.equal(S.judge(true, four(m('x', p, '2026-07-01')), ans).reason, 'other_memory_first');

  const gone = await answered('What colour is the Falcon office door?', 'Falcon: the office door is green.');
  await S.runSelfTest(OWNER);
  assert.ok(await S.selfTestRow(OWNER, gone.id));
  await getMemoryStorage().delete(gone.memory.id);
  const again = await S.runSelfTest(OWNER);
  assert.equal(again.tests, 2);
  assert.equal(await S.selfTestRow(OWNER, gone.id), undefined);
  // No question text is copied; when the open question itself is cleaned or forgotten, its test goes too.
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM pragma_table_info('memory_self_test_runs') WHERE name = 'question'").get().n, 0);
  const cleaned = await answered('Where is the Falcon backup kept?', 'Falcon: backups are kept in Vienna.');
  await S.runSelfTest(OWNER);
  db.prepare('DELETE FROM memory_open_questions WHERE id = ?').run(cleaned.id);
  await S.runSelfTest(OWNER);
  assert.equal(await S.selfTestRow(OWNER, cleaned.id), undefined);
  assert.match(S.selfTestLine({ tests: 3, passed: 2, failed: 1, reasons: { not_found: 1 } }), /2 of 3 answered questions still find their answers · 1 needs a look/);
  assert.equal(S.selfTestLine({ tests: 0, passed: 0, failed: 0, reasons: {} }), null);
});

test('the wording for one question', () => {
  assert.equal(S.selfTestLine({ tests: 1, passed: 1, failed: 0, reasons: {} }), 'Self-test: the answered question still finds its answer');
});
