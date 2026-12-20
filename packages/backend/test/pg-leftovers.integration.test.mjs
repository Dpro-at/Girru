// B2.2d-6: the leftovers scenario (test/fixtures/pg-leftovers-scenario.mjs)
// on PostgreSQL: resolveToolUser reads users and the extension runner
// reads/writes extension_configs on PostgreSQL, where those tables live;
// Q-33 (B2.2d-7b): no extension loads on PostgreSQL and enable/install answer 409.
// Runs ONLY when AGENT_PLAYER_PG_TEST_URL names a THROWAWAY database on
// 127.0.0.1 that the PostgreSQL runner has already migrated (it writes test
// rows and never cleans up: drop the database afterwards). Otherwise every
// test skips. scripts/pg/integration.sh runs it.
//
// The SQLite file (a temp file, never the real .data) is watched: any
// users / extension_configs statement that reaches SQLite fails the last test.
import { watchSqlitePrepare } from './fixtures/watch-sqlite-prepare.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { leftoversScenario } from './fixtures/pg-leftovers-scenario.mjs';

const URL_ = process.env.AGENT_PLAYER_PG_TEST_URL;
const skip = URL_ ? false : 'AGENT_PLAYER_PG_TEST_URL is not set (PostgreSQL integration test)';
const sqliteHits = [];

let ctx = {};
let dir;
let closeAll = async () => {};
if (URL_) {
  dir = mkdtempSync(join(tmpdir(), 'ap-pg-leftovers-'));
  mkdirSync(join(dir, '.data'), { recursive: true });
  process.chdir(dir);
  process.env.HOME = dir;
  // SQLite still backs the modules that are not ported yet: a temp file, never the real .data.
  process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
  process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
  process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
  process.env.AGENT_PLAYER_DB = 'postgres';
  process.env.AGENT_PLAYER_PG_URL = URL_;
  delete process.env.EXTENSIONS_DISABLED;

  const quiet = { log: console.log, info: console.info, warn: console.warn };
  console.log = () => {}; console.info = () => {}; console.warn = () => {};
  const { getDatabase, closeDatabase } = await import('../src/db/database.ts');
  await getDatabase({ path: process.env.DATABASE_PATH }).initialize(); // B2.2d-17: an explicit temp SQLite file, watched for strays
  watchSqlitePrepare(getDatabase().getDb(), sql => {
    if (/\b(users|extension_configs)\b/i.test(String(sql))) sqliteHits.push(String(sql).replace(/\s+/g, ' ').slice(0, 120));
  });
  const pool = await import('../src/db/pg/pool.ts');
  ctx = {
    q: (await import('../src/repositories/sql-steps.ts')).q,
    tools: await import('../src/tools/credentials/credentials-save.ts'),
    Runner: (await import('../src/plugins/extension-runner.ts')).ExtensionRunner,
    Fastify: (await import('fastify')).default,
    extDir: join(dir, 'extensions'),
    routes: {
      registerAuthGate: (await import('../src/auth/auth-gate.ts')).registerAuthGate,
      generateToken: (await import('../src/auth/jwt.ts')).generateToken,
      extensionsRoutes: (await import('../src/api/routes/extensions.ts')).extensionsRoutes,
      marketplaceRoutes: (await import('../src/api/routes/marketplace.ts')).marketplaceRoutes,
    },
  };
  closeAll = async () => {
    Object.assign(console, quiet);
    await pool.closePgPool();
    closeDatabase();
  };
}

leftoversScenario(test, () => ctx, { tag: randomBytes(4).toString('hex'), skip, driver: 'postgres' });

test('no users / extension_configs statement reached SQLite', { skip }, () => {
  assert.deepEqual(sqliteHits, []);
});

test.after(async () => {
  await closeAll();
  if (dir) {
    process.chdir('/');
    rmSync(dir, { recursive: true, force: true });
  }
});
