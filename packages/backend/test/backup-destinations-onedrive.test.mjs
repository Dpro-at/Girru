// BACKUP-02 cloud phase: the OneDrive off-site destination (bring-your-own-credentials,
// device-code OAuth, Files.ReadWrite.AppFolder scope only — Girru touches only its own app
// folder). The owner enters a short code at microsoft.com/devicelogin; a refresh token (+ app
// id) is kept in the vault (never in a response), a backup is pushed as AES-256-GCM ciphertext
// only, remote-verify passes, a restore rebuilds it, and the place can be removed. The Microsoft
// token + Graph endpoints are a fake transport — no real network, no real Microsoft. Owner only;
// throwaway data dir + keys.
// Run: node --import tsx --test test/backup-destinations-onedrive.test.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { Readable } from 'node:stream';

const backendDir = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'ap-onedrive-'));
const data = join(dir, '.data');
mkdirSync(join(data, 'encryption'), { recursive: true });
mkdirSync(join(data, 'agents', 'g-lead'), { recursive: true });
process.chdir(dir);
process.env.HOME = dir;
process.env.AGENT_PLAYER_CONFIG_DIR = join(dir, 'cli-config');
process.env.AGENT_PLAYER_DATA_DIR = data;
process.env.DATABASE_PATH = join(data, 'agent-player.db');
process.env.GIRRU_BACKUPS_DIR = join(dir, 'Girru Backups');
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
for (const [id, role] of [['d-owner', 'owner'], ['d-user', 'user']]) {
  db.prepare(`INSERT INTO users (id, email, username, full_name, password_hash, role, status, email_verified) VALUES (?, ?, ?, ?, 'x', ?, 'active', 1)`).run(id, `${id}@example.test`, id, id, role);
}
const marker = 'OFFSITE-SECRET-onedrive-71';
writeFileSync(join(data, 'agents', 'g-lead', 'rules.md'), `be kind\n${marker}\n`);

const { getKeyManager } = await import(join(backendDir, 'src/encryption/key-manager.ts'));
await getKeyManager().initialize(join(data, 'encryption', 'keys.db'));
const { getCredentialVault } = await import(join(backendDir, 'src/encryption/credential-vault.ts'));
await getCredentialVault().initialize();
const Arch = await import(join(backendDir, 'src/services/backup-archive.ts'));
const { openBackupFile } = await import(join(backendDir, 'src/services/backups.ts'));
// QSL-01 Q5: backup files are encrypted; open one from a rebuilt backup folder.
const openedFrom = (folder, rel) => { const out = join(dir, `opened-${randomBytes(4).toString('hex')}`); openBackupFile(folder, 'data', rel, out); return readFileSync(out, 'utf8'); };
const Dest = await import(join(backendDir, 'src/services/backup-destinations.ts'));
const Connect = await import(join(backendDir, 'src/services/cloud-connect.ts'));
const { generateToken } = await import(join(backendDir, 'src/auth/jwt.ts'));
const { buildServer } = await import(join(backendDir, 'src/api/app.ts'));
const app = await buildServer({ logger: false });
await app.ready();
const call = (user, method, url, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${generateToken(user, 1)}` }, ...(payload ? { payload } : {}) });
const ok = async (r, code = 200) => { const x = await r; assert.equal(x.statusCode, code, x.body); return x.json(); };
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
after(async () => { rmSync(dir, { recursive: true, force: true }); });

// The owner's own Azure app (public client, no secret). Client id is a GUID.
const CLIENT_ID = '11111111-2222-3333-4444-555555555555';

// --- a fake Microsoft: device code + token + Graph app folder (a flat path->bytes store) ---
const TOKENS = { access: 'eyJ-fake-access', refresh: 'M.R3_fake-refresh-lasting' };
let refreshCalls = 0, ownerCalls = 0, tokenPolls = 0;
const files = new Map(); // "girru-offsite/<ws>/<name>" (as sent, encoded) -> Buffer
const sessions = new Map(); // upload session id -> path key
let nextSid = 1;
async function collect(body) { if (!body) return Buffer.alloc(0); const c = []; for await (const ch of body) c.push(ch); return Buffer.concat(c); }
const json = (status, obj, headers = {}) => ({ status, headers, body: Readable.from(Buffer.from(JSON.stringify(obj))) });
// The app-folder item path and op from a Graph URL: approot:/<path>:(/content|/createUploadSession|/children)?
const parsePath = (p) => { const m = /\/approot:\/([^:]+):(?:\/(createUploadSession|content|children))?$/.exec(p); return m ? { path: m[1], op: m[2] || '' } : null; };
const fakeGraph = {
  async send(req) {
    const u = new URL(req.url);
    const p = u.pathname;
    const bodyBuf = await collect(req.body);
    // Our fake upload-session host (the uploadUrl is pre-authenticated — no bearer).
    if (u.host === 'upload.onedrive.fake.test') {
      const s = sessions.get(p.slice(1));
      if (!s) return json(404, { error: { message: 'no session' } });
      files.set(s, bodyBuf);
      sessions.delete(p.slice(1));
      return json(201, { id: 'item-' + s, name: s.split('/').pop() });
    }
    // Device-code start.
    if (u.host === 'login.microsoftonline.com' && p.endsWith('/devicecode')) {
      const form = new URLSearchParams(bodyBuf.toString());
      if (!form.get('client_id') || !form.get('scope')) return json(400, { error: 'invalid_request' });
      return json(200, { device_code: 'dev-code-abc', user_code: 'H7QK-29MX', verification_uri: 'https://microsoft.com/devicelogin', interval: 1, expires_in: 900 });
    }
    // Token endpoint: device-code (pending once, then success) and refresh.
    if (u.host === 'login.microsoftonline.com' && p.endsWith('/token')) {
      const form = new URLSearchParams(bodyBuf.toString());
      const grant = form.get('grant_type');
      if (grant === 'urn:ietf:params:oauth:grant-type:device_code') {
        if (form.get('device_code') !== 'dev-code-abc' || form.get('client_id') !== CLIENT_ID) return json(400, { error: 'invalid_grant' });
        tokenPolls++;
        if (tokenPolls < 2) return json(400, { error: 'authorization_pending' });
        return json(200, { access_token: TOKENS.access, refresh_token: TOKENS.refresh, expires_in: 3600, scope: 'Files.ReadWrite.AppFolder' });
      }
      if (grant === 'refresh_token') {
        refreshCalls++;
        if (form.get('refresh_token') !== TOKENS.refresh || form.get('client_id') !== CLIENT_ID) return json(401, { error: 'invalid_grant' });
        return json(200, { access_token: TOKENS.access, expires_in: 3600 });
      }
      return json(400, { error: 'unsupported_grant_type' });
    }
    // Everything on Graph needs the live access token.
    if (req.headers.authorization !== `Bearer ${TOKENS.access}`) return json(401, { error: { message: 'invalid access token' } });
    // /me/drive?$select=owner — the "connected as" line.
    if (p === '/v1.0/me/drive') { ownerCalls++; return json(200, { owner: { user: { email: 'owner@onedrive.test' } } }); }
    const it = parsePath(p);
    if (!it) return json(404, { error: { message: 'unknown endpoint ' + p } });
    if (it.op === 'createUploadSession' && req.method === 'POST') {
      const sid = 's' + (nextSid++);
      sessions.set(sid, it.path);
      return json(200, { uploadUrl: `https://upload.onedrive.fake.test/${sid}` });
    }
    if (it.op === 'content' && req.method === 'GET') {
      const b = files.get(it.path);
      if (!b) return json(404, { error: { message: 'not found' } });
      return { status: 200, headers: {}, body: Readable.from(b) };
    }
    if (it.op === 'children' && req.method === 'GET') {
      const prefix = it.path + '/';
      const value = [...files.keys()].filter((k) => k.startsWith(prefix) && !k.slice(prefix.length).includes('/')).map((k) => ({ name: decodeURIComponent(k.slice(prefix.length)) }));
      return json(200, { value });
    }
    if (it.op === '' && req.method === 'DELETE') {
      if (!files.has(it.path)) return json(404, { error: { message: 'not found' } });
      files.delete(it.path);
      return { status: 204, headers: {}, body: Readable.from(Buffer.alloc(0)) };
    }
    return json(404, { error: { message: 'unknown op ' + it.op + ' ' + req.method } });
  },
};

Dest.__setRemoteTransports({ http: fakeGraph });
Connect.__setCloudConnectDeps({ transport: fakeGraph });

async function connectOneDrive() {
  const { flowId } = await ok(call('d-owner', 'POST', '/api/backups/cloud/connect', { provider: 'onedrive', appKey: CLIENT_ID }));
  assert.match(flowId, /^[0-9a-f]{32}$/);
  let sawCode = false;
  for (let i = 0; i < 160; i++) {
    const r = await ok(call('d-owner', 'GET', `/api/backups/cloud/connect/${flowId}`));
    if (r.status === 'waiting' && r.userCode) { sawCode = true; assert.equal(r.userCode, 'H7QK-29MX'); assert.match(r.verificationUri, /devicelogin/); }
    if (r.status === 'connected') return { ...r, sawCode };
    if (r.status === 'error') throw new Error('connect reported error: ' + r.error);
    await delay(50);
  }
  throw new Error('connect did not finish in time');
}

// One real backup to send.
const backup = (await ok(call('d-owner', 'POST', '/api/backups', {}))).backup;
assert.equal(backup.checked, true);

test('Connect (device code) shows the user code, then stores only a vault reference + email — never a token', async () => {
  const before = (await getCredentialVault().query({ service: 'backup-destination' })).length;
  const p = await connectOneDrive();
  assert.ok(p.sawCode, 'the device user code was shown while waiting');
  assert.match(p.connectionId, /^cred_[0-9a-f-]{36}$/, 'an opaque vault reference comes back');
  assert.equal(p.account, 'owner@onedrive.test');
  assert.ok(!JSON.stringify(p).includes(TOKENS.refresh) && !JSON.stringify(p).includes(TOKENS.access), 'no token in the connect response');
  const after = (await getCredentialVault().query({ service: 'backup-destination' })).length;
  assert.equal(after, before + 1, 'the sign-in is stored in the vault');
  // A non-owner cannot connect at all.
  assert.equal((await call('d-user', 'POST', '/api/backups/cloud/connect', { provider: 'onedrive', appKey: CLIENT_ID })).statusCode, 403);
});

test('Add, push, ciphertext-only on OneDrive, remote-verify, restore', async () => {
  const { connectionId, account } = await connectOneDrive();
  const added = (await ok(call('d-owner', 'POST', '/api/backups/destinations', { type: 'onedrive', label: 'My OneDrive', connectionId, account }))).destination;
  assert.equal(added.type, 'onedrive');
  assert.equal(added.config.account, 'owner@onedrive.test');
  assert.ok(!('connectionId' in added.config), 'the connection reference is not echoed into config');
  assert.ok(!JSON.stringify(added).includes(TOKENS.refresh), 'no token in the add response');

  const pushed = (await ok(call('d-owner', 'POST', `/api/backups/destinations/${added.id}/push`))).destination;
  assert.ok(pushed.status.lastOkAt && pushed.status.lastVerifiedAt, 'push + remote verify ran');
  assert.equal(pushed.status.lastError, null);
  assert.equal(pushed.status.backups, 1);

  // The files OneDrive holds are under girru-offsite/<workspace>, a blob + sidecar, ciphertext only.
  const blobKey = [...files.keys()].find((k) => k.endsWith('.gbk'));
  const sidecarKey = [...files.keys()].find((k) => k.endsWith('.gbk.meta.json'));
  assert.ok(blobKey && sidecarKey, 'blob + sidecar landed in the OneDrive app folder');
  assert.ok(blobKey.startsWith('girru-offsite/'), 'nested under the girru-offsite path it created');
  const blob = files.get(blobKey);
  assert.ok(!blob.includes(Buffer.from(marker)), 'no plaintext memory on OneDrive');
  assert.ok(!blob.includes(Buffer.from('SQLite format 3')), 'no readable database header on OneDrive');

  // Restore from exactly the bytes OneDrive holds.
  const blobFile = join(dir, 'od.gbk'); writeFileSync(blobFile, blob); writeFileSync(`${blobFile}.meta.json`, files.get(sidecarKey));
  const meta = Arch.readArchiveMeta(`${blobFile}.meta.json`);
  const restored = join(dir, 'from-onedrive');
  await Arch.decryptBackupArchive(blobFile, meta, restored, getKeyManager(), meta.id);
  assert.equal(openedFrom(restored, join('agents', 'g-lead', 'rules.md')), `be kind\n${marker}\n`);
  assert.ok(refreshCalls >= 1 && ownerCalls >= 1, 'the access token was refreshed on demand and the account was read');
});

test('GET /destinations shows the account but no token or connection reference', async () => {
  const list = (await ok(call('d-owner', 'GET', '/api/backups/destinations'))).destinations;
  const od = list.find((d) => d.type === 'onedrive');
  assert.ok(od, 'the OneDrive place is listed');
  assert.equal(od.config.account, 'owner@onedrive.test');
  const whole = JSON.stringify(list);
  assert.ok(!whole.includes(TOKENS.refresh) && !whole.includes(TOKENS.access), 'no token ever comes back');
});

test('Removing the OneDrive place forgets its sign-in from the vault', async () => {
  const list = (await ok(call('d-owner', 'GET', '/api/backups/destinations'))).destinations;
  const od = list.find((d) => d.type === 'onedrive');
  const before = (await getCredentialVault().query({ service: 'backup-destination' })).length;
  await ok(call('d-owner', 'DELETE', `/api/backups/destinations/${od.id}`));
  const after = (await getCredentialVault().query({ service: 'backup-destination' })).length;
  assert.equal(after, before - 1, 'the place’s sign-in is gone from the vault');
});

test('Cancel ends a waiting connect, and a bad client id is refused', async () => {
  // A non-GUID client id is refused before any device code is requested.
  assert.equal((await call('d-owner', 'POST', '/api/backups/cloud/connect', { provider: 'onedrive', appKey: 'not-a-guid' })).statusCode, 400);
  // Start a real device flow, then cancel it while waiting (the fake keeps returning pending until the code is entered).
  const { flowId } = await ok(call('d-owner', 'POST', '/api/backups/cloud/connect', { provider: 'onedrive', appKey: CLIENT_ID }));
  assert.equal((await ok(call('d-owner', 'POST', `/api/backups/cloud/connect/${flowId}/cancel`))).cancelled, true);
  assert.equal((await call('d-owner', 'GET', `/api/backups/cloud/connect/${flowId}`)).statusCode, 404, 'the flow is gone after cancel');
});
