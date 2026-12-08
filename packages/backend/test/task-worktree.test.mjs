// Agents never change the running Girru program's own source folder: a task on it works in a git worktree
// outside it; a non-git app folder is refused; child processes never start inside the app folder.
// Run: npx tsx --test test/task-worktree.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';

const base = realpathSync(mkdtempSync(join(tmpdir(), 'ap-task-worktree-')));
const app = join(base, 'girru-app');
const trees = join(base, 'worktrees');
const other = join(base, 'other-project');
mkdirSync(app, { recursive: true });
mkdirSync(other, { recursive: true });
mkdirSync(join(base, 'data', '.data'), { recursive: true });
process.chdir(join(base, 'data'));
process.env.DATABASE_PATH = join(base, 'data', '.data', 'agent-player.db');
process.env.GIRRU_APP_ROOT = app;
process.env.GIRRU_WORKTREES_DIR = trees;

const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));
const git = (...args) => execFileSync('git', args, { env, encoding: 'utf8' }).trim();
git('-C', app, 'init', '-q');
git('-C', app, 'config', 'user.email', 'test@example.invalid');
git('-C', app, 'config', 'user.name', 'Test');
mkdirSync(join(app, 'src'));
writeFileSync(join(app, 'src', 'index.txt'), 'hello\n');
git('-C', app, 'add', '.');
git('-C', app, 'commit', '-q', '-m', 'init');

const { workFolderFor, existingWorkFolderFor, APP_FOLDER_REFUSAL } = await import('../src/services/task-worktree.ts');
const { overlapsRunningApp, appSourceRoot } = await import('../src/config/backend-root.ts');
const { safeChildCwd } = await import('../src/tools/exec-policy.ts');

test.after(() => rmSync(base, { recursive: true, force: true }));

const CONV = 'a1b2c3d4-e5f6-7890-abcd-ef0123456789';

test('the app root comes from GIRRU_APP_ROOT and overlap works both ways', () => {
  assert.equal(appSourceRoot(), app);
  assert.equal(overlapsRunningApp(app), true);
  assert.equal(overlapsRunningApp(join(app, 'src')), true);
  assert.equal(overlapsRunningApp(base), true, 'a folder that holds the app overlaps it');
  assert.equal(overlapsRunningApp(other), false);
  assert.equal(overlapsRunningApp(join(app, 'src', 'not-yet', 'file.txt')), true, 'a path that does not exist yet');
});

test('the app checkout becomes a task worktree on its own branch, reused on the next call', async () => {
  const first = await workFolderFor(app, CONV);
  assert.equal(first, join(trees, `${basename(app)}-a1b2c3d4`));
  assert.ok(existsSync(join(first, 'src', 'index.txt')));
  assert.equal(git('-C', first, 'rev-parse', '--abbrev-ref', 'HEAD'), 'task/a1b2c3d4');
  assert.equal(git('-C', first, 'rev-parse', 'HEAD'), git('-C', app, 'rev-parse', 'HEAD'));
  assert.equal(overlapsRunningApp(first), false);
  const again = await workFolderFor(app, CONV);
  assert.equal(again, first);
  assert.equal(git('-C', app, 'worktree', 'list').split('\n').length, 2, 'no second worktree');
  // A subfolder of the app maps to the same subfolder in the worktree.
  assert.equal(await workFolderFor(join(app, 'src'), CONV), join(first, 'src'));
});

test('the read-only lookup never makes a task copy: the folder itself until one exists, then the copy', async () => {
  const KEY = 'f0e1d2c3-0000-4000-8000-000000000000';
  const dest = join(trees, `${basename(app)}-f0e1d2c3`);
  assert.equal(await existingWorkFolderFor(app, KEY), app);
  assert.equal(await existingWorkFolderFor(join(app, 'src'), KEY), join(app, 'src'));
  assert.equal(existsSync(dest), false, 'nothing was made');
  assert.equal(git('-C', app, 'branch', '--list', 'task/f0e1d2c3'), '', 'no branch either');
  const made = await workFolderFor(app, KEY);
  assert.equal(made, dest);
  assert.equal(await existingWorkFolderFor(app, KEY), dest);
  assert.equal(await existingWorkFolderFor(join(app, 'src'), KEY), join(dest, 'src'));
  assert.equal(await existingWorkFolderFor(other, KEY), other, 'an unrelated folder is unchanged');
  // A folder in the task copy's place that is not that worktree is never used.
  const fake = join(trees, `${basename(app)}-0badc0de`);
  mkdirSync(fake, { recursive: true });
  assert.equal(await existingWorkFolderFor(app, '0badc0de-1111'), app);
});

test('an unrelated folder is returned unchanged', async () => {
  assert.equal(await workFolderFor(other, CONV), other);
});

test('a non-git app folder is refused with a plain message', async () => {
  const plain = join(base, 'plain-app');
  mkdirSync(plain);
  process.env.GIRRU_APP_ROOT = plain;
  try {
    await assert.rejects(workFolderFor(plain, CONV), (e) => e.message === APP_FOLDER_REFUSAL);
  } finally { process.env.GIRRU_APP_ROOT = app; }
});

test('safeChildCwd refuses the app folder and accepts the task worktree', async () => {
  assert.throws(() => safeChildCwd(app), /running Girru app/);
  assert.throws(() => safeChildCwd(join(app, 'src')), /running Girru app/);
  assert.throws(() => safeChildCwd(base), /running Girru app/);
  const wt = await workFolderFor(app, CONV);
  assert.equal(safeChildCwd(wt), wt);
  assert.equal(safeChildCwd(other), other);
});
