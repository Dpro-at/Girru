// AVATAR-SETS-01: the Avatar Sets wire contract and the set sheet (boards AS1–AS4).
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('../node_modules/react');
const { renderToStaticMarkup } = require('../node_modules/react-dom/server');
const { allowedRequest } = require('../src/session.ts');
const { avatarSetsResponse, avatarSet, avatarSetPreviewPath, avatarSetInstallPath, avatarSetJobPath, avatarSetPicturePath, AVATAR_SETS_PATH } = require('../src/avatar-sets-contract.js');
const { AvatarSetCard, AvatarSetSheet, setCounts, optionOf, choiceName } = require('../src/AvatarSetSheet.tsx');

const kenney = {
  id: 'kenney-protagonists', kind: 'avatar', type: '3d-set', name: 'Kenney Protagonists', summary: 'Four bodies, five skins.', version: '1.0.0', updated: '2026-12-10',
  owner: { id: 'girru', name: 'Girru' }, maker: 'Kenney', license: 'CC0-1.0',
  source: { designer: 'Kenney', url: 'https://kenney.nl/assets/animated-characters-protagonists', license: 'CC0-1.0' }, cover: 'cover',
  abilities: { bodyMoves: true, expressions: false, mouth: false },
  characters: [
    { id: 'medium', name: 'Medium', thumb: 'medium', styles: [{ id: 'adventurer', name: 'Adventurer', thumb: 'medium-adventurer' }, { id: 'cyborg', name: 'Cyborg', thumb: 'medium-cyborg' }] },
    { id: 'small', name: 'Small', thumb: 'small', styles: [{ id: 'cyborg', name: 'Cyborg', thumb: 'small-cyborg' }] },
  ],
  options: [
    { id: 'medium-adventurer', character: 'medium', style: 'adventurer', size: 550840, clips: ['Idle', 'Walk', 'Run', 'Jump'], moves: { idle: 'Idle', walk: 'Walk', run: 'Run' } },
    { id: 'medium-cyborg', character: 'medium', style: 'cyborg', size: 600000, clips: ['Idle', 'Walk', 'Run', 'Jump'], moves: { idle: 'Idle', walk: 'Walk', run: 'Run' } },
    { id: 'small-cyborg', character: 'small', style: 'cyborg', size: 514012, clips: ['Idle', 'Walk', 'Run'], moves: { idle: 'Idle', walk: 'Walk', run: 'Run' } },
  ],
};

test('only the agreed calls pass, with the agreed bodies', () => {
  assert.equal(allowedRequest('GET', AVATAR_SETS_PATH), true);
  assert.equal(allowedRequest('GET', '/api/store/avatar-sets/kenney-protagonists'), true);
  assert.equal(allowedRequest('GET', avatarSetPicturePath('kenney-protagonists', 'medium-cyborg')), true);
  assert.equal(allowedRequest('GET', avatarSetPreviewPath('kenney-protagonists', 'medium-cyborg')), true);
  assert.equal(allowedRequest('POST', avatarSetInstallPath('kenney-protagonists', 'medium-cyborg'), {}), true);
  assert.equal(allowedRequest('POST', avatarSetInstallPath('kenney-protagonists', 'medium-cyborg'), { agentId: 'agent-1' }), true);
  assert.equal(allowedRequest('POST', avatarSetInstallPath('kenney-protagonists', 'medium-cyborg'), { agentId: 'agent-1', url: 'https://x' }), false);
  assert.equal(allowedRequest('POST', avatarSetJobPath('job_12345678'), { action: 'cancel' }), true);
  assert.equal(allowedRequest('POST', avatarSetJobPath('job_12345678'), { action: 'delete' }), false);
  for (const p of ['/api/store/avatar-sets/../secrets', '/api/store/avatar-sets/Kenney', '/api/store/avatar-sets/x/options/y/file', '/api/store/avatar-sets?x=1', '/api/store/avatar-sets/x/pictures/../../a'])
    assert.equal(allowedRequest('GET', p), false, p);
  assert.equal(allowedRequest('POST', AVATAR_SETS_PATH, {}), false);
});

test('a set passes only whole: bad options, unknown skins and missing moves drop it', () => {
  assert.equal(avatarSet(kenney).options.length, 3);
  for (const license of ['own-art', 'CC-BY-4.0']) assert.equal(avatarSet({ ...kenney, license }).license, license);
  assert.equal(avatarSet({ ...kenney, license: 'CC-BY-NC-4.0' }), null);
  assert.equal(avatarSet({ ...kenney, source: { ...kenney.source, url: 'http://kenney.nl' } }), null);
  assert.equal(avatarSet({ ...kenney, options: [{ ...kenney.options[0], style: 'skater' }] }), null);
  assert.equal(avatarSet({ ...kenney, options: [{ ...kenney.options[0], style: null }] }), null);
  assert.equal(avatarSet({ ...kenney, options: [{ ...kenney.options[0], moves: { idle: 'Idle', walk: 'Walk', run: 'Sprint' } }] }), null);
  const list = avatarSetsResponse(AVATAR_SETS_PATH, 200, { items: [kenney, { ...kenney, id: 'bad', type: '3d' }] });
  assert.deepEqual(list.items.map(s => s.id), ['kenney-protagonists']);
  assert.ok(!('extra' in avatarSetsResponse('/api/store/avatar-sets/kenney-protagonists', 200, { ...kenney, extra: 'secret' })));
  assert.throws(() => avatarSetsResponse('/api/store/avatar-sets/other', 200, kenney));
});

test('previews, jobs and errors keep their shape', () => {
  const data = Buffer.from('glTF-bytes').toString('base64');
  assert.deepEqual(avatarSetsResponse(avatarSetPreviewPath('k', 'o'), 200, { format: 'GLB', size: 10, data }), { format: 'GLB', size: 10, data });
  assert.throws(() => avatarSetsResponse(avatarSetPreviewPath('k', 'o'), 200, { format: 'GLB', size: 99, data }));
  assert.deepEqual(avatarSetsResponse(avatarSetJobPath('job_12345678'), 200, { state: 'downloading', received: 5, total: 10 }), { state: 'downloading', received: 5, total: 10 });
  assert.throws(() => avatarSetsResponse(avatarSetJobPath('job_12345678'), 200, { state: 'downloading', received: 11, total: 10 }));
  assert.deepEqual(avatarSetsResponse(avatarSetJobPath('job_12345678'), 200, { state: 'failed', code: 'weird' }), { state: 'failed', code: 'store_unavailable' });
  assert.deepEqual(avatarSetsResponse(avatarSetInstallPath('k', 'o'), 404, { code: 'not_found', path: '/secret' }), { code: 'not_found' });
});

test('counts, choices and the card read as the board says', () => {
  const set = avatarSet(kenney);
  assert.equal(setCounts(set), '2 characters · 2 skins · 3 choices');
  assert.equal(optionOf(set, 'small', 'cyborg').id, 'small-cyborg');
  assert.equal(optionOf(set, 'small', 'adventurer'), null);
  assert.equal(choiceName(set, set.options[1]), 'Medium · Cyborg');
  const client = { request: () => new Promise(() => {}) };
  const card = renderToStaticMarkup(React.createElement(AvatarSetCard, { client, set, onOpen: () => {} }));
  assert.match(card, /Kenney Protagonists/); assert.match(card, /by Kenney · CC0/); assert.match(card, /moves its body/);
});

test('the sheet: Get from the Store, Use for an agent from Settings, body moves only', () => {
  const set = avatarSet(kenney), client = { request: () => new Promise(() => {}) };
  const store = renderToStaticMarkup(React.createElement(AvatarSetSheet, { client, set, onClose() {}, onDone() {} }));
  assert.match(store, />Get</);
  assert.match(store, /No face expressions or talking mouth/);
  assert.match(store, /role="radiogroup"/);
  assert.match(store, /Medium · Adventurer · one file, 0\.5 MB/);
  const agent = renderToStaticMarkup(React.createElement(AvatarSetSheet, { client, set, agent: { id: 'agent-1', name: 'Mira' }, onClose() {}, onDone() {} }));
  assert.match(agent, />Use for Mira</);
  const installed = renderToStaticMarkup(React.createElement(AvatarSetSheet, { client, set: { ...set, installed: [{ option: 'medium-adventurer', libraryId: 'store-x' }] }, onClose() {}, onDone() {} }));
  assert.match(installed, /In your avatars/);
});

test('GenVR opens the same avatar window: sets without an agent, and a choice that is already here can be used', () => {
  const render = props => renderToStaticMarkup(React.createElement(AvatarSetSheet, { client: { request: async () => ({ status: 404, body: {} }) }, onClose() {}, onDone() {}, ...props }));
  const have = { ...kenney, installed: [{ option: 'medium-adventurer', libraryId: 'own-1' }] };
  const button = html => /<button type="button" class="primary"([^>]*)>([^<]*)</.exec(html);
  let [, attributes, words] = button(render({ set: have, useName: 'Mohamed' }));
  assert.equal(words, 'Use for Mohamed'); assert.doesNotMatch(attributes, /disabled/);
  [, attributes, words] = button(render({ set: have, useName: 'Mohamed', inUse: 'own-1' }));
  assert.equal(words, 'In use'); assert.match(attributes, /disabled/);
  const page = require('node:fs').readFileSync(require('node:path').join(__dirname, '../src/GenVRPage.tsx'), 'utf8');
  assert.match(page, /<AvatarGallery[^\n]*current=\{choosing\.current\}[^\n]*onSetDone=/, 'the window gets the avatar in use and shows sets');
});
