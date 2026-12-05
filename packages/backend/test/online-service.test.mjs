// REMOTE-DB-01: the online workspace service — turn on, rounds on its own, server down, turn off.
// Throwaway databases and a local folder as the server. No network, no real data.
// Run: node --import tsx --test test/online-service.test.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';

const backendDir = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'ap-online-s-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const { OnlineWorkspace, ONLINE_KEY } = await import(join(backendDir, 'src/services/online/service.ts'));
const F = await import(join(backendDir, 'src/services/online/folder.ts'));

const SCHEMA = `
  CREATE TABLE migrations (id TEXT PRIMARY KEY, name TEXT NOT NULL);
  INSERT INTO migrations VALUES ('100', 'base');
  CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL);
  CREATE TABLE notes (id TEXT PRIMARY KEY, body TEXT);
`;
function setup(name, serverRoot, clock, vault) {
  const db = new Database(join(dir, name + '.db'));
  db.exec(SCHEMA);
  let down = false;
  const ws = new OnlineWorkspace({
    db: () => db,
    open: async () => { if (down) throw new Error('ECONNREFUSED'); return F.localFolder(serverRoot); },
    storeKey: async k => { const id = 'cred-' + name; vault.set(id, Buffer.from(k)); return id; },
    readKey: async id => vault.get(id),
    forgetKey: async id => { vault.delete(id); },
    computerId: () => name,
    now: () => clock.t,
  });
  return { db, ws, setDown: v => { down = v; } };
}

test('turn on, work, and the other computer receives it on its next look', async () => {
  const server = join(dir, 'srv');
  const clock = { t: 1_000_000 }, vault = new Map();
  const a = setup('mac', server, clock, vault);
  const b = setup('book', server, clock, vault);
  const on = await a.ws.turnOn('place-1');
  assert.equal(on.on, true);
  assert.equal(on.placeId, 'place-1');
  const key = vault.get('cred-mac');
  await b.ws.turnOn('place-1', key);
  assert.ok(!a.db.prepare('SELECT value FROM app_settings WHERE key = ?').get(ONLINE_KEY).value.includes(key.toString('base64')), 'the key is never in the settings');

  a.db.prepare("INSERT INTO notes VALUES ('n1', 'hello')").run();
  await a.ws.tick();                       // something waits: sent at once
  assert.equal(a.ws.view().waiting, 0);
  assert.ok(a.ws.view().lastSentAt);
  await b.ws.tick();                       // nothing waits, and it has not looked yet
  assert.equal(b.db.prepare('SELECT COUNT(*) n FROM notes').get().n, 1);
  a.ws.stop(); b.ws.stop();
});

test('server not answering: changes wait, status shows it, a later round sends them', async () => {
  const server = join(dir, 'srv2');
  const clock = { t: 5_000_000 }, vault = new Map();
  const a = setup('solo', server, clock, vault);
  await a.ws.turnOn('place-2');
  a.ws.stop();
  a.setDown(true);
  a.db.prepare("INSERT INTO notes VALUES ('w', 'while offline')").run();
  await a.ws.roundNow();
  let v = a.ws.view();
  assert.equal(v.waiting, 1);
  assert.equal(v.problem, 'online_server_not_answering');
  a.setDown(false);
  clock.t += 10_000;
  await a.ws.tick();
  assert.equal(a.ws.view().waiting, 1, 'waits a minute before trying again');
  clock.t += 60_000;
  await a.ws.tick();
  v = a.ws.view();
  assert.equal(v.waiting, 0);
  assert.equal(v.problem, null);
});

test('turn off removes the recording, the settings and the key; the work stays', async () => {
  const clock = { t: 9_000_000 }, vault = new Map();
  const a = setup('off', join(dir, 'srv3'), clock, vault);
  await a.ws.turnOn('place-3');
  a.db.prepare("INSERT INTO notes VALUES ('keep', 'stays here')").run();
  const v = await a.ws.turnOff();
  assert.equal(v.on, false);
  assert.equal(vault.size, 0);
  assert.equal(a.db.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name LIKE '_girru_%'").get().n, 0);
  assert.equal(a.db.prepare('SELECT COUNT(*) n FROM notes').get().n, 1);
  await assert.rejects(a.ws.turnOn('place-3').then(() => a.ws.turnOn('place-3')), /online_already_on/);
  a.ws.stop();
});

test('a server that cannot be reached at turn-on changes nothing here', async () => {
  const clock = { t: 1 }, vault = new Map();
  const a = setup('never', join(dir, 'srv4'), clock, vault);
  a.setDown(true);
  await assert.rejects(a.ws.turnOn('place-4'));
  assert.equal(a.ws.view().on, false);
  assert.equal(vault.size, 0);
  assert.equal(a.db.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name LIKE '_girru_%'").get().n, 0);
});
