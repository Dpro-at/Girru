// TEAM-ACCESS-01: one stream and one key per project. A member's computer gets only the projects it holds keys for;
// the owner's own chats and memory drawer never reach a team stream. Local temporary folder, no network.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
const dir = mkdtempSync(join(tmpdir(), 'ap-team-s-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const C = await import('../src/services/online/changes.ts');
const T = await import('../src/services/online/team-streams.ts');
const F = await import('../src/services/online/folder.ts');
const S = await import('../src/services/online/seal.ts');
const SCHEMA = `
  CREATE TABLE migrations (id TEXT PRIMARY KEY, name TEXT NOT NULL); INSERT INTO migrations VALUES ('100','base');
  CREATE TABLE chat_projects (id TEXT PRIMARY KEY, name TEXT);
  CREATE TABLE chat_sessions (id TEXT PRIMARY KEY, project_id TEXT, title TEXT);
  CREATE TABLE chat_messages (id TEXT PRIMARY KEY, session_id TEXT, text TEXT);
  CREATE TABLE memories (id TEXT PRIMARY KEY, drawer_kind TEXT, drawer_key TEXT, text TEXT);
  CREATE TABLE agents_config (id TEXT PRIMARY KEY, name TEXT);
  CREATE TABLE notes (id TEXT PRIMARY KEY, text TEXT);`;
let n = 0;
const computer = (name) => { const db = new Database(join(dir, `${name}-${++n}.db`)); db.exec(SCHEMA); C.installCapture(db, name); return db; };
const server = () => F.localFolder(mkdtempSync(join(dir, 'srv-')));

test('rows are split by project; the owner\'s own chat and drawer and unmapped tables stay out', () => {
  const a = computer('owner-mac-1');
  a.exec(`INSERT INTO chat_projects VALUES ('p1','Shop'),('p2','Blog');
    INSERT INTO chat_sessions VALUES ('s1','p1','shop talk'),('s0',NULL,'my private chat');
    INSERT INTO chat_messages VALUES ('m1','s1','hello shop'),('m0','s0','private words');
    INSERT INTO memories VALUES ('k1','project','p2','blog fact'),('k0','owner','me','my preference');
    INSERT INTO agents_config VALUES ('ag','Writer'); INSERT INTO notes VALUES ('n','not mapped');`);
  const parts = T.splitByProject(a, C.collectBatch(a), T.TEAM_MAP);
  const ids = Object.fromEntries([...parts].map(([p, ch]) => [p, ch.map(c => c.k[0]).sort()]));
  assert.deepEqual(ids, { p1: ['m1', 'p1', 's1'], p2: ['k1', 'p2'], company: ['ag'] });
});

test('a member with the key of one project gets only that project, in order; a later epoch it lacks stops it', async () => {
  const owner = computer('owner-mac-1'), member = computer('sara-pc-01'), folder = server();
  const keys = { v: 1, projects: {} };
  const keyOf = (p) => (p === 'p1' || p === 'company') ? T.currentKey(keys, p) : null;
  owner.exec(`INSERT INTO chat_projects VALUES ('p1','Shop'),('p2','Blog'); INSERT INTO chat_sessions VALUES ('s1','p1','shop'),('s2','p2','blog');`);
  for (let b = C.collectBatch(owner); b; b = C.collectBatch(owner)) { await T.sendTeamParts(owner, folder, b, T.TEAM_MAP, keyOf); C.markSent(owner, b.last); }
  owner.exec(`INSERT INTO chat_messages VALUES ('m1','s1','first order'),('m2','s2','blog draft')`);
  for (let b = C.collectBatch(owner); b; b = C.collectBatch(owner)) { await T.sendTeamParts(owner, folder, b, T.TEAM_MAP, keyOf); C.markSent(owner, b.last); }
  assert.deepEqual((await folder.list('team/p')).sort(), ['p1'], 'no folder for a project nobody was given');
  await T.saveProjectKeys(folder, S.newOnlineKey(), keys);
  const r = await T.receiveTeamProject(member, folder, 'p1', [T.currentKey(keys, 'p1').key], 'sara-pc-01');
  assert.equal(r.missing, false); assert.equal(r.files, 2);
  assert.deepEqual(member.prepare('SELECT id FROM chat_sessions ORDER BY id').all().map(x => x.id), ['s1']);
  assert.deepEqual(member.prepare('SELECT id FROM chat_messages').all().map(x => x.id), ['m1'], 'a message follows its chat\'s project');
  // Take-away: new epoch; the member keeps only epoch 1 and stops at the first new file.
  T.newEpoch(keys, 'p1');
  owner.exec(`INSERT INTO chat_messages VALUES ('m3','s1','after take away')`);
  for (let b = C.collectBatch(owner); b; b = C.collectBatch(owner)) { await T.sendTeamParts(owner, folder, b, T.TEAM_MAP, keyOf); C.markSent(owner, b.last); }
  const r2 = await T.receiveTeamProject(member, folder, 'p1', [Buffer.from(keys.projects.p1.keys[0], 'base64url')], 'sara-pc-01');
  assert.equal(r2.refused, 1); assert.equal(member.prepare("SELECT COUNT(*) n FROM chat_messages WHERE id='m3'").get().n, 0);
  assert.equal(T.wipeProject(member, 'p1', T.TEAM_MAP), 3, 'the member forgets the project'); assert.equal(member.prepare('SELECT COUNT(*) n FROM chat_sessions').get().n, 0);
});

test('a project copy brings a late member up to date and the stream continues from there', async () => {
  const owner = computer('owner-mac-1'), late = computer('omar-pc-01'), folder = server();
  const keys = { v: 1, projects: {} }, keyOf = (p) => p === 'p1' ? T.currentKey(keys, p) : null;
  owner.exec(`INSERT INTO chat_projects VALUES ('p1','Shop'); INSERT INTO chat_sessions VALUES ('s1','p1','shop'),('s0',NULL,'private'); INSERT INTO memories VALUES ('k1','project','p1','fact'),('k0','owner','me','mine')`);
  for (let b = C.collectBatch(owner); b; b = C.collectBatch(owner)) { await T.sendTeamParts(owner, folder, b, T.TEAM_MAP, keyOf); C.markSent(owner, b.last); }
  const copy = await T.sendProjectCopy(owner, folder, 'p1', T.TEAM_MAP, 'owner-mac-1', T.currentKey(keys, 'p1'));
  assert.deepEqual(copy.changes.map(c => c.k[0]).sort(), ['k1', 'p1', 's1']);
  owner.exec(`INSERT INTO chat_messages VALUES ('m1','s1','new')`);
  for (let b = C.collectBatch(owner); b; b = C.collectBatch(owner)) { await T.sendTeamParts(owner, folder, b, T.TEAM_MAP, keyOf); C.markSent(owner, b.last); }
  assert.equal((await T.bringProjectCopy(late, folder, 'p1', [T.currentKey(keys, 'p1').key])).applied, 3);
  const r = await T.receiveTeamProject(late, folder, 'p1', [T.currentKey(keys, 'p1').key], 'omar-pc-01');
  assert.equal(r.files, 1, 'only the file after the copy'); assert.equal(r.missing, false);
  assert.equal(late.prepare("SELECT COUNT(*) n FROM memories WHERE drawer_kind='owner'").get().n, 0);
});

test('the project keys are kept locked with the work key', async () => {
  const folder = server(), work = S.newOnlineKey(), keys = { v: 1, projects: {} };
  const k1 = T.currentKey(keys, 'p1'); assert.equal(k1.epoch, 1); assert.equal(T.newEpoch(keys, 'p1').epoch, 2);
  await T.saveProjectKeys(folder, work, keys);
  assert.deepEqual(await T.loadProjectKeys(folder, work), keys);
  await assert.rejects(T.loadProjectKeys(folder, S.newOnlineKey()), /online_wrong_key/);
  assert.throws(() => T.currentKey(keys, '../x'), /team_project_invalid/);
});
