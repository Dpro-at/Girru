// A reply that ends with a known reason keeps that reason, so the chat says why (not "Something went wrong").
// Run: node --import tsx --test test/chat-run-error-codes.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
const { ChatRun } = await import('../src/services/chat-runs.ts');
const { KEPT_ERROR_CODES } = await import('../src/repositories/chat-conversations.ts');

test('a coding app refused for the organization or out of plan usage keeps its reason on the run and in the saved message', () => {
  for (const code of ['subscription_org_blocked', 'usage_limit', 'model_unavailable']) {
    const run = new ChatRun('run-' + code, 'owner', 'session', 0, () => 0);
    run.push({ type: 'error', code });
    assert.equal(run.error, code);
    assert.ok(KEPT_ERROR_CODES.includes(code), `${code} is saved with the message, so reopening the chat still says why`);
  }
  const other = new ChatRun('run-other', 'owner', 'session', 0, () => 0);
  other.push({ type: 'error', code: 'something_unknown' });
  assert.equal(other.error, 'failed', 'an unknown code stays generic');
});

test('a steer the run never took comes back on the end event; a taken one does not', () => {
  const run = new ChatRun('run-steer', 'owner', 'session', 0, () => 0);
  assert.equal(run.steer('first'), true);
  assert.equal(run.hasSteers(), true);
  assert.deepEqual(run.takeSteers(), ['first']);
  assert.equal(run.steer('second'), true);
  run.finish('complete', 1);
  const end = run.since(0).at(-1).frame;
  assert.equal(end.type, 'end');
  assert.deepEqual(end.unusedSteers, ['second']);
  const clean = new ChatRun('run-clean', 'owner', 'session', 0, () => 0);
  clean.finish('complete', 1);
  assert.equal(clean.since(0).at(-1).frame.unusedSteers, undefined);
});

test('a stop names who stopped the reply; the owner\'s own stop keeps "you stopped this reply"', () => {
  const byAgent = new ChatRun('run-by-agent', 'owner', 'session', 0, () => 0);
  byAgent.requestStop('Main Agent (session_stop)');
  byAgent.noteStopReason();
  assert.equal(byAgent.parts.find((p) => p.kind === 'notice')?.text, 'Stopped by Main Agent (session_stop).');
  const byOwner = new ChatRun('run-by-owner', 'owner', 'session', 0, () => 0);
  byOwner.requestStop();
  byOwner.noteStopReason();
  assert.equal(byOwner.parts.find((p) => p.kind === 'notice')?.text, 'Stopped: you stopped this reply.');
});

test('a company that asks to wait shows at once (live), and why it stopped has its own words', async () => {
  const run = new ChatRun('run-wait', 'owner', 'session', 0, () => 0);
  const live = []; run.emitter.on('preview', p => live.push(p));
  run.push({ type: 'notice', code: 'rate_limited', waitSec: 18 });
  assert.equal(live.length, 1, 'it does not wait for the finished reply');
  assert.equal(live[0].type, 'preview');
  assert.equal(live[0].waitSec, 18);
  assert.equal(run.livePreview().waitSec, 18, 'a screen that opens later still gets the seconds that are left');
  run.push({ type: 'error', code: 'provider_no_credit' });
  assert.equal(run.error, 'provider_no_credit');
  assert.ok(KEPT_ERROR_CODES.includes('provider_no_credit'));
  const { runStopText } = await import('../src/services/chat-reply-text.ts');
  const model = runStopText('model_unavailable', false);
  for (const code of ['provider_no_credit', 'provider_key_refused', 'provider_vault_locked', 'provider_busy', 'provider_timeout']) {
    assert.match(runStopText(code, false), /^Stopped: /);
    assert.notEqual(runStopText(code, false), model);
  }
});
