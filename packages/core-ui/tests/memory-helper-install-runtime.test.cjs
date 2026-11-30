// Board MH-I (approved 2026-11-30): Ollama is needed for memory. The Ollama row of
// Setup › Your AI tools and the helper's card say so and install it on the owner's
// click; the chat model stays optional. Pure rendering and a stub client: no network.
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('../node_modules/react');
const { renderToStaticMarkup } = require('../node_modules/react-dom/server');
const C = require('../src/memory-helper-contract.js');
const H = require('../src/MemoryHelper.tsx');

const MB = 1024 * 1024;
const LINUX = 'curl -fsSL https://ollama.com/install.sh | sh';
const st = (over = {}) => ({ enabled: true, phase: 'fallback', reason: 'runtime_missing', error: null, model: 'qwen3-embedding:0.6b', completedBytes: 0, sizeBytes: 640 * MB, percent: null, attempts: 1, nextTryAt: null, readyAt: null, remaining: 0, runtime: { installed: false, running: false }, worker: null, ...over });
const inst = (over = {}) => ({ phase: 'idle', completedBytes: 0, sizeBytes: null, error: null, command: null, ...over });

test('the row: needed for memory → installing steps → getting memory ready → ready; a failure offers Try again', () => {
  assert.deepEqual(H.ollamaRow(st(), inst()), { line: 'Not installed · needed for memory', state: null, action: 'install' });
  assert.equal(H.ollamaRow(st(), inst({ phase: 'downloading', completedBytes: 50 * MB, sizeBytes: 200 * MB })).line, 'Installing Ollama · downloading 25%');
  assert.match(H.ollamaRow(st(), inst({ phase: 'verifying' })).line, /checking it is the real Ollama/);
  assert.deepEqual(H.ollamaRow(st(), inst({ phase: 'failed', error: 'signature' })), { line: 'Could not install · the download was not signed by Ollama', state: 'problem', action: 'retry' });
  assert.match(H.ollamaRow(st(), inst({ phase: 'terminal', command: LINUX })).line, /terminal below/);
  assert.equal(H.ollamaRow(st({ phase: 'downloading', reason: null, completedBytes: 320 * MB, runtime: { installed: true, running: true } }), inst({ phase: 'done' })).line, 'Installed · getting memory ready 50%');
  assert.deepEqual(H.ollamaRow(st({ phase: 'ready', reason: null, runtime: { installed: true, running: true } }), inst()), { line: 'Installed · memory ready', state: 'ok', action: null });
  assert.deepEqual(H.ollamaRow(st({ phase: 'waiting', reason: null }), inst()), { line: 'Not checked yet', state: null, action: 'check' }, 'never stuck on looking');
});

test('the contract: POST install without a body; the reply keeps only safe fields; only the official Linux command passes', () => {
  assert.equal(C.allowedMemoryHelper('POST', C.MEMORY_HELPER_INSTALL_PATH, undefined), true);
  assert.equal(C.allowedMemoryHelper('POST', C.MEMORY_HELPER_INSTALL_PATH, { url: 'x' }), false);
  assert.equal(C.allowedMemoryHelper('GET', C.MEMORY_HELPER_INSTALL_PATH), false);
  const r = C.memoryHelperResponse(C.MEMORY_HELPER_INSTALL_PATH, 200, { install: { phase: 'terminal', command: LINUX, path: '/tmp/x' } });
  assert.deepEqual(r, { install: { phase: 'terminal', completedBytes: 0, sizeBytes: null, error: null, command: LINUX } });
  assert.equal(C.helperInstall({ phase: 'terminal', command: 'rm -rf ~' }).command, null, 'any other command is dropped');
  assert.equal(C.helperInstall({ phase: 'weird', error: 'ENOENT /Users/x' }).phase, 'idle');
});

test('the card: "Memory needs Ollama" with Install when it is missing; the controller posts once and reads again', async () => {
  const state = { phase: 'ready', status: st(), needsYou: true, rate: null, busy: false, ram: null, settings: null, candidates: [], install: inst() };
  const html = renderToStaticMarkup(React.createElement(H.HelperDetails, { st: state, onRetry() {}, onInstall() {} }));
  assert.match(html, /Memory needs Ollama/);
  assert.match(html, />Install Ollama</);
  assert.doesNotMatch(html, /Try now/);
  const calls = [];
  const c = new H.MemoryHelperController({ request: async (q) => { calls.push(q); return q.path === C.MEMORY_HELPER_INSTALL_PATH ? { status: 200, body: { install: inst({ phase: 'downloading' }) } } : { status: 200, body: { status: st(), row: { state: 'needs_you' }, ram: null, settings: null, candidates: [], install: inst({ phase: 'downloading' }) } }; } });
  const i = await c.installRuntime();
  assert.equal(i.phase, 'downloading');
  assert.deepEqual(calls.map((q) => [q.method, q.path]), [['POST', C.MEMORY_HELPER_INSTALL_PATH], ['GET', C.MEMORY_HELPER_PATH]]);
  c.dispose();
});
