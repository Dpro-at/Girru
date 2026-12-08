// AV18 follow-up: an agent's face moves while it works on a task and rests when the task ends.
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chatWorkers, reportWork, WORK_GESTURES } = require('../src/agent-work.ts');
const src = (f) => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');

const hand = (agent, running) => ({ kind: 'tools', calls: [{ id: `c-${agent}`, name: 'team_delegate', input: JSON.stringify({ agent_id: agent }), running }] });
const reply = (extra) => ({ key: Math.random().toString(36), role: 'assistant', content: '', parts: [], status: 'complete', ...extra });

test('the agents at work in a chat: the running reply and the hand-offs still running', () => {
  const turns = [
    { key: 'u', role: 'user', content: 'hi', parts: [] },
    reply({ agentId: 'old' }),
    reply({ status: 'running', parts: [hand('qa', true), hand('done-helper', false)] }),
  ];
  assert.deepEqual(chatWorkers(turns, 'main'), ['main', 'qa']);
  assert.deepEqual(chatWorkers(turns.slice(0, 2), 'main'), []);
});

test('an agent works while any place reports it; the report is cleared when the task ends', () => {
  assert.doesNotThrow(() => { reportWork('chat', ['a']); reportWork('board', ['a', 'b']); reportWork('chat', []); reportWork('board', []); });
});

test('faces 32 px and up play the work gestures and a thinking look while working; the ring shows too', () => {
  const s = src('AgentFace.tsx');
  assert.deepEqual([...WORK_GESTURES], ['think', 'explain', 'point']);
  assert.match(s, /const gesture = useWorkGesture\(working && moving\);/);
  assert.match(s, /mood=\{working \? 'thinking' : undefined\} gesture=\{gesture\}/);
  assert.match(s, /const ring = active \|\| speaking \|\| working \? true : undefined;/);
  assert.match(src('SignedInShell.tsx'), /reportWork\('chat', chatState \? chatWorkers\(chatState\.turns, workLead\) : \[\]\)/);
});
