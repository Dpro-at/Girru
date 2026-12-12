// SB2 for a computer that joined with Google: which computer it brings its data from, and when
// "Is it yours?" lets it. Pure logic, no network.
// Run: node --import tsx --test test/join-source.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';

const { pickJoinSource, handoverOnTrust, JOIN_WINDOW_MS } = await import(join(process.cwd(), 'src/accounts/join-source.ts'));

const now = 1_800_000_000_000;
const dev = (id, over = {}) => ({ id, publicKey: `k-${id}`, label: `Computer ${id}`, osFamily: 'macos', appVersion: '1.5.0', status: 'approved', epoch: 1, registeredAt: now - 60 * 60_000, presence: 'online', lastHeartbeatAt: now - 1000, ...over });
const view = (devices, deviceId = 'new') => ({ id: 'acct', securityEpoch: 1, registryVersion: 1, resetRequired: false, deviceId, deviceStatus: 'approved', devices });
const fresh = dev('new', { registeredAt: now - 5 * 60_000 });

test('a computer allowed by a number pick brings from the computer that allowed it', () => {
  const v = view([fresh, dev('main'), dev('other')]);
  assert.deepEqual(pickJoinSource(v, new Set(['main', 'other']), { deviceId: 'other', at: now - 1000 }, now), { deviceId: 'other', label: 'Computer other' });
  assert.equal(pickJoinSource(view([fresh, dev('other', { status: 'revoked' })]), new Set(['other']), { deviceId: 'other', at: now - 1000 }, now), null);
});

test('a Google join brings from the trusted online computer seen last', () => {
  const v = view([fresh, dev('old', { presence: 'unknown', lastHeartbeatAt: now }), dev('main', { lastHeartbeatAt: now - 500 }), dev('idle', { lastHeartbeatAt: now - 90_000 }), dev('stranger', { lastHeartbeatAt: now })]);
  assert.deepEqual(pickJoinSource(v, new Set(['old', 'main', 'idle']), null, now), { deviceId: 'main', label: 'Computer main' });
});

test('a Google join brings nothing from a computer it does not trust, or once it is no longer new', () => {
  assert.equal(pickJoinSource(view([fresh, dev('main')]), new Set(), null, now), null, 'not trusted');
  assert.equal(pickJoinSource(view([dev('new', { registeredAt: now - JOIN_WINDOW_MS - 1 }), dev('main')]), new Set(['main']), null, now), null, 'too old');
  assert.equal(pickJoinSource(view([dev('new', { registeredAt: now - 1000, status: 'pending' }), dev('main')]), new Set(['main']), null, now), null, 'not approved yet');
  assert.equal(pickJoinSource(view([fresh, dev('main')]), new Set(['main']), { deviceId: 'main', at: now - JOIN_WINDOW_MS - 1 }, now), null, 'an old number-pick join does not fall back');
});

test('"Is it yours?" opens the handover only for a computer that just joined', () => {
  assert.equal(handoverOnTrust(dev('mac', { registeredAt: now - 2 * 60_000 }), now), true);
  assert.equal(handoverOnTrust(dev('mac', { registeredAt: now - JOIN_WINDOW_MS - 1 }), now), false, 'an old computer');
  assert.equal(handoverOnTrust(dev('mac', { registeredAt: now - 1000, status: 'pending' }), now), false, 'not approved');
  assert.equal(handoverOnTrust(dev('mac', { registeredAt: now + 60_000 }), now), false, 'a clock in the future');
});
