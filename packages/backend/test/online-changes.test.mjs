// REMOTE-DB-01 (boards DB1–DB4): each computer works on its own SQLite; changed rows are
// recorded by triggers, sent as batches and applied on the other computer, last edit wins.
// Two throwaway databases stand in for two computers. No network.
// Run: node --import tsx --test test/online-changes.test.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';

const backendDir = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'ap-online-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const C = await import(join(backendDir, 'src/services/online/changes.ts'));

const SCHEMA = `
  CREATE TABLE migrations (id TEXT PRIMARY KEY, name TEXT NOT NULL);
  INSERT INTO migrations (id, name) VALUES ('100', 'base');
  CREATE TABLE agents (id TEXT PRIMARY KEY, name TEXT NOT NULL, notes TEXT, avatar BLOB);
  CREATE TABLE board_card_labels (card_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE, label TEXT NOT NULL, PRIMARY KEY (card_id, label));
  CREATE TABLE memories (id TEXT PRIMARY KEY, content TEXT NOT NULL);
  CREATE VIRTUAL TABLE memories_fts USING fts5(content, content='memories', content_rowid='rowid');
  CREATE TRIGGER memories_ai AFTER INSERT ON memories BEGIN INSERT INTO memories_fts(rowid, content) VALUES (new.rowid, new.content); END;
  CREATE TABLE auth_sessions (id TEXT PRIMARY KEY, token TEXT);
  CREATE TABLE notes_without_key (a TEXT);
`;
function computer(name) {
  const db = new Database(join(dir, name + '.db'));
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  C.installCapture(db, name);
  return db;
}
const send = (from, to) => { const b = C.collectBatch(from); if (!b) return null; const r = C.applyBatch(to, JSON.parse(JSON.stringify(b))); C.markSent(from, b.last); return r; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

test('only shared tables are recorded: no sessions, no search index, no keyless table', () => {
  const db = computer('a-only');
  const names = C.syncedTables(db).map(t => t.name);
  assert.deepEqual(names, ['agents', 'board_card_labels', 'memories', 'schedule_runner']);
  assert.equal(C.isLocalTable('computer_peers'), true);
  assert.equal(C.isLocalTable('discovery_places'), true);
  assert.equal(C.isLocalTable('chat_messages'), false);
  assert.equal(C.isLocalTable('app_settings'), true, 'backup places and their sign-ins stay on each computer');
  db.prepare("INSERT INTO auth_sessions VALUES ('s', 'secret-token')").run();
  db.prepare("INSERT INTO notes_without_key VALUES ('x')").run();
  assert.equal(C.collectBatch(db), null, 'sessions and keyless tables never leave the computer');
});

test('a new row, an edit and a removal reach the other computer; search follows', () => {
  const a = computer('mac'), b = computer('macbook');
  a.prepare("INSERT INTO agents (id, name, avatar) VALUES ('g1', 'Lead', ?)").run(Buffer.from([1, 2, 3]));
  a.prepare("INSERT INTO board_card_labels VALUES ('g1', 'urgent')").run();
  a.prepare("INSERT INTO memories VALUES ('m1', 'the server lives in Vienna')").run();
  a.prepare("UPDATE agents SET notes = 'writes posts' WHERE id = 'g1'").run();
  assert.equal(C.waitingCount(a), 3, 'two changes to one row count once');
  const r = send(a, b);
  assert.equal(r.applied, 3);
  assert.deepEqual(b.prepare("SELECT name, notes, avatar FROM agents WHERE id = 'g1'").get(), { name: 'Lead', notes: 'writes posts', avatar: Buffer.from([1, 2, 3]) });
  assert.equal(b.prepare("SELECT COUNT(*) n FROM memories_fts WHERE memories_fts MATCH 'vienna'").get().n, 1, 'the other computer can search it');
  assert.equal(C.collectBatch(b), null, 'applied rows are not sent back');
  assert.equal(C.waitingCount(a), 0);
  a.prepare("DELETE FROM agents WHERE id = 'g1'").run();
  send(a, b);
  assert.equal(b.prepare('SELECT COUNT(*) n FROM agents').get().n, 0);
  assert.equal(b.prepare('SELECT COUNT(*) n FROM board_card_labels').get().n, 0, 'the cascade on the first computer arrives as its own removal');
});

test('both computers work at once: new things join, the same row keeps the later edit', async () => {
  const a = computer('one'), b = computer('two');
  a.prepare("INSERT INTO agents (id, name) VALUES ('shared', 'Writer')").run();
  send(a, b);
  a.prepare("INSERT INTO memories VALUES ('ma', 'from one')").run();
  b.prepare("INSERT INTO memories VALUES ('mb', 'from two')").run();
  a.prepare("UPDATE agents SET name = 'Writer A' WHERE id = 'shared'").run();
  await sleep(5);
  b.prepare("UPDATE agents SET name = 'Writer B (later)' WHERE id = 'shared'").run();
  const fromA = C.collectBatch(a), fromB = C.collectBatch(b);
  C.applyBatch(b, fromA); C.applyBatch(a, fromB);
  C.markSent(a, fromA.last); C.markSent(b, fromB.last);
  for (const db of [a, b]) {
    assert.deepEqual(db.prepare('SELECT id FROM memories ORDER BY id').all().map(r => r.id), ['ma', 'mb']);
    assert.equal(db.prepare("SELECT name FROM agents WHERE id = 'shared'").get().name, 'Writer B (later)', 'the later edit wins on both');
    // KEEP-ONLINE: the edit that lost is kept on both computers, never dropped.
    const lost = db.prepare(`SELECT tbl, row, by FROM ${C.HISTORY_TABLE}`).all();
    assert.equal(lost.length, 1);
    assert.equal(lost[0].tbl, 'agents'); assert.equal(lost[0].by, 'one'); assert.equal(JSON.parse(lost[0].row).name, 'Writer A');
  }
  assert.equal(C.collectBatch(a), null, 'the history itself never travels');
});

test('a batch from a newer Girru waits; a batch from this computer is ignored; bad input is refused', () => {
  const a = computer('old'), b = computer('new');
  b.prepare("INSERT INTO migrations VALUES ('101', 'newer')").run();
  b.prepare("INSERT INTO agents (id, name) VALUES ('x', 'X')").run();
  const batch = C.collectBatch(b);
  assert.equal(batch.schema, '101');
  assert.deepEqual(C.applyBatch(a, batch), { applied: 0, skipped: 0, failed: 0, held: true });
  assert.equal(C.applyBatch(b, batch).applied, 0, 'own batch');
  assert.throws(() => C.applyBatch(a, { v: 2, changes: [] }), /online_batch_invalid/);
  const forged = { v: 1, from: 'evil', first: 1, last: 1, schema: '', changes: [{ t: 'auth_sessions', k: ['s'], op: 'u', at: Date.now(), row: { id: 's', token: 't' } }, { t: 'agents', k: ['y'], op: 'u', at: Date.now(), row: { name: 'no key' } }] };
  const r = C.applyBatch(a, forged);
  assert.equal(r.applied, 0, 'a local table or a row without its key is never written');
  assert.equal(a.prepare('SELECT COUNT(*) n FROM auth_sessions').get().n, 0);
});

test('a newer column on one side does not break the other', () => {
  const a = computer('wide'), b = computer('narrow');
  a.exec('ALTER TABLE agents ADD COLUMN color TEXT');
  C.installCapture(a, 'wide');
  a.prepare("INSERT INTO agents (id, name, color) VALUES ('c', 'Colour', 'teal')").run();
  assert.equal(send(a, b).applied, 1);
  assert.equal(b.prepare("SELECT name FROM agents WHERE id = 'c'").get().name, 'Colour');
});

test('stop keeping online removes every trigger and table', () => {
  const a = computer('stop');
  C.removeCapture(a);
  assert.equal(a.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name LIKE '_girru_%'").get().n, 0);
  a.prepare("INSERT INTO agents (id, name) VALUES ('z', 'Z')").run();
});
