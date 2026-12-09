// BACKUP-02 cloud phase: the Google Drive off-site destination (bring-your-own-credentials,
// secret-less PKCE OAuth, drive.file scope only). The owner connects their own Google app in
// the browser; a refresh token (+ app id + non-confidential app secret) is kept in the vault
// (never in a response), a backup is pushed as AES-256-GCM ciphertext only, remote-verify
// passes, a restore rebuilds it, and the place can be removed. The Google token + Drive REST
// endpoints are a fake transport and the "browser" is a seam that drives our own loopback
// server — no real network, no real Google. Owner only; throwaway data dir + keys.
// Run: node --import tsx --test test/backup-destinations-gdrive.test.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { Readable } from 'node:stream';

const backendDir = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'ap-gdrive-'));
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
const marker = 'OFFSITE-SECRET-gdrive-55';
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

// The owner's own Google "Desktop app" client (public id + non-confidential secret).
const CLIENT_ID = '1234567890-abcdefghijklmnop.apps.googleusercontent.com';
const CLIENT_SECRET = 'GOCSPX-test-secret-9z';

// --- a fake Google Drive: token + about + files (a tiny in-memory file tree) -----
const TOKENS = { access: 'ya29.fake-access', refresh: '1//fake-refresh-lasting' };
let refreshCalls = 0, aboutCalls = 0;
const nodes = new Map(); // id -> { id, name, mimeType, parent, content }
let nextId = 1; const mkId = () => `id-${nextId++}`;
const sessions = new Map(); // upload session id -> { id? , name, parent }
const FOLDER = 'application/vnd.google-apps.folder';
async function collect(body) { if (!body) return Buffer.alloc(0); const c = []; for await (const ch of body) c.push(ch); return Buffer.concat(c); }
const json = (status, obj, headers = {}) => ({ status, headers, body: Readable.from(Buffer.from(JSON.stringify(obj))) });
// Parse the pieces of our own q strings: name='X', 'PARENT' in parents, mimeType(=/!=)'M'.
function parseQ(q) {
  const name = /name='((?:[^'\\]|\\.)*)'/.exec(q);
  const parent = /'([^']+)' in parents/.exec(q);
  const isFolder = /mimeType='application\/vnd\.google-apps\.folder'/.test(q);
  const notFolder = /mimeType!='application\/vnd\.google-apps\.folder'/.test(q);
  return { name: name ? name[1].replace(/\\(.)/g, '$1') : null, parent: parent ? parent[1] : null, isFolder, notFolder };
}
const fakeDrive = {
  async send(req) {
    const u = new URL(req.url);
    const p = u.pathname;
    const bodyBuf = await collect(req.body);
    // Our fake resumable session host.
    if (u.host === 'upload.fake.test') {
      const sid = p.slice(1);
      const s = sessions.get(sid);
      if (!s) return json(404, { error: { message: 'no session' } });
      let id = s.id;
      if (!id) { id = mkId(); nodes.set(id, { id, name: s.name, mimeType: 'application/octet-stream', parent: s.parent, content: bodyBuf }); }
      else { const n = nodes.get(id); if (n) n.content = bodyBuf; }
      sessions.delete(sid);
      return json(200, { id, name: s.name });
    }
    // OAuth token endpoint.
    if (u.host === 'oauth2.googleapis.com' && p === '/token') {
      const form = new URLSearchParams(bodyBuf.toString());
      if (form.get('grant_type') === 'authorization_code') {
        if (!form.get('code') || !form.get('code_verifier') || !form.get('client_id') || !form.get('client_secret')) return json(400, { error: 'invalid_grant' });
        return json(200, { access_token: TOKENS.access, refresh_token: TOKENS.refresh, expires_in: 3600, scope: 'https://www.googleapis.com/auth/drive.file' });
      }
      if (form.get('grant_type') === 'refresh_token') {
        refreshCalls++;
        if (form.get('refresh_token') !== TOKENS.refresh || !form.get('client_secret')) return json(401, { error: 'invalid_grant' });
        return json(200, { access_token: TOKENS.access, expires_in: 3600 });
      }
      return json(400, { error: 'unsupported_grant_type' });
    }
    // Everything else needs the live access token.
    if (req.headers.authorization !== `Bearer ${TOKENS.access}`) return json(401, { error: { message: 'invalid access token' } });
    // about.get — the "connected as" email (drive.file allows this).
    if (p === '/drive/v3/about') { aboutCalls++; return json(200, { user: { emailAddress: 'owner@gmail.test' } }); }
    // files.list (search by our q), files.create (folder), download, delete, resumable init.
    if (p === '/drive/v3/files' && req.method === 'GET') {
      const { name, parent, isFolder, notFolder } = parseQ(decodeURIComponent(u.searchParams.get('q') || ''));
      const files = [...nodes.values()].filter((n) => {
        if (parent && n.parent !== parent) return false;
        if (name != null && n.name !== name) return false;
        if (isFolder && n.mimeType !== FOLDER) return false;
        if (notFolder && n.mimeType === FOLDER) return false;
        return true;
      }).map((n) => ({ id: n.id, name: n.name }));
      return json(200, { files });
    }
    if (p === '/drive/v3/files' && req.method === 'POST') { // create folder
      const meta = JSON.parse(bodyBuf.toString());
      const id = mkId();
      nodes.set(id, { id, name: meta.name, mimeType: meta.mimeType || 'application/octet-stream', parent: Array.isArray(meta.parents) ? meta.parents[0] : 'root' });
      return json(200, { id });
    }
    if (p === '/upload/drive/v3/files' && req.method === 'POST') { // resumable init, new file
      const meta = JSON.parse(bodyBuf.toString());
      const sid = 's' + mkId();
      sessions.set(sid, { name: meta.name, parent: Array.isArray(meta.parents) ? meta.parents[0] : 'root' });
      return json(200, {}, { location: `https://upload.fake.test/${sid}` });
    }
    const patch = /^\/upload\/drive\/v3\/files\/([^/?]+)$/.exec(p);
    if (patch && req.method === 'PATCH') { // resumable init, overwrite existing
      const sid = 's' + mkId();
      sessions.set(sid, { id: patch[1] });
      return json(200, {}, { location: `https://upload.fake.test/${sid}` });
    }
    const one = /^\/drive\/v3\/files\/([^/?]+)$/.exec(p);
    if (one && req.method === 'GET' && u.searchParams.get('alt') === 'media') {
      const n = nodes.get(one[1]); if (!n) return json(404, { error: { message: 'not found' } });
      return { status: 200, headers: {}, body: Readable.from(n.content || Buffer.alloc(0)) };
    }
    if (one && req.method === 'DELETE') {
      if (!nodes.has(one[1])) return json(404, { error: { message: 'not found' } });
      nodes.delete(one[1]); return json(200, {});
    }
    return json(404, { error: { message: 'unknown endpoint ' + p } });
  },
};

// The "browser": drive our own 127.0.0.1 loopback server with a code carrying the exact state.
const fakeOpen = (url) => {
  const u = new URL(url);
  const redirect = new URL(u.searchParams.get('redirect_uri'));
  redirect.searchParams.set('code', 'fake-google-code');
  redirect.searchParams.set('state', u.searchParams.get('state'));
  setTimeout(() => { const r = http.get(redirect.toString(), { agent: false }, (res) => res.resume()); r.on('error', () => {}); }, 10);
};

Dest.__setRemoteTransports({ http: fakeDrive });
Connect.__setCloudConnectDeps({ transport: fakeDrive, openBrowser: fakeOpen, loopbackPort: 0 }); // any free port: test files run in parallel

async function connectDrive() {
  const { flowId } = await ok(call('d-owner', 'POST', '/api/backups/cloud/connect', { provider: 'gdrive', appKey: CLIENT_ID, appSecret: CLIENT_SECRET }));
  assert.match(flowId, /^[0-9a-f]{32}$/);
  for (let i = 0; i < 60; i++) {
    const p = await ok(call('d-owner', 'GET', `/api/backups/cloud/connect/${flowId}`));
    if (p.status === 'connected') return p;
    if (p.status === 'error') throw new Error('connect reported error: ' + p.error);
    await delay(50);
  }
  throw new Error('connect did not finish in time');
}

// One real backup to send.
const backup = (await ok(call('d-owner', 'POST', '/api/backups', {}))).backup;
assert.equal(backup.checked, true);

test('Connect (drive.file) stores only a vault reference + email — never a token, and needs the app secret', async () => {
  const before = (await getCredentialVault().query({ service: 'backup-destination' })).length;
  const p = await connectDrive();
  assert.match(p.connectionId, /^cred_[0-9a-f-]{36}$/, 'an opaque vault reference comes back');
  assert.equal(p.account, 'owner@gmail.test');
  assert.ok(!JSON.stringify(p).includes(TOKENS.refresh) && !JSON.stringify(p).includes(TOKENS.access), 'no token in the connect response');
  const after = (await getCredentialVault().query({ service: 'backup-destination' })).length;
  assert.equal(after, before + 1, 'the sign-in is stored in the vault');
  // A non-owner cannot connect at all.
  assert.equal((await call('d-user', 'POST', '/api/backups/cloud/connect', { provider: 'gdrive', appKey: CLIENT_ID, appSecret: CLIENT_SECRET })).statusCode, 403);
  // Google needs the client secret: missing it is refused before any browser opens.
  const noSecret = await call('d-owner', 'POST', '/api/backups/cloud/connect', { provider: 'gdrive', appKey: CLIENT_ID });
  assert.equal(noSecret.statusCode, 400);
  assert.equal(noSecret.json().code, 'invalid_app_secret');
});

test('Add, push, ciphertext-only on Drive, remote-verify, restore', async () => {
  const { connectionId, account } = await connectDrive();
  const added = (await ok(call('d-owner', 'POST', '/api/backups/destinations', { type: 'gdrive', label: 'My Drive', connectionId, account }))).destination;
  assert.equal(added.type, 'gdrive');
  assert.equal(added.config.account, 'owner@gmail.test');
  assert.ok(!('connectionId' in added.config), 'the connection reference is not echoed into config');
  assert.ok(!JSON.stringify(added).includes(TOKENS.refresh), 'no token in the add response');

  const pushed = (await ok(call('d-owner', 'POST', `/api/backups/destinations/${added.id}/push`))).destination;
  assert.ok(pushed.status.lastOkAt && pushed.status.lastVerifiedAt, 'push + remote verify ran');
  assert.equal(pushed.status.lastError, null);
  assert.equal(pushed.status.backups, 1);

  // The nodes Drive holds are a girru-offsite/<workspace> folder tree with the blob + sidecar, ciphertext only.
  const blob = [...nodes.values()].find((n) => n.name.endsWith('.gbk') && n.content);
  const sidecar = [...nodes.values()].find((n) => n.name.endsWith('.gbk.meta.json') && n.content);
  assert.ok(blob && sidecar, 'blob + sidecar landed in the Drive app folder');
  assert.ok([...nodes.values()].some((n) => n.mimeType === FOLDER && n.name === 'girru-offsite'), 'nested under a girru-offsite folder it created');
  assert.ok(!blob.content.includes(Buffer.from(marker)), 'no plaintext memory on Drive');
  assert.ok(!blob.content.includes(Buffer.from('SQLite format 3')), 'no readable database header on Drive');

  // Restore from exactly the bytes Drive holds.
  const blobFile = join(dir, 'gd.gbk'); writeFileSync(blobFile, blob.content); writeFileSync(`${blobFile}.meta.json`, sidecar.content);
  const meta = Arch.readArchiveMeta(`${blobFile}.meta.json`);
  const restored = join(dir, 'from-drive');
  await Arch.decryptBackupArchive(blobFile, meta, restored, getKeyManager(), meta.id);
  assert.equal(openedFrom(restored, join('agents', 'g-lead', 'rules.md')), `be kind\n${marker}\n`);
  assert.ok(refreshCalls >= 1 && aboutCalls >= 1, 'the access token was refreshed on demand and the account was read');
});

test('GET /destinations shows the account but no token or connection reference', async () => {
  const list = (await ok(call('d-owner', 'GET', '/api/backups/destinations'))).destinations;
  const gd = list.find((d) => d.type === 'gdrive');
  assert.ok(gd, 'the Drive place is listed');
  assert.equal(gd.config.account, 'owner@gmail.test');
  const whole = JSON.stringify(list);
  assert.ok(!whole.includes(TOKENS.refresh) && !whole.includes(TOKENS.access), 'no token ever comes back');
  assert.ok(!whole.includes(CLIENT_SECRET), 'the client secret never comes back');
});

test('Removing the Drive place forgets its sign-in from the vault', async () => {
  const list = (await ok(call('d-owner', 'GET', '/api/backups/destinations'))).destinations;
  const gd = list.find((d) => d.type === 'gdrive');
  const before = (await getCredentialVault().query({ service: 'backup-destination' })).length;
  await ok(call('d-owner', 'DELETE', `/api/backups/destinations/${gd.id}`));
  const after = (await getCredentialVault().query({ service: 'backup-destination' })).length;
  assert.equal(after, before - 1, 'the place’s sign-in is gone from the vault');
});

test('Cancel ends a waiting connect, and a bad client id is refused', async () => {
  assert.equal((await call('d-owner', 'POST', '/api/backups/cloud/connect', { provider: 'gdrive', appKey: 'has spaces!', appSecret: CLIENT_SECRET })).statusCode, 400);
  const saved = Connect.__setCloudConnectDeps;
  Connect.__setCloudConnectDeps({ openBrowser: () => { /* never redirect */ } });
  const { flowId } = await ok(call('d-owner', 'POST', '/api/backups/cloud/connect', { provider: 'gdrive', appKey: CLIENT_ID, appSecret: CLIENT_SECRET }));
  assert.equal((await ok(call('d-owner', 'GET', `/api/backups/cloud/connect/${flowId}`))).status, 'waiting');
  assert.equal((await ok(call('d-owner', 'POST', `/api/backups/cloud/connect/${flowId}/cancel`))).cancelled, true);
  assert.equal((await call('d-owner', 'GET', `/api/backups/cloud/connect/${flowId}`)).statusCode, 404, 'the flow is gone after cancel');
  saved({ openBrowser: fakeOpen }); // restore for any later work
});
