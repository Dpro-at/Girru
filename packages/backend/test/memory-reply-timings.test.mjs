import {fileURLToPath as backendFixtureFileURLToPath} from 'node:url';
// MEM-TRUST-01 Phase 0: per-reply timings in the reply trace (measurement only).
// Throwaway DB/keys/HOME; a dead OLLAMA_URL and a stubbed fetch (no real model).
// Run: node --import tsx --test test/memory-reply-timings.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const backendDir = backendFixtureFileURLToPath(new URL('../',import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'ap-mem-timings-'));
mkdirSync(join(dir, '.data', 'multi-agent'), { recursive: true });
process.chdir(dir);
process.env.HOME = dir;
process.env.AGENT_PLAYER_CONFIG_DIR = join(dir, 'cli-config');
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
process.env.NODE_ENV = 'test';
const DEAD = 'http://127.0.0.1:9'; // nothing listens here; fetch is stubbed anyway
process.env.OLLAMA_URL = DEAD;
process.env.MEMORY_GRAPH_MODEL = 'off';
for (const k of ['AGENT_EXEC_TOOLS', 'OLLAMA_THINK', 'DEFAULT_MODEL', 'CHAT_NUM_CTX', 'CHAT_CONTEXT_TOKENS', 'CHAT_SUMMARY_TOKENS', 'OLLAMA_KEEP_ALIVE', 'CHAT_SUMMARY_MODEL', 'OUTSIDER_AGENT_MEMORY']) delete process.env[k];

const bodies = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u !== `${DEAD}/api/chat`) throw new Error(`unexpected network call in test: ${u}`);
  const body = JSON.parse(init.body);
  bodies.push(body);
  if (body.stream === false) return new Response(JSON.stringify({ message: { role: 'assistant', content: 'ok' }, done: true }), { status: 200 });
  const enc = new TextEncoder();
  return new Response(new ReadableStream({ start(c) { for (const l of [{ message: { content: 'ok' } }, { done: true, load_duration: 2_400_000_000 }]) c.enqueue(enc.encode(JSON.stringify(l) + '\n')); c.close(); } }), { status: 200 });
};
const quiet = () => {};
console.log = quiet; console.info = quiet; console.warn = quiet;


const { getDatabase, closeDatabase } = await import(join(backendDir, 'src/db/database.ts'));
const db = getDatabase();
await db.initialize();
const { getCredentialStorage } = await import(join(backendDir, 'src/credentials/storage.ts'));
await getCredentialStorage().initialize();
const { getOrchestrator } = await import(join(backendDir, 'src/multi-agent/index.ts'));
await getOrchestrator().initialize(join(dir, '.data', 'multi-agent', 'orchestrator.db'));
const OWNER = 'rt-owner';
db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status, email_verified) VALUES (?, ?, ?, 'x', 'owner', 'active', 1)`).run(OWNER, `${OWNER}@example.test`, OWNER);
db.prepare(`INSERT INTO agents_config (id, name, provider, model, is_primary) VALUES ('rt-main', 'Main', 'ollama', 'qwen-test', 1)`).run();

const { generateToken } = await import(join(backendDir, 'src/auth/jwt.ts'));
const { buildServer } = await import(join(backendDir, 'src/api/app.ts'));
const { chatRuns } = await import(join(backendDir, 'src/services/chat-runs.ts'));
const T = await import(join(backendDir, 'src/memory/context/timings.ts'));
const contract = await import(join(backendDir, '../core-ui/src/memory-recall-contract.js'));
const app = await buildServer({ logger: false });
await app.ready();

test.after(async () => {
  globalThis.fetch = realFetch;
  await app.close();
  closeDatabase();
  rmSync(dir, { recursive: true, force: true });
});

const as = (id) => ({ authorization: `Bearer ${generateToken(id, 1)}` });
const ok = async (method, url, payload, status = 200) => {
  const r = await app.inject({ method, url, headers: as(OWNER), ...(payload ? { payload } : {}) });
  assert.equal(r.statusCode, status, `${method} ${url}: ${r.body}`);
  return r.json();
};
const ended = (runId) => new Promise((r) => { const run = chatRuns.get(runId); if (run.status !== 'running') r(); else run.emitter.once('end', r); });
const until = async (check, ms = 5000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await check(); if (v) return v; await new Promise((r) => setTimeout(r, 20)); } return check(); };

test('TurnClock: steps add up, first word and completion count from arrival, a slow load means not loaded', () => {
  const c = new T.TurnClock(1000, 1100);
  assert.equal(c.t.beforeTurnMs, 100);
  c.mark('drawers', 1110); c.mark('pack', 1150); c.mark('query', 1151); c.mark('recall', 1200); c.mark('modelSetup', 1210);
  assert.deepEqual(c.t.steps, { drawers: 10, pack: 40, query: 1, recall: 49, modelSetup: 10 });
  assert.equal(T.beforeModelMs(c.t), 110);
  c.rerank({ rerankMs: 12.34, fellBack: false });
  c.modelLoad(3_000_000_000); c.modelLoad(1_000_000); // only the first model call counts
  assert.equal(c.t.modelLoadMs, 3000); assert.equal(c.t.modelLoaded, false);
  c.firstVisible(300); c.firstVisible(999);
  assert.equal(c.t.firstVisibleMs, 400);
  const done = c.complete(2500);
  assert.equal(done.completeMs, 1500); assert.equal(done.rerankMs, 12.3); assert.equal(done.fellBack, false);
  assert.deepEqual(done.scheduler, { waitedMs: 0, ranDuringReply: 0 });
  assert.deepEqual(T.readTimings(JSON.parse(JSON.stringify(done))), done);
  assert.equal(T.readTimings({ v: 2 }), null);
  assert.equal(T.readTimings({ v: 1, steps: { pack: -1, other: 5 }, provider: 7 }).provider, null);
  assert.deepEqual(T.readTimings({ v: 1, steps: { pack: -1, other: 5 } }).steps, {});
});

test('a chat reply stores provider, model, step times, first word and completion in its trace', async () => {
  const conv = (await ok('POST', '/api/chat/conversations', { title: 'Timing' }, 201)).conversation;
  const runId = `run-${randomBytes(6).toString('hex')}`;
  const r = await app.inject({ method: 'POST', url: `/api/chat/conversations/${conv.id}/runs`, headers: as(OWNER), payload: { runId, message: 'What did we decide about the launch?' } });
  assert.equal(r.statusCode, 202, r.body);
  await ended(runId);
  const msg = db.prepare("SELECT id FROM chat_messages WHERE run_id = ? AND role = 'assistant'").get(runId);
  const trace = await until(async () => { const t = (await ok('GET', `/api/memory/recall/messages/${msg.id}`)).trace; return t?.context?.timings?.completeMs != null ? t : null; });
  const t = trace.context.timings;
  assert.equal(t.provider, 'ollama');
  assert.equal(t.model, bodies.at(-1).model, 'the model the request went to');
  assert.equal(t.modelLoaded, false, 'a 2.4 s load means the model was not loaded');
  assert.equal(t.modelLoadMs, 2400);
  for (const k of T.TURN_STEPS) assert.equal(typeof t.steps[k], 'number', `step ${k}`);
  assert.ok(t.beforeTurnMs >= 0);
  assert.ok(t.firstVisibleMs >= t.beforeTurnMs, 'first word after arrival');
  assert.ok(t.completeMs >= t.firstVisibleMs, 'completion after first word');
  assert.ok(t.scheduler && t.scheduler.ranDuringReply >= 0);
  // No text or ids in the timings.
  assert.doesNotMatch(JSON.stringify(t), /launch|rt-owner|run-/);
  // The desktop/browser contract passes the timings through, bounded.
  const projected = contract.memoryRecallResponse(`/api/memory/recall/messages/${msg.id}`, 200, { trace });
  assert.equal(projected.trace.context.timings.model, t.model);
  assert.equal(projected.trace.context.timings.completeMs, t.completeMs);
  // Idempotent: the desktop bridge and the browser both project it.
  assert.deepEqual(contract.memoryRecallResponse(`/api/memory/recall/messages/${msg.id}`, 200, projected), projected);
});

test('Health and memory_doctor: reply speed over the last replies, times only', async () => {
  // The reply of the test above left one trace with timings.
  const m = await ok('GET', '/api/memory/cache/metrics');
  assert.ok(m.speed && m.speed.replies >= 1, 'the cache metrics carry the reply speed');
  assert.equal(m.speed.modelStarted, 1);
  assert.equal(m.speed.modelKnown, 1);
  assert.ok(m.speed.memoryMs.usual >= 0 && m.speed.firstWordMs.usual >= 0);
  assert.equal(m.speed.backgroundDuringReply, 0);
  assert.doesNotMatch(JSON.stringify(m.speed), /launch|rt-owner|run-/);
  const { replySpeed, replySpeedText, SLOW_MEMORY_MS } = await import(join(backendDir, 'src/memory/context/trace.ts'));
  const text = replySpeedText(await replySpeed(OWNER));
  assert.match(text, /^Reply speed, last \d+ repl/);
  assert.match(text, /Local model started for a reply: 1 of 1/);
  assert.match(text, /Background work during a reply: never/);
  assert.equal(replySpeedText(null), 'Reply speed: no reply has times yet.');
  assert.equal(SLOW_MEMORY_MS, 250);
  // The agent's health check prints the same lines.
  const { memoryDoctorTool } = await import(join(backendDir, 'src/tools/memory/doctor.ts'));
  const r = await memoryDoctorTool.execute({}, { userId: OWNER });
  assert.equal(r.error, undefined, r.content?.[0]?.text);
  assert.match(r.content[0].text, /Reply speed, last \d+ repl/);
  assert.equal(r.data.speed.modelStarted, 1);
});
