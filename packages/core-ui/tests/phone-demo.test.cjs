'use strict';
// The phone's "Try the demo" (packages/mobile/demo): its made-up answers must keep fitting the page's own contracts.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const demoDir = path.join(__dirname, '../../mobile/demo');
const story = require(path.join(demoDir, 'story.cjs'));
const { createDemo, install } = require(path.join(demoDir, 'answers.cjs'));
const load = name => import(`../src/${name}`);

const faces = Object.fromEntries(fs.readdirSync(path.join(demoDir, 'faces')).map(name => [name, Object.fromEntries(fs.readdirSync(path.join(demoDir, 'faces', name)).map(f => [f.replace('.webp', ''), fs.readFileSync(path.join(demoDir, 'faces', name, f)).toString('base64')]))]));
const make = (lang = 'en') => createDemo(story, { lang, faces, wordMs: 0, thinkMs: 0 });
const get = (demo, p) => demo.answer('GET', p);
async function readAll(stream) { let out = ''; const d = new TextDecoder(); for await (const c of stream) out += d.decode(c, { stream: true }); return out; }

test('the story is complete in English and German', () => {
  const pairs = [];
  (function walk(x, at) {
    if (Array.isArray(x) && x.length === 2 && x.every(v => typeof v === 'string')) { pairs.push([at, x]); return; }
    if (x && typeof x === 'object' && !(x instanceof RegExp)) for (const [k, v] of Object.entries(x)) walk(v, `${at}.${k}`);
  })(story, 'story');
  assert.ok(pairs.length > 60);
  for (const [at, [en, de]] of pairs) assert.equal(!!en, !!de, at);
  for (const a of story.agents) assert.ok(faces[a.face], `${a.name} has a face`);
  for (const a of story.approvals) assert.ok(story.cards.some(c => c.id === a.card) && story.chats.some(c => c.id === a.chat), a.key);
});

test('agents and faces fit the page contracts', async () => {
  const demo = make();
  const { avatarResponse } = await load('agent-avatar-contract.js');
  for (const a of get(demo, '/api/agents').body.agents) {
    for (const part of ['', '/face']) {
      const p = `/api/agents/${a.id}/avatar${part}`;
      const r = get(demo, p);
      assert.equal(r.status, 200, p);
      const seen = avatarResponse(p, r.status, r.body);
      if (part === '') assert.equal(seen.current.kind, 'layers'); else assert.ok(seen.data.length > 100);
    }
  }
});

test('a message gets a streamed answer that stays in the chat', async () => {
  const demo = make('de');
  const chat = story.chats[0].id;
  const run = 'run-00000001';
  const sent = demo.answer('POST', `/api/chat/conversations/${chat}/runs`, { runId: run, message: 'Wer ist im Team?' });
  assert.equal(sent.status, 202);
  assert.equal(get(demo, `/api/chat/conversations/${chat}/messages`).body.activeRunId, run);
  const events = (await readAll(get(demo, `/api/chat/runs/${run}/events`).stream)).split('\n\n').filter(Boolean).map(b => JSON.parse(b.split('data: ')[1]));
  assert.deepEqual(events.map(e => e.seq), events.map((_, i) => i + 1));
  assert.equal(events.at(-1).status, 'complete');
  const { messages, activeRunId } = get(demo, `/api/chat/conversations/${chat}/messages`).body;
  assert.equal(activeRunId, null);
  assert.match(messages.at(-1).content, /Wir sind sechs/);
  // Reading again after the last event ends at once.
  assert.equal(await readAll(get(demo, `/api/chat/runs/${run}/events?after=${events.length}`).stream), '');
});

test('approve finishes the task, deny leaves it open, and a request is answered once', async () => {
  const demo = make();
  const [yes, no] = story.approvals;
  const detail = get(demo, `/api/approvals/${yes.id}`).body.approval;
  assert.match(detail.paramsHash, /^[a-f0-9]{64}$/);
  assert.equal(demo.answer('POST', `/api/approvals/${yes.id}/approve`, { paramsHash: 'f'.repeat(64) }).status, 409);
  assert.equal(demo.answer('POST', `/api/approvals/${yes.id}/approve`, { paramsHash: detail.paramsHash }).body.approval.status, 'executed');
  assert.equal(demo.answer('POST', `/api/approvals/${yes.id}/approve`, { paramsHash: detail.paramsHash }).status, 409);
  assert.equal(demo.answer('POST', `/api/approvals/${no.id}/deny`, {}).body.approval.status, 'denied');
  assert.equal(get(demo, '/api/approvals?status=pending&limit=100').body.approvals.length, 0);
  const cards = get(demo, '/api/boards/demo-board').body.cards;
  assert.equal(cards.find(c => c.id === yes.card).columnId, 'demo-col-done');
  assert.equal(cards.find(c => c.id === no.card).columnId, 'demo-col-review');
});

test('every agent has a character the page can move', async () => {
  const { avatarResponse } = await load('agent-avatar-contract.js');
  const { characterIndex } = await load('avatar-motion/catalog.ts');
  const demo = make();
  for (const a of story.agents) {
    const r = get(demo, `/api/agents/${a.id}/avatar`);
    const { current } = avatarResponse(`/api/agents/${a.id}/avatar`, r.status, r.body);
    assert.ok(characterIndex(current.info.motion) >= 0, `${a.name} moves`);
    assert.ok(['eyes_open', 'eyes_closed'].every(x => current.parts.includes(x)), `${a.name} blinks`);
    for (const part of current.parts) {
      const path = `/api/agents/${a.id}/avatar/picture?part=${part}&version=${current.id}`, x = get(demo, path);
      assert.ok(avatarResponse(path, x.status, x.body).data, `${a.name} ${part}`);
    }
  }
});

test('Continue on a task opens a chat with its agent', async () => {
  const { boardResponse } = await load('board-contract.js');
  const demo = make();
  const r = demo.answer('POST', '/api/chat/task-continue', { boardId: 'demo-board', cardId: 'demo-card-photos' });
  const { conversation } = boardResponse('/api/chat/task-continue', r.status, r.body);
  assert.equal(get(demo, `/api/chat/conversations/${conversation.id}/messages`).body.conversation.agentId, 'leo');
  assert.equal(get(demo, '/api/boards/demo-board/cards/demo-card-photos/chat').body.conversation.id, conversation.id);
});

test('the terminal is a made-up shell', async () => {
  const { terminalResponse, TerminalEventParser } = await load('terminal-contract.js');
  const demo = make();
  const made = demo.answer('POST', '/api/terminal/sessions', { cols: 60, rows: 20 });
  const { id } = terminalResponse('/api/terminal/sessions', made.status, made.body);
  const base = `/api/terminal/sessions/${id}`;
  for (const data of ['lx', '\x7fs\r', 'cat ../../etc/passwd\r', 'rm -rf /\r', 'exit\r']) assert.equal(demo.answer('POST', `${base}/input`, { data }).status, 200);
  const parser = new TerminalEventParser();
  const frames = parser.consume(await readAll(get(demo, `${base}/stream`).stream));
  assert.equal(frames.at(-1).type, 'exit');
  const text = frames.map(f => f.data ?? '').join('');
  assert.match(text, /README\.md {2}index\.html/);
  assert.match(text, /No such file/);
  assert.match(text, /Not in the demo/);
});

test('the page has no network in the demo', async () => {
  const asked = [];
  const win = { location: { href: 'http://127.0.0.1:41554/' }, fetch: async u => { asked.push(String(u)); return new Response('ok'); } };
  install(win, make());
  await assert.rejects(win.fetch('https://example.com/x'), /no network/);
  assert.equal((await win.fetch('/api/unknown')).status, 404);
  assert.equal((await (await win.fetch('/api/auth/me')).json()).user.role, 'owner');
  assert.deepEqual(asked, []);
  await win.fetch('/assets/a.js');
  assert.deepEqual(asked, ['/assets/a.js']);
});
