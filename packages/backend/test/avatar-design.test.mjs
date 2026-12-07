// AVATAR-MAKE-01 (board AV15): "Make your own…" opens a normal chat with the Avatar designer skill and Codex chosen,
// its first plain message carries the example picture, avatar_design is offered only there, shows pictures in
// the reply, and applies a finished kit as a new version the owner's Undo brings back.
// Throwaway data folder + temp SQLite; no network.
// Run: node --import tsx --test test/avatar-design.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { mkdtempSync, mkdirSync, realpathSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const backend = process.cwd();
const dir = realpathSync(mkdtempSync(join(tmpdir(), 'avatar-design-')));
mkdirSync(join(dir, '.data'));
process.chdir(dir);
process.env.HOME = dir;
process.env.AGENT_PLAYER_DATA_DIR = dir;
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
process.env.AGENT_PLAYER_BACKGROUND = 'off';
const log = console.log, info = console.info, warn = console.warn;
console.log = () => {}; console.info = () => {}; console.warn = () => {};
const { getDatabase, closeDatabase } = await import(join(backend, 'src/db/database.ts'));
const db = getDatabase(); await db.initialize();
console.log = log; console.info = info; console.warn = warn;
for (const [id, role] of [['owner', 'owner'], ['member', 'user']]) db.prepare("INSERT INTO users(id,email,username,password_hash,role,status) VALUES(?,?,?,'x',?,'active')").run(id, `${id}@example.test`, id, role);
db.prepare("INSERT INTO agents_config(id,name,is_primary,provider,model) VALUES('mira-agent','Mira',0,'ollama','qwen3:4b')").run();
db.prepare("INSERT INTO agents_config(id,name,is_primary,provider,model) VALUES('other-agent','Other',0,'ollama','qwen3:4b')").run();

const design = await import(join(backend, 'src/services/avatar-design.ts'));
const repo = await import(join(backend, 'src/repositories/chat-conversations.ts'));
const av = await import(join(backend, 'src/services/agent-avatar.ts'));
const { avatarDesignTool, appliedLine } = await import(join(backend, 'src/tools/avatar-design.ts'));
const { createAgentToolsRegistry } = await import(join(backend, 'src/tools/index.ts'));
const { withChatRun } = await import(join(backend, 'src/services/chat-run-context.ts'));
test.after(() => { closeDatabase(); process.chdir(backend); return fs.rm(dir, { recursive: true, force: true }); });

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('fake png body')]);
const ctx = (c, extra = {}) => ({ agentId: 'mira-agent', userId: 'owner', sessionId: c.id, chatPlan: true, memoryDrawers: [], ...extra });
const text = (r) => r.content.map((b) => b.text).join('\n');
const manifest = { schema: 1, kind: 'avatar', type: '2d-layers', name: 'Mira made in chat', gender: 'girl', framing: 'full-body', style: 'painted-3d', expressions: [{ id: 'smile', label: 'Smile', talk: true }] };
async function writeKit(folder, { skip = [], extra = {} } = {}) {
  const kit = join(folder, 'avatar');
  await fs.mkdir(join(kit, 'layers', 'expressions'), { recursive: true });
  await fs.writeFile(join(kit, 'avatar.json'), JSON.stringify(manifest));
  await fs.writeFile(join(kit, 'cover.png'), PNG);
  for (const l of av.NEEDED_PARTS) if (!skip.includes(l)) await fs.writeFile(join(kit, 'layers', `${l}.png`), PNG);
  for (const e of ['smile', 'smile_talk']) await fs.writeFile(join(kit, 'layers', 'expressions', `${e}.png`), PNG);
  for (const [name, data] of Object.entries(extra)) await fs.writeFile(join(kit, name), data);
  return kit;
}

let chat;
test('Make your own… opens a normal chat with the skill, Codex and the first message with the example picture', async () => {
  chat = await design.startAvatarDesign('owner', 'mira-agent');
  assert.equal(chat.title, 'Avatar for Mira');
  assert.equal(chat.agentId, 'mira-agent');
  assert.equal(chat.model, 'subscription:codex');
  assert.equal(chat.mode, 'accept_edits');
  assert.equal(chat.skill, 'avatar-designer');
  const again = await repo.findConversation('owner', chat.id);
  assert.equal(again.skill, 'avatar-designer', 'the skill is kept with the chat');
  const folder = await design.designFolder(chat.id);
  assert.ok(existsSync(join(folder, 'skill', 'SKILL.md')), 'the skill is copied into the chat folder');
  assert.ok(existsSync(join(folder, 'skill', 'assets', 'photo-example.png')));
  assert.ok(existsSync(join(folder, 'avatar')) && existsSync(join(folder, 'show')));
  const row = db.prepare("SELECT role, content, parts FROM chat_messages WHERE session_id = ?").get(chat.id);
  assert.equal(row.role, 'assistant');
  assert.match(row.content, /full-body photo/);
  assert.match(row.content, /goes to Codex/);
  const parts = JSON.parse(row.parts);
  assert.equal(parts[0].kind, 'text');
  assert.equal(parts[1].kind, 'images');
  assert.equal(parts[1].images[0].name, 'Like this');
  assert.match(design.chatSkillNote(again), /skill\/SKILL\.md/);
  assert.match(design.chatSkillNote(again), /avatar_design/);
  assert.equal(design.chatSkillNote({ title: 'x' }), '');
});

test('it refuses unknown agents, the small local agent and unknown skills', async () => {
  await assert.rejects(design.startAvatarDesign('owner', 'nobody'), { code: 'no_agent' });
  await assert.rejects(design.startAvatarDesign('owner', '../x'), { code: 'invalid_agent' });
  await assert.rejects(design.startAvatarDesign('owner', 'small-local-agent'), { code: 'no_agent' });
  assert.equal(await design.bundledSkillFolder('../avatar-designer'), null);
  assert.equal(await design.bundledSkillFolder('no-such-skill'), null);
  assert.ok(await design.bundledSkillFolder('avatar-designer'));
});

test('avatar_design is offered only to the chat\'s own agent in the owner\'s design chat', async () => {
  const has = async (c) => (await createAgentToolsRegistry(c)).getAll().some((t) => t.name === 'avatar_design');
  assert.equal(await has(ctx(chat)), true);
  assert.equal(await has(ctx(chat, { agentId: 'other-agent' })), false, 'another agent');
  assert.equal(await has(ctx(chat, { chatPlan: false })), false, 'outside a chat');
  assert.equal(await has(ctx(chat, { taskId: 't1' })), false, 'inside a task');
  const plain = await repo.createConversation('owner', { title: 'Plain', agentId: 'mira-agent' });
  assert.equal(await has(ctx(plain)), false, 'a chat without the skill');
  const memberChat = await repo.createConversation('member', { title: 'Avatar', agentId: 'mira-agent', skill: 'avatar-designer' });
  assert.equal(await has(ctx(memberChat, { userId: 'member' })), false, 'a member\'s chat');
  const r = await avatarDesignTool.execute({ operation: 'apply' }, ctx(plain));
  assert.ok(r.error, 'execution checks the same again');
});

test('show puts the examples and show/ pictures in the reply; never a path', async () => {
  const folder = await design.designFolder(chat.id);
  await fs.writeFile(join(folder, 'show', 'full-body.png'), PNG);
  await fs.writeFile(join(folder, 'show', 'notes.png'), 'not a picture');
  const list = await design.designPictures(chat.id, ['style:realistic', 'style:pixel', 'full-body.png']);
  assert.deepEqual(list.map((i) => i.name), ['Realistic', 'Pixel', 'Full body']);
  assert.ok(list.every((i) => i.type === 'image/png' && i.id));
  await assert.rejects(design.designPictures(chat.id, ['../avatar/cover.png']), { code: 'invalid_picture' });
  await assert.rejects(design.designPictures(chat.id, ['missing.png']), { code: 'no_picture' });
  await assert.rejects(design.designPictures(chat.id, ['notes.png']), { code: 'not_a_picture' });
  await assert.rejects(design.designPictures(chat.id, []), { code: 'invalid_pictures' });
  await assert.rejects(design.designPictures(chat.id, Array(9).fill('style:anime')), { code: 'invalid_pictures' });
  const shown = [];
  const r = await withChatRun({ reviewTools: false, images: (list) => shown.push(...list) }, () => avatarDesignTool.execute({ operation: 'show', pictures: ['example:photo', 'full-body.png'] }, ctx(chat)));
  assert.equal(r.error, undefined, text(r));
  assert.deepEqual(shown.map((i) => i.name), ['Like this', 'Full body']);
  assert.doesNotMatch(text(r), /\/|\.png/, 'the reply text names pictures, never paths');
});

test('apply refuses an unfinished or unsafe kit and says what to fix', async () => {
  const folder = await design.designFolder(chat.id);
  await fs.rm(join(folder, 'avatar'), { recursive: true, force: true });
  await assert.rejects(design.applyAvatarDesign('owner', chat.id), { code: 'no_kit' });
  let kit = await writeKit(folder, { skip: ['mouth_open'] });
  await assert.rejects(design.applyAvatarDesign('owner', chat.id), (e) => e.code === 'not_finished' && /mouth open/.test(e.message));
  await fs.writeFile(join(kit, 'layers', 'mouth_open.png'), PNG);
  await fs.writeFile(join(kit, 'layers', 'evil.sh'), 'echo hi');
  await assert.rejects(design.applyAvatarDesign('owner', chat.id));
  await fs.rm(join(kit, 'layers', 'evil.sh'));
  await fs.writeFile(join(kit, 'layers', 'brows.png'), 'not a picture');
  await assert.rejects(design.applyAvatarDesign('owner', chat.id));
  await fs.rm(join(kit, 'layers', 'brows.png'));
  await fs.writeFile(join(kit, 'avatar.json'), '{ not json');
  await assert.rejects(design.applyAvatarDesign('owner', chat.id), { code: 'no_manifest' });
  await fs.writeFile(join(kit, 'avatar.json'), JSON.stringify(manifest));
  await assert.rejects(design.applyAvatarDesign('member', chat.id), { code: 'not_a_design_chat' });
});

test('apply adds a new version in use at once; Undo brings the old one back', async () => {
  const folder = await design.designFolder(chat.id);
  await fs.rm(join(folder, 'avatar'), { recursive: true, force: true });
  await writeKit(folder);
  const first = await design.applyAvatarDesign('owner', chat.id);
  assert.equal(first.agentId, 'mira-agent');
  assert.equal(first.previous, null);
  assert.equal(first.version.kind, 'layers');
  assert.equal(first.version.info.source, 'made-in-chat');
  assert.deepEqual(first.version.missing, []);
  // A change in words, applied again, keeps the first as a version.
  const r = await avatarDesignTool.execute({ operation: 'apply' }, ctx(chat));
  assert.equal(r.error, undefined, text(r));
  assert.equal(text(r).split('.')[0] + '.', appliedLine('Mira', 'mira-agent', r.data.version, first.version.id).split('.')[0] + '.');
  assert.equal(r.data.previous, first.version.id);
  const status = await av.avatarStatus('mira-agent');
  assert.equal(status.current.id, r.data.version);
  assert.ok(status.versions.some((v) => v.id === first.version.id), 'the old one stays');
  await av.useAvatarVersion('mira-agent', r.data.previous); // the owner's Undo
  assert.equal((await av.avatarStatus('mira-agent')).current.id, first.version.id);
});

test('appliedLine is the line the owner\'s window reads', () => {
  const line = appliedLine('Mira', 'mira-agent', '1765100000000-abcdef12', null);
  assert.match(line, /^Avatar changed for Mira \(agent mira-agent, version 1765100000000-abcdef12; before: none\)\./);
});
