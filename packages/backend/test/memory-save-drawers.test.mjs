// memory_save drawer errors: a drawer that is not open names the drawers that
// are; "project" (or the project's name) means the one open project drawer.
// Access is never widened: two open projects, or a closed one, stay refused.
// Throwaway DB + cwd, random test-only secrets, no network.
// Run: npx tsx --test test/memory-save-drawers.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const backendDir = fileURLToPath(new URL('../', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'ap-memory-save-drawers-'));
mkdirSync(join(dir, '.data'), { recursive: true });
process.chdir(dir);
process.env.HOME = dir;
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.AGENT_PLAYER_DATA_DIR = join(dir, '.data');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
process.env.MEMORY_GRAPH_MODEL = 'off';
globalThis.fetch = async (url) => { throw new Error(`unexpected network call in test: ${url}`); };
const quiet = () => {};
console.log = quiet; console.warn = quiet; console.info = quiet;

const { getDatabase, closeDatabase } = await import(join(backendDir, 'src/db/database.ts'));
const db = getDatabase();
await db.initialize();
const OWNER = 'ms-owner';
db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status) VALUES (?, 'ms@example.test', 'ms', 'x', 'owner', 'active')`).run(OWNER);
db.prepare(`INSERT INTO agents_config (id, name) VALUES ('ms-agent', 'Ms Agent')`).run();
db.prepare(`INSERT INTO chat_projects (id, user_id, name, slug) VALUES ('p-ms', ?, 'Brand App', 'brand-app')`).run(OWNER);
const { memorySaveTool, projectAlias, openDrawersText } = await import(join(backendDir, 'src/tools/memory/save.ts'));
test.after(() => { closeDatabase(); rmSync(dir, { recursive: true, force: true }); });

const ctx = (drawers) => ({ workspaceDir: dir, userId: OWNER, agentId: 'ms-agent', memoryDrawers: drawers });
const one = [{ kind: 'owner' }, { kind: 'experience' }, { kind: 'project', key: 'brand-app' }];
const saved = (drawer) => db.prepare("SELECT COUNT(*) AS n FROM memories WHERE user_id = ? AND drawer_kind = 'project' AND drawer_key = ?").get(OWNER, drawer).n;

test('a drawer that is not open: the error lists the open drawers', async () => {
  const r = await memorySaveTool.execute({ content: 'The release ships on Fridays', type: 'fact', drawer: 'project:other' }, ctx(one));
  assert.match(r.error, /not open for this conversation\. Open drawers: "owner", "experience", "project:brand-app"\./);
  const bad = await memorySaveTool.execute({ content: 'x', drawer: 'nonsense:??' }, ctx(one));
  assert.match(bad.error, /^Invalid drawer\. Open drawers: "owner", "experience", "project:brand-app"\./);
  assert.match(openDrawersText([{ kind: 'owner' }, { kind: 'project', key: 'a', readOnly: true }], (d) => !d.readOnly), /"owner", "project:a" \(read-only\)/);
  assert.equal(openDrawersText([]), 'No memory drawer is open for this conversation.');
});

test('"project", the project slug or the project name means the one open project drawer', async () => {
  const facts = ['The build runs on Linux', 'Docs live in the wiki', 'The logo is teal', 'Tests use node test', 'Releases are signed', 'The API is versioned'];
  for (const [i, drawer] of ['project', 'Project', 'project:', 'brand-app', 'Brand App', 'project:Brand App'].entries()) {
    const before = saved('brand-app');
    const r = await memorySaveTool.execute({ content: facts[i], type: 'fact', importance: 4, drawer }, ctx(one));
    assert.equal(r.error, undefined, `${drawer}: ${JSON.stringify(r)}`);
    assert.equal(saved('brand-app'), before + 1, drawer);
  }
});

test('the alias never widens access: two open projects, or none, stay refused', async () => {
  const two = [...one, { kind: 'project', key: 'second' }];
  const r = await memorySaveTool.execute({ content: 'x', drawer: 'project' }, ctx(two));
  assert.match(r.error, /^Invalid drawer\. Open drawers: .*"project:brand-app", "project:second"/);
  assert.equal(projectAlias('project', two), null);
  const none = await memorySaveTool.execute({ content: 'x', drawer: 'project' }, ctx([{ kind: 'owner' }]));
  assert.match(none.error, /^Invalid drawer\. Open drawers: "owner"\./);
  assert.equal(projectAlias('Other Name', one, 'Brand App'), null);
  assert.deepEqual(projectAlias('brand app', one, 'Brand App'), { kind: 'project', key: 'brand-app' });
  assert.equal(saved('second'), 0);
});
