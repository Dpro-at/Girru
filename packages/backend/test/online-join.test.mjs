// REMOTE-DB-01 first run: a new computer opens the same work (same owner, never a new
// account) from the full copy on the owner's server, keeping what stays on it.
// Throwaway databases, a local folder as the server.
// Run: node --import tsx --test test/online-join.test.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';

const backendDir = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'ap-online-join-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const C = await import(join(backendDir, 'src/services/online/changes.ts'));
const X = await import(join(backendDir, 'src/services/online/exchange.ts'));
const F = await import(join(backendDir, 'src/services/online/folder.ts'));
const S = await import(join(backendDir, 'src/services/online/seal.ts'));
const Full = await import(join(backendDir, 'src/services/online/full-copy.ts'));
const J = await import(join(backendDir, 'src/services/online/join.ts'));

const SCHEMA = `
  CREATE TABLE migrations (id TEXT PRIMARY KEY, name TEXT NOT NULL);
  INSERT INTO migrations VALUES ('100', 'base');
  CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT NOT NULL);
  CREATE TABLE agents (id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id) ON DELETE CASCADE, name TEXT);
  CREATE TABLE auth_sessions (id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id) ON DELETE CASCADE, token TEXT);
  CREATE TABLE dpro_local_principals (account_id TEXT PRIMARY KEY, user_id TEXT NOT NULL);
  CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL);
`;
const key = S.newOnlineKey();
const config = (computerId) => ({ placeId: '11111111-2222-3333-4444-555555555555', computerId, keyCredentialId: 'cred-1', since: new Date().toISOString() });

function firstComputer(name) {
  const db = new Database(join(dir, name));
  db.exec(SCHEMA);
  db.prepare("INSERT INTO users VALUES ('u-first', 'owner@example.test')").run();
  db.prepare("INSERT INTO agents VALUES ('a1', 'u-first', 'Lead')").run();
  db.prepare("INSERT INTO auth_sessions VALUES ('s-first', 'u-first', 'FIRST-SESSION')").run();
  db.prepare("INSERT INTO dpro_local_principals VALUES ('acct', 'u-first')").run();
  db.prepare("INSERT INTO app_settings VALUES ('backups.destinations', 'FIRST-PLACES', 1)").run();
  C.installCapture(db, 'mac');
  return db;
}
function newComputer(name, extraMigration) {
  const file = join(dir, name);
  const db = new Database(file);
  db.exec(SCHEMA);
  if (extraMigration) db.prepare("INSERT INTO migrations VALUES ('101', 'newer')").run();
  // The owner signed in here with the same account; this install made its own first owner.
  db.prepare("INSERT INTO users VALUES ('u-new', 'owner@example.test')").run();
  db.prepare("INSERT INTO agents VALUES ('starter', 'u-new', 'Starter')").run();
  db.prepare("INSERT INTO auth_sessions VALUES ('s-new', 'u-new', 'NEW-SESSION')").run();
  db.prepare("INSERT INTO dpro_local_principals VALUES ('acct', 'u-new')").run();
  db.prepare("INSERT INTO app_settings VALUES ('theme', 'dark', 1)").run();
  db.close();
  return file;
}

test('the handover is checked field by field', () => {
  const good = { version: 1, place: { id: '11111111-2222-3333-4444-555555555555', type: 'sftp', label: 'My server', config: { host: 'h', hostKeyHash: 'abc' } }, signIn: { privateKey: 'k' }, key: key.toString('base64'), owner: 'u-first' };
  assert.equal(J.checkedHandover(good).owner, 'u-first');
  assert.equal(J.checkedHandover(good).keyFrom, undefined);
  assert.equal(J.checkedHandover({ ...good, keyFrom: 'password' }).keyFrom, 'password', 'a key from the Girru password stays marked so');
  assert.equal(J.checkedHandover({ ...good, keyFrom: 'other' }).keyFrom, undefined);
  for (const bad of [null, { ...good, version: 2 }, { ...good, key: 'short' }, { ...good, owner: 'a b' },
    { ...good, place: { ...good.place, type: 's3' } }, { ...good, place: { ...good.place, config: { host: 'h' } } }, { ...good, signIn: { 'bad key': 'x' } }]) {
    assert.throws(() => J.checkedHandover(bad), /handover_invalid/);
  }
});

test('a new computer opens the same work and keeps what stays on it', async () => {
  const server = F.localFolder(join(dir, 'server'));
  const mac = firstComputer('mac.db');
  await X.exchangeOnce(mac, server, key);
  await Full.sendFullCopy(mac, server, key);
  mac.prepare("INSERT INTO agents VALUES ('a2', 'u-first', 'After the copy')").run();
  await X.exchangeOnce(mac, server, key);

  const main = newComputer('book.db');
  await Full.bringFullCopy(server, key, main + J.PENDING_SUFFIX, 'book');
  J.writeJoinNote(dir, { ownerFrom: 'u-first', ownerTo: 'u-new', config: config('book') });
  assert.deepEqual(J.applyPendingOnlineJoin(dir, main), { ok: true });
  assert.equal(existsSync(join(dir, J.ONLINE_JOIN_FILE)), false);
  assert.equal(existsSync(main + J.PENDING_SUFFIX), false);
  assert.equal(existsSync(main + J.BEFORE_SUFFIX), true, 'the database it had is kept beside it');

  const book = new Database(main);
  assert.deepEqual(book.prepare('SELECT id FROM users').all(), [{ id: 'u-first' }], 'the same owner, not a new account');
  assert.deepEqual(book.prepare('SELECT id FROM agents ORDER BY id').all(), [{ id: 'a1' }], 'the work from the copy, not the starter agent');
  assert.deepEqual(book.prepare('SELECT id, user_id, token FROM auth_sessions').all(), [{ id: 's-new', user_id: 'u-first', token: 'NEW-SESSION' }], 'this computer keeps its own sign-in, now for the owner');
  assert.equal(book.prepare("SELECT user_id FROM dpro_local_principals WHERE account_id = 'acct'").get().user_id, 'u-first');
  const settings = Object.fromEntries(book.prepare('SELECT key, value FROM app_settings').all().map(r => [r.key, r.value]));
  assert.equal(settings.theme, 'dark');
  assert.equal(settings['backups.destinations'], undefined, "the first computer's places stay there");
  assert.equal(JSON.parse(settings['online.workspace']).computerId, 'book');

  const r = await X.exchangeOnce(book, server, key);
  assert.equal(r.received.missing, false);
  assert.equal(book.prepare("SELECT name FROM agents WHERE id = 'a2'").get().name, 'After the copy');
  book.prepare("UPDATE agents SET name = 'Lead (book)' WHERE id = 'a1'").run();
  await X.exchangeOnce(book, server, key);
  await X.exchangeOnce(mac, server, key);
  assert.equal(mac.prepare("SELECT name FROM agents WHERE id = 'a1'").get().name, 'Lead (book)');
  book.close(); mac.close();
});

test('a copy from a newer Girru is refused and nothing changes here', async () => {
  const server = F.localFolder(join(dir, 'server2'));
  const mac = firstComputer('mac2.db');
  mac.prepare("INSERT INTO migrations VALUES ('101', 'newer')").run();
  await Full.sendFullCopy(mac, server, key);
  const main = newComputer('old.db');
  await Full.bringFullCopy(server, key, main + J.PENDING_SUFFIX, 'old');
  J.writeJoinNote(dir, { ownerFrom: 'u-first', ownerTo: 'u-new', config: config('old') });
  assert.deepEqual(J.applyPendingOnlineJoin(dir, main), { ok: false, error: 'online_needs_update' });
  const db = new Database(main);
  assert.deepEqual(db.prepare('SELECT id FROM users').all(), [{ id: 'u-new' }]);
  db.close(); mac.close();
  assert.equal(existsSync(main + J.PENDING_SUFFIX), false);
  assert.equal(J.applyPendingOnlineJoin(dir, main), null, 'it never repeats');
});

test('an older copy opens on a newer Girru; a bad note is dropped', async () => {
  const server = F.localFolder(join(dir, 'server3'));
  const mac = firstComputer('mac3.db');
  await Full.sendFullCopy(mac, server, key);
  const main = newComputer('newer.db', true);
  await Full.bringFullCopy(server, key, main + J.PENDING_SUFFIX, 'newer');
  J.writeJoinNote(dir, { ownerFrom: 'u-first', ownerTo: 'u-new', config: config('newer') });
  assert.equal(J.applyPendingOnlineJoin(dir, main).ok, true);
  mac.close();

  const other = join(dir, 'other'); mkdirSync(other);
  const file = newComputer('other/main.db');
  await Full.bringFullCopy(server, key, file + J.PENDING_SUFFIX, 'other');
  assert.throws(() => J.writeJoinNote(other, { ownerFrom: 'x y', ownerTo: 'u', config: config('other') }), /online_join_failed/);
  const { writeFileSync } = await import('node:fs');
  writeFileSync(join(other, J.ONLINE_JOIN_FILE), '{"ownerFrom":"; DROP"}');
  assert.equal(J.applyPendingOnlineJoin(other, file).ok, false);
  assert.equal(existsSync(file + J.PENDING_SUFFIX), false);
  const db = new Database(file);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM agents').get().n, 1);
  db.close();
});

test('a stop between the two renames is put right on the next start', async () => {
  const { renameSync } = await import('node:fs');
  const server = F.localFolder(join(dir, 'server4'));
  const mac = firstComputer('mac4.db');
  await Full.sendFullCopy(mac, server, key);
  mac.close();
  const sub = join(dir, 'crash'); mkdirSync(sub);
  const main = newComputer('crash/main.db');
  await Full.bringFullCopy(server, key, main + J.PENDING_SUFFIX, 'crash');
  J.writeJoinNote(sub, { ownerFrom: 'u-first', ownerTo: 'u-new', config: config('crash') });
  renameSync(main, main + J.BEFORE_SUFFIX); // the stop: the database moved aside, the copy not yet in place
  assert.deepEqual(J.applyPendingOnlineJoin(sub, main), { ok: true });
  const db = new Database(main);
  assert.deepEqual(db.prepare('SELECT id FROM users').all(), [{ id: 'u-first' }]);
  assert.equal(db.prepare("SELECT token FROM auth_sessions").get().token, 'NEW-SESSION', 'this computer\'s own rows came through');
  db.close();
  assert.equal(existsSync(join(sub, J.ONLINE_JOIN_FILE)), false);
});
