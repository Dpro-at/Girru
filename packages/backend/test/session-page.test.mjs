import test from 'node:test';
import assert from 'node:assert/strict';
import { MESSAGE_CHARS, PAGE_CHARS, sessionPage } from '../src/memory/import/session-page.ts';
import { nativeSessionId } from '../src/memory/import/local-agents.ts';

const turn = (i, text = `message ${i}`) => ({ role: i % 2 ? 'assistant' : 'user', text });
const all = (turns) => { const out = []; let before, pages = 0; do { const p = sessionPage(turns, before); out.unshift(...p.messages); assert.ok(p.older === null || parseInt(p.older) < (before ? parseInt(before) : turns.length), 'every page moves on'); before = p.older ?? undefined; pages++; } while (before !== undefined); return { out, pages }; };

test('the newest messages come first, and the pages cover every message once', () => {
  const turns = Array.from({ length: 45 }, (_, i) => turn(i));
  const first = sessionPage(turns);
  assert.deepEqual([first.messages[0].text, first.messages.at(-1).text, parseInt(first.older)], ['message 25', 'message 44', 25]);
  const { out, pages } = all(turns);
  assert.equal(pages, 3); assert.deepEqual(out.map((m) => m.text), turns.map((t) => t.text));
  turns.push(turn(45));
  assert.equal(sessionPage(turns, first.older).messages.at(-1).text, 'message 24', 'a position stays valid while the app writes on');
});

test('long conversations stay bounded, lose no message and say what was cut', () => {
  const turns = Array.from({ length: 30 }, (_, i) => turn(i, `${i}:`.padEnd(1900, 'word ')));
  const first = sessionPage(turns);
  assert.ok(first.messages.reduce((n, m) => n + m.text.length, 0) <= PAGE_CHARS);
  assert.deepEqual(all(turns).out.map((m) => parseInt(m.text, 10)), turns.map((_, i) => i));
  const long = sessionPage([turn(0, 'word '.repeat(1000)), turn(1, 'short')]).messages;
  assert.deepEqual([long[0].text.length, long[0].cut, long[1].cut], [MESSAGE_CHARS, true, false]);
});

test('secrets are removed, also one that lies across the cut', () => {
  const key = 'sk-ant-api03-' + 'A1b2C3d4'.repeat(12);
  const text = JSON.stringify(sessionPage([turn(0, `key ${key}`), turn(1, 'word '.repeat(394) + key)]));
  assert.ok(!text.includes('A1b2C3d4')); assert.ok(!text.includes('sk-ant-api03'));
});

test('empty and out-of-range positions are safe', () => {
  assert.deepEqual(sessionPage([]), { messages: [], older: null });
  for (const bad of ['999-0123456789abcdef', '1-0123456789abcdef', '0-0123456789abcdef', 'x']) assert.equal(sessionPage([turn(0), turn(1)], bad), null, bad);
  assert.deepEqual(sessionPage([turn(0, ' '), turn(1)]), { messages: [{ role: 'assistant', text: 'message 1', cut: false }], older: null });
});

test('a conversation that shrank or changed between two pages is refused, never mixed', () => {
  const turns = Array.from({ length: 45 }, (_, i) => turn(i)), { older } = sessionPage(turns);
  assert.equal(sessionPage(turns.slice(0, 10), older), null, 'reverted to before the cursor');
  assert.equal(sessionPage(turns.slice(0, 25), older), null, 'reverted exactly to the cursor');
  assert.equal(sessionPage(turns.map((t, i) => i >= 25 ? turn(i, `other ${i}`) : t), older), null, 'another answer now stands there');
  assert.equal(sessionPage(turns.slice(0, 26), older).messages.length, 20, 'a change after the cursor does not matter');
});

test('the app\'s own id is found for plain, compressed and reverted files', () => {
  const a = '11111111-2222-4333-8444-555555555555', b = '99999999-2222-4333-8444-555555555555', at = '/x/rollout-2026-12-01T10-00-00-';
  for (const file of [`${at}${a}.jsonl`, `${at}${a}.jsonl.zst`, `${at}${a}_${b}.jsonl`, `${at}${a}_${b}.jsonl.zst`]) assert.equal(nativeSessionId('codex', file), a, file);
  assert.equal(nativeSessionId('claude-code', `/x/${a}.jsonl`), a);
  for (const file of ['/x/notes.jsonl', `/x/agent-${a}.jsonl`]) assert.equal(nativeSessionId('claude-code', file), null, file);
});

test('a cursor cannot be moved to another copy of the same message', () => {
  const turns = Array.from({ length: 45 }, () => turn(0, 'same message'));
  const { older } = sessionPage(turns);
  assert.match(older, /^25-/);
  assert.equal(sessionPage(turns, older.replace(/^25-/, '24-')), null);
  assert.equal(sessionPage(turns, older).messages.length, 20);
});
