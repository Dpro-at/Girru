'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { systemMachineId, machineIdHash } = require('../src/machine-id.cjs');
test('the fixed computer ID comes from the system and leaves only as a hash', () => {
  const mac = systemMachineId('darwin', () => '  "IOPlatformUUID" = "12345678-ABCD-4ABC-8ABC-123456789ABC"\n');
  assert.equal(mac, '12345678-ABCD-4ABC-8ABC-123456789ABC');
  const win = systemMachineId('win32', (file, _args, opts) => { assert.match(file, /System32\\reg\.exe$/i); assert.match(opts.cwd, /System32$/i); return '    MachineGuid    REG_SZ    87654321-abcd-4abc-8abc-cba987654321\r\n'; });
  assert.equal(win, '87654321-abcd-4abc-8abc-cba987654321');
  assert.equal(systemMachineId('linux', null, () => '0123456789abcdef0123456789abcdef\n'), '0123456789abcdef0123456789abcdef');
  assert.equal(systemMachineId('darwin', () => { throw new Error('no ioreg'); }), null);
  const h = machineIdHash(mac);
  assert.match(h, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(h, machineIdHash(mac.toLowerCase()), 'same computer, same ID');
  assert.ok(!h.includes(mac) && !h.toLowerCase().includes('12345678'));
  assert.equal(machineIdHash(null), null);
});
test('this Mac gives a fixed ID that stays the same', { skip: process.platform !== 'darwin' }, () => {
  const a = systemMachineId(), b = systemMachineId();
  assert.ok(a); assert.equal(a, b);
});
