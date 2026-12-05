// REMOTE-DB-01 DB4 1b: no other computer is on; the owner types the server again and
// the recovery key. Throwaway databases, a local folder as the server.
// Run: node --import tsx --test test/online-recovery.test.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';

const backendDir = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'ap-online-recovery-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const C = await import(join(backendDir, 'src/services/online/changes.ts'));
const F = await import(join(backendDir, 'src/services/online/folder.ts'));
const S = await import(join(backendDir, 'src/services/online/seal.ts'));
const Full = await import(join(backendDir, 'src/services/online/full-copy.ts'));
const R = await import(join(backendDir, 'src/services/online/runtime.ts'));

const shown = (key) => R.formatRecoveryKey(key);

test('the recovery key as shown comes back to the same key', () => {
  const key = S.newOnlineKey();
  assert.match(shown(key), /^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){12}$/);
  assert.ok(R.parseRecoveryKey(shown(key)).equals(key));
  assert.ok(R.parseRecoveryKey('  ' + shown(key).toLowerCase().replace(/-/g, ' - ') + '\n').equals(key), 'case, spaces and line breaks are fine');
  const zeros = R.formatRecoveryKey(Buffer.alloc(32));
  assert.ok(R.parseRecoveryKey(zeros.replace(/0/g, 'O')).equals(Buffer.alloc(32)), 'O is read as 0');
  for (const bad of [undefined, 42, '', 'abcd-efgh', shown(key) + 'x', shown(key).replace(/^./, 'U'), 'a'.repeat(300)]) assert.throws(() => R.parseRecoveryKey(bad), /online_key_invalid/);
});

test('only the right key opens the copy; the owner inside it is found', async () => {
  const db = new Database(join(dir, 'mac.db'));
  db.exec(`CREATE TABLE migrations (id TEXT PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT NOT NULL, role TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT);
    INSERT INTO users VALUES ('member', 'm@example.test', 'user', 'active', '2026-01-01');
    INSERT INTO users VALUES ('owner-old', 'o@example.test', 'owner', 'suspended', '2025-01-01');
    INSERT INTO users VALUES ('owner', 'owner@example.test', 'owner', 'active', '2026-02-01');`);
  C.installCapture(db, 'mac');
  const key = S.newOnlineKey();
  const server = F.localFolder(join(dir, 'server'));
  await Full.sendFullCopy(db, server, key);
  db.close();

  await assert.rejects(Full.readFullCopyNote(server, S.newOnlineKey()), /online_wrong_key/);
  assert.equal(await Full.readFullCopyNote(F.localFolder(join(dir, 'empty')), key), null, 'an empty folder holds no work');
  const file = join(dir, 'brought.db');
  await Full.bringFullCopy(server, R.parseRecoveryKey(shown(key)), file, 'book');
  assert.equal(R.ownerInCopy(file), 'owner');
});

test('with memory encryption on, the work is never sent or opened elsewhere', async () => {
  const M = await import(join(backendDir, 'src/memory/encryption/server-mode.ts'));
  assert.doesNotThrow(() => R.assertMemoryCanTravel());
  M.bindEncryptedMemoryServer({});
  assert.throws(() => R.assertMemoryCanTravel(), /online_memory_encrypted/);
  await assert.rejects(R.unlockWithRecoveryKey('11111111-2222-3333-4444-555555555555', R.formatRecoveryKey(S.newOnlineKey()), 'owner'), /online_memory_encrypted/);
  await assert.rejects(R.joinFromOnline({}, 'owner'), /online_memory_encrypted/);
});
