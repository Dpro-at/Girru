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
  assert.equal(avatarLibraryRoot({ AGENT_PLAYER_DATA_DIR: '/x/data' }), path.resolve('/x/data', 'avatar-library', 'avatars'));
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
  // The cast of a film: characters that can move, with picture and set, and the GenVR id once converted.
  const info = JSON.parse(fs.readFileSync(path.join(up, 'avatar.json'), 'utf8'));
  fs.writeFileSync(path.join(up, 'avatar.json'), JSON.stringify({ ...info, fromSet: { id: 'midnight', name: 'Midnight', option: 'c6' } }));
  fs.writeFileSync(path.join(up, 'cover.png'), Buffer.from('png'));
  assert.deepEqual(await lib.people(), [{ id: 'own-abcdef0123', name: 'Office me', format: 'GLB', body: m.id, picture: `data:image/png;base64,${Buffer.from('png').toString('base64')}`, set: { id: 'midnight', name: 'Midnight' } }]);
  await assert.rejects(lib.put({ ...m, id: m.id.replace(/[a-f0-9]{64}/, 'b'.repeat(64)), avatar: 'own-0000000099' }, converted), /not in the library/);

  assert.equal(await lib.forget(m.id), true);
  assert.equal(fs.existsSync(up), false);
  assert.equal(await lib.restore(m.id), true);
  assert.deepEqual((await lib.get(m.id)).data, converted);
  await assert.rejects(lib.restore(m.id), /Not found/);
});

test('AV19: Save in the avatar editor writes the library item; saving again is a new version; Undo brings the last back', async () => {
  const avatars = path.join(root, 'r', 'avatars'), lib = createCharacterLibrary({ root: avatars });
  const read = (folder, file) => JSON.parse(fs.readFileSync(path.join(avatars, folder, file), 'utf8'));
  const first = await lib.saveRecipe({ name: 'Hero', recipe: { name: 'Hero', height: 1 }, cover: 'data:image/webp;base64,UklGRg==' });
  assert.equal(first.created, true);
  assert.match(first.avatar, /^own-[a-f0-9]{10}$/);
  assert.deepEqual({ ...read(first.avatar, 'avatar.json'), updated: 'x' }, { schema: 1, kind: 'avatar', id: first.avatar, type: '3d', name: 'Hero', own: true, maker: 'you', updated: 'x', version: '1', framing: 'full-body', format: 'GenVR', moves: true, from: 'genvr' });
  assert.ok(fs.existsSync(path.join(avatars, first.avatar, 'cover.webp')));
  // Same name (or the same folder): the same item, the previous recipe kept.
  assert.deepEqual(await lib.saveRecipe({ name: 'Hero', recipe: { name: 'Hero', height: 2 } }), { avatar: first.avatar, created: false });
  assert.deepEqual(await lib.saveRecipe({ avatar: first.avatar, name: 'Hero B', recipe: { name: 'Hero B', height: 3 } }), { avatar: first.avatar, created: false });
  assert.equal(read(first.avatar, 'avatar.json').version, '3');
  assert.equal(read(first.avatar, 'avatar.json').name, 'Hero B');
  assert.equal(fs.existsSync(path.join(avatars, first.avatar, 'cover.webp')), false);
  const listed = await lib.recipes();
  assert.equal(listed.length, 1);
  assert.equal(listed[0].name, 'Hero B');
  assert.deepEqual(listed[0].recipe, { name: 'Hero B', height: 3 });
  // Recipes are not GenVR file characters and are never offered for conversion.
  assert.deepEqual(await lib.list(), []);
  assert.deepEqual(await lib.waiting(), []);
  // Undo twice: back to the first save, cover included.
  assert.deepEqual(await lib.undoRecipe(first.avatar), { avatar: first.avatar, forgotten: false });
  assert.deepEqual(read(first.avatar, 'recipe.json'), { name: 'Hero', height: 2 });
  await lib.undoRecipe(first.avatar);
  assert.deepEqual(read(first.avatar, 'recipe.json'), { name: 'Hero', height: 1 });
  assert.equal(read(first.avatar, 'avatar.json').version, '1');
  assert.ok(fs.existsSync(path.join(avatars, first.avatar, 'cover.webp')));
  // Undo of a first save forgets the item (kept in forgotten/, not deleted).
  assert.deepEqual(await lib.undoRecipe(first.avatar), { avatar: first.avatar, forgotten: true });
  assert.equal(fs.existsSync(path.join(avatars, first.avatar)), false);
  assert.equal(fs.readdirSync(path.join(root, 'r', 'forgotten')).length, 1);
  // Bad input is refused; another library item can't be overwritten.
  await assert.rejects(lib.saveRecipe({ name: '', recipe: {} }), /Invalid character/);
  await assert.rejects(lib.saveRecipe({ name: 'X', recipe: [] }), /Invalid character/);
  await assert.rejects(lib.saveRecipe({ name: 'X', recipe: { a: 'b'.repeat(70000) } }), /Invalid character/);
  await assert.rejects(lib.saveRecipe({ name: 'X', recipe: {}, cover: 'data:image/svg+xml;base64,AA==' }), /Invalid picture/);
  const moving = glb({ skins: [{ joints: [0] }] }); await lib.put(meta(moving), moving);
  const glbFolder = `own-${meta(moving).sha256.slice(0, 10)}`;
  await assert.rejects(lib.saveRecipe({ avatar: glbFolder, name: 'X', recipe: {} }), /not in the library/);
  await assert.rejects(lib.undoRecipe(glbFolder), /not in the library/);
});
