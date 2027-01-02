require('./load.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('../node_modules/react');
const { TeamPicture } = require('../src/CompanyWizard.tsx');
const { CodeChatResize } = require('../src/CodeChatResize.tsx');
const { useSetupTerminal } = require('../src/FirstRunSetup.tsx');
const { AgentFaceCard } = require('../src/AgentFaceCard.tsx');
const { BrowserWorkspace } = require('../src/BrowserWorkspace.tsx');
const { VoiceBubble } = require('../src/VoiceNote.tsx');
const { MomentsContext } = require('../src/ChatMoments.tsx');

const waiting = { request: () => new Promise(() => {}), subscribe: () => () => {} };

// The line next to the setup terminal, without the terminal itself
function SetupDivider({ client }) {
  const terminal = useSetupTerminal(client), pane = terminal.pane();
  React.useEffect(() => terminal.type('Example tool', 'example'), []);
  return pane && React.createElement('div', { className: 'setup', style: terminal.shell.style }, pane.props.children[0]);
}

// A window that runs in one direction, with one part of the app in it
async function open(t, direction, element, part = '[role="separator"]', prepare = () => {}) {
  const { JSDOM } = require('../../backend/node_modules/jsdom');
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://127.0.0.1/' }), before = {};
  for (const [k, v] of Object.entries({ window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, requestAnimationFrame: () => 0, cancelAnimationFrame() {}, ResizeObserver: class { observe() {} disconnect() {} }, MutationObserver: dom.window.MutationObserver, getComputedStyle: () => ({ direction }), IS_REACT_ACT_ENVIRONMENT: true })) { before[k] = global[k]; global[k] = v; }
  dom.window.getComputedStyle = () => ({ direction });
  dom.window.innerWidth = 1000;
  prepare(dom.window);
  Object.assign(dom.window.HTMLElement.prototype, { setPointerCapture() {}, releasePointerCapture() {}, hasPointerCapture: () => true });
  const { createRoot } = require('../node_modules/react-dom/client'), root = createRoot(document.getElementById('root'));
  t.after(async () => { await React.act(async () => root.unmount()); Object.assign(global, before); dom.window.close(); });
  await React.act(async () => root.render(element));
  await React.act(async () => {});
  const line = document.querySelector(part);
  return {
    drag: (from, to) => React.act(async () => { for (const [type, x] of [['pointerdown', from], ['pointermove', to], ['pointerup', to]]) line.dispatchEvent(new dom.window.MouseEvent(type, { bubbles: true, clientX: x })); }),
    press: key => React.act(async () => { line.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key, bubbles: true })); }),
  };
}

for (const [direction, first] of [['ltr', 1], ['rtl', -1]]) {
  test(`team picture, ${direction}: the line between two departments follows the mouse and the arrow keys`, async t => {
    const shares = ['Sales', 'Support'].map(name => ({ department: name.toLowerCase(), departmentLabel: name, count: 5 })), moves = [];
    const page = await open(t, direction, React.createElement(TeamPicture, { shares, onMove: (left, right, counts) => moves.push(counts) }));
    Object.defineProperty(document.querySelector('.ag-team-picture'), 'clientWidth', { value: 500 });
    await page.drag(250, 350); await page.press('ArrowRight'); await page.press('ArrowLeft');
    // Two people fit in 100 of 500 pixels. To the right, the first department grows from left to right and shrinks from right to left.
    assert.deepEqual(moves, [[5 + 2 * first, 5 - 2 * first], [5 + first, 5 - first], [5 - first, 5 + first]]);
  });

  test(`code chat, ${direction}: the chat ends where the mouse is, and the arrow keys move its edge the same way`, async t => {
    const page = await open(t, direction, React.createElement('div', { className: 'page-chat' }, React.createElement(CodeChatResize, { onResize() {} })));
    const chat = document.querySelector('.page-chat'), width = () => chat.style.getPropertyValue('--code-chat-width');
    chat.getBoundingClientRect = () => ({ width: 400 });
    await page.drag(600, 640); assert.equal(width(), direction === 'rtl' ? '640px' : '360px');
    await page.press('ArrowRight'); assert.equal(width(), `${400 - 24 * first}px`);
    await page.press('ArrowLeft'); assert.equal(width(), `${400 + 24 * first}px`);
  });

  test(`setup terminal, ${direction}: the terminal ends where the mouse is, and the arrow keys move its edge the same way`, async t => {
    const page = await open(t, direction, React.createElement(SetupDivider, { client: waiting }));
    const width = () => Number(document.querySelector('[role="separator"]').getAttribute('aria-valuenow'));
    assert.equal(width(), 520);
    await page.drag(480, direction === 'rtl' ? 560 : 440); assert.equal(width(), 560);
    await page.press('ArrowRight'); assert.equal(width(), 560 - 20 * first);
    await page.press('ArrowLeft'); assert.equal(width(), 560);
  });

  test(`avatar, ${direction}: its corner follows the mouse and the arrow keys`, async t => {
    const state = { conversations: [], activeId: null, agentId: 'a', runId: null, agents: [{ id: 'a', name: 'Sara' }] };
    const controller = { subscribe: () => () => {}, getSnapshot: () => state };
    const page = await open(t, direction, React.createElement(AgentFaceCard, { client: waiting, controller, onAvatarSettings() {} }), '.panel-avatar-resize');
    const size = () => Number(document.querySelector('.panel-avatar-resize').getAttribute('aria-valuenow'));
    document.querySelector('.panel-avatar-square').getBoundingClientRect = () => ({ width: 200 });
    await page.drag(300, 300 + 40 * first); assert.equal(size(), 240, 'outwards is bigger');
    await page.press('ArrowRight'); assert.equal(size(), 240 + 16 * first);
    await page.press('ArrowLeft'); assert.equal(size(), 240);
  });

  test(`voice message, ${direction}: a click plays from where you click`, async t => {
    const heard = [], before = global.Audio;
    global.Audio = class { duration = 10; paused = false; pause() {} set currentTime(v) { heard.push(v); } get currentTime() { return heard.at(-1) ?? 0; } };
    t.after(() => { global.Audio = before; });
    const client = { request: async () => ({ status: 200, body: { voice: { type: 'audio/webm', data: 'AAAA' } } }), subscribe: () => () => {} };
    await open(t, direction, React.createElement(MomentsContext.Provider, { value: { client, conversationId: 'c' } }, React.createElement(VoiceBubble, { id: 'v', seconds: 10, from: 'owner' })), '.voice-wave');
    const wave = document.querySelector('.voice-wave'); wave.getBoundingClientRect = () => ({ left: 100, width: 200 });
    await React.act(async () => { wave.dispatchEvent(new window.MouseEvent('click', { bubbles: true, clientX: 150 })); });
    assert.deepEqual(heard, [direction === 'rtl' ? 7.5 : 2.5]);
  });

  test(`Browser, ${direction}: the developer tools beside the page end where the mouse is`, async t => {
    const asked = [], tab = { id: 'x', agentId: 'owner', title: 'Example', url: 'https://example.com/', devtools: { side: 'right', size: 0.4 } };
    const client = { subscribe: () => () => {}, request: async ({ body }) => { asked.push(body); return { status: 200, body: body?.action === 'state' ? { active: 'x', tabs: [tab], agents: [] } : {} }; } };
    const page = await open(t, direction, React.createElement(BrowserWorkspace, { client, active: true }), '.browser-dock-line', w => { w.dproApp = { browserLayout() {} }; });
    document.querySelector('.browser-content').getBoundingClientRect = () => ({ left: 200, right: 1000, top: 0, bottom: 600, width: 800, height: 600 });
    await page.drag(600, direction === 'rtl' ? 440 : 760);
    assert.equal(asked.findLast(x => x?.action === 'devtools-dock')?.size, 0.3);
  });
}
