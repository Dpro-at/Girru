// MEET-TASKS-01: problems and decisions in a meeting summary become proposed tasks with a department,
// approved one at a time (a card on the department's board) or dismissed, never proposed twice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomBytes, randomUUID } from 'node:crypto';

const base = process.cwd(), dir = mkdtempSync(join(tmpdir(), 'girru-meeting-tasks-')), load = f => import(pathToFileURL(join(base, f)).href);
const warm = join(dir, 'warm.ts'); writeFileSync(warm, 'export const ready: boolean = true;'); await import(pathToFileURL(warm).href);
mkdirSync(join(dir, '.data')); process.chdir(dir);
process.env.HOME = dir; process.env.USERPROFILE = dir; process.env.DATABASE_PATH = join(dir, '.data', 'db.sqlite');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex');

const { getDatabase, closeDatabase } = await load('src/db/database.ts'), db = getDatabase(); await db.initialize();
for (const [id, role] of [['owner-a', 'owner'], ['owner-b', 'owner'], ['member', 'user']]) db.prepare('INSERT INTO users(id,email,username,password_hash,role,status) VALUES(?,?,?,?,?,?)').run(id, id + '@example.test', id, 'test', role, 'active');
db.prepare('DELETE FROM agents_config').run();
const agent = db.prepare('INSERT INTO agents_config(id,name,department,role) VALUES(?,?,?,?)');
agent.run('fin-lead', 'Farah', 'finance', 'manager'); agent.run('fin-2', 'Omar', 'finance', 'specialist'); agent.run('ops-lead', 'Sara', 'operations', 'manager');

const M = await load('src/services/meetings.ts'), { default: Fastify } = await import('fastify'), { meetingRoutes } = await load('src/api/routes/meetings.ts');
const { generateToken } = await load('src/auth/jwt.ts'), { addUserMessage, addAssistantMessage } = await load('src/repositories/chat-conversations.ts'), { createBoard } = await load('src/services/task-board.ts');

// The stubbed model: the summary turn answers with whatever the test puts in `reply`.
let reply = '', prompts = [];
const fake = async x => { prompts.push(x.message); await addUserMessage(x.c.id, x.displayMessage ?? x.message, x.runId); await addAssistantMessage(x.c.id, { runId: x.runId, content: x.message.includes('Return only JSON') ? reply : 'Reply from ' + x.agentId, parts: [], status: 'complete', durationMs: 1, agentId: x.agentId }); return { code: 202, body: { runId: x.runId } }; };
const app = Fastify(); await app.register(meetingRoutes, { startTurn: fake }); await app.ready();
const call = (method, url, body, who = 'owner-a') => app.inject({ method, url, payload: body, headers: who ? { authorization: 'Bearer ' + generateToken(who, 1) } : {} });
const summarize = async (m, value) => { reply = typeof value === 'string' ? value : JSON.stringify(value); await M.meetingLock(m.id, () => M.nextMeetingTurn('owner-a', m.id, { requestId: randomUUID(), kind: 'summary' }, fake)); return M.getMeeting('owner-a', m.id); };
const newMeeting = title => M.createMeeting('owner-a', { requestId: randomUUID(), title, objective: 'Plan the quarter', selection: { mode: 'departments', departments: ['finance', 'operations'], agentIds: [], headsOnly: false } });
const cards = () => db.prepare('SELECT COUNT(*) n FROM board_cards').get().n;

test.after(async () => { await app.close(); await (await load('src/services/discovery-fs.ts')).discoveryFs.close(); closeDatabase(); process.chdir(base); rmSync(dir, { recursive: true, force: true, maxRetries: 10 }); });

test('a summary reply is read as plain, fenced or wrapped JSON', () => {
  const value = { summary: 'Short', decisions: [{ title: 'Fix the invoice export' }] };
  assert.equal(M.parseMeetingSummary(JSON.stringify(value)).items.length, 1);
  assert.equal(M.parseMeetingSummary('```json\n' + JSON.stringify(value) + '\n```').summary, 'Short');
  assert.equal(M.parseMeetingSummary('Here is the summary:\n' + JSON.stringify(value) + '\nDone.').items[0].title, 'Fix the invoice export');
  assert.equal(M.parseMeetingSummary('We talked about invoices.'), null);
  assert.equal(M.parseMeetingSummary(JSON.stringify({ summary: 'No list' })), null);
});

test('problems and decisions become proposed tasks with a real department as soon as the summary is made', async () => {
  const m = await newMeeting('Quarter plan');
  const before = cards();
  const after = await summarize(m, 'Summary below.\n' + JSON.stringify({ summary: 'Invoices fail and we chose a new bank.', decisions: [
    { title: 'Fix the failing invoice export', description: 'Problem raised: invoices fail every Monday.', kind: 'problem', department: 'Finance' },
    { title: 'Fix the failing invoice export!', description: 'Same item twice.', department: 'finance' },
    { title: 'Move payroll to the new bank', description: 'Decision: the new bank was chosen.', kind: 'decision', assigneeName: 'Sara', department: null },
    { title: 'Plan the Mars office', description: 'Unknown department.', department: 'Space' },
    { title: '   ', description: 'No title' },
  ] }));
  // The prompt asks for problems as well as decisions and lists the workspace's real departments.
  const prompt = prompts.at(-1);
  assert.match(prompt, /every problem, risk or open issue/);
  assert.match(prompt, /exactly one of: finance, operations/);
  // No review step needed: the proposals are there while the meeting is still live.
  assert.equal(after.state, 'active');
  assert.equal(after.summary, 'Invoices fail and we chose a new bank.');
  assert.deepEqual(after.decisions.map(d => [d.title, d.department]), [
    ['Fix the failing invoice export', 'finance'],
    ['Move payroll to the new bank', 'operations'],
    ['Plan the Mars office', null],
  ]);
  assert.equal(after.decisions[0].description, 'Problem raised: invoices fail every Monday.');
  assert.equal(after.decisions[1].agentId, 'ops-lead');
  assert.ok(after.decisions.every(d => d.enabled && !d.cardId));
  assert.equal(cards(), before, 'proposing never creates a task');
  // Reading the meeting again does not propose anything twice.
  assert.equal((await M.getMeeting('owner-a', m.id)).decisions.length, 3);
});

test('approve puts one proposal on its department board in one click; dismiss hides it; neither comes back', async () => {
  const finance = await createBoard('owner-a', { name: 'Finance board', departments: ['finance'] });
  const company = await createBoard('owner-a', { name: 'Company board' });
  let m = await newMeeting('Bank change');
  m = await summarize(m, { summary: 'First pass', decisions: [
    { title: 'Fix the failing invoice export', description: 'Invoices fail.', department: 'finance' },
    { title: 'Write the bank memo', description: 'Decision needs a memo.', department: null },
    { title: 'Order new laptops', description: 'Speculation.', department: 'operations' },
  ] });
  const [invoice, memo, laptops] = m.decisions;
  const before = cards();

  let r = await call('POST', `/api/meetings/${m.id}/decisions/${invoice.id}/approve`, {});
  assert.equal(r.statusCode, 200, r.body);
  const approved = r.json().meeting.decisions.find(d => d.id === invoice.id);
  assert.equal(approved.boardId, finance.id);
  const card = db.prepare('SELECT board_id, title, description, conversation_id FROM board_cards WHERE id = ?').get(approved.cardId);
  assert.deepEqual({ ...card }, { board_id: finance.id, title: 'Fix the failing invoice export', description: 'Invoices fail.', conversation_id: m.conversationId });
  assert.deepEqual(db.prepare('SELECT department FROM board_card_departments WHERE card_id = ?').all(approved.cardId).map(x => x.department), ['finance']);
  // Approving again (a double click, a retry) changes nothing.
  assert.equal((await call('POST', `/api/meetings/${m.id}/decisions/${invoice.id}/approve`)).statusCode, 200);
  assert.equal(cards(), before + 1);

  // No department: the company board.
  r = await call('POST', `/api/meetings/${m.id}/decisions/${memo.id}/approve`, {});
  assert.equal(r.json().meeting.decisions.find(d => d.id === memo.id).boardId, company.id);

  r = await call('POST', `/api/meetings/${m.id}/decisions/${laptops.id}/dismiss`, {});
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(r.json().meeting.decisions.some(d => d.id === laptops.id), false, 'dismissed proposals are hidden');
  assert.equal((await call('POST', `/api/meetings/${m.id}/decisions/${laptops.id}/approve`, {})).statusCode, 409);
  assert.equal((await call('POST', `/api/meetings/${m.id}/decisions/${invoice.id}/dismiss`, {})).statusCode, 409);
  assert.equal(cards(), before + 2);

  // A later summary repeats the approved and dismissed items and adds one: only the new one is proposed.
  m = await M.changeMeetingState('owner-a', m.id, { state: 'active', expectedVersion: (await M.getMeeting('owner-a', m.id)).version });
  m = await summarize(m, { summary: 'Second pass', decisions: [
    { title: 'fix the failing invoice export', department: 'finance' },
    { title: 'Order new laptops', department: 'operations' },
    { title: 'Check the payroll file', description: 'New problem.', department: 'finance' },
  ] });
  assert.deepEqual(m.decisions.map(d => [d.title, !!d.cardId]), [['Fix the failing invoice export', true], ['Write the bank memo', true], ['Check the payroll file', false]]);

  // Finishing the meeting does not create the approved ones a second time.
  m = await M.meetingLock(m.id, () => M.proposeMeetingReview('owner-a', m.id));
  assert.equal(m.state, 'review');
  const open = m.decisions.find(d => !d.cardId);
  m = await M.saveMeetingDecisions('owner-a', m.id, { expectedVersion: m.version, summary: m.summary, decisions: m.decisions.map(({ boardId, cardId, ...d }) => ({ ...d, agentId: d.id === open.id ? 'fin-2' : d.agentId })) });
  assert.equal(m.decisions.filter(d => d.cardId).length, 2, 'a saved draft keeps approved tasks');
  r = await call('POST', `/api/meetings/${m.id}/approve`, { expectedVersion: m.version, boardId: company.id });
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(cards(), before + 3);
});

test('only the owner of the meeting can approve or dismiss, and bad ids are refused', async () => {
  const m = await summarize(await newMeeting('Guarded'), { summary: 'S', decisions: [{ title: 'Guarded task', department: 'finance' }] });
  const d = m.decisions[0];
  assert.equal((await call('POST', `/api/meetings/${m.id}/decisions/${d.id}/approve`, {}, null)).statusCode, 401);
  assert.equal((await call('POST', `/api/meetings/${m.id}/decisions/${d.id}/approve`, {}, 'member')).statusCode, 403);
  assert.equal((await call('POST', `/api/meetings/${m.id}/decisions/${d.id}/dismiss`, {}, 'owner-b')).statusCode, 404);
  assert.equal((await call('POST', `/api/meetings/${m.id}/decisions/missing/approve`, {})).statusCode, 404);
  assert.equal((await call('POST', `/api/meetings/${m.id}/decisions/${d.id}/approve`, { boardId: '../x' })).statusCode, 400);
  assert.equal((await call('POST', `/api/meetings/${m.id}/decisions/${d.id}/dismiss`, { extra: 1 })).statusCode, 400);
  assert.equal((await M.getMeeting('owner-a', m.id)).decisions[0].cardId, null);
});

test('an unreadable summary proposes nothing and keeps earlier proposals', async () => {
  let m = await summarize(await newMeeting('Prose'), { summary: 'S', decisions: [{ title: 'Keep me', department: 'operations' }] });
  m = await summarize(m, 'We mostly agreed on things.');
  assert.deepEqual(m.decisions.map(d => d.title), ['Keep me']);
  await assert.rejects(M.meetingLock(m.id, () => M.proposeMeetingReview('owner-a', m.id)), { status: 400 });
});
