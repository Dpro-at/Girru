'use strict';
require('./load.cjs');
const test = require('node:test'); const assert = require('node:assert/strict');

test('avatar size: dragged sizes stay between the smallest and largest; nonsense means full size', () => {
  const { avatarSize, AVATAR_MIN, AVATAR_MAX } = require('../src/AgentFaceCard.tsx');
  assert.equal(avatarSize(150.4), 150); assert.equal(avatarSize('200'), 200);
  assert.equal(avatarSize(10), AVATAR_MIN); assert.equal(avatarSize(9999), AVATAR_MAX);
  for (const bad of [null, undefined, '', 'abc', 0, -5, NaN, Infinity, {}]) assert.equal(avatarSize(bad), bad === Infinity ? null : null, String(bad));
});
