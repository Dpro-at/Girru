// AV18 (AVATAR-FACE-01): one agent face everywhere. Fixed sizes, the face found by id or by a unique name,
// people keep their letter, and the local bridge passes only the face picture route.
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { AgentFace, AgentFacesProvider, faceSize } = require('../src/AgentFace.tsx');
const { Avatar } = require('../src/desktop-ui.tsx');
const contract = require('../src/agent-avatar-contract.js');
const src = (f) => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');

test('sizes snap to 24, 32, 44, 72; nothing is under 24; larger stays', () => {
  assert.deepEqual([10, 16, 24, 26, 32, 40, 52, 64, 72, 120].map(faceSize), [24, 24, 24, 32, 32, 44, 72, 72, 72, 120]);
});

test('without a picture: the coloured letter at the snapped size, hidden from screen readers, with the name as tooltip', () => {
  const html = renderToStaticMarkup(React.createElement(AgentFace, { name: 'Mira', size: 18 }));
  assert.match(html, /class="dk-avatar agent-face" title="Mira" aria-hidden="true" style="[^"]*inline-size:24px;block-size:24px/);
  assert.match(html, />M<\/span>$/);
  const ring = renderToStaticMarkup(React.createElement(AgentFace, { name: 'Mira', active: true }));
  assert.match(ring, /data-active="true"/);
});

test('a name that starts with an emoji shows the whole emoji, not half of it', () => {
  const { initial } = require('../src/memory-desktop.ts');
  assert.deepEqual(['🎬 Films', '👩‍💻 Dev team', '🇫🇷 Marie', 'نورة', ' élodie', ''].map(initial), ['🎬', '👩‍💻', '🇫🇷', 'ن', 'É', '?']);
  const html = (el, props) => renderToStaticMarkup(React.createElement(el, props));
  assert.match(html(AgentFace, { name: '🎬 Films' }), />🎬<\/span>$/);
  const { BrowserStart } = require('../src/BrowserStart.tsx'), { BookmarksBar } = require('../src/BrowserBookmarks.tsx');
  const link = { id: 'a', name: '🎬 Films', url: 'https://example.com/' }, nothing = () => {};
  assert.match(html(BrowserStart, { view: { searchEngine: 'google', showShortcuts: true, shortcuts: [link] }, onOpen: nothing, onSave: async () => true }), /class="browser-start-icon" data-letter="true"[^>]*>🎬</);
  assert.match(html(BookmarksBar, { view: { bar: [{ ...link, type: 'link' }], other: [], showBar: true }, onSave: async () => true, onOpen: nothing, onAddToStart: nothing, onHide: nothing }), /class="bm-icon" data-letter="true"[^>]*>🎬</);
});

test('Avatar is the same face; a person never takes an agent’s picture even with the same name', () => {
  const team = [{ id: 'a1', name: 'Robin' }];
  const wrap = (el) => renderToStaticMarkup(React.createElement(AgentFacesProvider, { client: null, agents: team }, el));
  assert.match(wrap(React.createElement(Avatar, { name: 'Robin' })), /agent-face/);
  assert.match(wrap(React.createElement(Avatar, { name: 'Robin', person: true })), />R<\/span>$/);
});

test('the bridge passes GET /avatar/face only, and its answer must be a picture with a crop', () => {
  assert.equal(contract.allowedAvatar('GET', '/api/agents/main-agent/avatar/face'), true);
  assert.equal(contract.allowedAvatar('GET', '/api/agents/main-agent/avatar/face?x=1'), false);
  assert.equal(contract.allowedAvatar('POST', '/api/agents/main-agent/avatar/face', {}), false);
  const ok = contract.avatarResponse('/api/agents/main-agent/avatar/face', 200, { version: '1765000000000-0a1b2c3d', type: 'image/png', data: 'iVBORw0K', crop: 'head', extra: 1 });
  assert.deepEqual(ok, { version: '1765000000000-0a1b2c3d', type: 'image/png', data: 'iVBORw0K', crop: 'head' });
  assert.throws(() => contract.avatarResponse('/api/agents/main-agent/avatar/face', 200, { version: '1765000000000-0a1b2c3d', type: 'image/png', data: 'iVBORw0K', crop: 'feet' }));
  assert.equal(contract.avatarResponse('/api/agents/main-agent/avatar/face', 404, { code: 'no_avatar' }).code, 'no_avatar');
});

test('the faces are provided once for the whole window, owners only', () => {
  assert.match(src('SignedInShell.tsx'), /<AgentFacesProvider client=\{owner\?client:null\} agents=\{chatState\?\.agents\?\?NO_FACES\}>/);
});

test('faces from 32 px up move; only 24 stays still; the moving face fills its circle even inside a grid', () => {
  const s = src('AgentFace.tsx');
  assert.match(s, /const moving = !!face && faceSize\(size\) >= 32 && !!client && !!id;/);
  assert.match(s, /if \(moving\) return <span className=\{`\$\{cls\} agent-face-live`\}/);
  assert.match(s, /<AvatarFace client=\{client!\} agentId=\{id!\} name=\{name\} size=\{s\} view="head" talking="voice"/);
  assert.match(src('styles.css'), /\.agent-face-live > \.avatar-face \{ position:absolute !important; inset:0;/);
});
