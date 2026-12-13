// SYNC-BACKUP-01 (boards SB1–SB3): one backup place syncs the whole workspace
// between the owner's computers. Throwaway data dir + keys; the place is a local
// folder, and "another computer" is a backup sealed with the same key whose
// sidecar names another computer. No network.
// Run: node --import tsx --test test/backup-sync.test.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const backendDir = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'ap-sync-'));
const data = join(dir, '.data');
const outside = join(dir, 'Girru Backups');
const placeA = join(dir, 'place-a');
const placeB = join(dir, 'place-b');
for (const p of [join(data, 'encryption'), join(data, 'agents', 'g-lead'), placeA, placeB]) mkdirSync(p, { recursive: true });
process.chdir(dir);
process.env.HOME = dir;
process.env.AGENT_PLAYER_CONFIG_DIR = join(dir, 'cli-config');
process.env.AGENT_PLAYER_DATA_DIR = data;
process.env.DATABASE_PATH = join(data, 'agent-player.db');
process.env.GIRRU_BACKUPS_DIR = outside;
process.env.JWT_SECRET = randomBytes(64).toString('hex');
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex');
process.env.BACKUP_ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only (QSL-01 Q5)
process.env.MASTER_ENCRYPTION_KEY = randomBytes(32).toString('base64');
process.env.NODE_ENV = 'test';
globalThis.fetch = async (url) => { throw new Error(`unexpected network call in test: ${url}`); };
const quiet = () => {}; console.log = quiet; console.info = quiet; console.warn = quiet;

const { getDatabase } = await import(join(backendDir, 'src/db/database.ts'));
const db = getDatabase();
await db.initialize();
for (const [id, role] of [['s-owner', 'owner'], ['s-user', 'user']]) {
  db.prepare(`INSERT INTO users (id, email, username, full_name, password_hash, role, status, email_verified) VALUES (?, ?, ?, ?, 'x', ?, 'active', 1)`).run(id, `${id}@example.test`, id, id, role);
}
writeFileSync(join(data, 'agents', 'g-lead', 'rules.md'), 'be kind\n');
const { getKeyManager } = await import(join(backendDir, 'src/encryption/key-manager.ts'));
await getKeyManager().initialize(join(data, 'encryption', 'keys.db'));
const B = await import(join(backendDir, 'src/services/backups.ts'));
const Arch = await import(join(backendDir, 'src/services/backup-archive.ts'));
const Dest = await import(join(backendDir, 'src/services/backup-destinations.ts'));
const Sync = await import(join(backendDir, 'src/services/backup-sync.ts'));
const { generateToken } = await import(join(backendDir, 'src/auth/jwt.ts'));
const { buildServer } = await import(join(backendDir, 'src/api/app.ts'));
const app = await buildServer({ logger: false });
await app.ready();
const call = (user, method, url, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${generateToken(user, 1)}` }, ...(payload ? { payload } : {}) });
const ok = async (r, code = 200) => { const x = await r; assert.equal(x.statusCode, code, x.body); return x.json(); };
after(async () => { Sync.stopBackupSync(); await app.close().catch(() => {}); rmSync(dir, { recursive: true, force: true }); });

const syncDir = join(placeA, 'girru-offsite', Dest.SYNC_DIR);
const blobs = () => (existsSync(syncDir) ? readdirSync(syncDir).filter((n) => n.endsWith('.gbk')).sort() : []);
let a; let b;

test('only one place syncs; turning it on for one turns it off on the other, with the previous for Undo', async () => {
  a = (await ok(call('s-owner', 'POST', '/api/backups/destinations', { type: 'folder', folder: placeA, label: 'Place A' }))).destination;
  b = (await ok(call('s-owner', 'POST', '/api/backups/destinations', { type: 'folder', folder: placeB, label: 'Place B' }))).destination;
  assert.equal((await ok(call('s-owner', 'GET', '/api/backups/sync'))).place, null);
  assert.deepEqual(await ok(call('s-owner', 'PUT', `/api/backups/destinations/${a.id}/sync`, { on: true })), { syncId: a.id, previous: null });
  assert.ok(existsSync(syncDir), 'the shared sync folder is made on the place');
  assert.deepEqual(await ok(call('s-owner', 'PUT', `/api/backups/destinations/${b.id}/sync`, { on: true })), { syncId: b.id, previous: a.id });
  // Off on a place that does not sync changes nothing.
  assert.deepEqual(await ok(call('s-owner', 'PUT', `/api/backups/destinations/${a.id}/sync`, { on: false })), { syncId: b.id, previous: b.id });
  await ok(call('s-owner', 'PUT', `/api/backups/destinations/${a.id}/sync`, { on: true }));
  const list = (await ok(call('s-owner', 'GET', '/api/backups/destinations'))).destinations;
  assert.deepEqual(list.map((d) => [d.label, !!d.sync]), [['Place A', true], ['Place B', false]]);
  assert.equal((await ok(call('s-owner', 'GET', '/api/backups/sync'))).place.label, 'Place A');
  await ok(call('s-owner', 'PUT', `/api/backups/destinations/${a.id}/sync`, { on: 'yes' }), 400);
});

test('owner only', async () => {
  await ok(call('s-user', 'GET', '/api/backups/sync'), 403);
  await ok(call('s-user', 'POST', '/api/backups/sync', {}), 403);
  await ok(call('s-user', 'PUT', `/api/backups/destinations/${a.id}/sync`, { on: false }), 403);
});

test('Sync now sends this computer\'s data with its name, then nothing until something changes', async () => {
  const r = await ok(call('s-owner', 'POST', '/api/backups/sync', {}));
  assert.equal(r.result, 'sent');
  assert.deepEqual(blobs(), [`${r.backupId}.gbk`]);
  const meta = JSON.parse(readFileSync(join(syncDir, `${r.backupId}.gbk.meta.json`), 'utf8'));
  assert.equal(meta.origin.instance, Dest.thisOrigin().instance);
  assert.ok(!readFileSync(join(syncDir, `${r.backupId}.gbk`)).includes('be kind'), 'the place holds ciphertext only');
  assert.equal((await ok(call('s-owner', 'POST', '/api/backups/sync', {}))).result, 'up-to-date');
  const s = await ok(call('s-owner', 'GET', '/api/backups/sync'));
  assert.equal(s.lastDirection, 'sent'); assert.equal(s.changed, false); assert.equal(s.error, null);
  // The hourly timer does not send again within the hour, even after a change.
  writeFileSync(join(data, 'agents', 'g-lead', 'rules.md'), 'be kind, always\n');
  let told = 0; Sync.setSyncSignal(async () => { told++; return 1; });
  assert.equal((await Sync.syncNow('auto')).result, 'up-to-date');
  assert.equal(told, 0, 'the timer does not tell the other computers');
  assert.equal((await Sync.syncNow('button')).result, 'sent');
  assert.equal(told, 1, 'Sync now tells the other computers that are on');
  assert.equal((await Sync.syncNow('button')).result, 'up-to-date');
  assert.equal(told, 1, 'nothing synced, nobody told');
  Sync.setSyncSignal(null);
  // Girru's own bookkeeping files are not a change.
  writeFileSync(join(data, 'backup-destinations-state.json'), '{}\n');
  assert.equal((await ok(call('s-owner', 'GET', '/api/backups/sync'))).changed, false);
});

/** Put a backup on the sync place as if Mac Studio had sent it (same owner key), and not keep it here. */
async function fromMacStudio(marker) {
  writeFileSync(join(data, 'agents', 'g-lead', 'notes.md'), marker);
  const made = await B.backUpNow('manual', new Date(Date.now() + 120_000 + Math.floor(Math.random() * 60_000)));
  const { dir: src } = B.getBackup(made.id);
  const blob = join(syncDir, `${made.id}.gbk`);
  await Arch.encryptBackupArchive(made.id, src, blob);
  const meta = JSON.parse(readFileSync(`${blob}.meta.json`, 'utf8'));
  writeFileSync(`${blob}.meta.json`, JSON.stringify({ ...meta, origin: { computer: 'Mac Studio', instance: 'abcdef12' } }));
  B.deleteBackup(made.id);
  rmSync(join(data, 'agents', 'g-lead', 'notes.md'));
  return made.id;
}

test('newer data from another computer: nothing changed here, so Sync now brings it and restarts into it', async () => {
  await Sync.syncNow('button'); // settle the change above
  const id = await fromMacStudio('from mac studio 1\n');
  // On close and on the timer it is only noted, never a restart under the owner.
  assert.equal((await Sync.syncNow('quit')).result, 'up-to-date');
  // A signal from another computer only notes it too: no restart under whoever works here.
  assert.equal((await Sync.syncNow('signal')).result, 'up-to-date');
  assert.equal((await ok(call('s-owner', 'GET', '/api/backups/sync'))).newer.origin.computer, 'Mac Studio');
  const r = await ok(call('s-owner', 'POST', '/api/backups/sync', {}));
  assert.equal(r.result, 'brought'); assert.equal(r.backupId, id); assert.equal(r.from.computer, 'Mac Studio');
  assert.ok(r.undoId, 'this computer is backed up first');
  assert.equal(B.getBackup(id).checked, true, 'the brought backup is checked and signed here');
  const restored = await B.applyPendingRestore();
  assert.equal(restored.ok, true, restored.error);
  assert.equal(readFileSync(join(data, 'agents', 'g-lead', 'notes.md'), 'utf8'), 'from mac studio 1\n');
  const s = await ok(call('s-owner', 'GET', '/api/backups/sync'));
  assert.equal(s.lastDirection, 'brought'); assert.equal(s.lastSyncFrom.computer, 'Mac Studio'); assert.equal(s.changed, false); assert.equal(s.newer, null);
  assert.equal((await Sync.syncNow('button')).result, 'up-to-date');
});

test('both changed: the owner chooses; keep here sends, keep there brings; nothing is lost', async () => {
  await fromMacStudio('from mac studio 2\n');
  writeFileSync(join(data, 'agents', 'g-lead', 'here.md'), 'changed here\n');
  const q = await ok(call('s-owner', 'POST', '/api/backups/sync', {}));
  assert.equal(q.result, 'both-changed'); assert.equal(q.there.origin.computer, 'Mac Studio');
  assert.equal((await ok(call('s-owner', 'GET', '/api/backups/sync'))).newer.bothChanged, true);
  await ok(call('s-owner', 'POST', '/api/backups/sync', { keep: 'both' }), 400);
  const kept = blobs().length;
  const here = await ok(call('s-owner', 'POST', '/api/backups/sync', { keep: 'here' }));
  assert.equal(here.result, 'sent');
  assert.equal(blobs().length, kept + 1, 'the other computer\'s backup stays on the place');

  const id = await fromMacStudio('from mac studio 3\n');
  writeFileSync(join(data, 'agents', 'g-lead', 'here.md'), 'changed here again\n');
  const there = await ok(call('s-owner', 'POST', '/api/backups/sync', { keep: 'there' }));
  assert.equal(there.result, 'brought'); assert.equal(there.backupId, id);
  assert.ok(B.getBackup(there.undoId).checked, 'this computer\'s data is kept as a backup');
  assert.equal((await B.applyPendingRestore()).ok, true);
  assert.equal(readFileSync(join(data, 'agents', 'g-lead', 'here.md'), 'utf8'), 'changed here\n', 'Mac Studio\'s version, not the one made here');
});

test('the sync folder keeps the newest ten from every computer; sync state is never in a backup', async () => {
  for (let i = 0; i < 11; i++) { writeFileSync(join(data, 'agents', 'g-lead', 'n.md'), String(i)); await Sync.syncNow('button'); }
  assert.equal(blobs().length, Dest.SYNC_KEEP);
  const last = B.backupStatus().backups[0];
  const m = JSON.parse(readFileSync(join(B.getBackup(last.id).dir, 'manifest.json'), 'utf8'));
  assert.ok(!m.entries.some((e) => e.path === B.SYNC_STATE_FILE), 'each computer keeps its own sync state');
  assert.ok(existsSync(join(data, B.SYNC_STATE_FILE)));
});

test('an old backup dressed up as the newest (its label edited on the place) is never brought back', async () => {
  const oldest = blobs()[0].replace(/\.gbk$/, '');
  const metaFile = join(syncDir, `${oldest}.gbk.meta.json`), was = readFileSync(metaFile, 'utf8');
  writeFileSync(metaFile, JSON.stringify({ ...JSON.parse(was), createdAt: '2099-01-01T00:00:00.000Z', origin: { computer: 'Mac Studio', instance: 'abcdef12' } }));
  try {
    await assert.rejects(Sync.syncNow('button'), (e) => e.code === 'not_newer');
    assert.equal(existsSync(join(data, 'restore-pending.json')), false, 'nothing is put in place');
    assert.equal((await ok(call('s-owner', 'GET', '/api/backups/sync'))).newer, null);
  } finally { writeFileSync(metaFile, was); }
});

test('a backup that was not sealed with this owner\'s key is refused and leaves nothing', async () => {
  const id = await fromMacStudio('foreign\n');
  const metaFile = join(syncDir, `${id}.gbk.meta.json`);
  const meta = JSON.parse(readFileSync(metaFile, 'utf8'));
  writeFileSync(metaFile, JSON.stringify({ ...meta, authTag: randomBytes(16).toString('base64') }));
  await assert.rejects(Sync.syncNow('button', 'there'), (e) => e.code === 'cannot_open');
  assert.throws(() => B.getBackup(id));
  assert.ok((await ok(call('s-owner', 'GET', '/api/backups/sync'))).error, 'the footer can show the yellow dot');
});

const activeFile = join(syncDir, Dest.ACTIVE_FILE);
const readMarker = () => JSON.parse(readFileSync(activeFile, 'utf8'));
const macStudioWorks = (at = new Date().toISOString(), released = false) => writeFileSync(activeFile, JSON.stringify({ computer: 'Mac Studio', instance: 'abcdef12', at, lastSyncAt: '2026-12-04T14:05:00.000Z', released }));

test('SB3a: this computer marks itself as the one working; on close it steps back', async () => {
  // Earlier tests left Mac Studio backups on the place; this part starts from this computer's own sync.
  for (const n of blobs()) { const meta = JSON.parse(readFileSync(join(syncDir, `${n}.meta.json`), 'utf8')); if (meta.origin?.instance === 'abcdef12') { rmSync(join(syncDir, n)); rmSync(join(syncDir, `${n}.meta.json`)); } }
  writeFileSync(join(data, 'agents', 'g-lead', 'n.md'), 'sb3a');
  assert.equal((await Sync.syncNow('button')).result, 'sent');
  const m = readMarker();
  assert.equal(m.instance, Dest.thisOrigin().instance); assert.equal(m.released, false);
  assert.ok(!blobs().includes(Dest.ACTIVE_FILE), 'the marker is never taken for a backup');
  await Sync.syncOnQuit(5000);
  assert.equal(readMarker().released, true, 'closing Girru lets another computer work');
});

test('SB3a: while Mac Studio works, this computer asks and does not sync; Not now keeps it on its own', async () => {
  macStudioWorks();
  writeFileSync(join(data, 'agents', 'g-lead', 'n.md'), 'sb3a changed');
  const r = await ok(call('s-owner', 'POST', '/api/backups/sync', {}));
  assert.equal(r.result, 'other-active'); assert.equal(r.computer, 'Mac Studio'); assert.equal(r.stale, false);
  const before = blobs().length;
  assert.equal((await Sync.syncNow('quit')).result, 'other-active');
  assert.equal((await Sync.syncNow('auto')).result, 'other-active');
  assert.equal(blobs().length, before, 'nothing was sent over the other computer’s work');
  assert.equal(readMarker().instance, 'abcdef12', 'the other computer’s marker is left alone');
  const s = await ok(call('s-owner', 'GET', '/api/backups/sync'));
  assert.equal(s.otherActive.computer, 'Mac Studio'); assert.equal(s.standby, false);
  assert.deepEqual(await ok(call('s-owner', 'POST', '/api/backups/sync', { standby: true })), { standby: true });
  macStudioWorks(undefined, true); // Mac Studio closed
  assert.equal((await Sync.syncNow('auto')).result, 'standby', 'Not now holds until work moves here');
  macStudioWorks(new Date(Date.now() - 2 * 3_600_000).toISOString());
  Sync.startBackupSync(); Sync.stopBackupSync(); // opening Girru again asks again
  const again = await Sync.syncNow('button');
  assert.equal(again.result, 'other-active'); assert.equal(again.stale, true, 'not seen for hours: likely off');
});

test('SB3a: Move work here asks the other computer to step back, then this one works', async () => {
  macStudioWorks();
  let asked = 0;
  Sync.setReleaseSignal(async () => { asked++; setTimeout(() => macStudioWorks(undefined, true), 50); return 1; });
  Sync.__setMoveWait(3000, 100);
  const r = await ok(call('s-owner', 'POST', '/api/backups/sync', { move: true }));
  assert.equal(asked, 1);
  assert.ok(['sent', 'up-to-date'].includes(r.result), JSON.stringify(r));
  assert.equal(readMarker().instance, Dest.thisOrigin().instance); assert.equal(readMarker().released, false);
  const s = await ok(call('s-owner', 'GET', '/api/backups/sync'));
  assert.equal(s.otherActive, null); assert.equal(s.standby, false);
  Sync.setReleaseSignal(null);
});

test('SB3a: the other computer does not answer: the owner may use the last sync and work here', async () => {
  macStudioWorks();
  Sync.__setMoveWait(300, 100);
  const r = await ok(call('s-owner', 'POST', '/api/backups/sync', { move: true }));
  assert.deepEqual(r, { result: 'other-unreachable', computer: 'Mac Studio', lastSyncAt: '2026-12-04T14:05:00.000Z' });
  assert.equal(readMarker().instance, 'abcdef12');
  const f = await ok(call('s-owner', 'POST', '/api/backups/sync', { move: true, force: true }));
  assert.ok(['sent', 'up-to-date'].includes(f.result), JSON.stringify(f));
  assert.equal(readMarker().instance, Dest.thisOrigin().instance);
  for (const bad of [{ move: true, keep: 'here' }, { standby: false }, { force: true }, { move: 'yes' }, { standby: true, move: true }]) await ok(call('s-owner', 'POST', '/api/backups/sync', bad), 400);
});

test('SB3a: asked to step back, this computer sends what changed, then marks itself released', async () => {
  writeFileSync(join(data, 'agents', 'g-lead', 'n.md'), 'before stepping back');
  const before = blobs().length;
  assert.equal((await Sync.syncNow('release')).result, 'sent');
  assert.ok(blobs().length >= Math.min(before + 1, Dest.SYNC_KEEP));
  assert.equal(readMarker().released, true);
  assert.equal((await Sync.syncNow('release')).result, 'up-to-date', 'already stepped back: nothing more');
});

test('sync off: status says off and Sync now does nothing', async () => {
  await ok(call('s-owner', 'PUT', `/api/backups/destinations/${a.id}/sync`, { on: false }));
  assert.equal((await ok(call('s-owner', 'POST', '/api/backups/sync', {}))).result, 'off');
  const s = await ok(call('s-owner', 'GET', '/api/backups/sync'));
  assert.equal(s.place, null); assert.equal(s.error, null);
});
