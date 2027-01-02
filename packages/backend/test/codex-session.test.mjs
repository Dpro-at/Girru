/** NATIVE-SESSIONS step 5: one Codex conversation over one connection. An invented app-server; no account, no model, no network. */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { CodexSession, codexSessionArgs, newPart } from '../src/services/codex-session.ts';

const root = mkdtempSync(join(tmpdir(), 'codex-session-')); after(() => rmSync(root, { recursive: true, force: true }));
const T = 'thread-1', tick = () => new Promise((r) => setImmediate(r));

/** A session whose other side is this test: `sent` holds what Girru wrote, `say` is what Codex answers. */
function pair({ config = {}, start = {}, status = [], onTurn } = {}) {
  const sent = [], say = (row) => session.feed(`${JSON.stringify(row)}\n`);
  const session = new CodexSession({ cwd: '/demo', write: (line) => { const m = JSON.parse(line); sent.push(m); queueMicrotask(() => answer(m)); } });
  const answer = (m) => {
    if (m.method === 'initialize') say({ id: m.id, result: {} });
    if (m.method === 'config/read') say({ id: m.id, result: { config } });
    if (m.method === 'thread/start') say({ id: m.id, result: { thread: { id: T }, modelProvider: 'openai', approvalPolicy: 'never', sandbox: { type: 'readOnly', networkAccess: false }, ...start } });
    if (m.method === 'mcpServerStatus/list') say({ id: m.id, result: { data: status, nextCursor: null } });
    if (m.method === 'turn/start') onTurn?.(m, say);
  };
  const event = (method, turnId, more = {}) => say({ method, params: { threadId: T, turnId, ...more } });
  return { session, sent, say, event,
    text: (turnId, text) => event('item/completed', turnId, { item: { type: 'agentMessage', id: 'i', text } }),
    tokens: (turnId, inputTokens, cachedInputTokens, outputTokens) => event('thread/tokenUsage/updated', turnId, { tokenUsage: { total: { inputTokens, cachedInputTokens, outputTokens } } }),
    finish: (id, status = 'completed', error = null) => say({ method: 'turn/completed', params: { threadId: T, turn: { id, status, error } } }) };
}
const started = (m, say, id) => say({ id: m.id, result: { turn: { id } } });

test('before the first message every MCP server of the person is off by name, and that is checked', async () => {
  const ok = pair({ config: { mcp_servers: { one: {}, 'odd.name': {} } }, status: [{ name: 'one', runtimeStatus: 'disabled' }, { name: 'odd.name', runtimeStatus: 'disabled' }] });
  await ok.session.open();
  const start = ok.sent.find((m) => m.method === 'thread/start').params;
  assert.deepEqual(start.config, { mcp_servers: { one: { enabled: false }, 'odd.name': { enabled: false } } });
  assert.equal(start.sandbox, 'read-only'); assert.equal(start.approvalPolicy, 'never'); assert.equal(start.ephemeral, true);
  for (const unsafe of [
    { status: [{ name: 'surprise', runtimeStatus: 'connected' }] }, { status: [{ name: 'unknown state', runtimeStatus: null }] },
    { start: { sandbox: { type: 'dangerFullAccess' } } }, { start: { sandbox: { type: 'readOnly', networkAccess: true } } }, { start: { approvalPolicy: 'on-request' } },
    { start: { modelProvider: 'other' } }, { config: { notify: ['/bin/x'] } }, { config: { developer_instructions: 'x' } }, { config: null },
  ]) { const p = pair(unsafe); await assert.rejects(p.session.open(), /codex_session_unsafe/, JSON.stringify(unsafe)); assert.ok(!p.sent.some((m) => m.method === 'turn/start')); }
});

test('two turns keep one conversation; usage is the difference, a repeated, late or missing count changes nothing', async () => {
  let n = 0; const p = pair({ onTurn: (m, say) => started(m, say, `turn-${++n}`) }); await p.session.open();
  const used = [], turn = (text) => p.session.turn(text, [], (u) => used.push(u));
  let reply = turn('first'); await tick();
  p.tokens('turn-1', 1000, 200, 10); p.tokens('turn-1', 1000, 200, 10); p.text('turn-1', 'A'); p.finish('turn-1');
  assert.equal(await reply, 'A');
  reply = turn('second'); await tick();
  p.tokens('turn-2', 1200, 300, 15); p.tokens('turn-2', 1000, 200, 10); p.text('turn-2', 'B'); p.finish('turn-2');
  assert.equal(await reply, 'B');
  reply = turn('third'); await tick(); p.text('turn-3', 'C'); p.finish('turn-3'); assert.equal(await reply, 'C');
  assert.deepEqual(used, [{ tokensIn: 800, tokensCached: 200, tokensOut: 10 }, { tokensIn: 100, tokensCached: 100, tokensOut: 5 }], 'the third turn reported nothing, so nothing is claimed');
  assert.deepEqual(p.sent.filter((m) => m.method === 'turn/start').map((m) => [m.params.threadId, m.params.input[0].text]), [[T, 'first'], [T, 'second'], [T, 'third']]);
  assert.equal(p.sent.filter((m) => m.method === 'thread/start').length, 1);
});

test('only the end of this very turn settles it, also when it comes before the answer to start', async () => {
  const p = pair({ onTurn: (m, say) => {
    say({ method: 'turn/completed', params: { threadId: T, turn: { id: 'older', status: 'completed' } } });
    say({ method: 'item/completed', params: { threadId: T, turnId: 'older', item: { type: 'agentMessage', text: 'old' } } });
    say({ method: 'item/completed', params: { threadId: T, turnId: 'mine', item: { type: 'agentMessage', text: 'early' } } });
    started(m, say, 'mine');
  } }); await p.session.open();
  let settled = false; const reply = p.session.turn('x').then((t) => { settled = true; return t; }); await tick(); await tick();
  p.finish('older'); p.say({ method: 'turn/completed', params: { threadId: 'another thread', turn: { id: 'mine', status: 'completed' } } }); await tick();
  assert.equal(settled, false); p.finish('mine'); assert.equal(await reply, 'early');
});

test('whatever Codex asks for is refused, and work of its own ends the reply', async () => {
  const p = pair({ onTurn: (m, say) => started(m, say, 't') }); await p.session.open(); const reply = p.session.turn('x'); await tick();
  p.say({ id: 'a', method: 'item/commandExecution/requestApproval', params: {} }); p.say({ id: 'b', method: 'item/fileChange/requestApproval', params: {} });
  p.say({ id: 'c', method: 'item/permissions/requestApproval', params: {} }); p.say({ id: 'd', method: 'something/new', params: {} });
  const back = Object.fromEntries(p.sent.filter((m) => 'abcd'.includes(m.id)).map((m) => [m.id, m]));
  assert.equal(back.a.result.decision, 'decline'); assert.equal(back.b.result.decision, 'decline'); assert.ok(back.c.error && !back.c.result); assert.ok(back.d.error && !back.d.result);
  p.event('item/started', 't', { item: { type: 'mcpToolCall', id: 'm' } }); await assert.rejects(reply, /cli_failed/);
  await assert.rejects(p.session.turn('again'), /cli_failed/);
});

test('a turn that did not end well is an error once; nothing is sent again and no further turn starts', async () => {
  const cases = [
    [(p) => p.finish('t', 'failed', { codexErrorInfo: 'usageLimitExceeded' }), 'cli_usage_limit'], [(p) => p.finish('t', 'interrupted'), 'cli_failed'],
    [(p) => p.finish('t'), 'cli_failed'], [(p) => p.event('error', 't', { willRetry: false, error: { codexErrorInfo: 'other' } }), 'cli_failed'],
    [(p) => p.session.fail(Error('cli_exit_9')), 'cli_exit_9'], [(p) => p.session.feed('not json\n'), 'cli_failed'],
  ];
  for (const [end, code] of cases) {
    const p = pair({ onTurn: (m, say) => started(m, say, 't') }); await p.session.open(); const reply = p.session.turn('x'); await tick(); end(p);
    await assert.rejects(reply, (e) => e.message === code, code); await assert.rejects(p.session.turn('y')); assert.equal(p.sent.filter((m) => m.method === 'turn/start').length, 1);
  }
  const p = pair({ onTurn: (m, say) => started(m, say, 't') }); await p.session.open(); const reply = p.session.turn('x'); await tick();
  p.event('error', 't', { willRetry: true, error: {} }); p.text('t', 'fine'); p.finish('t'); assert.equal(await reply, 'fine');
});

test('a step sends only what is new', () => {
  assert.equal(newPart('', 'all'), 'all'); assert.equal(newPart('all', 'all and more'), ' and more'); assert.equal(newPart('all', 'other'), 'other');
  assert.ok(codexSessionArgs().join(' ').includes('--disable shell_tool'));
});

test('a whole reply: one program start for three steps, nothing starts with the switch off, unsafe settings fall back, a broken step does not', { skip: process.platform === 'win32' }, async () => {
  const home = join(root, 'home'), work = join(root, 'work'), log = join(root, 'starts'); mkdirSync(join(home, '.local', 'bin'), { recursive: true }); mkdirSync(work);
  writeFileSync(join(home, '.local', 'bin', 'codex'), `#!${process.execPath}
const fs=require('fs');fs.appendFileSync(${JSON.stringify(log)},process.argv[2]+'\\n');let n=0;const say=r=>process.stdout.write(JSON.stringify(r)+'\\n');
require('readline').createInterface({input:process.stdin}).on('line',l=>{const m=JSON.parse(l);const mode=fs.readFileSync(${JSON.stringify(join(root, 'mode'))},'utf8');
if(m.method==='initialize')say({id:m.id,result:{}});if(m.method==='config/read')say({id:m.id,result:{config:{}}});
if(m.method==='thread/start')say({id:m.id,result:{thread:{id:'t'},modelProvider:'openai',approvalPolicy:'never',sandbox:{type:mode==='unsafe'?'dangerFullAccess':'readOnly',networkAccess:false}}});
if(m.method==='mcpServerStatus/list')say({id:m.id,result:{data:[],nextCursor:null}});
if(m.method==='turn/start'){const id='u'+(++n);say({id:m.id,result:{turn:{id}}});if(mode==='dies')process.exit(7);if(mode==='hangs')return;say({method:'item/completed',params:{threadId:'t',turnId:id,item:{type:'agentMessage',text:n+':'+m.params.input[0].text}}});say({method:'turn/completed',params:{threadId:'t',turn:{id,status:'completed'}}});}});`, { mode: 0o700 });
  const run = async (mode, code, flag = '1') => {
    writeFileSync(join(root, 'mode'), mode); rmSync(log, { force: true });
    const { stdout } = await promisify(execFile)(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', `const {openCodexReply}=await import(${JSON.stringify(new URL('../src/services/codex-reply.ts', import.meta.url).href)});const {stopSubscriptionProcesses}=await import(${JSON.stringify(new URL('../src/services/subscription-chat.ts', import.meta.url).href)});const c=new AbortController();const open=()=>openCodexReply('subscription:codex',${JSON.stringify(work)},c.signal);let out;${code};await stopSubscriptionProcesses();console.log('OUT'+JSON.stringify(out));`],
      { env: { PATH: process.env.PATH, HOME: home, DPRO_SUBSCRIPTION_CHAT: '1', GIRRU_CODEX_SESSION: flag, AGENT_PLAYER_DATA_DIR: join(root, '.data'), DATABASE_PATH: join(root, '.data', 'x.db') }, timeout: 40000 });
    return { out: JSON.parse(stdout.split('OUT')[1]), starts: existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').length : 0 };
  };
  const steps = 'const r=await open();out=r&&[await r.step("a"),await r.step("ab"),await r.step("abc")];await r?.end()';
  const failing = 'const r=await open();try{await r.step("a");out="no error"}catch(e){out=[e.message]}try{await r.step("ab");out.push("went on")}catch(e){out.push("stopped")}await r.end()';
  const [good, off, unsafe] = [await run('good', steps), await run('good', steps, '0'), await run('unsafe', steps)];
  assert.deepEqual(good, { out: ['1:a', '2:b', '3:c'], starts: 1 }); assert.deepEqual(off, { out: null, starts: 0 }); assert.deepEqual(unsafe, { out: null, starts: 1 });
  assert.deepEqual(await run('dies', failing), { out: ['cli_exit_7', 'stopped'], starts: 1 });
  assert.deepEqual(await run('hangs', `setTimeout(()=>c.abort(),600);${failing}`), { out: ['cancelled', 'stopped'], starts: 1 });
});
