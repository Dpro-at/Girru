// Issue #428: the OpenAI key test checks the key alone, and setup saves a current OpenAI model.
// Run: node --import tsx --import ../../scripts/test-temp-root.mjs --test test/openai-setup.test.mjs
// No network: fetch is stubbed and answers the way the provider would.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const dir = mkdtempSync(join(tmpdir(), 'ap-openai-setup-'));
mkdirSync(join(dir, '.data'), { recursive: true });
process.chdir(dir);
process.env.HOME = dir;
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
delete process.env.OPENAI_API_KEY;

const VALID_KEY = `sk-test-valid-${randomBytes(8).toString('hex')}`;
const WRONG_KEY = `sk-test-wrong-${randomBytes(8).toString('hex')}`;
const RETIRED_MODEL = 'gpt-4';

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const realFetch = globalThis.fetch;
let outbound = [];
globalThis.fetch = async (url, init = {}) => {
  outbound.push({ url: String(url), method: init.method ?? 'GET', body: init.body });
  const key = new Headers(init.headers).get('authorization')?.replace('Bearer ', '');
  if (key !== VALID_KEY) return json(401, { error: { code: 'invalid_api_key', message: `Incorrect API key provided: ${key}` } });
  if (String(url).endsWith('/v1/models')) return json(200, { object: 'list', data: [{ id: 'gpt-6.2-sol', object: 'model' }] });
  const model = init.body ? JSON.parse(init.body).model : undefined;
  if (model === RETIRED_MODEL) return json(404, { error: { code: 'model_not_found', message: 'The model does not exist' } });
  return json(400, { error: { code: 'unsupported_parameter', message: 'Unsupported parameter' } });
};

const { getDatabase, closeDatabase } = await import('../src/db/database.ts');
const db = getDatabase();
await db.initialize();
db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status, email_verified) VALUES ('u-owner', 'owner@example.test', 'owner', 'x', 'owner', 'active', 1)`).run();

const { default: Fastify } = await import('fastify');
const { settingsRoutes } = await import('../src/api/routes/settings.ts');
const { getSettingsManager } = await import('../src/settings/index.ts');
const { generateToken } = await import('../src/auth/jwt.ts');
const { DEFAULT_OPENAI_MODEL } = await import('../src/llm/openai-models.ts');
const { validateStep } = await import('../src/onboarding/web-wizard.ts');

const app = Fastify();
await app.register(settingsRoutes);
await app.ready();

test.after(async () => {
  globalThis.fetch = realFetch;
  await app.close();
  closeDatabase();
  process.chdir(tmpdir()); // Windows cannot remove the current directory
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

async function testKey(apiKey, model) {
  await getSettingsManager().updateSettings({ provider: 'openai', openai: { apiKey, model } });
  outbound = [];
  return app.inject({
    method: 'POST',
    url: '/api/settings/test',
    headers: { authorization: `Bearer ${generateToken('u-owner', 1)}` },
    payload: { provider: 'openai' },
  });
}

test('a valid OpenAI key passes, by listing models and sending no model', async () => {
  const r = await testKey(VALID_KEY, DEFAULT_OPENAI_MODEL);
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(r.json().success, true);
  assert.deepEqual(outbound, [{ url: 'https://api.openai.com/v1/models', method: 'GET', body: undefined }]);
});

test('a wrong OpenAI key fails as invalid_key and is not echoed', async () => {
  const r = await testKey(WRONG_KEY, DEFAULT_OPENAI_MODEL);
  assert.equal(r.statusCode, 400, r.body);
  assert.deepEqual(r.json(), { success: false, error: 'Connection test failed', code: 'invalid_key', status: 401 });
  assert.ok(!r.body.includes(WRONG_KEY));
});

test('a retired saved model does not make a valid OpenAI key fail', async () => {
  const r = await testKey(VALID_KEY, RETIRED_MODEL);
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(r.json().success, true);
});

test('setup saves the default OpenAI model when none is chosen, and keeps a chosen one', () => {
  const provider = (data) => validateStep('provider', { aiProvider: 'openai', ...data }).answers.aiModel;
  assert.equal(provider({}), DEFAULT_OPENAI_MODEL);
  assert.equal(provider({ aiModel: '' }), DEFAULT_OPENAI_MODEL);
  assert.equal(provider({ aiModel: 'gpt-6-luna' }), 'gpt-6-luna');
  assert.notEqual(DEFAULT_OPENAI_MODEL, RETIRED_MODEL);
});
