// TEAM-ACCESS-01: invite by link, the 2-digit number, Let in, and the person's computer opening only its projects.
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
    if (op === 'team.cancel') { invites.get(p.inviteId).state = 'closed'; return {}; }
    throw Error('unknown ' + op);
  };
  return { as, setKey: (a, k) => keys.set(a, k), invites };
}

test('invite, a wrong number closes it, the right one lets her in to her project only', async () => {
  const svc = fakeService(), server = F.localFolder(mkdtempSync(join(dir, 'srv-')));
  const ownerKey = randomBytes(32), saraKey = randomBytes(32), work = randomBytes(32);
  const ownerId = I.teamIdentity(ownerKey, 'owner'), saraId = I.teamIdentity(saraKey, 'sara');
  svc.setKey('owner', ownerId.publicKey); svc.setKey('sara', saraId.publicKey);
  const ownerDb = db('owner-mac-1');
  ownerDb.exec(`INSERT INTO chat_projects VALUES ('p1','Shop'),('p2','Blog'); INSERT INTO chat_sessions VALUES ('s1','p1','shop'),('s2','p2','blog'),('s0',NULL,'private');
    INSERT INTO memories VALUES ('k1','project','p1','shop fact'),('k0','owner','me','mine')`);
  const logins = [];
  const owner = { db: ownerDb, computer: 'owner-mac-1', service: svc.as('owner'), identity: async (pw) => { assert.equal(pw, 'owner pass'); return ownerId; }, workKey: async () => work,
    folder: async () => server, server: async () => ({ host: 'srv.example', port: 22, hostKey: 'SHA256:abcdefgh' }),
    setLogin: async (login, pub, projects) => { logins.push({ login, pub, projects }); }, sshKeys: async (c) => ({ publicKey: 'ssh-ed25519 AAAA ' + c, privateKey: 'PRIVATE-' + c }) };
  const sara = { db: db('sara-pc-01'), service: svc.as('sara'), identity: async () => saraId };

  // First link: the owner picks a wrong number → closed for good.
  const a = await J.makeInvite(owner, 'Sara', { all: null, projects: { p1: 'write' } });
  assert.match(a.link, /^https:\/\/girru\.net\/join#/);
  const opened = await J.openInvite(sara, a.link, 'sara pass');
  const w = await J.waitingChoices(owner, a.inviteId);
  assert.equal(w.numbers.length, 3); assert.ok(w.numbers.includes(opened.number)); assert.deepEqual((await J.waitingChoices(owner, a.inviteId)).numbers, w.numbers, 'the same three each time');
  assert.deepEqual(await J.letIn(owner, a.inviteId, w.numbers.find(x => x !== opened.number), 'owner pass'), { state: 'closed' });
  assert.equal(logins.length, 0, 'nothing made on the server');
  assert.deepEqual(await J.joinState(sara, a.inviteId, 'sara pass'), { state: 'closed' });

  // Second link: the right number.
  const b = await J.makeInvite(owner, 'Sara', { all: null, projects: { p1: 'write' } });
  const o2 = await J.openInvite(sara, b.link, 'sara pass');
  await J.waitingChoices(owner, b.inviteId);
  const r = await J.letIn(owner, b.inviteId, o2.number, 'owner pass');
  assert.equal(r.state, 'joined'); assert.equal(logins.length, 1); assert.deepEqual(logins[0].projects, { p1: 'write' });
  // A handover swapped in the middle (sealed for her, but without the link secret) is refused.
  const real = svc.invites.get(b.inviteId).handover;
  svc.invites.get(b.inviteId).handover = I.sealFor(I.teamPublic(saraId.publicKey), Buffer.from(JSON.stringify({ v: 1, host: 'evil.example', port: 22, hostKey: 'SHA256:evilevil', login: 'gtevil0001', privateKey: 'x', base: '/', owner: ownerId.fingerprint, mac: '00' })), 'team-handover/' + b.inviteId);
  await assert.rejects(J.joinState(sara, b.inviteId, 'sara pass'), /team_handover_not_from_owner/);
  svc.invites.get(b.inviteId).handover = real;
  const h = await J.joinState(sara, b.inviteId, 'sara pass');
  assert.equal(h.state, 'joined'); assert.equal(h.handover.login, r.login); assert.equal(h.handover.privateKey, 'PRIVATE-' + r.login); assert.equal(h.handover.hostKey, 'SHA256:abcdefgh');
  assert.throws(() => J.linkOf(owner, b.inviteId), /team_invite_unknown/, 'the secret is gone once she is in');

  // Her computer: her package opens only for her and gives only p1; the copy brings p1's rows and nothing private.
  const pkg = await A.readMemberPackage(server, saraId, h.handover.login, ownerId.fingerprint);
  assert.deepEqual(Object.keys(pkg.keys), ['p1']);
  const got = await T.bringProjectCopy(sara.db, server, 'p1', pkg.keys.p1, T.TEAM_MAP, (c) => A.acceptCopy(c, pkg.owner));
  assert.equal(got.applied, 3);
  assert.deepEqual(sara.db.prepare('SELECT id FROM chat_sessions').all().map(x => x.id), ['s1']);
  assert.equal(sara.db.prepare("SELECT COUNT(*) n FROM memories WHERE drawer_kind = 'owner'").get().n, 0);
  assert.equal(await server.get('team/p/p2/copy/copy.lock'), null, 'no copy of a project nobody was given');
});

test('a link opened by someone else shows a different number; bad access is refused before any link', async () => {
  const svc = fakeService(), ownerId = I.teamIdentity(randomBytes(32), 'o'), x = I.teamIdentity(randomBytes(32), 'x');
  svc.setKey('o', ownerId.publicKey); svc.setKey('x', x.publicKey);
  const owner = { db: db('owner-mac-2'), service: svc.as('o') };
  await assert.rejects(J.makeInvite(owner, 'Nobody', { all: null, projects: {} }), /team_access_empty/);
  await assert.rejects(J.makeInvite(owner, 'Bad', { all: null, projects: { '../x': 'write' } }), /team_access_invalid/);
  await assert.rejects(J.makeInvite(owner, 'Bad', { all: 'admin', projects: {} }), /team_access_invalid/);
  const s = I.newInviteSecret();
  const fps = new Set(Array.from({ length: 20 }, () => I.inviteNumber(s, I.teamIdentity(randomBytes(32), 'y').fingerprint)));
  assert.ok(fps.size > 5);
});
