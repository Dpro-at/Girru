// IMPORT-AGENTS-03: chats of coding apps are read by their own ids, without copies, in pieces,
// again when they grow, and again with a newer reader only when the owner asks. Throwaway HOME and data.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomBytes, randomUUID } from 'node:crypto';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dpro-import03-'));
const home = path.join(root, 'home');
fs.mkdirSync(home, { recursive: true });
process.env.AGENT_PLAYER_DATA_DIR = path.join(root, 'data'); process.env.DATABASE_PATH = path.join(root, 'data', 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex');
const { getDatabase, closeDatabase } = await import('../src/db/database.ts'); const db = getDatabase(); await db.initialize();
const { getMemoryStorage } = await import('../src/memory/storage.ts'); await getMemoryStorage().initialize();
db.prepare("INSERT INTO users(id,email,username,password_hash,role,status) VALUES('i3-owner','i3@example.invalid','i3','fixture','owner','active')").run();
const A = await import('../src/memory/import/local-agents.ts');
const L = await import('../src/memory/import/local-import.ts');
const H = await import('../src/memory/import/chat-reading-health.ts');
const { recordMemoryForget } = await import('../src/memory/forget-ledger.ts');

const jsonl = (rows) => rows.map((r) => (typeof r === 'string' ? r : JSON.stringify(r))).join('\n') + '\n';
const past = (file) => { const t = new Date(Date.now() - 60_000); fs.utimesSync(file, t, t); };
const wait = async (id) => { for (let n = 0; n < 400; n++) { const j = await L.getJob('i3-owner', id); if (j.status !== 'running') return j; await new Promise((r) => setTimeout(r, 10)); } throw Error('Import stalled'); };
/** A fake local model: one memory per known sentence found in the text it is given. */
const modelFor = (facts, seen = []) => async (text) => { seen.push(text); return facts.filter((f) => text.includes(f)).map((f) => ({ title: f.slice(0, 30), content: f, scope: 'owner', evidence: f })); };
// A project folder that is not under a temporary folder, so project facts have a drawer.
const user = (content, extra = {}) => ({ type: 'user', cwd: '/Users/demo/work/helios', message: { role: 'user', content }, timestamp: '2026-12-16T10:00:00Z', ...extra });
const agent = (text, extra = {}) => ({ type: 'assistant', message: { role: 'assistant', model: 'm', content: [{ type: 'text', text }] }, timestamp: '2026-12-16T10:00:01Z', ...extra });
test.after(async () => { await L.stopLocalImports(); closeDatabase(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

test('Codex: one thread after a revert or compression is one conversation, found by its earlier ids', async () => {
  const day = path.join(home, '.codex', 'sessions', '2026', '12', '16'); fs.mkdirSync(day, { recursive: true });
  const thread = '0193c0de-1111-7000-8000-000000000001';
  const meta = { timestamp: '2026-12-16T09:00:00Z', type: 'session_meta', payload: { id: thread, cwd: '/work/app' } };
  const msg = (role, text, at) => ({ timestamp: at, type: 'response_item', payload: { type: 'message', role, content: [{ type: role === 'user' ? 'input_text' : 'output_text', text }] } });
  const first = path.join(day, `rollout-2026-12-16T09-00-00-${thread}.jsonl`);
  const reverted = path.join(day, `rollout-2026-12-16T09-00-00-${thread}_0193c0de-2222-7000-8000-000000000002.jsonl`);
  fs.writeFileSync(first, jsonl([meta, msg('user', 'Old branch of the talk.', '2026-12-16T09:00:01Z')])); past(first);
  fs.writeFileSync(reverted, jsonl([meta, msg('user', 'The kept branch.', '2026-12-16T09:00:01Z')]));
  const codex = (await A.listLocalSessions(home)).filter((s) => s.source === 'codex');
  assert.equal(codex.length, 1, 'one conversation per thread');
  assert.equal(codex[0].id, A.sessionId('codex', first), 'both files share the thread id');
  assert.equal(codex[0].title, 'The kept branch.', 'the newest file of the thread is the conversation');
  const ref = await A.findSession(A.fileNameSessionId('codex', first), home);
  assert.equal(ref.file, reverted, 'an earlier id of the older file leads to the conversation now');
  fs.rmSync(path.join(home, '.codex'), { recursive: true });
});

test('Codex: a fork skips the turns it copied from its parent and names the parent', async () => {
  const day = path.join(home, '.codex', 'archived_sessions', 'more'); fs.mkdirSync(day, { recursive: true });
  const parent = '0193c0de-3333-7000-8000-000000000003', fork = '0193c0de-4444-7000-8000-000000000004';
  const at = (s) => `2026-12-16T09:00:${String(s).padStart(2, '0')}.000Z`;
  const msg = (role, text, s) => ({ timestamp: at(s), type: 'response_item', payload: { type: 'message', role, content: [{ type: role === 'user' ? 'input_text' : 'output_text', text }] } });
  const file = path.join(day, `rollout-2026-12-16T09-00-00-${fork}.jsonl`);
  fs.writeFileSync(file, jsonl([
    { timestamp: at(0), type: 'session_meta', payload: { id: fork, forked_from_id: parent, cwd: '/work/app' } },
    { timestamp: at(0), type: 'session_meta', payload: { id: parent, cwd: '/work/app' } },
    msg('user', 'Copied from the parent.', 0), msg('assistant', 'Copied reply.', 0),
    msg('user', 'Asked in the fork.', 5), msg('assistant', 'Answered in the fork.', 6),
  ]));
  const [s] = (await A.listLocalSessions(home)).filter((x) => x.source === 'codex');
  assert.ok(s, 'an archived session in a subfolder is listed');
  assert.equal(s.parentId, A.codexThreadId(parent));
  const text = await A.readSession(await A.findSession(s.id, home), home);
  assert.deepEqual(text.turns.map((t) => t.text), ['Asked in the fork.', 'Answered in the fork.']);
  fs.rmSync(path.join(home, '.codex'), { recursive: true });
});

test('Claude Code: only the owner\'s words and the agent\'s replies; queued prompts count once; pasted HTML stays', async () => {
  const dir = path.join(home, '.claude', 'projects', 'p'); fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${randomUUID()}.jsonl`);
  fs.writeFileSync(file, jsonl([
    user('Keep <div class="x">this markup</div> as is.', { origin: { kind: 'human' } }),
    user('<task-notification><summary>done</summary></task-notification>', { origin: { kind: 'task-notification' } }),
    user('A peer said something.', { origin: { kind: 'peer' } }),
    user('Summary of the earlier talk.', { isCompactSummary: true }),
    agent('No reply was made.', { message: { model: '<synthetic>', content: [{ type: 'text', text: 'No reply was made.' }] } }),
    { type: 'attachment', attachment: { type: 'queued_command', commandMode: 'prompt', origin: { kind: 'human' }, prompt: 'Also update the README.' } },
    { type: 'attachment', attachment: { type: 'queued_command', commandMode: 'task-notification', prompt: 'not the owner' } },
    agent('Working on it.'),
    user('Also update the README.', { origin: { kind: 'human' } }),
    user('<system-reminder>injected</system-reminder>'),
    { type: 'custom-title', customTitle: 'README work', sessionId: 'x' },
    { type: 'brand-new-record', x: 1 },
    'not json at all',
  ]));
  const s = await A.readSession({ source: 'claude-code', file }, home);
  assert.deepEqual(s.turns.map((t) => [t.role, t.text]), [
    ['user', 'Keep <div class="x">this markup</div> as is.\n\nAlso update the README.'],
    ['assistant', 'Working on it.'],
  ]);
  assert.equal(s.title, 'README work');
  assert.equal(s.stats.bad, 1); assert.deepEqual(s.stats.unknown, { 'brand-new-record': 1 });
  fs.rmSync(path.join(home, '.claude'), { recursive: true });
});

test('a long chat is read in pieces; a line too long to read is skipped and counted, the rest is read', async () => {
  const dir = path.join(home, '.claude', 'projects', 'long'); fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${randomUUID()}.jsonl`);
  const filler = agent('x'.repeat(200_000));
  const rows = [user('First words.')];
  for (let i = 0; i < 30; i++) rows.push(filler, user(`Point ${i}.`));
  rows.push(agent('y'.repeat(1_200_000)), user('Last words.'));
  fs.writeFileSync(file, jsonl(rows));
  assert.ok(fs.statSync(file).size > 6 * 1024 * 1024, 'more than one piece');
  const s = await A.readSession({ source: 'claude-code', file }, home);
  const owner = s.turns.filter((t) => t.role === 'user').map((t) => t.text);
  assert.equal(owner[0], 'First words.'); assert.equal(owner.at(-1), 'Point 29.\n\nLast words.'); assert.equal(owner.length, 31);
  assert.equal(s.stats.long, 1);
  fs.rmSync(path.join(home, '.claude'), { recursive: true });
});

test('places: ~/.config/claude, a linked project folder inside home (not outside), a Gemini chat and its copy as one', async () => {
  const cfg = path.join(home, '.config', 'claude', 'projects', 'q'); fs.mkdirSync(cfg, { recursive: true });
  fs.writeFileSync(path.join(cfg, `${randomUUID()}.jsonl`), jsonl([user('From the second Claude folder.')]));
  const real = path.join(home, 'Elsewhere', 'proj'); fs.mkdirSync(real, { recursive: true });
  fs.writeFileSync(path.join(real, `${randomUUID()}.jsonl`), jsonl([user('From a linked folder.')]));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'dpro-outside-'));
  fs.writeFileSync(path.join(outside, `${randomUUID()}.jsonl`), jsonl([user('Outside the home folder.')]));
  const claude = path.join(home, '.claude', 'projects'); fs.mkdirSync(claude, { recursive: true });
  fs.symlinkSync(real, path.join(claude, 'linked')); fs.symlinkSync(outside, path.join(claude, 'outside'));
  const chats = path.join(home, '.gemini', 'tmp', 'proj', 'chats'); fs.mkdirSync(chats, { recursive: true });
  const old = { sessionId: 'g-9', startTime: '2026-12-16T08:00:00Z', messages: [{ id: 'a', type: 'user', content: 'Gemini words.' }] };
  fs.writeFileSync(path.join(chats, 'session-9.json'), JSON.stringify(old));
  fs.writeFileSync(path.join(chats, 'session-9.jsonl'), jsonl([{ sessionId: 'g-9', projectHash: 'h', startTime: old.startTime }, old.messages[0], { id: 'b', type: 'user', content: 'Resumed words.' }]));
  const list = await A.listLocalSessions(home);
  const titles = list.map((s) => s.title).sort();
  assert.deepEqual(titles, ['From a linked folder.', 'From the second Claude folder.', 'Gemini words. Resumed words.'].sort());
  fs.rmSync(path.join(home, '.claude'), { recursive: true }); fs.rmSync(path.join(home, '.config'), { recursive: true }); fs.rmSync(path.join(home, '.gemini'), { recursive: true });
  fs.rmSync(path.join(home, 'Elsewhere'), { recursive: true }); fs.rmSync(outside, { recursive: true });
});

test('a chat that grew is read again from where the last reading stopped; the agent folders are never written', async () => {
  const dir = path.join(home, '.claude', 'projects', 'grow'); fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${randomUUID()}.jsonl`);
  const A1 = 'Always deploy on Fridays.', B1 = 'Invoices must use EUR.';
  fs.writeFileSync(file, jsonl([user(A1), agent('Noted.')])); past(file);
  const seen = [];
  let [s] = await A.listLocalSessions(home);
  let job = await wait((await L.startImport('i3-owner', [s.id], { home, extract: modelFor([A1, B1], seen) })).id);
  assert.equal(job.proposed, 1);
  fs.appendFileSync(file, jsonl([user(B1), agent('Noted too.')])); past(file);
  const before = fs.readdirSync(home, { recursive: true }).sort();
  const listed = await (await import('../src/memory/import/local-import.ts')).importedSessions('i3-owner');
  [s] = await A.listLocalSessions(home);
  assert.equal(L.chatGrew(listed.get(s.id), s), true, 'the list shows new messages');
  seen.length = 0;
  job = await wait((await L.startImport('i3-owner', [s.id], { home, extract: modelFor([A1, B1], seen) })).id);
  assert.equal(job.proposed, 1, 'only the new fact');
  assert.ok(seen.every((t) => !t.includes(A1)) && seen.some((t) => t.includes(B1)), 'the model reads only what was added');
  const row = db.prepare('SELECT session_id, turns_read, proposed, reader_version FROM local_agent_imports WHERE session_id = ?').get(s.id);
  assert.deepEqual({ ...row }, { session_id: s.id, turns_read: 4, proposed: 2, reader_version: H.READER_VERSION });
  seen.length = 0;
  job = await wait((await L.startImport('i3-owner', [s.id], { home, extract: modelFor([A1, B1], seen) })).id);
  assert.equal(seen.length, 0, 'nothing new: not read again');
  const after = fs.readdirSync(home, { recursive: true }).sort();
  assert.deepEqual(after, before, 'imports stay in Girru: nothing is written into the coding apps\' folders');
  fs.rmSync(path.join(home, '.claude'), { recursive: true });
});

test('Read again: only when asked; facts the owner forgot or changed never come back', async () => {
  const dir = path.join(home, '.claude', 'projects', 'again'); fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${randomUUID()}.jsonl`);
  const changed = 'The staging server is in Vienna.', forgotten = 'My bank PIN reminder is the cat.', fresh = 'Release notes are written in English.';
  fs.writeFileSync(file, jsonl([user(`${changed} ${forgotten} ${fresh}`), agent('Noted.')])); past(file);
  // Imported by an older reader, under the old id (by path): no cursor, reader 1.
  db.prepare("INSERT INTO local_agent_imports(user_id,session_id,source,proposed) VALUES('i3-owner',?,'claude-code',2)").run(A.legacySessionId('claude-code', file));
  const memId = randomUUID();
  db.prepare("INSERT INTO memories(id,user_id,type,content,drawer_kind,created_at) VALUES(?,'i3-owner','fact','The staging server moved to Graz.','owner',datetime('now'))").run(memId);
  db.prepare("INSERT INTO memory_versions(id,memory_id,user_id,drawer_kind,drawer_key,drawer_revision,version,change,type,content,created_by) VALUES(?,?,'i3-owner','owner','',1,1,'create','fact',?,'i3-owner')").run(randomUUID(), memId, changed);
  recordMemoryForget('i3-owner', 'gone-1', [forgotten]);
  const [s] = await A.listLocalSessions(home);
  const seen = [];
  let job = await wait((await L.startImport('i3-owner', [s.id], { home, extract: modelFor([changed, forgotten, fresh], seen) })).id);
  assert.equal(seen.length, 0, 'imported before under its old id: not read without the owner asking');
  assert.equal((await H.chatReadingHealth('i3-owner')).detail.canReadAgain, 1);
  const r = await L.startReread('i3-owner', { home, extract: modelFor([changed, forgotten, fresh], seen) });
  assert.equal(r.count, 1); assert.equal(r.queued, false);
  job = await wait(r.job.id);
  assert.equal(job.proposed, 1, 'only the fact the owner never had');
  assert.equal(db.prepare("SELECT content FROM memories WHERE id = ?").get(memId).content, 'The staging server moved to Graz.', 'the changed memory is untouched');
  const health = await H.chatReadingHealth('i3-owner');
  assert.equal(health.detail.canReadAgain, 0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM local_agent_imports WHERE session_id = ?').get(A.legacySessionId('claude-code', file)).n, 1, 'the row keeps its earlier id');
  fs.rmSync(path.join(home, '.claude'), { recursive: true });
});

test('Read again: chats no longer on this computer are said once and not offered again', async () => {
  // Imported by an older reader on another computer (or since removed): no file here matches the id.
  const goneId = randomBytes(16).toString('hex');
  db.prepare("INSERT INTO local_agent_imports(user_id,session_id,source,proposed) VALUES('i3-owner',?,'codex',1)").run(goneId);
  assert.equal((await H.chatReadingHealth('i3-owner')).word, 'A better reader is ready');
  const r = await L.startReread('i3-owner', { home });
  assert.equal(r.count, 0); assert.equal(r.gone, 1); assert.equal(r.job, undefined);
  const health = await H.chatReadingHealth('i3-owner');
  assert.equal(health.detail.canReadAgain, 0, 'the line stops offering Read again');
  assert.notEqual(health.word, 'A better reader is ready');
  const again = await L.startReread('i3-owner', { home });
  assert.equal(again.count, 0); assert.equal(again.gone, 0, 'counted once');
});

test('Memory health: a record type a coding app started to write is one plain line', async () => {
  await H.recordReading('claude-code', { lines: 3, bad: 0, long: 0, unknown: { 'brand-new-record': 1 } });
  const h = await H.chatReadingHealth('i3-owner');
  assert.equal(h.state, 'needs_you'); assert.match(h.word, /Claude Code changed how it saves chats/);
  assert.ok(!/brand-new-record/.test(`${h.word} ${h.note}`), 'no format names in the words');
});

test('a resumed chat that starts with a long copy of another chat is still listed, by its own first message', async () => {
  const dir = path.join(home, '.claude', 'projects', 'resumed'); fs.mkdirSync(dir, { recursive: true });
  const before = randomUUID(), own = randomUUID();
  fs.writeFileSync(path.join(dir, `${before}.jsonl`), jsonl([user('The earlier chat.', { sessionId: before })]));
  const copied = []; for (let i = 0; i < 12; i++) copied.push(user(`Copied ${i} ${'c'.repeat(60_000)}`, { sessionId: before }), agent('r'.repeat(60_000), { sessionId: before }));
  fs.writeFileSync(path.join(dir, `${own}.jsonl`), jsonl([...copied, user('My own first words here.', { sessionId: own }), agent('Reply.', { sessionId: own })]));
  assert.ok(fs.statSync(path.join(dir, `${own}.jsonl`)).size > 1024 * 1024, 'large enough to be listed from its start only');
  const titles = (await A.listLocalSessions(home)).map((s) => s.title);
  assert.ok(titles.includes('My own first words here.'), JSON.stringify(titles.map((x) => x.slice(0, 20))));
  fs.rmSync(path.join(home, '.claude'), { recursive: true });
});
