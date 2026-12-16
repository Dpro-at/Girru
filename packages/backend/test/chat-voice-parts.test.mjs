// VOICE-PARTS-01: a long voice message arrives in parts (the phone link takes 256 KiB a request) and is joined.
// Throwaway DB/keys; speech-to-text is switched off (no whisper), no network.
// Run: node --import tsx --test test/chat-voice-parts.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const backendDir = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'ap-voice-parts-'));
mkdirSync(join(dir, '.data', 'multi-agent'), { recursive: true });
process.chdir(dir);
process.env.HOME = dir;
process.env.AGENT_PLAYER_CONFIG_DIR = join(dir, 'cli-config');
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.AGENT_PLAYER_DATA_DIR = join(dir, '.data');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
process.env.NODE_ENV = 'test';
process.env.DPRO_WHISPER_CLI = join(dir, 'no-whisper'); // speech-to-text off: the route still keeps the recording
globalThis.fetch = async (url) => { throw new Error(`unexpected network call in test: ${url}`); };

const { getDatabase } = await import(join(backendDir, 'src/db/database.ts'));
const db = getDatabase();
await db.initialize();
const { getCredentialStorage } = await import(join(backendDir, 'src/credentials/storage.ts'));
await getCredentialStorage().initialize();
const { getOrchestrator } = await import(join(backendDir, 'src/multi-agent/index.ts'));
await getOrchestrator().initialize(join(dir, '.data', 'multi-agent', 'orchestrator.db'));
for (const [id, role] of [['v-owner', 'owner'], ['v-other', 'user']]) {
  db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status, email_verified) VALUES (?, ?, ?, 'x', ?, 'active', 1)`).run(id, `${id}@example.test`, id, role);
}
const { generateToken } = await import(join(backendDir, 'src/auth/jwt.ts'));
const { buildServer } = await import(join(backendDir, 'src/api/app.ts'));
const app = await buildServer({ logger: false });
await app.ready();
const call = (user, method, url, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${generateToken(user, 1)}` }, ...(payload ? { payload } : {}) });
test.after(() => app.close());

test('a recording in parts is joined into one voice message; missing parts, strangers and bad parts are refused', async () => {
  const c = (await call('v-owner', 'POST', '/api/chat/conversations', {})).json().conversation;
  const bytes = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), randomBytes(300_000)]);
  const data = bytes.toString('base64'), size = 180_000, total = Math.ceil(data.length / size);
  assert.ok(total >= 2);
  const upload = randomBytes(16).toString('hex'), url = `/api/chat/conversations/${c.id}/voice`;
  const part = (index, extra = {}) => call('v-owner', 'POST', `${url}/parts`, { upload, index, total, data: data.slice(index * size, (index + 1) * size), ...extra });
  assert.equal((await part(0)).json().received, 0);
  assert.equal((await call('v-owner', 'POST', url, { upload, seconds: 20 })).statusCode, 400, 'not whole yet');
  assert.equal((await call('v-other', 'POST', `${url}/parts`, { upload, index: 1, total, data: data.slice(size, 2 * size) })).statusCode, 403, 'another user cannot add to it');
  assert.equal((await part(1, { data: 'not base64!' })).statusCode, 400);
  for (let i = 1; i < total; i++) assert.equal((await part(i)).statusCode, 200);
  const done = await call('v-owner', 'POST', url, { upload, seconds: 20 });
  assert.equal(done.statusCode, 201, done.body);
  const voice = done.json().voice;
  assert.equal(voice.type, 'audio/webm');
  const back = await call('v-owner', 'GET', `${url}/${voice.id}`);
  assert.equal(back.statusCode, 200);
  assert.ok(Buffer.from(back.json().voice.data, 'base64').equals(bytes), 'the joined recording is the one sent');
  assert.equal((await call('v-owner', 'POST', url, { upload, seconds: 20 })).statusCode, 400, 'an upload is used once');
  assert.equal((await call('v-owner', 'POST', url, { upload, data, seconds: 20 })).statusCode, 400, 'data or upload, not both');
});
