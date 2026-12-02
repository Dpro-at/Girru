// MEET-LEAVE-01: in the owner's meeting the attendance tool is sent in full, not only named in the index,
// so "Legal can leave" is acted on instead of answered in words.
import test from 'node:test';
import assert from 'node:assert/strict';
import { OnDemandTools } from '../src/tools/on-demand.ts';

const def = (name) => ({ name, description: `${name} does a thing.`, input_schema: { type: 'object', properties: {} } });
const many = Array.from({ length: 40 }, (_, i) => def(`tool_${i}`));

test('a granted meeting_attendance is always sent in full', () => {
  const od = new OnDemandTools([...many, def('memory_search'), def('meeting_attendance')], 'large');
  const sent = od.definitions().map((d) => d.name);
  assert.ok(sent.includes('meeting_attendance'));
  assert.ok(!od.index().includes('- meeting_attendance:'), 'not listed again in the index');
});

test('outside a meeting (not granted) it is not sent', () => {
  const od = new OnDemandTools([...many, def('memory_search')], 'small');
  assert.ok(!od.definitions().some((d) => d.name === 'meeting_attendance'));
});
