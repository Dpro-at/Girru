// TEAM-ACCESS-01, once per session (2026-12-15): the team key opened by the Girru password stays in memory for the
// same owner and the same Girru account only, ends after 8 idle hours or 12 hours in all, and Lock ends it at once.
// Throwaway data folder, no network. Run: node --import tsx --test test/team-session-unlock.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const root = realpathSync(mkdtempSync(join(tmpdir(), 'team-unlock-')));
process.env.AGENT_PLAYER_DATA_DIR = root;
process.env.HOME = root;
process.env.DATABASE_PATH = join(root, 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
test.after(() => fs.rmSync(root, { recursive: true, force: true }));
const R = await import('../src/team/runtime.ts');

const owner = { kind: 'user', role: 'owner', userId: 'owner-sample' };
const key = { fingerprint: 'fp-sample' };
const t0 = Date.UTC(2026, 11, 15, 9);

test('nothing is kept before the password is typed', () => {
  R.lockTeam();
  assert.equal(R.sessionIdentity(owner, 'account-sample', t0), null);
});

test('the kept key serves the same owner and account, and each use keeps it alive', () => {
  R.keepForSession(owner, 'account-sample', key, t0);
  assert.equal(R.sessionIdentity(owner, 'account-sample', t0 + 60_000, true), key);
  assert.equal(R.sessionIdentity(owner, 'account-sample', t0 + R.SESSION_IDLE_MS), key, 'the change above moved the idle clock');
});

test('another account, a signed-out computer or another user never get it, and it is then forgotten', () => {
  R.keepForSession(owner, 'account-sample', key, t0);
  assert.equal(R.sessionIdentity(owner, 'account-other', t0), null);
  assert.equal(R.sessionIdentity(owner, 'account-sample', t0), null, 'forgotten after a mismatch');
  R.keepForSession(owner, 'account-sample', key, t0);
  assert.equal(R.sessionIdentity(owner, null, t0), null);
  R.keepForSession(owner, 'account-sample', key, t0);
  assert.equal(R.sessionIdentity({ ...owner, userId: 'someone-else' }, 'account-sample', t0), null);
});

test('reading the state never keeps it alive, and use never passes 12 hours', () => {
  R.keepForSession(owner, 'account-sample', key, t0);
  for (let t = t0; t < t0 + R.SESSION_IDLE_MS; t += 15_000 * 240) assert.equal(R.sessionIdentity(owner, 'account-sample', t), key);
  assert.equal(R.sessionIdentity(owner, 'account-sample', t0 + R.SESSION_IDLE_MS), null, 'page polling did not extend it');
  R.keepForSession(owner, 'account-sample', key, t0);
  for (let h = 1; h < 12; h++) assert.equal(R.sessionIdentity(owner, 'account-sample', t0 + h * 3_600_000, true), key);
  assert.equal(R.sessionIdentity(owner, 'account-sample', t0 + R.SESSION_MAX_MS, true), null, 'hard limit');
});

test('it ends after 8 idle hours and on Lock', () => {
  R.keepForSession(owner, 'account-sample', key, t0);
  assert.equal(R.sessionIdentity(owner, 'account-sample', t0 + R.SESSION_IDLE_MS), null);
  R.keepForSession(owner, 'account-sample', key, t0);
  assert.deepEqual(R.lockTeam(), { locked: true });
  assert.equal(R.sessionIdentity(owner, 'account-sample', t0 + 1), null);
});
