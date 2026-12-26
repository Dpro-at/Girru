import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { randomBytes } from 'node:crypto';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'genvr-kept-')); process.env.AGENT_PLAYER_DATA_DIR = root; process.env.DATABASE_PATH = path.join(root, 'db.sqlite');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); process.env.MCP_SERVERS_DIR = path.join(root, 'mcp'); delete process.env.AGENT_EXEC_TOOLS;
const { getDatabase, closeDatabase } = await import('../src/db/database.ts'); const db = getDatabase(); await db.initialize();
db.prepare("INSERT INTO users(id,email,username,password_hash,role,status) VALUES('owner','o@example.invalid','owner','fixture','owner','active')").run();
for (const id of ['one', 'two', 'gone']) db.prepare('INSERT INTO agents_config(id,name) VALUES(?,?)').run(id, id);
const { sql } = await import('../src/repositories/sql-steps.ts');
const { updateServer, enableServer, disableServer } = await import('../src/mcp-client/service.ts');
const { genvrLaunch, genvrMcpEntry, GENVR_ENTRY_HASHES, GENVR_MCP_DESCRIPTION } = await import('../src/mcp-client/bundled-genvr.ts');
const { pinnedEntryArgs } = await import('../src/mcp-client/pinned-entry.ts');
const { toolFingerprint, isMcpGrantBoundStep } = await import('../src/mcp-client/grant-binding.ts');
const { restoreGenvrGrantsStep, genvrUpdateLeftOff } = await import('../src/mcp-client/genvr-kept-grants.ts');
const { getServerRow } = await import('../src/mcp-client/store.ts');
test.after(() => { closeDatabase(); fs.rmSync(root, { recursive: true, force: true }); });

const reg = tool => `mcp__genvr-local__${tool}`;
const old = pinnedEntryArgs(genvrMcpEntry(), GENVR_ENTRY_HASHES[0]);
function server(args) {
  db.prepare("DELETE FROM mcp_servers WHERE name='genvr-local'").run(); db.prepare('DELETE FROM agent_tool_grants').run(); db.prepare('DELETE FROM mcp_grant_bindings').run(); db.prepare('DROP TABLE IF EXISTS app_settings').run();
  db.prepare("INSERT INTO mcp_servers(id,name,description,transport,command,args,env_names,header_names,enabled,launch_hash,generation) VALUES('s','genvr-local',?,'stdio',?,?,'[]','[]',1,'old','g1')").run(GENVR_MCP_DESCRIPTION, process.execPath, JSON.stringify(args));
}
function tools(list) {
  db.prepare("DELETE FROM mcp_server_tools WHERE server_id='s'").run(); const { generation } = db.prepare("SELECT generation FROM mcp_servers WHERE id='s'").get();
  for (const [name, description, annotations = null, asks = null] of list) {
    const fingerprint = toolFingerprint({ serverId: 's', generation, toolName: name, inputSchema: '{}', annotations, title: null, description });
    db.prepare("INSERT INTO mcp_server_tools(server_id,tool_name,registry_name,description,input_schema,annotations,requires_approval,fingerprint) VALUES('s',?,?,?,'{}',?,?,?)").run(name, reg(name), description, annotations, asks, fingerprint);
  }
}
function grant(agent, name, bound = true) {
  db.prepare("INSERT INTO agent_tool_grants(agent_id,tool_name,granted_by) VALUES(?,?,'owner')").run(agent, reg(name));
  const { fingerprint } = db.prepare('SELECT fingerprint FROM mcp_server_tools WHERE registry_name=?').get(reg(name));
  db.prepare("INSERT INTO mcp_grant_bindings(agent_id,tool_name,server_id,fingerprint) VALUES(?,?,'s',?)").run(agent, reg(name), bound ? fingerprint : 'stale');
}
const move = args => updateServer('s', { command: process.execPath, args }, 'owner');
const restore = async () => { const row = await getServerRow('s'); return sql().tx(() => restoreGenvrGrantsStep(row)); };
const granted = () => db.prepare('SELECT agent_id, tool_name FROM agent_tool_grants ORDER BY 1,2').all().map(r => `${r.agent_id}:${r.tool_name.split('__')[2]}`);
const READ = '{"readOnlyHint":true}';

test('an update keeps the grants and the "ask first" choices; new, gone, riskier and stale ones wait for the owner', async () => {
  server(old);
  tools([['cast', 'old text'], ['look', 'reads', READ], ['turned', 'reads', READ], ['removed', 'x'], ['stale', 'x'], ['quiet', 'reads', READ, 1]]);
  for (const t of ['cast', 'look', 'turned', 'removed']) grant('one', t); grant('one', 'stale', false); grant('two', 'cast'); grant('gone', 'cast');
  await move(genvrLaunch().args);
  assert.deepEqual(granted(), [], 'nothing is usable until the new tools are found');
  db.prepare("DELETE FROM agents_config WHERE id='gone'").run();
  tools([['cast', 'new text'], ['look', 'reads', READ], ['turned', 'changes things now'], ['stale', 'x'], ['quiet', 'reads', READ], ['added', 'new']]);
  assert.equal((await restore()).length, 3);
  assert.deepEqual(granted(), ['one:cast', 'one:look', 'two:cast']);
  assert.equal(await sql().read(isMcpGrantBoundStep('one', reg('cast'))), true, 'valid for the tool as it is now');
  assert.equal(db.prepare('SELECT requires_approval a FROM mcp_server_tools WHERE registry_name=?').get(reg('quiet')).a, 1);
  assert.deepEqual(await restore(), [], 'the note is used once');
});

test('a second update before the tools were found keeps the first note', async () => {
  server(old); tools([['cast', 'x']]); grant('one', 'cast');
  await move(genvrLaunch().args); db.prepare("UPDATE mcp_servers SET args=?, launch_hash='old2' WHERE id='s'").run(JSON.stringify(old)); await move(genvrLaunch().args);
  tools([['cast', 'x']]); await restore(); assert.deepEqual(granted(), ['one:cast']);
});

test('an update that was cut off is not taken for the owner switching GenVR off', async () => {
  server(old); tools([['cast', 'x']]); grant('one', 'cast');
  assert.equal(await genvrUpdateLeftOff('s'), false);
  await move(genvrLaunch().args); assert.equal(await genvrUpdateLeftOff('s'), true);
  await enableServer('s', { launchHash: (await getServerRow('s')).launch_hash }, 'owner'); assert.equal(await genvrUpdateLeftOff('s'), false);
  tools([['cast', 'x']]); await restore(); assert.deepEqual(granted(), ['one:cast'], 'the grants are still kept');
  server(old); db.prepare("UPDATE mcp_servers SET enabled=0 WHERE id='s'").run(); tools([['cast', 'x']]);
  await move(genvrLaunch().args); assert.equal(await genvrUpdateLeftOff('s'), false, 'the owner had switched it off');
});

test('switching GenVR off after a cut-off update stays the owner\'s decision', async () => {
  server(old); tools([['cast', 'x']]); grant('one', 'cast'); await move(genvrLaunch().args);
  await disableServer('s'); assert.equal(await genvrUpdateLeftOff('s'), false, 'switched off without ever being on again');
  server(old); tools([['cast', 'x']]); grant('one', 'cast'); await move(genvrLaunch().args);
  await enableServer('s', { launchHash: (await getServerRow('s')).launch_hash }, 'owner'); await disableServer('s');
  assert.equal(await genvrUpdateLeftOff('s'), false, 'switched on, then off');
  tools([['cast', 'x']]); await restore(); assert.deepEqual(granted(), ['one:cast'], 'the tool grants are still kept');
});

test('a launch that is not one of ours keeps nothing', async () => {
  for (const args of [pinnedEntryArgs(genvrMcpEntry(), '0'.repeat(64)), [...old, '--inspect']]) {
    server(args); tools([['cast', 'x']]); grant('one', 'cast');
    await move(genvrLaunch().args); tools([['cast', 'x']]);
    assert.deepEqual(await restore(), []); assert.deepEqual(granted(), []);
  }
});
