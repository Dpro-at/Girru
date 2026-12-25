// DOWNLOADS-01: the Downloads centre queue (boards DL1–DL4). No network: the publisher is a stub.
// Run: node --import tsx --import ../../scripts/test-temp-root.mjs --test test/download-centre.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { createDownloadCentre, DownloadError } = await import('../src/services/downloads/download-centre.ts');
const { parseDownloadList, SHIPPED_DOWNLOADS } = await import('../src/services/downloads/download-list.ts');
const { unzipEntries, safeEntryPath } = await import('../src/services/downloads/zip.ts');

const sha = (buf) => createHash('sha256').update(buf).digest('hex');

/** A tiny ZIP writer for the tests (deflate). */
function zip(files) {
  const locals = []; const centrals = []; let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text); const packed = deflateRawSync(data); const nameBuf = Buffer.from(name);
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, packed);
    const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(8, 10);
    central.writeUInt32LE(packed.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(nameBuf.length, 28); central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + packed.length;
  }
  const dir = Buffer.concat(centrals); const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

/** A stub publisher: serves `body`, honours Range, can stall after `stallAt` bytes until aborted. */
function publisher(body, { stallAt = Infinity, ignoreRange = false } = {}) {
  const calls = [];
  const open = async (url, { start, signal }) => {
    calls.push({ url, start });
    const from = ignoreRange ? 0 : start;
    async function* stream() {
      let at = from;
      while (at < body.length) {
        if (at >= stallAt) {
          await new Promise((_, fail) => { if (signal.aborted) fail(new Error('aborted')); signal.addEventListener('abort', () => fail(new Error('aborted')), { once: true }); });
        }
        const next = Math.min(at + 7, body.length, at < stallAt ? stallAt : body.length);
        yield body.subarray(at, next);
        at = next;
      }
    }
    return { status: from > 0 ? 206 : 200, headers: {}, body: stream() };
  };
  return { open, calls };
}

function listFor(id, body, extra = {}) {
  return parseDownloadList([{
    id, name: 'Test people', publisher: 'GenVR test', group: 'characters',
    licence: { id: 'cc0', words: 'Free to use.', accept: true, terms: 'https://example.org/terms' },
    file: { url: `https://files.example.org/${id}.zip`, hosts: ['files.example.org'], bytes: body.length, sha256: sha(body), kind: 'zip' },
    ...extra,
  }]);
}

const folder = () => mkdtempSync(join(tmpdir(), 'dl-centre-'));
const plenty = async () => 1e12;

test('the shipped list is valid; a single-file item is pinned and carries its recorded hash', () => {
  assert.ok(SHIPPED_DOWNLOADS.length >= 2);
  const files = SHIPPED_DOWNLOADS.filter(row => row.file);
  const pack = files.find(row => row.id === 'girru-characters-2d');
  assert.equal(pack.file.kind, 'zip');
  assert.equal(pack.file.url, 'https://girru-downloads.developers-748.workers.dev/characters/girru-characters-1.1.0.zip');
  assert.deepEqual(pack.file.hosts, ['girru-downloads.developers-748.workers.dev']);
  assert.equal(pack.file.bytes, 112852221);
  assert.match(pack.file.sha256, /^[a-f0-9]{64}$/);
  // Whisper files pin the upstream revision as well as the hash.
  assert.deepEqual(files.map(row => row.id).sort(), ['genvr-look-covers', 'girru-characters-2d', 'whisper-large', 'whisper-large-fast']);
  for (const row of files.filter(row => row.id.startsWith('whisper-'))) {
    assert.match(row.file.url, /\/resolve\/[a-f0-9]{40}\//, `${row.id} must name a pinned revision`);
    assert.match(row.file.sha256, /^[a-f0-9]{64}$/);
  }
});

test('the list refuses plain http, foreign hosts and a single file without a name', () => {
  const base = { id: 'x-one', name: 'X', publisher: 'P', group: 'models', licence: { id: 'l', words: 'w' } };
  const file = { url: 'http://a.example/x', hosts: ['a.example'], bytes: 1, sha256: 'a'.repeat(64), kind: 'zip' };
  assert.throws(() => parseDownloadList([{ ...base, file }]), /https/);
  assert.throws(() => parseDownloadList([{ ...base, file: { ...file, url: 'https://b.example/x' } }]), /hosts/);
  assert.throws(() => parseDownloadList([{ ...base, file: { ...file, url: 'https://a.example/x', kind: 'file' } }]), /name/);
});

test('zip reader skips unsafe names', () => {
  const entries = unzipEntries(zip({ 'a/b.txt': 'hi', '../evil.txt': 'no', '.hidden': 'no', '__MACOSX/x': 'no' }));
  assert.deepEqual(entries.map(e => safeEntryPath(e.name)), ['a/b.txt', null, null, null]);
  assert.equal(entries[0].read().toString(), 'hi');
});

test('add needs the terms accepted, keeps the files and records who accepted', async () => {
  const body = zip({ 'people/boy.glb': 'glb-bytes', 'LICENSE.txt': 'CC0' });
  const stub = publisher(body);
  const centre = createDownloadCentre({ folder: folder(), list: listFor('test-people', body), open: stub.open, freeBytes: plenty });
  await assert.rejects(centre.add({ id: 'test-people' }), (e) => e instanceof DownloadError && e.code === 'accept');
  assert.deepEqual(await centre.add({ id: 'test-people', accept: true }), { id: 'test-people', state: 'downloading' });
  await centre.settle();
  const row = await centre.item('test-people');
  assert.equal(row.state, 'added');
  assert.equal(row.accepted.by, 'owner');
  assert.ok(await centre.file('test-people', 'people/boy.glb'));
  assert.equal(readFileSync(await centre.file('test-people', 'people/boy.glb'), 'utf8'), 'glb-bytes');
  assert.equal(await centre.file('test-people', '../state.json'), null);
  // A second add is a no-op; accepting again is not needed.
  assert.equal((await centre.add({ id: 'test-people' })).state, 'added');
});

test('a changed file is refused and nothing is kept', async () => {
  const body = zip({ 'a.txt': 'real' });
  const other = zip({ 'a.txt': 'fake' });
  const centre = createDownloadCentre({ folder: folder(), list: listFor('bad-pack', body), open: publisher(other).open, freeBytes: plenty });
  await centre.add({ id: 'bad-pack', accept: true });
  await centre.settle();
  const row = await centre.item('bad-pack');
  assert.equal(row.state, 'failed');
  assert.equal(row.reason, 'not-expected');
  assert.equal(readdirSync(join(centre.folder, '.incoming')).length, 0);
});

test('pause keeps what came and resume asks for the rest with a range', async () => {
  const body = zip({ 'big.txt': 'x'.repeat(4000) + Math.random() });
  const stalled = publisher(body, { stallAt: 50 });
  const dir = folder();
  const centre = createDownloadCentre({ folder: dir, list: listFor('resume-me', body), open: stalled.open, freeBytes: plenty });
  await centre.add({ id: 'resume-me', accept: true });
  await new Promise(done => setTimeout(done, 30));
  assert.equal((await centre.item('resume-me')).state, 'downloading');
  await centre.pause({ id: 'resume-me' });
  const paused = await centre.item('resume-me');
  assert.equal(paused.state, 'paused');
  assert.ok(paused.received > 0 && paused.received <= 50);
  // A new centre (Girru restarted) goes on from the part file.
  const fresh = publisher(body);
  const again = createDownloadCentre({ folder: dir, list: listFor('resume-me', body), open: fresh.open, freeBytes: plenty });
  assert.equal((await again.item('resume-me')).state, 'paused');
  await again.add({ id: 'resume-me' });
  await again.settle();
  assert.equal(fresh.calls[0].start, paused.received);
  { const r = await again.item('resume-me'); assert.equal(r.state, 'added', r.reason); }
});

test('a publisher that ignores the range starts again from zero', async () => {
  const body = zip({ 'big.txt': 'y'.repeat(3000) + Math.random() });
  const dir = folder();
  const first = createDownloadCentre({ folder: dir, list: listFor('no-range', body), open: publisher(body, { stallAt: 40 }).open, freeBytes: plenty });
  await first.add({ id: 'no-range', accept: true });
  await new Promise(done => setTimeout(done, 30));
  await first.pause({ id: 'no-range' });
  const again = createDownloadCentre({ folder: dir, list: listFor('no-range', body), open: publisher(body, { ignoreRange: true }).open, freeBytes: plenty });
  await again.add({ id: 'no-range' });
  await again.settle();
  assert.equal((await again.item('no-range')).state, 'added');
});

test('stop keeps nothing; not enough space is refused before downloading', async () => {
  const body = zip({ 'a.txt': 'z'.repeat(2000) + Math.random() });
  const centre = createDownloadCentre({ folder: folder(), list: listFor('stop-me', body), open: publisher(body, { stallAt: 30 }).open, freeBytes: plenty });
  await centre.add({ id: 'stop-me', accept: true });
  await new Promise(done => setTimeout(done, 30));
  await centre.stop({ id: 'stop-me' });
  assert.equal((await centre.item('stop-me')).state, 'available');
  const tight = createDownloadCentre({ folder: folder(), list: listFor('no-room', body), open: publisher(body).open, freeBytes: async () => 1000 });
  await assert.rejects(tight.add({ id: 'no-room', accept: true }), (e) => e.code === 'space' && /Not enough space/.test(e.message));
});

test('one download runs at a time; the next one waits', async () => {
  const a = zip({ 'a.txt': 'a'.repeat(500) + Math.random() });
  const b = zip({ 'b.txt': 'b'.repeat(500) + Math.random() });
  const list = [...listFor('first-one', a), ...listFor('second-one', b)];
  const opens = { [list[0].file.url]: publisher(a, { stallAt: 20 }), [list[1].file.url]: publisher(b) };
  const centre = createDownloadCentre({ folder: folder(), list, open: (url, o) => opens[url].open(url, o), freeBytes: plenty });
  await centre.add({ id: 'first-one', accept: true });
  await centre.add({ id: 'second-one', accept: true });
  assert.equal((await centre.item('second-one')).state, 'waiting');
  await new Promise(done => setTimeout(done, 20));
  await centre.pause({ id: 'first-one' });
  await centre.settle();
  assert.equal((await centre.item('second-one')).state, 'added');
});

test('forget moves to the side, undo brings it back; required parts have no Forget', async () => {
  const body = zip({ 'a.txt': 'keep' });
  const list = [...listFor('forget-me', body), ...listFor('needed-part', body, { required: true, licence: { id: 'ours', words: 'Ours.' } })];
  const centre = createDownloadCentre({ folder: folder(), list, open: publisher(body).open, freeBytes: plenty });
  await centre.add({ id: 'forget-me', accept: true });
  await centre.settle();
  const { kept } = await centre.forget({ id: 'forget-me' });
  assert.equal((await centre.item('forget-me')).state, 'available');
  await centre.restore({ kept });
  assert.equal((await centre.item('forget-me')).state, 'added');
  assert.deepEqual(await centre.startRequired(), ['needed-part']);
  await centre.settle();
  await assert.rejects(centre.forget({ id: 'needed-part' }), (e) => e.code === 'required');
});

test('agents suggest; the owner sees who and why, and dismiss clears it', async () => {
  const body = zip({ 'a.txt': 'x' });
  const centre = createDownloadCentre({ folder: folder(), list: listFor('suggest-me', body), open: publisher(body).open, freeBytes: plenty });
  assert.deepEqual(await centre.suggest({ id: 'suggest-me', why: 'To test the app on Android', by: 'Tester' }), { id: 'suggest-me', asked: true });
  const row = await centre.item('suggest-me');
  assert.equal(row.suggested.by, 'Tester');
  assert.equal(row.state, 'available');
  await centre.dismiss({ id: 'suggest-me' });
  assert.equal((await centre.item('suggest-me')).suggested, undefined);
  await assert.rejects(centre.suggest({ id: 'NOT VALID' }), (e) => e.code === 'unknown');
});

test('items for another system and unchecked items cannot be added', async () => {
  const centre = createDownloadCentre({ folder: folder(), list: SHIPPED_DOWNLOADS, platform: 'win32', freeBytes: plenty });
  assert.equal((await centre.item('iphone-simulator')).state, 'not-here');
  assert.equal((await centre.item('android-phone')).state, 'checking');
  await assert.rejects(centre.add({ id: 'android-phone', accept: true }), (e) => e.code === 'not-ready');
  assert.equal(existsSync(join(centre.folder, 'state.json')), false);
});

test('first launch starts the character pack without optional voices, reuses it and respects Forget', async () => {
  const id = 'girru-characters-2d', body = zip({ 'face.txt': 'sample' });
  const dir = folder(), stub = publisher(body);
  const own = { licence: { id: 'ours', words: 'Ours.' } };
  const list = [...listFor(id, body, own), ...listFor('optional-voice', body, own)];
  const create = () => createDownloadCentre({ folder: dir, list, open: stub.open, freeBytes: plenty });
  const first = create();
  await Promise.all([first.startDefaults(), first.startDefaults()]);
  await first.settle();
  assert.equal((await first.item(id)).state, 'added');
  assert.equal((await first.item('optional-voice')).state, 'available');
  await create().startDefaults();
  await first.forget({ id });
  await create().startDefaults();
  assert.equal(stub.calls.length, 1);
});

test('an earlier characters file keeps working and is replaced once by the new version', async () => {
  const id = 'girru-characters-2d', dir = folder(), own = { licence: { id: 'ours', words: 'Ours.' } };
  const before = zip({ 'face.txt': 'old' }), after = zip({ 'face.txt': 'new', 'sets/more.txt': 'sets' });
  const create = (body, stub) => createDownloadCentre({ folder: dir, list: listFor(id, body, own), open: stub.open, freeBytes: plenty });
  const old = create(before, publisher(before)); await old.startDefaults(); await old.settle();
  writeFileSync(join(dir, '.characters-setup'), 'done'); // as earlier apps wrote it
  const face = () => readFileSync(join(dir, id, 'files', 'face.txt'), 'utf8');
  const waiting = create(after, publisher(after, { stallAt: 20 }));
  assert.equal((await waiting.item(id)).state, 'available');
  await waiting.startDefaults();
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.equal(face(), 'old', 'the characters here stay until the new file is complete');
  await waiting.pause({ id });
  const again = publisher(after); await create(after, again).startDefaults();
  assert.equal(again.calls.length, 0, 'a pause of this version is respected');
  const last = create(after, again); await last.add({ id }); await last.settle();
  assert.equal((await last.item(id)).state, 'added'); assert.equal(face(), 'new');
  await create(after, again).startDefaults();
  assert.equal(again.calls.length, 1);
});

test('first launch respects manual pause and stop, and skips publisher terms and low disk', async () => {
  const id = 'girru-characters-2d', body = zip({ 'face.txt': 'sample' });
  const list = listFor(id, body, { licence: { id: 'ours', words: 'Ours.' } });
  for (const action of ['pause', 'stop']) {
    const dir = folder(), stub = publisher(body, { stallAt: 20 });
    const create = () => createDownloadCentre({ folder: dir, list, open: stub.open, freeBytes: plenty });
    const first = create();
    await first.startDefaults();
    await new Promise(resolve => setTimeout(resolve, 40));
    assert.equal((await first.item(id)).received, 20);
    await first[action]({ id });
    const next = create();
    await next.startDefaults();
    assert.equal((await next.item(id)).state, action === 'pause' ? 'paused' : 'available');
    assert.equal(stub.calls.length, 1);
  }
  const stub = publisher(body);
  await createDownloadCentre({ folder: folder(), list: listFor(id, body), open: stub.open, freeBytes: plenty }).startDefaults();
  await createDownloadCentre({ folder: folder(), list, open: stub.open, freeBytes: async () => 0 }).startDefaults();
  assert.equal(stub.calls.length, 0);
});

test('film covers start independently on upgrade and stay forgotten across launches', async () => {
  const dir = folder(), body = zip({ 'create/looks/example.webp': 'fixture' }), stub = publisher(body);
  const own = { licence: { id: 'ours', words: 'Ours.' } };
  const id = 'genvr-look-covers';
  const create = list => createDownloadCentre({ folder: dir, list, open: stub.open, freeBytes: plenty });
  const old = listFor('girru-characters-2d', body, own);
  const first = create(old);
  await first.startDefaults(); await first.settle();
  const list = [...old, ...listFor(id, body, own)];
  const upgraded = create(list);
  await upgraded.startDefaults(); await upgraded.settle();
  assert.equal((await upgraded.item(id)).state, 'added');
  await upgraded.forget({ id });
  const again = create(list);
  await again.startDefaults(); await again.settle();
  assert.equal(stub.calls.length, 2);
});
