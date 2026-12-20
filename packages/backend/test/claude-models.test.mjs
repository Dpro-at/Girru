// Claude model IDs in one place (#428): a retired ID stored before an upgrade is replaced when it is read.
// Run: node --import tsx --test test/claude-models.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

const { CLAUDE_MODELS, DEFAULT_CLAUDE_MODEL, SUPPORTED_CLAUDE_MODELS, RETIRED_CLAUDE_MODELS, currentClaudeModel } = await import('../src/llm/claude-models.ts');

test('the default is Sonnet and every replacement is a supported model', () => {
  assert.equal(DEFAULT_CLAUDE_MODEL, 'claude-sonnet-5-5');
  assert.deepEqual([...SUPPORTED_CLAUDE_MODELS], [CLAUDE_MODELS.opus, CLAUDE_MODELS.sonnet, CLAUDE_MODELS.haiku]);
  for (const [retired, replacement] of Object.entries(RETIRED_CLAUDE_MODELS)) {
    assert.ok(SUPPORTED_CLAUDE_MODELS.includes(replacement), retired);
    assert.ok(!SUPPORTED_CLAUDE_MODELS.includes(retired), retired);
  }
});

test('a retired ID maps to its replacement', () => {
  assert.equal(currentClaudeModel('claude-sonnet-4-5-20250929'), 'claude-sonnet-5-5');
  assert.equal(currentClaudeModel('claude-sonnet-4-5'), 'claude-sonnet-5-5');
  assert.equal(currentClaudeModel('claude-sonnet-4.5'), 'claude-sonnet-5-5');
});

test('an empty value gives the default', () => {
  for (const empty of [undefined, null, '']) assert.equal(currentClaudeModel(empty), DEFAULT_CLAUDE_MODEL);
});

test('any other ID is returned unchanged', () => {
  for (const id of ['claude-opus-5-5', 'claude-haiku-5-5', 'claude-opus-4-6', 'claude-haiku-4-5-20251001', 'qwen3:8b', 'constructor', 'toString']) {
    assert.equal(currentClaudeModel(id), id);
  }
});

test('the Claude client sends the replacement for a saved retired ID (no network: fetch is stubbed)', async () => {
  const { ClaudeClient } = await import('../src/llm/claude-client.ts');
  const realFetch = globalThis.fetch;
  const sent = [];
  globalThis.fetch = async (url, init) => {
    sent.push(JSON.parse(init.body).model);
    return new Response(JSON.stringify({ content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn' }), { status: 200 });
  };
  try {
    for (const saved of ['claude-sonnet-4-5-20250929', '', 'claude-opus-4-6']) await new ClaudeClient('test-key', saved).sendMessage([{ role: 'user', content: 'hi' }]);
    await new ClaudeClient('test-key').sendMessage([{ role: 'user', content: 'hi' }]);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.deepEqual(sent, ['claude-sonnet-5-5', 'claude-sonnet-5-5', 'claude-opus-4-6', 'claude-sonnet-5-5']);
});
