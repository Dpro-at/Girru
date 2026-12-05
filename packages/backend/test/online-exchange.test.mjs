// REMOTE-DB-01: two computers exchange locked change files through one server folder.
// The "server" is a temporary local folder, plus an in-memory SFTP fake. No network.
// Run: node --import tsx --test test/online-exchange.test.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mkdtempSync, rmSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';

const backendDir = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'ap-online-x-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const C = await import(join(backendDir, 'src/services/online/changes.ts'));
const X = await import(join(backendDir, 'src/services/online/exchange.ts'));
const F = await import(join(backendDir, 'src/services/online/folder.ts'));
const S = await import(join(backendDir, 'src/services/online/seal.ts'));

const SCHEMA = `
  CREATE TABLE migrations (id TEXT PRIMARY KEY, name TEXT NOT NULL);
  INSERT INTO migrations (id, name) VALUES ('100', 'base');
  CREATE TABLE projects (id TEXT PRIMARY KEY, name TEXT NOT NULL);
  CREATE TABLE decisions (id TEXT PRIMARY KEY, project_id TEXT, text TEXT);
`;
let n = 0;
function computer(name) {
  const db = new Database(join(dir, `${name}-${++n}.db`));
  db.exec(SCHEMA);
  C.installCapture(db, name);
  return db;
}
const key = S.newOnlineKey();

test('a locked file opens only with the same key and under the same name', () => {
  const sealed = S.seal(key, 'changes/a/000000000001.chg', { hello: 'world' });
  assert.ok(!sealed.toString('latin1').includes('world'), 'nothing readable on the server');
  assert.deepEqual(S.open(key, 'changes/a/000000000001.chg', sealed), { hello: 'world' });
  assert.throws(() => S.open(S.newOnlineKey(), 'changes/a/000000000001.chg', sealed), /online_wrong_key/);
  assert.throws(() => S.open(key, 'changes/b/000000000001.chg', sealed), /online_file_damaged/, 'moved to another computer folder');
  const bad = Buffer.from(sealed); bad[bad.length - 1] ^= 1;
  assert.throws(() => S.open(key, 'changes/a/000000000001.chg', bad), /online_file_damaged/);
});

test('folder paths stay inside the online folder', () => {
  for (const p of ['../x', 'changes/../../etc', '/', '', 'a/.hidden']) assert.throws(() => F.cleanRel(p), /online_bad_path/, p);
  assert.equal(F.cleanRel('/changes/mac/000000000001.chg'), 'changes/mac/000000000001.chg');
});

test('work on one computer appears on the other through the server folder', async () => {
  const server = F.localFolder(join(dir, 'server-1'));
  const mac = computer('mac'), book = computer('book');
  mac.prepare("INSERT INTO projects VALUES ('p1', 'Launch')").run();
  mac.prepare("INSERT INTO decisions VALUES ('d1', 'p1', 'Ship on Monday')").run();
  assert.equal(X.onlineStatus(mac).waiting, 2);
  const r1 = await X.exchangeOnce(mac, server, key);
  assert.deepEqual(r1.sent, { files: 1, rows: 2 });
  assert.equal(X.onlineStatus(mac).waiting, 0);
  assert.ok(X.onlineStatus(mac).lastSentAt > 0);
  const files = readdirSync(join(dir, 'server-1/changes/mac'));
  assert.deepEqual(files, ['000000000002.chg']);
  assert.ok(!readFileSync(join(dir, 'server-1/changes/mac', files[0]), 'latin1').includes('Ship on Monday'));

  const r2 = await X.exchangeOnce(book, server, key);
  assert.equal(r2.received.applied, 2);
  assert.equal(book.prepare("SELECT text FROM decisions WHERE id = 'd1'").get().text, 'Ship on Monday');
  assert.equal(X.onlineStatus(book).waiting, 0, 'received rows are not sent back');
  assert.equal((await X.exchangeOnce(book, server, key)).received.files, 0, 'a file is applied once');

  book.prepare("UPDATE projects SET name = 'Launch v2' WHERE id = 'p1'").run();
  await X.exchangeOnce(book, server, key);
  await X.exchangeOnce(mac, server, key);
  assert.equal(mac.prepare("SELECT name FROM projects WHERE id = 'p1'").get().name, 'Launch v2');
});

test('a wrong key is reported and nothing is applied; the next good round clears it', async () => {
  const server = F.localFolder(join(dir, 'server-2'));
  const a = computer('a'), b = computer('b');
  a.prepare("INSERT INTO projects VALUES ('x', 'X')").run();
  await X.exchangeOnce(a, server, key);
  await assert.rejects(X.exchangeOnce(b, server, S.newOnlineKey()), /online_wrong_key/);
  assert.equal(X.onlineStatus(b).problem, 'online_wrong_key');
  assert.equal(b.prepare('SELECT COUNT(*) n FROM projects').get().n, 0);
  await X.exchangeOnce(b, server, key);
  assert.equal(X.onlineStatus(b).problem, null);
  assert.equal(b.prepare('SELECT COUNT(*) n FROM projects').get().n, 1);
});

test('a server that does not answer keeps the changes waiting', async () => {
  const down = { put: async () => { throw new Error('ECONNREFUSED'); }, get: async () => null, list: async () => [], remove: async () => {}, close: async () => {} };
  const a = computer('offline');
  a.prepare("INSERT INTO projects VALUES ('o', 'Offline work')").run();
  await assert.rejects(X.exchangeOnce(a, down, key));
  const s = X.onlineStatus(a);
  assert.equal(s.problem, 'online_server_not_answering');
  assert.equal(s.waiting, 1, 'nothing is lost; it goes with the next round');
});

test('a newer Girru on the other computer: its changes wait and the status says update', async () => {
  const server = F.localFolder(join(dir, 'server-3'));
  const newer = computer('newer'), older = computer('older');
  newer.prepare("INSERT INTO migrations VALUES ('101', 'next')").run();
  newer.prepare("INSERT INTO projects VALUES ('n', 'N')").run();
  await X.exchangeOnce(newer, server, key);
  const r = await X.exchangeOnce(older, server, key);
  assert.equal(r.received.held, true);
  assert.equal(X.onlineStatus(older).needsUpdate, true);
  older.prepare("INSERT INTO migrations VALUES ('101', 'next')").run();
  const r2 = await X.exchangeOnce(older, server, key);
  assert.equal(r2.received.applied, 1);
  assert.equal(X.onlineStatus(older).needsUpdate, false);
});

test('the SFTP folder moves files through the session and cleans its temporary files', async () => {
  const store = new Map();
  const dirs = new Set();
  const session = {
    mkdirp: async d => { dirs.add(d); },
    put: async (r, f) => { store.set(r, fs.readFileSync(f)); },
    get: async (r, f) => { if (!store.has(r)) throw new Error('No such file'); fs.writeFileSync(f, store.get(r)); },
    list: async d => [...store.keys()].filter(k => k.startsWith(d + '/')).map(k => k.slice(d.length + 1).split('/')[0]).filter((v, i, a) => a.indexOf(v) === i),
    remove: async r => { store.delete(r); },
    close: async () => {},
  };
  const folder = F.sftpFolder(session, '/home/me/girru-online/');
  const a = computer('sftp-a'), b = computer('sftp-b');
  a.prepare("INSERT INTO projects VALUES ('s', 'Over SFTP')").run();
  await X.exchangeOnce(a, folder, key);
  assert.ok([...store.keys()].every(k => k.startsWith('/home/me/girru-online/changes/sftp-a/')));
  assert.ok(dirs.has('/home/me/girru-online/changes/sftp-a'));
  await X.exchangeOnce(b, folder, key);
  assert.equal(b.prepare("SELECT name FROM projects WHERE id = 's'").get().name, 'Over SFTP');
  assert.equal(await folder.get('changes/none/000000000001.chg'), null);
  await folder.close();
});

test('a missing file in one computer\'s line stops there and is shown, never skipped', async () => {
  const root = join(dir, 'server-gap');
  const server = F.localFolder(root);
  const a = computer('gap-a'), b = computer('gap-b');
  a.prepare("INSERT INTO projects VALUES ('g1', 'First')").run();
  await X.exchangeOnce(a, server, key);
  a.prepare("INSERT INTO projects VALUES ('g2', 'Second')").run();
  await X.exchangeOnce(a, server, key);
  const files = readdirSync(join(root, 'changes/gap-a')).sort();
  assert.equal(files.length, 2);
  fs.rmSync(join(root, 'changes/gap-a', files[0]));
  const r = await X.exchangeOnce(b, server, key);
  assert.equal(r.received.missing, true);
  assert.equal(b.prepare('SELECT COUNT(*) n FROM projects').get().n, 0, 'the later file is not applied over a hole');
  assert.equal(X.onlineStatus(b).problem, 'online_missing_changes');
});

test('a file larger than any real batch is refused before it is read', async () => {
  const root = join(dir, 'server-big');
  const server = F.localFolder(root);
  fs.mkdirSync(join(root, 'changes/big'), { recursive: true });
  const fd = fs.openSync(join(root, 'changes/big/000000000001.chg'), 'w');
  fs.ftruncateSync(fd, S.MAX_SEALED + 1); fs.closeSync(fd);
  const b = computer('big-reader');
  await assert.rejects(X.exchangeOnce(b, server, key), /online_file_too_large/);
  assert.equal(X.onlineStatus(b).problem, 'online_file_too_large');
  const huge = { size: async () => S.MAX_SEALED + 1, get: async () => { throw new Error('must not download'); }, mkdirp: async () => {}, put: async () => {}, list: async () => [], remove: async () => {}, close: async () => {} };
  await assert.rejects(F.sftpFolder(huge, 'x').get('changes/a/000000000001.chg'), /online_file_too_large/);
});
