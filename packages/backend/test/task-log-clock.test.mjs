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
