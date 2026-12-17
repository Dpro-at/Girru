import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { helperCommand, screenHelperPath, screenAgentTool, stopScreenHelper } from '../src/tools/desktop/screen-agent.ts';
import { isExecClassTool } from '../src/tools/exec-policy.ts';

test('screen_agent is an exec-class tool', () => {
  assert.equal(isExecClassTool('screen_agent'), true);
  assert.equal(screenAgentTool.execClass, true);
});

test('commands are built only from known actions with what each needs', () => {
  assert.deepEqual(helperCommand({ action: 'press', id: 4 }), { cmd: { cmd: 'press', id: 4 } });
  assert.deepEqual(helperCommand({ action: 'press', id: 4, dry_run: true }), { cmd: { cmd: 'press', id: 4, dry_run: true } });
  assert.deepEqual(helperCommand({ action: 'set_text', id: 2, text: 'lofi', submit: true }),
    { cmd: { cmd: 'set_text', id: 2, text: 'lofi', submit: true } });
  assert.deepEqual(helperCommand({ action: 'elements', app: 'Safari', max: 999 }), { cmd: { cmd: 'elements', app: 'Safari', max: 200 } });
  assert.ok('error' in helperCommand({ action: 'press' }));
  assert.ok('error' in helperCommand({ action: 'rm -rf' }));
  assert.ok('error' in helperCommand({ action: 'open_url', url: 'file:///etc/passwd' }));
  assert.ok('error' in helperCommand({ action: 'open_url', url: 'javascript:alert(1)' }));
  // Reading actions never carry a dry-run flag; acting ones do when asked.
  assert.deepEqual(helperCommand({ action: 'apps', dry_run: true }), { cmd: { cmd: 'apps' } });
});

test('the helper path can be set by the desktop app', () => {
  assert.equal(screenHelperPath({ GIRRU_SCREEN_HELPER: '/x/helper' }), '/x/helper');
  assert.match(screenHelperPath({}), /native\/bin\/girru-screen-helper$/);
});

test('the tool refuses while exec tools are off', async () => {
  const before = process.env.AGENT_EXEC_TOOLS;
  delete process.env.AGENT_EXEC_TOOLS;
  try {
    const r = await screenAgentTool.execute({ action: 'apps' });
    assert.ok(r.error || /off|not allowed|disabled/i.test(r.content[0].text ?? ''));
  } finally {
    if (before !== undefined) process.env.AGENT_EXEC_TOOLS = before;
  }
});

test('the built helper answers and dry runs act on nothing', { skip: process.platform !== 'darwin' || !existsSync(screenHelperPath()) }, async () => {
  const before = process.env.AGENT_EXEC_TOOLS;
  process.env.AGENT_EXEC_TOOLS = 'true';
  try {
    const apps = await screenAgentTool.execute({ action: 'apps' });
    assert.match(apps.content[0].text, /Open apps:/);
    const dry = await screenAgentTool.execute({ action: 'key', keys: 'cmd+q', dry_run: true });
    assert.match(dry.content[0].text, /Dry run — would key cmd\+q/);
  } finally {
    stopScreenHelper();
    if (before === undefined) delete process.env.AGENT_EXEC_TOOLS; else process.env.AGENT_EXEC_TOOLS = before;
  }
});

test('coordinators never get screen_agent', async () => {
  const { COORDINATOR_DROPPED_TOOLS } = await import('../src/services/chat-run-context.ts');
  assert.equal(COORDINATOR_DROPPED_TOOLS.has('screen_agent'), true);
});
