// M44 live finding: the lead stopped a working sub-session because no reply or file showed yet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runProgress } from '../src/tools/tasks/sessions.ts';

test('a working run says how long it runs, its steps, its last step and the files it wrote', () => {
  const now = Date.parse('2026-12-10T14:40:00Z');
  const parts = [
    { kind: 'tools', step: 1, calls: [{ id: 'a', name: 'read', input: '{"path":"index.html"}' }] },
    { kind: 'text', text: 'Working.' },
    { kind: 'tools', step: 2, calls: [{ id: 'b', name: 'write', input: '{"path":"images/shop-front.svg","content":"<svg/>"}' }, { id: 'c', name: 'edit', input: 'not json' }] },
  ];
  const p = runProgress({ startedAt: now - 2 * 60000, lastStepAt: now - 30000, parts }, now);
  assert.equal(p.runningMinutes, 2);
  assert.equal(p.toolSteps, 3);
  assert.equal(p.lastStep, 'edit');
  assert.deepEqual(p.filesWritten, ['images/shop-front.svg']);
  assert.match(p.hint, /^Moving/);
  assert.match(runProgress({ startedAt: now - 20 * 60000, lastStepAt: now - 8 * 60000, parts: [] }, now).hint, /ask the owner before stopping/);
});
