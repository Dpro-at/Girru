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
const A = await import('../src/services/online/team-access.ts');
const I = await import('../src/team/identity.ts');
const { randomBytes } = await import('node:crypto');
const ownerId = I.teamIdentity(randomBytes(32), 'owner-acc'), saraId = I.teamIdentity(randomBytes(32), 'sara-acc');
const ownerPub = I.teamPublic(ownerId.publicKey);
const list = (level) => ({ v: 1, version: 1, at: 1, owner: ownerId.publicKey, members: { [saraId.fingerprint]: { login: 'gtsara01', name: 'Sara', publicKey: saraId.publicKey, all: null, projects: { p1: level }, since: 0 } } });
const asOwner = (part) => A.signPart(ownerId, part);
const fromAny = (level = 'write') => (part, writer) => A.acceptPart(part, list(level), ownerPub, writer);
const ownerCopy = (c) => A.signCopy(ownerId, c), isOwnerCopy = (c) => A.acceptCopy(c, ownerPub);
async function send(db, folder, keyOf, sign = asOwner) { for (let b = C.collectBatch(db); b; b = C.collectBatch(db)) { await T.sendTeamParts(db, folder, b, T.TEAM_MAP, keyOf, sign); C.markSent(db, b.last); } }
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
  await send(owner, folder, keyOf);
  owner.exec(`INSERT INTO chat_messages VALUES ('m1','s1','first order'),('m2','s2','blog draft')`);
  await send(owner, folder, keyOf);
  assert.deepEqual((await folder.list('team/p')).sort(), ['p1'], 'no folder for a project nobody was given');
  await T.saveProjectKeys(folder, S.newOnlineKey(), keys);
  const r = await T.receiveTeamProject(member, folder, 'p1', [T.currentKey(keys, 'p1').key], 'sara-pc-01', T.TEAM_MAP, fromAny());
  assert.equal(r.missing, false); assert.equal(r.files, 2);
  assert.deepEqual(member.prepare('SELECT id FROM chat_sessions ORDER BY id').all().map(x => x.id), ['s1']);
  assert.deepEqual(member.prepare('SELECT id FROM chat_messages').all().map(x => x.id), ['m1'], 'a message follows its chat\'s project');
  // Take-away: new epoch; the member keeps only epoch 1 and stops at the first new file.
  T.newEpoch(keys, 'p1');
  owner.exec(`INSERT INTO chat_messages VALUES ('m3','s1','after take away')`);
  await send(owner, folder, keyOf);
  const r2 = await T.receiveTeamProject(member, folder, 'p1', [Buffer.from(keys.projects.p1.keys[0], 'base64url')], 'sara-pc-01', T.TEAM_MAP, fromAny());
  assert.equal(r2.refused, 1); assert.equal(member.prepare("SELECT COUNT(*) n FROM chat_messages WHERE id='m3'").get().n, 0);
  assert.equal(T.wipeProject(member, 'p1', T.TEAM_MAP), 3, 'the member forgets the project'); assert.equal(member.prepare('SELECT COUNT(*) n FROM chat_sessions').get().n, 0);
});

test('a project copy brings a late member up to date and the stream continues from there', async () => {
  const owner = computer('owner-mac-1'), late = computer('omar-pc-01'), folder = server();
  const keys = { v: 1, projects: {} }, keyOf = (p) => p === 'p1' ? T.currentKey(keys, p) : null;
  owner.exec(`INSERT INTO chat_projects VALUES ('p1','Shop'); INSERT INTO chat_sessions VALUES ('s1','p1','shop'),('s0',NULL,'private'); INSERT INTO memories VALUES ('k1','project','p1','fact'),('k0','owner','me','mine')`);
  await send(owner, folder, keyOf);
  const copy = await T.sendProjectCopy(owner, folder, 'p1', T.TEAM_MAP, 'owner-mac-1', T.currentKey(keys, 'p1'), ownerCopy);
  assert.deepEqual(copy.changes.map(c => c.k[0]).sort(), ['k1', 'p1', 's1']);
  owner.exec(`INSERT INTO chat_messages VALUES ('m1','s1','new')`);
  await send(owner, folder, keyOf);
  assert.equal((await T.bringProjectCopy(late, folder, 'p1', [T.currentKey(keys, 'p1').key], T.TEAM_MAP, isOwnerCopy)).applied, 3);
  const r = await T.receiveTeamProject(late, folder, 'p1', [T.currentKey(keys, 'p1').key], 'omar-pc-01', T.TEAM_MAP, fromAny());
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

test('a chat moved out of a project leaves that project with its messages', async () => {
  const owner = computer('owner-mac-1'), member = computer('sara-pc-01'), folder = server();
  const keys = { v: 1, projects: {} }, keyOf = (p) => p === 'p1' || p === 'p2' ? T.currentKey(keys, p) : null;
  owner.exec(`INSERT INTO chat_projects VALUES ('p1','Shop'),('p2','Blog'); INSERT INTO chat_sessions VALUES ('s1','p1','shop'); INSERT INTO chat_messages VALUES ('m1','s1','hi')`);
  await send(owner, folder, keyOf);
  await T.receiveTeamProject(member, folder, 'p1', [T.currentKey(keys, 'p1').key], 'sara-pc-01', T.TEAM_MAP, fromAny());
  assert.equal(member.prepare('SELECT COUNT(*) n FROM chat_messages').get().n, 1);
  owner.exec(`UPDATE chat_sessions SET project_id = NULL WHERE id = 's1'`);
  await send(owner, folder, keyOf);
  await T.receiveTeamProject(member, folder, 'p1', [T.currentKey(keys, 'p1').key], 'sara-pc-01', T.TEAM_MAP, fromAny());
  assert.equal(member.prepare('SELECT COUNT(*) n FROM chat_sessions').get().n, 0, 'the private chat is gone from the member');
  assert.equal(member.prepare('SELECT COUNT(*) n FROM chat_messages').get().n, 0, 'and its messages with it');
});

test('a member file: signed and Read and write applies; a row of another project is dropped; Read only or unsigned is refused', async () => {
  const owner = computer('owner-mac-1'), sara = computer('sara-pc-01'), folder = server();
  const keys = { v: 1, projects: {} }, keyOf = (p) => p === 'p1' ? T.currentKey(keys, p) : null;
  owner.exec(`INSERT INTO chat_projects VALUES ('p1','Shop'),('p2','Blog'); INSERT INTO chat_sessions VALUES ('s1','p1','shop'),('s2','p2','blog')`);
  await send(owner, folder, keyOf);
  await T.receiveTeamProject(sara, folder, 'p1', [T.currentKey(keys, 'p1').key], 'sara-pc-01', T.TEAM_MAP, fromAny());
  // Sara writes in p1 and smuggles a row into p2's chat inside the same file.
  sara.exec(`INSERT INTO chat_messages VALUES ('x1','s1','from sara'),('x2','s2','sneaky')`);
  const b = C.collectBatch(sara);
  // She also tries to pull the Blog chat (s2, which she never got) into her project.
  b.changes.push({ t: 'chat_sessions', k: ['s2'], op: 'u', at: Date.now(), row: { id: 's2', project_id: 'p1', title: 'mine now' } });
  const part = A.signPart(saraId, { ...b, changes: b.changes, project: 'p1', epoch: 1, prev: 0 });
  const name = T.teamFile('p1', 'gtsara01/sara-pc-01', b.last);
  await folder.put(name, S.seal(T.currentKey(keys, 'p1').key, name, part));
  const r = await T.receiveTeamProject(owner, folder, 'p1', [T.currentKey(keys, 'p1').key], 'owner-mac-1', T.TEAM_MAP, fromAny('write'));
  assert.equal(r.files, 1); assert.equal(r.dropped, 2);
  assert.equal(owner.prepare("SELECT project_id FROM chat_sessions WHERE id='s2'").get().project_id, 'p2', 'the Blog chat stays in Blog');
  assert.deepEqual(owner.prepare('SELECT id FROM chat_messages ORDER BY id').all().map(x => x.id), ['x1']);
  // The same file from a Read-only member, or with a broken signature, is refused.
  const other = computer('owner-mac-2');
  other.exec(`INSERT INTO chat_projects VALUES ('p1','Shop'); INSERT INTO chat_sessions VALUES ('s1','p1','shop')`);
  assert.equal((await T.receiveTeamProject(other, folder, 'p1', [T.currentKey(keys, 'p1').key], 'owner-mac-2', T.TEAM_MAP, (p, w) => w.startsWith('gtsara01/') ? fromAny('read')(p, w) : true)).refused, 1);
  assert.equal(A.acceptPart({ ...part, changes: [] }, list('write'), ownerPub, 'gtsara01/sara-pc-01'), false, 'changed after signing');
  assert.equal(A.acceptPart(part, list('write'), ownerPub, 'owner-mac-1'), false, 'her signature in the owner\'s folder');
  assert.equal(A.acceptPart(part, list('write'), ownerPub, 'gtomar001/sara-pc-01'), false, 'her signature in another member\'s folder');
  assert.equal(A.acceptPart({ ...part, signedAt: -1 }, { ...list('write'), members: { [saraId.fingerprint]: { ...list('write').members[saraId.fingerprint], since: 5 } } }, ownerPub, 'gtsara01/sara-pc-01'), false);
});

test('a copy not signed by the owner is refused; the access package opens only for the member', async () => {
  const owner = computer('owner-mac-1'), late = computer('omar-pc-01'), folder = server();
  const keys = { v: 1, projects: {} };
  owner.exec(`INSERT INTO chat_projects VALUES ('p1','Shop')`);
  await T.sendProjectCopy(owner, folder, 'p1', T.TEAM_MAP, 'owner-mac-1', T.currentKey(keys, 'p1'), (c) => A.signCopy(saraId, c));
  await assert.rejects(T.bringProjectCopy(late, folder, 'p1', [T.currentKey(keys, 'p1').key], T.TEAM_MAP, isOwnerCopy), /team_copy_not_from_owner/);
  await A.sendMemberPackage(folder, ownerId, list('write'), saraId.fingerprint, { p1: keys.projects.p1.keys });
  const pkg = await A.readMemberPackage(folder, saraId, 'gtsara01', ownerId.fingerprint);
  assert.ok(pkg.keys.p1[0].equals(T.currentKey(keys, 'p1').key)); assert.equal(A.levelOf(pkg.list.members[saraId.fingerprint], 'p1'), 'write');
  await assert.rejects(A.readMemberPackage(folder, ownerId, 'gtsara01', ownerId.fingerprint), 'only Sara opens it');
  await assert.rejects(A.readMemberPackage(folder, saraId, 'gtsara01', saraId.fingerprint), /team_key_changed/, 'a list not signed by the owner she knows');
});
