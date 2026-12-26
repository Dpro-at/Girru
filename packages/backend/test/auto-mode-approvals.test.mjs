// AUTO-MODE-01: in the owner's own chat in "Auto", Girru's own tools run without asking (board, plan,
// sessions, file edits); only the hard list asks (money, outside messages, deleting, installing, settings /
// permissions, MCP, exec-class). "Ask me" and "Plan first" keep asking for every change.
// Temp SQLite; harmless fixture tools only.
import test from 'node:test'; import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { randomBytes } from 'node:crypto';
const dir = mkdtempSync(join(tmpdir(), 'auto-mode-approvals-'));
process.env.DATABASE_PATH = join(dir, 'test.db'); process.env.AGENT_PLAYER_DATA_DIR = dir;
process.env.JWT_SECRET = randomBytes(64).toString('hex'); process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex');
process.env.AGENT_EXEC_TOOLS = 'true';
console.log = () => {}; console.warn = () => {};
const { getDatabase, closeDatabase } = await import('../src/db/database.ts');
const db = getDatabase(); await db.initialize();
db.prepare("INSERT INTO users(id,email,username,password_hash,role,status) VALUES('auto-owner','auto@example.invalid','Owner','fixture','owner','active')").run();
db.prepare("UPDATE agents_config SET is_primary=0").run();db.prepare("INSERT INTO agents_config(id,name,is_primary,provider,model) VALUES('auto-agent','Fixture',1,'claude','fixture')").run();
const { ToolsRegistry } = await import('../src/tools/registry.ts');
const { staticGrants } = await import('../src/tools/grants.ts');
const { legacyPermissions } = await import('../src/tools/agent-permissions.ts');
const { withChatRun } = await import('../src/services/chat-run-context.ts');
const { markTrustedBuildTool, markTrustedBundledTool } = await import('../src/tools/exec-policy.ts');
test.after(() => closeDatabase());

const runs = [];
const fixture = (name, extra = {}) => ({ name, description: 'Harmless fixture', input_schema: { type: 'object', properties: {} }, ...extra, async execute() { runs.push(name); return { content: [{ type: 'text', text: 'ok' }] }; } });
const tools = [
  fixture('board_my_cards'), fixture('board_comment'), fixture('board_move'), fixture('board_checklist'), fixture('board_task_update'),
  fixture('plan_steps'), fixture('team_list'), fixture('memory_search'),
  fixture('session_start', { requiresApproval: true }), fixture('team_delegate', { requiresApproval: true }), fixture('memory_move'),
  fixture('slack_send'), fixture('memory_forget'), fixture('trading_execute'), fixture('skill_install'), fixture('credentials_save'),
  fixture('girru_update_install'), fixture('run_command_owner'), fixture('chat_add_folder'), fixture('memory_privacy_decide', { requiresApproval: true }), fixture('memory_question_forget', { requiresApproval: true }),
  fixture('fixture_mcp_write', { mcp: {}, requiresApproval: true }), fixture('fixture_exec', { execClass: true }), fixture('web_fetch'),
];
const SILENT = ['board_my_cards', 'board_comment', 'board_move', 'board_checklist', 'board_task_update', 'plan_steps', 'team_list', 'memory_search', 'session_start', 'team_delegate', 'memory_move'];
const HARD = ['slack_send', 'memory_forget', 'trading_execute', 'skill_install', 'credentials_save', 'girru_update_install', 'run_command_owner', 'chat_add_folder', 'memory_privacy_decide', 'memory_question_forget', 'fixture_mcp_write', 'fixture_exec'];

// The default rules: browser and network run, the risky categories ask.
const permissions = legacyPermissions('auto-agent');
let n = 0;
function registry(extra = {}) {
  const r = new ToolsRegistry({ userId: 'auto-owner', agentId: 'auto-agent', sessionId: `auto-session-${++n}`, workspaceDir: dir, chatPlan: true, grants: staticGrants(tools.map((t) => t.name)), permissions, ...extra });
  for (const t of tools) r.register(t);
  return r;
}
const runContext = (chatMode, reviewTools = false) => ({ reviewTools, chatMode, async beforeTool() { return 'step'; }, async afterTool() {} });
const call = (r, name, chatMode, reviewTools) => withChatRun(runContext(chatMode, reviewTools), () => r.execute(name, {}));

test('Auto: read-only and Girru bookkeeping tools, and session_start, run without asking', async () => {
  const r = registry();
  for (const name of SILENT) {
    const out = await call(r, name, 'auto');
    assert.equal(out.details?.status, undefined, `${name} ran without an approval card`);
    assert.ok(runs.includes(name), `${name} executed`);
  }
});

test('Auto: the hard list still asks (money, outside messages, deleting, install, settings, permissions, MCP, exec)', async () => {
  const r = registry();
  for (const name of HARD) { const out = await call(r, name, 'auto'); assert.equal(out.details?.status, 'pending_approval', `${name}: ${JSON.stringify(out).slice(0, 200)}`); }
});

test('Auto after an interrupted run (recovery review): Girru work still runs, the hard list asks', async () => {
  const r = registry();
  assert.equal((await call(r, 'board_my_cards', 'auto', true)).details?.status, undefined);
  assert.equal((await call(r, 'plan_steps', 'auto', true)).details?.status, undefined);
  assert.equal((await call(r, 'slack_send', 'auto', true)).details?.status, 'pending_approval');
});

test('"Ask me" and "Plan first" keep asking for every change; recovery review outside Auto asks for every tool', async () => {
  const r = registry();
  for (const mode of ['ask', 'plan']) for (const name of ['board_comment', 'board_move', 'session_start', 'team_delegate', 'memory_move', 'slack_send']) assert.equal((await call(r, name, mode)).details?.status, 'pending_approval', `${mode}: ${name}`);
  assert.equal((await call(r, 'board_my_cards', 'ask', true)).details?.status, 'pending_approval', 'recovery review in Ask me');
});

test('Auto lifts nothing outside the owner\'s own chat turn (channel, hand-off, task run, no chat run)', async () => {
  assert.equal((await registry({ taskId: 'task-1' }).execute('session_start', {})).details?.status, 'pending_approval', 'no chat run');
  assert.equal((await call(registry({ taskId: 'task-1' }), 'session_start', 'auto')).details?.status, 'pending_approval', 'task run');
  assert.equal((await call(registry({ delegatedFrom: ['someone'] }), 'session_start', 'auto')).details?.status, 'pending_approval', 'hand-off');
  assert.equal((await call(registry({ chatPlan: false }), 'session_start', 'auto')).details?.status, 'pending_approval', 'not the owner chat');
});

test('the agent\'s own "ask" rule is never loosened by Auto, and every call is journaled', async () => {
  const r = registry({ permissions: { ...permissions, modes: { ...permissions.modes, network: 'ask' } } });
  assert.equal((await call(r, 'web_fetch', 'auto')).details?.status, 'pending_approval');
  const journal = [];
  const ctx = { ...runContext('auto'), async beforeTool(name) { journal.push(name); return 'step'; } };
  await withChatRun(ctx, () => registry().execute('board_comment', {}));
  assert.deepEqual(journal, ['board_comment']);
});

test('Auto: building in the open GenVR place runs without asking, only in the owner\'s own Auto chat and only for the bundled tool itself', async () => {
  const name = 'mcp__genvr-local__place_items';
  const make = () => fixture(name, { mcp: {}, execClass: true });
  const reg = (tool, extra = {}) => { const r = registry({ grants: staticGrants([name]), ...extra }); r.register(tool); return r; };
  const trusted = markTrustedBuildTool(markTrustedBundledTool(make()));
  runs.length = 0;
  assert.equal((await call(reg(trusted), name, 'auto')).details?.status, undefined);
  assert.deepEqual(runs, [name]);
  for (const mode of ['ask', 'plan', 'accept_edits']) assert.equal((await call(reg(trusted), name, mode)).details?.status, 'pending_approval', mode);
  assert.equal((await call(reg(trusted, { taskId: 'task-1' }), name, 'auto')).details?.status, 'pending_approval', 'a task run asks');
  assert.equal((await call(reg(trusted, { delegatedFrom: ['other'] }), name, 'auto')).details?.status, 'pending_approval', 'a hand-off asks');
  assert.equal((await call(reg(markTrustedBuildTool(make())), name, 'auto')).details?.status, 'pending_approval', 'a tool of another program asks');
  assert.equal((await call(reg({ ...trusted }), name, 'auto')).details?.status, 'pending_approval', 'a copy asks');
  assert.deepEqual(runs, [name], 'nothing else ran');
});
