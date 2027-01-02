// Inbox: a sign-out empties the page, nothing is sent before the receiver is known, and late answers stay where they belong.
require('./load.cjs');
const {test} = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const {JSDOM} = require('../../backend/node_modules/jsdom');
const dom = new JSDOM('<!doctype html><html><body></body></html>', {url: 'http://localhost/'});
Object.assign(globalThis, {window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Node: dom.window.Node, Event: dom.window.Event, MouseEvent: dom.window.MouseEvent, KeyboardEvent: dom.window.KeyboardEvent, IS_REACT_ACT_ENVIRONMENT: true});
Object.defineProperty(globalThis, 'navigator', {configurable: true, value: dom.window.navigator});
const React = require('../node_modules/react'), {act} = React, {createRoot} = require('../node_modules/react-dom/client');
const C = require('../src/inbox-client.ts'), {InboxSection} = require('../src/InboxSection.tsx'), {InboxTasks} = require('../src/InboxTasks.tsx'), {TaskApproval} = require('../src/PersonTaskApproval.tsx');

const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };
const late = () => { let done; const promise = new Promise(r => { done = r; }); return {promise, done}; };
const fail = code => () => { throw Error(code); };
const sara = {id: 'friend:GR-A', kind: 'friend', peer: {type: 'friend', publicId: 'GR-A', name: 'sara', agent: null}, as: null, readOnly: false, last: {text: 'hello', direction: 'out', state: 'delivered', at: 1}, unread: 0};
const omar = {...sara, id: 'friend:GR-B', peer: {...sara.peer, publicId: 'GR-B', name: 'omar'}, last: null};
const friend = (linkId, publicId, nickname) => ({linkId, person: {publicId, nickname}, linkedAt: 1, computers: [{publicKey: 'k', presence: 'online', main: true}]});
const setup = (...names) => ({projects: names.map((name, i) => ({id: 'p' + (i + 1), name})), suggestedProjectId: null, rules: []});
const task = (id, text) => ({id, direction: 'in', linkId: 'l1', person: {publicId: 'GR-A', name: 'sara'}, text, state: 'waiting', answer: '', sessionId: null, createdAt: 1});

function service(account, answers = {}) {
  const calls = [], state = {connected: true, resume: 'account_sign_in_required', answers: {
    inbox: () => ({threads: [sara, omar], unread: 0}), 'inbox-messages': () => ({messages: [], more: null}), list: () => ({people: [friend('l1', 'GR-A', 'sara'), friend('l2', 'GR-B', 'omar')], blocked: []}),
    tasks: () => ({tasks: []}), 'task-setup': () => setup(), main: () => ({state: 'set', here: true}), ...answers}};
  const client = {request: async r => {
    if (r.method === 'GET') return {status: 200, body: {configured: true, connected: state.connected, active: state.connected, accountReached: true, mapping: {accountId: account}, view: state.connected ? {deviceStatus: 'approved', devices: []} : null}};
    if (r.path.endsWith('/resume')) return {status: 409, body: {code: state.resume}};
    calls.push(r.body);
    try { return {status: 200, body: await (state.answers[r.body.action] ?? (() => ({})))(r.body)}; } catch (e) { return {status: 409, body: {code: e.message}}; }
  }};
  return {client, state, of: action => calls.filter(c => c.action === action)};
}
async function mount(t, element) {
  const box = document.createElement('div'); document.body.append(box);
  const root = createRoot(box);
  t.after(async () => { await act(async () => root.unmount()); box.remove(); });
  await act(async () => { root.render(element); }); await settle();
  return {box, show: async e => { await act(async () => { root.render(e); }); await settle(); },
    button: text => [...box.querySelectorAll('button')].find(b => b.textContent.trim() === text),
    press: async b => { assert.ok(b, 'it is there'); await act(async () => { b.click(); }); await settle(); }};
}
const page = (s, more = {}) => React.createElement(InboxSection, {client: s.client, active: true, onOpenOrbit() {}, onOpenComputers() {}, ...more});
const row = (ui, i) => ui.box.querySelectorAll('.inbox-row')[i], field = ui => ui.box.querySelector('.inbox-compose textarea');
const type = (el, text) => act(async () => { const proto = el.tagName === 'INPUT' ? dom.window.HTMLInputElement : dom.window.HTMLTextAreaElement; Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, text); el.dispatchEvent(new dom.window.Event('input', {bubbles: true})); });
const readAgain = async () => { await act(async () => { window.dispatchEvent(new dom.window.Event('girru:account-retry')); }); await settle(); };

test('a sign-out empties the page, also when the same account signs in again', async t => {
  const s = service('out-1'), ui = await mount(t, page(s));
  await ui.press(row(ui, 0)); await type(field(ui), 'private draft'); await ui.press(ui.button('Send a task')); assert.ok(ui.box.querySelector('[role=dialog]'));
  s.state.connected = false; await readAgain();
  assert.equal(ui.box.querySelector('.inbox-thread'), null); assert.equal(ui.box.querySelector('[role=dialog]'), null);
  s.state.connected = true; await readAgain(); await ui.press(row(ui, 0)); assert.equal(field(ui).value, '');
});

test('a lost connection is no sign-out: the thread and its draft stay', async t => {
  const s = service('lost-1'), ui = await mount(t, page(s)); s.state.resume = 'account_unreachable';
  await ui.press(row(ui, 0)); await type(field(ui), 'keep me');
  s.state.connected = false; await readAgain(); assert.ok(ui.box.querySelector('.inbox-thread')); assert.equal(field(ui), null, 'nothing can be sent meanwhile');
  s.state.connected = true; await readAgain(); assert.equal(field(ui).value, 'keep me');
});

test('the owner changes once when the sign-in ends, and an old wish is not repeated', () => {
  const client = {}, focus = {n: 1, threadId: 't'}, at = sign => ({client, visit: 1, scope: 'a', focus, sign}), on = C.nextOwner(C.nextOwner(null, at()), at('in')), out = C.nextOwner(on, at('out'));
  assert.deepEqual([on.n, C.nextOwner(on, at()).n, out.n, C.nextOwner(out, at('out')).n, C.nextOwner(out, at('in')).n], [0, 0, 1, 1, 1]);
  assert.equal(C.nextOwner(on, at('in')), on); assert.notEqual(out.focusOf, out.n); assert.equal(C.nextOwner(C.nextOwner(null, {...at(), scope: ''}), at('out')).n, 0, 'the first answer is no change');
  const back = C.nextOwner(null, at()), ended = C.nextOwner(back, at('out')), still = C.nextOwner(ended, at());
  assert.deepEqual([back.n, ended.n, still.n, C.nextOwner(still, at('out')).n], [0, 1, 1, 1], 'first seen while it reconnects, then ended: one reset');
  assert.deepEqual([undefined, null, {connected: true}, {mapping: {}, reconnect: 'failed'}, {mapping: {}, reconnect: 'ended'}, {mapping: null}].map(C.signOf), [undefined, undefined, 'in', undefined, 'out', 'out']);
});

test('nothing can be written before the friends are known', async t => {
  const wait = late(), s = service('wait-1', {list: () => wait.promise}), ui = await mount(t, page(s));
  await ui.press(row(ui, 0)); assert.ok(ui.box.querySelector('.inbox-thread')); assert.equal(field(ui), null); assert.equal(ui.button('Send a task'), undefined);
  wait.done({people: [friend('l1', 'GR-A', 'sara')]}); await settle(); assert.ok(field(ui));
});

test('a notice stays with its thread: another page’s wish clears it, and a late answer adds none', async t => {
  const wait = late(), m = {id: 'm1', direction: 'out', text: 'x', state: 'waiting', held: 'offline', at: 1};
  const s = service('notice-1', {'inbox-open': fail('account_inbox_agent_unavailable'), 'inbox-messages': b => ({messages: b.threadId === sara.id ? [m] : [], more: null}), 'inbox-cancel': () => wait.promise});
  const ui = await mount(t, page(s, {focus: {n: 1, target: {linkId: 'l1'}}})); assert.match(ui.box.textContent, /not available any more/);
  await ui.show(page(s, {focus: {n: 2, threadId: sara.id}})); assert.ok(ui.box.querySelector('.inbox-thread')); assert.doesNotMatch(ui.box.textContent, /not available any more/);
  await ui.press(ui.button('Cancel message')); assert.equal(s.of('inbox-cancel').length, 1); await ui.press(row(ui, 1));
  wait.done({cancelled: true, mayHaveArrived: false}); await settle(); assert.equal(ui.box.querySelector('.orbit-foot > p.fine-print'), null);
});

test('names and previews keep their own direction; the search follows what is typed; the back arrow turns', async t => {
  const ui = await mount(t, page(service('bidi-1'))); assert.equal(row(ui, 0).querySelector('.inbox-preview bdi').textContent, 'hello');
  await ui.press(row(ui, 0)); assert.equal(ui.box.querySelector('.inbox-target bdi').textContent, 'sara');
  const search = ui.box.querySelector('input[type=search]'); assert.equal(search.hasAttribute('dir'), false); await type(search, 'sa'); assert.equal(search.getAttribute('dir'), 'auto');
  assert.match(fs.readFileSync(path.join(__dirname, '../src/inbox.css'), 'utf8'), /\[dir="rtl"\] \.inbox-back svg\{transform:scaleX\(-1\)\}/);
});

test('a started task opens its chat only while you are still there', async t => {
  for (const stays of [true, false]) {
    const wait = late(), opened = [], s = service('task-1', {tasks: () => ({tasks: [task('t1', 'Write it')]}), 'task-setup': () => ({...setup('Guide'), suggestedProjectId: 'p1'}), allow: () => wait.promise});
    const ui = await mount(t, React.createElement(InboxTasks, {client: s.client, onOpenChat: id => opened.push(id)}));
    await ui.press(ui.button('Allow')); await ui.press(ui.button('Allow once')); assert.equal(s.of('allow').length, 1);
    if (!stays) await ui.show(null);
    wait.done({sessionId: 's1'}); await settle(); assert.deepEqual(opened, stays ? ['s1'] : []);
  }
});

const approval = (s, one, onDone = () => {}) => React.createElement(TaskApproval, {client: s.client, task: one, onDone});
const checked = ui => [...ui.box.querySelectorAll('input[type=radio]')].map(r => r.checked);

test('the project and “Always allow” are never kept for another task, nor its late refusal', async t => {
  const wait = late(), done = [], s = service('pick-1', {'task-setup': () => setup('Guide', 'Poster'), 'decline-task': async () => { await wait.promise; throw Error('account_people_wait'); }});
  const ui = await mount(t, approval(s, task('t1', 'One'), x => done.push(x))), radios = () => ui.box.querySelectorAll('input[type=radio]');
  await ui.press(radios()[1]); await ui.press(radios()[3]); assert.deepEqual(checked(ui), [false, true, false, true]);
  await ui.press(ui.button('Decline')); await ui.show(approval(s, task('t2', 'Two'), x => done.push(x)));
  assert.deepEqual(checked(ui), [false, false, true, false]); assert.equal(ui.button('Decline').disabled, false); assert.equal(ui.button('Allow once').disabled, true);
  wait.done(); await settle(); assert.equal(ui.box.querySelector('[role=status]'), null); assert.deepEqual(done, []);
});

test('two quick clicks are one answer, and nothing is reported after the form is gone', async t => {
  const wait = late(), done = [], s = service('twice-1', {'task-setup': () => setup('Guide'), 'decline-task': () => wait.promise}), ui = await mount(t, approval(s, task('t1', 'One'), x => done.push(x)));
  const no = ui.button('Decline'); await act(async () => { no.click(); no.click(); }); await settle(); assert.equal(s.of('decline-task').length, 1);
  await ui.show(null); wait.done({}); await settle(); assert.deepEqual(done, []);
});

test('a project that left: when the projects cannot be read again, none is offered until a new try works', async t => {
  const s = service('left-1', {'task-setup': () => setup('Guide'), allow: fail('account_people_project_missing')}), ui = await mount(t, approval(s, task('t1', 'One')));
  await ui.press(ui.box.querySelector('input[type=radio]')); s.state.answers['task-setup'] = fail('account_unreachable');
  await ui.press(ui.button('Allow once')); assert.doesNotMatch(ui.box.textContent, /Guide/); assert.match(ui.box.textContent, /cannot be read right now/); assert.equal(ui.button('Allow once').disabled, true);
  s.state.answers['task-setup'] = () => setup('Poster'); await ui.press(ui.button('Try again')); assert.match(ui.box.textContent, /Poster/); assert.equal(ui.button('Try again'), undefined);
});

test('an open sheet goes with its thread and its page, and does not come back', async t => {
  const s = service('sheet-1'), ui = await mount(t, page(s)), dialog = () => document.querySelector('[role=dialog]');
  for (const name of ['Send a task', 'Share your agents']) {
    await ui.press(row(ui, 0)); await ui.press(ui.button(name)); assert.ok(dialog(), name);
    await ui.press(row(ui, 1)); assert.equal(dialog(), null, name); await ui.press(row(ui, 0)); assert.equal(dialog(), null, name);
    await ui.press(ui.button(name)); assert.ok(dialog(), name);
    await ui.show(page(s, {active: false})); assert.equal(dialog(), null, name); await ui.show(page(s)); assert.equal(dialog(), null, name);
  }
});

test('no task is offered where nothing can be written', async t => {
  const ui = await mount(t, page(service('away-1', {main: () => ({state: 'set', here: false})}))); await ui.press(row(ui, 0));
  assert.ok(ui.box.querySelector('.inbox-thread')); assert.equal(ui.button('Send a task'), undefined); assert.equal(ui.button('Share your agents'), undefined);
});

test('the projects of the one before never replace the ones on screen', async t => {
  const wait = late(), old = service('old-1', {'task-setup': () => wait.promise}), now = service('new-1', {'task-setup': () => setup('New project')}), one = task('t1', 'One');
  const ui = await mount(t, approval(old, one)); await ui.show(approval(now, one)); assert.match(ui.box.textContent, /New project/);
  wait.done(setup('Old project')); await settle(); assert.match(ui.box.textContent, /New project/); assert.doesNotMatch(ui.box.textContent, /Old project/);
});
