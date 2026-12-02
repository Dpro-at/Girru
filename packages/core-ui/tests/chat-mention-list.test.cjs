// CHAT-MENTION-01 (board CH13): typing "@" lists agents, then departments (the head answers);
// close names show when nothing starts with what was typed; one line when nothing is close;
// a sent "@Name" shows as a tag.
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mentionList, mentionSuggestions, splitTags } = require('../src/mention-suggest.ts');

const agents = [
  { id: 'main', name: 'Main Agent', department: null, role: null, primary: true },
  { id: 'a1', name: 'Ellis', department: 'marketing', role: 'manager' },
  { id: 'a2', name: 'Ellery', department: 'sales', role: 'manager' },
  { id: 'a3', name: 'Avery', department: 'marketing', role: 'specialist' },
  { id: 'a4', name: 'Bailey 35', department: 'development', role: 'specialist' },
];

test('"@" lists the agents first, then each department once with who answers', () => {
  const list = mentionList(agents, '');
  assert.equal(list.title, 'names');
  assert.deepEqual(list.rows.map(x => [x.kind, x.name]), [['agent', 'Main Agent'], ['agent', 'Ellis'], ['agent', 'Ellery'], ['agent', 'Avery'], ['agent', 'Bailey 35'], ['department', 'Development'], ['department', 'Marketing'], ['department', 'Sales']]);
  const mk = list.rows.find(x => x.name === 'Marketing');
  assert.equal(mk.head, 'Ellis'); assert.equal(mk.noHead, false);
  const dev = list.rows.find(x => x.name === 'Development');
  assert.equal(dev.head, 'Bailey 35'); assert.equal(dev.noHead, true);
  assert.equal(list.rows.find(x => x.name === 'Ellis').head, true);
  assert.equal(list.rows.find(x => x.name === 'Main Agent').primary, true);
});

test('"@eli": no name starts with it, so the closest names show', () => {
  const list = mentionList(agents, 'eli');
  assert.equal(list.title, 'closest');
  assert.deepEqual(list.rows.map(x => x.name), ['Ellis', 'Ellery']);
});

test('typed letters match the start first, also a later word, in any letter case', () => {
  assert.deepEqual(mentionSuggestions(agents, 'ELL').map(x => x.name), ['Ellis', 'Ellery']);
  assert.deepEqual(mentionSuggestions(agents, '35').map(x => x.name), ['Bailey 35']);
  assert.deepEqual(mentionSuggestions(agents, 'mar').map(x => [x.kind, x.name]), [['department', 'Marketing']]);
});

test('nothing close gives one line with what was typed', () => {
  assert.deepEqual(mentionList(agents, 'xyz'), { title: 'none', typed: 'xyz', rows: [] });
});

test('departments keep room when many agents match; a department named like an agent is not listed twice', () => {
  const many = Array.from({ length: 12 }, (_, i) => ({ id: `m${i}`, name: `Mo${i}`, department: 'more', role: null }));
  const list = mentionSuggestions(many, 'mo');
  assert.equal(list.length, 8); assert.equal(list.at(-1).kind, 'department');
  assert.deepEqual(mentionSuggestions([...agents, { id: 'x', name: 'Sales', department: 'support', role: null }], 'sales').map(x => x.kind), ['agent']);
});

test('a sent message marks known tags only, longest name first', () => {
  const names = ['Ellis', 'Marketing', 'Bailey 35', 'Bailey'];
  assert.deepEqual(splitTags('@Marketing what is the plan? cc @bailey 35', names), [
    { text: '@Marketing', tag: true }, { text: ' what is the plan? cc ', tag: false }, { text: '@bailey 35', tag: true }]);
  assert.deepEqual(splitTags('mail x@Ellis or @Ellison', names), [{ text: 'mail x@Ellis or @Ellison', tag: false }]);
});
