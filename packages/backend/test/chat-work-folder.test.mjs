// TEAM-AUTO-CARDS: one chat's Results (git, pull request) and its Changes / Files panes read the folder its
// agents work in: the chat's task worktree when one exists (never made by a read), else the project folder.
// Owner only; the project routes keep reading the project folder. Throwaway DB/keys; a temp git repo.
// Run: node --import tsx --test test/chat-work-folder.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const backendDir = process.cwd();
const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ap-chat-work-folder-')));
mkdirSync(join(dir, '.data', 'multi-agent'), { recursive: true });
process.chdir(dir);
process.env.HOME = dir;
process.env.AGENT_PLAYER_CONFIG_DIR = join(dir, 'cli-config');
process.env.AGENT_PLAYER_DATA_DIR = join(dir, '.data');
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
process.env.NODE_ENV = 'test';
// The "running app" is a temp checkout, so a project on it works in task worktrees under a temp folder.
const appRoot = join(dir, 'girru-app');
const trees = join(dir, 'worktrees');
process.env.GIRRU_APP_ROOT = appRoot;
process.env.GIRRU_WORKTREES_DIR = trees;
globalThis.fetch = async (url) => { throw new Error(`unexpected network call in test: ${url}`); };
const quiet = () => {};
console.log = quiet; console.info = quiet; console.warn = quiet; console.error = quiet;

const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));
const git = (...a) => execFileSync('git', a, { env, encoding: 'utf8' }).trim();
mkdirSync(join(appRoot, 'src'), { recursive: true });
git('-C', appRoot, 'init', '-q', '-b', 'main');
git('-C', appRoot, 'config', 'user.email', 't@example.test');
git('-C', appRoot, 'config', 'user.name', 't');
writeFileSync(join(appRoot, 'src', 'a.txt'), 'one\n');
git('-C', appRoot, 'add', '.');
git('-C', appRoot, 'commit', '-qm', 'init');
git('-C', appRoot, 'remote', 'add', 'origin', 'https://github.com/acme/widgets.git');

const { getDatabase } = await import(join(backendDir, 'src/db/database.ts'));
const db = getDatabase();
await db.initialize();
const { getCredentialStorage } = await import(join(backendDir, 'src/credentials/storage.ts'));
await getCredentialStorage().initialize();
const { getOrchestrator } = await import(join(backendDir, 'src/multi-agent/index.ts'));
await getOrchestrator().initialize(join(dir, '.data', 'multi-agent', 'orchestrator.db'));
for (const [id, role] of [['wf-owner', 'owner'], ['wf-admin', 'admin'], ['wf-user', 'user']]) {
  db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status, email_verified) VALUES (?, ?, ?, 'x', ?, 'active', 1)`).run(id, `${id}@example.test`, id, role);
}
const pr = await import(join(backendDir, 'src/services/github-pr-state.ts'));
const { workFolderFor } = await import(join(backendDir, 'src/services/task-worktree.ts'));
const { generateToken } = await import(join(backendDir, 'src/auth/jwt.ts'));
const { buildServer } = await import(join(backendDir, 'src/api/app.ts'));
const app = await buildServer({ logger: false });
await app.ready();
const call = (user, method, url, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${generateToken(user, 1)}` }, ...(payload ? { payload } : {}) });

const pResp = await call('wf-owner', 'POST', '/api/chat/projects', { name: 'Widgets', folder: appRoot });
assert.equal(pResp.statusCode, 201, pResp.body);
const project = pResp.json().project;
const conv = (await call('wf-owner', 'POST', '/api/chat/conversations', { title: 'Task chat', projectId: project.id })).json().conversation;
const plain = (await call('wf-owner', 'POST', '/api/chat/conversations', { title: 'No project' })).json().conversation;
const key8 = conv.id.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 8);
const dest = join(trees, `${basename(appRoot)}-${key8}`);
const chat = (route) => `/api/chat/conversations/${conv.id}/${route}`;

// A fake GitHub answering with a pull request for whichever branch is asked.
let asked = [];
pr.setGitHubForTests(async (url) => {
  const u = new URL(url);
  if (u.pathname.endsWith('/pulls')) { const head = u.searchParams.get('head').split(':')[1]; asked.push(head); return { ok: true, status: 200, url, json: async () => [{ number: 7, title: `PR for ${head}`, state: 'open', draft: false, merged_at: null, html_url: 'https://github.com/acme/widgets/pull/7', head: { ref: head, sha: 'b'.repeat(40), repo: { owner: { login: 'acme' } } } }] }; }
  return { ok: true, status: 200, url, json: async () => ({ check_runs: [], statuses: [] }) };
}, () => Date.now());

test('owner only; another chat id looks missing', async () => {
  for (const route of ['git', 'pr', 'changes', 'tree', 'file?path=src%2Fa.txt', 'diff?path=src%2Fa.txt']) {
    assert.equal((await app.inject({ method: 'GET', url: chat(route) })).statusCode, 401, route);
    for (const who of ['wf-admin', 'wf-user']) assert.equal((await call(who, 'GET', chat(route))).statusCode, 403, `${who} ${route}`);
    assert.equal((await call('wf-owner', 'GET', `/api/chat/conversations/no-such-chat/${route}`)).statusCode, 404, route);
  }
});

test('before the chat has a task copy: the project folder is read and no worktree is made', async () => {
  const g = (await call('wf-owner', 'GET', chat('git'))).json().git;
  assert.equal(g.branch, 'main');
  const changes = (await call('wf-owner', 'GET', chat('changes'))).json();
  assert.deepEqual([changes.branch, changes.changes.length], ['main', 0]);
  assert.deepEqual((await call('wf-owner', 'GET', chat('tree'))).json().entries.map((e) => e.name), ['src']);
  assert.equal((await call('wf-owner', 'GET', chat('pr'))).json().pr, null, 'the default branch has no pull request');
  assert.equal(existsSync(dest), false, 'reading never makes a task copy');
  assert.equal(git('-C', appRoot, 'branch', '--list', `task/${key8}`), '');
});

test('with a task copy: branch, changed files, diff, tree, file and pull request are the chat\'s own; the project routes are unchanged', async () => {
  assert.equal(await workFolderFor(appRoot, conv.id), dest);
  writeFileSync(join(dest, 'src', 'a.txt'), 'one\ntwo\n');
  writeFileSync(join(dest, 'src', 'new.txt'), 'fresh\n');
  const g = (await call('wf-owner', 'GET', chat('git'))).json().git;
  assert.equal(g.branch, `task/${key8}`);
  assert.equal(g.dirty, true);
  assert.deepEqual([g.files, g.added], [1, 1], 'the changed-files count (tracked files) comes from the task copy');
  const changes = (await call('wf-owner', 'GET', chat('changes'))).json();
  assert.equal(changes.branch, `task/${key8}`);
  assert.deepEqual(changes.changes.map((c) => [c.path, c.status]).sort(), [['src/a.txt', 'modified'], ['src/new.txt', 'untracked']]);
  assert.match((await call('wf-owner', 'GET', chat('diff?path=src%2Fa.txt'))).json().diff, /\+two/);
  assert.deepEqual((await call('wf-owner', 'GET', chat('tree?path=src'))).json().entries.map((e) => e.name).sort(), ['a.txt', 'new.txt']);
  assert.equal((await call('wf-owner', 'GET', chat('file?path=src%2Fnew.txt'))).json().text, 'fresh\n');
  asked = [];
  const p = (await call('wf-owner', 'GET', chat('pr'))).json().pr;
  assert.equal(p.title, `PR for task/${key8}`);
  assert.deepEqual(asked, [`task/${key8}`], 'GitHub is asked for the chat\'s branch');
  // The project routes still read the project folder.
  const pg = (await call('wf-owner', 'GET', `/api/chat/projects/${project.id}/git`)).json().git;
  assert.deepEqual([pg.branch, pg.dirty], ['main', false]);
  assert.equal((await call('wf-owner', 'GET', `/api/chat/projects/${project.id}/changes`)).json().changes.length, 0);
  assert.notEqual((await call('wf-owner', 'GET', `/api/chat/projects/${project.id}/file?path=src%2Fnew.txt`)).statusCode, 200, 'the new file is only in the task copy');
});

test('a chat without a project: no git, no pull request, panes say there is no folder', async () => {
  const u = (route) => `/api/chat/conversations/${plain.id}/${route}`;
  assert.deepEqual((await call('wf-owner', 'GET', u('git'))).json(), { git: { branch: null, remote: null, dirty: null } });
  assert.deepEqual((await call('wf-owner', 'GET', u('pr'))).json(), { pr: null });
  for (const route of ['changes', 'tree']) {
    const r = await call('wf-owner', 'GET', u(route));
    assert.deepEqual([r.statusCode, r.json().code], [400, 'no_folder'], route);
  }
});

test('paths outside the folder are refused', async () => {
  for (const bad of ['..%2Fsecret', '%2Fetc%2Fpasswd']) assert.equal((await call('wf-owner', 'GET', chat(`file?path=${bad}`))).statusCode, 400, bad);
});

test('CHAT-BRANCHES-01: branches lists the chat\'s own folder and every added folder with its own branch and pull request', async () => {
  const extra = join(dir, 'extra-de');
  git('-C', appRoot, 'worktree', 'add', '-q', '-b', 'i18n/german', extra);
  const proj = (await call('wf-owner', 'POST', '/api/chat/projects', { name: 'Widgets DE', folder: appRoot, folders: [{ path: extra, write: true }] })).json().project;
  const c2 = (await call('wf-owner', 'POST', '/api/chat/conversations', { title: 'German chat', projectId: proj.id })).json().conversation;
  asked = [];
  const r = await call('wf-owner', 'GET', `/api/chat/conversations/${c2.id}/branches`);
  assert.equal(r.statusCode, 200, r.body);
  const b = r.json().branches;
  assert.deepEqual(b.map((x) => [x.name, x.main, x.git.branch]), [[basename(appRoot), true, 'main'], ['extra-de', false, 'i18n/german']]);
  assert.equal(b[1].pr.title, 'PR for i18n/german', 'each folder gets its own pull request');
  assert.ok(asked.includes('i18n/german'));
  assert.equal((await app.inject({ method: 'GET', url: `/api/chat/conversations/${c2.id}/branches` })).statusCode, 401, 'owner only');
  assert.equal((await call('wf-user', 'GET', `/api/chat/conversations/${c2.id}/branches`)).statusCode < 300, false, 'not for other users');
});
