// AV20 (AVATAR-RANDOM-01): "Pick at random" chooses only usable gallery avatars of the chosen side, group or set,
// never the one in use (unless nothing else is left), puts the pick in use as a new version with Undo, and a
// "Try again" forgets the try it replaces. Throwaway data folder, Store off, no network.
// Run: node --import tsx --test test/avatar-random.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const root = realpathSync(mkdtempSync(join(tmpdir(), 'avatar-random-')));
process.env.AGENT_PLAYER_DATA_DIR = root;
process.env.HOME = root;
process.env.GIRRU_STORE_REPO = 'off';
process.env.DATABASE_PATH = join(root, 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
const av = await import('../src/services/agent-avatar.ts');
const lib = await import('../src/services/avatar-library.ts');
const rnd = await import('../src/services/avatar-random.ts');
test.after(() => fs.rm(root, { recursive: true, force: true }));

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('fake png body')]);
async function put(id, extra = {}) {
  const dir = join(lib.libraryRoot(), id);
  await fs.mkdir(join(dir, 'layers'), { recursive: true });
  await fs.writeFile(join(dir, 'avatar.json'), JSON.stringify({ schema: 1, id, kind: 'avatar', type: '2d-layers', name: id.toUpperCase(), gender: 'girl', framing: 'half-body', style: 'painted-3d', ...extra }));
  await fs.writeFile(join(dir, 'cover.png'), PNG);
  for (const l of ['body', 'face', 'eyes_open', 'eyes_closed', 'mouth_closed', 'mouth_half', 'mouth_open']) await fs.writeFile(join(dir, 'layers', `${l}.png`), PNG);
}
const item = (id, extra = {}) => ({ id, name: id, summary: '', version: '1', updated: null, maker: '', type: '2d-layers', gender: 'girl', framing: 'head', style: 'painted-3d', madeWithAI: false, expressions: [], usable: true, ...extra });

test('the choice is checked: side, group or set (not both), exclude ids', () => {
  assert.deepEqual(rnd.randomWhere({}), { side: 'any', group: null, set: null, exclude: [] });
  assert.equal(rnd.randomWhere({ side: '3d', group: 'pixel-3d' }).group, 'pixel-3d');
  for (const bad of [{ side: '4d' }, { group: 'all' }, { set: '../x' }, { group: 'yours', set: 'crew' }, { exclude: 'mira' }, { exclude: ['Bad Id'] }])
    assert.throws(() => rnd.randomWhere(bad), e => e instanceof av.AvatarError && e.status === 400);
});

test('the pool follows the gallery groups and leaves out what cannot be used now', () => {
  const all = [item('noor'), item('mine', { own: true, type: '2d-picture' }), item('robot', { type: '3d', style: 'pixel', body: 'robot' }),
    item('warrior', { type: '3d', style: 'anime', body: 'warrior' }), item('crew-a', { type: '3d', own: true, fromSet: { id: 'crew', name: 'Crew' } }),
    item('recipe', { type: '3d', own: true, usable: false })];
  const ids = w => rnd.randomPool(all, { side: 'any', group: null, set: null, ...w }).map(a => a.id);
  assert.deepEqual(ids({}), ['noor', 'mine', 'robot', 'warrior', 'crew-a']);
  assert.deepEqual(ids({ side: '2d' }), ['noor', 'mine']);
  assert.deepEqual(ids({ side: '3d' }), ['robot', 'warrior', 'crew-a']);
  assert.deepEqual(ids({ group: 'ready-made' }), ['noor']);
  assert.deepEqual(ids({ group: 'yours' }), ['mine', 'crew-a']);
  assert.deepEqual(ids({ group: 'pixel-3d' }), ['robot']);
  assert.deepEqual(ids({ group: 'smooth-3d' }), ['warrior']);
  assert.deepEqual(ids({ set: 'crew' }), ['crew-a']);
  assert.deepEqual(ids({ side: '2d', group: 'pixel-3d' }), []);
});

test('a pick avoids excluded ids unless nothing else is left', () => {
  const pool = [item('a'), item('b')];
  for (let i = 0; i < 20; i++) assert.equal(rnd.pickFrom(pool, ['a']).id, 'b');
  assert.equal(rnd.pickFrom([item('a')], ['a']).id, 'a');
  assert.equal(rnd.pickFrom([], []), null);
});

test('use_random puts a pick in use with Undo, never the same twice in a row, and Try again forgets the try', async () => {
  await put('mira'); await put('noor');
  const first = await rnd.useRandomAvatar('agent-r', { side: '2d' });
  assert.equal(first.previous, null);
  assert.equal(first.avatar.side, '2d');
  assert.equal(first.avatar.group, 'ready-made');
  assert.equal(first.version.info.source, first.avatar.id);
  const again = await rnd.useRandomAvatar('agent-r', { side: '2d', replace: first.version.id });
  assert.notEqual(again.avatar.id, first.avatar.id);
  assert.equal('previous' in again, false);
  assert.equal(again.status.current.id, again.version.id);
  assert.equal(again.status.versions.some(v => v.id === first.version.id), false); // the replaced try is forgotten
  // Undo after the tries = back to no avatar.
  const undone = await av.removeAvatar('agent-r');
  assert.equal(undone.status.current, null);
});

test('3D groups pick GenVR bodies; an empty choice says nothing_to_pick', async () => {
  const r = await rnd.useRandomAvatar('agent-3d', { side: '3d', group: 'pixel-3d' });
  assert.equal(r.avatar.group, 'pixel-3d');
  assert.equal(r.version.kind, 'model');
  await assert.rejects(rnd.useRandomAvatar('agent-3d', { set: 'no-such-set' }), { code: 'nothing_to_pick' });
  await assert.rejects(rnd.useRandomAvatar('agent-3d', { side: '2d', group: 'yours' }), { code: 'nothing_to_pick' });
  await assert.rejects(rnd.useRandomAvatar('agent-3d', { replace: 'nope' }), { code: 'invalid_version' });
});
