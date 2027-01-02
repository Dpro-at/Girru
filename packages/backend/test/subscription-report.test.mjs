import test from 'node:test';
import assert from 'node:assert/strict';
import { subscriptionUsage, usageCounter, failureHint, subscriptionError, errorHint } from '../src/services/subscription-report.ts';
import { subscriptionFailureFields } from '../src/services/subscription-chat.ts';
const lines = (...rows) => rows.map((r) => JSON.stringify(r)).join('\n');

test('the app\'s own token counts are read, with the cached part kept apart', () => {
  const claude = { type: 'result', result: 'OK', usage: { input_tokens: 10, cache_creation_input_tokens: 200, cache_read_input_tokens: 5000, output_tokens: 30 } };
  assert.deepEqual(subscriptionUsage('claude', JSON.stringify(claude)), { tokensIn: 210, tokensCached: 5000, tokensOut: 30 });
  assert.deepEqual(subscriptionUsage('claude', lines({ type: 'assistant', usage: { input_tokens: 9, output_tokens: 9 } }, claude)), { tokensIn: 210, tokensCached: 5000, tokensOut: 30 });
  const codex = { type: 'turn.completed', usage: { input_tokens: 1000, cached_input_tokens: 900, output_tokens: 40 } };
  assert.deepEqual(subscriptionUsage('codex', lines({ type: 'thread.started' }, codex)), { tokensIn: 100, tokensCached: 900, tokensOut: 40 });
});
test('no count is invented when the app did not report one', () => {
  for (const out of ['', 'partial', '{"type":"result"}', '{"type":"result","usage":{"input_tokens":"5","output_tokens":1}}', '{"type":"result","usage":{"input_tokens":-1,"output_tokens":1}}'])
    assert.equal(subscriptionUsage('claude', out), null, out);
  assert.equal(subscriptionUsage('codex', lines({ type: 'turn.failed' })), null);
  assert.equal(subscriptionUsage('gemini', lines({ event: 'result', result: { status: 'SUCCESS' }, usage: { input_tokens: 1, output_tokens: 1 } })), null);
  const agy = { event: 'result', result: { status: 'SUCCESS', usage: { input_tokens: 2440, output_tokens: 42, thinking_tokens: 38, cache_read_tokens: 15154, total_tokens: 2482 } } };
  assert.deepEqual(subscriptionUsage('gemini', lines(agy)), { tokensIn: 2440, tokensCached: 15154, tokensOut: 42 }); assert.equal(subscriptionUsage('gemini', lines(agy, agy)), null);
});
test('a report with a missing or impossible cached part is not taken as exact', () => {
  const codex = (usage) => subscriptionUsage('codex', lines({ type: 'turn.completed', usage }));
  for (const cached of [1001, -1, 0.5, '900', null, undefined]) assert.equal(codex({ input_tokens: 1000, cached_input_tokens: cached, output_tokens: 40 }), null, String(cached));
  assert.equal(codex({ input_tokens: 10.5, cached_input_tokens: 1, output_tokens: 1 }), null);
  const end = (n) => ({ type: 'turn.completed', usage: { input_tokens: n, cached_input_tokens: 0, output_tokens: 1 } });
  assert.equal(subscriptionUsage('codex', lines(end(10), end(20))), null, 'two final reports are unclear');
  assert.deepEqual(codex({ input_tokens: 1000, cached_input_tokens: 1000, output_tokens: 40 }), { tokensIn: 0, tokensCached: 1000, tokensOut: 40 });
  const claude = (extra) => subscriptionUsage('claude', JSON.stringify({ type: 'result', usage: { input_tokens: 5, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, ...extra } }));
  assert.deepEqual(claude({}), { tokensIn: 5, tokensCached: 0, tokensOut: 1 });
  for (const extra of [{ cache_read_input_tokens: 'x' }, { cache_creation_input_tokens: -2 }, { cache_read_input_tokens: undefined }]) assert.equal(claude(extra), null);
});
test('a reply is exact only when every call reported its tokens', () => {
  const c = usageCounter(500), u = { tokensIn: 100, tokensCached: 50, tokensOut: 10 };
  assert.deepEqual(c.total(), { tokensIn: 500, exact: false });
  c.started(); c.add(u); c.started(); c.add(u);
  assert.deepEqual(c.total(), { tokensIn: 200, tokensCached: 100, tokensOut: 20, exact: true });
  c.started(); // a call still running, or one that was cut off
  assert.deepEqual(c.total(), { tokensIn: 500, tokensCached: 100, tokensOut: 20, exact: false });
});
test('a failed call leaves its exit code and one fixed word, never the app\'s text', () => {
  assert.equal(failureHint(''), 'silent');
  assert.equal(failureHint('error: unknown option --restricted'), 'bad_option');
  assert.equal(failureHint('Error: getaddrinfo ENOTFOUND api.example.test'), 'network');
  assert.equal(failureHint('Please log in first'), 'not_signed_in');
  assert.equal(failureHint('something private: secret-value'), 'unknown');
  const fields = subscriptionFailureFields('subscription:claude', subscriptionError('cli_exit_1', 'bad_option'), false);
  assert.deepEqual(fields, { provider: 'subscription:claude', reason: 'cli_exit', exit: 1, hint: 'bad_option' });
  assert.equal(errorHint(Object.assign(Error('x'), { hint: 'secret-value' })), undefined);
  assert.equal(errorHint(subscriptionError('cli_failed', 'secret-value')), undefined);
});
