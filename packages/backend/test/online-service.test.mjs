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

test('ONLINE-SCHEDULES-01: one computer runs the schedules; after a sleep it looks first; turning off gives them back', async () => {
  const clock = { t: 20_000_000 }, vault = new Map(), server = join(dir, 'srv5');
  const a = setup('first', server, clock, vault), b = setup('second', server, clock, vault);
  assert.equal(a.ws.runsSchedules(), true, 'not online: always here');
  await a.ws.turnOn('place-5'); a.ws.stop();
  await a.ws.roundNow(); await a.ws.roundNow();
  assert.deepEqual(a.ws.view().schedules, { here: true, computer: 'first' });
  await b.ws.turnOn('place-5', vault.get('cred-first')); b.ws.stop(); await b.ws.roundNow();
  assert.deepEqual(b.ws.view().schedules, { here: false, computer: 'first' }, 'the second computer finds the choice and keeps it');
  assert.deepEqual([a.ws.runsSchedules(), b.ws.runsSchedules()], [true, false]);
  clock.t += 3600_000; // the first computer slept; meanwhile the owner moved the schedules
  b.ws.runSchedulesHere(); await b.ws.roundNow();
  assert.equal(a.ws.runsSchedules(), false, 'nothing runs before it has looked');
  await a.ws.roundNow();
  assert.deepEqual([a.ws.runsSchedules(), b.ws.runsSchedules()], [false, true]);
  a.setDown(true); clock.t += 3600_000; await a.ws.roundNow();
  assert.equal(a.ws.runsSchedules(), false, 'a server that is down does not give them back');
  await a.ws.turnOff(); await b.ws.turnOff();
  assert.equal(a.ws.runsSchedules(), true);
  assert.equal(a.db.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name = 'schedule_runner'").get().n, 0);
});

test('ONLINE-SCHEDULES-01: a change made while the first round runs still passes the team step', async () => {
  const clock = { t: 30_000_000 }, vault = new Map(), batches = [];
  const a = setup('team', join(dir, 'srv6'), clock, vault);
  let after = 0;
  const root = F.localFolder(join(dir, 'srv6'));
  a.ws.deps.team = async () => ({ onBatch: async (b) => { assert.equal(after, 0); batches.push(...b.changes.map(c => c.t + ':' + c.k[0])); }, after: async () => { after++; } });
  // Written while the folder is being read, after this round's own changes went out.
  let wrote = false;
  a.ws.deps.open = async () => ({ ...(await root), list: async (p) => { if (!wrote) { wrote = true; a.db.prepare("INSERT INTO notes VALUES ('late', 'x')").run(); } return (await root).list(p); }, put: async (n, d) => (await root).put(n, d), get: async (n) => (await root).get(n), close: async () => {} });
  await a.ws.turnOn('place-6'); a.ws.stop();
  await a.ws.roundNow();
  assert.equal(a.ws.view().waiting, 0);
  assert.deepEqual(batches.sort(), ['notes:late', 'schedule_runner:1']);
  assert.equal(after, 1);
});
