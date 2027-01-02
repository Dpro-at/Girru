// SESSION-TASK-LINK-01: a conversation of a coding app outside Girru linked to a board card.
// Run: node --import tsx --test test/session-links.test.mjs
// Throwaway DB + HOME, invented logs, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, renameSync, rmSync, writeFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const backendDir = process.cwd(), load = (file) => import(pathToFileURL(join(backendDir, file)).href);
const keep = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, GIRRU_MACHINE_ID: process.env.GIRRU_MACHINE_ID };
const dir = mkdtempSync(join(tmpdir(), 'ap-session-links-'));
mkdirSync(join(dir, '.data'), { recursive: true });
for (const k of ['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'GEMINI_CLI_HOME']) delete process.env[k];
Object.assign(process.env, { HOME: dir, USERPROFILE: dir, DATABASE_PATH: join(dir, '.data', 'agent-player.db'), JWT_SECRET: randomBytes(64).toString('hex'), ENCRYPTION_KEY: randomBytes(32).toString('hex'), GIRRU_MACHINE_ID: 'A'.repeat(43) });
const quiet = { log: console.log, warn: console.warn }; console.log = () => {}; console.warn = () => {};

const { getDatabase, closeDatabase } = await load('src/db/database.ts');
const db = getDatabase(); await db.initialize();
for (const [id, role] of [['sl-owner', 'owner'], ['sl-two', 'owner'], ['sl-user', 'user']]) db.prepare("INSERT INTO users (id, email, username, password_hash, role, status) VALUES (?, ?, ?, 'x', ?, 'active')").run(id, `${id}@example.test`, id, role);
const board = (id, owner) => { db.prepare('INSERT INTO boards (id, owner_id, name) VALUES (?, ?, ?)').run(id, owner, id); ['To do', 'Doing', 'Done'].forEach((n, i) => db.prepare('INSERT INTO board_columns (id, board_id, name, position) VALUES (?, ?, ?, ?)').run(`${id}-${i}`, id, n, i)); };
const card = (id, boardId, col = 0) => db.prepare('INSERT INTO board_cards (id, board_id, column_id, title, position, created_by) VALUES (?, ?, ?, ?, 0, ?)').run(id, boardId, `${boardId}-${col}`, `Task ${id}`, 'sl-owner');
board('b1', 'sl-owner'); board('b2', 'sl-two');
card('c1', 'b1'); card('c2', 'b1', 1); card('c-done', 'b1', 2); card('c-foreign', 'b2');

const SECRET = `sk-ant-api03-${randomBytes(30).toString('hex')}`; // fake, test only
const claude = join(dir, '.claude', 'projects', '-demo'); mkdirSync(claude, { recursive: true });
const log = (name, text) => writeFileSync(join(claude, `${name}.jsonl`), [{ type: 'user', cwd: '/demo', timestamp: '2027-01-02T10:00:00Z', message: { role: 'user', content: text } }, { type: 'assistant', cwd: '/demo', message: { role: 'assistant', content: [{ type: 'text', text: 'PRIVATE ANSWER' }] } }].map((x) => JSON.stringify(x)).join('\n'));
log('one', `Draw icons, key ${SECRET}`); log('two', 'Second conversation');

const { listLocalSessions } = await load('src/memory/import/local-agents.ts');
const { registerAuthGate } = await load('src/auth/auth-gate.ts');
const { sessionLinkRoutes } = await load('src/api/routes/session-links.ts');
const { generateToken } = await load('src/auth/jwt.ts');
const { default: Fastify } = await import('fastify');
const server = Fastify(); registerAuthGate(server); await server.register(sessionLinkRoutes); await server.ready();
console.log = quiet.log; console.warn = quiet.warn;
test.after(async () => {
  await server.close(); closeDatabase(); process.chdir(backendDir);
  for (const [k, v] of Object.entries(keep)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  rmSync(dir, { recursive: true, force: true });
});
const call = async (method, url, payload, who = 'sl-owner', remoteAddress = '127.0.0.1') => { const r = await server.inject({ method, url, remoteAddress, headers: { authorization: `Bearer ${generateToken(who, 1)}` }, payload }); return { status: r.statusCode, body: r.json(), text: r.body }; };
const all = await listLocalSessions(), one = all.find((s) => s.title.startsWith('Draw')).id, two = all.find((s) => s.title.startsWith('Second')).id;
const path = (id) => `/api/session-links/sessions/${id}`, cardPath = (id) => `/api/session-links/cards/b1/${id}`;
const put = (id, cardId, rev, who) => call('PUT', path(id), { task: cardId && { boardId: 'b1', cardId }, rev }, who);
const row = (id) => db.prepare('SELECT * FROM session_links WHERE session_id = ?').get(id);

test('only the owner, only on this computer, only exact input', async () => {
  for (const [m, u, b] of [['GET', '/api/session-links/tasks'], ['GET', path(one)], ['PUT', path(one), { task: null, rev: null }], ['GET', cardPath('c1')], ['POST', `${cardPath('c1')}/unlink`, { sessionId: one, rev: 'x' }]]) {
    assert.equal((await call(m, u, b, 'sl-user')).status, 403, `${m} ${u}`);
    assert.deepEqual([(await call(m, u, b, 'sl-owner', '192.168.1.9'))].map((r) => [r.status, r.body.code])[0], [403, 'not_loopback'], `${m} ${u}`);
  }
  for (const b of [{}, { task: null }, { task: 'c1', rev: null }, { task: { boardId: 'b1', cardId: '../x' }, rev: null }, { task: null, rev: 'nope' }, { task: null, rev: null, title: 'x' }]) assert.equal((await call('PUT', path(one), b)).status, 400);
  assert.equal(row(one), undefined);
});

test('the list holds the owner\'s open tasks only', async () => {
  const { body } = await call('GET', '/api/session-links/tasks');
  assert.deepEqual(body.tasks.map((t) => t.cardId).sort(), ['c1', 'c2']);
  assert.ok(body.tasks.every((t) => t.closed === false));
});

test('a link saves the name without secrets and no conversation text, and changes nothing on the task', async () => {
  const before = JSON.stringify(db.prepare("SELECT * FROM board_cards WHERE id = 'c1'").get());
  assert.deepEqual((await call('GET', path(one))).body, { rev: null, task: null });
  const r = await put(one, 'c1', null); assert.equal(r.status, 200, r.text);
  assert.equal(r.body.task.cardId, 'c1');
  const saved = JSON.stringify(row(one)); assert.ok(!saved.includes(SECRET) && !saved.includes('PRIVATE ANSWER')); assert.match(row(one).title, /Draw icons/);
  assert.equal(JSON.stringify(db.prepare("SELECT * FROM board_cards WHERE id = 'c1'").get()), before);
  const { body, text } = await call('GET', cardPath('c1'));
  assert.deepEqual(body.sessions.map((s) => [s.id, s.source, s.state]), [[one, 'claude-code', 'found']]); assert.ok(!text.includes(SECRET) && !text.includes(dir));
});

test('one task per conversation; an older window never overwrites; Undo restores the task before', async () => {
  const first = (await call('GET', path(one))).body.rev;
  const moved = await put(one, 'c2', first); assert.equal(moved.body.task.cardId, 'c2');
  assert.deepEqual((await call('GET', cardPath('c1'))).body.sessions, []);
  const stale = await put(one, 'c1', first); assert.deepEqual([stale.status, stale.body.code], [409, 'link_changed']); assert.equal(row(one).card_id, 'c2');
  assert.equal((await put(one, 'c1', null)).body.code, 'link_changed', 'a window that saw no link');
  const undone = await put(one, 'c1', moved.body.rev); assert.equal(undone.body.task.cardId, 'c1');
  assert.equal((await put(two, 'c1', null)).status, 200);
  assert.equal((await call('GET', cardPath('c1'))).body.sessions.length, 2, 'several conversations per task');
});

test('a closed, foreign or unknown task is refused and the earlier link stays; only Undo may return to a closed one', async () => {
  const rev = (await call('GET', path(one))).body.rev, is = async (to, want) => { const r = await call('PUT', path(one), { task: to, rev }); assert.deepEqual([r.status, r.body.code], want); assert.equal(row(one).card_id, 'c1'); };
  await is({ boardId: 'b1', cardId: 'c-done' }, [409, 'task_closed']);
  await is({ boardId: 'b2', cardId: 'c-foreign' }, [404, 'not_found']);
  await is({ boardId: 'b2', cardId: 'c1' }, [404, 'not_found']);
  await is({ boardId: 'b1', cardId: 'gone' }, [404, 'not_found']);
  assert.equal((await put('f'.repeat(32), 'c1', null)).status, 404, 'a conversation that is not here');
  // The task is finished after linking: it stays linked, and an unlink can be taken back.
  db.prepare("UPDATE board_cards SET column_id = 'b1-2' WHERE id = 'c1'").run();
  assert.equal((await call('GET', path(one))).body.task.closed, true);
  const off = await put(one, null, rev); assert.equal(off.body.task, null);
  const back = await put(one, 'c1', off.body.rev); assert.equal(back.status, 200); assert.equal(back.body.task.closed, true);
  db.prepare("UPDATE board_cards SET column_id = 'b1-0' WHERE id = 'c1'").run();
});

test('another owner sees and changes nothing of it', async () => {
  assert.deepEqual((await call('GET', path(one), undefined, 'sl-two')).body, { rev: null, task: null });
  assert.equal((await call('GET', cardPath('c1'), undefined, 'sl-two')).status, 404);
  assert.equal((await call('POST', `${cardPath('c1')}/unlink`, { sessionId: one, rev: row(one).rev }, 'sl-two')).status, 404);
  assert.equal(row(one).card_id, 'c1');
});

test('missing history, another computer and an unreadable app are told apart; the row stays and can be unlinked', async () => {
  const state = async (id) => (await call('GET', cardPath('c1'))).body.sessions.find((s) => s.id === id)?.state;
  renameSync(join(claude, 'one.jsonl'), join(dir, 'one.away'));
  assert.deepEqual([await state(one), await state(two)], ['missing', 'found']);
  renameSync(join(claude, 'two.jsonl'), join(dir, 'two.away'));
  assert.equal(await state(one), 'unknown', 'nothing of that app is readable');
  process.env.GIRRU_MACHINE_ID = 'B'.repeat(43);
  assert.equal(await state(one), 'elsewhere');
  assert.deepEqual((await call('GET', path(one))).body, { rev: null, task: null }, 'the other computer has its own link');
  const r = await call('POST', `${cardPath('c1')}/unlink`, { sessionId: one, rev: row(one).rev }); assert.deepEqual([r.status, r.body], [200, { rev: row(one).rev }]);
  assert.equal(await state(one), undefined);
  process.env.GIRRU_MACHINE_ID = 'A'.repeat(43);
  renameSync(join(dir, 'one.away'), join(claude, 'one.jsonl')); renameSync(join(dir, 'two.away'), join(claude, 'two.jsonl'));
  const again = await call('POST', `${cardPath('c1')}/unlink`, { sessionId: one, rev: randomBytes(16).toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5') });
  assert.deepEqual([again.status, again.body.code], [409, 'link_changed']);
});

test('a deleted task takes its links with it, and an old unlinked row is cleaned up', async () => {
  db.prepare("UPDATE session_links SET updated_at = '2020-01-01T00:00:00.000Z' WHERE session_id = ?").run(one); assert.equal(row(one).card_id, null);
  const r = await put(two, 'c2', row(two).rev); assert.equal(r.status, 200); assert.equal(row(one), undefined);
  db.prepare("DELETE FROM board_cards WHERE id = 'c2'").run(); assert.equal(row(two), undefined);
});

test('a secret that crosses the end of the name is taken out before the name is cut', async () => {
  const jwt = `eyJhbGciOiJIUzI1NiJ9.${randomBytes(30).toString('base64url')}.${randomBytes(32).toString('base64url')}`, url = `https://someone:${randomBytes(20).toString('hex')}@example.invalid/x`; // fake, test only
  for (const [name, secret] of [['cut-token', SECRET], ['cut-jwt', jwt], ['cut-url', url]]) for (const gap of [70, 90, 100, 110]) {
    const start = `${name} ${gap} `.padEnd(gap, 'x ').slice(0, gap - 1) + ' ';
    log(`${name}-${gap}`, start + secret);
    const s = (await listLocalSessions()).find((x) => x.title.startsWith(`${name} ${gap} `)); assert.ok(s, name);
    const piece = (secret === url ? url.slice('https://someone:'.length) : secret).slice(0, 9);
    assert.ok(!s.title.includes(piece), `${name} at ${gap}`);
    assert.equal((await put(s.id, 'c1', null)).status, 200); assert.ok(!JSON.stringify(row(s.id)).includes(piece));
  }
});

test('a very long first message does not hold up the list', async () => {
  const before = (await listLocalSessions()).length;
  log('long', `Long one ${'a-'.repeat(100_000)}`); // unbounded, this takes over a minute
  const from = performance.now(), after = await listLocalSessions();
  assert.equal(after.length, before + 1); assert.ok(performance.now() - from < 3000);
});

test('a folder or file that cannot be read now is not called deleted', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, async () => {
  const { sessionPresence } = await load('src/memory/import/local-agents.ts');
  const other = join(dir, '.claude', 'projects', '-other'); mkdirSync(other, { recursive: true });
  log('away', 'Goes away'); const away = (await listLocalSessions()).find((s) => s.title === 'Goes away').id;
  const verdict = async () => { const p = await sessionPresence([away]); return p.found.has(away) ? 'found' : p.sources.has('claude-code') && !p.unsure.has(away) ? 'missing' : 'unknown'; };
  assert.equal(await verdict(), 'found');
  writeFileSync(join(claude, 'away.jsonl'), ''); assert.equal(await verdict(), 'unknown', 'empty just now');
  rmSync(join(claude, 'away.jsonl')); assert.equal(await verdict(), 'missing');
  chmodSync(other, 0o000); try { assert.equal(await verdict(), 'unknown', 'one folder was not read'); } finally { chmodSync(other, 0o700); }
  assert.equal(await verdict(), 'missing');
});

test('a secret whose end lies beyond the part that is read never shows its start; a long normal message keeps its name', async () => {
  const pass = randomBytes(3000).toString('hex'); // fake, test only
  const before = new Set((await listLocalSessions()).map((s) => s.id));
  for (const [name, text] of [['far-url', `Far url https://someone:${pass}@example.invalid/x`], ['far-gap', `Far gap ${' '.repeat(4060)}${SECRET} ${'word '.repeat(900)}`], ['far-lines', `Far lines ${'\n'.repeat(4088)}https://someone:${pass}@example.invalid/x`],
    ['far-quote', `-----BEGIN PRIVATE KEY-----${'A'.repeat(3700)}-----END PRIVATE KEY----- password: "${'open words '.repeat(44)}" ${'word '.repeat(900)}`]]) {
    log(name, text); const s = (await listLocalSessions()).find((x) => !before.has(x.id)); assert.ok(s, name); before.add(s.id);
    for (const piece of [pass.slice(0, 8), 'sk-ant-api03', 'open words']) assert.ok(!s.title.includes(piece), name);
    assert.equal((await put(s.id, 'c1', null)).status, 200); for (const piece of [pass.slice(0, 8), 'sk-ant-api03', 'open words']) assert.ok(!JSON.stringify(row(s.id)).includes(piece), name);
  }
  log('wordy', `Wordy start ${'with many normal words '.repeat(500)}`); assert.ok((await listLocalSessions()).some((s) => s.title.startsWith('Wordy start with many normal') && s.title.length > 100));
});

test('a key file pasted as JSON whose closing quote lies beyond the part that is read shows nothing of the key', async () => {
  const text = `Deploy { "private_key": "${'loose words of a key '.repeat(300)}" }`, all = async () => listLocalSessions(), before = new Set((await all()).map((s) => s.id));
  log('json-key', text);
  writeFileSync(join(claude, 'json-title.jsonl'), [{ type: 'user', cwd: '/demo', timestamp: '2027-01-02T10:00:00Z', message: { role: 'user', content: 'Short one' } }, { type: 'custom-title', customTitle: text }].map((x) => JSON.stringify(x)).join('\n'));
  const fresh = (await all()).filter((s) => !before.has(s.id)); assert.equal(fresh.length, 2);
  for (const s of fresh) { assert.ok(!s.title.includes('loose'), s.title); assert.equal((await put(s.id, 'c1', null)).status, 200); assert.ok(!JSON.stringify(row(s.id)).includes('loose')); }
});

test('a long quoted secret at the start of a conversation shows nothing of itself, whatever its length', async () => {
  const all = async () => listLocalSessions(), before = new Set((await all()).map((s) => s.id));
  for (const [name, size] of [['q1', 400], ['q2', 600], ['q3', 5000], ['q4', 150_000], ['q5', 250_000]]) {
    log(name, `Deploy ${name} password: "${'loose words '.repeat(Math.ceil(size / 12))}" then go`);
    const s = (await all()).find((x) => !before.has(x.id)); assert.ok(s, name); before.add(s.id);
    assert.ok(!s.title.includes('loose'), `${name}: ${s.title}`); if (size < 200_000) assert.ok(s.title.startsWith(`Deploy ${name}`) && s.title.endsWith('then go'), s.title);
    assert.equal((await put(s.id, 'c1', null)).status, 200); assert.ok(!JSON.stringify(row(s.id)).includes('loose'), name);
  }
});

test('Gemini CLI: a conversation in a log that cannot be read now is not called deleted', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, async () => {
  const { sessionPresence } = await load('src/memory/import/local-agents.ts');
  const proj = join(dir, '.gemini', 'tmp', 'demo'), logs = join(proj, 'logs.json'); mkdirSync(join(proj, 'chats'), { recursive: true });
  const entry = (id, text) => ({ sessionId: id, messageId: 0, type: 'user', message: text, timestamp: '2027-01-02T10:00:00Z' });
  writeFileSync(join(proj, 'chats', 'session-1.json'), JSON.stringify({ sessionId: 'g-1', startTime: '2027-01-02T10:00:00Z', messages: [{ type: 'user', content: 'Gemini kept' }] }));
  writeFileSync(logs, JSON.stringify([entry('g-2', 'Gemini in the log')]));
  const id = (await listLocalSessions()).find((s) => s.title === 'Gemini in the log').id;
  const verdict = async () => { const p = await sessionPresence([id]); return p.found.has(id) ? 'found' : p.sources.has('gemini-cli') && !p.unsure.has(id) ? 'missing' : 'unknown'; };
  assert.equal(await verdict(), 'found');
  writeFileSync(logs, ''); assert.equal(await verdict(), 'unknown', 'empty just now');
  writeFileSync(logs, '{ broken'); assert.equal(await verdict(), 'unknown', 'not readable');
  writeFileSync(logs, JSON.stringify([entry('g-3', 'Another')])); assert.equal(await verdict(), 'missing');
  rmSync(logs); assert.equal(await verdict(), 'missing');
});
