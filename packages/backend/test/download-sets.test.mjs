// DOWNLOADS-01: items made of several files (voice models) and items another part of Girru downloads (memory helper).
// No network: the publisher is a stub. Run: node --import tsx --import ../../scripts/test-temp-root.mjs --test test/download-sets.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const { createDownloadCentre, DownloadError } = await import('../src/services/downloads/download-centre.ts');
const { parseDownloadList, SHIPPED_DOWNLOADS, itemBytes } = await import('../src/services/downloads/download-list.ts');

const sha = (buf) => createHash('sha256').update(buf).digest('hex');
const git = (buf) => createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');
const folder = () => mkdtempSync(join(tmpdir(), 'dl-sets-'));
const plenty = async () => 1e12;

const FILES = { 'config.json': Buffer.from('{"a":1}'), 'onnx/model.onnx': Buffer.alloc(50, 7), 'voices/F1.json': Buffer.from('[1,2,3]') };
const BASE = 'https://huggingface.co/test/voice/resolve/abc123/';

/** Serves FILES by path; can stall one file after `stallAt` bytes until aborted. */
function publisher({ stall = '', stallAt = Infinity, wrong = '' } = {}) {
  const calls = [];
  const open = async (url, { start, signal }) => {
    const path = decodeURIComponent(url.slice(BASE.length));
    calls.push({ path, start });
    const body = path === wrong ? Buffer.from('changed!') : FILES[path];
    async function* stream() {
      let at = start;
      while (at < body.length) {
        if (path === stall && at >= stallAt) await new Promise((_, fail) => { if (signal.aborted) fail(new Error('aborted')); signal.addEventListener('abort', () => fail(new Error('aborted')), { once: true }); });
        const next = Math.min(at + 9, body.length, path === stall && at < stallAt ? stallAt : body.length);
        yield body.subarray(at, next);
        at = next;
      }
    }
    return { status: start > 0 ? 206 : 200, headers: {}, body: stream() };
  };
  return { open, calls };
}

const setList = (extra = {}) => parseDownloadList([{
  id: 'voice-test', name: 'Test voice', publisher: 'Tester', group: 'models', usedBy: ['Voice'],
  licence: { id: 'MIT', words: 'Free.' },
  set: {
    base: BASE, hosts: ['huggingface.co'], revision: 'abc123',
    files: [
      { path: 'config.json', bytes: FILES['config.json'].length, git: git(FILES['config.json']) },
      { path: 'onnx/model.onnx', bytes: 50, sha256: sha(FILES['onnx/model.onnx']) },
      { path: 'voices/F1.json', bytes: FILES['voices/F1.json'].length, git: git(FILES['voices/F1.json']) },
    ],
  },
  ...extra,
}]);

test('a set downloads file by file, checks SHA-256 and Git ids, and keeps the revision', async () => {
  const dir = folder(), pub = publisher();
  const centre = createDownloadCentre({ folder: dir, list: setList(), open: pub.open, freeBytes: plenty });
  assert.equal((await centre.item('voice-test')).size, 64);
  await centre.add({ id: 'voice-test' });
  await centre.settle();
  const row = await centre.item('voice-test');
  assert.equal(row.state, 'added');
  for (const [path, body] of Object.entries(FILES)) assert.deepEqual(readFileSync(join(dir, 'voice-test', 'files', path)), body);
  assert.equal(JSON.parse(readFileSync(join(dir, 'voice-test', 'item.json'), 'utf8')).revision, 'abc123');
  assert.equal(existsSync(join(dir, '.incoming', 'voice-test')), false);
});

test('a changed file in a set is refused and that file is not kept', async () => {
  const dir = folder(), pub = publisher({ wrong: 'voices/F1.json' });
  const centre = createDownloadCentre({ folder: dir, list: setList(), open: pub.open, freeBytes: plenty });
  await centre.add({ id: 'voice-test' });
  await centre.settle();
  const row = await centre.item('voice-test');
  assert.equal(row.state, 'failed');
  assert.equal(row.reason, 'not-expected');
  assert.equal(existsSync(join(dir, 'voice-test')), false);
});

test('pause in the middle of a set keeps finished files; resume asks only for the rest', async () => {
  const dir = folder(), pub = publisher({ stall: 'onnx/model.onnx', stallAt: 20 });
  const centre = createDownloadCentre({ folder: dir, list: setList(), open: pub.open, freeBytes: plenty });
  await centre.add({ id: 'voice-test' });
  for (let i = 0; i < 50 && (await centre.item('voice-test')).received < 27; i++) await new Promise(done => setTimeout(done, 5));
  await centre.pause({ id: 'voice-test' });
  const paused = await centre.item('voice-test');
  assert.equal(paused.state, 'paused');
  assert.equal(paused.received, FILES['config.json'].length + 20);
  // A new centre (Girru restarted) goes on from there with a fresh publisher.
  const next = publisher();
  const again = createDownloadCentre({ folder: dir, list: setList(), open: next.open, freeBytes: plenty });
  await again.add({ id: 'voice-test' });
  await again.settle();
  assert.equal((await again.item('voice-test')).state, 'added');
  assert.deepEqual(next.calls, [{ path: 'onnx/model.onnx', start: 20 }, { path: 'voices/F1.json', start: 0 }]);
});

test('stop on a set keeps nothing', async () => {
  const dir = folder(), pub = publisher({ stall: 'onnx/model.onnx', stallAt: 10 });
  const centre = createDownloadCentre({ folder: dir, list: setList(), open: pub.open, freeBytes: plenty });
  await centre.add({ id: 'voice-test' });
  await new Promise(done => setTimeout(done, 20));
  await centre.stop({ id: 'voice-test' });
  assert.equal(existsSync(join(dir, '.incoming', 'voice-test')), false);
  assert.equal((await centre.item('voice-test')).state, 'available');
});

test('the list refuses a set with no fingerprint, a hidden path or a base on another host', () => {
  const file = { path: 'a.json', bytes: 1, git: 'a'.repeat(40) };
  const row = (set) => [{ id: 'voice-x', name: 'X', publisher: 'P', group: 'models', licence: { id: 'l', words: 'w' }, set: { base: BASE, hosts: ['huggingface.co'], revision: 'r1', files: [file], ...set } }];
  assert.throws(() => parseDownloadList(row({ files: [{ path: 'a.json', bytes: 1 }] })), /fingerprint/);
  assert.throws(() => parseDownloadList(row({ files: [{ ...file, path: '../a.json' }] })));
  assert.throws(() => parseDownloadList(row({ files: [{ ...file, path: 'x/.git/a' }] })));
  assert.throws(() => parseDownloadList(row({ base: 'https://other.example/x/' })), /hosts/);
  assert.throws(() => parseDownloadList(row({ base: 'https://huggingface.co/x' })), /ending/);
});

test('platform-arch items: an Intel Mac does not get an Apple Silicon only model', async () => {
  const list = setList({ platforms: ['darwin-arm64', 'win32-x64'] });
  const intel = createDownloadCentre({ folder: folder(), list, open: publisher().open, freeBytes: plenty, platform: 'darwin', arch: 'x64' });
  assert.equal((await intel.item('voice-test')).state, 'not-here');
  const silicon = createDownloadCentre({ folder: folder(), list, open: publisher().open, freeBytes: plenty, platform: 'darwin', arch: 'arm64' });
  assert.equal((await silicon.item('voice-test')).state, 'available');
});

test('a handler item shows its own state and starts from Downloads; no Pause, Stop or Forget', async () => {
  let state = { state: 'available', size: 640 }, started = 0;
  const handler = { status: async () => state, start: async () => { started++; state = { state: 'downloading', received: 64, size: 640 }; } };
  const list = parseDownloadList([{ id: 'memory-helper', name: 'Memory helper model', publisher: 'Qwen', group: 'girru', required: true, licence: { id: 'Apache-2.0', words: 'Free.' }, handler: { id: 'memory-helper', bytes: 640 } }]);
  const centre = createDownloadCentre({ folder: folder(), list, handlers: { 'memory-helper': handler }, freeBytes: plenty });
  assert.equal((await centre.item('memory-helper')).managed, true);
  assert.equal((await centre.add({ id: 'memory-helper' })).state, 'downloading');
  assert.equal(started, 1);
  assert.equal((await centre.item('memory-helper')).received, 64);
  await assert.rejects(centre.pause({ id: 'memory-helper' }), DownloadError);
  await assert.rejects(centre.stop({ id: 'memory-helper' }), DownloadError);
  await assert.rejects(centre.forget({ id: 'memory-helper' }), DownloadError);
  const without = createDownloadCentre({ folder: folder(), list, freeBytes: plenty });
  assert.equal((await without.item('memory-helper')).state, 'checking');
});

test('the shipped voice items match the voice page list file for file', () => {
  const require = createRequire(import.meta.url);
  const portable = require('../../core-ui/scripts/portable-voice-models.json');
  for (const model of portable) {
    const row = SHIPPED_DOWNLOADS.find(item => item.id === `voice-${model.id}`);
    assert.ok(row, model.id);
    assert.equal(row.set.revision, model.revision);
    assert.equal(row.set.base, `https://huggingface.co/${model.repo}/resolve/${model.revision}/`);
    assert.deepEqual(row.platforms, model.platforms);
    assert.deepEqual(row.set.files.map(f => [f.path, f.bytes, f.sha256 ?? null, f.git ?? null]), model.files.map(f => [f.path, f.size, f.sha256 ?? null, f.sha256 ? null : f.git]));
    assert.equal(itemBytes(row), model.files.reduce((n, f) => n + f.size, 0));
  }
  assert.ok(SHIPPED_DOWNLOADS.some(item => item.id === 'memory-helper' && item.required && item.handler));
});

test('voice items in Downloads carry the Voice page names (one name per thing)', async () => {
  const { readFile } = await import('node:fs/promises');
  const words = JSON.parse(await readFile(new URL('../../../locales/en/voice.json', import.meta.url), 'utf8'));
  const page = { 'chatterbox-multilingual-v3': 'engineNaturalVoice', 'voice-design-4bit': 'engineDesigner', 'chatterbox-torch': 'engineNaturalAnyComputer', 'supertonic-3': 'engineCompact', 'piper-voices': 'engineFast', 'kitten-nano': 'engineEnglishTiny' };
  for (const [engine, key] of Object.entries(page)) {
    const row = SHIPPED_DOWNLOADS.find(r => r.id === `voice-${engine}`);
    assert.equal(row?.name, words[key], `voice-${engine}`);
  }
});

test('the Apple-chip voice items match their list file; a part from another repository keeps its own pinned address', () => {
  const require = createRequire(import.meta.url);
  for (const model of require('../../core-ui/scripts/apple-voice-models.json')) {
    const row = SHIPPED_DOWNLOADS.find(item => item.id === `voice-${model.id}`);
    assert.ok(row, model.id);
    assert.deepEqual(row.platforms, ['darwin-arm64']);
    assert.equal(row.set.base, `https://huggingface.co/${model.repo}/resolve/${model.revision}/`);
    assert.deepEqual(row.set.files.map(f => [f.path, f.bytes, f.sha256 ?? f.git]), model.files.map(f => [f.path, f.size, f.sha256 ?? f.git]));
    for (const part of model.parts) {
      const from = row.set.files.filter(f => f.path.startsWith(part.into + '/'));
      assert.ok(from.length > 0);
      for (const f of from) assert.deepEqual(f.source, { base: `https://huggingface.co/${part.repo}/resolve/${part.revision}/`, path: f.path.slice(part.into.length + 1) });
    }
  }
  const bad = { id: 'voice-x', name: 'X', publisher: 'P', group: 'models', licence: { id: 'l', words: 'w' }, set: { base: BASE, hosts: ['huggingface.co'], revision: 'r1', files: [{ path: 'p/a.json', bytes: 1, git: 'a'.repeat(40), source: { base: 'https://other.example/x/', path: 'a.json' } }] } };
  assert.throws(() => parseDownloadList([bad]), /host/);
});

test('a set file with a source is fetched from that address and kept under its own path', async () => {
  const body = Buffer.from('tokenizer'), other = 'https://huggingface.co/test/tokenizer/resolve/def456/';
  const urls = [];
  const open = async (url) => { urls.push(url); return { status: 200, headers: {}, body: (async function* () { yield url.startsWith(other) ? body : FILES['config.json']; })() }; };
  const list = parseDownloadList([{ id: 'voice-two', name: 'Two', publisher: 'P', group: 'models', licence: { id: 'MIT', words: 'Free.' },
    set: { base: BASE, hosts: ['huggingface.co'], revision: 'abc123', files: [
      { path: 'config.json', bytes: FILES['config.json'].length, git: git(FILES['config.json']) },
      { path: 'tok/model.bin', bytes: body.length, sha256: sha(body), source: { base: other, path: 'model.bin' } }] } }]);
  const dir = folder(), centre = createDownloadCentre({ folder: dir, list, open, freeBytes: plenty });
  await centre.add({ id: 'voice-two' });
  for (let i = 0; i < 50 && (await centre.item('voice-two')).state !== 'added'; i++) await new Promise(done => setTimeout(done, 10));
  assert.equal((await centre.item('voice-two')).state, 'added');
  assert.deepEqual(urls, [`${BASE}config.json`, `${other}model.bin`]);
  assert.equal(readFileSync(join(dir, 'voice-two', 'files', 'tok', 'model.bin'), 'utf8'), 'tokenizer');
});

test('voice downloads accept the exact publisher CDN and reject unrelated hosts', async () => {
  const { HF_HOSTS } = await import('../src/services/downloads/voice-downloads.ts');
  const { checkUrl } = await import('../src/services/net/safe-fetch.ts');
  assert.equal(checkUrl('https://us.aws.cdn.hf.co/file', HF_HOSTS).hostname, 'us.aws.cdn.hf.co');
  assert.throws(() => checkUrl('https://us.aws.cdn.hf.co.example.org/file', HF_HOSTS));
  assert.throws(() => checkUrl('http://us.aws.cdn.hf.co/file', HF_HOSTS));
});

test('a kept item whose files are gone or cut short is not "added"; it can be downloaded again', async () => {
  const { open } = publisher(), dir = folder();
  const centre = createDownloadCentre({ folder: dir, list: setList(), open, freeBytes: plenty });
  const added = async () => { await centre.add({ id: 'voice-test' }); for (let i = 0; i < 100 && (await centre.item('voice-test')).state !== 'added'; i++) await new Promise(r => setTimeout(r, 10)); assert.equal((await centre.item('voice-test')).state, 'added'); };
  await added();
  const model = join(dir, 'voice-test', 'files', 'onnx', 'model.onnx');
  writeFileSync(model, 'short');
  assert.equal((await centre.item('voice-test')).state, 'available');
  rmSync(model);
  assert.equal((await centre.item('voice-test')).state, 'available');
  await added();
});

test('a voice model that Settings › Voice already has shows as added and is not downloaded twice', async () => {
  const { voiceElsewhere } = await import('../src/services/downloads/voice-elsewhere.ts');
  const home = folder(), env = { DPRO_GENVR_VOICES: join(home, 'voices'), DPRO_GENVR_VOICE_MODELS: join(home, 'models'), DPRO_PORTABLE_VOICES: join(home, 'portable'), GIRRU_WHISPER_MODELS: join(home, 'whisper') };
  const { open, calls } = publisher(), elsewhere = voiceElsewhere(env);
  const centre = createDownloadCentre({ folder: folder(), list: setList(), open, freeBytes: plenty, elsewhere });
  const state = async () => (await centre.item('voice-test')).state;
  const put = (path, data) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, data); };
  assert.equal(await state(), 'available');
  // A portable engine: its note at the same revision and every file at its size.
  for (const [path, data] of Object.entries(FILES)) put(join(home, 'portable', 'test', 'model', path), data);
  assert.equal(await state(), 'available', 'files without the finished note do not count');
  put(join(home, 'portable', 'test', 'model-ready.json'), JSON.stringify({ revision: 'abc123' }));
  const row = await centre.item('voice-test');
  assert.equal(row.state, 'added'); assert.equal(row.managed, true, 'Settings › Voice removes it, not this page');
  assert.equal((await centre.add({ id: 'voice-test' })).state, 'added'); assert.equal(calls.length, 0);
  rmSync(join(home, 'portable', 'test', 'model', 'config.json'));
  assert.equal(await state(), 'available');
  // An Apple-chip model: the marker and a filled snapshot.
  put(join(home, 'voices', 'test.installed.json'), '{}');
  assert.equal(await state(), 'available', 'the marker alone is not enough');
  put(join(home, 'models', 'models--test--voice', 'snapshots', 'x', 'model'), 'x');
  assert.equal(await state(), 'added');
  // Listening: the folder Girru looks in first; a cut file does not count.
  const whisper = { id: 'whisper-large', file: { kind: 'file', name: 'w.bin', bytes: 4 } };
  put(join(home, 'whisper', 'w.bin'), 'abc'); assert.equal(await elsewhere(whisper), false);
  put(join(home, 'whisper', 'w.bin'), 'abcd'); assert.equal(await elsewhere(whisper), true);
});

test('a file the publisher does not have yet says so', async () => {
  const centre = createDownloadCentre({ folder: folder(), list: setList(), open: async () => ({ status: 404, headers: {}, body: (async function* () {})() }), freeBytes: plenty });
  await centre.add({ id: 'voice-test' });
  for (let i = 0; i < 100 && (await centre.item('voice-test')).state !== 'failed'; i++) await new Promise(r => setTimeout(r, 10));
  const row = await centre.item('voice-test');
  assert.equal(row.state, 'failed'); assert.equal(row.reason, 'not-published');
});
