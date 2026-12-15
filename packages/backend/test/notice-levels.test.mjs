// NOTICE-KINDS-01 (phone board P53): the computer, not the agent, decides how much care a request needs.
// Run: node --import tsx --test test/notice-levels.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const backendDir = fileURLToPath(new URL('../', import.meta.url));
const A = await import(join(backendDir, 'src/tools/approvals.ts'));

test('delete cannot be undone; every other or unknown category is careful', () => {
  assert.equal(A.approvalLevel('delete'), 'final');
  for (const c of ['message', 'money', 'install', 'settings', 'browser', 'network', 'other', null, undefined, 'something-new']) assert.equal(A.approvalLevel(c), 'careful', String(c));
  assert.deepEqual([...A.NOTICE_LEVELS], ['ask', 'careful', 'final']);
});
