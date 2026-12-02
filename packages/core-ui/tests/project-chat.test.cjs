// PROJECT-CHAT-01: a project from chat. The agent's project_propose call becomes one card
// (name, description, departments, readers; Confirm · Edit · Cancel) and only Confirm makes it;
// New project asks only for the folder; the project's settings keep every field.
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('../../backend/node_modules/jsdom');
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Event: dom.window.Event, MouseEvent: dom.window.MouseEvent, IS_REACT_ACT_ENVIRONMENT: true });
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.window.navigator });
const React = require('../node_modules/react');
const { act } = React;
const { createRoot } = require('../node_modules/react-dom/client');
const { allowedConversation, conversationResponse } = require('../src/conversation-contract.js');
const { turnProjectAsk, withoutPlan, PROJECT_TOOL } = require('../src/turns.ts');
const { ProjectProposalCard, readersLine } = require('../src/ProjectProposalCard.tsx');
const { SessionClient } = require('../src/session.ts');
const { createLoginMock } = require('../src/session-mock.ts');
const { ConversationsController } = require('../src/conversations.ts');
const src = (f) => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');

test('the wire contract: propose and options are allowed and projected; New project needs only the folder', () => {
  assert.equal(allowedConversation('POST', '/api/chat/projects/propose', { folder: '~/code/shop' }), true);
  assert.equal(allowedConversation('POST', '/api/chat/projects/propose', { folder: '/x', name: 'Shop', description: 'A shop.', departments: ['Development'], readers: ['Coder'] }), true);
  assert.equal(allowedConversation('POST', '/api/chat/projects/propose', { folder: '/x', extra: 1 }), false);
  assert.equal(allowedConversation('POST', '/api/chat/projects/propose', { folder: '' }), false);
  assert.equal(allowedConversation('GET', '/api/chat/project-options', undefined), true);
  assert.equal(allowedConversation('POST', '/api/chat/project-options', {}), false);
  assert.equal(allowedConversation('POST', '/api/chat/projects', { folder: '/x' }), true, 'no name needed');
  assert.equal(allowedConversation('POST', '/api/chat/projects', { folder: '/x', name: 'Shop', description: 'A shop.', departments: ['dept-1'], readers: ['main'] }), true);
  assert.equal(allowedConversation('POST', '/api/chat/projects', { folder: '/x', readers: ['bad id!'] }), false);
  assert.equal(allowedConversation('PUT', '/api/chat/projects/proj-00000001', { description: 'New.', departments: [], readers: [] }), true);
  assert.equal(allowedConversation('PUT', '/api/chat/projects/proj-00000001', { departments: 'dept-1' }), false);
  const proposal = conversationResponse('/api/chat/projects/propose', 200, { proposal: { folder: '/x', name: 'Shop', description: 'A shop.', departments: [{ id: 'd', name: 'Development' }], readers: [{ id: 'main', name: 'Main' }], everyone: false, existing: null, unknown: ['Space'], facts: { kinds: ['code'], readme: 'never passed on' }, secret: 'x' } });
  assert.deepEqual(proposal, { proposal: { folder: '/x', name: 'Shop', description: 'A shop.', departments: [{ id: 'd', name: 'Development' }], readers: [{ id: 'main', name: 'Main' }], everyone: false, existing: null, unknown: ['Space'], kinds: ['code'] } });
  const options = conversationResponse('/api/chat/project-options', 200, { options: { departments: [{ id: 'general', name: 'General' }], agents: [{ id: 'main', name: 'Main', departmentId: null, primary: true, prompt: 'hidden' }] } });
  assert.deepEqual(options.options.agents, [{ id: 'main', name: 'Main', departmentId: null, primary: true }]);
  const made = conversationResponse('/api/chat/projects', 201, { project: { id: 'proj-00000001', name: 'Shop', slug: 'shop', folder: '/x', repoUrl: null, description: 'A shop.', departments: ['d'], readers: ['main'] }, readersApplied: false });
  assert.deepEqual([made.project.description, made.project.departments, made.project.readers, made.readersApplied], ['A shop.', ['d'], ['main'], false]);
});

test('the agent\'s project_propose call becomes the card\'s ask and leaves the work list', () => {
  const call = (input, output = 'Proposal shown to the owner as a card.', extra = {}) => ({ id: `c${Math.random()}`, name: PROJECT_TOOL, input: JSON.stringify(input), output, running: false, ...extra });
  const parts = [{ kind: 'tools', step: 0, calls: [call({ folder: '~/code/shop' }), call({ folder: '~/code/shop', name: 'Candle shop', departments: ['Marketing', ''], readers: ['Writer'] })] }];
  assert.deepEqual(turnProjectAsk(parts), { folder: '~/code/shop', name: 'Candle shop', departments: ['Marketing'], readers: ['Writer'] }, 'the newest successful call');
  assert.deepEqual(withoutPlan(parts), [], 'shown as the card, not as tool work');
  const failed = [{ kind: 'tools', step: 0, calls: [call({ folder: '/' }, 'Not proposed: x', { isError: true })] }];
  assert.equal(turnProjectAsk(failed), null);
  assert.equal(withoutPlan(failed).length, 1, 'a failed call stays visible');
  const existing = [{ kind: 'tools', step: 0, calls: [call({ folder: '/x' }, 'This folder is already the project "Shop".')] }];
  assert.equal(turnProjectAsk(existing), null);
  assert.equal(readersLine([], true), 'Every agent');
  assert.equal(readersLine([{ name: 'Main' }, { name: 'Coder' }], false), 'Main and Coder');
  assert.equal(readersLine([{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }, { name: 'E' }], false), 'A, B and 3 others');
});

async function renderCard(t, controller, ask) {
  const container = document.createElement('div'); document.body.append(container);
  const root = createRoot(container);
  t.after(async () => { await act(async () => root.unmount()); container.remove(); });
  await act(async () => { root.render(React.createElement(ProjectProposalCard, { controller, ask })); });
  await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
  return container;
}
const button = (el, label) => [...el.querySelectorAll('button')].find((b) => b.textContent.trim() === label);
const proposal = { folder: '/home/owner/code/shop', name: 'Little Shop', description: 'An online shop.', departments: [{ id: 'dept-dev', name: 'Development' }], readers: [{ id: 'main', name: 'Main Agent' }, { id: 'coder', name: 'Coder' }], everyone: false, existing: null, unknown: ['Space'], kinds: ['code'] };
const options = { departments: [{ id: 'general', name: 'General' }, { id: 'dept-dev', name: 'Development' }, { id: 'dept-mkt', name: 'Marketing' }], agents: [{ id: 'main', name: 'Main Agent', departmentId: null, primary: true }, { id: 'coder', name: 'Coder', departmentId: 'dept-dev', primary: false }, { id: 'writer', name: 'Writer', departmentId: 'dept-mkt', primary: false }] };
const fakeController = (over = {}) => {
  const calls = [];
  return { calls, proposeProject: async (i) => { calls.push(['propose', i]); return over.proposal ?? proposal; }, projectOptions: async () => options,
    createProject: async (i, o) => { calls.push(['create', i, o]); return over.createError ?? null; } };
};

test('the card shows one proposal; Confirm makes the project with exactly what it shows and stays in the chat', async (t) => {
  const c = fakeController();
  const el = await renderCard(t, c, { folder: '~/code/shop' });
  const text = el.textContent;
  for (const s of ['Make this project?', 'Little Shop', 'An online shop.', 'Development', 'Main Agent and Coder', 'left out: Space']) assert.ok(text.includes(s), s);
  assert.deepEqual(c.calls[0], ['propose', { folder: '~/code/shop', name: undefined, description: undefined, departments: undefined, readers: undefined }]);
  assert.deepEqual(['Confirm', 'Edit', 'Cancel'].map((l) => !!button(el, l)), [true, true, true]);
  assert.equal(button(el, 'Confirm').className, 'primary', 'one main action');
  await act(async () => button(el, 'Confirm').click());
  assert.deepEqual(c.calls[1], ['create', { folder: proposal.folder, name: 'Little Shop', description: 'An online shop.', departments: ['dept-dev'], readers: ['main', 'coder'] }, { stay: true }]);
  assert.match(el.textContent, /Made the project Little Shop/);
});

test('Edit changes the fields before Confirm; Cancel makes nothing; an existing folder says so', async (t) => {
  const c = fakeController();
  const el = await renderCard(t, c, { folder: '~/code/shop' });
  await act(async () => button(el, 'Edit').click());
  await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
  const name = el.querySelector('input:not([type])');
  await act(async () => { const set = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set; set.call(name, 'Candle shop'); name.dispatchEvent(new dom.window.Event('input', { bubbles: true })); });
  const box = (label) => [...el.querySelectorAll('label')].find((l) => l.textContent === label).querySelector('input');
  await act(async () => box('Marketing').click());
  await act(async () => box('Coder').click());
  await act(async () => button(el, 'Confirm').click());
  assert.deepEqual(c.calls.at(-1)[1], { folder: proposal.folder, name: 'Candle shop', description: 'An online shop.', departments: ['dept-dev', 'dept-mkt'], readers: ['main'] });

  const c2 = fakeController();
  const el2 = await renderCard(t, c2, { folder: '~/code/shop' });
  await act(async () => button(el2, 'Cancel').click());
  assert.match(el2.textContent, /No project was made/);
  assert.ok(!c2.calls.some((x) => x[0] === 'create'));

  const el3 = await renderCard(t, fakeController({ proposal: { ...proposal, existing: { id: 'proj-00000001', name: 'Little Shop' } } }), { folder: '~/code/shop' });
  assert.match(el3.textContent, /already the project Little Shop/);
  assert.equal(button(el3, 'Confirm'), undefined);

  const el4 = await renderCard(t, fakeController({ createError: 'The project was not created.' }), { folder: '~/code/shop' });
  await act(async () => button(el4, 'Confirm').click());
  assert.match(el4.textContent, /The project was not created/);
  assert.ok(button(el4, 'Confirm'), 'the card stays to try again');
});

test('controller: propose then create with the proposal; New project needs no name; the open chat can stay', async (t) => {
  const client = new SessionClient({ mock: createLoginMock() });
  client.selectMode('mock'); await client.login('demo@example.invalid', 'mock-only');
  let n = 0;
  const c = new ConversationsController(client, () => `id${String(++n).padStart(10, '0')}`);
  t.after(() => c.dispose());
  await c.load();
  const p = await c.proposeProject({ folder: '/fiction/shop' });
  assert.equal(typeof p, 'object');
  assert.equal(p.name, 'Shop');
  assert.match(await c.proposeProject({ folder: 'relative' }), /cannot be used/);
  assert.ok((await c.projectOptions()).agents.some((a) => a.id === 'coder'));
  assert.equal(await c.createProject({ folder: '/fiction/shop', name: p.name, description: p.description, departments: p.departments.map((d) => d.id), readers: p.readers.map((r) => r.id) }, { stay: true }), null);
  const made = c.getSnapshot().projects.find((x) => x.folder === '/fiction/shop');
  assert.deepEqual([made.name, made.description, made.departments, made.readers], ['Shop', 'A practice project.', ['dept-dev'], ['main', 'coder']]);
  assert.equal(c.getSnapshot().projectFilter, '', 'the chat card keeps the open chat');
  assert.equal(await c.createProject({ folder: '/fiction/blog' }), null, 'only the folder');
  assert.equal(c.getSnapshot().projects.find((x) => x.folder === '/fiction/blog').name, 'blog');
});

test('New project shows only the folder; the project\'s settings keep name, description, departments, readers, folders and variables', () => {
  const sheet = src('ChatComposerControls.tsx');
  const body = sheet.slice(sheet.indexOf('export function ProjectSheet'), sheet.indexOf('/** Slash commands typed'));
  const newPart = body.slice(body.indexOf('{!id && <div className="sheet-field"><span>Folder</span>'), body.indexOf('{id && <>'));
  assert.ok(newPart.includes('Choose…') && !newPart.includes('<input'), 'New project: the folder chooser and nothing else');
  assert.match(newPart, /filled from the folder/);
  const editPart = body.slice(body.indexOf('{id && <>'));
  for (const s of ['<span>Name</span>', '<span>Description</span>', 'Departments', 'Who may read it', '<span>Folders', '<span>Variables']) assert.ok(editPart.includes(s), s);
  assert.match(body, /controller\.proposeProject\(\{ folder: main \}\)/, 'a new project is the folder\'s proposal');
  assert.match(src('ChatView.tsx'), /projectCard=\{owner && i === s\.turns\.length - 1 \? \(a => <ProjectProposalCard controller=\{controller\} ask=\{a\}\/>\) : undefined\}/);
});

test('the built-in skill tells agents when and how to propose a project', () => {
  const skill = fs.readFileSync(path.join(__dirname, '..', '..', 'backend', 'skills', 'project-from-chat', 'SKILL.md'), 'utf8');
  assert.match(skill, /^---\nname: project-from-chat\n/);
  assert.match(skill, /`project_propose`/);
  assert.match(skill, /Confirm/);
  assert.doesNotMatch(skill, /[؀-ۿ]/);
});
