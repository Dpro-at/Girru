// DESKTOP-LOCK-PROFILE (Mac live check 2026-11-30): a test profile (GIRRU_PROFILE_DIR or
// --user-data-dir=) must be applied before the single-instance lock, so a trial app never holds
// the installed app's lock (the installed Girru then quit silently when opened).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('the profile folder is set before the single-instance lock is taken', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.cjs'), 'utf8');
  const setPath = src.indexOf("app.setPath('userData',profile)");
  const lock = src.indexOf('app.requestSingleInstanceLock()');
  assert.ok(setPath > 0 && lock > 0, 'both are in main.cjs');
  assert.ok(setPath < lock, 'setPath(userData) comes first');
});
