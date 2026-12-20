// AVATAR-2D-MOTION-01: the 2D motion catalogue, the wire contract, the gallery's collection cards and the engine's
// rule that Store packages stay data (no script ever comes from an avatar).
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const React = require('../node_modules/react');
const { renderToStaticMarkup } = require('../node_modules/react-dom/server');
const { allowedRequest } = require('../src/session.ts');
const { avatarResponse } = require('../src/agent-avatar-contract.js');
const cat = require('../src/avatar-motion/catalog.ts');

test('the catalogue has every character and move of the approved inventory', () => {
  assert.equal(cat.COLLECTIONS.shapes.options.length, 100);
  assert.equal(cat.COLLECTIONS['stick-figures'].options.length, 100);
  assert.equal(cat.COLLECTIONS['ascii-souls'].options.length, 100);
  for (const c of Object.values(cat.COLLECTIONS)) assert.equal(new Set(c.options.map(o => o[0])).size, c.options.length);
  assert.equal(cat.motionsOf({ engine: 'shapes', character: 'shape-circle' }).length, 100);
  assert.equal(cat.motionsOf({ engine: 'stick-figures', character: 'stick-pip' }).length, 100);
  assert.equal(cat.motionsOf({ engine: 'painted', character: 'rin' }).length, 20);
  assert.equal(cat.motionsOf({ engine: 'painted', character: 'maple' })[2].id, 'wink');
  assert.equal(cat.motionsOf({ engine: 'painted', character: 'rin' })[2].id, 'peace');
  assert.deepEqual(cat.motionsOf({ engine: 'ascii-souls', character: 'ascii-atom' }), []);
  assert.equal(cat.characterIndex({ engine: 'shapes', character: 'shape-circle' }), 0);
  assert.equal(cat.characterIndex({ engine: 'shapes', character: 'shape-newer' }), -1);
  assert.equal(cat.characterIndex({ engine: 'painted', character: 'maple' }), 1);
  assert.equal(cat.RIG_PARTS.length, 24);
});

test('the move follows the agent: by hand, then talking, then the feeling, then work, else idle', () => {
  const s = { engine: 'shapes', character: 'shape-circle' }, slot = id => cat.motionSlot(s, id);
  assert.equal(cat.pickMotion(s, {}), 0);
  assert.equal(cat.pickMotion(s, { working: true }), slot('thinking'));
  assert.equal(cat.pickMotion(s, { mood: 'happy', working: true }), slot('happy'));
  assert.equal(cat.pickMotion(s, { speaking: true, mood: 'sad' }), slot('talking'));
  assert.equal(cat.pickMotion(s, { manual: 'rain-walk', speaking: true }), slot('rain-walk'));
  assert.equal(cat.pickMotion(s, { manual: 'no-such-move' }), 0);
  const rin = { engine: 'painted', character: 'rin' };
  assert.equal(cat.pickMotion(rin, { speaking: true }), cat.motionSlot(rin, 'talk'));
  assert.equal(cat.pickMotion(rin, { mood: 'thinking' }), cat.motionSlot(rin, 'think'));
  assert.equal(cat.voiceOnly({ engine: 'ascii-souls', character: 'ascii-atom' }), true);
  assert.equal(cat.voiceOnly(s), false);
});

test('contract: the motion action, and motion fields pass back only when they are valid', () => {
  const p = '/api/agents/agent-1/avatar';
  assert.equal(allowedRequest('POST', p, { action: 'motion', motion: 'rain-walk', seconds: 5 }), true);
  assert.equal(allowedRequest('POST', p, { action: 'motion', motion: null }), true);
  assert.equal(allowedRequest('POST', p, { action: 'motion', motion: 'Rain Walk' }), false);
  assert.equal(allowedRequest('POST', p, { action: 'motion', motion: 'dance', extra: 1 }), false);
  const e = avatarResponse('/api/agents/agent-1/avatar/expression', 200, { expression: null, until: null, gesture: null, gestureUntil: null, motion: 'dance', motionUntil: '2026-12-16T00:00:00.000Z' });
  assert.equal(e.motion, 'dance');
  const lib = avatarResponse('/api/avatar-library', 200, { avatars: [
    { id: 'shape-circle', name: 'Circle', type: '2d-layers', usable: true, expressions: [], motion: { engine: 'shapes', character: 'shape-circle', speech: 'mouth' }, collection: { id: 'shapes', name: 'Shapes' } },
    { id: 'odd', name: 'Odd', type: '2d-layers', usable: true, expressions: [], motion: { engine: 'script', character: 'x' }, collection: { id: 'Bad Id', name: 'x' } }] });
  assert.deepEqual(lib.avatars[0].motion, { engine: 'shapes', character: 'shape-circle', speech: 'mouth' });
  assert.deepEqual(lib.avatars[0].collection, { id: 'shapes', name: 'Shapes' });
  assert.equal(lib.avatars[1].motion, undefined);
  assert.equal(lib.avatars[1].collection, undefined);
});

test('the gallery shows one card per collection, its characters in the collection order', () => {
  const { motionCollections, inCollection, MotionSetCard } = require('../src/avatar-motion/MotionSetSheet.tsx');
  const item = (id, engine) => ({ id, name: id, usable: true, motion: { engine, character: id }, collection: { id: engine, name: engine === 'shapes' ? 'Shapes' : 'ASCII Souls' } });
  const items = [item('shape-triangle', 'shapes'), item('shape-circle', 'shapes'), item('ascii-atom', 'ascii-souls'), { id: 'rin', name: 'Rin', usable: true, motion: { engine: 'painted', character: 'rin' } }, { id: 'mira', name: 'Mira', usable: true }];
  const sets = motionCollections(items);
  assert.deepEqual(sets.map(s => [s.id, s.items.map(x => x.id)]), [['shapes', ['shape-circle', 'shape-triangle']], ['ascii-souls', ['ascii-atom']]]);
  assert.deepEqual(items.filter(x => !inCollection(x)).map(x => x.id), ['rin', 'mira']);
  const html = renderToStaticMarkup(React.createElement(MotionSetCard, { set: sets[0], cover: x => React.createElement('i', null, x.id), onOpen() {} }));
  assert.match(html, /Shapes/);
  assert.match(html, /2 characters · 100 moves each/);
});

test('the engine is app code: no network, no eval, no Store script; Store files stay pictures', () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/avatar-motion/engine.js'), 'utf8');
  for (const bad of [/\bfetch\(/, /XMLHttpRequest/, /\beval\(/, /new Function\(/, /import\(/, /localStorage/, /document\.cookie/]) assert.doesNotMatch(src, bad);
  assert.doesNotMatch(src, /data:audio\//, 'the demo voice sample is not shipped');
  assert.doesNotMatch(src, /\.\.\/painted\//, 'the private painted sheets are never loaded');
  const store = fs.readFileSync(path.join(__dirname, '../../backend/src/services/store-avatars.ts'), 'utf8');
  assert.match(store, /const AVATAR_FILE = \/\^\(\?:avatar\\\.json\|cover/);
  assert.doesNotMatch(store.match(/const AVATAR_FILE = [^\n]+/)[0], /\.(?:m?js|html|svg)\b/);
});

test('a painted rig reaches the face: its parts pass the wire contract and the picture route', () => {
  const c = require('../src/agent-avatar-contract.js');
  assert.deepEqual([...c.AVATAR_RIG_PARTS], cat.RIG_PARTS.map(p => `rig_${p}`));
  for (const p of c.AVATAR_RIG_PARTS) assert.ok(c.AVATAR_PARTS.includes(p), p);
  const back = fs.readFileSync(path.join(__dirname, '../../backend/src/services/agent-avatar.ts'), 'utf8');
  assert.ok(back.includes("export const RIG_PARTS = ['face', 'coat', 'hand_peace', 'hand_open', 'arm_left', 'arm_right', 'leg_left', 'leg_right', 'eye_left', 'eye_right', 'laugh', 'speak',"), 'the backend keeps the same rig list');
  const version = { id: '1797377273744-28ce5fbf', kind: 'layers', label: 'Rin', createdAt: '2026-12-15T23:27:53.963Z', parts: ['body', 'rig_face', 'rig_mouth_8', 'rig_nope'] };
  const id = 'agent-1797376941821-74ff0f';
  const shown = avatarResponse(`/api/agents/${id}/avatar`, 200, { current: version, versions: [version], forgotten: [] });
  assert.deepEqual(shown.current.parts, ['body', 'rig_face', 'rig_mouth_8']);
  assert.ok(allowedRequest('GET', `/api/agents/${id}/avatar/picture?version=${version.id}&part=rig_mouth_8`));
  assert.ok(!allowedRequest('GET', `/api/agents/${id}/avatar/picture?version=${version.id}&part=rig_nope`));
});

test('ASCII ink is darkened only on light stages and keeps a transparent canvas', () => {
  const css = fs.readFileSync(path.join(__dirname, '../src/avatar-motion/engine.css'), 'utf8');
  const rule = css.split('.avatar-motion[data-engine="ascii-souls"] .gm-engine .stage:not(.dark) #world {')[1]?.split('}')[0];
  assert.ok(rule);
  const factor = Number(rule.match(/brightness\(([\d.]+)\)/)?.[1]);
  assert.ok(factor > 0 && factor <= 0.46);
  assert.doesNotMatch(rule, /background/);
});

test('Store preview uses installed collections independently of the optional 3D catalogue', () => {
  const { previewCollections } = require('../src/AvatarSetsPlace.tsx');
  const item = (id, engine) => ({ id, name: id, usable: true, motion: { engine, character: id }, collection: { id: engine, name: engine } });
  const entries = [item('shape-circle', 'shapes'), item('rin', 'painted'), item('maple', 'painted'), { ...item('ascii-atom', 'ascii-souls'), store: true }];
  assert.deepEqual(previewCollections(entries).map(g => [g.id, g.items.length]), [['shapes', 1], ['painted', 2]]);
  assert.deepEqual(previewCollections([]), []);
});

test('preview rigs accept only fixed painted characters and complete image sets', () => {
  const c = require('../src/agent-avatar-contract.js');
  const path = '/api/avatar-library/rin/rig';
  assert.ok(allowedRequest('GET', path));
  assert.ok(allowedRequest('GET', '/api/avatar-library/maple/rig'));
  assert.ok(!allowedRequest('POST', path));
  assert.ok(!allowedRequest('GET', path + '?part=face'));
  assert.ok(!allowedRequest('GET', '/api/avatar-library/unknown/rig'));
  const images = Object.fromEntries(c.AVATAR_RIG_PARTS.map(k => [k, 'YQ==']));
  const out = c.avatarResponse(path, 200, { images: { ...images, extra: 'ignored' } });
  assert.equal(Object.keys(out.images).length, 24);
  assert.equal(out.images.rig_face, 'data:image/webp;base64,YQ==');
  assert.throws(() => c.avatarResponse(path, 200, { images: {} }));
});
