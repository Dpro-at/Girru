// KEEP-ONLINE: the owner's server folder stays small: a computer removes only its own change files that every other computer took and the full copy holds.
// The "server" is a temporary local folder. No network.
// Run: node --import tsx --test test/online-tidy.test.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mkdtempSync, rmSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';

const backendDir = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'ap-online-tidy-'));
const C = await import(join(backendDir, 'src/services/online/changes.ts'));
const X = await import(join(backendDir, 'src/services/online/exchange.ts'));
const F = await import(join(backendDir, 'src/services/online/folder.ts'));
const S = await import(join(backendDir, 'src/services/online/seal.ts'));
const FC = await import(join(backendDir, 'src/services/online/full-copy.ts'));
const T = await import(join(backendDir, 'src/services/online/tidy.ts'));
const SCHEMA = `
  CREATE TABLE migrations (id TEXT PRIMARY KEY, name TEXT NOT NULL);
  INSERT INTO migrations (id, name) VALUES ('100', 'base');
  CREATE TABLE projects (id TEXT PRIMARY KEY, name TEXT NOT NULL);
`;
let n = 0;
function computer(name) { const db = new Database(join(dir, `${name}-${++n}.db`)); db.exec(SCHEMA); C.installCapture(db, name); return db; }
const key = S.newOnlineKey();
const own = (name, where = 'server') => readdirSync(join(dir, where, 'changes', name)).sort();

test('nothing goes while another computer has not said what it took; then only what it took and the full copy holds', async () => {
  const server = F.localFolder(join(dir, 'server'));
  const mac = computer('mac'), book = computer('book');
  mac.prepare("INSERT INTO projects VALUES ('p1', 'One')").run(); await X.exchangeOnce(mac, server, key);
  mac.prepare("INSERT INTO projects VALUES ('p2', 'Two')").run(); await X.exchangeOnce(mac, server, key);
  book.prepare("INSERT INTO projects VALUES ('b1', 'Book')").run(); await X.exchangeOnce(book, server, key);
  await X.exchangeOnce(mac, server, key);
  await FC.sendFullCopy(mac, server, key);
  mac.prepare("INSERT INTO projects VALUES ('p3', 'After the copy')").run(); await X.exchangeOnce(mac, server, key);
  assert.equal(own('mac').length, 3);
  assert.equal(await T.tidyOwnChanges(mac, server, key), 0, 'book has not left its note yet');
  assert.equal(own('mac').length, 3);
  await X.exchangeOnce(book, server, key);
  await T.reportSeen(book, server, key);
  const removed = await T.tidyOwnChanges(mac, server, key);
  assert.equal(removed, 2, 'the two files the copy holds and book took');
  assert.deepEqual(own('mac'), ['000000000003.chg'], 'the file after the copy stays');
  assert.equal(book.prepare("SELECT name FROM projects WHERE id = 'p3'").get().name, 'After the copy');
  assert.equal((await X.exchangeOnce(book, server, key)).received.missing, false, 'book is never short of a file');
  assert.deepEqual(own('book'), ['000000000001.chg'], 'a computer removes only its own files');
  assert.ok(!readFileSync(join(dir, 'server', 'seen', 'book.lock'), 'latin1').includes('mac'), 'the note is locked');
});

test('the weekly step puts a fresh full copy when the last is a week old', async () => {
  const server = F.localFolder(join(dir, 'server-2'));
  const mac = computer('mac');
  mac.prepare("INSERT INTO projects VALUES ('p1', 'One')").run(); await X.exchangeOnce(mac, server, key);
  const first = await T.tidyOnline(mac, server, key, Date.now());
  assert.equal(first.freshCopy, true, 'no copy yet');
  assert.equal((await T.tidyOnline(mac, server, key, Date.now())).freshCopy, false);
  assert.equal((await T.tidyOnline(mac, server, key, Date.now() + T.FULL_COPY_EVERY_MS + 1)).freshCopy, true);
  assert.deepEqual(own('mac', 'server-2'), [], 'alone on the server, its own files the copy holds can go');
});

after(() => rmSync(dir, { recursive: true, force: true }));
