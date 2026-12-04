// APP-UPDATE-CHAT-01: "update Girru" from the chat. The agent reads what is new; updating always waits for the owner.
// Run: node --import tsx --test test/app-update-chat.test.mjs (no network, no real app: the channel is a stub).
import test from 'node:test';
import assert from 'node:assert/strict';

const tools = await import('../src/tools/app-update.ts');
const { APPROVAL_REQUIRED_TOOLS } = await import('../src/tools/approvals.ts');
const { approvalAsk } = await import('../src/tools/approval-ask.ts');
const { DEFAULT_AGENT_TOOLS } = await import('../src/tools/grants.ts');
const { girruUpdateCheckTool: check, girruUpdateInstallTool: install, setAppUpdateChannelForTests: useChannel } = tools;
const textOf = r => r.content.map(c => c.text).join('\n');

test.afterEach(() => useChannel(undefined));

test('updating waits for the owner every time; reading what is new does not', () => {
  assert.equal(APPROVAL_REQUIRED_TOOLS.girru_update_install, 'other', 'no permission mode lifts it');
  assert.equal(APPROVAL_REQUIRED_TOOLS.girru_update_check, undefined);
  assert.deepEqual(approvalAsk('girru_update_install', 'other'), { summary: 'An agent wants to update Girru to the new version. Nothing runs until you answer.', question: 'Back up and update Girru now?' });
  for (const name of ['girru_update_check', 'girru_update_install']) assert.ok(DEFAULT_AGENT_TOOLS.includes(name), name);
});

test('outside the installed app both tools say so and change nothing', async () => {
  useChannel(null);
  for (const tool of [check, install]) {
    const r = await tool.execute({ version: '1.4.9' });
    assert.equal(r.error, 'unavailable');
    assert.match(textOf(r), /only in the installed Girru app/);
  }
});

test('check tells the new version and its notes as data, and how to go on', async () => {
  const asked = [];
  useChannel(async op => { asked.push(op); return { current: '1.4.8', error: null, update: { version: '1.4.9', publishedAt: '2026-12-04', notes: 'Tasks tab in the chat side panel.', canInstall: true } }; });
  const r = await check.execute({});
  assert.deepEqual(asked, ['check']);
  assert.equal(r.error, undefined);
  assert.match(textOf(r), /Girru 1\.4\.9 is out \(this computer has 1\.4\.8\)/);
  assert.match(textOf(r), /<<<\nTasks tab in the chat side panel\.\n>>>/);
  assert.match(textOf(r), /girru_update_install/);
  assert.deepEqual(r.data.update, { version: '1.4.9', publishedAt: '2026-12-04', canInstall: true });
});

test('check when up to date, or when the computer cannot install by itself', async () => {
  useChannel(async () => ({ current: '1.4.9', error: null, update: null }));
  assert.match(textOf(await check.execute({})), /Girru 1\.4\.9 is up to date/);
  useChannel(async () => ({ current: '1.4.8', error: null, update: { version: '1.4.9', notes: '', canInstall: false } }));
  const r = await check.execute({});
  assert.match(textOf(r), /No notes were published/);
  assert.match(textOf(r), /cannot install it by itself/);
});

test('install sends the version the owner agreed to, and refuses a bad one before asking the app', async () => {
  const asked = [];
  useChannel(async (op, version) => { asked.push([op, version]); return { started: true, version }; });
  assert.equal((await install.execute({ version: 'latest' })).error, 'invalid_version');
  assert.deepEqual(asked, []);
  const r = await install.execute({ version: 'v1.4.9' });
  assert.deepEqual(asked, [['install', '1.4.9']]);
  assert.equal(r.data.started, true);
  assert.match(textOf(r), /Updating Girru to 1\.4\.9/);
});

test('install explains what the app refused', async () => {
  for (const [code, words] of [['update_changed', /changed since you looked/], ['update_none', /up to date/], ['update_busy', /already checking or updating/], ['update_manual', /download it from the releases page/], ['something_else', /Could not reach the Girru app/]]) {
    useChannel(async () => { throw new Error(code); });
    const r = await install.execute({ version: '1.4.9' });
    assert.equal(r.error, 'not_started', code);
    assert.match(textOf(r), words, code);
  }
});
