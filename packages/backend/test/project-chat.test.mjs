// PROJECT-CHAT-01: a project from one folder. The folder is read read-only (no secrets, no
// links out of it, never the home folder), the proposal uses the workspace's real departments
// and agents, project_propose only proposes (owner chat only), and creating it keeps the
// project's memory in step (department and readers). Temp folders + temp SQLite; no network.
// Run: node --import tsx --import ../../scripts/test-temp-root.mjs --test test/project-chat.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, symlinkSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const backend = process.cwd();
const dir = realpathSync(mkdtempSync(join(tmpdir(), 'project-chat-')));
mkdirSync(join(dir, '.data'));
process.chdir(dir);
process.env.HOME = dir;
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
process.env.AGENT_PLAYER_BACKGROUND = 'off';
process.env.MEMORY_EMBEDDINGS = 'hash';
process.env.MEMORY_GRAPH_MODEL = 'off';
globalThis.fetch = async (url) => { throw new Error(`unexpected network call in test: ${url}`); };
console.log = () => {}; console.info = () => {}; console.warn = () => {};

// A shop folder: README, package.json, and things that must never be read or listed.
const shop = join(dir, 'code', 'shop');
mkdirSync(join(shop, 'src'), { recursive: true });
writeFileSync(join(shop, 'README.md'), '# Little Shop\n\n[![build](https://x.test/b.svg)](https://x.test)\n\nAn online shop for handmade candles. It sells in two countries.\n\n## Setup\nnpm i\n');
writeFileSync(join(shop, 'package.json'), JSON.stringify({ name: '@acme/little-shop', dependencies: { react: '19', next: '15' } }));
writeFileSync(join(shop, '.env'), 'STRIPE_SECRET=sk_live_do_not_read\n');
writeFileSync(join(shop, 'id_rsa'), 'PRIVATE KEY');
writeFileSync(join(shop, 'src', 'index.ts'), 'export {};\n');
// A folder whose README is a link to a file outside it: never followed.
const outside = join(dir, 'outside.txt');
writeFileSync(outside, '# Outside\n\nSECRET OUTSIDE TEXT\n');
const linked = join(dir, 'code', 'linked');
mkdirSync(linked, { recursive: true });
symlinkSync(outside, join(linked, 'README.md'));
writeFileSync(join(linked, 'notes.md'), 'hello');

const mod = (p) => join(backend, p);
const { getDatabase, closeDatabase } = await import(mod('src/db/database.ts'));
const db = getDatabase(); await db.initialize();
for (const [id, role] of [['owner', 'owner'], ['member', 'user']]) db.prepare("INSERT INTO users(id,email,username,password_hash,role,status) VALUES(?,?,?,'x',?,'active')").run(id, `${id}@example.test`, id, role);
db.prepare('UPDATE agents_config SET is_primary=0').run();
const { createDepartment } = await import(mod('src/memory/scopes/store.ts'));
const dev = await createDepartment('owner', 'Development', 'owner');
const mkt = await createDepartment('owner', 'Marketing', 'owner');
for (const [id, name, primary, dept] of [['main', 'Main Agent', 1, null], ['coder', 'Coder', 0, dev.id], ['writer', 'Writer', 0, mkt.id]]) {
  db.prepare("INSERT INTO agents_config(id,name,is_primary,provider,model,department_id) VALUES(?,?,?,'ollama','qwen3:4b',?)").run(id, name, primary, dept);
}
const { inspectFolder, proposeProject, createProjectWithProfile, updateProjectProfile, readmeSummary } = await import(mod('src/services/project-proposal.ts'));
const { createConversation, listProjects, ProjectInputError } = await import(mod('src/repositories/chat-conversations.ts'));
const { projectKeyOf } = await import(mod('src/memory/project-keys.ts'));
const { effectiveAccess } = await import(mod('src/memory/scopes/access.ts'));
const { projectProposeTool } = await import(mod('src/tools/project-propose.ts'));
const { createAgentToolsRegistry } = await import(mod('src/tools/index.ts'));
test.after(() => { closeDatabase(); process.chdir(backend); rmSync(dir, { recursive: true, force: true }); });

test('the folder is read read-only: secrets are neither listed nor read; a link out of the folder is never followed', () => {
  const f = inspectFolder(shop);
  assert.equal(f.folder, shop);
  assert.ok(f.names.includes('README.md') && f.names.includes('src/'));
  assert.ok(!f.names.includes('.env') && !f.names.includes('id_rsa'), 'secret files are left out');
  assert.ok(!JSON.stringify(f).includes('sk_live'), 'no secret text anywhere');
  assert.deepEqual(['code', 'web'].filter((k) => f.kinds.includes(k)), ['code', 'web']);
  assert.equal(f.packageName, '@acme/little-shop');
  const l = inspectFolder(linked);
  assert.equal(l.readme, '', 'the linked README is not read');
  assert.ok(!JSON.stringify(l).includes('SECRET OUTSIDE'));
  assert.throws(() => inspectFolder('~'), ProjectInputError, 'never the home folder');
  assert.throws(() => inspectFolder('relative/path'), ProjectInputError);
  assert.deepEqual(readmeSummary('# T\n\n[![b](x)](y)\n\nFirst line\nsecond line.\n\nNext.'), { title: 'T', paragraph: 'First line second line.' });
});

test('the proposal fills name, description, departments and readers from the folder and the real lists', async () => {
  const p = await proposeProject('owner', { folder: '~/code/shop' });
  assert.equal(p.folder, shop);
  assert.equal(p.name, 'Little Shop');
  assert.equal(p.description, 'An online shop for handmade candles.');
  assert.deepEqual(p.departments.map((d) => d.name), ['Development']);
  assert.deepEqual(p.readers.map((r) => r.id).sort(), ['coder', 'main'], 'the department\'s agents and the main agent');
  assert.equal(p.everyone, false);
  assert.equal(p.existing, null);
  assert.ok(p.options.departments.some((d) => d.name === 'General'));
  // The agent's own values win when they exist; made-up ones are left out and named.
  const q = await proposeProject('owner', { folder: shop, name: 'Candle shop', description: 'Shop site.', departments: ['marketing', 'Space program'], readers: ['Writer', 'ghost'] });
  assert.equal(q.name, 'Candle shop');
  assert.deepEqual(q.departments.map((d) => d.id), [mkt.id]);
  assert.deepEqual(q.readers.map((r) => r.id), ['writer']);
  assert.deepEqual(q.unknown, ['Space program', 'ghost']);
  // Readers that are the whole team mean every agent.
  const all = await proposeProject('owner', { folder: shop, readers: p.options.agents.map((a) => a.id) });
  assert.equal(all.everyone, true);
});

test('creating keeps the memory in step: department, and only readers read the project; [] opens it again', async () => {
  const proposal = await proposeProject('owner', { folder: shop });
  const { project, readersApplied } = await createProjectWithProfile('owner', { folder: shop, departments: proposal.departments.map((d) => d.id), readers: proposal.readers.map((r) => r.id) });
  assert.equal(readersApplied, true);
  assert.equal(project.name, 'Little Shop');
  assert.equal(project.description, 'An online shop for handmade candles.');
  assert.deepEqual(project.departments, [dev.id]);
  assert.deepEqual(project.readers.sort(), ['coder', 'main']);
  const key = projectKeyOf(project);
  assert.equal(db.prepare('SELECT department_id FROM memory_project_scopes WHERE owner_id = ? AND slug = ?').get('owner', key)?.department_id, dev.id);
  const reads = async (agent) => (await effectiveAccess('owner', agent, key)).kinds.project.read;
  assert.equal(await reads('coder'), true);
  assert.equal(await reads('main'), true);
  assert.equal(await reads('writer'), false, 'not a reader');
  const again = await proposeProject('owner', { folder: shop });
  assert.deepEqual(again.existing, { id: project.id, name: 'Little Shop' });

  const opened = await updateProjectProfile('owner', project.id, { readers: [] });
  assert.deepEqual(opened.project.readers, []);
  assert.equal(await reads('writer'), true, 'every agent again');
  const moved = await updateProjectProfile('owner', project.id, { departments: [mkt.id], readers: ['writer'] });
  assert.deepEqual(moved.project.departments, [mkt.id]);
  assert.equal(await reads('writer'), true);
  assert.equal(await reads('coder'), false);
  await assert.rejects(updateProjectProfile('owner', project.id, { departments: ['nope'] }), ProjectInputError);
  await assert.rejects(updateProjectProfile('owner', project.id, { readers: ['ghost'] }), ProjectInputError);
});

test('project_propose proposes only, in the owner\'s own chat; nothing is created', async () => {
  const other = join(dir, 'code', 'blog');
  mkdirSync(join(other, 'posts'), { recursive: true });
  writeFileSync(join(other, 'README.md'), '# Candle blog\n\nPosts about candles.\n');
  const chat = await createConversation('owner', { title: 'Projects', agentId: 'main' });
  const ctx = { workspaceDir: dir, agentId: 'main', userId: 'owner', sessionId: chat.id, chatPlan: true, memoryDrawers: [] };
  const before = (await listProjects('owner')).length;
  const registry = await createAgentToolsRegistry(ctx);
  assert.ok(registry.getAll().some((t) => t.name === 'project_propose'), 'offered in the owner\'s chat without a grant');
  const r = await registry.execute('project_propose', { folder: '~/code/blog' });
  assert.equal(r.error, undefined, JSON.stringify(r));
  assert.equal(r.details.projectProposal.name, 'Candle blog');
  assert.deepEqual(r.details.projectProposal.departments.map((d) => d.name), ['Marketing']);
  assert.match(r.content[0].text, /Nothing is created until they press Confirm/);
  assert.equal((await listProjects('owner')).length, before, 'no project was made');
  const existing = await projectProposeTool.execute({ folder: shop }, ctx);
  assert.match(existing.content[0].text, /already the project "Little Shop"/);

  const memberChat = await createConversation('member', { title: 'Mine', agentId: 'main' });
  assert.match((await projectProposeTool.execute({ folder: shop }, { ...ctx, userId: 'member', sessionId: memberChat.id })).error, /only the owner/);
  assert.match((await projectProposeTool.execute({ folder: shop }, { ...ctx, taskId: 't1' })).error, /only the owner/);
  assert.match((await projectProposeTool.execute({ folder: shop }, { ...ctx, chatPlan: false })).error, /only the owner/);
  assert.match((await projectProposeTool.execute({ folder: '~' }, ctx)).error, /Not proposed/);
});

test('routes: propose reads only; New project needs only the folder; settings change the rest (owner only)', async () => {
  const { generateToken } = await import(mod('src/auth/jwt.ts'));
  const { buildServer } = await import(mod('src/api/app.ts'));
  const app = await buildServer({ logger: false });
  await app.ready();
  try {
    const as = (id) => ({ authorization: `Bearer ${generateToken(id, 1)}` });
    const site = join(dir, 'code', 'site');
    mkdirSync(site, { recursive: true });
    writeFileSync(join(site, 'package.json'), JSON.stringify({ name: 'team-site', description: 'The team website.', dependencies: { astro: '5' } }));
    const before = (await listProjects('owner')).length;
    const prop = await app.inject({ method: 'POST', url: '/api/chat/projects/propose', headers: as('owner'), payload: { folder: site } });
    assert.equal(prop.statusCode, 200, prop.body);
    assert.equal(prop.json().proposal.name, 'Team site');
    assert.equal(prop.json().proposal.options, undefined, 'the card asks project-options for the lists');
    assert.equal((await listProjects('owner')).length, before, 'propose makes nothing');
    assert.equal((await app.inject({ method: 'POST', url: '/api/chat/projects/propose', headers: as('member'), payload: { folder: site } })).statusCode, 403);
    assert.equal((await app.inject({ method: 'POST', url: '/api/chat/projects/propose', headers: as('owner'), payload: { folder: site, extra: 1 } })).statusCode, 400);
    const opts = await app.inject({ method: 'GET', url: '/api/chat/project-options', headers: as('owner') });
    assert.ok(opts.json().options.agents.some((a) => a.id === 'writer'));
    // Only the folder: the name and description come from it; no department or readers rule unless passed.
    const bare = await app.inject({ method: 'POST', url: '/api/chat/projects', headers: as('owner'), payload: { folder: site } });
    assert.equal(bare.statusCode, 201, bare.body);
    assert.equal(bare.json().project.name, 'Team site');
    assert.equal(bare.json().project.description, 'The team website.');
    assert.deepEqual([bare.json().project.departments, bare.json().project.readers], [[], []]);
    assert.equal((await app.inject({ method: 'DELETE', url: `/api/chat/projects/${bare.json().project.id}`, headers: as('owner') })).statusCode, 200);
    // New project and the chat card pass the confirmed proposal.
    const pr = prop.json().proposal;
    const made = await app.inject({ method: 'POST', url: '/api/chat/projects', headers: as('owner'), payload: { folder: site, name: pr.name, description: pr.description, departments: pr.departments.map((d) => d.id), readers: pr.readers.map((r) => r.id) } });
    assert.equal(made.statusCode, 201, made.body);
    const p = made.json().project;
    assert.equal(p.name, 'Team site');
    assert.deepEqual(p.departments, [dev.id]);
    assert.deepEqual(p.readers.sort(), ['coder', 'main']);
    const put = await app.inject({ method: 'PUT', url: `/api/chat/projects/${p.id}`, headers: as('owner'), payload: { description: 'Our site.', readers: [] } });
    assert.equal(put.statusCode, 200, put.body);
    assert.equal(put.json().project.description, 'Our site.');
    assert.deepEqual(put.json().project.readers, []);
    assert.equal((await app.inject({ method: 'PUT', url: `/api/chat/projects/${p.id}`, headers: as('owner'), payload: { readers: ['ghost'] } })).statusCode, 400);
  } finally { await app.close(); }
});
