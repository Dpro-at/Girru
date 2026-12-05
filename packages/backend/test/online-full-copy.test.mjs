// REMOTE-DB-01: the locked full copy — a new computer opens the same work from it,
// then only the changes after it. Throwaway databases, a local folder as the server.
// Run: node --import tsx --test test/online-full-copy.test.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readdirSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';

const backendDir = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'ap-online-full-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const C = await import(join(backendDir, 'src/services/online/changes.ts'));
const X = await import(join(backendDir, 'src/services/online/exchange.ts'));
const F = await import(join(backendDir, 'src/services/online/folder.ts'));
const S = await import(join(backendDir, 'src/services/online/seal.ts'));
const Full = await import(join(backendDir, 'src/services/online/full-copy.ts'));

const SCHEMA = `
  CREATE TABLE migrations (id TEXT PRIMARY KEY, name TEXT NOT NULL);
  INSERT INTO migrations VALUES ('100', 'base');
  CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT NOT NULL);
  CREATE TABLE agents (id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id) ON DELETE CASCADE, name TEXT);
  CREATE TABLE auth_sessions (id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id) ON DELETE CASCADE, token TEXT);
  CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL);
  CREATE TABLE memories (id TEXT PRIMARY KEY, content TEXT);
  CREATE VIRTUAL TABLE memories_fts USING fts5(content, content='memories', content_rowid='rowid');
  CREATE TRIGGER memories_ai AFTER INSERT ON memories BEGIN INSERT INTO memories_fts(rowid, content) VALUES (new.rowid, new.content); END;
`;
const key = S.newOnlineKey();

test('a new computer opens the same work from the full copy, without anything that stays on the first', async () => {
  const root = join(dir, 'server');
  const server = F.localFolder(root);
  const mac = new Database(join(dir, 'mac.db'));
  mac.pragma('foreign_keys = ON');
  mac.exec(SCHEMA);
  mac.prepare("INSERT INTO users VALUES ('u1', 'owner@example.test')").run();
  mac.prepare("INSERT INTO agents VALUES ('a1', 'u1', 'Lead')").run();
  mac.prepare("INSERT INTO auth_sessions VALUES ('s1', 'u1', 'SESSION-SECRET-1')").run();
  mac.prepare("INSERT INTO app_settings VALUES ('backups.destinations', 'PLACE-SECRET-2', 1)").run();
  mac.prepare("INSERT INTO memories VALUES ('m1', 'the office is in Vienna')").run();
  C.installCapture(mac, 'mac');
  mac.prepare("UPDATE agents SET name = 'Lead writer' WHERE id = 'a1'").run();
  await X.exchangeOnce(mac, server, key);
  const note = await Full.sendFullCopy(mac, server, key);
  assert.equal(note.from, 'mac');
  assert.equal(note.seen.mac, 1);
  for (const f of readdirSync(join(root, 'full'))) {
    const raw = readFileSync(join(root, 'full', f), 'latin1');
    for (const secret of ['Vienna', 'Lead writer', 'SESSION-SECRET-1', 'PLACE-SECRET-2']) assert.ok(!raw.includes(secret), `${f} holds ${secret}`);
  }

  // Work after the copy goes as a change file.
  mac.prepare("INSERT INTO agents VALUES ('a2', 'u1', 'Designer')").run();
  await X.exchangeOnce(mac, server, key);

  const bookFile = join(dir, 'book.db');
  await Full.bringFullCopy(server, key, bookFile, 'book');
  const book = new Database(bookFile);
  assert.deepEqual(book.prepare('SELECT id, email FROM users').all(), [{ id: 'u1', email: 'owner@example.test' }], 'the same owner, not a new account');
  assert.equal(book.prepare("SELECT name FROM agents WHERE id = 'a1'").get().name, 'Lead writer');
  assert.equal(book.prepare('SELECT COUNT(*) n FROM auth_sessions').get().n, 0, 'sign-ins stay on the first computer');
  assert.equal(book.prepare('SELECT COUNT(*) n FROM app_settings').get().n, 0, 'backup places stay on the first computer');
  assert.equal(book.prepare("SELECT COUNT(*) n FROM memories_fts WHERE memories_fts MATCH 'vienna'").get().n, 1, 'search works on the new computer');
  assert.equal(book.prepare("SELECT COUNT(*) n FROM migrations").get().n, 1);

  const r = await X.exchangeOnce(book, server, key);
  assert.equal(r.received.files, 1, 'only the change after the copy is applied');
  assert.equal(r.received.missing, false);
  assert.equal(book.prepare("SELECT name FROM agents WHERE id = 'a2'").get().name, 'Designer');

  book.prepare("UPDATE agents SET name = 'Lead (from book)' WHERE id = 'a1'").run();
  await X.exchangeOnce(book, server, key);
  await X.exchangeOnce(mac, server, key);
  assert.equal(mac.prepare("SELECT name FROM agents WHERE id = 'a1'").get().name, 'Lead (from book)');
  mac.close(); book.close();
});

test('a newer full copy replaces the older pieces; a third computer starts from it', async () => {
  const root = join(dir, 'server2');
  const server = F.localFolder(root);
  const a = new Database(join(dir, 'a2.db'));
  a.exec(SCHEMA);
  C.installCapture(a, 'a');
  a.prepare("INSERT INTO users VALUES ('u', 'x@example.test')").run();
  await X.exchangeOnce(a, server, key);
  const first = await Full.sendFullCopy(a, server, key);
  a.prepare("INSERT INTO agents VALUES ('late', 'u', 'Late')").run();
  await X.exchangeOnce(a, server, key);
  const second = await Full.sendFullCopy(a, server, key);
  const parts = readdirSync(join(root, 'full')).filter(n => n.endsWith('.piece'));
  assert.ok(parts.every(n => n.startsWith(second.id)), 'older pieces removed');
  assert.ok(!parts.some(n => n.startsWith(first.id)));
  const c = join(dir, 'c2.db');
  await Full.bringFullCopy(server, key, c, 'c');
  const db = new Database(c);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM agents').get().n, 1);
  assert.equal((await X.exchangeOnce(db, server, key)).received.missing, false);
  db.close(); a.close();
});

test('refused: wrong key, a damaged piece, an existing file, a computer name already used', async () => {
  const root = join(dir, 'server3');
  const server = F.localFolder(root);
  const a = new Database(join(dir, 'a3.db'));
  a.exec(SCHEMA);
  C.installCapture(a, 'a');
  await Full.sendFullCopy(a, server, key);
  await assert.rejects(Full.bringFullCopy(server, S.newOnlineKey(), join(dir, 'w.db'), 'w'), /online_wrong_key/);
  await assert.rejects(Full.bringFullCopy(server, key, join(dir, 'a3.db'), 'w'), /online_destination_exists/);
  await assert.rejects(Full.bringFullCopy(server, key, join(dir, 'taken.db'), 'a'), /online_computer_id_taken/);
  const piece = readdirSync(join(root, 'full')).find(n => n.endsWith('.piece'));
  const buf = readFileSync(join(root, 'full', piece)); buf[buf.length - 1] ^= 1;
  await server.put(`full/${piece}`, buf);
  await assert.rejects(Full.bringFullCopy(server, key, join(dir, 'd.db'), 'd'), /online_file_damaged/);
  assert.equal(existsSync(join(dir, 'd.db')), false);
  assert.equal(existsSync(join(dir, 'd.db.bringing')), false);
  assert.equal(await Full.readFullCopyNote(F.localFolder(join(dir, 'empty')), key), null);
  a.close();
});
