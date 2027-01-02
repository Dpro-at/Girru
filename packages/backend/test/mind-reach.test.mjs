// R40 What Mind can reach: the owner's choice lets Mind (the primary agent, in the owner's own chat) read the
// home folder; key folders, app settings, Girru's data, .env files and other people's folders stay closed; a
// write outside the project always asks the owner in "Read everywhere"; other agents keep their projects.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, realpathSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const backend = process.cwd();
const dir = realpathSync(mkdtempSync(join(tmpdir(), 'mind-reach-')));
const home = join(dir, 'home'); mkdirSync(join(home, '.data'), { recursive: true });
process.chdir(home);
process.env.HOME = home;
process.env.DATABASE_PATH = join(home, '.data', 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex');
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex');
process.env.AGENT_PLAYER_BACKGROUND = 'off';
console.log = () => {}; console.warn = () => {};
const app = join(home, 'app'), notes = join(home, 'Notes'), ssh = join(home, '.ssh'), lib = join(home, 'Library', 'Keychains'), otherUser = join(dir, 'someone-else');
for (const f of [app, notes, ssh, lib, otherUser]) mkdirSync(f, { recursive: true });
writeFileSync(join(notes, 'plan.md'), 'old plan\n');
writeFileSync(join(notes, '.env'), 'SECRET=tok-env\n');
writeFileSync(join(ssh, 'id_ed25519'), 'tok-ssh\n');
writeFileSync(join(lib, 'login.keychain-db'), 'tok-keychain');
writeFileSync(join(otherUser, 'diary.md'), 'tok-diary\n');
writeFileSync(join(home, '.data', 'note.txt'), 'tok-girru\n');
const { getDatabase, closeDatabase } = await import(join(backend, 'src/db/database.ts'));
const db = getDatabase(); await db.initialize();
db.prepare("INSERT INTO users(id,email,username,password_hash,role,status) VALUES('owner','owner@example.test','owner','x','owner','active')").run();
db.prepare("INSERT INTO users(id,email,username,password_hash,role,status) VALUES('member','m@example.test','member','x','user','active')").run();
db.prepare('UPDATE agents_config SET is_primary=0').run();
db.prepare("INSERT INTO agents_config(id,name,is_primary,provider,model) VALUES('mind','Mind',1,'ollama','qwen3:4b')").run();
db.prepare("INSERT INTO agents_config(id,name,is_primary,provider,model) VALUES('coder','Coder',0,'ollama','qwen3:4b')").run();
const { mindReach, setMindReach } = await import(join(backend, 'src/tools/core/mind-reach.ts'));
const { readTool } = await import(join(backend, 'src/tools/core/read.ts'));
const { createAgentToolsRegistry } = await import(join(backend, 'src/tools/index.ts'));
const { homeReadRefusal } = await import(join(backend, 'src/tools/folder-guard.ts'));
const text = (r) => r.content.map((b) => b.text ?? '').join('\n');
test.after(() => { closeDatabase(); process.chdir(backend); rmSync(dir, { recursive: true, force: true }); });

test('without a stored level the start is Read and change; a stored level never opens by itself', async () => {
  const { setPref } = await import(join(backend, 'src/repositories/user-prefs.ts'));
  assert.equal(await mindReach('owner'), 'change');
  await setPref('member', 'mind-reach', 'projects');
  assert.equal(await mindReach('member'), 'projects', 'nobody but the owner opens more');
  await setMindReach('owner', 'projects'); assert.equal(await mindReach('owner'), 'projects'); await setMindReach('owner', 'read');
  await assert.rejects(setMindReach('owner', 'everything'));
});

test('the guard: home folders yes; keys, Library, Girru data, other users and system folders never', () => {
  assert.equal(homeReadRefusal(notes), null);
  assert.equal(homeReadRefusal(join(notes, 'plan.md')), null);
  assert.match(homeReadRefusal(ssh), /keys/);
  assert.match(homeReadRefusal(lib), /keys|settings/);
  assert.match(homeReadRefusal(join(home, '.data', 'note.txt')), /Girru/);
  assert.match(homeReadRefusal(otherUser), /outside your home/);
  assert.match(homeReadRefusal('/etc/hosts'), /outside your home/);
  // Another spelling of a key folder is the same folder on macOS and Windows.
  if (process.platform === 'darwin' || process.platform === 'win32') assert.match(homeReadRefusal(join(home, '.SSH', 'id_ed25519')), /keys/);
  // A new file behind a link to a key folder is checked on its real place.
  symlinkSync(ssh, join(notes, 'keys-link'));
  assert.match(homeReadRefusal(join(notes, 'keys-link', 'new', 'file.txt')), /keys/);
  // Shell history, token files and coding-app sign-ins stay closed.
  for (const f of ['.zsh_history', '.netrc', '.git-credentials', join('.codex', 'auth.json'), join('.claude', 'x.json')]) assert.match(homeReadRefusal(join(home, f)), /keys|settings/, f);
});

const { createConversation, createProject } = await import(join(backend, 'src/repositories/chat-conversations.ts'));
const p = await createProject('owner', { name: 'App', folder: app });
const chat = await createConversation('owner', { title: 'App', agentId: 'mind', projectId: p.id });
const ctx = (extra = {}) => ({ workspaceDir: app, fileReadRoot: app, agentId: 'mind', userId: 'owner', sessionId: chat.id, chatPlan: true, memoryDrawers: [], ...extra });

test('Read everywhere: Mind reads a home file; never .env, keys, Keychain, Girru data or another user', async () => {
  await setMindReach('owner', 'read');
  assert.match(text(await readTool.execute({ path: join(notes, 'plan.md') }, ctx())), /old plan/);
  assert.match(text(await readTool.execute({ path: notes }, ctx())), /plan\.md/);
  for (const bad of [join(notes, '.env'), join(ssh, 'id_ed25519'), join(lib, 'login.keychain-db'), join(home, '.data', 'note.txt'), join(otherUser, 'diary.md')]) {
    const r = await readTool.execute({ path: bad }, ctx());
    assert.doesNotMatch(text(r), /tok-/, bad);
    assert.ok(r.error, 'refused: ' + bad);
  }
  const search = await readTool.execute({ path: home, pattern: 'key' }, ctx());
  assert.ok(search.error, 'a search over the whole home folder (it holds .ssh) is refused');
});

test('other agents, members, hand-offs and Projects only keep the project folder', async () => {
  for (const c of [ctx({ agentId: 'coder' }), ctx({ userId: 'member' }), ctx({ delegatedFrom: ['x'] }), ctx({ taskId: 't1' })]) {
    assert.ok((await readTool.execute({ path: join(notes, 'plan.md') }, c)).error);
  }
  await setMindReach('owner', 'projects');
  assert.ok((await readTool.execute({ path: join(notes, 'plan.md') }, ctx())).error);
});

test('a change outside the project waits for the owner (Read everywhere, also Read and change)', async () => {
  for (const level of ['read', 'change']) {
    await setMindReach('owner', level);
    const registry = await createAgentToolsRegistry(ctx());
    const w = await registry.execute('write', { path: join(notes, 'plan.md'), content: 'new plan' });
    assert.equal(w.details?.status, 'pending_approval', `${level}: ${text(w)}`);
    assert.equal(readFileSync(join(notes, 'plan.md'), 'utf8'), 'old plan\n');
  }
  await setMindReach('owner', 'projects');
  const { writeTool } = await import(join(backend, 'src/tools/core/write.ts'));
  await writeTool.execute({ path: join(notes, 'plan.md'), content: 'new plan' }, ctx()).catch(() => null);
  assert.equal(readFileSync(join(notes, 'plan.md'), 'utf8'), 'old plan\n', 'Projects only never writes outside');
});

test('after the owner allows it, the write lands in the home file (never a key file)', async () => {
  await setMindReach('owner', 'read');
  const { writeTool } = await import(join(backend, 'src/tools/core/write.ts'));
  const ok = await writeTool.execute({ path: join(notes, 'plan.md'), content: 'new plan' }, ctx());
  assert.equal(ok.error, undefined, text(ok));
  assert.equal(readFileSync(join(notes, 'plan.md'), 'utf8'), 'new plan');
  const bad = await writeTool.execute({ path: join(ssh, 'config'), content: 'Host *' }, ctx());
  assert.ok(bad.error || !/home folder/.test(text(bad)));
});

test("a friend's task works only in its project: no home folder, no folders the agent keeps", async () => {
  const { giveAgentPaths, runPaths } = await import(join(backend, 'src/services/agent-paths.ts')), { mindWriteLevel, mindReadRoot, mindWorksAtHome } = await import(join(backend, 'src/tools/core/mind-reach.ts'));
  await setMindReach('owner', 'change');
  const { createConversation } = await import(join(backend, 'src/repositories/chat-conversations.ts')), own = (await createConversation('owner', { title: 'x' })).id, friends = (await createConversation('owner', { title: 'y' })).id;
  db.prepare("INSERT INTO people_tasks(id,user_id,account_id,direction,link_id,person_id,person_name,device_id,text,state,answer,session_id,delivered,created_at,updated_at) VALUES('t','owner','a','in','l','GR-AAAA-BBBB','sara','d','read my notes','running','',?,1,1,1)").run(friends);
  await giveAgentPaths('owner', [{ agentId: 'coder', path: notes, access: 'edit' }]);
  const turn = (agentId, sessionId) => ({ userId: 'owner', agentId, sessionId, workspaceDir: app, fileReadRoot: app, chatPlan: true }), file = join(notes, 'plan.md');
  assert.ok(await mindReadRoot(turn('mind', own), file)); assert.equal(await mindWorksAtHome(turn('mind', own)), true);
  assert.equal(await mindReadRoot(turn('mind', friends), file), null);
  assert.equal(await mindWriteLevel(turn('mind', friends), file), null);
  assert.equal(await mindWorksAtHome(turn('mind', friends)), false);
  assert.equal((await runPaths(turn('coder', own))).length, 1);
  assert.equal((await runPaths(turn('coder', friends))).length, 0);
  await giveAgentPaths('owner', [{ agentId: 'coder', path: notes, access: 'read', sessionId: friends }]);
  assert.equal((await runPaths(turn('coder', friends))).length, 1, 'what the owner gave for this very work counts');
  // A chat the friend's task started is the same work; without its history the answer is the closed one.
  const child = (await createConversation('owner', { title: 'z', agentId: 'mind' })).id, { mainAdminEligible } = await import(join(backend, 'src/tools/tasks/team-admin-authority.ts'));
  db.prepare('UPDATE chat_sessions SET parent_id=? WHERE id=?').run(friends, child);
  assert.equal(await mindReadRoot(turn('mind', child), file), null);
  assert.equal(await mindWorksAtHome(turn('mind', child)), false);
  assert.equal((await runPaths(turn('coder', child))).filter((x) => !x.sessionId).length, 0);
  assert.equal(await mainAdminEligible(turn('mind', own)), true);
  assert.equal(await mainAdminEligible(turn('mind', friends)), false);
  assert.equal(await mainAdminEligible(turn('mind', child)), false);
  // The limits stay when a chat above is deleted, also in the middle.
  const mid = (await createConversation('owner', { title: 'm', agentId: 'mind', parentId: child })).id, low = (await createConversation('owner', { title: 'l', agentId: 'mind', parentId: mid })).id;
  db.prepare('DELETE FROM chat_sessions WHERE id IN (?,?,?)').run(friends, child, mid);
  assert.equal(await mindReadRoot(turn('mind', low), file), null);
  assert.equal(await mainAdminEligible(turn('mind', low)), false);
  // A card run from such work is marked before its first turn (continueCard with originId).
  const { inheritFriendTask, mayBeFriendTask } = await import(join(backend, 'src/services/person-task-chat.ts')), { sql } = await import(join(backend, 'src/repositories/sql-steps.ts'));
  const card = (await createConversation('owner', { title: 'c', agentId: 'mind' })).id, other = (await createConversation('owner', { title: 'o', agentId: 'mind' })).id;
  await sql().tx(() => inheritFriendTask('owner', card, low)); await sql().tx(() => inheritFriendTask('owner', other, own));
  assert.equal(await mayBeFriendTask('owner', card), true); assert.equal(await mayBeFriendTask('owner', other), false);
  // Every start of a card keeps the limits before its first turn, for a new chat and for a kept one.
  const route = readFileSync(join(backend, 'src/api/routes/chat-conversations.ts'), 'utf8');
  for (const id of ['same.id', 'made.id']) { const at = route.indexOf(`await keepLimits(${id})`); assert.ok(at > 0 && at < route.indexOf('await startTurn(', at), id); }
  const plain = (await createConversation('owner', { title: 'p', agentId: 'mind', parentId: own })).id;
  assert.equal(await mindWorksAtHome(turn('mind', plain)), true, "the owner's own work keeps its reach");
  db.exec('ALTER TABLE people_tasks RENAME TO people_tasks_away');
  try { assert.equal(await mindReadRoot(turn('mind', own), file), null); assert.equal((await runPaths(turn('coder', own))).length, 0); assert.equal(await mainAdminEligible(turn('mind', own)), false); }
  finally { db.exec('ALTER TABLE people_tasks_away RENAME TO people_tasks'); }
});
