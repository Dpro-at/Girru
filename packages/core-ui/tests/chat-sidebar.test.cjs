// CHAT-BUILD-01 stage 2 (CH1, CH9): the chat sidebar.
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const React = require('../node_modules/react');
const { renderToStaticMarkup } = require('../node_modules/react-dom/server');
const { sections, ConversationList } = require('../src/ConversationList.tsx');
const { readPrefs, moveSection, shortTime, DEFAULT_PREFS } = require('../src/chat-sidebar-prefs.ts');
const { conversationResponse, allowedConversation } = require('../src/conversation-contract.js');
const { PublicShell } = require('../src/PublicShell.tsx');

const P = 'p0000000-0000-4000-8000-000000000001';
const chat = (id, o = {}) => ({ id: `c000000${id}-0000-4000-8000-000000000000`, title: `Chat ${id}`, agentId: null, projectId: null, pinned: false, preview: '', createdAt: '', updatedAt: '2026-10-27 09:00:00', ...o });

test('sections: pinned, projects, other chats, archived; child chats under their chat; Running now repeats working chats', () => {
  const parent = chat(1, { projectId: P });
  const list = [parent, chat(2, { parentId: parent.id, running: true }), chat(3, { pinned: true }), chat(4), chat(5, { archived: true }), chat(6, { projectId: 'gone-project-id' })];
  const v = sections(list, [P]);
  assert.deepEqual(v.pinned.map(c => c.title), ['Chat 3']);
  assert.deepEqual(v.projects.get(P).map(c => c.title), ['Chat 1']);
  assert.deepEqual(v.children.get(parent.id).map(c => c.title), ['Chat 2']);
  assert.deepEqual(v.other.map(c => c.title), ['Chat 4', 'Chat 6'], 'a chat of a deleted project is an ordinary chat');
  assert.deepEqual(v.archived.map(c => c.title), ['Chat 5']);
  assert.deepEqual(v.running.map(c => c.title), ['Chat 2']);
  assert.deepEqual(v.scheduled, []);
  assert.deepEqual(sections(list, [P], 'chat 4').other.map(c => c.title), ['Chat 4']);
});

test('sidebar choices: unknown ids dropped, new sections added, Running now and Archived hidden by default (shown via Edit); moving a section', () => {
  assert.deepEqual(DEFAULT_PREFS.hidden, ['running', 'archived']);
  const p = readPrefs(JSON.stringify({ order: ['other', 'nope', 'pinned', 'other'], hidden: ['running', 'x'], folded: ['a', 5] }));
  assert.deepEqual(p.order, ['other', 'meetings', 'pinned', 'scheduled', 'running', 'projects', 'archived']);
  assert.deepEqual(p.hidden, ['running']);
  assert.deepEqual(p.folded, ['a']);
  assert.deepEqual(readPrefs('not json'), DEFAULT_PREFS);
  assert.deepEqual(readPrefs({ order: ['pinned'] }).hidden, ['running', 'archived'], 'no saved hidden list: the usual one');
  assert.deepEqual(moveSection(['a', 'b', 'c'], 'b', -1), ['b', 'a', 'c']);
  assert.deepEqual(moveSection(['a', 'b'], 'a', -1), ['a', 'b']);
  const now = new Date('2026-10-27T12:00:00Z');
  assert.equal(shortTime('2026-10-27 11:59:30', now), 'now');
  assert.equal(shortTime('2026-10-27 11:00:00', now), '1h');
  assert.match(shortTime('2026-10-01 11:00:00', now), /Oct 1/);
});

test('the list contract carries archived, opened-from, working and waiting; archive is a PUT field', () => {
  const id = chat(1).id;
  const body = { conversations: [{ ...chat(1), archived: true, parentId: chat(2).id, running: true, waiting: 3 }, { ...chat(3), running: 'yes', waiting: -1, parentId: '../x' }] };
  const out = conversationResponse('/api/chat/conversations', 200, body).conversations;
  assert.deepEqual([out[0].archived, out[0].parentId, out[0].running, out[0].waiting], [true, chat(2).id, true, 3]);
  assert.deepEqual([out[1].archived, out[1].parentId, out[1].running, out[1].waiting], [undefined, undefined, undefined, undefined]);
  assert.equal(allowedConversation('PUT', `/api/chat/conversations/${id}`, { archived: true }), true);
  assert.equal(allowedConversation('PUT', `/api/chat/conversations/${id}`, { archived: 'yes' }), false);
});

test('rows are plain names with status only when there is something', () => {
  const list = [chat(1, { waiting: 2 }), chat(2, { running: true }), chat(3)];
  const state = { access: 'ready', listPhase: 'ready', conversations: list, projects: [], activeId: null, runId: null, sidebar: DEFAULT_PREFS };
  const controller = { subscribe: () => () => {}, getSnapshot: () => state, load() {}, open() {}, loadSidebar() {}, saveSidebar() {} };
  const html = renderToStaticMarkup(React.createElement(ConversationList, { controller, onOpen: () => {}, onNewChat: () => {} }));
  assert.match(html, /title="Search \(⌘F\)"/);
  assert.match(html, /title="New chat \(⌘N\)"/);
  assert.match(html, />Recents</);
  assert.equal((html.match(/class="chat-row-waits"/g) || []).length, 1);
  assert.match(html, /aria-label="2 waiting for you">2</);
  assert.equal((html.match(/class="chat-row-working"/g) || []).length, 1, 'in Other chats (Running now is shown via Edit)');
  assert.doesNotMatch(html, /session-kind|<select/, 'no separate session selector or project select');
});

test('the delete question grows with its text, so Delete and Keep never sit on the next chat', () => {
  const css = fs.readFileSync(path.join(__dirname, '../src/styles.css'), 'utf8');
  const row = css.indexOf('.app-shell .chat-sidebar .chat-row { block-size:32px;');
  const question = css.indexOf('.app-shell .chat-sidebar .chat-row.confirm { block-size:auto;');
  assert.ok(row > 0, 'chat rows have a fixed height');
  assert.ok(question > row, 'the question comes after that rule and frees the height');
});

test('signed out: one window, the card is all there is (SIGNIN-01)', () => {
  const html = renderToStaticMarkup(React.createElement(PublicShell, {}, React.createElement('i')));
  assert.equal((html.match(/<button/g) || []).length, 0, 'the shell adds no button of its own');
  assert.match(html, /aria-label="Sign in to Girru"/);
  assert.doesNotMatch(html, /class="sidebar"|Welcome to Girru/);
});

test('the sidebar layout is saved per person through the backend, never in browser storage', () => {
  const { allowedConversation: allow, conversationResponse: res, SIDEBAR_PATH } = require('../src/conversation-contract.js');
  assert.equal(SIDEBAR_PATH, '/api/chat/sidebar');
  assert.equal(allow('GET', SIDEBAR_PATH, undefined), true);
  assert.equal(allow('PUT', SIDEBAR_PATH, { order: ['pinned', 'other'], hidden: [], folded: ['p-1'] }), true);
  for (const bad of [{}, { order: ['nope'] }, { hidden: ['pinned', 'pinned'] }, { folded: ['../x'] }, { theme: 'dark' }]) assert.equal(allow('PUT', SIDEBAR_PATH, bad), false, JSON.stringify(bad));
  assert.deepEqual(res(SIDEBAR_PATH, 200, { sidebar: { order: 'x', hidden: ['pinned'], folded: [] } }).sidebar.order, ['scheduled', 'running', 'pinned', 'projects', 'other', 'meetings', 'archived']);
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '../src/chat-sidebar-prefs.ts'), 'utf8');
  assert.doesNotMatch(src, /localStorage|sessionStorage/);
});

test('normal, scheduled and meeting chats share sidebar rows with explicit type markers',()=>{const list=[chat(1),chat(2,{schedule:{next:'Tomorrow',paused:false}}),chat(3,{meeting:{id:'meeting-3',state:'active'}})],state={access:'ready',listPhase:'ready',conversations:list,projects:[],activeId:null,runId:null,sidebar:DEFAULT_PREFS};const controller={subscribe:()=>()=>{},getSnapshot:()=>state,loadSidebar(){},saveSidebar(){}};const html=renderToStaticMarkup(React.createElement(ConversationList,{controller,onOpen(){}}));assert.match(html,/class="chat-row-type" aria-label="Chat"/);assert.match(html,/class="chat-row-type" aria-label="Scheduled chat"/);assert.doesNotMatch(html,/class="chat-row-type" aria-label="Meeting"/,'CHAT-MODES-01: meetings are not mixed into Recents');assert.doesNotMatch(html,/<span>Meetings<\/span>/,'Meetings is in the title bar switch, not the sidebar');const wire=conversationResponse('/api/chat/conversations',200,{conversations:[{...list[2],meeting:{id:'meeting-3',state:'active',private:'secret'}}]}).conversations[0];assert.deepEqual(wire.meeting,{id:'meeting-3',state:'active'});assert.doesNotMatch(JSON.stringify(wire),/secret/);assert.equal(conversationResponse('/api/chat/conversations',200,{conversations:[{...list[2],meeting:{id:'../bad',state:'active'}}]}).conversations[0].meeting,undefined);});

test('meetings have their own section by their names, never under a project or Other chats', () => {
  const meeting = { id: 'm1', state: 'active' };
  const v = sections([chat(1, { title: 'Q1 hiring plan', meeting }), chat(2, { projectId: P, title: 'Design review', meeting }), chat(3), chat(4, { projectId: P })], [P]);
  assert.deepEqual(v.meetings.map(c => c.title), ['Q1 hiring plan', 'Design review']);
  assert.deepEqual(v.other.map(c => c.title), ['Chat 3']);
  assert.deepEqual(v.projects.get(P).map(c => c.title), ['Chat 4']);
});

test('CHAT-MODES-01: a project chat shows the Projects place; any other chat shows Recents, with Scheduled as a place', () => {
  const proj = { id: P, name: 'Girru', folder: '/fiction/girru' };
  const list = [chat(1, { projectId: P, title: 'Fix the footer' }), chat(2, { title: 'Hello' }), chat(3, { title: 'Weekly sync', meeting: { id: 'm1', state: 'active' } })];
  const render = activeId => { const state = { access: 'ready', listPhase: 'ready', conversations: list, projects: [proj], activeId, runId: null, sidebar: DEFAULT_PREFS, projectFilter: '' };
    const controller = { subscribe: () => () => {}, getSnapshot: () => state, loadSidebar() {}, saveSidebar() {} };
    return renderToStaticMarkup(React.createElement(ConversationList, { controller, onOpen() {} })); };
  const projects = render(list[0].id);
  assert.doesNotMatch(projects, /chat-mode-switch/, 'no second Chat / Code switch in the sidebar');
  assert.doesNotMatch(projects, /title="Projects"/, 'Projects is the title bar Code switch, not a sidebar place');
  assert.match(projects, /class="chat-project-row"[^>]*title="Girru · \/fiction\/girru"/);
  assert.doesNotMatch(projects, />Hello</); assert.doesNotMatch(projects, />Weekly sync</);
  const recents = render(list[1].id);
  assert.match(recents, />Recents</); assert.match(recents, />Hello</);
  assert.doesNotMatch(recents, /<span>Meetings<\/span>/, 'Meetings is in the title bar switch'); assert.match(recents, /<span>Scheduled<\/span>/);
  assert.doesNotMatch(recents, /class="chat-project-row"/); assert.doesNotMatch(recents, />Weekly sync</);
});

test('CH18: project counts stay scoped and the left project list contains only chats', async t => {
  const { projectCounts } = require('../src/project-links.ts');
  const projects = [{ id: P, slug: 'helios' }, { id: 'p-two', slug: 'two' }];
  const rules = [{ status: 'active', projectId: null }, { status: 'active', projectId: P }, { status: 'suggested', projectId: P }, { status: 'active', projectId: P, paused: true }, { status: 'active', projectId: 'p-two' }];
  const c = projectCounts(projects, { projects: [{ slug: P, memories: 42 }, { slug: 'two', memories: 3 }] }, rules);
  assert.deepEqual(c.get(P), { memories: 42, rules: 2 }, 'everywhere + this project, active and not paused');
  assert.deepEqual(c.get('p-two'), { memories: 3, rules: 2 }, 'a project kept by slug (P3 off) still finds its memories');
  assert.deepEqual(projectCounts(projects, null, null).get(P), { memories: null, rules: null }, 'unknown counts stay empty');

  const { JSDOM } = require('../../backend/node_modules/jsdom');
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
  const saved = { window: globalThis.window, document: globalThis.document, HTMLElement: globalThis.HTMLElement, navigator: Object.getOwnPropertyDescriptor(globalThis, 'navigator') };
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.window.navigator });
  const { createRoot } = require('../node_modules/react-dom/client');
  const state = { access: 'ready', listPhase: 'ready', conversations: [chat(1, { projectId: P })], projects: [{ id: P, slug: 'helios', name: 'Helios', folder: null, repoUrl: null }], activeId: chat(1).id, runId: null, sidebar: DEFAULT_PREFS, projectFilter: '' };
  const controller = { subscribe: () => () => {}, getSnapshot: () => state, load() {}, open() {}, loadSidebar() {}, saveSidebar() {}, newChatIn() {} };
  const asked = [];
  const client = { getSnapshot: () => ({ user: { role: 'owner' } }), request: async r => { asked.push(r.path); return r.path === '/api/memory/scopes/tree' ? { status: 200, body: { projects: [{ slug: P, memories: 42 }] } } : r.path === '/api/agent-rules' ? { status: 200, body: { rules } } : { status: 404, body: {} }; } };
  const box = document.createElement('div'); document.body.append(box); const root = createRoot(box);
  t.after(async () => { await React.act(async () => root.unmount()); box.remove(); dom.window.close(); Object.assign(globalThis, { window: saved.window, document: saved.document, HTMLElement: saved.HTMLElement }); if (saved.navigator) Object.defineProperty(globalThis, 'navigator', saved.navigator); });
  await React.act(async () => { root.render(React.createElement(ConversationList, { controller, onOpen() {}, botClient: client })); });
  const rows = box.querySelectorAll('.chat-project-chats .chat-row');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].getAttribute('aria-current'), 'true');
  assert.equal(box.querySelector('.chat-project-chats [data-link]'), null);
  assert.ok(!asked.some(path => ['/api/memory/scopes/tree', '/api/agent-rules'].includes(path)));
  await React.act(async () => { box.querySelector('.chat-project-row').dispatchEvent(new dom.window.MouseEvent('contextmenu', { bubbles: true, clientX: 5, clientY: 5 })); });
  const items = [...document.querySelectorAll('[role=menuitem]')].map(x => x.textContent.trim());
  assert.equal(items[0], 'New chat here');
  assert.ok(!items.includes('Memory') && !items.includes('Rules'));
});
