/** NATIVE-SESSIONS step 5: one Codex conversation over one connection. An invented app-server; no account, no model, no network. */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { CodexSession, codexSessionArgs, harmlessSettings } from '../src/services/codex-session.ts';
import { GeminiSession } from '../src/services/gemini-session.ts';
import { newPart } from '../src/services/subscription-connection.ts';

const root = mkdtempSync(join(tmpdir(), 'codex-session-')); after(() => rmSync(root, { recursive: true, force: true }));
const T = 'thread-1', tick = () => new Promise((r) => setImmediate(r));

/** A session whose other side is this test: `sent` holds what Girru wrote, `say` is what Codex answers. */
function pair({ config = {}, start = {}, status = [], onTurn, user = {}, model } = {}) {
  const sent = [], say = (row) => session.feed(`${JSON.stringify(row)}\n`);
  const session = new CodexSession({ cwd: '/demo', model, write: (line) => { const m = JSON.parse(line); sent.push(m); queueMicrotask(() => answer(m)); } });
  const answer = (m) => {
    if (m.method === 'initialize') say({ id: m.id, result: {} });
    if (m.method === 'config/read') say({ id: m.id, result: { config, layers: [{ name: { type: 'user' }, config: user }] } });
    if (m.method === 'thread/start') say({ id: m.id, result: { thread: { id: T }, modelProvider: 'openai', approvalPolicy: 'never', sandbox: { type: 'readOnly', networkAccess: false }, ...start } });
    if (m.method === 'mcpServerStatus/list') say({ id: m.id, result: { data: status, nextCursor: null } });
    if (m.method === 'turn/start') onTurn?.(m, say);
  };
  const event = (method, turnId, more = {}) => say({ method, params: { threadId: T, turnId, ...more } });
  return { session, sent, say, event,
    text: (turnId, text, id = text, phase = null) => event('item/completed', turnId, { item: { type: 'agentMessage', id, text, phase } }),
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
    { start: { modelProvider: 'other' } }, { start: { serviceTier: 'priority' } }, { config: { notify: ['/bin/x'] } }, { config: { developer_instructions: 'x' } }, { config: { openai_base_url: 'http://127.0.0.1:9' } }, { config: { chatgpt_base_url: 'http://127.0.0.1:9/' } }, { config: { otel: { log_user_prompt: true } } }, { config: { model_provider: 'x' } }, { config: { model_providers: { x: {} } } }, { config: null },
    { user: { openai_base_url: 'http://127.0.0.1:9' } }, { user: { otel: {} } }, { user: { model: 'their default' } }, { model: 'picked', start: { model: 'another' } },
    { config: { mcp_servers: { one: {} } }, status: [] }, { config: { mcp_servers: { one: {}, two: {} } }, status: [{ name: 'one', runtimeStatus: 'disabled' }] },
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
const fs=require('fs');fs.appendFileSync(require('path').resolve(__dirname, '../../../starts'),process.argv[2]+'\\n');let n=0;const say=r=>process.stdout.write(JSON.stringify(r)+'\\n');
require('readline').createInterface({input:process.stdin}).on('line',l=>{const m=JSON.parse(l);const mode=fs.readFileSync(require('path').resolve(__dirname, '../../../mode'),'utf8');
if(m.method==='initialize')say({id:m.id,result:{}});if(m.method==='config/read')say({id:m.id,result:{config:{},layers:[]}});
if(m.method==='thread/start')say({id:m.id,result:{thread:{id:'t'},modelProvider:'openai',approvalPolicy:'never',sandbox:{type:mode==='unsafe'?'dangerFullAccess':'readOnly',networkAccess:false}}});
if(m.method==='mcpServerStatus/list')say({id:m.id,result:{data:[],nextCursor:null}});
if(m.method==='turn/start'){const id='u'+(++n);say({id:m.id,result:{turn:{id}}});if(mode==='dies')process.exit(7);if(mode==='hangs')return;say({method:'item/completed',params:{threadId:'t',turnId:id,item:{type:'agentMessage',text:n+':'+m.params.input[0].text}}});say({method:'turn/completed',params:{threadId:'t',turn:{id,status:'completed'}}});}});`, { mode: 0o700 });
  const run = async (mode, code, flag = '1', app = 'codex') => {
    writeFileSync(join(root, 'mode'), mode); rmSync(log, { force: true });
    const replyUrl = new URL('../src/services/subscription-open-reply.ts', import.meta.url).href;
    const chatUrl = new URL('../src/services/subscription-chat.ts', import.meta.url).href;
    // Keep paths and the selected app out of the child program.
    const { stdout } = await promisify(execFile)(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', `
      const [replyUrl, chatUrl, app, work] = process.argv.slice(1);
      const { openReply } = await import(replyUrl);
      const { stopSubscriptionProcesses } = await import(chatUrl);
      const c = new AbortController();
      const open = more => openReply('subscription:' + app, work, c.signal, more);
      let out;
      ${code};
      await stopSubscriptionProcesses();
      console.log('OUT' + JSON.stringify(out));
    `, '--', replyUrl, chatUrl, app, work],
      { env: { PATH: process.env.PATH, HOME: home, DPRO_SUBSCRIPTION_CHAT: '1', GIRRU_CODEX_SESSION: flag, GIRRU_GEMINI_SESSION: flag, AGENT_PLAYER_DATA_DIR: join(root, '.data'), DATABASE_PATH: join(root, '.data', 'x.db') }, timeout: 40000 });
    return { out: JSON.parse(stdout.split('OUT')[1]), starts: existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').length : 0 };
  };
  writeFileSync(join(home, '.local', 'bin', 'agy'), `#!${process.execPath}
const fs=require('fs');fs.appendFileSync(require('path').resolve(__dirname, '../../../starts'),'x\\n');let n=0;const say=r=>process.stdout.write(JSON.stringify(r)+'\\n');say({event:'init',init:{permission_mode:'request-review'}});
require('readline').createInterface({input:process.stdin}).on('line',l=>{const m=JSON.parse(l);say({event:'result',result:{conversation_id:'c',status:'SUCCESS',num_turns:n+1,response:(++n)+':'+m.message.content.split('\\n').pop()}});});`, { mode: 0o700 });
  const steps = 'const r=await open();out=r&&[await r.step("a"),await r.step("ab"),await r.step("abc")];await r?.end()';
  const failing = 'const r=await open();try{await r.step("a");out="no error"}catch(e){out=[e.message]}try{await r.step("ab");out.push("went on")}catch(e){out.push("stopped")}await r.end()';
  const [good, off, unsafe] = [await run('good', steps), await run('good', steps, '0'), await run('unsafe', steps)];
  assert.deepEqual(good, { out: ['1:a', '2:b', '3:c'], starts: 1 }); assert.deepEqual(off, { out: null, starts: 0 }); assert.deepEqual(unsafe, { out: null, starts: 1 });
  assert.deepEqual(await run('dies', failing), { out: ['cli_exit_7', 'stopped'], starts: 1 });
  assert.deepEqual(await run('good', steps, '1', 'gemini'), { out: ['1:a', '2:b', '3:c'], starts: 1 }); assert.deepEqual(await run('good', steps, '0', 'gemini'), { out: null, starts: 0 });
  assert.deepEqual(await run('good', "const p=open();setTimeout(()=>c.abort(),0);try{await p;out='opened'}catch(e){out=e.message}"), { out: 'cancelled', starts: 0 });
  const gone = "try{await open({admit:async()=>{throw Error('no longer allowed')}});out='went on'}catch(e){out=e.message}";
  const [afterOpen, afterRefusal] = [await run('good', gone), await run('unsafe', gone)];
  for (const r of [afterOpen, afterRefusal]) assert.deepEqual(r, { out: 'no longer allowed', starts: 1 });
  assert.deepEqual(await run('hangs', `setTimeout(()=>c.abort(),600);${failing}`), { out: ['cancelled', 'stopped'], starts: 1 });
});

test('only settings known to be harmless may stay; a new or unknown one is not', () => {
  const user = (config) => [{ name: { type: 'user' }, config }, { name: { type: 'system' }, config: {} }], ok = (config, chosen = {}) => harmlessSettings(user(config), chosen);
  assert.ok(ok({ mcp_servers: {}, projects: {}, service_tier: 'x', hooks: {}, plugins: {}, notify: [], tui: {} }));
  for (const key of ['chatgpt_base_url', 'openai_base_url', 'model_provider', 'model_providers', 'otel', 'instructions', 'model_instructions_file', 'developer_instructions', 'profile', 'something_new']) assert.ok(!ok({ [key]: 'x' }), key);
  assert.ok(!ok({ model: 'm' })); assert.ok(ok({ model: 'm' }, { model: 'picked' })); assert.ok(!ok({ model_reasoning_effort: 'high' })); assert.ok(ok({ model_reasoning_effort: 'high' }, { effort: 'low' }));
  assert.ok(ok({ features: { hooks: true, other: false } })); assert.ok(!ok({ features: { other: true } })); assert.ok(!harmlessSettings(null, {})); assert.ok(!harmlessSettings([{ name: { type: 'project' } }], {}));
});

test('the answer is sealed at the end of the turn, a message told twice counts once, and a remark is not the answer', async () => {
  const line = (method, params) => JSON.stringify({ method, params: { threadId: T, turnId: 't', ...params } }), said = (id, text, phase) => line('item/completed', { item: { type: 'agentMessage', id, text, phase } });
  const end = line('turn/completed', { turn: { id: 't', status: 'completed' } }), rows = [said('1', 'Let me look.', 'commentary'), said('2', '{"type":"tool"}', 'final_answer'), said('2', '{"type":"tool"}', 'final_answer'), end, said('3', 'late', 'final_answer')];
  for (const early of [true, false]) {
    const p = pair({ onTurn: (m, say) => { if (early) p.session.feed(`${rows.join('\n')}\n`); started(m, say, 't'); } }); await p.session.open(); const reply = p.session.turn('x'); await tick();
    if (!early) p.session.feed(`${rows.join('\n')}\n`); assert.equal(await reply, '{"type":"tool"}', String(early));
  }
  const same = pair({ onTurn: (m, say) => started(m, say, 't') }); await same.session.open(); const reply = same.session.turn('x'); await tick();
  same.text('t', 'yes', 'a'); same.text('t', 'yes', 'b'); same.finish('t'); assert.equal(await reply, 'yes\n\nyes', 'two messages with the same words are two');
});

test('a count that comes after its turn is not added to the next one; an endless line ends the session', async () => {
  let n = 0; const p = pair({ onTurn: (m, say) => started(m, say, `t${++n}`) }); await p.session.open(); const used = []; const turn = () => p.session.turn('x', [], (u) => used.push(u));
  let reply = turn(); await tick(); p.text('t1', 'A'); p.finish('t1'); await reply; p.tokens('t1', 500, 0, 5);
  reply = turn(); await tick(); p.tokens('t1', 500, 0, 5); p.tokens('t2', 900, 950, 9); p.text('t2', 'B'); p.finish('t2'); await reply; assert.deepEqual(used, []);
  reply = turn(); await tick(); p.tokens('t3', 1000, 100, 10); p.text('t3', 'C'); p.finish('t3'); await reply;
  assert.deepEqual(used, [{ tokensIn: 900, tokensCached: 100, tokensOut: 10 }], 'an impossible count does not hide the next valid one');
  reply = turn(); await tick(); p.session.feed(`{"x":"${'a'.repeat(4 * 1024 * 1024)}"}\n`); await assert.rejects(reply, /cli_failed/);
});

test('Antigravity: several turns in one conversation, one result each; anything unclear ends it', async () => {
  const open = () => { const sent = []; let n = 0; const s = new GeminiSession({ write: (l) => sent.push(JSON.parse(l)) }); return { s, sent, say: (r) => s.feed(`${JSON.stringify(r)}\n`), result: (response, more = {}) => s.feed(`${JSON.stringify({ event: 'result', result: { conversation_id: 'c', status: 'SUCCESS', response, num_turns: ++n, ...more } })}\n`) }; };
  const init = { event: 'init', init: { permission_mode: 'request-review' } };
  const a = open(); let r = a.s.turn('one'); a.say(init); a.say({ event: 'step_update', step_update: { step_type: 'text' } }); a.result('1'); assert.equal(await r, '1');
  r = a.s.turn('two'); a.result('2'); assert.equal(await r, '2'); assert.ok(a.sent[1].message.content.endsWith('two')); assert.equal(a.sent.length, 2);
  a.result('nobody asked'); await assert.rejects(a.s.turn('three'));
  for (const bad of [(x) => x.say({ event: 'init', init: { permission_mode: 'always-proceed' } }), (x) => x.result('no init'), (x) => { x.say(init); x.say(init); }, (x) => { x.say(init); x.say({ event: 'step_update', step_update: { step_type: 'tool' } }); },
    (x) => { x.say(init); x.result('cut', { finished_reason: 'print_timeout' }); }, (x) => { x.say(init); x.result('', {}); }, (x) => { x.say(init); x.result('x', { status: 'ERROR' }); }, (x) => x.s.feed('words\n'), (x) => { x.say(init); x.result('x', { conversation_id: '' }); }, (x) => { x.say(init); x.result('x', { num_turns: undefined }); }, (x) => { x.say(init); x.result('x', { num_turns: 2 }); }]) {
    const x = open(), reply = x.s.turn('one'); bad(x); await assert.rejects(reply, /cli_failed/); await assert.rejects(x.s.turn('again')); assert.equal(x.sent.length, 1);
  }
  const other = open(); r = other.s.turn('one'); other.say(init); other.result('1'); await r; r = other.s.turn('two'); other.result('2', { conversation_id: 'another' }); await assert.rejects(r);
  // The first answer told again while the second step waits (even with the same words) never counts as the second one.
  const late = open(); r = late.s.turn('one'); late.say(init); late.result('{"type":"tool"}'); await r; r = late.s.turn('two'); late.result('{"type":"tool"}', { num_turns: 1 }); await assert.rejects(r, /cli_failed/);
});

test('Antigravity: its running totals become the count of each turn', async () => {
  const s = new GeminiSession({ write() {} }), used = []; let n = 0;
  const go = async (usage) => { const r = s.turn('x', (u) => used.push(u)); if (!n) s.feed(`${JSON.stringify({ event: 'init', init: { permission_mode: 'request-review' } })}\n`); s.feed(`${JSON.stringify({ event: 'result', result: { conversation_id: 'c', status: 'SUCCESS', response: 'a', num_turns: ++n, usage } })}\n`); await r; };
  await go({ input_tokens: 17393, output_tokens: 75, thinking_tokens: 73, cache_read_tokens: 0 }); await go({ input_tokens: 19833, output_tokens: 117, thinking_tokens: 111, cache_read_tokens: 15154 });
  await go({ input_tokens: 1, output_tokens: 1, cache_read_tokens: 0 }); await go(undefined);
  await go({ input_tokens: 19833, output_tokens: 117, cache_read_tokens: 15200 }); await go({ input_tokens: 20000, output_tokens: 120, cache_read_tokens: 15300 });
  assert.deepEqual(used, [{ tokensIn: 17393, tokensCached: 0, tokensOut: 75 }, { tokensIn: 2440, tokensCached: 15154, tokensOut: 42 }, { tokensIn: 0, tokensCached: 46, tokensOut: 0 }, { tokensIn: 167, tokensCached: 100, tokensOut: 3 }]);
});
