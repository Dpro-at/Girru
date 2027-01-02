// SCREEN-SWITCH-01: the Mac package carries the screen helper where the backend looks for it, built from the source here.
const test = require('node:test'); const assert = require('node:assert/strict'); const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const { stageScreenHelper } = require('../scripts/stage-payload.cjs');
test('the helper is built from the backend source into backend/native/bin and can run', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'helper-stage-')); let call;
  try {
    const at = stageScreenHelper('/repo/backend', dir, (cmd, args) => { call = [cmd, args]; fs.writeFileSync(args.at(-1), 'x'); });
    assert.equal(at, path.join(dir, 'native', 'bin', 'girru-screen-helper'));
    assert.equal(call[0], 'swiftc'); assert.ok(call[1].includes(path.join('/repo/backend', 'native', 'macos', 'screen-helper.swift')));
    assert.match(call[1][call[1].indexOf('-target') + 1], /^(arm64|x86_64)-apple-macos12\.0$/);
    if (process.platform !== 'win32') assert.ok(fs.statSync(at).mode & 0o111);
    // Same place as screenHelperPath() in the packaged backend.
    assert.match(fs.readFileSync(path.join(__dirname, '../../backend/src/tools/desktop/screen-agent.ts'), 'utf8'), /'\.\.', '\.\.', '\.\.', 'native', 'bin', 'girru-screen-helper'/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
