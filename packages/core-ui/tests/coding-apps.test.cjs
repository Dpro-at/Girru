// MEM-UNIFY-01 (board M42): Settings › Memory › Sources › Coding apps — the window's API check.
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { allowedMemoryBridge, memoryBridgeResponse } = require('../src/memory-bridge-contract.js');
const { allowed } = require('../scripts/application-server.cjs');

test('the window lets the coding-apps requests through, and only those shapes', () => {
  assert.ok(allowed('GET', '/api/memory-bridge/coding-apps'));
  assert.ok(allowedMemoryBridge('PUT', '/api/memory-bridge/coding-apps/codex', { on: false }));
  assert.ok(allowedMemoryBridge('POST', '/api/memory-bridge/coding-apps', { known: 'qwen-code' }));
  assert.ok(allowedMemoryBridge('POST', '/api/memory-bridge/coding-apps', { name: 'Mine', file: 'MINE.md', folder: '~/.mine' }));
  assert.ok(allowedMemoryBridge('DELETE', '/api/memory-bridge/coding-apps/app-12345678'));
  assert.ok(allowedMemoryBridge('POST', '/api/memory-bridge/coding-apps/rewrite'));
  assert.ok(!allowedMemoryBridge('PUT', '/api/memory-bridge/coding-apps/codex', { on: 'yes' }));
  assert.ok(!allowedMemoryBridge('POST', '/api/memory-bridge/coding-apps', { known: 'qwen-code', extra: 1 }));
  assert.ok(!allowedMemoryBridge('PUT', '/api/memory-bridge/coding-apps/../x', { on: true }));
});

test('the answers keep only the reviewed fields', () => {
  const r = memoryBridgeResponse('/api/memory-bridge/coding-apps', 200, { unify: true, secret: 'x',
    apps: [{ id: 'codex', name: 'Codex', reads: 'AGENTS.md, chats', writes: 'AGENTS.md', on: true, builtIn: true, folder: '/h/.codex', lastWrite: '2026-12-09T10:00:00.000Z', extra: 1 }],
    available: [{ id: 'qwen-code', name: 'Qwen Code', file: 'QWEN.md', folder: '~/.qwen' }] });
  assert.equal(r.unify, true);
  assert.equal(r.secret, undefined);
  assert.deepEqual(r.apps[0], { id: 'codex', name: 'Codex', reads: 'AGENTS.md, chats', writes: 'AGENTS.md', on: true, builtIn: true, folder: '/h/.codex', lastWrite: '2026-12-09T10:00:00' });
  assert.equal(r.available[0].file, 'QWEN.md');
  assert.deepEqual(memoryBridgeResponse('/api/memory-bridge/coding-apps', 409, { error: 'Codex is already in the list', code: 'exists' }), { code: 'exists' });
  const w = memoryBridgeResponse('/api/memory-bridge/coding-apps/rewrite', 200, { result: { written: 2, conflicts: 0 }, apps: [] });
  assert.deepEqual(w.result, { written: 2, conflicts: 0 });
});
