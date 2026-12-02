// CHAT-MENTION-01: "@Ahmed" names that agent, "@Marketing" names the head of that department.
import test from 'node:test';
import assert from 'node:assert/strict';
import { departmentHead, mentionTargets, preferredTarget } from '../src/agent/context/target.ts';

const team = [
  { id: 'main', name: 'Girru', department: null, role: 'main' },
  { id: 'ahmed', name: 'Ahmed', department: 'marketing', role: 'specialist' },
  { id: 'sara', name: 'Sara', department: 'marketing', role: 'manager' },
  { id: 'omar', name: 'Omar', department: 'customer support', role: 'specialist' },
  { id: 'lina', name: 'Lina', department: 'customer support', role: 'specialist' },
];

test('an agent name still names that agent', () => {
  assert.deepEqual(mentionTargets('@Ahmed please check this', team).map(x => x.id), ['ahmed']);
  assert.equal(preferredTarget('hi @ahmed', team), 'ahmed');
});

test('a department name goes to its manager, in any letter case', () => {
  assert.deepEqual(mentionTargets('@Marketing what is the plan?', team).map(x => x.id), ['sara']);
  assert.equal(preferredTarget('ask @MARKETING', team), 'sara');
});

test('a department without a manager goes to its first agent; names with spaces work', () => {
  assert.equal(departmentHead('Customer Support', team), 'lina');
  assert.deepEqual(mentionTargets('@Customer support help', team).map(x => x.id), ['lina']);
});

test('order is kept and a head named twice answers once', () => {
  assert.deepEqual(mentionTargets('@Omar then @Marketing and @Sara', team).map(x => x.id), ['omar', 'sara']);
});

test('an agent named like a department wins; unknown names and emails do not match', () => {
  const withSame = [...team, { id: 'mk', name: 'Marketing', department: 'sales', role: 'specialist' }];
  assert.deepEqual(mentionTargets('@Marketing', withSame).map(x => x.id), ['mk']);
  assert.equal(preferredTarget('@Finance', team), undefined);
  assert.equal(preferredTarget('mail me at x@marketing', team), undefined);
});
