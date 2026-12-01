// HANDOFF-EXACT: in encrypted memory the exact items and their hash are sealed text, the format a plain
// number; a sealed handoff row opens back to the same items, still matching their hash.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { encryptMemoryRow, decryptMemoryRow, memoryRowSurfaceManifest } from '../src/memory/encryption/row-codec.ts';
import { exactHash, toHandoff, HANDOFF_FORMAT } from '../src/memory/handoff/store.ts';

test('exact items are encrypted text, the format stays a plain number, and the row opens back exactly', () => {
  const surface = memoryRowSurfaceManifest().find((s) => s.table === 'agent_handoffs');
  assert.ok(surface.text.includes('exact') && surface.text.includes('exact_hash'));
  assert.deepEqual(surface.clear, ['format']);
  const scope = { ownerId: 'owner-a', memberId: 'member-a' }, key = randomBytes(32);
  const exact = ['  run: npm test  ', 'id\t7f3a-01', 'تم'];
  const row = Object.fromEntries([surface.owner, surface.id, ...surface.bound, ...surface.clear, ...surface.text, ...surface.binary].map((f) => [f, null]));
  Object.assign(row, { id: 'h-1', owner_id: scope.ownerId, agent_id: 'agent-a', scope_kind: 'conversation', scope_id: 'chat-a', version: 1, source: 'agent', created_at: '2026-11-30T00:00:00.000Z',
    done: '["x"]', remaining: '[]', next_steps: '[]', open_questions: '[]', blockers: '[]', files_touched: '[]', exact: JSON.stringify(exact), exact_hash: exactHash(exact), format: HANDOFF_FORMAT });
  const sealed = encryptMemoryRow('agent_handoffs', row, scope, key, 'key-a');
  assert.equal(sealed.format, HANDOFF_FORMAT);
  assert.ok(!String(sealed.exact).includes('npm test') && !String(sealed.exact_hash).includes(exactHash(exact)));
  const open = decryptMemoryRow('agent_handoffs', sealed, scope, key, 'key-a');
  const h = toHandoff(open);
  assert.deepEqual([h.exact, h.exactOk, h.format], [exact, true, HANDOFF_FORMAT]);
});

test('only the handoff format is a number; the bundle tables keep their text format (PostgreSQL types are strict)', async () => {
  const { ownedMemorySchemaDefinitions } = await import('../src/memory/encryption/owned-profile-schema.ts');
  const type = (table, field) => ownedMemorySchemaDefinitions().find(s => s.table === table).columns.find(c => c.name === field).type;
  assert.equal(type('agent_handoffs', 'format'), 'INTEGER');
  assert.equal(type('memory_encryption_auxiliary', 'format'), 'TEXT');
  assert.equal(type('memory_encryption_legacy_graph', 'format'), 'TEXT');
});
