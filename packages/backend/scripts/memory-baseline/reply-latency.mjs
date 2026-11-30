// MEM-TRUST-01 Phase 0: end-to-end reply latency (where a chat reply's time goes).
// Seeds `--size` synthetic memories for one owner in a throwaway data folder,
// then sends `--turns` messages through the real chat route (POST
// /api/chat/conversations/:id/runs) and reads each reply's timings from its
// trace (memory/context/timings.ts): the steps before the model, the re-rank,
// first visible answer and completion. The first turn is "cold" (fresh
// process: caches and the recall index are empty); the rest are "warm".
//   --model stub        (default) a stubbed local model: no model runs; it answers
//                       after --stub-ms (300) and says the first call loaded the model
//                       (2.4 s load_duration), the later ones were already loaded
//   --model <name>      a model on the local Ollama (127.0.0.1:11434 only)
//   --worker on|off     (default off) on = background work keeps asking the local
//                       scheduler for a slot while the replies run (LAT rule 6); each
//                       job holds its slot for --job-ms (150) and does nothing else
//   --warm on|off       (default off) on = load the owner's memory index first, as the
//                       server does after it starts (Phase 3); the warm-up time is reported
//   --out f.json        also write the report to a file
//   --record "label"    append the run to docs/internal/memory-search-results.json
// Run from packages/backend:
//   node --import tsx scripts/memory-baseline/reply-latency.mjs --size 10000 --turns 12 [--worker on] [--record "mac 10k stub"]
// Numbers only: no memory text is printed or recorded.
import { isAbsolute } from 'node:path';
import { backendDir, moduleUrl, addUser, argValue, cleanup, ollamaHas, openDb, percentile, quietly, OLLAMA, realFetch } from './env.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { syntheticMemories } from './corpus.mjs';
import { appendResult } from './results.mjs';

const size = Number(argValue('size', '10000'));
const turns = Math.max(2, Number(argValue('turns', '12')));
const model = argValue('model', 'stub');
const worker = argValue('worker', 'off') === 'on';
const warm = argValue('warm', 'off') === 'on';
const stubMs = Number(argValue('stub-ms', '300'));
const jobMs = Number(argValue('job-ms', '150'));
const record = argValue('record', null);
const outArg = argValue('out', null);
const out = outArg && !isAbsolute(outArg) ? join(backendDir, outArg) : outArg; // env.mjs moves the process into a temp folder
const stub = model === 'stub';

process.env.OLLAMA_URL = OLLAMA;
process.env.MEMORY_EMBEDDINGS = 'hash';
if (!stub) {
  if (!(await ollamaHas(model))) { console.error(`${model} is not on the local Ollama; nothing measured`); process.exit(2); }
  process.env.DEFAULT_MODEL = model;
} else {
  process.env.DEFAULT_MODEL = 'stub-model';
  let calls = 0;
  const envFetch = globalThis.fetch; // env.mjs: loopback only
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u !== `${OLLAMA}/api/chat`) return envFetch(url, init);
    const body = JSON.parse(init.body);
    const load = calls++ === 0 ? 2_400_000_000 : 1_000_000;
    await new Promise((r) => setTimeout(r, stubMs));
    if (body.stream === false) return new Response(JSON.stringify({ message: { role: 'assistant', content: 'ok' }, done: true, load_duration: load }), { status: 200 });
    const enc = new TextEncoder();
    return new Response(new ReadableStream({ start(c) { for (const l of [{ message: { content: 'ok' } }, { done: true, load_duration: load }]) c.enqueue(enc.encode(`${JSON.stringify(l)}\n`)); c.close(); } }), { status: 200 });
  };
}
void realFetch;

const OWNER = 'rl-owner';
const { db, closeDatabase } = await openDb();
addUser(db, OWNER, 'owner');
db.prepare(`INSERT INTO agents_config (id, name, provider, model, is_primary) VALUES ('rl-main', 'Main', 'ollama', ?, 1)`).run(process.env.DEFAULT_MODEL);

// Seed: the same synthetic corpus as latency.mjs (hash vectors, as stored offline).
const { hashEmbed, HASH_MODEL, HASH_DIMS } = await import(moduleUrl(backendDir, 'src/memory/embedding.ts'));
const { normalizeMemoryText } = await import(moduleUrl(backendDir, 'src/memory/text-normalize.ts'));
const insert = db.prepare(`INSERT INTO memories (id, user_id, type, content, embedding, embedding_model, embedding_dims,
  memory_layer, status, metadata, importance_score, created_at, access_count, drawer_kind, drawer_key)
  VALUES (?, ?, ?, ?, ?, ?, ?, 'factual', 'active', '{}', 0.5, ?, 0, ?, ?)`);
const t0 = Date.now();
let batch = [];
let n = 0;
const flush = () => { const rows = batch; batch = []; db.transaction(() => { for (const row of rows) insert.run(...row); }); };
for (const m of syntheticMemories(size, 23)) {
  batch.push([`m-${n++}`, OWNER, m.type, m.content, JSON.stringify(hashEmbed(normalizeMemoryText(m.content))), HASH_MODEL, HASH_DIMS, m.createdAt, m.drawerKind, m.drawerKey]);
  if (batch.length >= 5000) flush();
}
if (batch.length) flush();
const seedMs = Date.now() - t0;

const { getCredentialStorage } = await import(moduleUrl(backendDir, 'src/credentials/storage.ts'));
await quietly(() => getCredentialStorage().initialize());
const { getOrchestrator } = await import(moduleUrl(backendDir, 'src/multi-agent/index.ts'));
await quietly(() => getOrchestrator().initialize(join(process.cwd(), '.data', 'orchestrator.db')));
const { generateToken } = await import(moduleUrl(backendDir, 'src/auth/jwt.ts'));
const { buildServer } = await import(moduleUrl(backendDir, 'src/api/app.ts'));
const { chatRuns } = await import(moduleUrl(backendDir, 'src/services/chat-runs.ts'));
const T = await import(moduleUrl(backendDir, 'src/memory/context/timings.ts'));
const { inBackgroundSlot } = await import(moduleUrl(backendDir, 'src/llm/local-scheduler.ts'));
const app = await quietly(() => buildServer({ logger: false }));
await quietly(() => app.ready());
// Phase 3: what the server does after it listens (the owner's first message comes after this).
let warmUp = null;
if (warm) { const { warmOwnersRecall } = await import(moduleUrl(backendDir, 'src/memory/recall-store.ts')); warmUp = (await warmOwnersRecall())[0] ?? null; }

const headers = { authorization: `Bearer ${generateToken(OWNER, 1)}` };
const inject = (method, url, payload) => quietly(() => app.inject({ method, url, headers, ...(payload ? { payload } : {}) }));
const conv = (await inject('POST', '/api/chat/conversations', { title: 'Latency' })).json().conversation;
const SET = JSON.parse(readFileSync(join(backendDir, 'scripts/memory-baseline/recall-set-p0.json'), 'utf-8'));
const questions = SET.hit.flatMap((h) => h.queries.map((q) => q.q));

let busy = worker;
let jobs = 0;
const background = (async () => {
  while (busy) { await inBackgroundSlot(() => new Promise((r) => setTimeout(r, jobMs))); jobs++; }
})();

const timingsOf = (runId) => {
  const row = db.prepare('SELECT context FROM memory_recall_traces WHERE run_id = ?').get(runId);
  return row ? T.readTimings(JSON.parse(row.context).timings) : null;
};
const done = [];
for (let i = 0; i < turns; i++) {
  const runId = `run-${randomBytes(6).toString('hex')}`;
  const r = await inject('POST', `/api/chat/conversations/${conv.id}/runs`, { runId, message: questions[i % questions.length] });
  if (r.statusCode !== 202) throw new Error(`turn ${i} refused: ${r.statusCode}`);
  const run = chatRuns.get(runId);
  if (run && run.status === 'running') await new Promise((res) => run.emitter.once('end', res));
  let t = timingsOf(runId);
  for (let k = 0; k < 250 && t?.completeMs == null; k++) { await new Promise((res) => setTimeout(res, 20)); t = timingsOf(runId); }
  if (!t) throw new Error(`turn ${i}: no timings stored`);
  done.push(t);
}
busy = false;
await background;

const round = (x) => (x == null ? null : +x.toFixed(1));
const stat = (vals) => { const v = vals.filter((x) => typeof x === 'number'); return v.length ? { p50: round(percentile(v, 50)), p95: round(percentile(v, 95)), max: round(Math.max(...v)) } : null; };
const view = (list) => ({
  beforeModelMs: stat(list.map(T.beforeModelMs)),
  steps: Object.fromEntries(T.TURN_STEPS.map((k) => [k, stat(list.map((t) => t.steps[k]))])),
  beforeTurnMs: stat(list.map((t) => t.beforeTurnMs)),
  rerankMs: stat(list.map((t) => t.rerankMs)),
  fellBack: list.filter((t) => t.fellBack).length,
  firstVisibleMs: stat(list.map((t) => t.firstVisibleMs)),
  completeMs: stat(list.map((t) => t.completeMs)),
  modelLoaded: list.filter((t) => t.modelLoaded === true).length,
  scheduler: { waitedMs: stat(list.map((t) => t.scheduler?.waitedMs)), ranDuringReply: list.reduce((a, t) => a + (t.scheduler?.ranDuringReply ?? 0), 0) },
});
const report = {
  kind: 'reply-latency', size, turns, warmUp: warm ? warmUp : 'off', model: stub ? `stub (${stubMs} ms)` : model, worker: worker ? `on (${jobMs} ms jobs, ${jobs} ran)` : 'off',
  seedMs, cold: view(done.slice(0, 1)), warm: view(done.slice(1)),
};
console.log(JSON.stringify(report, null, 2));
if (out) writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
if (record) console.log(`recorded ${appendResult(backendDir, { label: record, ...report }).id}`);

await quietly(() => app.close());
closeDatabase();
cleanup();
process.exit(0);
