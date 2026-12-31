const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const { Writable } = require('node:stream');
const { createRecordings } = require('../scripts/genvr-recordings.cjs');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'girru-recordings-')), work = path.join(root, 'Nora'); fs.mkdirSync(work);
test.after(() => fs.rmSync(root, { recursive: true, force: true }));
const response = () => { const parts = []; const res = new Writable({ write(c, _e, done) { parts.push(c); done(); } }); res.writeHead = (status, headers) => { res.status = status; res.head = headers; }; res.data = () => Buffer.concat(parts); return res; };
const piece = (id, data, offset, size, upload, type = 'video/webm;codecs=vp9') => [{ project: 'work-1', id, type, upload, offset, size }, data];

test('a recording is kept in the folder the backend gave, in pieces, and comes back whole', async () => {
  const r = createRecordings(), upload = crypto.randomUUID();
  await assert.rejects(r.list({ project: 'work-1' }), e => e.status === 409 && e.code === 'not_open');
  r.opened('work-1', work);
  assert.deepEqual(await r.list({ project: 'work-1' }), { ids: [] });
  assert.deepEqual(await r.put(...piece('take-1', Buffer.from('hello '), 0, 11, upload)), { ok: true, done: false });
  assert.deepEqual(await r.list({ project: 'work-1' }), { ids: [] }); // an unfinished one is not listed
  await assert.rejects(r.put(...piece('take-1', Buffer.from('w'), 9, 11, upload)), e => e.status === 409);
  assert.deepEqual(await r.put(...piece('take-1', Buffer.from('world'), 6, 11, upload)), { ok: true, done: true });
  assert.deepEqual(await r.list({ project: 'work-1' }), { ids: ['take-1'] });
  assert.equal(fs.readFileSync(path.join(work, 'recordings', 'take-1.webm'), 'utf8'), 'hello world');
  const res = response(); await r.get({ project: 'work-1', id: 'take-1' }, res);
  assert.equal(res.head['Content-Type'], 'video/webm'); assert.equal(res.data().toString(), 'hello world');
  // The same recording again keeps the first file.
  assert.deepEqual(await r.put(...piece('take-1', Buffer.from('other'), 0, 5, crypto.randomUUID())), { ok: true, done: true });
  assert.equal(fs.readFileSync(path.join(work, 'recordings', 'take-1.webm'), 'utf8'), 'hello world');
  await r.remove({ project: 'work-1', id: 'take-1' });
  await assert.rejects(r.get({ project: 'work-1', id: 'take-1' }, response()), e => e.status === 404);
});

test('names, sizes and folders outside the work are refused', async () => {
  const r = createRecordings(); r.opened('work-1', work); r.opened('relative', 'Nora');
  await assert.rejects(r.list({ project: 'relative' }), e => e.status === 409);
  await assert.rejects(r.list({ project: '../Nora' }), e => e.status === 400);
  for (const id of ['../x', 'a/b', '.hidden', '', null]) await assert.rejects(r.put(...piece(id, Buffer.from('x'), 0, 1, crypto.randomUUID())), e => e.status === 400);
  await assert.rejects(r.put(...piece('big', Buffer.from('x'), 0, 3 * 1024 ** 3, crypto.randomUUID())), e => e.status === 413);
  const other = path.join(root, 'Other'), linked = path.join(root, 'Linked'); fs.mkdirSync(other); fs.mkdirSync(linked); fs.symlinkSync(other, path.join(linked, 'recordings'));
  r.opened('linked', linked);
  await assert.rejects(r.put({ project: 'linked', id: 'a', type: 'video/webm', upload: crypto.randomUUID(), offset: 0, size: 1 }, Buffer.from('x')), e => e.status === 409);
  assert.deepEqual(fs.readdirSync(other), []);
});
