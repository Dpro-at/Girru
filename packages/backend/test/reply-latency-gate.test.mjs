// Memory plan Phase 3: a cheap reply-latency gate (stubbed model, synthetic memories).
// Runs scripts/memory-baseline/reply-latency.mjs in its own throwaway data folder and
// fails when memory work before the model gets slower than the plan's target:
//   first reply after a start (with the server's warm-up)  <= 250 ms
//   later replies (p95)                                    <= 100 ms
// Local Mac numbers at this size: about 20 ms and 3 ms, so the limits leave room for slow CI runners.
// Numbers only: no memory text is read or printed. No network (stub model on loopback).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const backendDir = fileURLToPath(new URL('../', import.meta.url));
export const FIRST_REPLY_MAX_MS = 250;
export const LATER_P95_MAX_MS = 100;

test('reply-latency gate: memory work before the model stays under the targets', () => {
  const out = join(mkdtempSync(join(tmpdir(), 'ap-latency-gate-')), 'report.json');
  try {
    const r = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/memory-baseline/reply-latency.mjs', '--size', '5000', '--turns', '5', '--warm', 'on', '--stub-ms', '50', '--out', out],
      { cwd: backendDir, encoding: 'utf8', timeout: 240_000, env: { ...process.env, GIRRU_BENCH_DATA: '' } });
    assert.equal(r.status, 0, `the measurement ran (exit ${r.status}): ${(r.stderr || '').split('\n').slice(-5).join(' | ')}`);
    const report = JSON.parse(readFileSync(out, 'utf8'));
    assert.equal(report.warmUp?.rows, 5000, 'the warm-up loaded every memory');
    const first = report.cold.beforeModelMs.max;
    const later = report.warm.beforeModelMs.p95;
    assert.ok(first <= FIRST_REPLY_MAX_MS, `first reply after a start: ${first} ms of memory work (limit ${FIRST_REPLY_MAX_MS})`);
    assert.ok(later <= LATER_P95_MAX_MS, `later replies p95: ${later} ms of memory work (limit ${LATER_P95_MAX_MS})`);
  } finally { rmSync(join(out, '..'), { recursive: true, force: true }); }
});
