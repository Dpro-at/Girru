// CHAT-MENTION-01: typing "@" lists the owner's agents, then the departments (the head answers).
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mentionSuggestions } = require('../src/mention-suggest.ts');

const agents = [
  { id: 'main', name: 'Girru', department: null, role: 'main' },
  { id: 'ahmed', name: 'Ahmed', department: 'marketing', role: 'specialist' },
  { id: 'sara', name: 'Sara', department: 'marketing', role: 'manager' },
  { id: 'omar', name: 'Omar', department: 'customer support', role: null },
];

test('an empty "@" lists the agents first, then each department once with who answers', () => {
  const list = mentionSuggestions(agents, '');
  assert.deepEqual(list.map(x => [x.kind, x.name]), [['agent', 'Girru'], ['agent', 'Ahmed'], ['agent', 'Sara'], ['agent', 'Omar'], ['department', 'Customer support'], ['department', 'Marketing']]);
  assert.equal(list.find(x => x.name === 'Marketing').head, 'Sara');
  assert.equal(list.find(x => x.name === 'Customer support').head, 'Omar');
});

test('typed letters narrow both groups, in any letter case', () => {
  assert.deepEqual(mentionSuggestions(agents, 'a').map(x => x.name), ['Ahmed']);
  assert.deepEqual(mentionSuggestions(agents, 'MAR').map(x => [x.kind, x.name]), [['department', 'Marketing']]);
  assert.deepEqual(mentionSuggestions(agents, 'zz'), []);
});

test('one agent alone still gets the list, and departments keep room when many agents match', () => {
  assert.equal(mentionSuggestions([agents[1]], '').length, 2);
  const many = Array.from({ length: 12 }, (_, i) => ({ id: `m${i}`, name: `Mo${i}`, department: 'more', role: null }));
  const list = mentionSuggestions(many, 'mo');
  assert.equal(list.length, 8);
  assert.equal(list.at(-1).kind, 'department');
});

test('a department named like an agent is not listed twice', () => {
  const list = mentionSuggestions([...agents, { id: 'mk', name: 'Marketing', department: 'sales', role: null }], 'mark');
  assert.deepEqual(list.map(x => x.kind), ['agent']);
});
