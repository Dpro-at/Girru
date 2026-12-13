// BACKUP-02 cloud phase: the Dropbox off-site destination (bring-your-own-credentials,
// secret-less PKCE OAuth). The owner connects their own Dropbox app in the browser, a
// refresh token is kept in the vault (never in a response), a backup is pushed as
// AES-256-GCM ciphertext only, remote-verify passes, a restore rebuilds it, and the
// place can be removed. The Dropbox REST + token endpoints are a fake transport and
// the "browser" is a seam that drives our own loopback server — no real network, no
// real Dropbox. Owner only; throwaway data dir + keys.
// Run: node --import tsx --test test/backup-destinations-dropbox.test.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { Readable } from 'node:stream';

const backendDir = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'ap-dbx-'));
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
const marker = 'OFFSITE-SECRET-dropbox-77';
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

// --- a fake Dropbox: token + content + rpc, keyed by the app-folder path -----
const store = new Map(); // dropbox path -> Buffer
const TOKENS = { access: 'dbx-access-live', refresh: 'dbx-refresh-lasting' };
let accountCalls = 0, refreshCalls = 0;
async function collect(body) { if (!body) return Buffer.alloc(0); const c = []; for await (const ch of body) c.push(ch); return Buffer.concat(c); }
const json = (status, obj) => ({ status, headers: {}, body: Readable.from(Buffer.from(JSON.stringify(obj))) });
const arg = (req) => JSON.parse(req.headers['Dropbox-API-Arg']);
const fakeDropbox = {
  async send(req) {
    const u = new URL(req.url);
    const p = u.pathname;
    const bodyBuf = await collect(req.body);
    // OAuth token endpoint: authorization_code (connect) and refresh_token (every op).
    if (p === '/oauth2/token') {
      const form = new URLSearchParams(bodyBuf.toString());
      if (form.get('grant_type') === 'authorization_code') {
        if (!form.get('code') || !form.get('code_verifier') || !form.get('client_id')) return json(400, { error: 'invalid_grant' });
        return json(200, { access_token: TOKENS.access, refresh_token: TOKENS.refresh, expires_in: 14400, scope: 'files.content.write files.content.read' });
      }
      if (form.get('grant_type') === 'refresh_token') {
        refreshCalls++;
        if (form.get('refresh_token') !== TOKENS.refresh) return json(401, { error: 'invalid_grant' });
        return json(200, { access_token: TOKENS.access, expires_in: 14400 });
      }
      return json(400, { error: 'unsupported_grant_type' });
    }
    // Everything else needs the live access token.
    if (req.headers.authorization !== `Bearer ${TOKENS.access}`) return json(401, { error_summary: 'invalid_access_token/' });
    if (p === '/2/users/get_current_account') { accountCalls++; return json(200, { email: 'owner@dropbox.test', name: { display_name: 'Owner' } }); }
    if (p === '/2/files/upload') { store.set(arg(req).path, bodyBuf); return json(200, { name: arg(req).path.split('/').pop() }); }
    if (p === '/2/files/download') {
      const path = arg(req).path; const b = store.get(path);
      if (!b) return json(409, { error_summary: 'path/not_found/' });
      return { status: 200, headers: {}, body: Readable.from(b) };
    }
    if (p === '/2/files/delete_v2') { const path = JSON.parse(bodyBuf.toString()).path; if (!store.has(path)) return json(409, { error_summary: 'path_lookup/not_found/' }); store.delete(path); return json(200, {}); }
    if (p === '/2/files/list_folder') {
      const path = JSON.parse(bodyBuf.toString()).path.replace(/\/+$/, '') + '/';
      const entries = [...store.keys()].filter((k) => k.startsWith(path) && !k.slice(path.length).includes('/')).map((k) => ({ '.tag': 'file', name: k.slice(path.length) }));
      return json(200, { entries, has_more: false, cursor: 'c' });
    }
    if (p === '/2/files/list_folder/continue') return json(200, { entries: [], has_more: false });
    if (p === '/2/files/upload_session/start') { store.set('__session__', bodyBuf); return json(200, { session_id: 's1' }); }
    if (p === '/2/files/upload_session/append_v2') { store.set('__session__', Buffer.concat([store.get('__session__') || Buffer.alloc(0), bodyBuf])); return json(200, {}); }
    if (p === '/2/files/upload_session/finish') { store.set(arg(req).commit.path, Buffer.concat([store.get('__session__') || Buffer.alloc(0), bodyBuf])); store.delete('__session__'); return json(200, {}); }
    return json(409, { error_summary: 'unknown_endpoint/' });
  },
};

// The "browser": when the loopback flow opens a URL, drive our own 127.0.0.1 server
// with a fake code carrying the exact state (as the provider's redirect would).
const fakeOpen = (url) => {
  const u = new URL(url);
  const redirect = new URL(u.searchParams.get('redirect_uri'));
  const state = u.searchParams.get('state');
  redirect.searchParams.set('code', 'fake-auth-code');
  redirect.searchParams.set('state', state);
  // Hit the loopback server on 127.0.0.1 shortly after. A fresh socket (agent:false) each time,
  // so a pooled socket to a previous (now-closed) flow's server is never reused.
  setTimeout(() => { const r = http.get(redirect.toString(), { agent: false }, (res) => res.resume()); r.on('error', () => {}); }, 10);
};

Dest.__setRemoteTransports({ http: fakeDropbox });
Connect.__setCloudConnectDeps({ transport: fakeDropbox, openBrowser: fakeOpen, loopbackPort: 0 }); // any free port: test files run in parallel

async function connectDropbox() {
  const { flowId } = await ok(call('d-owner', 'POST', '/api/backups/cloud/connect', { provider: 'dropbox', appKey: 'abc123appkey' }));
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

test('Connect stores only a vault reference and the account email — never a token in the response', async () => {
  const { getCredentialVault } = await import(join(backendDir, 'src/encryption/credential-vault.ts'));
  const before = (await getCredentialVault().query({ service: 'backup-destination' })).length;
  const p = await connectDropbox();
  assert.match(p.connectionId, /^cred_[0-9a-f-]{36}$/, 'an opaque vault reference comes back');
  assert.equal(p.account, 'owner@dropbox.test');
  assert.ok(!JSON.stringify(p).includes(TOKENS.refresh) && !JSON.stringify(p).includes(TOKENS.access), 'no token in the connect response');
  const after = (await getCredentialVault().query({ service: 'backup-destination' })).length;
  assert.equal(after, before + 1, 'the sign-in is stored in the vault');
  // And a non-owner cannot connect at all.
  assert.equal((await call('d-user', 'POST', '/api/backups/cloud/connect', { provider: 'dropbox', appKey: 'abc123appkey' })).statusCode, 403);
});

test('Add, push, ciphertext-only on Dropbox, remote-verify, restore', async () => {
  const { connectionId, account } = await connectDropbox();
  const added = (await ok(call('d-owner', 'POST', '/api/backups/destinations', { type: 'dropbox', label: 'My Dropbox', connectionId, account }))).destination;
  assert.equal(added.type, 'dropbox');
  assert.equal(added.config.account, 'owner@dropbox.test');
  assert.ok(!('connectionId' in added.config), 'the connection reference is not echoed into config');
  assert.ok(!JSON.stringify(added).includes(TOKENS.refresh), 'no token in the add response');

  const pushed = (await ok(call('d-owner', 'POST', `/api/backups/destinations/${added.id}/push`))).destination;
  assert.ok(pushed.status.lastOkAt && pushed.status.lastVerifiedAt, 'push + remote verify ran');
  assert.equal(pushed.status.lastError, null);
  assert.equal(pushed.status.backups, 1);

  const blobEntry = [...store.entries()].find(([k]) => k.endsWith('.gbk'));
  const sidecarEntry = [...store.entries()].find(([k]) => k.endsWith('.gbk.meta.json'));
  assert.ok(blobEntry && sidecarEntry, 'blob + sidecar landed in the Dropbox app folder');
  assert.ok(blobEntry[0].startsWith('/girru-offsite/'), 'nested under the app folder, not the account root');
  assert.ok(!blobEntry[1].includes(Buffer.from(marker)), 'no plaintext memory on Dropbox');
  assert.ok(!blobEntry[1].includes(Buffer.from('SQLite format 3')), 'no readable database header on Dropbox');

  // Restore from exactly the bytes Dropbox holds.
  const blobFile = join(dir, 'dbx.gbk'); writeFileSync(blobFile, blobEntry[1]); writeFileSync(`${blobFile}.meta.json`, sidecarEntry[1]);
  const meta = Arch.readArchiveMeta(`${blobFile}.meta.json`);
  const restored = join(dir, 'from-dropbox');
  await Arch.decryptBackupArchive(blobFile, meta, restored, getKeyManager(), meta.id);
  assert.equal(openedFrom(restored, join('agents', 'g-lead', 'rules.md')), `be kind\n${marker}\n`);
  assert.ok(refreshCalls >= 1 && accountCalls >= 1, 'the access token was refreshed on demand and the account was read');
});

test('GET /destinations shows the account but no token or connection reference', async () => {
  const list = (await ok(call('d-owner', 'GET', '/api/backups/destinations'))).destinations;
  const dbx = list.find((d) => d.type === 'dropbox');
  assert.ok(dbx, 'the Dropbox place is listed');
  assert.equal(dbx.config.account, 'owner@dropbox.test');
  const whole = JSON.stringify(list);
  assert.ok(!whole.includes(TOKENS.refresh) && !whole.includes(TOKENS.access), 'no token ever comes back');
  assert.ok(!whole.includes('abc123appkey'), 'the app key never comes back');
});

test('Removing the Dropbox place forgets its sign-in from the vault', async () => {
  const { getCredentialVault } = await import(join(backendDir, 'src/encryption/credential-vault.ts'));
  const list = (await ok(call('d-owner', 'GET', '/api/backups/destinations'))).destinations;
  const dbx = list.find((d) => d.type === 'dropbox');
  const before = (await getCredentialVault().query({ service: 'backup-destination' })).length;
  await ok(call('d-owner', 'DELETE', `/api/backups/destinations/${dbx.id}`));
  const after = (await getCredentialVault().query({ service: 'backup-destination' })).length;
  assert.equal(after, before - 1, 'the place’s sign-in is gone from the vault');
});

test('Cancel ends a waiting connect, and a bad app key is refused', async () => {
  assert.equal((await call('d-owner', 'POST', '/api/backups/cloud/connect', { provider: 'dropbox', appKey: 'has spaces!' })).statusCode, 400);
  // Start a flow but do not drive the browser; cancel it.
  const saved = Connect.__setCloudConnectDeps;
  Connect.__setCloudConnectDeps({ openBrowser: () => { /* never redirect */ } });
  const { flowId } = await ok(call('d-owner', 'POST', '/api/backups/cloud/connect', { provider: 'dropbox', appKey: 'abc123appkey' }));
  assert.equal((await ok(call('d-owner', 'GET', `/api/backups/cloud/connect/${flowId}`))).status, 'waiting');
  assert.equal((await ok(call('d-owner', 'POST', `/api/backups/cloud/connect/${flowId}/cancel`))).cancelled, true);
  assert.equal((await call('d-owner', 'GET', `/api/backups/cloud/connect/${flowId}`)).statusCode, 404, 'the flow is gone after cancel');
  saved({ openBrowser: fakeOpen }); // restore for any later work
});
