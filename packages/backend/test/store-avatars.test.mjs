// Avatars from the Girru Store (AVATAR-STORE-01): avatars.json lists every file with its size and
// SHA-256; Girru checks each before it writes, and only then puts the avatar in the library.
// A local copy of the Store on 127.0.0.1 and a throwaway data folder; no other network.
// Run: node --import tsx --test test/store-avatars.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { existsSync, mkdtempSync, realpathSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';

const root = realpathSync(mkdtempSync(join(tmpdir(), 'store-avatars-')));
process.env.AGENT_PLAYER_DATA_DIR = root;
process.env.HOME = root;
process.env.DATABASE_PATH = join(root, 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
delete process.env.GIRRU_STORE_REPO;

const PNG = (n) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(`layer ${n}`)]);
const sha = (b) => createHash('sha256').update(b).digest('hex');
const manifest = (version = '1.0.0') => ({ schema: 1, id: 'store-kit', kind: 'avatar', type: '2d-layers', name: { en: 'Store kit' }, summary: { en: 'From the Store' }, version, updated: '2026-12-07', maker: 'Girru', license: 'own-art', madeWithAI: true, gender: 'none', framing: 'head', style: 'flat-2d', expressions: [{ id: 'smile', label: { en: 'Smile' }, talk: false }] });
// What the Store serves: path → bytes, and what avatars.json says about them.
let served = new Map();
let listing = null;
function publish(version = '1.0.0', change = (files) => files) {
  served = new Map([
    ['avatar.json', Buffer.from(JSON.stringify(manifest(version)))],
    ['cover.png', PNG('cover')],
    ['LICENSE.md', Buffer.from('Own art.\n')],
    ['README.md', Buffer.from('A test kit.\n')],
    ['layers/face.png', PNG('face')],
    ['layers/eyes_open.png', PNG('eyes')],
    ['layers/mouth_closed.png', PNG('mouth')],
    ['layers/expressions/smile.png', PNG('smile')],
  ]);
  const files = change([...served].map(([path, b]) => ({ path, sha256: sha(b), size: b.length })));
  listing = { schema: 1, items: [{ ...manifest(version), package: { files, sha256: sha(JSON.stringify(files)) } }] };
}
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url ?? '');
  if (url === '/avatars.json') { if (!listing) { res.writeHead(404).end(); return; } res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(listing)); return; }
  const m = /^\/avatars\/(?:(?:girru|sara)\/)?store-kit\/(.+)$/.exec(url);
  const b = m && served.get(m[1]);
  if (!b) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-length': b.length }).end(b);
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
process.env.GIRRU_STORE_URL = `http://127.0.0.1:${server.address().port}`;
const store = await import('../src/services/store-avatars.ts');
const lib = await import('../src/services/avatar-library.ts');
const av = await import('../src/services/agent-avatar.ts');
test.after(async () => { server.close(); await fs.rm(root, { recursive: true, force: true }); });

test('the file list allows pictures and text in the known places only', () => {
  const ok = { files: [{ path: 'avatar.json', sha256: 'a'.repeat(64), size: 10 }, { path: 'layers/expressions/smile.webp', sha256: 'b'.repeat(64), size: 10 }], sha256: 'c'.repeat(64) };
  assert.equal(store.parseAvatarPackage(ok).files.length, 2);
  for (const path of ['index.js', '../avatar.json', 'layers/../x.png', 'layers/Face.PNG', 'layers/a/b/c.png', 'media/x.png', '/etc/passwd'])
    assert.throws(() => store.parseAvatarPackage({ ...ok, files: [...ok.files, { path, sha256: 'd'.repeat(64), size: 1 }] }), /store avatar/, path);
  assert.throws(() => store.parseAvatarPackage({ ...ok, files: ok.files.slice(1) }), /store avatar/); // no avatar.json
  assert.throws(() => store.parseAvatarPackage({ ...ok, files: [...ok.files, ok.files[0]] }), /store avatar/); // twice
  assert.throws(() => store.parseAvatarPackage({ ...ok, files: [{ ...ok.files[0], size: 3 * 1024 * 1024 }] }), /store avatar/);
  // A talking take brings its numbers as layers/talk.json (256 KB at most); no other JSON.
  const talk = { path: 'layers/talk.json', sha256: 'e'.repeat(64), size: 100 * 1024 };
  assert.equal(store.parseAvatarPackage({ ...ok, files: [...ok.files, talk] }).files.length, 3);
  assert.throws(() => store.parseAvatarPackage({ ...ok, files: [...ok.files, { ...talk, size: 300 * 1024 }] }), /store avatar/);
  for (const path of ['layers/face.json', 'talk.json', 'layers/expressions/talk.json'])
    assert.throws(() => store.parseAvatarPackage({ ...ok, files: [...ok.files, { ...talk, path }] }), /store avatar/, path);
});

test('the gallery shows a Store avatar that is not here yet, with its checked cover', async () => {
  publish();
  const all = await lib.listGallery();
  const a = all.find((x) => x.id === 'store-kit');
  assert.equal(a.store, true);
  assert.equal(a.name, 'Store kit');
  assert.equal(existsSync(join(lib.libraryRoot(), 'store-kit')), false); // nothing written by looking
  const cover = await lib.libraryCover('store-kit');
  assert.equal(cover.type, 'image/png');
  assert.deepEqual(Buffer.from(cover.data, 'base64'), served.get('cover.png'));
});

test('using a Store avatar downloads it, checks every file, and puts it in use', async () => {
  publish();
  const r = await lib.useLibraryAvatar('agent-one', 'store-kit');
  assert.equal(r.version.kind, 'layers');
  const dir = join(lib.libraryRoot(), 'store-kit');
  assert.deepEqual(await fs.readFile(join(dir, 'layers', 'face.png')), served.get('layers/face.png'));
  assert.deepEqual(JSON.parse(await fs.readFile(join(dir, '.girru-store.json'), 'utf8')).version, '1.0.0');
  assert.equal((await fs.readdir(lib.libraryRoot())).filter((x) => x.startsWith('.')).length, 0); // no leftovers
  const listed = (await lib.listGallery()).find((x) => x.id === 'store-kit');
  assert.equal(listed.store, undefined); // here now
  assert.equal((await av.avatarStatus('agent-one')).current.info.source, 'store-kit');
});

test('a file that is not what the Store lists is refused and nothing is written', async () => {
  publish('1.0.0', (files) => files);
  served.set('layers/face.png', PNG('changed after review'));
  await fs.rm(join(lib.libraryRoot(), 'store-kit'), { recursive: true, force: true });
  await assert.rejects(store.installStoreAvatar('store-kit'), (e) => e.code === 'store_unavailable');
  assert.equal(existsSync(join(lib.libraryRoot(), 'store-kit')), false);
  assert.equal((await fs.readdir(lib.libraryRoot())).filter((x) => x.startsWith('.')).length, 0);
});

test('a list whose checksum does not match is refused', async () => {
  publish();
  listing.items[0].package.sha256 = 'f'.repeat(64);
  await store.readStoreAvatars({ fresh: true });
  await assert.rejects(store.installStoreAvatar('store-kit'), (e) => e.code === 'store_unavailable');
});

test('a newer Store version is got again when used; the old files go only after', async () => {
  publish('1.0.0');
  await store.readStoreAvatars({ fresh: true });
  await store.installStoreAvatar('store-kit');
  publish('1.1.0');
  await store.readStoreAvatars({ fresh: true });
  await lib.useLibraryAvatar('agent-two', 'store-kit');
  assert.equal(store.installedFromStore('store-kit').version, '1.1.0');
});

test('an unknown id, or the Store turned off, gets nothing', async () => {
  await assert.rejects(store.installStoreAvatar('../etc'), (e) => e.code === 'invalid_avatar');
  await assert.rejects(store.installStoreAvatar('not-listed'), (e) => e.code === 'no_avatar');
  process.env.GIRRU_STORE_REPO = 'off';
  try { assert.deepEqual(await store.readStoreAvatars({ fresh: true }), []); } finally { delete process.env.GIRRU_STORE_REPO; }
});

// The Store kept by owner (avatars/<owner>/<id>/): each entry gives owner and path.
const owned = (owner, extra = {}) => {
  const item = structuredClone(listing.items[0]);
  return { ...item, owner: { id: owner, name: owner === 'girru' ? 'Girru' : 'Sara' }, path: `avatars/${owner}/store-kit`, figure: 'animal', portrays: 'fictional', ...extra };
};

test('the Store kept by owner: the project\'s own keep their name, anyone else\'s get owner-id', async () => {
  publish('2.0.0');
  listing.items = [owned('sara'), owned('girru')]; // someone else's listed first must not take the name
  const items = await store.readStoreAvatars({ fresh: true });
  assert.deepEqual(items.map((a) => [a.id, a.path]).sort(), [['sara-store-kit', 'avatars/sara/store-kit'], ['store-kit', 'avatars/girru/store-kit']]);
  const sara = items.find((a) => a.id === 'sara-store-kit');
  assert.deepEqual(sara.owner, { id: 'sara', name: 'Sara' });
  assert.equal(sara.figure, 'animal');
  assert.equal(sara.portrays, 'fictional');
  await store.installStoreAvatar('sara-store-kit');
  const dir = join(lib.libraryRoot(), 'sara-store-kit');
  assert.equal(JSON.parse(await fs.readFile(join(dir, 'avatar.json'), 'utf8')).id, 'sara-store-kit');
  assert.deepEqual(await fs.readFile(join(dir, 'layers', 'face.png')), served.get('layers/face.png'));
  const meta = JSON.parse(await fs.readFile(join(dir, '.girru-store.json'), 'utf8'));
  assert.deepEqual([meta.storeId, meta.path], ['store-kit', 'avatars/sara/store-kit']);
  assert.ok((await lib.listLibrary()).some((a) => a.id === 'sara-store-kit'));
});

test('an entry whose folder does not match its owner or id is left out', async () => {
  publish('2.0.0');
  listing.items = [owned('sara', { path: 'avatars/girru/store-kit' }), owned('sara', { path: 'avatars/sara/other' }), owned('sara', { path: '../x' })];
  assert.deepEqual(await store.readStoreAvatars({ fresh: true }), []);
});

test('reserved names, owners in the older layout and a folder that is not this avatar are refused', async () => {
  publish('2.0.0');
  listing.items = [owned('own', { id: 'x' }), owned('genvr', { id: 'robot' }), owned('made', { id: 'in-chat' }), { ...owned('sara'), path: undefined }];
  for (const x of listing.items) if (x.path) x.path = `avatars/${x.owner.id}/${x.id}`;
  assert.deepEqual(await store.readStoreAvatars({ fresh: true }), []);
  // An upload already named sara-store-kit is never replaced by a Store avatar.
  await fs.rm(join(lib.libraryRoot(), 'sara-store-kit'), { recursive: true, force: true });
  await fs.mkdir(join(lib.libraryRoot(), 'sara-store-kit'), { recursive: true });
  await fs.writeFile(join(lib.libraryRoot(), 'sara-store-kit', 'avatar.json'), '{}');
  publish('2.0.0');
  listing.items = [owned('sara')];
  await store.readStoreAvatars({ fresh: true });
  await assert.rejects(store.installStoreAvatar('sara-store-kit'), (e) => e.code === 'avatar_taken');
  assert.equal(await fs.readFile(join(lib.libraryRoot(), 'sara-store-kit', 'avatar.json'), 'utf8'), '{}');
});
