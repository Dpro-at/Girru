// NOTIFY-01: one notification system — card shape rules, group updates, answers routed to
// the sender, the live feed (long poll), muted sources, agent limits and the settings.
// Run: node --import tsx --test test/notification-cards.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const backendDir = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'ap-notification-cards-'));
mkdirSync(join(dir, '.data'), { recursive: true });
process.chdir(dir);
process.env.HOME = dir;
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
delete process.env.AGENT_PLAYER_DB;

const quiet = { log: console.log, warn: console.warn };
console.log = () => {};
const { getDatabase, closeDatabase } = await import(join(backendDir, 'src/db/database.ts'));
const db = getDatabase();
await db.initialize();
const svc = await import(join(backendDir, 'src/services/notification-service.ts'));
db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status) VALUES ('c-user', 'c@example.test', 'c', 'x', 'owner', 'active')`).run();

test.after(() => {
  Object.assign(console, quiet);
  closeDatabase();
  process.chdir(backendDir);
  rmSync(dir, { recursive: true, force: true });
});

const U = 'c-user';
const code = (fn) => { try { fn(); } catch (e) { return e.code; } return 'ok'; };

test('card shape rules', () => {
  const t = 'A title';
  assert.equal(code(() => svc.cleanNotice({ title: t, kind: 'nope' }, 'system')), 'notify_kind');
  assert.equal(code(() => svc.cleanNotice({ title: '' }, 'system')), 'notify_title');
  assert.equal(code(() => svc.cleanNotice({ title: 'x'.repeat(121) }, 'system')), 'notify_title');
  assert.equal(code(() => svc.cleanNotice({ title: t, priority: 'security' }, 'agent')), 'notify_security_only_girru');
  assert.equal(code(() => svc.cleanNotice({ title: t, priority: 'security' }, 'app')), 'notify_security_only_girru');
  assert.equal(code(() => svc.cleanNotice({ title: t, kind: 'needs-you', payload: { actions: [{ id: 'a', label: 'A' }] } }, 'agent')), 'notify_kind_not_for_agents');
  assert.equal(code(() => svc.cleanNotice({ title: t, kind: 'needs-you' }, 'system')), 'notify_actions');
  assert.equal(code(() => svc.cleanNotice({ title: t, payload: { actions: [1, 2, 3, 4].map(i => ({ id: 'a' + i, label: 'A' })) } }, 'system')), 'notify_actions');
  assert.equal(code(() => svc.cleanNotice({ title: t, payload: { actions: [{ id: 'a', label: 'A', style: 'primary' }, { id: 'b', label: 'B', style: 'primary' }] } }, 'system')), 'notify_one_primary');
  assert.equal(code(() => svc.cleanNotice({ title: t, kind: 'question' }, 'agent')), 'notify_question');
  assert.equal(code(() => svc.cleanNotice({ title: t, kind: 'question', payload: { question: { choices: Array.from({ length: 7 }, (_, i) => ({ id: 'c' + i, label: 'C' })) } } }, 'agent')), 'notify_question');
  assert.equal(code(() => svc.cleanNotice({ title: t, kind: 'progress', payload: { progress: { value: 2 } } }, 'agent')), 'notify_progress');
  assert.equal(code(() => svc.cleanNotice({ title: t, kind: 'rich' }, 'agent')), 'notify_display');
  assert.equal(code(() => svc.cleanNotice({ title: t, kind: 'rich', payload: { display: { root: 'r', big: 'x'.repeat(40000) } } }, 'agent')), 'notify_display');
  assert.equal(code(() => svc.cleanNotice({ title: t, kind: 'pointer', payload: { pointTo: 'anywhere 10,20' } }, 'system')), 'notify_point_to');
  assert.equal(code(() => svc.cleanNotice({ title: t, payload: { script: 'x' } }, 'system')), 'notify_payload');
  assert.equal(code(() => svc.cleanNotice({ title: t, payload: { open: { place: '../x' } } }, 'system')), 'notify_open');
  const ok = svc.cleanNotice({ title: t, kind: 'question', payload: { question: { choices: [{ id: 'teal', label: 'Teal' }], text: { placeholder: 'Or type' } }, open: { place: 'chat', id: 'c1' } } }, 'agent');
  assert.deepEqual(ok.payload.question, { choices: [{ id: 'teal', label: 'Teal' }], text: { max: 500, placeholder: 'Or type' } });
  assert.equal(svc.cleanNotice({ title: t, kind: 'pointer', payload: { pointTo: 'footer:computers' } }, 'system').payload.pointTo, 'footer:computers');
});

test('a card shows in the feed; same groupKey updates the open card; withdraw closes it', async () => {
  const start = (await svc.noticeFeed(U, 0)).cursor;
  const a = await svc.createNotice({ userId: U, title: 'MacBook Air wants to join your account', source: 'system:computers', kind: 'needs-you', priority: 'security', groupKey: 'join-dev1', payload: { actions: [{ id: 'allow', label: 'Allow', style: 'primary' }, { id: 'deny', label: 'Don’t allow' }] } }, 'owner-ui');
  assert.equal(a.state, 'open');
  assert.equal(a.priority, 'security');
  const again = await svc.createNotice({ userId: U, title: 'MacBook Air wants to join your account', body: 'changed', source: 'system:computers', kind: 'needs-you', priority: 'security', groupKey: 'join-dev1', payload: { actions: [{ id: 'allow', label: 'Allow', style: 'primary' }] } }, 'owner-ui');
  assert.equal(again.id, a.id, 'one open card per group');
  assert.equal(again.body, 'changed');
  const feed = await svc.noticeFeed(U, start);
  assert.deepEqual(feed.notices.map(n => n.id), [a.id]);
  assert.ok(feed.cursor > start);
  assert.equal(await svc.withdrawNoticeGroup(U, 'system:computers', 'join-dev1'), true);
  const after = await svc.noticeFeed(U, feed.cursor);
  assert.equal(after.notices[0].state, 'withdrawn');
  const fresh = await svc.createNotice({ userId: U, title: 'Again', source: 'system:computers', groupKey: 'join-dev1' }, 'owner-ui');
  assert.notEqual(fresh.id, a.id, 'a withdrawn card is not reused');
});

test('the long poll wakes on a new card', async () => {
  const { cursor } = await svc.noticeFeed(U, 0);
  const t0 = Date.now();
  const waiting = svc.noticeFeed(U, cursor, 5000);
  setTimeout(() => { void svc.notify({ userId: U, title: 'Weekly server check finished' }); }, 50);
  const out = await waiting;
  assert.ok(Date.now() - t0 < 3000, 'woke before the wait ended');
  assert.equal(out.notices.at(-1).title, 'Weekly server check finished');
  const empty = await svc.noticeFeed(U, out.cursor, 100);
  assert.equal(empty.notices.length, 0);
});

test('answers: checked against the card, kept, handed to the sender once', async () => {
  const got = [];
  const off = svc.onNotificationAnswer('agent:', (n, a) => { got.push([n.id, a.choiceId ?? a.text]); });
  const q = await svc.createNotice({ userId: U, title: 'Mira asks: which logo?', source: 'agent:mira', kind: 'question', payload: { question: { choices: [{ id: 'teal', label: 'Teal' }, { id: 'white', label: 'White' }], text: {} } } }, 'agent');
  await assert.rejects(svc.answerNotice(U, q.id, { choiceId: 'black' }, 'owner'), e => e.code === 'notify_answer');
  await assert.rejects(svc.answerNotice(U, q.id, { choiceId: 'teal', text: 'x' }, 'owner'), e => e.code === 'notify_answer');
  const done = await svc.answerNotice(U, q.id, { choiceId: 'teal' }, 'owner');
  assert.equal(done.state, 'answered');
  assert.equal(done.answer.choiceId, 'teal');
  assert.equal(done.isRead, true);
  await assert.rejects(svc.answerNotice(U, q.id, { choiceId: 'white' }, 'owner'), e => e.code === 'notify_not_open');
  await assert.rejects(svc.answerNotice(U, 'missing', { choiceId: 'white' }, 'owner'), e => e.code === 'notify_not_found');
  assert.deepEqual(got, [[q.id, 'teal']]);
  off();
});

test('sender-only changes: progress and withdraw; the person only reads', async () => {
  const p = await svc.createNotice({ userId: U, title: 'Downloading', source: 'agent:max', kind: 'progress', payload: { progress: { value: 0.1 } } }, 'agent');
  await assert.rejects(svc.updateNotice(U, p.id, { progress: { value: 0.5 } }, 'agent:mira'), e => e.code === 'notify_not_yours');
  const moved = await svc.updateNotice(U, p.id, { progress: { value: 0.62, label: '62 %' } }, 'agent:max');
  assert.deepEqual(moved.payload.progress, { value: 0.62, label: '62 %' });
  const read = await svc.updateNotice(U, p.id, { read: true }, null);
  assert.equal(read.isRead, true);
  const gone = await svc.updateNotice(U, p.id, { withdraw: true }, 'agent:max');
  assert.equal(gone.state, 'withdrawn');
});

test('agents: 10 a minute, 3 open questions', async () => {
  const q = { kind: 'question', payload: { question: { text: {} } } };
  for (let i = 0; i < 3; i++) await svc.createNotice({ userId: U, title: 'Q' + i, source: 'agent:busy', ...q }, 'agent');
  await assert.rejects(svc.createNotice({ userId: U, title: 'Q4', source: 'agent:busy', ...q }, 'agent'), e => e.code === 'notify_too_many_questions');
  for (let i = 0; i < 7; i++) await svc.createNotice({ userId: U, title: "I" + i, source: 'agent:busy' }, 'agent');
  await assert.rejects(svc.createNotice({ userId: U, title: 'too many', source: 'agent:busy' }, 'agent'), e => e.code === 'notify_rate_limited');
  await assert.rejects(svc.createNotice({ userId: U, title: 'x', source: 'bad source!' }, 'app'), e => e.code === 'notify_source');
});

test('settings: position, do not disturb until, muted sources (security never muted), Touch ID step', async () => {
  let s = await svc.getNotificationSettings(U);
  assert.equal(s.cardPosition, 'top-right');
  assert.equal(s.touchIdJoin, true);
  assert.deepEqual(s.mutedSources, []);
  s = await svc.saveNotificationSettings(U, { cardPosition: 'bottom-center', mutedSources: ['agent:loud'], touchIdJoin: false, dndUntil: new Date(Date.now() + 3600_000).toISOString() });
  assert.equal(s.cardPosition, 'bottom-center');
  assert.equal(s.touchIdJoin, false);
  assert.equal(svc.dndNow(s), true);
  s = await svc.saveNotificationSettings(U, { cardPosition: 'middle', dndUntil: null });
  assert.equal(s.cardPosition, 'bottom-center', 'unknown place ignored');
  assert.equal(svc.dndNow(s), false);
  const muted = await svc.createNotice({ userId: U, title: 'muted', source: 'agent:loud' }, 'agent');
  assert.equal(muted.isRead, true, 'muted: waits in the center without a card');
  const sec = await svc.createNotice({ userId: U, title: 'security', source: 'system:computers', priority: 'security', kind: 'info' }, 'owner-ui');
  assert.equal(sec.isRead, false);
  await svc.saveNotificationSettings(U, { mutedSources: ['system:computers'] });
  const sec2 = await svc.createNotice({ userId: U, title: 'security 2', source: 'system:computers', priority: 'security' }, 'owner-ui');
  assert.equal(sec2.isRead, false, 'security cards are never muted');
});

test('expired cards read as expired; older plain notify() rows read as info cards', async () => {
  const e = await svc.createNotice({ userId: U, title: 'old', source: 'system', payload: { expiresAt: new Date(Date.now() - 1000).toISOString() } }, 'system');
  assert.equal(e.state, 'expired');
  const plain = await svc.notify({ userId: U, title: 'Run finished' });
  const row = db.prepare('SELECT * FROM notifications WHERE id = ?').get(plain.id);
  const pub = svc.toPublicNotice(row);
  assert.equal(pub.kind, 'info');
  assert.equal(pub.state, 'open');
  assert.ok(pub.changedAt > 0, 'plain notify() is stamped for the feed');
});
