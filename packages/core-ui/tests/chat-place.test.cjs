// CHAT-MODES-01: the place and the Back / Forward steps shared by the title bar and the chat sidebar.
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chatPlace } = require('../src/chat-place.ts');

test('Back and Forward walk the chats opened in this window; opening one after Back drops the later steps', () => {
  chatPlace.reset();
  for (const id of ['a', 'b', 'c']) chatPlace.visited(id);
  assert.equal(chatPlace.canBack(), true); assert.equal(chatPlace.canForward(), false);
  assert.equal(chatPlace.step(-1), 'b'); chatPlace.visited('b');
  assert.equal(chatPlace.step(-1), 'a'); assert.equal(chatPlace.step(-1), null, 'nothing before the first');
  assert.equal(chatPlace.step(1), 'b');
  chatPlace.visited('d');
  assert.deepEqual(chatPlace.getSnapshot().history, ['a', 'b', 'd'], 'c is dropped');
  assert.equal(chatPlace.canForward(), false);
  chatPlace.visited('d'); assert.equal(chatPlace.getSnapshot().history.length, 3, 'the same chat twice is one step');
});

test('the place is one value both sides read', () => {
  chatPlace.reset(); let calls = 0; const off = chatPlace.subscribe(() => calls++);
  chatPlace.set('meetings'); chatPlace.set('meetings');
  assert.equal(chatPlace.getSnapshot().place, 'meetings'); assert.equal(calls, 1);
  off(); chatPlace.reset();
});
