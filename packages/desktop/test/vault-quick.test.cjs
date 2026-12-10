'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createVaultQuick } = require('../src/vault-quick.cjs');

const safeStorage = { isEncryptionAvailable: () => true, encryptString: s => Buffer.from('enc:' + Buffer.from(s).toString('base64')), decryptString: b => Buffer.from(String(b).slice(4), 'base64').toString() };
const key = 'ab'.repeat(32);

test('Touch ID: the quick key is kept only encrypted and given back only after Touch ID', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vault-quick-'));
  let touch = true;
  const q = createVaultQuick({ root, safeStorage, platform: 'darwin', systemPreferences: { canPromptTouchID: () => true, promptTouchID: async () => { if (!touch) throw new Error('cancelled'); } } });
  assert.equal(q.available(), true); assert.equal(q.has(), false);
  assert.equal(q.save('not-a-key'), false);
  assert.equal(q.save(key), true);
  assert.ok(!fs.readFileSync(path.join(root, 'vault-quick.bin'), 'utf8').includes(key), 'never stored in plain text');
  assert.equal(await q.unlock('unlock the Vault'), key);
  touch = false; assert.equal(await q.unlock(), null, 'cancelled Touch ID gives nothing');
  q.forget(); assert.equal(q.has(), false); touch = true; assert.equal(await q.unlock(), null);
});
test('Touch ID: not offered on Windows and Linux, or without Touch ID', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vault-quick-'));
  for (const [platform, canPromptTouchID] of [['win32', () => true], ['linux', () => true], ['darwin', () => false]]) {
    const q = createVaultQuick({ root, safeStorage, platform, systemPreferences: { canPromptTouchID } });
    assert.equal(q.available(), false); assert.equal(q.save(key), false);
  }
});
