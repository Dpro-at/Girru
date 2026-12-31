// Avatar library (AV12) and expressions (AV11): the gallery reads only valid Store manifests, an avatar
// from it becomes a new version with its info, a random one goes only to agents with none, and the
// expression signal checks the standard ids. Throwaway data folder, no network.
// Run: node --import tsx --test test/avatar-library.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const root = realpathSync(mkdtempSync(join(tmpdir(), 'avatar-library-')));
process.env.AGENT_PLAYER_DATA_DIR = root;
process.env.HOME = root;
process.env.DATABASE_PATH = join(root, 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
const av = await import('../src/services/agent-avatar.ts');
const lib = await import('../src/services/avatar-library.ts');
test.after(() => fs.rm(root, { recursive: true, force: true }));

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('fake png body')]);
const manifest = (id, extra = {}) => ({ schema: 1, id, kind: 'avatar', type: '2d-layers', name: { en: id.toUpperCase(), ar: 'اسم' }, gender: 'girl', framing: 'half-body', style: 'painted-3d',
  expressions: [{ id: 'smile', label: { en: 'Smile', ar: 'ابتسامة' }, talk: true }, { id: 'x_salute', label: 'Salute' }, { id: 'smile', label: 'again' }], ...extra });
async function put(id, m, layers = ['body', 'face', 'eyes_open', 'eyes_closed', 'mouth_closed', 'mouth_half', 'mouth_open'], expressions = ['smile', 'smile_talk']) {
  const dir = join(lib.libraryRoot(), id);
  await fs.mkdir(join(dir, 'layers', 'expressions'), { recursive: true });
  await fs.writeFile(join(dir, 'avatar.json'), JSON.stringify(m));
  await fs.writeFile(join(dir, 'cover.png'), PNG);
  for (const l of layers) await fs.writeFile(join(dir, 'layers', `${l}.png`), PNG);
  for (const e of expressions) await fs.writeFile(join(dir, 'layers', 'expressions', `${e}.png`), PNG);
}

test('the gallery lists valid manifests only, in the reader’s language, standard expressions once', async () => {
  assert.deepEqual(await lib.listLibrary(), []);
  await put('mira', manifest('mira'));
  await put('cole', manifest('cole', { gender: 'boy', type: '3d' }));
  await put('broken', manifest('other-id'));
  await put('Bad_Id', manifest('Bad_Id'));
  const all = await lib.listLibrary();
  assert.deepEqual(all.map(a => a.id), ['cole', 'mira']);
  const mira = all.find(a => a.id === 'mira');
  assert.equal(mira.usable, true);
  assert.deepEqual(mira.expressions, [{ id: 'smile', label: 'Smile', talk: true }]);
  assert.equal(all.find(a => a.id === 'cole').usable, true); // AV17: 3D items are usable (when the model is there)
  assert.equal((await lib.listLibrary('ar')).find(a => a.id === 'mira').expressions[0].label, 'ابتسامة');
  assert.equal((await lib.libraryCover('mira')).type, 'image/png');
  await assert.rejects(lib.libraryCover('../etc'), { code: 'invalid_avatar' });
});

test('using a library avatar adds a layer version with its expressions and info; a 3D item needs its model', async () => {
  const r = await lib.useLibraryAvatar('agent-a', 'mira');
  assert.equal(r.previous, null);
  assert.equal(r.version.kind, 'layers');
  assert.deepEqual(r.version.missing, []);
  assert.ok(r.version.parts.includes('smile') && r.version.parts.includes('smile_talk'));
  assert.equal(r.version.info.source, 'mira');
  assert.equal(r.version.info.gender, 'girl');
  assert.deepEqual(av.expressionsOf(r.version.parts), [{ id: 'smile', talk: true }]);
  assert.equal((await av.avatarStatus('agent-a')).current.info.name, 'MIRA');
  await assert.rejects(lib.useLibraryAvatar('agent-a', 'cole'), { code: 'no_model' });
  await assert.rejects(lib.useLibraryAvatar('agent-a', 'nobody'), { code: 'no_avatar' });
});

test('AV18: the face picture is the library head crop, a picture itself, or the body cover; none for no avatar', async () => {
  const lib1 = await lib.agentFace('agent-a'); // mira from the library: its cover, though the kit has a face.* layer
  assert.equal(lib1.crop, 'head');
  assert.equal(lib1.data, (await lib.libraryCover('mira')).data);
  assert.equal(lib1.type, 'image/png');
  await assert.rejects(lib.agentFace('agent-face-none'), { code: 'no_avatar' });
  await av.addAvatar('agent-face-pic', { kind: 'picture', name: 'me.png', data: PNG.toString('base64') });
  assert.equal((await lib.agentFace('agent-face-pic')).crop, 'head');
  await av.addAvatar('agent-face-kit', { kind: 'layers', layers: [{ name: 'body.png', data: PNG.toString('base64') }, { name: 'eyes_open.png', data: PNG.toString('base64') }] });
  assert.equal((await lib.agentFace('agent-face-kit')).crop, 'body');
});

test('a random avatar goes only to an agent that never had one', async () => {
  const first = await lib.giveRandomAvatar('agent-b', undefined, () => 0);
  assert.equal(first.given, true);
  assert.equal(first.avatar, 'mira');
  const again = await lib.giveRandomAvatar('agent-b', undefined, () => 0);
  assert.equal(again.given, false);
  assert.equal((await lib.giveRandomAvatar('agent-c', 'boy')).given, false); // the only boy is 3D
});

test('AV17: uploads land in the library (Yours), 3D models and GenVR bodies are used like 2D ones', async () => {
  const GLB = Buffer.alloc(32); GLB.write('glTF', 0); GLB.writeUInt32LE(2, 4); GLB.writeUInt32LE(32, 8);
  const model = await lib.importToLibrary({ kind: 'model', name: 'Office me.glb', data: GLB.toString('base64') });
  assert.match(model.id, /^own-[a-f0-9]{10}$/);
  assert.equal(model.own, true); assert.equal(model.type, '3d'); assert.equal(model.format, 'GLB'); assert.equal(model.name, 'Office me'); assert.equal(model.moves, false);
  const pic = await lib.importToLibrary({ kind: 'picture', name: 'me.png', data: PNG.toString('base64') });
  assert.equal(pic.type, '2d-picture'); assert.equal((await lib.libraryCover(pic.id)).type, 'image/png');
  await assert.rejects(lib.importToLibrary({ kind: 'model', name: 'x.glb', data: PNG.toString('base64') }), { code: 'not_a_model' });
  await assert.rejects(lib.importToLibrary({ kind: 'script' }), { code: 'invalid_kind' });
  // A Store manifest cannot pass itself off as the owner's own.
  await put('fake', manifest('fake', { own: true }));
  assert.equal((await lib.listLibrary()).find(a => a.id === 'fake').own, undefined);
  const used = await lib.useLibraryAvatar('agent-3d', model.id);
  assert.equal(used.version.kind, 'model'); assert.equal(used.version.format, 'GLB'); assert.equal(used.version.info.source, model.id);
  const m = await av.avatarModel('agent-3d');
  assert.equal(m.format, 'GLB'); assert.equal(Buffer.from(m.data, 'base64').subarray(0, 4).toString(), 'glTF');
  await assert.rejects(lib.agentFace('agent-3d'), { code: 'no_picture' });
  // AV19b: once GenVR made the model's portrait (cover in its library folder), the agent's face is that picture, full body.
  await fs.writeFile(join(lib.libraryRoot(), model.id, 'cover.png'), PNG);
  const face = await lib.agentFace('agent-3d');
  assert.equal(face.type, 'image/png'); assert.equal(face.crop, 'body'); assert.equal(face.version, used.version.id);
  assert.equal((await lib.useLibraryAvatar('agent-pic', pic.id)).version.kind, 'picture');
  // GenVR bodies are built in: listed in the gallery, kept as a body name, no file to draw.
  const gallery = await lib.listGallery();
  assert.ok(gallery.some(a => a.id === 'genvr-robot' && a.type === '3d' && a.style === 'pixel' && a.body === 'robot'));
  assert.ok(gallery.some(a => a.id === 'genvr-warrior'));
  for (const body of ['human', 'anime-boy']) {
    assert.ok(!gallery.some(a => a.body === body || a.id === 'genvr-' + body));
    assert.throws(() => av.genvrBody(body, body), { code: 'invalid_body' });
  }
  assert.ok(!gallery.some(a => a.id.startsWith('genvr-rpm-')));
  const robot = await lib.useLibraryAvatar('agent-robot', 'genvr-robot');
  assert.equal(robot.version.kind, 'model'); assert.equal(robot.version.format, 'GenVR'); assert.equal(robot.version.body, 'robot');
  await assert.rejects(av.avatarModel('agent-robot'), { code: 'no_model' });
  await assert.rejects(av.addAvatar('agent-robot', {}, { body: 'dragon' }), { code: 'invalid_body' });
  // Random avatars for new agents stay ready-made 2D layer kits.
  assert.equal((await lib.giveRandomAvatar('agent-new', undefined, () => 0.99)).avatar, 'mira');
});

test('expressions: standard ids only, for 1–60 s, then normal again', async () => {
  assert.deepEqual(av.expressionNow('agent-a'), { expression: null, until: null });
  assert.equal(av.showExpression('agent-a', 'smile', 5).expression, 'smile');
  assert.equal(av.expressionNow('agent-a').expression, 'smile');
  assert.throws(() => av.showExpression('agent-a', 'x_salute'), { code: 'invalid_expression' });
  assert.throws(() => av.showExpression('agent-a', 'smile', 600), { code: 'invalid_input' });
  assert.equal(av.showExpression('agent-a', null).expression, null);
  assert.equal(av.expressionNow('agent-a').expression, null);
  assert.equal(av.layerPart('expressions/Smile_Talk.webp'), 'smile_talk');
});

test('AV14: crop boxes from the manifest become fractions of the canvas; bad ones are left out', async () => {
  const { manifestViews } = await import('../src/services/avatar-library.ts');
  assert.deepEqual(manifestViews({ canvas: [1024, 2048], crops: { head: [256, 0, 512, 512], half: { x: 0, y: 0, w: 1024, h: 1024 }, full: [0, 0, 1024, 4096] } }),
    { head: { x: 0.25, y: 0, w: 0.5, h: 0.25 }, half: { x: 0, y: 0, w: 1, h: 0.5 } });
  assert.equal(manifestViews({ crops: { head: [0, 0, 1, 1] } }), undefined);
  assert.equal(manifestViews({ canvas: [1024, 2048], crops: { head: [-1, 0, 10, 10] } }), undefined);
});

test('AV19: a GenVR character shows where it came from and whether it moves; Rename, Forget and Undo', async () => {
  const id = 'own-1234567890';
  const dir = join(lib.libraryRoot(), id);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(join(dir, 'avatar.json'), JSON.stringify({ schema: 1, kind: 'avatar', id, type: '3d', name: 'Ninja', own: true, maker: 'you', format: 'GLB', moves: false, from: 'genvr' }));
  let item = (await lib.listLibrary()).find(a => a.id === id);
  assert.deepEqual([item.own, item.moves, item.from, item.format], [true, false, 'genvr', 'GLB']);
  assert.equal((await lib.renameLibraryAvatar(id, '  Night ninja\u0007 ')).name, 'Night ninja');
  await assert.rejects(lib.renameLibraryAvatar('mira', 'x'), { code: 'invalid_avatar' });
  await assert.rejects(lib.forgetLibraryAvatar('../mira'), { code: 'invalid_avatar' });
  assert.deepEqual(await lib.forgetLibraryAvatar(id), { forgotten: id });
  assert.equal((await lib.listLibrary()).some(a => a.id === id), false);
  item = await lib.restoreLibraryAvatar(id);
  assert.equal(item.name, 'Night ninja');
  await assert.rejects(lib.restoreLibraryAvatar(id), { code: 'no_avatar' });
  // A Store manifest cannot claim to be from GenVR.
  await put('store-one', manifest('store-one', { type: '3d', from: 'genvr', moves: true }));
  const s = (await lib.listLibrary()).find(a => a.id === 'store-one');
  assert.deepEqual([s.from, s.moves], [undefined, true]);
});

test('AV19: the GenVR copy notice shows once', async () => {
  await fs.writeFile(join(root, 'avatar-library', 'genvr-moved.json'), JSON.stringify({ count: 3, shown: false }));
  assert.deepEqual(await lib.genvrMovedNotice(), { count: 3 });
  assert.equal(await lib.genvrMovedNotice(), null);
});

test('AV19: an uploaded model with a skeleton moves in worlds', async () => {
  const j = Buffer.from(JSON.stringify({ asset: { version: '2.0' }, skins: [{ joints: [0] }], nodes: [{}] }));
  const chunk = Buffer.concat([j, Buffer.alloc((4 - j.length % 4) % 4, 0x20)]);
  const h = Buffer.alloc(20); h.write('glTF', 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(20 + chunk.length, 8); h.writeUInt32LE(chunk.length, 12); h.writeUInt32LE(0x4e4f534a, 16);
  const glb = Buffer.concat([h, chunk]);
  assert.equal(lib.gltfHasSkin(glb), true);
  const model = await lib.importToLibrary({ kind: 'model', name: 'Ninja.glb', data: glb.toString('base64') });
  assert.equal(model.moves, true);
});

test('AV19: a character saved in GenVR’s avatar editor shows in the gallery as GenVR, not usable for an agent yet', () => {
  const m = { schema: 1, kind: 'avatar', id: 'own-abcdef0123', type: '3d', name: 'Hero', own: true, maker: 'you', version: '2', framing: 'full-body', format: 'GenVR', moves: true, from: 'genvr' };
  const a = lib.parseAvatarManifest(m, 'own-abcdef0123');
  assert.equal(a.format, 'GenVR');
  assert.equal(a.usable, false);
  assert.equal(a.from, 'genvr');
  assert.equal(a.moves, true);
  // A Store folder cannot claim it (not own), and a GenVR format without from=genvr stays a plain own model.
  const store = lib.parseAvatarManifest({ ...m, id: 'hero', own: undefined }, 'hero');
  assert.equal(store.usable, true);
  assert.equal(store.format, undefined);
  const other = lib.parseAvatarManifest({ ...m, from: undefined }, 'own-abcdef0123');
  assert.equal(other.usable, true);
  assert.equal(other.format, undefined);
});

test('avatar lookup requires the exact on-disk directory name and rejects directory aliases', async () => {
  const dir = join(lib.libraryRoot(), 'mixed-case');
  await put('mixed-case', manifest('mixed-case'));
  await fs.rename(dir, join(lib.libraryRoot(), 'Mixed-Case'));
  await assert.rejects(lib.useLibraryAvatar('agent-case', 'mixed-case'), { code: 'no_avatar' });
  await fs.writeFile(join(lib.libraryRoot(), 'Mixed-Case', 'avatar.json'), JSON.stringify(manifest('linked-avatar')));
  const alias = join(lib.libraryRoot(), 'linked-avatar');
  await fs.symlink(join(lib.libraryRoot(), 'Mixed-Case'), alias, 'junction');
  await assert.rejects(lib.useLibraryAvatar('agent-link', 'linked-avatar'), { code: 'no_avatar' });
});

test('the head of a 3D file is found from its head joint, turned and scaled as the file says', () => {
  const glb = (nodes, box) => { const j = Buffer.from(JSON.stringify({ nodes, meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], accessors: [box] })), b = Buffer.alloc(20 + j.length); b.write('glTF'); b.writeUInt32LE(2, 4); b.writeUInt32LE(b.length, 8); b.writeUInt32LE(j.length, 12); b.write('JSON', 16); j.copy(b, 20); return b; };
  const box = { min: [-1, 0, -1], max: [1, 2, 1] };
  assert.ok(Math.abs(lib.headJointHeight(glb([{ name: 'Hips', children: [1], translation: [0, 1, 0] }, { name: 'mixamorig:Head', translation: [0, .2, 0] }], box)) - .6) < 1e-6);
  // A quarter turn round x lays z on -y… the file's own turn counts, not the raw number.
  const h = Math.SQRT1_2;
  assert.ok(Math.abs(lib.headJointHeight(glb([{ name: 'Root', children: [1], rotation: [-h, 0, 0, h], scale: [2, 2, 2] }, { name: 'Head', translation: [0, 0, .7] }], box)) - .7) < 1e-6);
  assert.equal(lib.headJointHeight(glb([{ name: 'Hips' }], box)), null);
  assert.equal(lib.headJointHeight(glb([{ name: 'Head', translation: [0, 90, 0] }], box)), null, 'another unit: no guess');
  assert.equal(lib.headJointHeight(Buffer.from('nope')), null);
});
