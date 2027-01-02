import test from 'node:test';
import assert from 'node:assert/strict';
import { USAGE_ROWS, plainModel, summarizeUsage } from '../src/services/usage-summary.ts';

const sum = (project_id, model, n, exact = 1, cached = null) => ({ project_id, project: project_id && `Project ${project_id}`, model, tokens_in: n, tokens_out: 1, cached, replies: 1, exact });
const totals = (rows) => rows.reduce((t, r) => [t[0] + r.tokensIn, t[1] + r.tokensOut, t[2] + (r.tokensCached ?? 0), t[3] + r.replies, t[4] + r.exactReplies], [0, 0, 0, 0, 0]);

test('101 projects and 201 models lose nothing: the smallest are one last row, and both lists have the same totals', () => {
  const rows = [...Array.from({ length: 101 }, (_, i) => sum(`p${i}`, 'qwen3:8b', 1000 - i, i % 2)), ...Array.from({ length: 201 }, (_, i) => sum(null, `model-${i}`, 10 + i, 1, i))];
  const u = summarizeUsage(rows, 7), all = [rows.reduce((n, r) => n + r.tokens_in, 0), 302, 20100, 302, 50 + 201];
  assert.deepEqual(totals(u.models), all); assert.deepEqual(totals(u.projects), all);
  assert.deepEqual([u.models.length, u.projects.length], [USAGE_ROWS, USAGE_ROWS]);
  assert.deepEqual([u.projects.at(-1).others, u.models.at(-1).others], [3, 103]);
  assert.ok(u.projects.slice(0, -1).every((p) => p.others === undefined));
});
test('earlier sessions of a coding app count for the app and its model, and an estimate among them stays visible', () => {
  const hex = (i) => i.toString(16).padStart(32, '0');
  const u = summarizeUsage(Array.from({ length: 201 }, (_, i) => sum(null, `subscription:codex:${hex(i)}${i % 2 ? '/gpt-6' : ''}`, 1, i === 200 ? 0 : 1)), 7);
  assert.deepEqual(u.models.map((m) => [m.model, m.replies, m.exactReplies]).sort(), [['subscription:codex', 101, 100], ['subscription:codex/gpt-6', 100, 100]]);
  for (const [a, b] of [['subscription:claude', 'subscription:claude'], ['subscription:claude/opus', 'subscription:claude/opus'], ['provider:x/y', 'provider:x/y'], ['qwen3:8b', 'qwen3:8b']]) assert.equal(plainModel(a), b);
});
test('no replies, no rows', () => assert.deepEqual(summarizeUsage([], 1), { days: 1, models: [], projects: [] }));
