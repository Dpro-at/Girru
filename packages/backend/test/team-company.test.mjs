// TEAM-ACCESS-01: the owner's company as its own workspace on a member's computer: starter file, pull, write back, forget.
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
const W = await import('../src/team/member.ts');
const S = await import('../src/services/online/seal.ts');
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



test('a member opens the company from the starter file, gets its projects, writes back only where allowed, and forgets when removed', async () => {
  const svc = fakeService(), server = F.localFolder(mkdtempSync(join(dir, 'srv-')));
  const work = randomBytes(32), ownerId = I.teamIdentity(randomBytes(32), 'owner'), saraId = I.teamIdentity(randomBytes(32), 'sara');
  svc.setKey('owner', ownerId.publicKey); svc.setKey('sara', saraId.publicKey);
  const ownerDb = db('owner-mac-1');
  ownerDb.exec(`INSERT INTO chat_projects VALUES ('p1','Shop'),('p2','Blog'),('p3','Private'); INSERT INTO chat_sessions VALUES ('s1','p1','shop'),('s2','p2','blog'),('s3','p3','mine')`);
  C.markSent(ownerDb, C.collectBatch(ownerDb).last);
  const parts = { db: ownerDb, computer: 'owner-mac-1', service: svc.as('owner'), identity: async () => ownerId, workKey: async () => work, folder: async () => server,
    server: async () => ({ host: 'srv.example', port: 22, hostKey: 'SHA256:abcdefgh' }), sshKeys: async (c) => ({ publicKey: 'ssh-ed25519 AAAA ' + c, privateKey: 'K' + c }),
    setLogin: async () => {}, removeLogin: async () => {}, ownerName: 'Mohamed' };
  // Let in, on Sara's own workspace; it makes the starter file.
  const own = { db: db('sara-own'), service: svc.as('sara'), identity: async () => saraId };
  const inv = await J.makeInvite(parts, 'Sara', { all: null, projects: { p1: 'write', p2: 'read' } });
  const o = await J.openInvite(own, inv.link, 'pw'); await J.waitingChoices(parts, inv.inviteId);
  await J.letIn(parts, inv.inviteId, o.number, 'pw');
  const h = (await J.joinState(own, inv.inviteId, 'pw')).handover;
  const seed = W.checkSeed(JSON.parse(JSON.stringify(W.makeSeed(saraId, 'sara', inv.inviteId, o.ownerId, h))));
  assert.ok(!JSON.stringify(seed).includes(h.privateKey), 'the sign-in is sealed in the file');
  assert.throws(() => W.openSeed(I.teamIdentity(randomBytes(32), 'eve'), 'sara', seed), /team_company_other_account/);
  // A file sealed for Sara's public key by someone else (pointing at their own server) is refused: it is not signed by her.
  const forged = { ...seed, ownerFingerprint: 'f'.repeat(64), sealed: I.sealFor(I.teamPublic(saraId.publicKey, saraId.fingerprint), Buffer.from(JSON.stringify({ ...h, host: 'evil.example', owner: 'f'.repeat(64) })), 'team-company/' + inv.inviteId) };
  assert.throws(() => W.openSeed(saraId, 'sara', forged), /team_company_not_yours/);
  assert.equal(seed.ownerName, 'Mohamed', "the menu shows Mohamed's company");
  assert.throws(() => W.openSeed(saraId, 'sara', { ...seed, ownerName: 'Eve' }), /team_company_not_yours/);
  const opened = W.openSeed(saraId, 'sara', seed);
  assert.equal(opened.login, h.login);

  // The company workspace: its own database.
  const co = db('sara-company'); let removed = false;
  const cp = { db: co, folder: async () => server, me: saraId, login: opened.login, ownerFingerprint: opened.owner, computer: 'csara0001', removed: async () => removed };
  const r1 = await W.companyRound(cp);
  assert.deepEqual(r1.brought.sort(), ['p1', 'p2']);
  assert.deepEqual(co.prepare('SELECT id FROM chat_sessions ORDER BY id').all().map(x => x.id), ['s1', 's2'], 'never the project she was not given');

  // The owner writes in p1; Sara's next round brings it.
  ownerDb.prepare("UPDATE chat_sessions SET title = 'shop 2' WHERE id = 's1'").run();
  const keys = await T.loadProjectKeys(server, work);
  const ob = C.collectBatch(ownerDb);
  await T.sendTeamParts(ownerDb, server, ob, T.TEAM_MAP, p => (p === 'p1' || p === 'p2') && keys.projects[p] ? T.currentKey(keys, p) : null, part => A.signPart(ownerId, part));
  C.markSent(ownerDb, ob.last);
  await W.companyRound(cp);
  assert.equal(co.prepare("SELECT title FROM chat_sessions WHERE id = 's1'").get().title, 'shop 2');

  // Sara writes in p1 (Read and write) and in p2 (Read): only p1 reaches the owner.
  C.markSent(co, C.collectBatch(co)?.last ?? 0);
  co.prepare("UPDATE chat_sessions SET title = 'from sara' WHERE id = 's1'").run();
  co.prepare("UPDATE chat_sessions SET title = 'not allowed' WHERE id = 's2'").run();
  const r3 = await W.companyRound(cp);
  assert.equal(r3.sent, 1);
  const list = S.open(work, J.ACCESS_FILE, await server.get(J.ACCESS_FILE));
  for (const p of ['p1', 'p2']) await T.receiveTeamProject(ownerDb, server, p, keys.projects[p].keys.map(k => Buffer.from(k, 'base64url')), 'owner-mac-1', T.TEAM_MAP,
    (part, w) => part.by !== ownerId.fingerprint && A.acceptPart(part, list, ownerId, w));
  assert.equal(ownerDb.prepare("SELECT title FROM chat_sessions WHERE id = 's1'").get().title, 'from sara');
  assert.equal(ownerDb.prepare("SELECT title FROM chat_sessions WHERE id = 's2'").get().title, 'blog');

  // p2 taken away: forgotten at the next round. Then removed: everything goes.
  await M.changeAccess(parts, saraId.fingerprint, { all: null, projects: { p1: 'write' } }, 'pw');
  assert.deepEqual((await W.companyRound(cp)).forgot, ['p2']);
  assert.deepEqual(co.prepare('SELECT id FROM chat_sessions').all().map(x => x.id), ['s1']);
  await M.removeMember(parts, saraId.fingerprint, inv.inviteId, 'pw'); removed = true;
  const gone = await W.companyRound(cp);
  assert.equal(gone.removed, true); assert.equal(co.prepare('SELECT COUNT(*) n FROM chat_sessions').get().n, 0);
});
