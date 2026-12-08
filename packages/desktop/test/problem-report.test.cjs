// REPORT-01: Help › Report a Problem… (⌥⌘B) opens the report in the window; the log it offers is the last 10 minutes only.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openLog, recentLogLines } = require('../src/local-runtime.cjs');

test('the log for a report is the last 10 minutes, newest kept, long lines cut', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'girru-report-log-'));
  const file = path.join(dir, 'backend.log');
  const now = Date.parse('2026-12-06T10:00:00.000Z');
  const at = m => new Date(now - m * 60_000).toISOString();
  fs.writeFileSync(file, [`${at(30)} old line`, `${at(9)} recent line`, 'no timestamp', `${at(1)} ${'x'.repeat(900)}`].join('\n') + '\n');
  const lines = recentLogLines(file, { now });
  assert.equal(lines.length, 2);
  assert.match(lines[0], /recent line$/);
  assert.equal(lines[1].length, 400);
  assert.deepEqual(recentLogLines(path.join(dir, 'missing.log'), { now }), []);
  const log = openLog(path.join(dir, 'fresh.log')); log.write('written now'); log.close();
  assert.match(recentLogLines(path.join(dir, 'fresh.log'))[0], /written now$/);
});

test('the Help menu has Report a Problem… with ⌥⌘B, and only the main window may read the log', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.cjs'), 'utf8');
  assert.match(main, /label: desktopText\('desktop\.reportAProblem'\), accelerator: 'Alt\+CmdOrCtrl\+B', click: \(\) => navigate\('report'\)/);
  assert.match(main, /ipcMain\.handle\('dpro:problem-log', event => \{\n  if \(!fromAppPage\(event\)\) return null;/);
  const preload = fs.readFileSync(path.join(__dirname, '..', 'src', 'preload.cjs'), 'utf8');
  assert.match(preload, /'connect', 'report'\]\.includes\(destination\)/);
});
