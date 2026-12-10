'use strict';
// AV19: GenVR characters kept in Girru's avatar library (genvr-characters.cjs). Throwaway folders only.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const { createCharacterLibrary, avatarLibraryRoot, glbHasSkin } = require('../scripts/genvr-characters.cjs');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'genvr-characters-'));
test.after(() => fs.rmSync(root, { recursive: true, force: true }));
const glb = (json) => { const j = Buffer.from(JSON.stringify(json)); const pad = Buffer.alloc((4 - j.length % 4) % 4, 0x20); const chunk = Buffer.concat([j, pad]);
  const h = Buffer.alloc(20); h.writeUInt32LE(0x46546c67, 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(20 + chunk.length, 8); h.writeUInt32LE(chunk.length, 12); h.writeUInt32LE(0x4e4f534a, 16); return Buffer.concat([h, chunk]); };
const meta = (data, extra = {}) => { const sha256 = crypto.createHash('sha256').update(data).digest('hex');
  return { id: `user.mixamo.${sha256}.character`, kind: 'character', name: 'Ninja', originalFile: 'Ninja.fbx', sha256, importedAt: new Date().toISOString(), source: 'user-import', provider: 'mixamo', sourcePage: 'https://www.mixamo.com/', bundled: false, ...extra }; };

test('the library folder follows the backend data folder', () => {
  assert.equal(avatarLibraryRoot({ AGENT_PLAYER_DATA_DIR: '/x/data' }), path.join('/x/data', 'avatar-library', 'avatars'));
  assert.equal(avatarLibraryRoot({ DPRO_GENVR_AVATARS: '/y' }), path.resolve('/y'));
});

test('a skeleton is found from the glTF skins', () => {
  assert.equal(glbHasSkin(glb({ skins: [{ joints: [0, 1] }] })), true);
  assert.equal(glbHasSkin(glb({ meshes: [{}] })), false);
  assert.equal(glbHasSkin(Buffer.from('not a model')), false);
});

test('a character becomes one library avatar; stands still without a skeleton; forgotten, not deleted', async () => {
  const lib = createCharacterLibrary({ root: path.join(root, 'a', 'avatars') });
  const moving = glb({ skins: [{ joints: [0] }] }), still = glb({ meshes: [{}] });
  assert.equal(await lib.put(meta(moving, { thumbnail: 'data:image/webp;base64,UklGRg==' }), moving), true);
  assert.equal(await lib.put(meta(moving), moving), false);
  assert.equal(await lib.put(meta(still, { name: 'Statue' }), still), true);
  const read = (m) => JSON.parse(fs.readFileSync(path.join(lib.root, `own-${m.sha256.slice(0, 10)}`, 'avatar.json'), 'utf8'));
  assert.equal(read(meta(moving)).moves, true);
  assert.equal(read(meta(still)).moves, false);
  assert.ok(fs.existsSync(path.join(lib.root, `own-${meta(moving).sha256.slice(0, 10)}`, 'cover.webp')));
  assert.deepEqual((await lib.list()).map(m => m.name).sort(), ['Ninja', 'Statue']);
  assert.deepEqual((await lib.get(meta(still).id)).data, still);
  assert.equal(await lib.forget(meta(still).id), true);
  assert.equal((await lib.list()).length, 1);
  assert.equal(fs.readdirSync(path.join(root, 'a', 'forgotten')).length, 1);
  await assert.rejects(lib.put({ ...meta(still), id: 'user.mixamo.x.character' }, still), /Invalid character/);
});

test('characters saved by older versions are copied in once; their old files stay', async () => {
  const lib = createCharacterLibrary({ root: path.join(root, 'b', 'avatars') });
  const old = path.join(root, 'b', 'state'); fs.mkdirSync(old, { recursive: true });
  const a = glb({ skins: [{ joints: [0] }] }), wrong = glb({ asset: {} });
  const ma = meta(a), mw = meta(wrong);
  fs.writeFileSync(path.join(old, `${ma.id}.glb`), a);
  fs.writeFileSync(path.join(old, `${mw.id}.glb`), Buffer.from('changed bytes'));
  const motion = { ...meta(a), id: ma.id.replace('.character', '.motion'), kind: 'motion' };
  assert.equal(await lib.moveIn([ma, mw, motion], id => path.join(old, `${id}.glb`)), 1);
  assert.equal(await lib.moveIn([ma], id => path.join(old, `${id}.glb`)), 0);
  assert.ok(fs.existsSync(path.join(old, `${ma.id}.glb`)));
  assert.deepEqual((await lib.list()).map(m => m.id), [ma.id]);
});

test('AV19: a 3D file uploaded in Settings waits for GenVR, gets its copy next to it, and Forget has Undo', async () => {
  const lib = createCharacterLibrary({ root: path.join(root, 'c', 'avatars') });
  const up = path.join(lib.root, 'own-abcdef0123'), still = path.join(lib.root, 'own-0000000001'), face = path.join(lib.root, 'mira');
  fs.mkdirSync(up, { recursive: true }); fs.mkdirSync(still); fs.mkdirSync(face);
  const original = glb({ skins: [{ joints: [0] }] });
  fs.writeFileSync(path.join(up, 'model.glb'), original);
  fs.writeFileSync(path.join(up, 'avatar.json'), JSON.stringify({ schema: 1, kind: 'avatar', id: 'own-abcdef0123', type: '3d', name: 'Office me', own: true, format: 'GLB', moves: true }));
  fs.writeFileSync(path.join(still, 'avatar.json'), JSON.stringify({ schema: 1, kind: 'avatar', id: 'own-0000000001', type: '3d', name: 'Statue', own: true, format: 'GLB', moves: false }));
  fs.writeFileSync(path.join(face, 'avatar.json'), JSON.stringify({ schema: 1, kind: 'avatar', id: 'mira', type: '2d-layers', name: { en: 'Mira' } }));
  fs.writeFileSync(path.join(face, 'cover.webp'), Buffer.from('RIFFxxxxWEBP'));
  assert.deepEqual(await lib.waiting(), [{ avatar: 'own-abcdef0123', name: 'Office me', format: 'GLB' }]);
  assert.deepEqual(await lib.waiting(new Set(['own-abcdef0123'])), []);
  assert.deepEqual(await lib.waitingFile('own-abcdef0123'), original);
  const faces = await lib.faces();
  assert.deepEqual(faces.map(f => [f.id, f.name, f.picture.startsWith('data:image/webp;base64,')]), [['mira', 'Mira', true]]);

  const converted = glb({ skins: [{ joints: [0, 1] }] });
  const m = { ...meta(converted), id: meta(converted).id.replace('.mixamo.', '.file.'), provider: 'file', avatar: 'own-abcdef0123' };
  delete m.sourcePage;
  assert.equal(await lib.put(m, converted), true);
  assert.deepEqual(fs.readFileSync(path.join(up, 'model.glb')), original);
  assert.deepEqual((await lib.get(m.id)).data, converted);
  assert.deepEqual(await lib.waiting(), []);
  await assert.rejects(lib.put({ ...m, id: m.id.replace(/[a-f0-9]{64}/, 'b'.repeat(64)), avatar: 'own-0000000099' }, converted), /not in the library/);

  assert.equal(await lib.forget(m.id), true);
  assert.equal(fs.existsSync(up), false);
  assert.equal(await lib.restore(m.id), true);
  assert.deepEqual((await lib.get(m.id)).data, converted);
  await assert.rejects(lib.restore(m.id), /Not found/);
});
