// WALLPAPER-READY-01: the signed Store list, getting a room through Downloads, and a room that was taken back. Throwaway data, no network.
// Run: node --import tsx --test test/ready-wallpapers.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const src = join(process.cwd(), 'src'), dir = mkdtempSync(join(tmpdir(), 'ap-ready-'));
mkdirSync(join(dir, '.data'), { recursive: true }); process.chdir(dir);
Object.assign(process.env, { HOME: dir, GIRRU_LIVE_WALLPAPERS: 'on', DATABASE_PATH: join(dir, '.data', 'agent-player.db'), JWT_SECRET: randomBytes(64).toString('hex'), ENCRYPTION_KEY: randomBytes(32).toString('hex') });
delete process.env.GIRRU_STORE_REPO;
const quiet = console.log; console.log = () => {}; console.warn = () => {};
const { getDatabase, closeDatabase } = await import(join(src, 'db/database.ts'));
const db = getDatabase(); await db.initialize();
const addUser = (id, role) => db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status) VALUES (?, ?, ?, 'x', ?, 'active')`).run(id, `${id}@example.test`, id, role);
addUser('rw-owner', 'owner'); addUser('rw-user', 'user');
const S = await import(join(src, 'services/ready-wallpapers.ts')), { installedWallpapers, wallpapersRoutes } = await import(join(src, 'api/routes/wallpapers.ts'));
const { signProviderList } = await import(join(src, 'security/qsl/provider-list-signature.ts')), sig = await import(join(src, 'security/qsl/signatures.ts'));
const { createDownloadCentre } = await import(join(src, 'services/downloads/download-centre.ts')), { setDownloadCentreForTests } = await import(join(src, 'services/downloads/index.ts'));
const { dataPath } = await import(join(src, 'config/data-root.ts')), { registerAuthGate } = await import(join(src, 'auth/auth-gate.ts')), { generateToken } = await import(join(src, 'auth/jwt.ts')), { default: Fastify } = await import('fastify');
console.log = quiet;

const sha = b => createHash('sha256').update(b).digest('hex'), key = sig.generateCompositeKeyPair(), keys = [{ keyId: 'store-test', publicKey: sig.encodeCompositePublicKey(key.publicKey) }];
/** A ZIP with stored files only. */
function zip(files) {
  const parts = [], central = []; let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = Buffer.from(name), d = Buffer.from(text), l = Buffer.alloc(30), c = Buffer.alloc(46);
    l.writeUInt32LE(0x04034b50, 0); l.writeUInt32LE(d.length, 18); l.writeUInt32LE(d.length, 22); l.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(d.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(l, n, d); central.push(c, n); at += 30 + n.length + d.length;
  }
  const dirs = Buffer.concat(central), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(central.length / 2, 10); e.writeUInt32LE(dirs.length, 12); e.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dirs, e]);
}
const cover = Buffer.from('cover'), shot = Buffer.from('shot');
const roomZip = zip({ 'wallpaper.json': JSON.stringify({ format: 1, id: 'night-room', name: 'Night room', by: 'Ada', settings: ['cat'] }), 'player.js': '1', 'cover.jpg': 'cover' });
const room = { id: 'night-room', name: 'Night room', by: 'Ada', version: '1.0.0', updated: '2027-01-02', settings: ['cat', 'x'], features: [{ id: 'tail', group: 'pet', name: 'Tail', shot: 'shots/tail.jpg' }, { id: 'no', group: 'pet', name: 'No picture', shot: 'shots/no.jpg' }], pictures: { 'cover.jpg': { size: 5, sha256: sha(cover) }, 'shots/tail.jpg': { size: 4, sha256: sha(shot) } }, file: { size: roomZip.length, sha256: sha(roomZip) } };
let files = {}, seq = 0, cut = 0; const addresses = [];
const publish = wallpapers => { const listText = JSON.stringify({ schema: 1, wallpapers }); files = { ...files, 'wallpapers.json': listText, 'wallpapers.sig.json': signProviderList(key.privateKey, { keyId: 'store-test', seq: ++seq, issued: new Date(), validDays: 30, listText, label: S.WALLPAPER_SIG_LABEL }), 'wallpapers/night-room/cover.jpg': cover, 'wallpapers/night-room/shots/tail.jpg': shot }; };
const store = () => S.setReadyWallpapersForTests({ keys, fetch: async url => { const name = String(url).split('/main/')[1]; return Object.hasOwn(files, name) ? new Response(files[name]) : new Response('', { status: 404 }); } });
const list = [], centre = createDownloadCentre({ folder: dataPath('downloads'), list, platform: 'darwin', freeBytes: async () => 1e12, refresh: S.wallpaperDownloads(list), open: async (url, { start }) => {
  addresses.push(url); return { status: start ? 206 : 200, headers: {}, body: (async function* () { if (cut) { const n = cut; cut = 0; yield roomZip.subarray(start, n); throw new Error('offline'); } yield roomZip.subarray(start); })() };
} });
setDownloadCentreForTests(centre);
const app = Fastify(); registerAuthGate(app); await app.register(wallpapersRoutes); await app.ready();
test.after(async () => { await app.close(); closeDatabase(); rmSync(dir, { recursive: true, force: true }); });
const call = (method, url, payload, who = 'rw-owner') => app.inject({ method, url, payload, headers: { authorization: `Bearer ${generateToken(who, 1)}` } });
const page = async () => (await call('GET', '/api/wallpapers')).json();

test('no list, an unsigned one, or one signed for something else offers nothing', async () => {
  store(); assert.deepEqual((await S.readyWallpapers()), { wallpapers: [], known: false });
  publish([room]); const good = files['wallpapers.sig.json'];
  delete files['wallpapers.sig.json']; store(); assert.deepEqual((await S.readyWallpapers()).wallpapers, []);
  files['wallpapers.sig.json'] = signProviderList(key.privateKey, { keyId: 'store-test', seq: 9, issued: new Date(), validDays: 30, listText: files['wallpapers.json'] }); store(); assert.deepEqual((await S.readyWallpapers()).wallpapers, []);
  files['wallpapers.sig.json'] = good; files['wallpapers.json'] += ' '; store(); assert.deepEqual((await S.readyWallpapers()).wallpapers, []);
});
test('an entry that breaks a rule is left out', () => {
  const bad = [{ id: '../x' }, { by: '' }, { version: '1' }, { file: { size: 5, sha256: 'x' } }, { pictures: {} }, { pictures: { ...room.pictures, '../a.jpg': room.pictures['cover.jpg'] } }, { file: { size: 9e9, sha256: sha('x') } }];
  for (const change of bad) assert.equal(S.parseWallpaperList(JSON.stringify({ schema: 1, wallpapers: [{ ...room, ...change }] })).wallpapers.length, 0, JSON.stringify(change));
  const [w] = S.parseWallpaperList(JSON.stringify({ schema: 1, wallpapers: [{ ...room, url: 'https://x' }] })).wallpapers;
  assert.deepEqual(w.settings, ['cat']); assert.deepEqual(w.features.map(f => f.id), ['tail']); assert.ok(!('url' in w));
});
test('a ready room is offered, comes through Downloads, goes on after a broken line, and then can be used', async () => {
  publish([room]); store();
  let [r] = (await page()).ready; assert.deepEqual([r.id, r.state, r.size, r.cover, r.features[0].picture], ['night-room', 'available', roomZip.length, sha(cover), sha(shot)]);
  assert.equal((await call('GET', `/api/wallpapers/pictures/${sha(cover)}`)).json().data, cover.toString('base64'));
  assert.equal((await call('GET', `/api/wallpapers/pictures/${sha('other')}`)).statusCode, 404); assert.equal((await call('GET', `/api/wallpapers/pictures/${sha(cover)}`, undefined, 'rw-user')).statusCode, 403);
  cut = 60; await centre.add({ id: 'wallpaper-night-room' }); await centre.settle();
  [r] = (await page()).ready; assert.deepEqual([r.state, r.received], ['failed', 60]); assert.deepEqual(await installedWallpapers(), []);
  await centre.add({ id: 'wallpaper-night-room' }); await centre.settle();
  assert.ok(addresses.every(a => a === 'https://girru-downloads.developers-748.workers.dev/wallpapers/night-room-1.0.0.zip'));
  const now = await page(); assert.equal(now.ready[0].state, 'added'); assert.deepEqual(now.wallpapers.map(w => [w.id, w.store, w.takenBack]), [['night-room', true, undefined]]);
  assert.equal((await call('PUT', '/api/wallpapers', { on: 'night-room' })).json().state.on, 'night-room');
});
test('with the preview off the ready rooms stay to be seen, and nothing else', async () => {
  const off = (await call('PUT', '/api/wallpapers', { enabled: false })).json(); assert.deepEqual([off.wallpapers, off.ready.length], [[], 1]);
  assert.equal((await call('PUT', '/api/wallpapers', { enabled: true })).statusCode, 200); await call('PUT', '/api/wallpapers', { on: 'night-room' });
});
test('taken back: nobody new sees it, the copy here stays, runs and can still be forgotten', async () => {
  publish([]); store(); const now = await page();
  assert.deepEqual(now.ready, []); assert.deepEqual([now.wallpapers[0].takenBack, now.state.on], [true, 'night-room']);
  assert.equal((await centre.list())[0].state, 'added');
  files = {}; store(); assert.equal((await page()).wallpapers[0].takenBack, true, 'without internet the last list still counts');
  await centre.forget({ id: 'wallpaper-night-room' }); assert.ok(!existsSync(S.downloadedRoom('night-room'))); assert.deepEqual((await page()).wallpapers, []); assert.deepEqual(await centre.list(), []);
});
test('a download only starts or goes on while the Store offers the room at that moment', async () => {
  const refused = () => assert.rejects(centre.add({ id: 'wallpaper-night-room' }), e => e.code === 'not-ready'), before = addresses.length;
  publish([room]); store(); cut = 60; await centre.add({ id: 'wallpaper-night-room' }); await centre.settle(); assert.equal((await centre.list())[0].state, 'failed');
  publish([]); await refused(); assert.equal(addresses.length, before + 1, 'taken back half way: the rest is never asked for');
  publish([room]); await centre.add({ id: 'wallpaper-night-room' }); await centre.settle(); assert.equal((await centre.list())[0].state, 'added');
  publish([]); await refused(); files = {}; await refused(); assert.equal((await centre.list())[0].state, 'added'); assert.equal(addresses.length, before + 2);
  await centre.forget({ id: 'wallpaper-night-room' });
});
test('clicks and the page read the list one after the other, and the newest answer stays', async () => {
  publish([room]); const older = { ...files }; publish([]); const newer = { ...files }; let now = older, running = 0, most = 0, lists = 0;
  const slow = { keys, fetch: async url => {
    const name = String(url).split('/main/')[1], from = now; if (name === 'wallpapers.json') { lists++; most = Math.max(most, ++running); }
    await new Promise(r => setTimeout(r, from === older ? 60 : 5)); if (name === 'wallpapers.json') running--;
    return Object.hasOwn(from, name) ? new Response(from[name]) : new Response('', { status: 404 });
  } };
  S.setReadyWallpapersForTests(slow); const before = addresses.length, add = () => centre.add({ id: 'wallpaper-night-room' }).then(() => 'started', e => e.code);
  const page = S.readyWallpapers(); await new Promise(r => setTimeout(r, 20)); now = newer; // taken back while the page still reads
  assert.deepEqual(await Promise.all([add(), add()]), ['not-ready', 'not-ready']); await page;
  assert.equal(most, 1); assert.equal(lists, 2, 'both clicks share the read that began after them'); assert.equal(addresses.length, before);
  assert.deepEqual((await S.readyWallpapers()).wallpapers, []);
  S.setReadyWallpapersForTests({ keys, fetch: async () => { throw new Error('offline'); } }); assert.deepEqual(await S.readyWallpapers(), { wallpapers: [], known: true }, 'after a restart the newest list counts');
  S.setReadyWallpapersForTests(slow); most = lists = 0; assert.deepEqual(await Promise.all([add(), add()]), ['not-ready', 'not-ready']); assert.deepEqual([most, lists], [1, 1]);
});
test('a file larger than allowed stops while it arrives', async () => {
  let sent = 0; S.setReadyWallpapersForTests({ keys, fetch: async () => new Response(new ReadableStream({ pull(c) { sent++; c.enqueue(new Uint8Array(1 << 20)); } })) });
  assert.deepEqual((await S.readyWallpapers()).wallpapers, []); assert.ok(sent < 20);
});
test('an older signed list is refused', async () => {
  publish([room]); const older = { ...files }; publish([]); store(); await S.readyWallpapers(); files = older; store(); assert.deepEqual((await S.readyWallpapers()).wallpapers, []);
});
