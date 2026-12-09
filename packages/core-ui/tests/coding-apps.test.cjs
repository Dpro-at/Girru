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

test('"Also in" (M41): each app\'s copy and state pass through, with only the reviewed fields', () => {
  const { projectFilesResponse, projectFilesWherePath } = require('../src/project-files-contract.js');
  const path = projectFilesWherePath('p1', 'm1');
  const r = projectFilesResponse(path, 200, { where: { id: 'm1', kind: 'memory', version: 2, inBrief: true, files: [], folderMissing: false, ownerFiles: [], apps: [
    { app: 'claude-code', name: 'Claude Code', state: 'written', path: 'memory/girru_m1.md', absolute: '/h/.claude/projects/x/memory/girru_m1.md' },
    { app: 'codex', name: 'Codex', state: 'written', path: 'AGENTS.md', line: 14, secret: 'x' },
    { app: 'antigravity', name: 'Antigravity', state: 'changed', path: 'GEMINI.md', line: 9, text: 'npm run ship' },
    { app: 'bad app', name: 'x', state: 'written', path: 'x' },
    { app: 'qwen-code', name: 'Qwen Code', state: 'weird', path: 'QWEN.md' },
  ] } });
  assert.deepEqual(r.where.apps.map((a) => [a.app, a.state]), [['claude-code', 'written'], ['codex', 'written'], ['antigravity', 'changed']]);
  assert.equal(r.where.apps[1].line, 14);
  assert.equal(r.where.apps[1].secret, undefined);
  assert.equal(r.where.apps[2].text, 'npm run ship');
  assert.ok(r.where.apps[0].absolute.endsWith('girru_m1.md'));
});
