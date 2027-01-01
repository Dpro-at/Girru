// ONLINE-SCHEDULES-01: with the work kept online on two computers, a scheduled task runs on ONE of them.
// Two real backends (one process each, their own throwaway database), a local folder as the server,
// invented rows. No network, no model, no real data.
// Run: node --import tsx --test test/online-schedules.test.mjs
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const backendDir = process.cwd();
const src = (p) => import(join(backendDir, 'src', p));
if (process.env.ONLINE_SCHEDULES_ROLE) await computer(process.env.ONLINE_SCHEDULES_ROLE, process.env.ONLINE_SCHEDULES_STEP);
else await tests();

/** One computer: its own folder and database; prints what it did as one JSON line. */
async function computer(name, step) {
  const root = process.env.ONLINE_SCHEDULES_DIR, home = join(root, name), file = join(home, '.data', 'main.db');
  mkdirSync(join(home, '.data', 'multi-agent'), { recursive: true });
  process.chdir(home);
  Object.assign(process.env, { HOME: home, AGENT_PLAYER_CONFIG_DIR: join(home, 'cli'), DATABASE_PATH: file, NODE_ENV: 'test',
    JWT_SECRET: randomBytes(64).toString('hex'), ENCRYPTION_KEY: randomBytes(32).toString('hex') });
  const say = console.log; console.log = console.info = console.warn = () => {};
  const key = Buffer.alloc(32, 7);
  const { localFolder } = await src('services/online/folder.ts');
  const { OnlineWorkspace, ONLINE_KEY } = await src('services/online/service.ts');
  const { bringFullCopy, sendFullCopy } = await src('services/online/full-copy.ts');
  const folder = () => localFolder(join(root, 'server'));
  if (step === 'join') await bringFullCopy(await folder(), key, file, name);
  const { getDatabase } = await src('db/database.ts');
  const db = getDatabase(); await db.initialize();
  const raw = db.getDb();
  const ws = new OnlineWorkspace({ db: () => raw, open: async () => { if (process.env.ONLINE_SCHEDULES_DOWN) throw new Error('down'); return folder(); }, storeKey: async () => 'cred', readKey: async () => Buffer.from(key), forgetKey: async () => {}, computerId: () => name, now: Date.now });
  const out = { chats: 0, reminders: 0, cron: 0, runs: 0 };
  if (step === 'first') {
    raw.prepare("INSERT INTO users (id, email, username, password_hash, role, status, email_verified) VALUES ('o','o@example.test','o','x','owner','active',1)").run();
    raw.prepare("INSERT INTO chat_sessions (id, user_id, title, model) VALUES ('c1','o','Daily','none')").run();
    raw.prepare("INSERT INTO chat_schedules (session_id, user_id, every, at_time, message, next_run) VALUES ('c1','o','day','08:00','Good morning','2020-01-01T08:00:00.000Z')").run();
    raw.prepare("INSERT INTO notification_schedules (id, user_id, title, schedule_type, schedule_time, next_fire_at) VALUES ('n1','o','Water the plants','daily','08:00','2020-01-01T08:00:00.000Z')").run();
    raw.prepare("INSERT INTO cron_jobs (id, name, cron_expression, action_type, action_data, enabled) VALUES ('j1','Every second','* * * * * *','execute-skill','{\"skillId\":\"none\",\"input\":{}}',1)").run();
    raw.prepare("INSERT INTO task_runs (id, task_id, agent_id, status, max_steps, max_duration_ms) VALUES ('r1','t1','a1','queued',5,1000)").run();
    await ws.turnOn('place', Buffer.from(key)); await ws.roundNow();
    await sendFullCopy(raw, await folder(), key);
  } else if (step === 'join') {
    raw.prepare("INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, 1) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .run(ONLINE_KEY, JSON.stringify({ placeId: 'place', computerId: name, keyCredentialId: 'cred', since: new Date().toISOString(), joined: true }));
    ws.resume(); await ws.roundNow();
    raw.prepare("INSERT INTO task_runs (id, task_id, agent_id, status, max_steps, max_duration_ms) VALUES ('r2','t2','a1','queued',5,1000)").run();
  } else {
    ws.resume(); await ws.roundNow();
    if (step === 'take') { ws.runSchedulesHere(); await ws.roundNow(); }
    else if (step === 'run') {
      // Nothing is exchanged while the schedules are due: what one computer did is not known to the other yet.
      ws.stop();
      out.chats = await (await src('services/chat-schedules.ts')).runDueSchedules(async () => true);
      await (await src('services/notification-service.ts')).processScheduledNotifications();
      out.reminders = raw.prepare("SELECT COUNT(*) n FROM notifications WHERE title = 'Water the plants'").get().n;
      out.runs = (await (await src('services/task-runs.ts')).claimableRunIds()).join();
      const { CronEngine } = await src('scheduler/engine.ts');
      const engine = new CronEngine(); engine.on('job:executed', (r) => { if (r.jobId === 'j1') out.cron = 1; });
      await engine.start(); await new Promise(r => setTimeout(r, 2300)); await engine.stop();
    }
    if (ws.view().schedules) out.here = ws.view().schedules.here;
  }
  ws.stop(); say(JSON.stringify(out)); process.exit(0);
}

async function tests() {
  const { describe, test, after } = await import('node:test');
  const { default: assert } = await import('node:assert/strict');
  const { spawn } = await import('node:child_process');
  const dirs = []; after(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });
  const world = () => { const d = mkdtempSync(join(tmpdir(), 'ap-online-sch-')); dirs.push(d); mkdirSync(join(d, 'server')); return d; };
  const go = (dir, role, step, env = {}) => new Promise((ok, no) => {
    const p = spawn(process.execPath, ['--import', 'tsx', fileURLToPath(import.meta.url)], { cwd: backendDir, env: { ...process.env, NODE_TEST_CONTEXT: '', ONLINE_SCHEDULES_ROLE: role, ONLINE_SCHEDULES_STEP: step, ONLINE_SCHEDULES_DIR: dir, ...env } });
    let out = '', err = ''; p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { err += d; });
    p.on('close', () => { try { ok(JSON.parse(out.trim().split('\n').at(-1))); } catch { no(new Error(`${role} ${step}: ${out} ${err}`.slice(-3000))); } });
  });
  const total = (a, b) => ({ chats: a.chats + b.chats, reminders: a.reminders + b.reminders, cron: a.cron + b.cron });

  // Every test has its own folder, so they run side by side.
  describe('one computer runs the schedules', { concurrency: 3 }, () => {
  test('two computers, one schedule: it runs once', async () => {
    const d = world();
    await go(d, 'mac', 'first'); await go(d, 'book', 'join');
    const [mac, book] = [await go(d, 'mac', 'run'), await go(d, 'book', 'run', { ONLINE_SCHEDULES_DOWN: '1' })];
    assert.deepEqual(total(mac, book), { chats: 1, reminders: 1, cron: 1 }, JSON.stringify({ mac, book }));
    assert.deepEqual([mac.runs, book.runs], ['r1', 'r2'], 'an interrupted run goes on only where it was');
    assert.equal(mac.chats, 1, 'the first computer keeps running them');
  });

  test('the owner moves the schedules: the other computer runs them, the first one stops, also after it starts again', async () => {
    const d = world();
    await go(d, 'mac', 'first'); await go(d, 'book', 'join'); await go(d, 'book', 'take');
    const book = await go(d, 'book', 'run'), mac = await go(d, 'mac', 'run');
    assert.deepEqual({ here: mac.here, chats: mac.chats, cron: mac.cron }, { here: false, chats: 0, cron: 0 });
    assert.deepEqual({ here: book.here, chats: book.chats, cron: book.cron, reminders: book.reminders }, { here: true, chats: 1, cron: 1, reminders: 1 });
  });

  test('the server does not answer: the computer that runs the schedules goes on', async () => {
    const d = world();
    await go(d, 'mac', 'first');
    assert.equal((await go(d, 'mac', 'run', { ONLINE_SCHEDULES_DOWN: '1' })).chats, 1);
  });
  });
}
