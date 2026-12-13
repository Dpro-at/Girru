// VAULT-01 board V7: bring in the API keys Girru already keeps. Copies only; the originals stay
// (Girru's own replies keep working while the Vault is locked); agents that used a key keep it.
// Run: node --import tsx --test test/qsl-vault-import.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const dir = mkdtempSync(join(tmpdir(), 'ap-vault-import-'));
process.chdir(dir);
process.env.HOME = dir;
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.AGENT_PLAYER_DATA_DIR = join(dir, '.data');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only

const { getDatabase, closeDatabase } = await import('../src/db/database.ts');
const { getCredentialStorage } = await import('../src/credentials/storage.ts');
const { getCredentialManager } = await import('../src/credentials/manager.ts');
const { getSettingsManager } = await import('../src/settings/index.ts');
const S = await import('../src/vault/store.ts');
const G = await import('../src/vault/gate.ts');
const I = await import('../src/vault/import.ts');
S.setVaultKdfForTests({ memoryKiB: 19456, passes: 2, lanes: 1 });

const db = getDatabase(); await db.initialize(); await getCredentialStorage().initialize();
test.after(() => { closeDatabase(); rmSync(dir, { recursive: true, force: true }); });

test('bring in keys: names only until chosen, copied sealed, originals kept, users kept, never twice', async () => {
  const AGENT_KEY = 'sk-agent-' + randomBytes(16).toString('hex'), MAIN_KEY = 'sk-ant-' + randomBytes(16).toString('hex');
  db.prepare(`INSERT INTO agents_config (id, name, provider) VALUES ('ag-1', 'Writer', 'openai')`).run();
  const cred = await getCredentialManager().create({ name: 'agent:ag-1:api_key', type: 'api_key', value: AGENT_KEY });
  db.prepare(`UPDATE agents_config SET api_key_credential_id = ? WHERE id = 'ag-1'`).run(cred.id);
  db.prepare(`INSERT INTO agents_config (id, name, provider) VALUES ('ag-2', 'Main', 'claude')`).run();
  await getSettingsManager().updateSettings({ claude: { apiKey: MAIN_KEY } });

  await assert.rejects(() => I.findKeys(), { code: 'locked' }, 'the Vault must be open');
  await S.setupVault('quiet orange window seven');
  const found = await I.findKeys();
  assert.ok(!JSON.stringify(found).includes(AGENT_KEY) && !JSON.stringify(found).includes(MAIN_KEY), 'find gives names and places only');
  const main = found.find((f) => f.source === 'settings:claude'), agent = found.find((f) => f.source === `credential:${cred.id}`);
  assert.ok(main.agents.includes('ag-2') && !main.agents.includes('ag-1')); assert.deepEqual(agent.agents, ['ag-1']); assert.equal(agent.kind, 'aikey');

  assert.deepEqual(await I.bringKeys([main.source, agent.source], true), { brought: 2, skipped: 0 });
  const items = S.listItems();
  const a = items.find((i) => i.importedFrom === agent.source);
  assert.equal(S.readSecret(a.id).key, AGENT_KEY); assert.deepEqual(a.agents, { 'ag-1': 'use' });
  assert.ok(!readFileSync(join(dir, '.data', 'vault', 'vault.json'), 'utf8').includes(AGENT_KEY), 'sealed in the Vault file');
  assert.equal(await getCredentialManager().getValue(cred.id), AGENT_KEY, 'the original stays');
  assert.equal(await getSettingsManager().getApiKey('claude'), MAIN_KEY, 'the Settings key stays');
  assert.deepEqual(I.keptInVault(), ['claude']);
  assert.equal(G.authorizeUse('ag-1', a.id, 'test').ok, true, 'its agent keeps using it');
  assert.equal(G.authorizeUse('ag-2', a.id, 'test').ok, false, 'another agent does not');
  assert.ok((await I.findKeys()).every((f) => f.already), 'shown as already in the Vault');
  assert.deepEqual(await I.bringKeys([main.source], true), { brought: 0, skipped: 1 }, 'never twice');
  await assert.rejects(() => I.bringKeys('all', true), { code: 'bad_input' });
});
