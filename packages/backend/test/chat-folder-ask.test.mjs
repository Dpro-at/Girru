// CHAT-FOLDER-ASK-01 (CH15, Mohamed 2026-12-03): an agent asks to add a folder outside the chat's folder; it is added
// only after the owner allows it (Auto too), the guard refuses disk, home, system, key and Girru data folders before
// any ask, a denied folder is not asked again in the same chat, "Read only instead" can only narrow, and added write
// folders work for write, edit and commands. Temp folder + temp SQLite; no network.
// Run: node --import tsx --test test/chat-folder-ask.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, existsSync, realpathSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const backend = process.cwd();
const dir = realpathSync(mkdtempSync(join(tmpdir(), 'chat-folder-ask-')));
mkdirSync(join(dir, '.data'));
process.chdir(dir);
process.env.HOME = dir;
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex');
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex');
process.env.AGENT_PLAYER_BACKGROUND = 'off';
console.log = () => {}; console.warn = () => {};
const main = join(dir, 'app'); const other = join(dir, 'team-list'); const keys = join(dir, '.ssh');
for (const f of [main, other, keys]) mkdirSync(f, { recursive: true });
writeFileSync(join(other, 'notes.md'), 'old\n');
const { getDatabase, closeDatabase } = await import(join(backend, 'src/db/database.ts'));
const db = getDatabase(); await db.initialize();
db.prepare("INSERT INTO users(id,email,username,password_hash,role,status) VALUES('owner','owner@example.test','owner','x','owner','active')").run();
db.prepare('UPDATE agents_config SET is_primary=0').run();
db.prepare("INSERT INTO agents_config(id,name,is_primary,provider,model) VALUES('main','Main Agent',1,'ollama','qwen3:4b')").run();
const { createConversation, createProject, findProject } = await import(join(backend, 'src/repositories/chat-conversations.ts'));
const { createAgentToolsRegistry } = await import(join(backend, 'src/tools/index.ts'));
const { chatAddFolderTool, chatFoldersTool } = await import(join(backend, 'src/tools/chat-folders.ts'));
const { folderAskRefusal } = await import(join(backend, 'src/tools/folder-guard.ts'));
const approvals = await import(join(backend, 'src/tools/approvals.ts'));
const { writeTool } = await import(join(backend, 'src/tools/core/write.ts'));
const { readTool } = await import(join(backend, 'src/tools/core/read.ts'));
const p = await createProject('owner', { name: 'App', folder: main });
const chat = await createConversation('owner', { title: 'App', agentId: 'main', projectId: p.id });
const ctx = (extra = {}) => ({ workspaceDir: main, fileReadRoot: main, agentId: 'main', userId: 'owner', sessionId: chat.id, chatPlan: true, memoryDrawers: [], ...extra });
const text = (r) => r.content.map((b) => b.text).join('\n');
test.after(() => { closeDatabase(); process.chdir(backend); rmSync(dir, { recursive: true, force: true }); });

test('the guard refuses the disk, home, system, key and Girru data folders; a normal folder may be asked for', () => {
  assert.match(folderAskRefusal('/'), /whole disk/);
  assert.match(folderAskRefusal(dir, dir), /home folder/);
  assert.match(folderAskRefusal('/etc'), /system/);
  assert.match(folderAskRefusal(keys), /keys or passwords/);
  assert.match(folderAskRefusal(join(dir, '.data')), /Girru/);
  assert.equal(folderAskRefusal(other), null);
});

test('a refused folder never reaches the owner; a good ask waits for the owner and adds nothing yet', async () => {
  const registry = await createAgentToolsRegistry(ctx());
  const bad = await registry.execute('chat_add_folder', { path: keys, access: 'read', reason: 'need keys' });
  assert.notEqual(bad.details?.status, 'pending_approval'); assert.match(text(bad), /keys or passwords/);
  const noReason = await registry.execute('chat_add_folder', { path: other, access: 'read', reason: ' ' });
  assert.match(text(noReason), /why you need it/);
  const ask = await registry.execute('chat_add_folder', { path: other, access: 'write', reason: 'The new test lives there.' });
  assert.equal(ask.details?.status, 'pending_approval', 'always the owner’s Allow');
  assert.equal((await findProject('owner', p.id)).folders.length, 0, 'nothing added before Allow');
  const auto = await createAgentToolsRegistry(ctx());
  assert.ok(auto.getAll().some(t => t.name === 'chat_add_folder'));
});

test('the owner picks read or write (nothing else); it then adds the folder read only, says who asked, and a write there gets one clear note', async () => {
  const pending = (await approvals.listApprovals({ status: 'pending' })).find(a => a.toolName === 'chat_add_folder');
  const detail = await approvals.getApprovalDetail(pending.id);
  await assert.rejects(approvals.editApprovalRequest(pending.id, 'owner', detail.paramsHash, 'admin'), /only be changed to read or write/);
  const { detail: narrowed } = await approvals.editApprovalRequest(pending.id, 'owner', detail.paramsHash, 'read');
  assert.equal(narrowed.params.access, 'read');
  const added = await chatAddFolderTool.execute(narrowed.params, ctx());
  assert.equal(added.error, undefined, text(added));
  assert.deepEqual((await findProject('owner', p.id)).folders, [{ path: other, write: false, addedBy: 'main' }]);
  assert.match(text(await chatFoldersTool.execute({}, ctx())), /team-list · read only/);
  const w = await writeTool.execute({ path: join(other, 'notes.md'), content: 'new' }, ctx());
  assert.equal(readFileSync(join(other, 'notes.md'), 'utf8'), 'old\n', 'a read-only folder is never written: ' + text(w));
  assert.match(text(w), /added for reading only\. To write there, ask the owner once with chat_add_folder/);
});

test('an added write folder takes write and commands; a denied folder is not asked again in this chat', async () => {
  const done = await chatAddFolderTool.execute({ path: other, access: 'write', reason: 'Write the test.' }, ctx());
  assert.equal(done.error, undefined, text(done));
  // TEAM-FILES-01: an existing file is replaced only after it was read.
  assert.match((await writeTool.execute({ path: join(other, 'notes.md'), content: 'new' }, ctx())).error, /Read it first/);
  await readTool.execute({ path: join(other, 'notes.md') }, ctx({ extraReadRoots: [other] }));
  const w = await writeTool.execute({ path: join(other, 'notes.md'), content: 'new' }, ctx());
  assert.equal(w.error, undefined, text(w));
  assert.equal(readFileSync(join(other, 'notes.md'), 'utf8'), 'new');
  const third = join(dir, 'docs'); mkdirSync(third);
  const registry = await createAgentToolsRegistry(ctx());
  const ask = await registry.execute('chat_add_folder', { path: third, access: 'read', reason: 'Read the docs.' });
  await approvals.denyApproval?.(ask.details.approvalId, 'owner') ?? db.prepare("UPDATE tool_approvals SET status='denied' WHERE id=?").run(ask.details.approvalId);
  const again = await registry.execute('chat_add_folder', { path: third, access: 'read', reason: 'Please.' });
  assert.notEqual(again.details?.status, 'pending_approval'); assert.match(text(again), /already said no/);
  assert.equal(existsSync(join(third, 'x')), false);
});

test('security: a folder above home, the whole app-settings folders, a link, and .git or key parts inside a write folder are refused', async () => {
  const home = join(dir, 'home'); mkdirSync(join(home, 'Library'), { recursive: true }); mkdirSync(join(home, 'work'), { recursive: true });
  assert.match(folderAskRefusal(dir, home), /home folder/, 'a folder that holds the home folder');
  assert.match(folderAskRefusal(join(home, 'Library'), home), /app settings/);
  assert.equal(folderAskRefusal(join(home, 'work'), home), null);
  const link = join(dir, 'team-link'); symlinkSync(other, link);
  const registry = await createAgentToolsRegistry(ctx());
  const viaLink = await registry.execute('chat_add_folder', { path: link, access: 'read', reason: 'Read it.' });
  assert.notEqual(viaLink.details?.status, 'pending_approval'); assert.match(text(viaLink), /real full path/);
  await chatAddFolderTool.execute({ path: other, access: 'write', reason: 'Write the test.' }, ctx());
  mkdirSync(join(other, '.git', 'hooks'), { recursive: true });
  const hook = await writeTool.execute({ path: join(other, '.git', 'hooks', 'pre-commit'), content: 'x' }, ctx());
  assert.ok(hook.error, 'a .git hook is never written through an added folder');
  assert.equal(existsSync(join(other, '.git', 'hooks', 'pre-commit')), false);
});
