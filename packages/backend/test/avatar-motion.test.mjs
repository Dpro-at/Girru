// AVATAR-2D-MOTION-01: 2D motion avatars (Shapes, Stick Figures, ASCII Souls, painted Rin and Maple) in the library.
// Run: node --import tsx --test test/avatar-motion.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const root = realpathSync(mkdtempSync(join(tmpdir(), 'avatar-motion-')));
process.env.AGENT_PLAYER_DATA_DIR = root;
process.env.HOME = root;
process.env.DATABASE_PATH = join(root, 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
process.env.GIRRU_STORE_REPO = 'off';
const av = await import('../src/services/agent-avatar.ts');
const lib = await import('../src/services/avatar-library.ts');
const rnd = await import('../src/services/avatar-random.ts');
test.after(() => fs.rm(root, { recursive: true, force: true }));

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('fake png body')]);
const manifest = (id, extra = {}) => ({ schema: 1, id, kind: 'avatar', type: '2d-layers', name: { en: id }, gender: 'none', framing: 'full-body', style: 'flat-2d', expressions: [], ...extra });
async function put(id, m, layers) {
  const dir = join(lib.libraryRoot(), id);
  await fs.mkdir(join(dir, 'layers'), { recursive: true });
  await fs.writeFile(join(dir, 'avatar.json'), JSON.stringify(m));
  await fs.writeFile(join(dir, 'cover.png'), PNG);
  for (const l of layers) await fs.writeFile(join(dir, 'layers', `${l}.png`), PNG);
}
const KIT = ['body', 'face', 'eyes_open', 'eyes_closed', 'mouth_closed', 'mouth_half', 'mouth_open'];

test('the motion block is read only when it is exactly an engine and a character', () => {
  assert.deepEqual(av.motionSpec({ engine: 'shapes', character: 'shape-circle' }), { engine: 'shapes', character: 'shape-circle', speech: 'mouth' });
  assert.equal(av.motionSpec({ engine: 'ascii-souls', character: 'ascii-atom' }).speech, 'voice-only');
  assert.equal(av.motionSpec({ engine: 'painted', character: 'rin', speech: 'voice-only' }).speech, 'voice-only');
  for (const bad of [null, [], 'shapes', { engine: 'script', character: 'x' }, { engine: 'shapes', character: '../x' }, { engine: 'shapes', character: 'a', code: 'alert(1)' }, { engine: 'shapes', character: 'a', speech: 'loud' }])
    assert.equal(av.motionSpec(bad), null, JSON.stringify(bad));
  assert.deepEqual(av.collectionOf({ id: 'shapes', name: ' Shapes\n' }), { id: 'shapes', name: 'Shapes' });
  assert.equal(av.collectionOf({ id: 'Shapes!', name: 'x' }), null);
  assert.equal(av.collectionOf({ id: 'shapes', name: '' }), null);
});

test('the rig pictures are kit parts; unknown names are still dropped', () => {
  assert.equal(av.layerPart('rig_face.webp'), 'rig_face');
  assert.equal(av.layerPart('rig_mouth_8.webp'), 'rig_mouth_8');
  assert.equal(av.layerPart('rig_mouth_9.webp'), null);
  assert.equal(av.RIG_PARTS.length, 24);
});

test('library: a motion avatar keeps its engine and collection; an own upload or a picture never gets one', async () => {
  await put('shape-circle', manifest('shape-circle', { motion: { engine: 'shapes', character: 'shape-circle' }, collection: { id: 'shapes', name: 'Shapes' } }), KIT);
  await put('ascii-atom', manifest('ascii-atom', { style: 'pixel', motion: { engine: 'ascii-souls', character: 'ascii-atom', speech: 'voice-only' }, collection: { id: 'ascii-souls', name: 'ASCII Souls' } }), ['body']);
  await put('mira', manifest('mira', { gender: 'girl' }), KIT);
  await put('pic', manifest('pic', { type: '2d-picture', motion: { engine: 'shapes', character: 'shape-circle' } }), []);
  const all = await lib.listLibrary();
  const circle = all.find(a => a.id === 'shape-circle');
  assert.deepEqual(circle.motion, { engine: 'shapes', character: 'shape-circle', speech: 'mouth' });
  assert.deepEqual(circle.collection, { id: 'shapes', name: 'Shapes' });
  assert.equal(all.find(a => a.id === 'mira').motion, undefined);
  assert.equal(all.find(a => a.id === 'pic').motion, undefined);
});

test('using one: the version carries the motion; a voice-only drawing is not reported as missing a face', async () => {
  const r = await lib.useLibraryAvatar('agent-m', 'shape-circle');
  assert.deepEqual(r.version.info.motion, { engine: 'shapes', character: 'shape-circle', speech: 'mouth' });
  assert.deepEqual(r.version.info.collection, { id: 'shapes', name: 'Shapes' });
  const a = await lib.useLibraryAvatar('agent-a', 'ascii-atom');
  assert.equal(a.version.info.motion.speech, 'voice-only');
  assert.deepEqual(a.version.missing, []);
  // The same body-only kit without the motion block still says what it lacks (old behaviour unchanged).
  await put('plain-body', manifest('plain-body'), ['body']);
  const p = await lib.useLibraryAvatar('agent-p', 'plain-body');
  assert.ok(p.version.missing.length > 0);
});

test('a move is shown for 1–60 s, then automatic again; only plain ids', () => {
  assert.deepEqual(av.motionNow('agent-m'), { motion: null, motionUntil: null });
  const r = av.showMotion('agent-m', 'rain-walk', 5);
  assert.equal(r.motion, 'rain-walk');
  assert.equal(av.motionNow('agent-m').motion, 'rain-walk');
  assert.deepEqual(av.showMotion('agent-m', 'auto'), { motion: null, motionUntil: null });
  assert.equal(av.motionNow('agent-m').motion, null);
  assert.throws(() => av.showMotion('agent-m', 'Rain Walk'), { code: 'invalid_motion' });
  assert.throws(() => av.showMotion('agent-m', '<x>'), { code: 'invalid_motion' });
  assert.throws(() => av.showMotion('agent-m', 'dance', 0), { code: 'invalid_input' });
  assert.throws(() => av.showMotion('agent-m', 'dance', 61), { code: 'invalid_input' });
});

test('pick at random: collection choices only when their collection is the set', async () => {
  const all = await lib.listLibrary();
  const ids = w => rnd.randomPool(all, w).map(a => a.id).sort();
  assert.deepEqual(ids({ side: '2d', group: null, set: null }), ['mira', 'pic', 'plain-body']);
  assert.deepEqual(ids({ side: 'any', group: 'ready-made', set: null }), ['mira', 'pic', 'plain-body']);
  assert.deepEqual(ids({ side: '2d', group: null, set: 'shapes' }), ['shape-circle']);
  assert.deepEqual(ids({ side: 'any', group: null, set: 'ascii-souls' }), ['ascii-atom']);
});

test('downloaded characters need a matching receipt, follow Forget and never shadow a local avatar', async () => {
  const { CHARACTER_PACK, CHARACTER_ZIP, CHARACTER_ZIPS_BEFORE, characterDownloads } = await import('../src/services/downloads/characters.ts');
  const { parseDownloadList } = await import('../src/services/downloads/download-list.ts');
  const [row] = parseDownloadList(characterDownloads());
  assert.equal(row.group, 'characters');
  assert.equal(row.required, false);
  assert.deepEqual(row.file.hosts, ['girru-downloads.developers-748.workers.dev']);
  assert.equal(row.file.kind, 'zip');
  const pack = join(root, 'downloads', CHARACTER_PACK);
  const id = 'ascii-tidal-wave';
  const dir = join(pack, 'files', id);
  await fs.mkdir(join(dir, 'layers'), { recursive: true });
  const motion = { engine: 'ascii-souls', character: id, speech: 'voice-only' };
  await fs.writeFile(join(dir, 'avatar.json'), JSON.stringify(manifest(id, { motion })));
  await fs.writeFile(join(dir, 'cover.png'), PNG);
  await fs.writeFile(join(dir, 'layers/body.png'), PNG);
  const matches = async () => (await lib.listLibrary()).filter(a => a.id === id);
  assert.deepEqual(await matches(), []);
  const receipt = join(pack, 'item.json');
  await fs.writeFile(receipt, JSON.stringify({ id: CHARACTER_PACK, ...CHARACTER_ZIP, sha256: '0'.repeat(64) }));
  assert.deepEqual(await matches(), []);
  await fs.writeFile(receipt, JSON.stringify({ id: CHARACTER_PACK, ...CHARACTER_ZIP }));
  assert.equal((await matches()).length, 1);
  await fs.writeFile(receipt, JSON.stringify({ id: CHARACTER_PACK, ...CHARACTER_ZIPS_BEFORE[0] }));
  assert.equal((await matches()).length, 1, 'an earlier version keeps working until the new one is here');
  assert.equal((await lib.libraryCover(id)).data, PNG.toString('base64'));
  assert.deepEqual((await lib.useLibraryAvatar('agent-pack', id)).version.info.motion, motion);
  await fs.rename(pack, pack + '-away');
  assert.deepEqual(await matches(), []);
  await fs.rename(pack + '-away', pack);
  await put(id, manifest(id, { name: 'Local copy' }), KIT);
  assert.deepEqual((await matches()).map(a => a.name), ['Local copy']);
});

test('painted previews require the installed pack and never use arbitrary library paths', async () => {
  for (const id of ['rin', 'maple', 'shape-circle', '../rin', 'rin/../../other']) {
    await assert.rejects(lib.previewRig(id), { code: 'no_picture' });
  }
});
