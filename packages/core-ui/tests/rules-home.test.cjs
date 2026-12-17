// R40 (board RulesHome v4): Rules has one home in Library; file lines come in by themselves (marked with the
// app's logo); agents' rule ideas wait in Approvals with Add rule / Deny; an agent's page shows the rules it
// reads and the projects it can reach; Settings › Memory's Rules pane is called Keep and forget.
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('../../backend/node_modules/jsdom');
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Event: dom.window.Event, MouseEvent: dom.window.MouseEvent, NodeFilter: dom.window.NodeFilter, IS_REACT_ACT_ENVIRONMENT: true });
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.window.navigator });
dom.window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
dom.window.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
dom.window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
const React = require('../node_modules/react'); const { act } = React;
const { createRoot } = require('../node_modules/react-dom/client');
const { fileApps } = require('../src/AgentRules.tsx');
const { rulesFor, whyWords } = require('../src/AgentReach.tsx');
const { ruleIdeas } = require('../src/RuleIdeas.tsx');
const { ApprovalPage } = require('../src/ApprovalPage.tsx');
const { RulesLibrary } = require('../src/RulesLibrary.tsx');

const rule = (o) => ({ id: o.id, text: o.text ?? o.id, when: null, projectId: null, who: 'all', targets: [], paused: false, status: 'active', source: 'owner', shipped: false, locked: false, suggestedBy: null, reason: null, version: 1, createdAt: '', updatedAt: '', ...o });
const mount = async (el) => { const box = document.createElement('div'); document.body.append(box); const root = createRoot(box); await act(async () => root.render(el)); return { box, root }; };
const flush = () => act(async () => { await new Promise(r => setTimeout(r, 0)); });

test('fileApps names the coding apps a file rule came from; rulesFor keeps what one agent reads', () => {
  assert.deepEqual(fileApps('From ~/.claude/CLAUDE.md and ~/.codex/AGENTS.md'), ['Claude Code', 'Codex']);
  assert.deepEqual(fileApps('From shop/GEMINI.md'), ['Gemini']);
  assert.deepEqual(fileApps(null), []);
  const coder = { id: 'coder', name: 'Coder', department: 'development' };
  const rules = [rule({ id: 'all' }), rule({ id: 'paused', paused: true }), rule({ id: 'mind', who: 'agents', targets: ['mind'] }), rule({ id: 'me', who: 'agents', targets: ['coder'] }), rule({ id: 'dev', who: 'departments', targets: ['development'] }), rule({ id: 'proj', projectId: 'p1' }), rule({ id: 'idea', status: 'suggested' })];
  assert.deepEqual(rulesFor(rules, coder).map(r => r.id), ['all', 'me', 'dev', 'proj']);
});

test('whyWords says which layer decided an agent\'s access to a project', () => {
  assert.equal(whyWords([{ layer: 'default', value: 'allow' }, { layer: 'agent-project', value: 'allow', endsAt: '2026-12-20' }], true), 'Exception you set');
  assert.equal(whyWords([{ layer: 'default', value: 'allow' }, { layer: 'company', value: 'allow' }], true), 'Company rule: everyone reads');
  assert.equal(whyWords([{ layer: 'default', value: 'allow' }, { layer: 'project', value: 'deny' }], false), 'Not in this project');
  assert.equal(whyWords([{ layer: 'default', value: 'allow' }, { layer: 'role-template', value: 'allow', name: 'Reviewer' }], true), 'Its role: Reviewer');
});

test('Library › Rules: places under Rules in the sidebar; a place shows only its rules; file rows carry the app logo; no Suggested group', async () => {
  const rules = [rule({ id: 'e1', text: 'Chat with me in Arabic' }), rule({ id: 'f1', text: 'Do not start before go', source: 'file', reason: 'From ~/.claude/CLAUDE.md and ~/.codex/AGENTS.md' }), rule({ id: 'p1r', text: 'Bind to 127.0.0.1', projectId: 'p1' }), rule({ id: 'a1', text: 'Coder only', who: 'agents', targets: ['coder'] })];
  const client = { getSnapshot: () => ({ user: { role: 'owner' } }), request: async r => r.path === '/api/agent-rules' ? { status: 200, body: { rules, suggestions: [rule({ id: 's1', text: 'An agent idea', status: 'suggested', source: 'agent' })], departments: [] } }
    : r.path === '/api/chat/projects' ? { status: 200, body: { projects: [{ id: 'p1', name: 'agent_player', folder: null }] } } : { status: 200, body: {} } };
  const slot = document.createElement('div'); document.body.append(slot);
  const { box, root } = await mount(React.createElement(RulesLibrary, { client, active: true, sidebarSlot: slot, agents: [{ id: 'coder', name: 'Coder', department: null }], onOpen() {} }));
  await flush(); await flush();
  const places = [...slot.querySelectorAll('.library-subplaces .dk-place')].map(b => b.textContent);
  assert.deepEqual(places, ['Everywhere2', 'agent_player1', 'Chosen agents1']);
  const rows = () => [...box.querySelectorAll('.rules-row .dk-row-main')].map(x => x.textContent);
  assert.deepEqual(rows(), ['Chat with me in Arabic', 'Do not start before go'], 'Everywhere first; the agent idea is not here');
  assert.match(box.querySelector('h2').textContent, /Everywhere/);
  assert.match(box.querySelector('.rules-from-files').textContent, /came from your files/);
  assert.equal(box.querySelectorAll('.rules-from-files .task-app').length, 2, 'Claude Code and Codex logos');
  await act(async () => slot.querySelectorAll('.library-subplaces .dk-place')[1].click());
  assert.deepEqual(rows(), ['Bind to 127.0.0.1']);
  assert.match(box.querySelector('h2').textContent, /agent_player/);
  await act(async () => root.unmount()); box.remove(); slot.remove();
});

test('Approvals › Waiting for me: an agent\'s rule idea is a request with Add rule / Deny (file lines never are)', async () => {
  const grouped = ruleIdeas([{ id: 'a', source: 'agent' }, { id: 'f1', source: 'file', projectId: 'p1', reason: 'From Shop/CLAUDE.md', text: 'One' }, { id: 'f2', source: 'file', projectId: 'p1', reason: 'From Shop/CLAUDE.md', text: 'Two' }, { id: 'n1', source: 'file', projectId: null, reason: 'Not a rule? It looks like a note.', text: 'Full text: x.md' }]);
  assert.deepEqual(grouped.map(i => i.id), ['a', 'file:p1:Shop/CLAUDE.md', 'file::notes'], 'one request per file');
  assert.deepEqual(grouped[1].lines.map(l => l.id), ['f1', 'f2']); assert.equal(grouped[1].file, 'Shop/CLAUDE.md'); assert.equal(grouped[2].notes, true);
  const sent = [];
  let ideas = [{ id: 'r1', text: 'Ask before installing a package', when: null, projectId: 'p1', who: 'all', targets: [], suggestedBy: 'coder', reason: 'I learned it', createdAt: '', source: 'agent', status: 'suggested' }];
  const client = { getSnapshot: () => ({ user: { role: 'owner' } }), request: async r => { sent.push(`${r.method} ${r.path}`); if (/\/(accept|dismiss)$/.test(r.path) && r.body !== undefined) return { status: 403, body: {} }; // the bridge takes no body here
    if (r.path === '/api/agent-rules') return { status: 200, body: { rules: [], suggestions: ideas } };
    if (r.path === '/api/chat/projects') return { status: 200, body: { projects: [{ id: 'p1', name: 'agent_player' }] } };
    if (r.path === '/api/agents') return { status: 200, body: { agents: [{ id: 'coder', name: 'Coder' }] } };
    if (r.path.startsWith('/api/approvals')) return { status: 200, body: { approvals: [] } };
    if (r.path === '/api/agent-rules/r1/accept') { ideas = []; return { status: 200, body: { rule: {} } }; }
    return { status: 404, body: {} }; } };
  const { box, root } = await mount(React.createElement(ApprovalPage, { client, active: true }));
  await flush(); await flush();
  const row = box.querySelector('[data-rule-idea="r1"]');
  assert.match(row.textContent, /Coder wants to add a rule: Ask before installing a package/);
  assert.ok(![...box.querySelectorAll('.approval-empty h3')].some(h => /Nothing is waiting/i.test(h.textContent)), 'not "nothing is waiting"');
  await act(async () => row.click()); await flush();
  const insp = box.querySelector('.approval-inspector');
  assert.match(insp.textContent, /Add a rule/); assert.match(insp.textContent, /agent_player/); assert.match(insp.textContent, /Asked byCoder/);
  const add = [...insp.querySelectorAll('button')].find(b => b.textContent === 'Add rule');
  await act(async () => add.click()); await flush();
  assert.ok(sent.includes('POST /api/agent-rules/r1/accept'));
  assert.match(box.querySelector('.approval-notice').textContent, /Rule added/);
  assert.equal(box.querySelector('[data-rule-idea="r1"]'), null);
  // A member never reads the rules API from Approvals.
  sent.length = 0;
  await act(async () => root.render(React.createElement(ApprovalPage, { client: { ...client, getSnapshot: () => ({ user: { role: 'member' } }) }, active: true }))); await flush();
  assert.equal(sent.filter(x => x.includes('/api/agent-rules')).length, 0);
  await act(async () => root.unmount()); box.remove();
});

test('Approvals: a project file\'s new lines are one request; ticked lines are added, the others denied', async () => {
  const sent = [];
  const line = (id, text) => ({ id, text, when: null, projectId: 'p1', who: 'all', targets: [], suggestedBy: null, reason: 'From agent_player/CLAUDE.md', createdAt: '', source: 'file', status: 'suggested' });
  let ideas = [line('l1', 'Run the type check before you say a change is done.'), line('l2', 'Write every commit message in English.')];
  const client = { getSnapshot: () => ({ user: { role: 'owner' } }), request: async r => { sent.push(`${r.method} ${r.path}`); if (/\/(accept|dismiss)$/.test(r.path) && r.body !== undefined) return { status: 403, body: {} }; // the bridge takes no body here
    if (r.path === '/api/agent-rules') return { status: 200, body: { rules: [], suggestions: ideas } };
    if (r.path === '/api/chat/projects') return { status: 200, body: { projects: [{ id: 'p1', name: 'agent_player' }] } };
    if (r.path === '/api/agents') return { status: 200, body: { agents: [] } };
    if (r.path.startsWith('/api/approvals')) return { status: 200, body: { approvals: [] } };
    if (/^\/api\/agent-rules\/l\d\/(accept|dismiss)$/.test(r.path)) { ideas = ideas.filter(i => !r.path.includes(`/${i.id}/`)); return { status: 200, body: {} }; }
    return { status: 404, body: {} }; } };
  const { box, root } = await mount(React.createElement(ApprovalPage, { client, active: true }));
  await flush(); await flush();
  const rows = box.querySelectorAll('[data-rule-idea]');
  assert.equal(rows.length, 1, 'one request for the file');
  assert.match(rows[0].textContent, /2 new lines in agent_player\/CLAUDE\.md/);
  await act(async () => rows[0].click()); await flush();
  const insp = box.querySelector('.approval-inspector');
  assert.match(insp.textContent, /Rules from a project file/);
  const boxes = insp.querySelectorAll('.rule-file-lines input[type=checkbox]');
  assert.equal(boxes.length, 2); assert.ok(boxes[0].checked && boxes[1].checked);
  await act(async () => boxes[1].click()); await flush();
  const add = [...insp.querySelectorAll('button')].find(b => b.textContent === 'Add 1 rule');
  assert.ok(add, 'the button counts the ticked lines');
  await act(async () => add.click()); await flush();
  assert.ok(sent.includes('POST /api/agent-rules/l1/accept')); assert.ok(sent.includes('POST /api/agent-rules/l2/dismiss'));
  await act(async () => root.unmount()); box.remove();
});

test('wiring: agent page has a Rules part and Projects it can reach; Settings › Memory says Keep and forget', () => {
  const card = fs.readFileSync(path.join(__dirname, '../src/AgentCard.tsx'), 'utf8');
  assert.match(card, /\{key:'rules',[^}]*icon:'scale'\}/);
  assert.match(card, /<AgentReach client=/);
  assert.match(card, /onOpenLibrary=\{library\?\.onRules\}/);
  const en = JSON.parse(fs.readFileSync(path.join(__dirname, '../../../locales/en/memory-settings.json'), 'utf8'));
  assert.equal(en.rules, 'Keep and forget');
});
