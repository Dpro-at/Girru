// TEAM-ACCESS-01: take a project away (only it gets a new key), remove a member, and their computers forget the work.
// Fake account service in memory, a temporary folder as the owner's server, real keys. No network.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import Database from 'better-sqlite3';
const dir = mkdtempSync(join(tmpdir(), 'ap-team-join-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const J = await import('../src/team/join.ts');
const M = await import('../src/team/manage.ts');
const I = await import('../src/team/identity.ts');
const A = await import('../src/services/online/team-access.ts');
const T = await import('../src/services/online/team-streams.ts');
const C = await import('../src/services/online/changes.ts');
const F = await import('../src/services/online/folder.ts');
const SCHEMA = `CREATE TABLE migrations (id TEXT PRIMARY KEY, name TEXT); INSERT INTO migrations VALUES ('100','b');
  CREATE TABLE chat_projects (id TEXT PRIMARY KEY, name TEXT); CREATE TABLE chat_sessions (id TEXT PRIMARY KEY, project_id TEXT, title TEXT);
  CREATE TABLE chat_messages (id TEXT PRIMARY KEY, session_id TEXT, text TEXT); CREATE TABLE memories (id TEXT PRIMARY KEY, drawer_kind TEXT, drawer_key TEXT, text TEXT);
  CREATE TABLE agent_rules (id TEXT PRIMARY KEY, project_id TEXT); CREATE TABLE agents_config (id TEXT PRIMARY KEY, name TEXT);`;
let n = 0;
const db = (name) => { const d = new Database(join(dir, `${name}-${++n}.db`)); d.exec(SCHEMA); C.installCapture(d, name); return d; };
const sha = (t) => createHash('sha256').update(t).digest('hex');

/** The account service's team part, as far as the flow sees it. */
function fakeService() {
  const invites = new Map(), keys = new Map();
  const as = (account) => async (op, p) => {
    if (op === 'team.invite') { const id = randomUUID(); invites.set(id, { id, owner: account, check: p.claimCheck, state: 'open' }); return { inviteId: id, expiresAt: Date.now() + 3 * 864e5 }; }
    if (op === 'team.invites') return { invites: [...invites.values()].filter(i => i.owner === account).map(i => ({ inviteId: i.id, state: i.state, memberFingerprint: i.fp ?? null, memberPublicKey: i.member ? keys.get(i.member) : null, memberId: i.member ? 'GR-AAAA-BBBB' : null })) };
    if (op === 'team.claim') { const i = invites.get(p.inviteId); if (!i || sha(p.claimProof) !== i.check) throw Error('account_team_invite_unknown'); if (i.state === 'closed') throw Error('account_team_invite_ended'); if (i.member && i.member !== account) throw Error('account_team_invite_taken'); i.member = account; i.fp = I.fingerprintOf(keys.get(account)); i.state = 'claimed'; return { state: 'claimed', ownerId: 'GR-OWNR-0001', ownerFingerprint: I.fingerprintOf(keys.get(i.owner)), expiresAt: 1 }; }
    if (op === 'team.state') { const i = invites.get(p.inviteId); const h = i.state === 'joined' ? i.handover : null; i.handover = null; return { state: i.state, handover: h }; }
    if (op === 'team.confirm') { const i = invites.get(p.inviteId); if (p.letIn) { i.state = 'joined'; i.handover = p.handover; } else i.state = 'closed'; return { state: i.state }; }
    if (op === 'team.remove') { const i = invites.get(p.inviteId); assert.equal(i.state, 'joined'); i.state = 'removed'; return { state: 'removed' }; }
    if (op === 'team.cancel') { invites.get(p.inviteId).state = 'closed'; return {}; }
    throw Error('unknown ' + op);
  };
  return { as, setKey: (a, k) => keys.set(a, k), invites };
}


test('take a project away re-keys only it; remove re-keys theirs, closes the login, and their computer forgets', async () => {
  const svc = fakeService(), server = F.localFolder(mkdtempSync(join(dir, 'srv-')));
  const work = randomBytes(32), ownerId = I.teamIdentity(randomBytes(32), 'owner');
  const saraId = I.teamIdentity(randomBytes(32), 'sara'), omarId = I.teamIdentity(randomBytes(32), 'omar');
  svc.setKey('owner', ownerId.publicKey); svc.setKey('sara', saraId.publicKey); svc.setKey('omar', omarId.publicKey);
  const ownerDb = db('owner-mac-1');
  ownerDb.exec(`INSERT INTO chat_projects VALUES ('p1','Shop'),('p2','Blog'); INSERT INTO chat_sessions VALUES ('s1','p1','shop'),('s2','p2','blog')`);
  const calls = [];
  const parts = { db: ownerDb, computer: 'owner-mac-1', service: svc.as('owner'), identity: async () => ownerId, workKey: async () => work, folder: async () => server,
    server: async () => ({ host: 'srv.example', port: 22, hostKey: 'SHA256:abcdefgh' }), sshKeys: async (c) => ({ publicKey: 'ssh-ed25519 AAAA ' + c, privateKey: 'K' + c }),
    setLogin: async (login, pub, projects) => { calls.push(['set', login, pub, projects]); }, removeLogin: async (login) => { calls.push(['remove', login]); } };
  const join1 = async (who, id, access) => {
    const m = { db: db(who + '-pc-01'), service: svc.as(who), identity: async () => id };
    const inv = await J.makeInvite(parts, who, access); const o = await J.openInvite(m, inv.link, 'pw');
    await J.waitingChoices(parts, inv.inviteId); const r = await J.letIn(parts, inv.inviteId, o.number, 'pw');
    const h = await J.joinState(m, inv.inviteId, 'pw'); return { m, login: r.login, inviteId: inv.inviteId, h };
  };
  const sara = await join1('sara', saraId, { all: null, projects: { p1: 'write', p2: 'read' } });
  const omar = await join1('omar', omarId, { all: null, projects: { p1: 'read' } });
  const epochs = async () => Object.fromEntries(Object.entries((await T.loadProjectKeys(server, work)).projects).map(([p, k]) => [p, k.keys.length]));
  assert.deepEqual(await epochs(), { p1: 1, p2: 1 });
  for (const [who, id, x] of [['sara', saraId, sara], ['omar', omarId, omar]]) {
    const pkg = await A.readMemberPackage(server, id, x.login, ownerId.fingerprint);
    for (const p of Object.keys(pkg.keys)) await T.bringProjectCopy(x.m.db, server, p, pkg.keys[p], T.TEAM_MAP, (c) => A.acceptCopy(c, pkg.owner));
  }
  assert.equal(sara.m.db.prepare('SELECT COUNT(*) n FROM chat_sessions').get().n, 2);

  // Take p1 away from Sara: only p1 gets a new key; Omar (who has p1) gets it; Sara's computer forgets p1, keeps p2.
  calls.length = 0;
  assert.deepEqual((await M.changeAccess(parts, saraId.fingerprint, { all: null, projects: { p2: 'read' } }, 'pw')).newKeys, ['p1']);
  assert.deepEqual(await epochs(), { p1: 2, p2: 1 });
  assert.deepEqual(calls, [['set', sara.login, null, { p2: 'read' }]]);
  const sc = await M.memberCheck(sara.m.db, server, saraId, sara.login, ownerId.fingerprint, false, ['p1', 'p2']);
  assert.deepEqual(sc.forgot, ['p1']); assert.deepEqual(Object.keys(sc.keys), ['p2']);
  assert.deepEqual(sara.m.db.prepare('SELECT id FROM chat_sessions').all().map(x => x.id), ['s2']);
  const op = await A.readMemberPackage(server, omarId, omar.login, ownerId.fingerprint);
  assert.equal(op.keys.p1.length, 2, 'Omar reads the old and the new p1 files');

  // Lowering Read and write → Read needs no new key, and Omar (who shares p1 with her) learns it at once.
  await M.changeAccess(parts, saraId.fingerprint, { all: null, projects: { p1: 'write', p2: 'read' } }, 'pw');
  assert.equal((await A.readMemberPackage(server, omarId, omar.login, ownerId.fingerprint)).list.members[saraId.fingerprint].projects.p1, 'write');
  const before = await epochs();
  await M.changeAccess(parts, saraId.fingerprint, { all: null, projects: { p1: 'read', p2: 'read' } }, 'pw');
  assert.deepEqual(await epochs(), before);
  assert.equal((await A.readMemberPackage(server, omarId, omar.login, ownerId.fingerprint)).list.members[saraId.fingerprint].projects.p1, 'read');
  await M.changeAccess(parts, saraId.fingerprint, { all: null, projects: { p2: 'read' } }, 'pw');

  // Remove Omar: his login goes first, his package goes, p1 gets a new key, the service marks him removed.
  calls.length = 0;
  assert.deepEqual((await M.removeMember(parts, omarId.fingerprint, omar.inviteId, 'pw')).newKeys, ['p1']);
  assert.deepEqual(calls, [['remove', omar.login]]);
  assert.equal(await server.get(A.accessFile(omar.login)), null);
  assert.deepEqual(await epochs(), { p1: 4, p2: 1 }, 'taken from Sara twice, then from Omar');
  const oc = await M.memberCheck(omar.m.db, server, omarId, omar.login, ownerId.fingerprint, false, ['p1']);
  assert.equal(oc.removed, false, 'no package and no word from the service yet: keep, check again later');
  const gone = await M.memberCheck(omar.m.db, server, omarId, omar.login, ownerId.fingerprint, true, ['p1']);
  assert.equal(gone.removed, true); assert.equal(omar.m.db.prepare('SELECT COUNT(*) n FROM chat_sessions').get().n, 0);
  await assert.rejects(M.changeAccess(parts, omarId.fingerprint, { all: 'read', projects: {} }, 'pw'), /team_member_unknown/);
  await assert.rejects(M.changeAccess(parts, saraId.fingerprint, { all: null, projects: {} }, 'pw'), /team_access_empty/);
});
