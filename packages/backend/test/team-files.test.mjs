// TEAM-FILES-01: which folders an agent may work in, and one agent at a time per file. Test data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const backend = process.cwd();
const dir = realpathSync(mkdtempSync(join(tmpdir(), 'team-files-')));
const home = join(dir, 'home'); mkdirSync(join(home, '.data'), { recursive: true });
process.chdir(home);
process.env.HOME = home;
process.env.DATABASE_PATH = join(home, '.data', 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex');
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex');
process.env.AGENT_PLAYER_BACKGROUND = 'off';
console.log = () => {}; console.warn = () => {};
const app = join(home, 'app'), invoices = join(home, 'Invoices'), other = join(home, 'Other'), ssh = join(home, '.ssh');
for (const f of [join(app, 'docs'), invoices, other, ssh]) mkdirSync(f, { recursive: true });
writeFileSync(join(app, 'docs', 'a.md'), 'one\n'); writeFileSync(join(app, 'main.txt'), 'main\n'); writeFileSync(join(app, '.env'), 'KEY=tok-env\n');
writeFileSync(join(invoices, 'jan.md'), 'january\n'); writeFileSync(join(invoices, '.env'), 'KEY=tok-env\n'); writeFileSync(join(other, 'x.md'), 'other\n');
symlinkSync(other, join(invoices, 'link'));

const { getDatabase, closeDatabase } = await import(join(backend, 'src/db/database.ts'));
const db = getDatabase(); await db.initialize();
db.prepare("INSERT INTO users(id,email,username,password_hash,role,status) VALUES('owner','owner@example.test','owner','x','owner','active')").run();
db.prepare('UPDATE agents_config SET is_primary=0').run();
for (const [id, name, primary] of [['mind', 'Mind', 1], ['arden', 'Arden', 0], ['nora', 'Nora', 0]]) db.prepare("INSERT INTO agents_config(id,name,is_primary,provider,model) VALUES(?,?,?,'ollama','qwen3:4b')").run(id, name, primary);
const { createConversation, createProject } = await import(join(backend, 'src/repositories/chat-conversations.ts'));
const { createAgentToolsRegistry } = await import(join(backend, 'src/tools/index.ts'));
const { withChatRun } = await import(join(backend, 'src/services/chat-run-context.ts'));
const { chatRuns } = await import(join(backend, 'src/services/chat-runs.ts'));
const paths = await import(join(backend, 'src/services/agent-paths.ts'));
const files = await import(join(backend, 'src/services/file-reservations.ts'));
const { chatWorkEnded } = await import(join(backend, 'src/services/work-end.ts'));
const approvals = await import(join(backend, 'src/tools/approvals.ts'));
const project = await createProject('owner', { name: 'App', folder: app });
const chat = await createConversation('owner', { title: 'Check invoices', agentId: 'mind', projectId: project.id });
test.after(() => { closeDatabase(); process.chdir(backend); rmSync(dir, { recursive: true, force: true }); });

const text = (r) => r.content.map((b) => b.text ?? '').join('\n');
const run = (mode, fn) => withChatRun({ reviewTools: false, chatMode: mode, beforeTool: async () => 'x', afterTool: async () => {} }, fn);
const main = (extra = {}) => createAgentToolsRegistry({ userId: 'owner', sessionId: chat.id, agentId: 'mind', workspaceDir: app, fileReadRoot: app, chatPlan: true, memoryDrawers: [], ...extra });
/** An agent at work on a part the main agent handed over in this chat. */
const part = (agentId, extra = {}) => createAgentToolsRegistry({ userId: 'owner', sessionId: chat.id, agentId, delegatedFrom: ['mind'], workspaceDir: app, fileReadRoot: app, chatPlan: false, memoryDrawers: [], ...extra });
const call = async (registry, name, params, mode = 'auto') => run(mode, async () => (await registry).execute(name, params));
/** The chat's reply runs while `fn` does, as in the app. */
let n = 0;
async function whileRunning(sessionId, fn, how = 'complete') {
  let done; const gate = new Promise((r) => { done = r; }), id = `run-${++n}-${'0'.repeat(20)}`;
  const live = chatRuns.start({ runId: id, userId: 'owner', sessionId, execute: async () => { await gate; if (how === 'error') throw Error('boom'); }, onFinished: async () => { await files.releaseFiles(sessionId); await chatWorkEnded('owner', sessionId); } });
  try { return await fn(); } finally { if (how === 'stop') live.requestStop('the owner'); done(); for (let i = 0; i < 200 && (chatRuns.activeFor(sessionId) || (await files.listReservations('owner')).length); i++) await new Promise((r) => setTimeout(r, 10)); }
}
const give = (folders, mode = 'auto', extra = {}) => call(main(), 'team_folders', { action: 'give', folders, ...extra }, mode);

test('without a folder an agent reads its project but changes nothing in it', async () => {
  assert.match(text(await call(part('arden'), 'read', { path: 'main.txt' })), /main/);
  const r = await call(part('arden'), 'edit', { path: 'main.txt', before: 'main\n', after: 'changed\n' });
  assert.ok(r.error); assert.equal(readFileSync(join(app, 'main.txt'), 'utf8'), 'main\n');
  assert.ok((await call(part('arden'), 'read', { path: join(invoices, 'jan.md') })).error);
});

test('inside the project the main agent gives a folder by itself; edits work there and nowhere else', async () => {
  const given = await give([{ agents: ['arden'], path: join(app, 'docs'), access: 'edit' }]);
  assert.equal(given.error, undefined, text(given));
  const arden = part('arden');
  assert.equal((await call(arden, 'edit', { path: 'docs/a.md', before: 'one\n', after: 'two\n' })).error, undefined);
  assert.equal(readFileSync(join(app, 'docs', 'a.md'), 'utf8'), 'two\n');
  assert.equal((await call(arden, 'write', { path: join(app, 'docs', 'new.md'), content: 'new\n' })).error, undefined);
  for (const p of ['main.txt', join(app, 'docs', '..', 'main.txt'), join(other, 'x.md')]) {
    const r = await call(arden, 'edit', { path: p, before: 'main\n', after: 'hacked\n' });
    assert.match(text(r), /may not change/, p);
    assert.ok((await call(arden, 'write', { path: p, content: 'hacked\n' })).error, p);
  }
  assert.equal(readFileSync(join(app, 'main.txt'), 'utf8'), 'main\n'); assert.equal(readFileSync(join(other, 'x.md'), 'utf8'), 'other\n');
  assert.ok((await call(part('nora'), 'edit', { path: 'docs/a.md', before: 'two\n', after: 'nora\n' })).error, 'only the agent it was given to');
});

test('a group and a folder outside the project: one request to the owner, all of it or nothing, and taken back at once', async () => {
  const folders = [{ agents: ['arden', 'nora'], path: invoices, access: 'edit' }, { agents: ['nora'], path: join(app, 'docs'), access: 'read' }];
  const before = (await paths.listAgentPaths('owner')).length;
  const asked = await give(folders, 'auto', { task: 'Check invoices' });
  assert.equal(asked.details?.status, 'pending_approval', text(asked));
  assert.equal(db.prepare("SELECT COUNT(*) n FROM tool_approvals WHERE tool_name='team_folders' AND status='pending'").get().n, 1, 'one request for the group');
  assert.equal((await paths.listAgentPaths('owner')).length, before, 'nothing is given before the owner answers');
  const id = asked.details.approvalId, hash = db.prepare('SELECT params_hash h FROM tool_approvals WHERE id=?').get(id).h;
  const done = await approvals.approveAndRun(id, 'owner', hash);
  assert.equal(done.result.error, undefined, text(done.result));
  for (const a of ['arden', 'nora']) assert.match(text(await call(part(a), 'read', { path: join(invoices, 'jan.md') })), /january/);
  // A link inside leads out of the folder; keys stay closed there too.
  assert.ok((await call(part('arden'), 'read', { path: join(invoices, 'link', 'x.md') })).error);
  assert.ok((await call(part('arden'), 'write', { path: join(invoices, 'link', 'x.md'), content: 'hacked' })).error);
  assert.doesNotMatch(text(await call(part('arden'), 'read', { path: join(invoices, '.env') })), /tok-env/);
  // One bad folder in the list: nothing at all is given and the owner is not asked.
  const count = (await paths.listAgentPaths('owner')).length;
  const bad = await give([{ agents: ['arden'], path: other, access: 'read' }, { agents: ['arden'], path: ssh, access: 'read' }]);
  assert.equal(bad.error, 'closed_folder'); assert.equal((await paths.listAgentPaths('owner')).length, count);
  assert.equal((await give([{ agents: ['ghost'], path: join(app, 'docs'), access: 'read' }])).error, 'not_found');
  // Taken back: closed from the next step, also for a run that is already open.
  const open = await part('arden');
  const taken = await call(main(), 'team_folders', { action: 'take', agent: 'arden' });
  assert.equal(taken.error, undefined, text(taken));
  assert.ok((await call(open, 'read', { path: join(invoices, 'jan.md') })).error);
  assert.match(text(await call(part('nora'), 'read', { path: join(invoices, 'jan.md') })), /january/);
  await call(main(), 'team_folders', { action: 'take', all: true });
  assert.ok((await call(part('nora'), 'read', { path: join(invoices, 'jan.md') })).error);
});

test('only the main agent has the tool, and "Ask me" asks for a folder inside the project too', async () => {
  for (const a of ['arden', 'nora']) {
    assert.ok(!(await createAgentToolsRegistry({ userId: 'owner', sessionId: chat.id, agentId: a, workspaceDir: app, fileReadRoot: app, chatPlan: true })).getAll().some((t) => t.name === 'team_folders'));
    assert.ok((await call(part(a), 'team_folders', { action: 'give', folders: [{ agents: [a], path: home, access: 'edit' }] })).error);
  }
  assert.equal((await give([{ agents: ['arden'], path: join(app, 'docs'), access: 'edit' }], 'ask')).details?.status, 'pending_approval');
  db.prepare("UPDATE tool_approvals SET status='denied' WHERE status='pending'").run();
});

test('two agents and one file: one edits, the other reads and sees who has it; after the work it is free', async () => {
  const d = join(app, 'docs'), f = join(d, 'a.md');
  writeFileSync(f, 'two\n');
  await whileRunning(chat.id, async () => {
    await give([{ agents: ['arden', 'nora'], path: d, access: 'edit' }]);
    const results = await Promise.all(['arden', 'nora'].map((a) => call(part(a), 'edit', { path: 'docs/a.md', before: 'two\n', after: `${a}\n` })));
    assert.equal(results.filter((r) => !r.error).length, 1, 'exactly one');
    const winner = results[0].error ? 'nora' : 'arden', loser = winner === 'arden' ? 'nora' : 'arden';
    const now = readFileSync(f, 'utf8'); assert.equal(now, `${winner}\n`);
    const refused = await call(part(loser), 'edit', { path: 'docs/a.md', before: now, after: 'late\n' });
    assert.match(refused.error, new RegExp(`${winner === 'arden' ? 'Arden' : 'Nora'} is editing a\\.md now for "Check invoices"`));
    assert.match(text(await call(part(loser), 'read', { path: 'docs/a.md' })), new RegExp(winner));
    assert.ok((await call(main(), 'write', { path: 'docs/a.md', content: 'main\n' })).error, 'the main agent waits too');
    assert.equal((await files.listReservations('owner')).length, 1);
    await files.releaseFiles(chat.id, winner); // this agent's part ended
    assert.equal((await call(part(loser), 'edit', { path: 'docs/a.md', before: now, after: `${loser}\n` })).error, undefined, 'after release the second one edits');
  });
  assert.deepEqual(await files.listReservations('owner'), []);
  assert.deepEqual((await paths.listAgentPaths('owner')).filter((p) => p.sessionId === chat.id), [], 'the folders ended with the work');
});

test('a failed, a stopped and a crashed reply leave no file locked; the owner can release one by hand', async () => {
  const f = join(app, 'main.txt');
  for (const how of ['error', 'stop']) {
    await whileRunning(chat.id, async () => { await files.withReservedFile({ userId: 'owner', agentId: 'mind', sessionId: chat.id, workspaceDir: app }, f, () => 1); assert.equal((await files.listReservations('owner')).length, 1, how); }, how);
    assert.deepEqual(await files.listReservations('owner'), [], how);
  }
  // A crash: nobody renews it. Free after the lease, and at once when Girru starts again.
  const arden = { user: 'owner', agent: 'arden', session: 's1', task: 'T' }, nora = { user: 'owner', agent: 'nora', session: 's2', task: '' };
  const t0 = Date.now();
  assert.equal((await files.reserveFile(arden, f, t0)).held, null);
  assert.equal((await files.reserveFile(nora, f, t0 + files.LEASE_MS - 1000)).held.agentName, 'Arden');
  assert.equal((await files.reserveFile(nora, f, t0 + files.LEASE_MS + 1000)).held, null);
  await (await import(join(backend, 'src/repositories/chat-recovery.ts'))).recoverChatRuns();
  assert.deepEqual(await files.listReservations('owner'), []);
  await files.reserveFile(arden, f);
  const [held] = await files.listReservations('owner');
  assert.equal(await files.releaseReservation('someone-else', held.id), null);
  assert.equal((await files.releaseReservation('owner', held.id)).path, f);
  assert.equal((await files.reserveFile(nora, f)).held, null);
  await files.releaseFiles('s2');
});

test('twenty ask at once: one gets the file; a folder held by a coding app covers its files', async () => {
  const f = join(app, 'main.txt');
  const got = await Promise.all(Array.from({ length: 20 }, (_, i) => files.reserveFile({ user: 'owner', agent: 'arden', session: `p${i}`, task: '' }, f)));
  assert.equal(got.filter((x) => x.held === null).length, 1);
  const ctx = (agentId, sessionId) => ({ userId: 'owner', agentId, sessionId, workspaceDir: app });
  assert.equal((await files.reserveFolders(ctx('nora', 'app1'), [app]))?.path, f, 'not while somebody edits inside');
  db.prepare('DELETE FROM file_reservations').run();
  assert.equal(await files.reserveFolders(ctx('nora', 'app1'), [app]), null);
  assert.equal((await files.reserveFile({ user: 'owner', agent: 'arden', session: 'p1', task: '' }, f)).held.agentName, 'Nora');
  assert.equal((await files.reserveFile({ user: 'owner', agent: 'arden', session: 'p1', task: '' }, join(home, 'app-two.txt'))).held, null, 'a name that only starts the same is free');
  db.prepare('DELETE FROM file_reservations').run();
});

test('a text based on an old version is refused', async () => {
  const f = join(app, 'main.txt'); writeFileSync(f, 'v1\n');
  const m = main();
  assert.match((await call(m, 'write', { path: 'main.txt', content: 'blind\n' })).error, /Read it first/);
  await call(m, 'read', { path: 'main.txt' });
  writeFileSync(f, 'v2 by the owner\n');
  assert.match((await call(m, 'write', { path: 'main.txt', content: 'old base\n' })).error, /changed since you read it/);
  assert.match((await call(m, 'edit', { path: 'main.txt', before: 'v1\n', after: 'x\n' })).error, /changed after the proposal/);
  await call(m, 'read', { path: 'main.txt' });
  assert.equal((await call(m, 'write', { path: 'main.txt', content: 'v3\n' })).error, undefined);
  assert.equal(readFileSync(f, 'utf8'), 'v3\n');
});

test('the main agent works in the whole home folder by itself in Auto; closed places stay closed', async () => {
  const m = await main();
  const f = join(other, 'by-mind.md');
  assert.equal((await call(m, 'write', { path: f, content: 'hi\n' })).error, undefined); assert.equal(readFileSync(f, 'utf8'), 'hi\n');
  assert.equal((await call(m, 'edit', { path: f, before: 'hi\n', after: 'hello\n' })).error, undefined);
  // Without a project too.
  const plain = await createConversation('owner', { title: 'Plain', agentId: 'mind' });
  const p = await createAgentToolsRegistry({ userId: 'owner', sessionId: plain.id, agentId: 'mind', workspaceDir: home, chatPlan: true, memoryDrawers: [] });
  assert.ok(p.getAll().some((t) => t.name === 'edit'));
  assert.equal((await call(p, 'edit', { path: f, before: 'hello\n', after: 'again\n' })).error, undefined);
  for (const bad of [join(ssh, 'x'), join(home, '.data', 'x.json'), join(app, '.env'), join(app, 'secrets.json'), join(app, '.git', 'hooks', 'pre-commit'), '/etc/team-files-test', join(dir, 'elsewhere.txt')]) {
    const r = await call(m, 'write', { path: bad, content: 'x' });
    assert.ok(r.error, bad); assert.notEqual(r.details?.status, 'pending_approval', bad);
  }
  // A file that starts programs still asks; "Ask me" asks for everything.
  assert.equal((await call(m, 'write', { path: join(home, '.zshrc'), content: 'x' })).details?.status, 'pending_approval');
  assert.equal(existsSync(join(home, '.zshrc')), false);
  assert.equal((await call(m, 'write', { path: f, content: 'x' }, 'ask')).details?.status, 'pending_approval');
  db.prepare("UPDATE tool_approvals SET status='denied' WHERE status='pending'").run();
});

test('a folder the owner gave stays until taken away, counts in every chat, and its access can change', async () => {
  const [row] = await paths.giveAgentPaths('owner', [{ agentId: 'nora', path: invoices, access: 'read' }]);
  const own = await createConversation('owner', { title: 'Nora', agentId: 'nora' });
  const nora = () => createAgentToolsRegistry({ userId: 'owner', sessionId: own.id, agentId: 'nora', workspaceDir: home, chatPlan: true, memoryDrawers: [] });
  assert.match(text(await call(nora(), 'read', { path: join(invoices, 'jan.md') })), /january/);
  assert.match((await call(nora(), 'write', { path: join(invoices, 'b.md'), content: 'x' })).error, /refused by agent grants/);
  await chatWorkEnded('owner', own.id);
  await paths.setAgentPathAccess('owner', 'nora', row.id, 'edit');
  assert.equal((await call(nora(), 'write', { path: join(invoices, 'b.md'), content: 'x' })).error, undefined);
  // The main agent cannot take away what the owner gave.
  assert.ok((await call(main(), 'team_folders', { action: 'take', id: row.id })).error);
  await paths.takeAgentPath('owner', row.id, 'nora');
  assert.ok((await call(nora(), 'read', { path: join(invoices, 'jan.md') })).error);
  // Never in an outside sender's turn, never for somebody who is not the owner.
  assert.deepEqual(await paths.runPaths({ userId: 'owner', agentId: 'nora', workspaceDir: home, toolPolicy: { channel: 'x' } }), []);
});

test('a folder given for a board card ends when the card is done', async () => {
  const board = db.prepare('SELECT id FROM boards WHERE owner_id=?').get('owner')?.id ?? (db.prepare("INSERT INTO boards(id,owner_id,name) VALUES('b1','owner','B')").run(), 'b1');
  db.prepare("INSERT INTO board_columns(id,board_id,name,position) VALUES('c-todo',?,'Doing',90),('c-done',?,'Done',91)").run(board, board);
  db.prepare("INSERT INTO board_cards(id,board_id,column_id,title,position,created_by) VALUES('k1',?,'c-todo','Invoices card',1,'owner')").run(board);
  const own = await createConversation('owner', { title: 'Card chat', agentId: 'arden' });
  db.prepare("INSERT INTO board_card_chats(card_id,conversation_id) VALUES('k1',?)").run(own.id);
  const r = await give([{ agents: ['arden'], path: join(app, 'docs'), access: 'read' }], 'auto', { card: 'k1' });
  assert.equal(r.error, undefined, text(r));
  const ctx = { userId: 'owner', agentId: 'arden', sessionId: own.id, workspaceDir: home };
  assert.equal((await paths.runPaths(ctx)).length, 1);
  await chatWorkEnded('owner', chat.id);
  assert.equal((await paths.runPaths(ctx)).length, 1, 'the chat ended, the card did not');
  db.prepare("UPDATE board_cards SET column_id='c-done' WHERE id='k1'").run();
  assert.equal((await paths.runPaths(ctx)).length, 0);
});

test('commands open no closed file and show nothing from one', async () => {
  const { allowedCommand, withoutClosedFiles } = await import(join(backend, 'src/tools/core/run-command.ts'));
  const git = (...a) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.test', ...a], { cwd: app, encoding: 'utf8' });
  git('init', '-q'); git('add', '-f', '.'); git('commit', '-qm', 'all');
  writeFileSync(join(app, '.env'), 'KEY=tok-env-2\n'); writeFileSync(join(app, 'main.txt'), 'seen\n');
  for (const c of ['cat .env', 'head .env', 'grep KEY .env', 'rg KEY .env', 'git diff .env', 'cat .data/x.json', 'cat docs/../.env', 'git log --graph -p']) assert.equal(allowedCommand(c, app), null, c);
  for (const c of ['grep -rn KEY .', 'rg -n --hidden KEY .', 'git diff', 'git log -p', 'git show -p', 'git grep -n KEY']) {
    const words = allowedCommand(c, app); assert.ok(words, c);
    let out = ''; try { out = execFileSync(words[0], words.slice(1), { cwd: app, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch (e) { out = String(e.stdout ?? ''); if (e.code === 'ENOENT') continue; }
    assert.match(out, /tok-env/, `${c} would show it`);
    const shown = withoutClosedFiles(words, out);
    assert.doesNotMatch(shown, /tok-env/, c); assert.match(shown, /left out/, c);
    if (c === 'git diff') assert.match(shown, /\+seen/);
  }
});

test('commands stay in the given folder: no outer repository, no key folders, no coloured output past the filter', async () => {
  const { runCommandTool, withoutClosedFiles, allowedCommand } = await import(join(backend, 'src/tools/core/run-command.ts'));
  const { setPref } = await import(join(backend, 'src/repositories/user-prefs.ts'));
  await setPref('owner', 'agent-commands', true);
  const ctx = (agentId, extra = {}) => ({ userId: 'owner', sessionId: chat.id, agentId, workspaceDir: app, fileReadRoot: app, memoryDrawers: [], ...extra });
  const mind = ctx('mind', { chatPlan: true }), arden = ctx('arden', { delegatedFrom: ['mind'], chatPlan: false });
  const go = (command, folder, c) => run('auto', () => runCommandTool.execute({ command, ...(folder ? { folder } : {}) }, c));
  // app is a repository (test above); docs inside it is the given folder.
  const row = await paths.giveAgentPaths('owner', [{ agentId: 'arden', path: join(app, 'docs'), access: 'edit' }]);
  assert.match(text(await go('cat a.md', join(app, 'docs'), arden)), /Exit code 0/);
  for (const c of ['git log -p', 'git status', 'git pull']) assert.equal((await go(c, join(app, 'docs'), arden)).error, 'owner_run_required', c);
  assert.equal((await go('git pull', undefined, arden)).error, 'folder_not_given', 'the project is read only for a part');
  await paths.takeAgentPath('owner', row[0].id);
  // The main agent: a home folder yes, key folders never, also not through a search over their parent.
  mkdirSync(join(other, '.gnupg'), { recursive: true }); writeFileSync(join(other, '.gnupg', 'note.txt'), 'tok-gpg\n');
  assert.match(text(await go('grep -rn other .', other, mind)), /other/);
  const walked = text(await go('grep -rn tok-gpg .', other, mind)); assert.doesNotMatch(walked, /note\.txt/); assert.match(walked, /left out/);
  assert.equal((await go('cat .gnupg/note.txt', other, mind)).error, 'owner_run_required');
  assert.ok((await go('ls', ssh, mind)).error); assert.ok((await go('ls', home, mind)).error);
  const red = '\x1b[1mdiff --git a/.env b/.env\x1b[m\n\x1b[32m+KEY=tok-env\x1b[m\n';
  assert.doesNotMatch(withoutClosedFiles(['git', 'diff'], red), /tok-env/);
  assert.ok(allowedCommand('git diff', app).includes('color.diff=false'));
});

test('owner routes: add, change and take a folder, take all back, files in use and release; nobody else gets in', async () => {
  const { buildServer } = await import(join(backend, 'src/api/app.ts'));
  const { generateToken } = await import(join(backend, 'src/auth/jwt.ts'));
  db.prepare("INSERT INTO users(id,email,username,password_hash,role,status) VALUES('helper','h@example.test','helper','x','admin','active')").run();
  db.prepare('DELETE FROM agent_paths').run();
  const api = await buildServer({ logger: false }); await api.ready();
  try {
    const as = (user) => async (method, url, payload) => { const r = await api.inject({ method, url, headers: { authorization: `Bearer ${generateToken(user, 1)}` }, ...(payload ? { payload } : {}) }); return { status: r.statusCode, body: r.json() }; };
    const owner = as('owner'), admin = as('helper');
    const made = await owner('POST', '/api/agents/arden/paths', { path: invoices, access: 'read' });
    assert.equal(made.status, 201, JSON.stringify(made.body)); assert.equal(made.body.lasting, true); assert.equal(made.body.path, invoices);
    assert.equal((await owner('PUT', `/api/agents/arden/paths/${made.body.id}`, { access: 'edit' })).body.access, 'edit');
    assert.equal((await owner('PUT', `/api/agents/nora/paths/${made.body.id}`, { access: 'read' })).status, 404, 'another agent\'s folder');
    for (const [body, code] of [[{ path: ssh, access: 'read' }, 'closed_folder'], [{ path: join(home, 'nowhere'), access: 'read' }, 'not_found'], [{ path: '/etc', access: 'read' }, 'closed_folder'], [{ path: invoices, access: 'all' }, 'invalid'], [{ path: invoices }, 'invalid']]) {
      const r = await owner('POST', '/api/agents/arden/paths', body); assert.equal(r.status, 400); assert.equal(r.body.code, code, JSON.stringify(body));
    }
    assert.equal((await owner('POST', '/api/agents/mind/paths', { path: invoices, access: 'read' })).body.code, 'main_agent');
    // What the main agent gave is listed for the owner and goes with "Take all back"; the owner's own folder stays.
    await give([{ agents: ['arden', 'nora'], path: join(app, 'docs'), access: 'edit' }], 'auto', { task: 'Docs' });
    const given = (await owner('GET', '/api/agent-paths')).body.paths;
    assert.deepEqual(given.map((p) => [p.agentName, p.access, p.task, p.lasting]), [['Arden', 'edit', 'Docs', false], ['Nora', 'edit', 'Docs', false]]);
    assert.equal((await owner('DELETE', '/api/agent-paths')).status, 200);
    const left = (await owner('GET', '/api/agents/arden/paths')).body;
    assert.equal(left.main, false); assert.deepEqual(left.paths.map((p) => p.path), [invoices]);
    assert.equal((await owner('GET', '/api/agents/mind/paths')).body.main, true);
    await createConversation('owner', { title: 'x', agentId: 'nora', projectId: project.id });
    assert.deepEqual((await owner('GET', '/api/agents/nora/paths')).body.own, [{ name: 'App', path: app }]);
    await files.reserveFile({ user: 'owner', agent: 'arden', session: 's9', task: 'Docs' }, join(app, 'main.txt'));
    const [file] = (await owner('GET', '/api/file-reservations')).body.files;
    assert.equal(file.agentName, 'Arden'); assert.equal(file.task, 'Docs');
    // An admin who is not the owner, and nobody at all, get nothing.
    for (const [m, u, b] of [['GET', '/api/agents/arden/paths'], ['POST', '/api/agents/arden/paths', { path: other, access: 'read' }], ['PUT', `/api/agents/arden/paths/${made.body.id}`, { access: 'read' }], ['DELETE', `/api/agents/arden/paths/${made.body.id}`], ['GET', '/api/agent-paths'], ['DELETE', '/api/agent-paths'], ['GET', '/api/file-reservations'], ['DELETE', `/api/file-reservations/${file.id}`]]) {
      assert.equal((await admin(m, u, b)).status, 403, `${m} ${u}`);
      assert.equal((await api.inject({ method: m, url: u, ...(b ? { payload: b } : {}) })).statusCode, 401, `${m} ${u}`);
    }
    assert.equal((await owner('DELETE', `/api/file-reservations/${file.id}`)).status, 200);
    assert.deepEqual((await owner('GET', '/api/file-reservations')).body.files, []);
    assert.equal((await owner('DELETE', `/api/agents/arden/paths/${made.body.id}`)).status, 200);
    assert.deepEqual((await owner('GET', '/api/agents/arden/paths')).body.paths, []);
    const audited = db.prepare("SELECT action FROM audit_logs WHERE action LIKE 'agent_paths.%' OR action LIKE 'file_reservation.%'").all().map((r) => r.action);
    for (const a of ['agent_paths.give', 'agent_paths.access', 'agent_paths.take', 'agent_paths.take_all', 'file_reservation.release']) assert.ok(audited.includes(a), a);
  } finally { await api.close(); }
});

test('the request names the agents, folders and rights for the owner', async () => {
  const { approvalChanges } = await import(join(backend, 'src/tools/approval-changes.ts'));
  const r = await approvalChanges('team_folders', { action: 'give', folders: [{ agents: ['arden', 'nora'], path: invoices, access: 'edit' }] });
  assert.deepEqual(r, { complete: true, list: [{ agent: 'Arden', field: 'folder_edit', from: '', to: invoices }, { agent: 'Nora', field: 'folder_edit', from: '', to: invoices }] });
});
