// M44 live finding: agents guess Log times; Girru stamps new lines with the time the file was written.
import test from 'node:test';
import assert from 'node:assert/strict';
import { clockLog } from '../src/services/task-file-format.ts';

const written = new Date('2026-12-10T14:35:20Z');
test('a new guessed, approximate or missing time becomes the time the file was written', () => {
  const out = clockLog([
    '2026-12-10 09:30 UTC (approx.) · Bailey 35 · Old line',
    '2026-12-10 10:55 UTC (approx.) · Bailey 35 · Removed the name markers',
    'Bailey 35 · Ticked the item',
    '2026-12-10 10:55 · Bailey 35 · Far from the write time',
    '2026-12-10 14:31 · Bailey 35 · Close to the write time',
  ], ['2026-12-10 09:30 UTC (approx.) · Bailey 35 · Old line'], written);
  assert.deepEqual(out, [
    '2026-12-10 09:30 UTC (approx.) · Bailey 35 · Old line',
    '2026-12-10 14:35 · Bailey 35 · Removed the name markers',
    '2026-12-10 14:35 · Bailey 35 · Ticked the item',
    '2026-12-10 14:35 · Bailey 35 · Far from the write time',
    '2026-12-10 14:31 · Bailey 35 · Close to the write time',
  ]);
});

test('a date with a bracket note such as "(time unknown)" gets the real time, without the date twice', () => {
  const out = clockLog(['2026-12-10 (time unknown) · Cameron 18 · Reviewed the pages'], [], written);
  assert.deepEqual(out, ['2026-12-10 14:35 · Cameron 18 · Reviewed the pages']);
});

test('field lines written without the dash are read, and the task is marked to be written back in the format', async () => {
  const { readTasks, writeTask } = await import('../src/services/task-file-format.ts');
  const file = readTasks('## T-1 · Bakery site\nState: in progress\nDepartment: development\nAgent: Bailey 35\nPriority: normal\nWorked on by: Bailey 35\n### Done\n- [x] styles.css\n### Log\n- 2026-12-10 09:30 · Bailey 35 · Started\n');
  const t = file.tasks[0];
  assert.equal(t.problem, null);
  assert.equal(t.loose, true);
  assert.equal(t.task.state, 'in progress');
  assert.equal(t.task.agent, 'Bailey 35');
  assert.match(writeTask(t.task), /^- State: in progress$/m);
  // Outside the field area a line without a dash is still a problem.
  assert.ok(readTasks('## T-2 · X\n- State: open\n### Done\nState: done\n').tasks[0].problem);
  assert.equal(readTasks('## T-3 · Y\n- State: open\n').tasks[0].loose, undefined);
});
