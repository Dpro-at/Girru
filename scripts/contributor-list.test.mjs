import test from 'node:test';
import assert from 'node:assert/strict';
import { contributorList } from './contributor-list.mjs';

const user = { type: 'User', login: 'Example-42', id: 123 };

test('only unique user identities enter contributor markup', () => {
  assert.deepEqual(contributorList([user, user, { type: 'Bot' }]), [{ login: user.login, id: 123 }]);
});

test('rejects malformed accounts before writing a contributor list', () => {
  for (const login of ['', 'a'.repeat(40), '../path', 'foo"bar', 'a\nb', 'a<b', 'a&b', null]) {
    assert.throws(() => contributorList([user, { ...user, login }]));
  }
  for (const id of [-1, 0, '123', '1" alt="', 1.5, 2 ** 53, null]) {
    assert.throws(() => contributorList([{ ...user, id }]));
  }
});
