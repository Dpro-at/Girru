// Choosing an avatar with many layers froze the window: every face of the agent read it again on its own after the
// change, each with all its layer pictures at once. One read per change now, and a few pictures at a time.
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
if (typeof globalThis.window === 'undefined') globalThis.window = new EventTarget();
if (typeof globalThis.CustomEvent === 'undefined') globalThis.CustomEvent = class extends Event { constructor(type, init) { super(type); this.detail = init?.detail; } };
const { loadAvatar, avatarChanged, inBatches, PICTURE_READS } = require('../src/AvatarFace.tsx');

function fakeClient(parts) {
  const seen = { status: 0, pictures: 0, running: 0, peak: 0 };
  const client = { async request({ path }) {
    if (!path.includes('/picture')) { seen.status++; return { status: 200, body: { current: { id: 'v1', kind: 'layers', parts }, view: 'half' } }; }
    seen.pictures++; seen.running++; seen.peak = Math.max(seen.peak, seen.running);
    await new Promise(r => setTimeout(r, 2));
    seen.running--;
    return { status: 200, body: { type: 'image/webp', data: 'AAAA' } };
  } };
  return { client, seen };
}

test('faces reloading after one change share one read, and pictures are read a few at a time', async () => {
  const parts = Array.from({ length: 40 }, (_, i) => `part_${i}`);
  const { client, seen } = fakeClient(parts);
  await loadAvatar(client, 'agent-a');
  assert.equal(seen.status, 1); assert.equal(seen.pictures, 40);
  assert.ok(seen.peak <= PICTURE_READS, `peak ${seen.peak}`);
  avatarChanged('agent-a');
  const all = await Promise.all(Array.from({ length: 12 }, () => loadAvatar(client, 'agent-a', true)));
  assert.equal(seen.status, 2, 'one read for the change, not one per face');
  assert.equal(seen.pictures, 80);
  assert.equal(Object.keys(all[11].images).length, 40);
  await loadAvatar(client, 'agent-a', true);
  assert.equal(seen.status, 2, 'a later face after the same change gets the same read');
  avatarChanged('agent-a');
  await loadAvatar(client, 'agent-a', true);
  assert.equal(seen.status, 3, 'a new change reads again');
});

test('inBatches runs every item and never more than the limit at once', async () => {
  let running = 0, peak = 0; const done = [];
  await inBatches([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 3, async n => { running++; peak = Math.max(peak, running); await new Promise(r => setTimeout(r, 1)); running--; done.push(n); });
  assert.equal(peak, 3); assert.deepEqual(done.sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  await inBatches([], 3, async () => { throw new Error('not called'); });
});
