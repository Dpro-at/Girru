// About you holds facts about the owner only (owner decision 2026-12-02).
//   cleanup   About you items that name a project move there, other non-personal ones go to the Trash,
//             import-made Lessons go to the Trash; once; Undo brings back exactly that batch
//   import    never writes into Lessons; About you gets personal facts only
//   ask apps  each connected coding app's answer becomes About you facts with the app as source (stubbed run)
// Run: node --import tsx --test test/memory-about-you.test.mjs
// Throwaway DB + cwd + HOME, random test-only secrets, no network (fetch refused).
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const backendDir = fileURLToPath(new URL('../', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'ap-about-you-'));
mkdirSync(join(dir, '.data'), { recursive: true });
process.chdir(dir);
process.env.HOME = dir;
process.env.USERPROFILE = dir;
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only

const realFetch = globalThis.fetch;
globalThis.fetch = async (url) => { throw new Error(`unexpected network call in test: ${url}`); };
const quiet = { log: console.log, warn: console.warn };
console.log = () => {};
console.warn = () => {};

const { getDatabase, closeDatabase } = await import(join(backendDir, 'src/db/database.ts'));
const db = getDatabase();
await db.initialize();
const OWNER = 'ay-owner';
const addUser = (id, role) => db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status) VALUES (?, ?, ?, 'x', ?, 'active')`).run(id, `${id}@example.test`, id, role);
addUser(OWNER, 'owner');
addUser('ay-user', 'user');
db.prepare('UPDATE agents_config SET is_primary = 0').run();
db.prepare(`INSERT INTO agents_config (id, name, is_primary) VALUES ('ay-agent', 'Ay Agent', 1)`).run();

const { registerAuthGate } = await import(join(backendDir, 'src/auth/auth-gate.ts'));
const { memoryDesktopRoutes } = await import(join(backendDir, 'src/api/routes/memory-desktop.ts'));
const { getMemoryStorage } = await import(join(backendDir, 'src/memory/storage.ts'));
const { getMemoryIndexer } = await import(join(backendDir, 'src/memory/indexer.ts'));
const { newMemory, saveVersioned } = await import(join(backendDir, 'src/memory/learning.ts'));
const { createProject } = await import(join(backendDir, 'src/repositories/chat-conversations.ts'));
const { projectKeyOf } = await import(join(backendDir, 'src/memory/project-keys.ts'));
const { exploreScope } = await import(join(backendDir, 'src/memory/scopes/tree.ts'));
const A = await import(join(backendDir, 'src/memory/about-you.ts'));
const T = await import(join(backendDir, 'src/tools/memory/desktop.ts'));
const { approvalCategory } = await import(join(backendDir, 'src/tools/approvals.ts'));
const { DEFAULT_AGENT_TOOLS } = await import(join(backendDir, 'src/tools/grants.ts'));
const { generateToken } = await import(join(backendDir, 'src/auth/jwt.ts'));
const { default: Fastify } = await import('fastify');

const app = Fastify();
registerAuthGate(app);
await app.register(memoryDesktopRoutes);
await app.ready();
console.log = quiet.log;
console.warn = quiet.warn;

test.after(async () => {
  globalThis.fetch = realFetch;
  await app.close();
  try { getMemoryIndexer().close(); } catch { /* not opened */ }
  closeDatabase();
  rmSync(dir, { recursive: true, force: true });
});

const quietly = async (fn) => { const l = console.log; const w = console.warn; console.log = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.log = l; console.warn = w; } };
const call = (method, url, who = OWNER, payload) => quietly(() => app.inject({ method, url, headers: { authorization: `Bearer ${generateToken(who, 1)}` }, payload }));
const save = (content, drawer, metadata, actor = 'system:test') => quietly(async () => (await saveVersioned(newMemory(OWNER, drawer, { type: 'fact', content, importance: 5 }, metadata), actor, 'test')).id);
const drawerOf = async (id) => { const m = await getMemoryStorage().getOwned(OWNER, id); return m ? (m.drawer.key ? `${m.drawer.kind}:${m.drawer.key}` : m.drawer.kind) : null; };
const ctx = { workspaceDir: dir, userId: OWNER, agentId: 'ay-agent', memoryDrawers: [{ kind: 'owner' }] };

test('pure: project names match as whole words; personal and hand-written items stay', () => {
  const projects = [{ key: 'k-girru', terms: [A.projectTerm('Girru'), A.projectTerm('agent_player')] }, { key: 'k-shop', terms: [A.projectTerm('Shop Front')] }];
  assert.equal(A.projectTerm('app'), '', 'too common to name a project');
  assert.equal(A.projectTerm('3f2b1c4d-1111-2222-3333-444455556666'), '', 'an id is not a name');
  assert.equal(A.matchProjectByText('The Agent-Player backend uses Fastify.', projects), 'k-girru');
  assert.equal(A.matchProjectByText('Girrus are not a word here.', projects), null, 'whole words only');
  assert.equal(A.matchProjectByText('Shop front orders ship on Monday.', projects), 'k-shop');
  const v = (content, extra = {}) => A.classifyAboutYou({ content, ...extra }, projects).action;
  assert.equal(v('Mohamed prefers answers in simple Arabic.', { source: 'import' }), 'keep');
  assert.equal(v('Girru release notes are written in English.', { source: 'import' }), 'move');
  assert.equal(v('Deploy only after the tests pass.', { source: 'import' }), 'trash');
  assert.equal(v('Deploy only after the tests pass.', { source: 'owner' }), 'keep', 'written by the owner by hand');
  assert.equal(v('Deploy only after the tests pass.', { column: 'owner' }), 'keep');
  assert.equal(v('You work on desktop apps.', { source: 'coding_app', client: 'claude' }), 'keep', 'an app answer');
  assert.ok(A.importedLesson({ source: 'import' }) && A.importedLesson({ column: 'import' }) && !A.importedLesson({ source: 'learning' }));
  assert.deepEqual(A.answerFacts('Here is what I know:\n- You prefer **short** answers.\n2. You live in Vienna.\nI don\'t know anything else.\n\n'), ['You prefer short answers.', 'You live in Vienna.']);
});

let ids;
test('cleanup: names a project -> that project, no project -> Trash, import lessons -> Trash; once; owner only', async () => {
  const folder = join(dir, 'work', 'shopfront'); mkdirSync(folder, { recursive: true });
  const shop = await createProject(OWNER, { name: 'Northwind Shop', folder });
  const shopKey = projectKeyOf(shop);
  ids = {
    personal: await save('Mohamed prefers answers in simple Arabic.', { kind: 'owner' }, { source: 'import' }),
    byName: await save('Northwind Shop releases go out every Friday.', { kind: 'owner' }, { source: 'import' }),
    byFolder: await save('The shopfront checkout uses Stripe test keys only in staging.', { kind: 'owner' }, { source: 'import' }),
    noProject: await save('Always run the full test suite before a release.', { kind: 'owner' }, { source: 'import' }),
    chat: await save('The build server is slow on Mondays.', { kind: 'owner' }, { source: 'conversation' }),
    handWritten: await save('Run the full test suite before every release.', { kind: 'owner' }, { source: 'owner' }, OWNER),
    app: await save('You build desktop apps.', { kind: 'owner' }, { source: 'coding_app', client: 'codex', app: 'Codex' }),
    importLesson: await save('Tips: keep commits small.', { kind: 'experience' }, { source: 'import' }),
    realLesson: await save('Retrying the upload after a timeout worked.', { kind: 'experience' }, { source: 'learning' }),
    elsewhere: await save('Northwind Shop uses Postgres.', { kind: 'project', key: shopKey }, { source: 'import' }),
  };

  assert.equal((await call('GET', '/api/memory/about-you/cleanup', 'ay-user')).statusCode, 403, 'owner only');
  assert.equal((await A.aboutYouCleanupStatus(OWNER)).ran, false);
  const r = await call('GET', '/api/memory/about-you/cleanup');
  assert.equal(r.statusCode, 200, r.body);
  const s = r.json();
  assert.deepEqual({ ran: s.ran, moved: s.moved, trashed: s.trashed, lessons: s.lessons, total: s.total, notice: s.notice, undone: s.undone },
    { ran: true, moved: 2, trashed: 2, lessons: 1, total: 5, notice: true, undone: false });

  assert.equal(await drawerOf(ids.personal), 'owner');
  assert.equal(await drawerOf(ids.handWritten), 'owner');
  assert.equal(await drawerOf(ids.app), 'owner');
  assert.equal(await drawerOf(ids.byName), `project:${shopKey}`);
  assert.equal(await drawerOf(ids.byFolder), `project:${shopKey}`, 'a folder name names the project too');
  assert.equal(await drawerOf(ids.noProject), null, 'to the Trash');
  assert.equal(await drawerOf(ids.chat), null, 'to the Trash');
  assert.equal(await drawerOf(ids.importLesson), null, 'an import-made lesson goes to the Trash');
  assert.equal(await drawerOf(ids.realLesson), 'experience', 'a lesson from a real outcome stays');
  assert.equal(await drawerOf(ids.elsewhere), `project:${shopKey}`, 'other drawers are not touched');

  // Never hard-deleted: everything sent away is in the Trash, restorable.
  const trash = (await call('GET', '/api/memory/trash')).json().items.map((i) => i.id);
  for (const id of [ids.noProject, ids.chat, ids.importLesson]) assert.ok(trash.includes(id), 'listed in the Trash');

  // Once: a second run changes nothing, even with a new wrong item.
  const later = await save('Always lint before pushing.', { kind: 'owner' }, { source: 'import' });
  const again = await A.runAboutYouCleanup(OWNER);
  assert.equal(again.batchId, s.batchId);
  assert.equal(await drawerOf(later), 'owner', 'the recorded run is not repeated');

  // The one notice: seen once, then not again.
  assert.equal((await call('POST', '/api/memory/about-you/cleanup/seen')).json().notice, false);
  assert.equal((await call('GET', '/api/memory/about-you/cleanup')).json().notice, false);
});

test('undo brings back exactly that batch; a second undo is refused', async () => {
  assert.equal((await call('POST', '/api/memory/about-you/cleanup/undo', 'ay-user')).statusCode, 403);
  const r = await call('POST', '/api/memory/about-you/cleanup/undo');
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(r.json().restored, 5);
  assert.equal(r.json().failed, 0);
  assert.equal(r.json().status.undone, true);
  for (const k of ['byName', 'byFolder', 'noProject', 'chat']) assert.equal(await drawerOf(ids[k]), 'owner', `${k} is back in About you`);
  assert.equal(await drawerOf(ids.importLesson), 'experience', 'the lesson is back');
  assert.ok(!(await call('GET', '/api/memory/trash')).json().items.some((i) => Object.values(ids).includes(i.id)), 'nothing of the batch is left in the Trash');
  assert.equal((await call('POST', '/api/memory/about-you/cleanup/undo')).statusCode, 409);
});

test('agent tools: status and undo for the owner; asking the apps needs owner approval', async () => {
  assert.ok(DEFAULT_AGENT_TOOLS.includes('memory_about_you') && DEFAULT_AGENT_TOOLS.includes('memory_about_you_ask'));
  assert.equal(approvalCategory({ name: 'memory_about_you' }), null);
  assert.equal(approvalCategory({ name: 'memory_about_you_ask' }), 'other');
  const st = await quietly(() => T.memoryAboutYouTool.execute({}, ctx));
  assert.equal(st.data.status.undone, true);
  assert.match(st.content[0].text, /2 notes moved/);
  const again = await quietly(() => T.memoryAboutYouTool.execute({ op: 'undo' }, ctx));
  assert.ok(again.error, 'already undone');
  const other = await quietly(() => T.memoryAboutYouTool.execute({}, { ...ctx, userId: 'ay-user' }));
  assert.ok(other.error, 'only for the owner');
});

test('ask apps: connected apps answer, facts land in About you with the app as source, no repeats, temp folder removed', async () => {
  const folders = [];
  const deps = {
    tools: async () => [
      { id: 'claude', name: 'Claude Code', installed: true, signedIn: true },
      { id: 'codex', name: 'Codex', installed: true, signedIn: false },
      { id: 'gemini', name: 'Antigravity', installed: false, signedIn: false },
    ],
    run: async (model, folder, prompt, signal, options) => {
      folders.push(folder);
      assert.equal(model, 'subscription:claude');
      assert.equal(prompt, A.ASK_PROMPT);
      assert.equal(options.readOnly, true, 'read only');
      assert.ok(signal instanceof AbortSignal, 'a time limit');
      assert.deepEqual(readdirSync(folder), [], 'an empty folder');
      return '- You prefer short answers in simple Arabic.\n- You are the founder of a small software company.\n- Mohamed prefers answers in simple Arabic.\nI don\'t know anything else.';
    },
  };
  const out = await quietly(() => A.askAppsAboutMe(OWNER, deps));
  assert.equal(out.saved, 2, 'the third line is already in About you');
  assert.deepEqual(out.apps.map((a) => `${a.id}:${a.state}:${a.saved}`), ['claude:saved:2', 'codex:not_connected:0', 'gemini:not_connected:0']);
  assert.ok(folders.every((f) => !existsSync(f)), 'the temporary folder is removed');
  const owner = await getMemoryStorage().getByDrawers(OWNER, [{ kind: 'owner' }]);
  const fact = owner.find((m) => m.content === 'You are the founder of a small software company.');
  assert.ok(fact, 'saved into About you');
  assert.deepEqual(fact.metadata, { source: 'coding_app', client: 'claude', app: 'Claude Code' });
  // The item view shows the app as the source.
  const page = await exploreScope(OWNER, { scope: 'owner', limit: 100 });
  const item = page.items.find((i) => i.id === fact.id);
  assert.equal(item.source, 'coding_app');
  assert.equal(item.sourceApp, 'Claude Code');
  const again = await quietly(() => A.askAppsAboutMe(OWNER, deps));
  assert.equal(again.saved, 0, 'asked again: nothing is saved twice');
  // A failing app is skipped, never thrown.
  const failing = await quietly(() => A.askAppsAboutMe(OWNER, { ...deps, run: async () => { throw new Error('subscription_org_blocked'); } }));
  assert.deepEqual(failing.apps.map((a) => a.state), ['no_answer', 'not_connected', 'not_connected']);
  // Without the subscription switch and no stubbed run, nothing is asked (tests and source runs never start an app).
  assert.deepEqual(await A.askAppsAboutMe(OWNER), { apps: [], saved: 0 });
  // After an import: asked at most weekly.
  assert.equal(await A.askAppsAfterImport(OWNER, deps), null, 'asked moments ago');
});

test('import: never writes into Lessons; About you gets only personal facts', async () => {
  const L = await import(join(backendDir, 'src/memory/import/local-import.ts'));
  const { listLocalSessions } = await import(join(backendDir, 'src/memory/import/local-agents.ts'));
  const work = join(dir, 'tmpless', 'lessons-app'); mkdirSync(work, { recursive: true });
  const project = await createProject(OWNER, { name: 'Lessons App', folder: work });
  const claudeDir = join(dir, '.claude', 'projects', '-lessons-app'); mkdirSync(claudeDir, { recursive: true });
  const line = (o) => JSON.stringify(o);
  writeFileSync(join(claudeDir, 'l1.jsonl'), [
    line({ type: 'user', cwd: work, timestamp: '2026-12-01T10:00:00Z', message: { role: 'user', content: 'Lessons learned: never deploy on Friday. My job title is chief architect.' } }),
    line({ type: 'assistant', cwd: work, message: { role: 'assistant', content: [{ type: 'text', text: 'Noted.' }] } }),
  ].join('\n'));
  const extract = async () => [
    // Titles with lesson words used to send these to Lessons.
    { title: 'Lessons learned', content: 'Never deploy on Friday.', scope: 'owner', evidence: 'never deploy on Friday' },
    { title: 'Mistakes to avoid', content: 'The owner has the job title chief architect.', scope: 'owner', personal: true, evidence: 'My job title is chief architect' },
    { title: 'Tips and gotchas', content: 'Lessons App deploys from main.', scope: 'project', evidence: 'never deploy on Friday' },
  ];
  const sessions = (await listLocalSessions(dir)).filter((s) => s.cwd === work).map((s) => s.id);
  assert.equal(sessions.length, 1);
  let job = await quietly(() => L.startImport(OWNER, sessions, { extract, home: dir }));
  for (let i = 0; i < 300 && job.status === 'running'; i++) { await new Promise((r) => setTimeout(r, 20)); job = await L.getJob(OWNER, job.id); }
  assert.equal(job.status, 'done', job.notice);
  await L.stopLocalImports();
  const rows = db.prepare("SELECT drawer_kind, drawer_key, changes FROM memory_file_proposals WHERE user_id = ? AND source = 'import' AND (changes LIKE '%deploy%' OR changes LIKE '%chief architect%')").all(OWNER);
  const where = Object.fromEntries(rows.map((r) => [JSON.parse(r.changes)[0].after.content.split('\n').pop(), r.drawer_key ? `${r.drawer_kind}:${r.drawer_key}` : r.drawer_kind]));
  assert.equal(where['The owner has the job title chief architect.'], 'owner');
  assert.equal(where['Never deploy on Friday.'], `project:${projectKeyOf(project)}`, 'a work rule goes to the project, not About you');
  assert.equal(where['Lessons App deploys from main.'], `project:${projectKeyOf(project)}`, 'even under a "Tips and gotchas" title');
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM memory_file_proposals WHERE user_id = ? AND drawer_kind = 'experience'").get(OWNER).n, 0, 'nothing from the import goes to Lessons');
});
