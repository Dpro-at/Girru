// SEC-STORAGE-PATH-01 / SEC-STORAGE-SSRF-01: storage keys never leave the storage
// folder, and URL sources are public http(s) only.
// Run: node --import tsx --test test/storage-path-containment.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const backendDir = process.cwd();
const dataDir = mkdtempSync(join(tmpdir(), 'ap-storage-data-'));
process.env.AGENT_PLAYER_DATA_DIR = dataDir; // never the real .data
test.after(() => rmSync(dataDir, { recursive: true, force: true }));
const { assertStorageKeyParts } = await import(join(backendDir, 'src/services/storage-manager.ts'));
const { LocalStorageProvider } = await import(join(backendDir, 'src/services/storage-providers/local.provider.ts'));

test('key parts: plain names only', () => {
  assertStorageKeyParts('cdn', 'files', 'photo 1.png');
  assertStorageKeyParts('cache', 'extensions/my-app/images', 'a.b.c');
  for (const [zone, category, filename] of [
    ['cdn', 'files', '../../../../.zshrc'],
    ['cdn', 'files', '..'],
    ['cdn', 'files', 'a/b'],
    ['cdn', 'files', 'a\\b'],
    ['cdn', 'files', 'a\u0000b'],
    ['cdn', '../..', 'x'],
    ['cdn', 'files/../../..', 'x'],
    ['cdn', '/abs', 'x'],
    ['cdn', '', 'x'],
    ['avatars', 'files', 'x'],
    ['../x', 'files', 'x'],
  ]) {
    assert.throws(() => assertStorageKeyParts(zone, category, filename), `${zone} | ${category} | ${filename}`);
  }
});

test('local provider refuses keys outside its folder', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ap-storage-'));
  const base = join(root, 'uploads');
  try {
    const p = new LocalStorageProvider(base);
    await p.put('cdn/files/ok.txt', Buffer.from('ok'));
    assert.equal(readFileSync(join(base, 'cdn/files/ok.txt'), 'utf8'), 'ok');
    await assert.rejects(p.put('cdn/files/../../../escaped.txt', Buffer.from('x')));
    await assert.rejects(p.put(join(root, 'abs-escaped.txt'), Buffer.from('x')));
    assert.equal(existsSync(join(root, 'abs-escaped.txt')), false);
    assert.equal(existsSync(join(root, 'escaped.txt')), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('storage manager refuses traversal and non-public URL sources before writing', async () => {
  {
    const { getStorageManager } = await import(join(backendDir, 'src/services/storage-manager.ts'));
    const mgr = getStorageManager();
    await assert.rejects(mgr.save({ zone: 'cdn', category: 'files', data: Buffer.from('x'), filename: '../../../../escaped.txt' }), /Invalid file name/);
    await assert.rejects(mgr.save({ zone: 'cdn', category: '../../..', data: Buffer.from('x'), filename: 'x.txt' }), /Invalid storage category/);
    for (const url of ['http://127.0.0.1:1/', 'http://localhost/', 'http://169.254.169.254/latest/meta-data/', 'http://[::1]/']) {
      await assert.rejects(mgr.save({ zone: 'cdn', category: 'files', data: url, filename: 'u.bin' }), /URL not allowed/, url);
    }
  }
});
