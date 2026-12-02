// INVITE-ANY-CHAT-01: agents invited into an ordinary or project chat. The chat keeps its place
// (Recents or its project), is marked as a chat with invited agents, and its People pane works
// like a meeting's; only chats started as meetings are listed under Meetings.
require('./load.cjs');
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const React = require('../node_modules/react');
const { renderToStaticMarkup } = require('../node_modules/react-dom/server');
const { sections, ConversationList } = require('../src/ConversationList.tsx');
const { DEFAULT_PREFS } = require('../src/chat-sidebar-prefs.ts');
const { conversationResponse } = require('../src/conversation-contract.js');
const { allowedMeetings, meetingsResponse } = require('../src/meetings-contract.js');
const src = f => fs.readFileSync(path.join(__dirname, '../src', f), 'utf8');

const P = 'p0000000-0000-4000-8000-000000000001';
const chat = (id, o = {}) => ({ id: `c000000${id}-0000-4000-8000-000000000000`, title: `Chat ${id}`, agentId: null, projectId: null, pinned: false, preview: '', createdAt: '', updatedAt: '2026-12-02 09:00:00', ...o });
const guests = { id: 'm-guests', state: 'active', inChat: true };
const record = { id: 'm1', conversationId: 'c1', title: 'Budget questions', objective: 'Budget questions', state: 'active', version: 3, count: 2, cursor: 0, activeRunId: null, speaker: null, summary: '', selection: { mode: 'agents', departments: [], agentIds: ['main'], headsOnly: false }, decisions: [], reviewReady: false, coordinator: { id: 'main', name: 'Main agent', department: null, role: 'main' } };

test('a chat with invited agents stays in Recents or its project; started meetings keep their own section', () => {
  const v = sections([chat(1, { title: 'Budget questions', meeting: guests }), chat(2, { projectId: P, title: 'Fix the checkout', meeting: guests }), chat(3, { title: 'Weekly sync', meeting: { id: 'm3', state: 'active' } }), chat(4)], [P]);
  assert.deepEqual(v.other.map(c => c.title), ['Budget questions', 'Chat 4']);
  assert.deepEqual(v.projects.get(P).map(c => c.title), ['Fix the checkout']);
  assert.deepEqual(v.meetings.map(c => c.title), ['Weekly sync']);
});

test('its sidebar row says it has invited agents (people icon with a tooltip), not Meeting', () => {
  const list = [chat(1, { title: 'Budget questions', meeting: guests })];
  const state = { access: 'ready', listPhase: 'ready', conversations: list, projects: [], activeId: list[0].id, runId: null, sidebar: DEFAULT_PREFS, projectFilter: '' };
  const controller = { subscribe: () => () => {}, getSnapshot: () => state, loadSidebar() {}, saveSidebar() {} };
  const html = renderToStaticMarkup(React.createElement(ConversationList, { controller, onOpen() {} }));
  assert.match(html, />Budget questions</);
  assert.match(html, /class="chat-row-type" aria-label="Chat with invited agents" title="Chat with invited agents"/);
  assert.doesNotMatch(html, /aria-label="Meeting"/);
});

test('the wire keeps only the inChat flag (true) next to the meeting id and state', () => {
  const wire = conversationResponse('/api/chat/conversations', 200, { conversations: [chat(1, { meeting: { ...guests, private: 'x' } }), chat(2, { meeting: { id: 'm2', state: 'active', inChat: 'yes' } })] }).conversations;
  assert.deepEqual(wire[0].meeting, { id: 'm-guests', state: 'active', inChat: true });
  assert.deepEqual(wire[1].meeting, { id: 'm2', state: 'active' });
  assert.equal(meetingsResponse('/api/meetings?conversationId=c1', 200, { meetings: [{ ...record, inChat: true }] }).meetings[0].inChat, true);
  assert.equal(meetingsResponse('/api/meetings/m1', 200, { meeting: record }).meeting.inChat, undefined, 'meetings started as meetings are unchanged');
});

test('guests for an existing chat: only a request id and the chat id cross the bridge', () => {
  assert.equal(allowedMeetings('POST', '/api/meetings', { requestId: 'r-1', conversationId: 'c-1' }), true);
  assert.equal(allowedMeetings('POST', '/api/meetings', { requestId: 'r-1', conversationId: '../c' }), false);
  assert.equal(allowedMeetings('POST', '/api/meetings', { requestId: 'r-1', conversationId: 'c-1', projectId: 'p-1' }), false);
  assert.equal(allowedMeetings('POST', '/api/meetings', { requestId: 'r-1', conversationId: 'c-1', title: 'x' }), false);
});

test('the People pane and its button follow any chat with guests; Code still uses a project chat with guests', () => {
  const view = src('ChatView.tsx');
  assert.match(view, /pane === 'people' && meetingMeta && client && <MeetingPeople/, 'the People pane is shown for whatever meeting the open chat has');
  const bar = src('Meetings.tsx');
  assert.match(bar, /meeting\.inChat \? 'Who is in this chat \(⌥⌘I\)'/);
  assert.match(bar, /setInterval\(\(\) => \{ if \(active && document\.visibilityState !== 'hidden'\) void refresh\(\); \}, 2000\)/, 'it polls, so the People list follows invites and dismissals');
  assert.match(src('conversations.ts'), /const ordinary=\(c:Conversation\)=>!c\.meeting\|\|c\.meeting\.inChat===true;/);
});
