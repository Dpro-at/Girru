// AI-HEALTH-01: a real connection check sends one tiny question and reports only the outcome.
// Run: node --import tsx --test test/ai-health.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { checkAiTool, HEALTH_PROMPT } from '../src/onboarding/ai-health.ts';

const tool = (over = {}) => ({ id: 'claude', name: 'Claude Code', installed: true, signedIn: true, install: null, signIn: 'claude', ...over });
const tools = list => async () => list;

test('an app that answers "yes" is connected; it is asked once, read-only, in an empty folder that is removed after', async () => {
  const calls = [];
  const r = await checkAiTool('claude', { tools: tools([tool()]), run: async (model, folder, prompt, signal, options) => { calls.push({ model, folder, prompt, options, exists: existsSync(folder) }); return 'Yes.'; } });
  assert.equal(r.state, 'ok'); assert.equal(r.id, 'claude'); assert.ok(r.ms >= 0);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].model, 'subscription:claude'); assert.equal(calls[0].prompt, HEALTH_PROMPT);
  assert.deepEqual(calls[0].options, { readOnly: true }); assert.equal(calls[0].exists, true);
  assert.equal(existsSync(calls[0].folder), false, 'the temporary folder is removed');
});

test('not installed is reported without running anything', async () => {
  let ran = false;
  const r = await checkAiTool('codex', { tools: tools([tool({ id: 'codex', installed: false })]), run: async () => { ran = true; return 'yes'; } });
  assert.equal(r.state, 'not_installed'); assert.equal(ran, false);
});

test('a failure says not signed in when no login is saved, otherwise no answer; a plan block is named', async () => {
  const fail = message => async () => { throw new Error(message); };
  assert.equal((await checkAiTool('claude', { tools: tools([tool({ signedIn: false })]), run: fail('cli_failed') })).state, 'not_signed_in');
  assert.equal((await checkAiTool('claude', { tools: tools([tool()]), run: fail('cli_failed') })).state, 'no_answer', 'a saved login that does not answer is not "connected"');
  assert.equal((await checkAiTool('claude', { tools: tools([tool()]), run: fail('subscription_org_blocked') })).state, 'plan_blocked');
  assert.equal((await checkAiTool('claude', { tools: tools([tool()]), run: async () => 'I cannot help with that.' })).state, 'no_answer');
  assert.equal((await checkAiTool('claude', { tools: tools([tool()]), run: async () => 'I may not simply say yes to that.' })).state, 'no_answer', 'a refusal that contains the word is not an answer');
});

test('a slow app is stopped at the time limit', async () => {
  const r = await checkAiTool('claude', { tools: tools([tool()]), timeoutMs: 50, run: (_m, _f, _p, signal) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('cancelled')))) });
  assert.equal(r.state, 'no_answer');
});
