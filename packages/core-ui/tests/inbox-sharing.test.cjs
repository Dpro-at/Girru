// Inbox: sharing own agents with one friend, and nothing of one account or thread reaching another.
require('./load.cjs');
const {test} = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const {JSDOM} = require('../../backend/node_modules/jsdom');
const dom = new JSDOM('<!doctype html><html><body></body></html>', {url: 'http://localhost/'});
Object.assign(globalThis, {window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Node: dom.window.Node, Event: dom.window.Event, MouseEvent: dom.window.MouseEvent, KeyboardEvent: dom.window.KeyboardEvent, IS_REACT_ACT_ENVIRONMENT: true});
Object.defineProperty(globalThis, 'navigator', {configurable: true, value: dom.window.navigator});
const React = require('../node_modules/react'), {act} = React, {createRoot} = require('../node_modules/react-dom/client');
const C = require('../src/inbox-client.ts'), {InboxSection} = require('../src/InboxSection.tsx'), {InboxSharing} = require('../src/InboxSharing.tsx');

const settle = async () => { for (let i = 0; i < 5; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };
const late = () => { let done; const promise = new Promise(r => { done = r; }); return {promise, done}; };
const sara = {id: 'friend:GR-A', kind: 'friend', peer: {type: 'friend', publicId: 'GR-A', name: 'sara', agent: null}, as: null, readOnly: false, last: null, unread: 0};
const hers = {...sara, id: 't2', kind: 'friend-agent', peer: {...sara.peer, agent: {agentId: 'atlas', name: 'Atlas'}}};
const asAgent = {...sara, id: 't3', as: {agentId: 'nova', name: 'Nova'}};

/** The smallest account service: one friend, and answers a test can replace by action. */
function service(answers = {}) {
  const calls = [], state = {account: 'acc-1', here: true, answers: {
    inbox: () => ({threads: [sara, hers, asAgent], unread: 0}), 'inbox-messages': () => ({messages: [], more: null}), 'inbox-agents': () => ({agents: [], live: true, at: 1}),
    list: () => ({people: [{linkId: 'l1', person: {publicId: 'GR-A', nickname: 'sara'}, linkedAt: 1, computers: [{publicKey: 'k', presence: 'online', main: true}]}], blocked: []}),
    tasks: () => ({tasks: []}), 'task-setup': () => ({projects: [], suggestedProjectId: null, rules: []}), main: () => ({state: 'set', here: state.here}),
    'inbox-shared': () => ({agents: [{agentId: 'nova', name: 'Nova', shared: false}]}), ...answers}};
  const client = {request: async r => {
    if (r.method === 'GET') return {status: 200, body: {configured: true, connected: true, active: true, accountReached: true, mapping: {accountId: state.account}, view: {deviceStatus: 'approved', devices: []}}};
    calls.push(r.body);
    try { return {status: 200, body: await (state.answers[r.body.action] ?? (() => ({})))(r.body)}; } catch (e) { return {status: 409, body: {code: e.message}}; }
  }};
  return {client, calls, state, of: action => calls.filter(c => c.action === action)};
}
async function mount(t, element) {
  const box = document.createElement('div'); box.className = 'app-shell shell'; document.body.append(box);
  const root = createRoot(box);
  t.after(async () => { await act(async () => root.unmount()); box.remove(); });
  await act(async () => { root.render(element); }); await settle();
  return {box, show: async e => { await act(async () => { root.render(e); }); await settle(); },
    button: text => [...box.querySelectorAll('button')].find(b => b.textContent.trim() === text || b.getAttribute('aria-label') === text),
    press: async b => { assert.ok(b, 'the button is there'); await act(async () => { b.click(); }); await settle(); }};
}
const page = (s, more = {}) => React.createElement(InboxSection, {client: s.client, active: true, onOpenOrbit() {}, onOpenComputers() {}, ...more});
const row = (ui, i) => ui.box.querySelectorAll('.inbox-row')[i];
const type = async (ui, text) => { const el = ui.box.querySelector('.inbox-compose textarea'); await act(async () => { Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, 'value').set.call(el, text); el.dispatchEvent(new dom.window.Event('input', {bubbles: true})); }); };
const retry = async () => { await act(async () => { window.dispatchEvent(new dom.window.Event('girru:account-retry')); }); await settle(); };

test('the sharing calls say exactly what the service expects, and the bridge lets them through', async () => {
  const s = service(); await C.inboxApi.shared(s.client, 'l1'); await C.inboxApi.shareAgent(s.client, 'l1', 'nova', true);
  assert.deepEqual(s.calls, [{action: 'inbox-shared', linkId: 'l1'}, {action: 'inbox-share-agent', linkId: 'l1', agentId: 'nova', shared: true, confirmed: true}]);
  const {allowedComputer} = await import('../src/computer-contract.js');
  for (const body of s.calls) assert.equal(allowedComputer('POST', '/api/computers/account/people', body), true);
});

test('sharing can be reached with no agent shared, is off at first, and is granted and revoked per agent', async t => {
  const on = new Set(), list = () => ({agents: [['nova', 'Nova'], ['mira', 'Mira']].map(([agentId, name]) => ({agentId, name, shared: on.has(agentId)}))});
  const s = service({'inbox-shared': list, 'inbox-share-agent': b => { if (b.shared) on.add(b.agentId); else on.delete(b.agentId); return list(); }});
  const ui = await mount(t, page(s)); await ui.press(row(ui, 0)); await ui.press(ui.button('Share your agents'));
  const sheet = ui.box.querySelector('[role=dialog]');
  assert.match(sheet.textContent, /Nothing is shared until you choose it here, and only with sara/); assert.match(sheet.textContent, /sees the agent’s name/); assert.match(sheet.textContent, /starts no work by itself/);
  assert.equal(s.of('inbox-share-agent').length, 0, 'opening shares nothing'); assert.equal(sheet.textContent.match(/Not shared/g).length, 2);
  await ui.press(ui.button('Share Nova with sara'));
  assert.deepEqual(s.of('inbox-share-agent'), [{action: 'inbox-share-agent', linkId: 'l1', agentId: 'nova', shared: true, confirmed: true}]);
  assert.match(sheet.textContent, /Nova is now shared with sara/); assert.ok(ui.button('Share Mira with sara'), 'the other agent stays private');
  await ui.press(ui.button('Stop sharing Nova with sara')); assert.equal(s.of('inbox-share-agent')[1].shared, false); assert.ok(ui.button('Share Nova with sara'));
  await ui.press(ui.button('Done')); assert.equal(ui.box.querySelector('[role=dialog]'), null); assert.equal(document.activeElement, ui.button('Share your agents'));
});

test('a refused change reads again what is really shared; without an answer nothing is claimed', async t => {
  const s = service({'inbox-share-agent': () => { throw Error('account_people_unavailable'); }});
  const ui = await mount(t, React.createElement(InboxSharing, {client: s.client, linkId: 'l1', name: 'sara', onClose() {}}));
  await ui.press(ui.button('Share Nova with sara')); assert.equal(s.of('inbox-shared').length, 2); assert.match(ui.box.textContent, /not connected with this friend/); assert.ok(ui.button('Share Nova with sara'));
  s.state.answers['inbox-shared'] = () => { throw Error('x'); };
  await ui.press(ui.button('Share Nova with sara')); assert.equal(ui.box.querySelectorAll('[role=listitem]').length, 0); assert.ok(ui.button('Try again'));
});

test('sharing and tasks belong to the personal thread only, and sharing to the main computer', async t => {
  const s = service(), ui = await mount(t, page(s));
  await ui.press(row(ui, 0)); assert.ok(ui.button('Share your agents')); assert.ok(ui.button('Send a task'));
  for (const i of [1, 2]) { await ui.press(row(ui, i)); assert.ok(ui.box.querySelector('.inbox-compose'), 'it can be written to'); assert.equal(ui.button('Send a task'), undefined); assert.equal(ui.button('Share your agents'), undefined); }
  const other = service(); other.state.here = false;
  const away = await mount(t, page(other)); await away.press(row(away, 0)); assert.equal(away.button('Share your agents'), undefined);
});

test('the agent menu asks each time, so an agent shared meanwhile can be opened', async t => {
  const s = service({'inbox-open': () => ({thread: hers})}), ui = await mount(t, page(s)); await ui.press(row(ui, 0));
  const more = () => ui.box.querySelector('.inbox-thread [aria-haspopup=menu]');
  await ui.press(more()); assert.match(ui.box.querySelector('[role=menu]').textContent, /No agents shared with you/);
  await act(async () => { window.dispatchEvent(new dom.window.Event('blur')); }); assert.equal(ui.box.querySelector('[role=menu]'), null);
  s.state.answers['inbox-agents'] = () => ({agents: [{agentId: 'atlas', name: 'Atlas'}], live: true, at: 2});
  await ui.press(more()); await ui.press([...ui.box.querySelectorAll('[role=menuitem]')].find(b => /Atlas/.test(b.textContent)));
  assert.deepEqual(s.of('inbox-open'), [{action: 'inbox-open', linkId: 'l1', agentId: 'atlas'}]); assert.match(ui.box.querySelector('.inbox-target').textContent, /Atlas/);
});

test('a late list of agents does not open a menu over another thread', async t => {
  const wait = late(), s = service({'inbox-agents': () => wait.promise}), ui = await mount(t, page(s)); await ui.press(row(ui, 0));
  await ui.press(ui.box.querySelector('.inbox-thread [aria-haspopup=menu]')); assert.match(ui.box.querySelector('[role=menu]').textContent, /Checking agents/);
  await ui.press(row(ui, 1)); wait.done({agents: [{agentId: 'atlas', name: 'Atlas'}], live: true, at: 1}); await settle(); assert.equal(ui.box.querySelector('[role=menu]'), null);
});

test('another account starts empty: no draft, task form, thread or late answer of the one before', async t => {
  const wait = late(), s = service({'inbox-open': () => wait.promise}), ui = await mount(t, page(s));
  await ui.press(row(ui, 0)); await type(ui, 'for the first account'); await ui.press(ui.button('Send a task')); assert.ok(ui.box.querySelector('[role=dialog]'));
  const focus = {n: 1, target: {linkId: 'l1'}}; await ui.show(page(s, {focus})); assert.equal(s.of('inbox-open').length, 1);
  s.state.account = 'acc-2'; await retry();
  assert.equal(ui.box.querySelector('[role=dialog]'), null); assert.equal(ui.box.querySelector('.inbox-thread'), null);
  wait.done({thread: hers}); await settle();
  assert.equal(ui.box.querySelector('.inbox-thread'), null, 'the late thread is not opened'); assert.equal(s.of('inbox-open').length, 1, 'the old wish is not repeated');
  await ui.press(row(ui, 0)); assert.equal(ui.box.querySelector('.inbox-compose textarea').value, '');
});

test('a late refusal is not said in another thread, whose draft stays', async t => {
  const wait = late(), s = service({'inbox-send': async () => { await wait.promise; throw Error('account_inbox_agent_unavailable'); }}), ui = await mount(t, page(s));
  await ui.press(row(ui, 1)); await type(ui, 'hello'); await ui.press(ui.button('Send')); await ui.press(row(ui, 0)); await type(ui, 'personal');
  wait.done(); await settle();
  assert.doesNotMatch(ui.box.querySelector('.inbox-thread').textContent, /not available any more/); assert.equal(ui.box.querySelector('.inbox-compose textarea').value, 'personal');
  assert.deepEqual(s.of('inbox-send').map(c => c.threadId), ['t2']);
});

test('the task area reads only while it is on screen', async t => {
  const s = service(), ui = await mount(t, page(s)), reads = () => s.of('task-setup').length; assert.equal(reads(), 0);
  await ui.press(ui.box.querySelector('.dk-place')); assert.equal(reads(), 1); assert.ok(ui.box.querySelector('section.inbox-tasks'));
  await ui.show(page(s, {active: false})); assert.equal(ui.box.querySelector('section.inbox-tasks'), null, 'no timer without the area'); assert.equal(reads(), 1);
  await ui.show(page(s)); assert.equal(reads(), 2);
});

test('the owner changes with the person or the account, not with the first answer or a sign-out', () => {
  const client = {}, at = (scope, more = {}) => ({client, visit: 1, scope, focus: null, ...more}), first = C.nextOwner(null, at('')), known = C.nextOwner(first, at('a'));
  assert.deepEqual([first.n, known.n, C.nextOwner(known, at('')).n, C.nextOwner(known, at('b')).n, C.nextOwner(known, at('a', {visit: 2})).n, C.nextOwner(known, at('a', {client: {}})).n], [0, 0, 0, 1, 1, 1]);
  assert.equal(C.nextOwner(known, at('')), known); assert.equal(C.nextOwner(C.nextOwner(known, at('')), at('b')).n, 1, 'signed out in between');
  const focus = {n: 1, threadId: 't'}, asked = C.nextOwner(known, at('a', {focus})), other = C.nextOwner(asked, at('b', {focus}));
  assert.equal(asked.focusOf, asked.n); assert.notEqual(other.focusOf, other.n); const again = C.nextOwner(other, at('b', {focus: {...focus}})); assert.equal(again.focusOf, again.n);
});

test('English, German and Arabic have the same words for sharing', () => {
  const read = l => JSON.parse(fs.readFileSync(path.join(__dirname, '../../../locales', l, 'inbox-sharing.json'), 'utf8')), en = read('en'), vars = s => (s.match(/\{\w+\}/g) ?? []).sort();
  for (const l of ['de', 'ar']) { const words = read(l); assert.deepEqual(Object.keys(words), Object.keys(en)); for (const k of Object.keys(en)) assert.deepEqual(vars(words[k]), vars(en[k]), `${l} ${k}`); }
});
