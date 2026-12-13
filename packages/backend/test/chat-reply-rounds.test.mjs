// CHAT-REBUILD-01: saved conversations and runs that outlive the page.
//  - a run streams numbered events (reasoning, tools, text, end) and stores the
//    user and assistant turns with their work; the first message names the chat;
//  - a reader can re-attach with after=N; Stop keeps the partial reply ("stopped");
//  - the model gets the stored history, not a client-sent one;
//  - other users get 404; a guest is refused; a busy chat answers 409; a repeated
//    runId does not run twice.
// Throwaway DB/keys; the local model is stubbed (no network).
// Run: node --import tsx --test test/chat-runs.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, realpathSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomBytes } from 'node:crypto';
import { offeredNames, expectedNumCtx, expectedNumPredict, p2bOn } from './helpers/p2b.mjs';

const backendDir = process.cwd();
const backendModule = relative => import(pathToFileURL(join(backendDir, relative)).href);
const dir = mkdtempSync(join(tmpdir(), 'ap-chat-runs-'));
mkdirSync(join(dir, '.data', 'multi-agent'), { recursive: true });
process.chdir(dir);
process.env.HOME = dir;
process.env.AGENT_PLAYER_CONFIG_DIR = join(dir, 'cli-config');
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
process.env.NODE_ENV = 'test';
process.env.OLLAMA_URL = 'http://127.0.0.1:11434';
for (const k of ['AGENT_EXEC_TOOLS', 'OLLAMA_THINK', 'DEFAULT_MODEL']) delete process.env[k];

// --- stubbed local model: a queue of scripted replies (NDJSON lines) ---------
const script = [];
const bodies = [];
let hold = null; // when set, the next reply waits for hold.release()
globalThis.fetch = async (url, init = {}) => {
  if (String(url) !== 'http://127.0.0.1:11434/api/chat') throw new Error(`unexpected network call in test: ${url}`);
  bodies.push(JSON.parse(init.body));
  // 'missing' = the local model server answers 404 (the model is not installed).
  if (script[0] === 'missing') { script.shift(); return new Response(JSON.stringify({ error: 'model not found' }), { status: 404 }); }
  const lines = script.shift() ?? [{ message: { content: 'ok' }, done: true }];
  const enc = new TextEncoder();
  const h = hold;
  return new Response(new ReadableStream({
    async start(c) {
      c.enqueue(enc.encode(JSON.stringify(lines[0]) + '\n'));
      if (h) await new Promise((r) => { h.release = r; init.signal?.addEventListener('abort', r); });
      if (init.signal?.aborted) { c.error(new DOMException('aborted', 'AbortError')); return; }
      for (const l of lines.slice(1)) c.enqueue(enc.encode(JSON.stringify(l) + '\n'));
      c.close();
    },
  }), { status: 200 });
};

const capture = () => {};
console.log = capture; console.info = capture; console.warn = capture;

const { getDatabase } = await backendModule('src/db/database.ts');
const db = getDatabase();
await db.initialize();
const { getCredentialStorage } = await backendModule('src/credentials/storage.ts');
await getCredentialStorage().initialize();
const { getOrchestrator } = await backendModule('src/multi-agent/index.ts');
await getOrchestrator().initialize(join(dir, '.data', 'multi-agent', 'orchestrator.db'));
for (const [id, role] of [['r-owner', 'owner'], ['r-other', 'user'], ['r-guest', 'guest']]) {
  db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status, email_verified) VALUES (?, ?, ?, 'x', ?, 'active', 1)`).run(id, `${id}@example.test`, id, role);
}
db.prepare(`INSERT INTO agents_config (id, name, provider, model, is_primary) VALUES ('r-agent', 'Run Agent', 'ollama', 'qwen-test', 1)`).run();
db.prepare(`INSERT INTO agents_config (id, name, provider, model, is_primary) VALUES ('r-claude', 'Claude Agent', 'claude', 'claude-sonnet-test', 0)`).run();

const tools = await backendModule('src/tools/index.ts');
const grants = await backendModule('src/tools/grants.ts');
const echoed = [];
tools.registerExtensionTool({ name: 'x_echo', description: 'echo', extensionId: 'x', requiresApproval: false,
  input_schema: { type: 'object', properties: { text: { type: 'string' } } },
  execute: async (p) => { echoed.push(p.text); return { content: [{ type: 'text', text: `echo: ${p.text}` }] }; } });
const avail = tools.createToolsRegistry({ workspaceDir: dir }).listRegistered();
await grants.setAgentGrants('r-agent', { grants: ['x_echo', 'read'] }, 'r-owner', avail);

const { generateToken } = await backendModule('src/auth/jwt.ts');
const { buildServer } = await backendModule('src/api/app.ts');
const { chatRuns } = await backendModule('src/services/chat-runs.ts');
const { historyFor } = await backendModule('src/api/routes/chat-conversations.ts');
const app = await buildServer({ logger: false });
await app.ready();
const as = (id) => ({ authorization: `Bearer ${generateToken(id, 1)}` });
const call = (user, method, url, payload) => app.inject({ method, url, headers: as(user), ...(payload ? { payload } : {}) });
const frames = (body) => body.split('\n\n').filter((b) => b.includes('data:')).map((b) => JSON.parse(b.split('\n').find((l) => l.startsWith('data:')).slice(5)));
const ended = (runId) => new Promise((r) => { const run = chatRuns.get(runId); if (run.status !== 'running') r(); else run.emitter.once('end', r); });
const rid = () => `run-${randomBytes(6).toString('hex')}`;


const R=await backendModule('src/repositories/chat-conversations.ts');
const G=await backendModule('src/services/chat-reply-rounds.ts');
const {writePersonality}=await backendModule('src/services/agent-files.ts');
for(const [id,name,department] of [['r-agent','Main Agent','management'],['r-hayden','Hayden','marketing'],['r-charlie','Charlie','development'],['r-outsider','Outsider','sales']]) {
 db.prepare('INSERT OR IGNORE INTO agents_config(id,name,provider,model) VALUES(?,?,?,?)').run(id,name,'ollama','qwen-'+id);
 db.prepare('UPDATE agents_config SET name=?,department=?,provider=?,model=?,system_prompt=? WHERE id=?').run(name,department,'ollama','qwen-'+id,'You are '+name+'. PERSONA_'+id,id);
 await writePersonality(id,'# Personality\nPERSONA_'+id+'\nSpeak as '+name+' in '+department+'.');
}
await grants.setAgentGrants('r-hayden',{grants:['read']},'r-owner',avail);
await grants.setAgentGrants('r-charlie',{grants:[]},'r-owner',avail);
async function fixture() {const c=await R.createConversation('r-owner',{agentId:'r-agent'});for(const id of ['r-hayden','r-charlie'])await R.addAssistantMessage(c.id,{runId:rid(),content:'Prior reply',parts:[],status:'complete',durationMs:1,agentId:id});return c;}
async function until(fn) {const end=Date.now()+15000;while(!await fn()){if(Date.now()>end)throw Error('timeout');await new Promise(r=>setTimeout(r,10));}}
const group=(c,message='كل واح يرد انها موجود',runId=rid())=>call('r-owner','POST',`/api/chat/conversations/${c.id}/runs`,{runId,message});
const done=c=>until(async()=>(await G.replyRoundStatus('r-owner',c.id))?.state==='complete');
const answer=text=>[{message:{content:text},done:true}];
test('intent recognizes collective requests, not counts, quotations or negation',()=>{
 for(const x of ['كل واحد يرد','كل واح يرد انها موجود','اريد كل واحد يرد باسمه وقسمه','كلكم جاوبوا','everyone reply as yourself','each of you introduce yourself','@all tell me your role','كل واحد يرد باسمه لا تستخدموا أدوات',"don't use tools, everyone reply"])assert.equal(G.collectiveReply(x),true,x);
 for(const x of ['كم واحد هنا','عندي سؤال لكم','لا تخلي كل واحد يرد','do not make everyone reply','> everyone reply','```everyone reply```','لا يرد كل واحد','كل واحد لا يرد','\"everyone reply\"'])assert.equal(G.collectiveReply(x),false,x);
});
test('one request produces separate own-runtime replies with personality, department, own model and grants; retry is idempotent',async()=>{
 const c=await fixture(),first=bodies.length,id=rid();script.push(answer('Main present'),answer('Charlie present'),answer('Hayden present'));
 const out=await group(c,undefined,id);assert.equal(out.statusCode,202,out.body);assert.equal(out.json().replyRound.total,3);await done(c);
 const saved=(await call('r-owner','GET',`/api/chat/conversations/${c.id}/messages`)).json();assert.equal(saved.messages.filter(m=>m.role==='user').length,1);
 assert.deepEqual(saved.messages.filter(m=>m.role==='assistant').slice(-3).map(m=>m.agentId),['r-agent','r-charlie','r-hayden']);
 const requests=bodies.slice(first);assert.equal(requests.length,3);
 for(const [i,agent,department] of [[0,'r-agent','management'],[1,'r-charlie','development'],[2,'r-hayden','marketing']]){assert.equal(requests[i].model,'qwen-'+agent);const system=requests[i].messages.filter(m=>m.role==='system').map(m=>m.content).join('\n');assert.ok(system.includes('PERSONA_'+agent),agent+' persona');assert.ok(system.toLowerCase().includes(department),agent+' department');assert.match(system,/never impersonate/);}
 assert.ok(offeredNames(requests[0]).includes('x_echo'));assert.ok(!offeredNames(requests[1]).includes('x_echo'));
 const retry=await group(c,undefined,id);assert.equal(retry.statusCode,202);assert.equal(retry.json().replayed,true);await new Promise(r=>setTimeout(r,30));assert.equal(bodies.length,first+3);
 assert.equal((await call('r-other','GET',`/api/chat/conversations/${c.id}/messages`)).statusCode,404);
});
test('multiple explicit mentions call just those identities, each with its own model (not the chat override)',async()=>{
 const c=await fixture(),first=bodies.length;await call('r-owner','PUT',`/api/chat/conversations/${c.id}`,{model:'qwen-override'});script.push(answer('Hayden'),answer('Charlie'));
 const out=await group(c,'@Hayden @Charlie please reply');assert.equal(out.statusCode,202,out.body);await done(c);
 const saved=(await call('r-owner','GET',`/api/chat/conversations/${c.id}/messages`)).json();assert.deepEqual(saved.messages.filter(m=>m.role==='assistant').slice(-2).map(m=>m.agentId),['r-hayden','r-charlie']);assert.deepEqual(bodies.slice(first).map(b=>b.model),['qwen-r-hayden','qwen-r-charlie']);
});
test('Stop pauses the round and never invokes remaining participants',async()=>{
 const c=await fixture(),first=bodies.length;hold={release:null};script.push([{message:{content:'Partial '},done:false},{message:{content:'finish'},done:true}]);
 const out=await group(c);assert.equal(out.statusCode,202,out.body);const id=out.json().runId;await until(()=>hold.release);const busy=await call('r-owner','POST',`/api/chat/conversations/${c.id}/runs`,{runId:rid(),message:'Do not interleave'});assert.equal(busy.statusCode,409);const stop=await call('r-owner','POST',`/api/chat/runs/${id}/stop`);assert.equal(stop.statusCode,200);hold.release();hold=null;await ended(id);await new Promise(r=>setTimeout(r,30));assert.equal(bodies.length,first+1);assert.equal(chatRuns.activeFor(c.id),undefined);assert.equal((await G.replyRoundStatus('r-owner',c.id)).state,'paused');
 const saved=(await call('r-owner','GET',`/api/chat/conversations/${c.id}/messages`)).json();assert.equal(saved.messages.at(-1).agentId,'r-agent');assert.equal(saved.messages.at(-1).status,'stopped');
});
test('missing runtime after restart pauses durably without repeating work',async()=>{
 const c=await fixture(),first=bodies.length,id=rid();db.prepare('INSERT INTO chat_reply_rounds(id,owner_id,session_id,participants,active_run_id) VALUES(?,?,?,?,?)').run(id,'r-owner',c.id,JSON.stringify([{id:'r-agent',runId:id},{id:'r-hayden',runId:rid()}]),id);assert.equal((await G.replyRoundStatus('r-owner',c.id)).state,'paused');assert.equal(await G.replyRoundStatus('r-other',c.id),null);assert.equal(bodies.length,first);
});
test('large groups are refused without silent truncation or model calls',async()=>{
 const c=await fixture(),first=bodies.length;for(let i=0;i<21;i++){const id='r-large-'+i;db.prepare('INSERT INTO agents_config(id,name,model,provider) VALUES(?,?,?,?)').run(id,'Member '+i,'qwen-test','ollama');await R.addAssistantMessage(c.id,{runId:rid(),content:'Joined',parts:[],status:'complete',durationMs:1,agentId:id});}const out=await group(c);assert.equal(out.statusCode,400);assert.equal(out.json().code,'group_too_large');assert.equal(bodies.length,first);
});
test('a model failure pauses the group instead of moving on to the next agent',async()=>{
 const c=await fixture(),first=bodies.length;script.push('missing');const out=await group(c);assert.equal(out.statusCode,202,out.body);await until(async()=>(await G.replyRoundStatus('r-owner',c.id))?.state==='paused');assert.equal(bodies.length,first+1);assert.equal(chatRuns.activeFor(c.id),undefined);
});
test('Stop during preparation revokes the reserved participant before a model can start',async()=>{
 const c=await fixture(),id=rid(),before=bodies.length;let received,release;
 const pending=G.dispatchReplyRound({userId:'r-owner',role:'owner',c,runId:id,message:'كل واحد يرد'},async input=>{received=input;await new Promise(resolve=>{release=resolve;});return {code:await input.canStart()?202:409,body:{code:'group_paused'}};});
 await until(()=>received);await G.stopReplyRound('r-owner',id);assert.equal(await received.canStart(),false);release();assert.equal((await pending).code,409);assert.equal((await G.replyRoundStatus('r-owner',c.id)).state,'paused');assert.equal(bodies.length,before);
});
const {conversationalSelection}=await backendModule('src/services/chat-addressing.ts');
const smallRoster=[{id:'r-agent',name:'Main Agent',department:null},{id:'r-hayden',name:'Hayden',department:'marketing'},{id:'r-charlie',name:'Charlie',department:'development'}];
test('natural addresses match participant names across Arabic spellings, not quoted reports or workspace outsiders',()=>{
 for(const text of ['هيدن كيفك ؟','كيفك هايدن','هيدن موجود ؟','Hayden how are you?','تشارلي كيفك','هلا هيدن'])assert.deepEqual(conversationalSelection(text,smallRoster).ids,[text.includes('تشارلي')?'r-charlie':'r-hayden'],text);
 for(const text of ['اشرح كلام هيدن','هيدن قال انه جاهز','"هيدن كيفك"','```هيدن كيفك```','Harper how are you'])assert.equal(conversationalSelection(text,smallRoster).ids,null,text);
 assert.equal(conversationalSelection('والباقين؟',smallRoster).others,true);
 assert.deepEqual(conversationalSelection('مستعدين الى العمل؟',smallRoster).ids,smallRoster.map(a=>a.id));
 const ambiguous=[{id:'a',name:'Hayden',department:'a'},{id:'b',name:'Haden',department:'b'}];assert.equal(conversationalSelection('هيدن كيفك',ambiguous).ambiguous.length,2);
});
test('plain-name greetings really call Hayden alone, and a singular follow-up stays with him',async()=>{
 const c=await fixture();
 for(const text of ['هيدن كيفك ؟','كيفك هايدن','هيدن موجود ؟','مستعد؟']){
  const before=bodies.length;script.push(answer('Hayden answers as himself'));const out=await group(c,text);assert.equal(out.statusCode,202,out.body);assert.equal(out.json().replyRound.total,1,text);await done(c);
  const rows=(await call('r-owner','GET',`/api/chat/conversations/${c.id}/messages`)).json().messages;assert.equal(rows.at(-1).agentId,'r-hayden',text);assert.equal(bodies.length,before+1,text);
 }
});
test('readiness addresses the current group; and the others selects only those who did not reply to the last question',async()=>{
 const c=await fixture(),question=rid();await R.addUserMessage(c.id,'مستعدين الى العمل',question);await R.addAssistantMessage(c.id,{runId:question,content:'Main ready',parts:[],status:'complete',durationMs:1,agentId:'r-agent'});
 const before=bodies.length;script.push(answer('Charlie ready'),answer('Hayden ready'));
 const out=await group(c,'والباقين ؟');assert.equal(out.statusCode,202,out.body);assert.equal(out.json().replyRound.total,2);await done(c);
 const saved=(await call('r-owner','GET',`/api/chat/conversations/${c.id}/messages`)).json().messages;assert.deepEqual(saved.filter(m=>m.role==='assistant').slice(-2).map(m=>m.agentId),['r-charlie','r-hayden']);assert.equal(bodies.length,before+2);
 const repeatId=rid(),beforeRepeat=bodies.length;script.push(answer('All participants already answered'));const repeated=await group(c,'والباقين؟',repeatId);assert.equal(repeated.statusCode,202,repeated.body);assert.equal(repeated.json().replyRound,undefined);await ended(repeatId);assert.equal(bodies.length,beforeRepeat+1);assert.match(JSON.stringify(bodies.at(-1).messages),/Every current participant has already replied/);
 script.push(answer('Main ready'),answer('Charlie ready'),answer('Hayden ready'));const readiness=await group(c,'مستعدين للعمل؟');assert.equal(readiness.json().replyRound.total,3);await done(c);
});
test('meeting attendance commands through the real chat API change presence without model calls or erased history',async()=>{
 const M=await backendModule('src/services/meetings.ts');db.prepare("UPDATE agents_config SET is_primary=CASE WHEN id='r-agent' THEN 1 ELSE 0 END").run();db.prepare("UPDATE agents_config SET role=CASE WHEN id='r-agent' THEN 'main' ELSE 'manager' END WHERE id IN ('r-agent','r-hayden','r-charlie')").run();
 const m=await M.createMeeting('r-owner',{requestId:rid(),title:'Natural attendance',objective:'Check attendance',selection:{mode:'agents',agentIds:['r-hayden','r-charlie'],departments:[],headsOnly:false}}),before=bodies.length;
 assert.equal(m.count,3);const c={id:m.conversationId};const opened=(await call('r-owner','GET',`/api/chat/conversations/${c.id}/messages`)).json();assert.deepEqual(opened.conversation.meeting,{id:m.id,state:'active'});
 for(const [text,count] of [['كل مدراء الاقسام تحضر للاجتماع',3],['يبقى بس قسم التطوير',2],['الكل تخرج يبقى بس الاساسي',1]]){
  const out=await group(c,text);assert.equal(out.statusCode,202,out.body);assert.equal(out.json().completed,true);assert.equal(out.json().assistantMessage.agentId,'r-agent');assert.equal((await M.getMeeting('r-owner',m.id)).count,count);
 }
 const rows=(await call('r-owner','GET',`/api/chat/conversations/${m.conversationId}/messages`)).json().messages;assert.equal(rows.filter(m=>m.role==='user').length,3);assert.equal(rows.filter(m=>m.role==='assistant').length,3);assert.equal(bodies.length,before);
 // CHAT-MENTION-01 (owner decision 2026-12-02): an owner's @tag of someone absent brings them back in to answer (was refused).
 script.push(answer('Hayden is back'));const absent=await group(c,'@Hayden please answer');assert.equal(absent.statusCode,202,absent.body);await done(c);assert.equal(bodies.length,before+1);
 assert.equal((await R.listConversationMessages(c.id)).filter(x=>x.role==='assistant').at(-1).agentId,'r-hayden');
});
test('editor directory is owner scoped, reuses the saved project and refuses caller supplied paths',async()=>{
 const c=await R.createConversation('r-owner',{agentId:'r-agent'});
 const url=`/api/chat/conversations/${c.id}/editor-directory`;
 assert.equal((await call('r-other','POST',url)).statusCode,403);
 assert.equal((await call('r-owner','POST',url,{folder:'/other/path'})).statusCode,400);
 const result=await call('r-owner','POST',url);assert.equal(result.statusCode,200);assert.equal(result.json().folder,await (await backendModule('src/services/subscription-chat.ts')).chatWorkspace(c.id));
 assert.equal((await call('r-owner','POST',`/api/chat/conversations/${(await R.createConversation('r-other',{agentId:'r-agent'})).id}/editor-directory`)).statusCode,404);
 const folder=join(dir,'editor-project');mkdirSync(folder,{recursive:true});const project=await R.createProject('r-owner',{name:'Editor fixture',folder});const linked=await R.createConversation('r-owner',{agentId:'r-agent',projectId:project.id});
 assert.equal((await call('r-owner','POST',`/api/chat/conversations/${linked.id}/editor-directory`)).json().folder,realpathSync.native(folder));
});
test('project edits wait before Ask approval, apply exact reviewed text and reject stale or unowned scopes',async()=>{
 const folder=join(dir,'edit-project');mkdirSync(folder,{recursive:true});const file=join(folder,'hello.txt');writeFileSync(file,'old\n');
 const project=await R.createProject('r-owner',{name:'File review fixture',folder});const chat=await R.createConversation('r-owner',{agentId:'r-agent',projectId:project.id});
 const context={workspaceDir:dir,userId:'r-owner',sessionId:chat.id,agentId:'r-agent',fileReadRoot:realpathSync(folder)};
 const edit={path:'hello.txt',before:'old\n',after:'new\n'};
 const denied=await (await tools.createAgentToolsRegistry(context)).execute('edit',edit);assert.ok(denied.error,'no implicit new grant');assert.equal(readFileSync(file,'utf8'),'old\n');
 await grants.setAgentGrants('r-agent',{grants:['x_echo','read','edit']},'r-owner',tools.createToolsRegistry({workspaceDir:dir}).listRegistered());
 const {withChatRun}=await backendModule('src/services/chat-run-context.ts');const {getApprovalDetail,approveAndRun}=await backendModule('src/tools/approvals.ts');
 const registry=await tools.createAgentToolsRegistry(context);
 const pending=await withChatRun({chatMode:'ask',reviewTools:false,beforeTool:async()=>'',afterTool:async()=>{}},()=>registry.execute('edit',edit));
 assert.equal(pending.details.status,'pending_approval');assert.equal(readFileSync(file,'utf8'),'old\n');
 const detail=await getApprovalDetail(pending.details.approvalId);assert.deepEqual(detail.params,edit);
 assert.equal((await approveAndRun(detail.id,'r-owner',detail.paramsHash)).result.error,undefined);assert.equal(readFileSync(file,'utf8'),'new\n');
 const stale=await registry.execute('edit',edit);assert.ok(stale.error);assert.equal(readFileSync(file,'utf8'),'new\n');
 const auto=await withChatRun({chatMode:'auto',reviewTools:false,beforeTool:async()=>'',afterTool:async()=>{}},()=>registry.execute('edit',{...edit,before:'new\n',after:'auto\n'}));assert.equal(auto.error,undefined);assert.equal(readFileSync(file,'utf8'),'auto\n');
 for(const patch of [{userId:'r-other'},{fileReadRoot:dir},{sessionId:'foreign-session'}]){const value=await (await tools.createAgentToolsRegistry({...context,...patch})).execute('edit',{...edit,before:'auto\n',after:'bad'});assert.ok(value.error);assert.equal(readFileSync(file,'utf8'),'auto\n');}
 const pendingStale=await withChatRun({chatMode:'ask',reviewTools:false,beforeTool:async()=>'',afterTool:async()=>{}},()=>registry.execute('edit',{...edit,before:'auto\n',after:'proposal\n'}));
 const staleDetail=await getApprovalDetail(pendingStale.details.approvalId);writeFileSync(file,'manual\n');
 assert.ok((await approveAndRun(staleDetail.id,'r-owner',staleDetail.paramsHash)).result.error);assert.equal(readFileSync(file,'utf8'),'manual\n');
 const pendingRevoked=await withChatRun({chatMode:'ask',reviewTools:false,beforeTool:async()=>'',afterTool:async()=>{}},()=>registry.execute('edit',{...edit,before:'manual\n',after:'revoked\n'}));
 const revokedDetail=await getApprovalDetail(pendingRevoked.details.approvalId);await grants.setAgentGrants('r-agent',{grants:['x_echo','read']},'r-owner',tools.createToolsRegistry({workspaceDir:dir}).listRegistered());
 assert.ok((await approveAndRun(revokedDetail.id,'r-owner',revokedDetail.paramsHash)).result.error);assert.equal(readFileSync(file,'utf8'),'manual\n');
 const {checkedFileEdit}=await backendModule('src/tools/core/edit.ts');
 const binary=join(folder,'binary.txt');writeFileSync(binary,Buffer.from([255]));assert.throws(()=>checkedFileEdit(folder,'binary.txt','�','text'));assert.deepEqual(readFileSync(binary),Buffer.from([255]));
 for(const path of ['../outside.txt','.env','secret.key'])assert.throws(()=>checkedFileEdit(folder,path,'','no'));
});
test.after(async()=>{await app.close();});

test('meeting invitations call only current attendees once, coordinate first, and preserve normal/named routing',async()=>{
 // Model calls since `from` that carry this message (an unrelated background call on a slow runner is not one).
 const asked=(from,text)=>bodies.slice(from).filter(b=>JSON.stringify(b.messages??b).includes(text)).length;
 const M=await backendModule('src/services/meetings.ts');
 const m=await M.createMeeting('r-owner',{requestId:rid(),title:'Everyday invitations',objective:'Check a short response',selection:{mode:'agents',agentIds:['r-hayden','r-charlie'],departments:[],headsOnly:false}}),c={id:m.conversationId};
 for(const text of ['الكل هنا؟','شنو رأيكم بالخطة؟']){
  const first=bodies.length,key=rid();script.push(answer('Coordinator acknowledgement'),answer('Charlie contribution'),answer('Hayden contribution'));
  const out=await group(c,text,key);assert.equal(out.statusCode,202,out.body);assert.equal(out.json().replyRound.total,3);await done(c);
  const rows=(await call('r-owner','GET',`/api/chat/conversations/${c.id}/messages`)).json().messages;
  assert.deepEqual(rows.filter(m=>m.role==='assistant').slice(-3).map(m=>m.agentId),['r-agent','r-charlie','r-hayden']);/* only the replies to this message: an unrelated background model call on a slow runner is not a reply */assert.equal(bodies.slice(first).filter(b=>JSON.stringify(b.messages??b).includes(text)).length,3);
  const retry=await group(c,text,key);assert.equal(retry.json().replayed,true);assert.equal(bodies.slice(first).filter(b=>JSON.stringify(b.messages??b).includes(text)).length,3,'a replayed request calls no model again');
 }
 for(const [text,expected] of [['قسم التسويق شنو رايكم؟','r-hayden'],['رايكم يا قسم التسويق؟','r-hayden'],['مدير قسم التطوير جاهز؟','r-charlie'],['هيدن كيفك؟','r-hayden']]){
  const first=bodies.length;script.push(answer('One attendee answers'));const out=await group(c,text);assert.equal(out.statusCode,202,out.body);assert.equal(out.json().replyRound.total,1);await done(c);/* only the reply to this message (a background model call on a slow runner is not one) */assert.equal(bodies.slice(first).filter(b=>JSON.stringify(b.messages??b).includes(text)).length,1);
  assert.equal((await R.listConversationMessages(c.id)).filter(m=>m.role==='assistant').at(-1).agentId,expected);
 }
 const first=bodies.length,key=rid();script.push(answer('Only coordinator'));assert.equal((await group(c,'لخص الخطة',key)).statusCode,202);await ended(key);assert.equal(asked(first,'لخص الخطة'),1);assert.equal((await R.listConversationMessages(c.id)).filter(m=>m.role==='assistant').at(-1).agentId??'r-agent','r-agent');
 const roleKey=rid();script.push(answer('Which manager do you mean?'));await group(c,'المدير موجود؟',roleKey);await ended(roleKey);assert.equal(asked(first,'المدير موجود؟'),1);
 // An absent department never pulls outsiders into the meeting.
 const absentKey=rid();script.push(answer('No sales attendee'));await group(c,'قسم المبيعات جاهزين؟',absentKey);await ended(absentKey);assert.equal(asked(first,'قسم المبيعات جاهزين؟'),1);
 // Dismissed participants are absent from subsequent invitations.
 await (await backendModule('src/services/meeting-attendance.ts')).changeMeetingAttendance('r-owner',m.id,{requestId:rid(),expectedVersion:(await M.getMeeting('r-owner',m.id)).version,mode:'dismiss',selection:{mode:'agents',agentIds:['r-hayden'],departments:[],headsOnly:false}});
 script.push(answer('Coordinator'),answer('Charlie'));const out=await group(c,'وينكم؟');assert.equal(out.json().replyRound.total,2);await done(c);assert.equal(asked(first,'وينكم؟'),2);
});

// CHAT-MENTION-01: tagging someone who is not in the meeting brings them in, and they answer there
// (before, the send was refused and the message went back to the box).
test('a tagged agent outside the meeting joins it and answers in the same chat', async () => {
 const M=await backendModule('src/services/meetings.ts');
 const m=await M.createMeeting('r-owner',{requestId:rid(),title:'Tag outsider',objective:'Tag check',selection:{mode:'agents',agentIds:['r-hayden'],departments:[],headsOnly:false}}),c={id:m.conversationId};
 const before=(await M.getMeeting('r-owner',m.id)).version;
 script.push(answer('Outsider here'));
 const out=await group(c,'@Outsider hi');assert.equal(out.statusCode,202,out.body);await done(c);
 assert.equal((await R.listConversationMessages(c.id)).filter(x=>x.role==='assistant').at(-1).agentId,'r-outsider');
 assert.ok(db.prepare('SELECT 1 FROM meeting_participants WHERE meeting_id=? AND agent_id=? AND attending=1').get(m.id,'r-outsider'));
 assert.ok((await M.getMeeting('r-owner',m.id)).version>before,'the People panel sees the change');
 // A department tag in a meeting brings in that department's head.
 script.push(answer('Sales head here'));
 const dep=await group(c,'@Sales any news?');assert.equal(dep.statusCode,202,dep.body);await done(c);
 assert.equal((await R.listConversationMessages(c.id)).filter(x=>x.role==='assistant').at(-1).agentId,'r-outsider');
});
