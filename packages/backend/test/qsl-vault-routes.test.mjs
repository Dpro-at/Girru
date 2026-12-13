// VAULT-01: the Vault routes. Owner only; secrets, recovery codes and Touch ID keys only on this
// computer; coding apps on MCP act as the agent "mcp" through the same gate. Throwaway data.
// Run: node --import tsx --test test/qsl-vault-routes.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const backendDir = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'ap-vault-routes-'));
mkdirSync(join(dir, '.data'), { recursive: true });
process.chdir(dir);
process.env.HOME = dir;
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.AGENT_PLAYER_DATA_DIR = join(dir, '.data');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
const quiet = { log: console.log, warn: console.warn };
console.log = () => {}; console.warn = () => {};
const { getDatabase, closeDatabase } = await import(join(backendDir, 'src/db/database.ts'));
const db = getDatabase(); await db.initialize();
const addUser = (id, role) => db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status) VALUES (?, ?, ?, 'x', ?, 'active')`).run(id, `${id}@example.test`, id, role);
addUser('vr-owner', 'owner'); addUser('vr-user', 'user');
const S = await import(join(backendDir, 'src/vault/store.ts'));
S.setVaultKdfForTests({ memoryKiB: 19456, passes: 2, lanes: 1 });
const { registerAuthGate } = await import(join(backendDir, 'src/auth/auth-gate.ts'));
const { vaultRoutes } = await import(join(backendDir, 'src/api/routes/vault.ts'));
const { generateToken } = await import(join(backendDir, 'src/auth/jwt.ts'));
const { default: Fastify } = await import('fastify');
const app = Fastify(); registerAuthGate(app); await app.register(vaultRoutes); await app.ready();
console.log = quiet.log; console.warn = quiet.warn;
test.after(async () => { S.lock(); await app.close(); closeDatabase(); rmSync(dir, { recursive: true, force: true }); });
const call = (method, url, who = 'vr-owner', payload, remoteAddress = '127.0.0.1') => app.inject({ method, url, remoteAddress, headers: who ? { authorization: `Bearer ${generateToken(who, 1)}` } : {}, payload });

test('vault routes: owner only; secrets only on this computer; MCP through the gate', async () => {
  assert.equal((await call('GET', '/api/vault', null)).statusCode, 401);
  assert.equal((await call('GET', '/api/vault', 'vr-user')).statusCode, 403);
  assert.equal((await call('GET', '/api/vault')).json().exists, false);
  assert.equal((await call('POST', '/api/vault/setup', 'vr-owner', { passphrase: 'pale moon over hills' }, '10.0.0.8')).statusCode, 403, 'setup shows a recovery code: this computer only');
  assert.equal((await call('POST', '/api/vault/setup', 'vr-owner', { passphrase: 'short' })).statusCode, 400);
  const setup = await call('POST', '/api/vault/setup', 'vr-owner', { passphrase: 'pale moon over hills' });
  assert.equal(setup.statusCode, 200); assert.ok(setup.json().code);
  const add = await call('POST', '/api/vault/items', 'vr-owner', { name: 'OpenAI', kind: 'aikey', fields: { provider: 'openai' }, secret: { key: 'sk-route-test-123456' } });
  assert.equal(add.statusCode, 200); const id = add.json().item.id;
  assert.ok(!JSON.stringify((await call('GET', '/api/vault/items')).json()).includes('sk-route-test-123456'), 'the list never carries a secret');
  assert.equal((await call('POST', `/api/vault/items/${id}/copy`, 'vr-owner', {}, '10.0.0.8')).statusCode, 403);
  assert.equal((await call('POST', `/api/vault/items/${id}/copy`)).json().value, 'sk-route-test-123456');
  assert.equal((await call('POST', `/api/vault/items/${id}/show`, 'vr-owner', { passphrase: 'wrong words here now' })).statusCode, 403);
  assert.equal((await call('POST', `/api/vault/items/${id}/show`, 'vr-owner', { passphrase: 'pale moon over hills' })).json().secret.key, 'sk-route-test-123456');
  // MCP: no grant → refused with the same plain words; ask → waits; owner answers once
  let r = (await call('POST', '/api/vault/mcp', 'vr-owner', { operation: 'list' })).json();
  assert.deepEqual(r.items, []);
  r = (await call('POST', '/api/vault/mcp', 'vr-owner', { operation: 'request_reveal', itemId: id, purpose: 'x' })).json();
  assert.equal(r.ok, false); assert.equal(r.secret, undefined);
  assert.equal((await call('PUT', `/api/vault/items/${id}/agents`, 'vr-owner', { agentId: 'mcp', mode: 'ask' })).statusCode, 200);
  assert.equal((await call('POST', '/api/vault/mcp', 'vr-owner', { operation: 'list' })).json().items.length, 1);
  r = (await call('POST', '/api/vault/mcp', 'vr-owner', { operation: 'use_http', itemId: id, url: 'https://api.openai.com/v1/models', purpose: 'list models' })).json();
  assert.equal(r.waiting, true);
  const asks = (await call('GET', '/api/vault/asks')).json().asks; assert.equal(asks.length, 1); assert.equal(asks[0].agentId, 'mcp');
  assert.equal((await call('POST', `/api/vault/asks/${asks[0].id}`, 'vr-owner', { answer: 'deny' })).statusCode, 200);
  // locked: nothing listed, a notice for the owner
  assert.equal((await call('POST', '/api/vault/lock')).statusCode, 200);
  assert.equal((await call('POST', '/api/vault/mcp', 'vr-owner', { operation: 'list' })).json().locked, true);
  assert.equal((await call('GET', '/api/vault/items')).statusCode, 423);
  assert.equal((await call('POST', '/api/vault/unlock', 'vr-owner', { passphrase: 'pale moon over hills' })).statusCode, 200);
  assert.equal((await call('POST', '/api/vault/delete', 'vr-owner', { confirmation: 'yes' })).statusCode, 400);
});
