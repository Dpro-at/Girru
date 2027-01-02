// INBOX-BUILD-01: a friend's task under races: same id from two computers, an owner who changes their mind while it starts. Throwaway database, no model, no network.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {generateKeyPairSync,randomBytes,randomUUID} from 'node:crypto';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'person-task-races-'));
process.env.HOME=dir;process.env.DATABASE_PATH=path.join(dir,'test.db');process.env.AGENT_PLAYER_DATA_DIR=dir;process.env.AGENT_PLAYER_CONFIG_DIR=path.join(dir,'config');process.env.AGENT_PLAYER_DB='sqlite';process.env.AGENT_PLAYER_BACKGROUND='off';
process.env.JWT_SECRET=randomBytes(64).toString('hex');process.env.ENCRYPTION_KEY=randomBytes(32).toString('hex');console.log=()=>{};console.warn=()=>{};
const {getDatabase,closeDatabase}=await import('../src/db/database.ts');await getDatabase().initialize();test.after(()=>closeDatabase());
const {q}=await import('../src/repositories/sql-steps.ts'),chats=await import('../src/repositories/chat-conversations.ts'),{PeopleTasks}=await import('../src/accounts/people-tasks.ts');
const {deviceIdOf}=await import('../src/phone/protocol/encoding.ts');
const friend=(name)=>{const key=generateKeyPairSync('ec',{namedCurve:'P-256'}).publicKey;return {peer:deviceIdOf(key),link:{linkId:randomUUID(),person:{publicId:'GR-'+name,nickname:name},computers:[{publicKey:key.export({type:'spki',format:'der'}).toString('base64url'),presence:'online'}]}};};
let count=0;
async function make(){
 const owner='race-owner-'+(++count);await q.run("INSERT INTO users(id,email,username,password_hash,role,status) VALUES(?,?,?,'x','owner','active')",owner,owner+'@example.invalid',owner);
 const sara=friend('sara'),ben=friend('ben'),state={code:202,starts:[],onStart:null,control:null},guide=await chats.createProject(owner,{name:'Spring Guide'});
 const tasks=new PeopleTasks({ownerId:()=>owner,scope:()=>'account-1',actor:()=>{throw Error('unused');},control:()=>state.control,linked:async()=>[sara.link,ben.link],destination:()=>null,
  start:async input=>{state.starts.push(input);await state.onStart?.(input);return {code:await input.canStart()?state.code:409,body:{}};}});
 const offer=async(from=sara,taskId=randomUUID())=>{assert.deepEqual(await tasks.receive(from.peer,{operation:'person.task.offer',input:{taskId,text:'Suggest three titles'}}),{received:true});await tasks.settled();return taskId;};
 const row=(id,from=sara)=>q.one("SELECT * FROM people_tasks WHERE user_id=? AND direction='in' AND device_id=? AND id=?",owner,from.peer,id);
 const rules=async()=>(await tasks.setup()).rules;
 return {owner,sara,ben,state,guide,tasks,offer,row,rules};
}

test('the same id from two computers: the owner\'s choice touches neither task',async()=>{const m=await make(),id=await m.offer(m.sara);await m.offer(m.ben,id);
 for(const act of [()=>m.tasks.allow(id,m.guide.id,true),()=>m.tasks.decline(id),()=>m.tasks.sendAnswer(id,'x'),()=>m.tasks.dropAnswer(id)])await assert.rejects(act,/people_unavailable/);
 assert.equal((await m.row(id,m.sara)).state,'waiting');assert.equal((await m.row(id,m.ben)).state,'waiting');assert.equal(m.state.starts.length,0);assert.deepEqual(await m.rules(),[]);});
const refs=async(m)=>{const rows=(await m.tasks.list()).filter(t=>t.direction==='in');return {sara:rows.find(t=>t.linkId===m.sara.link.linkId),ben:rows.find(t=>t.linkId===m.ben.link.linkId)};};
test('a shared id gets one lasting local reference per task; a task with its own id keeps it',async()=>{const m=await make(),id=await m.offer(m.sara),own=await m.offer(m.ben);
 assert.deepEqual((await m.tasks.list()).map(t=>t.id).sort(),[id,own].sort(),'no shared id: nothing changes');
 await m.offer(m.ben,id);const list=await m.tasks.list(),shared=list.filter(t=>t.id!==own);assert.equal(list.length,3);assert.equal(shared.length,2);
 for(const t of shared)assert.match(t.id,/^ref-[a-f0-9]{64}$/);assert.notEqual(shared[0].id,shared[1].id);
 assert.deepEqual((await m.tasks.list()).map(t=>t.id).sort(),list.map(t=>t.id).sort());
 await assert.rejects(()=>m.tasks.decline('ref-'+'0'.repeat(64)),/people_unavailable/);await assert.rejects(()=>m.tasks.decline('ref-x'),/input_invalid/);
 await assert.rejects(()=>m.tasks.receive(m.ben.peer,{operation:'person.task.offer',input:{taskId:shared[0].id,text:'x'}}),/input_invalid/,'a sender can never offer a reference');
 const mine=await refs({...m,tasks:{list:async()=>shared}});await m.tasks.decline(mine.ben.id);assert.equal((await m.row(id,m.ben)).state,'declined');assert.equal((await m.row(id,m.sara)).state,'waiting');});
test('two tasks with one id both reach review and both end; each computer hears its own answer under the id it sent',async()=>{const m=await make(),id=await m.offer(m.sara);await m.tasks.allow(id,m.guide.id);await m.state.starts[0].onFinished('complete');
 assert.equal((await m.row(id,m.sara)).state,'review');await m.offer(m.ben,id);const before=await refs(m);
 await m.tasks.allow(before.ben.id,m.guide.id);await m.state.starts[1].onFinished('complete');
 const now=await refs(m);assert.equal(now.sara.id,before.sara.id);assert.equal(now.ben.id,before.ben.id);assert.equal(now.sara.state,'review');assert.equal(now.ben.state,'review');
 for(const act of [()=>m.tasks.sendAnswer(id,'x'),()=>m.tasks.dropAnswer(id)])await assert.rejects(act,/people_unavailable/);
 const sent=[];m.state.control={pin(){},unpin(){},pinnedPublicKey:()=>null,request:async(peer,operation,input)=>{sent.push({peer,operation,input});return {received:true};}};
 await m.tasks.sendAnswer(now.sara.id,'For Sara');assert.equal((await m.row(id,m.ben)).state,'review');await m.tasks.dropAnswer(now.ben.id);await m.tasks.retryUndelivered();
 const [s,b]=[await m.row(id,m.sara),await m.row(id,m.ben)];assert.deepEqual([s.state,s.answer,Number(s.delivered)],['done','For Sara',1]);assert.deepEqual([b.state,Number(b.delivered)],['failed',1]);
 assert.deepEqual(sent.find(x=>x.peer===m.sara.peer),{peer:m.sara.peer,operation:'person.task.answer',input:{taskId:id,state:'done',answer:'For Sara'}});
 const toBen=sent.filter(x=>x.peer===m.ben.peer);assert.ok(toBen.length>0);assert.ok(toBen.every(x=>x.input.taskId===id&&x.input.state==='failed'));});
test('a rule starts only the task of its own friend when the id is shared; its draft stays there',async()=>{const m=await make();await m.tasks.allow(await m.offer(),m.guide.id,true);
 const id=await m.offer(m.ben);await m.offer(m.sara,id);assert.equal((await m.row(id,m.sara)).state,'running');assert.equal((await m.row(id,m.ben)).state,'waiting');
 await m.state.starts[1].onFinished('error');assert.equal((await m.row(id,m.sara)).state,'review');assert.equal((await m.row(id,m.ben)).state,'waiting');});
for(const [name,act,ended] of [['drop',(m,id)=>m.tasks.dropAnswer(id),'failed'],['answer',(m,id)=>m.tasks.sendAnswer(id,'By hand'),'done']]){
 test(`a failed start against ${name}: the task stays ended and no rule is kept`,async()=>{const m=await make(),id=await m.offer();m.state.code=429;m.state.onStart=()=>act(m,id);
  await assert.rejects(()=>m.tasks.allow(id,m.guide.id,true),/task_start/);assert.equal((await m.row(id)).state,ended);assert.deepEqual(await m.rules(),[]);assert.equal(m.state.starts.length,1);});
}
test('a task the owner ended while it starts does not run',async()=>{const m=await make(),id=await m.offer();m.state.onStart=()=>m.tasks.dropAnswer(id);
 await assert.rejects(()=>m.tasks.allow(id,m.guide.id),/task_start/);assert.equal((await m.row(id)).state,'failed');});
test('"Stop always" during an Allow always wins; the allowed task itself runs on',async()=>{const m=await make(),id=await m.offer();m.state.onStart=()=>m.tasks.stopAlways(m.sara.link.linkId);
 assert.equal((await m.tasks.allow(id,m.guide.id,true)).always,false);assert.equal((await m.row(id)).state,'running');assert.deepEqual(await m.rules(),[]);
 m.state.onStart=null;const next=await m.offer();assert.equal((await m.row(next)).state,'waiting');
 assert.equal((await m.tasks.allow(next,m.guide.id,true)).always,true,'a later choice counts again');assert.equal((await m.rules()).length,1);});
test('"Stop always" for another friend changes nothing here',async()=>{const m=await make(),id=await m.offer();m.state.onStart=()=>m.tasks.stopAlways(m.ben.link.linkId);assert.equal((await m.tasks.allow(id,m.guide.id,true)).always,true);});
test('"Stop always" while a task starts by itself: it goes back to waiting and leaves no chat',async()=>{const m=await make();await m.tasks.allow(await m.offer(),m.guide.id,true);
 m.state.onStart=()=>m.tasks.stopAlways(m.sara.link.linkId);const id=await m.offer(),r=await m.row(id);
 assert.equal(r.state,'waiting');assert.equal(r.session_id,null);assert.equal((await chats.listConversations(m.owner)).length,1);});
test('offers arriving together never pass the limit, and the same offer twice starts once',async()=>{const m=await make();await m.tasks.allow(await m.offer(),m.guide.id,true);
 const same=randomUUID();await Promise.all([m.offer(m.sara,same),m.offer(m.sara,same),...Array.from({length:5},()=>m.offer())]);
 const open=await q.all("SELECT id FROM people_tasks WHERE user_id=? AND state='running'",m.owner);assert.equal(open.length,3);assert.equal(m.state.starts.length,3);assert.equal(new Set(m.state.starts.map(s=>s.c.id)).size,3);});
test('a run that ends late does not reopen a task the owner already ended',async()=>{const m=await make(),id=await m.offer();await m.tasks.allow(id,m.guide.id);
 const ending=m.state.starts[0].onFinished('complete');await Promise.allSettled([m.tasks.dropAnswer(id),ending]);assert.equal((await m.row(id)).state,'failed');});
test('a delivered answer is marked only on the computer it went to',async()=>{const m=await make(),id=await m.offer();await m.tasks.allow(id,m.guide.id);await m.tasks.sendAnswer(id,'Ready');await m.offer(m.ben,id);
 await q.run("UPDATE people_tasks SET state='done',answer='Other',delivered=0 WHERE user_id=? AND device_id=? AND id=?",m.owner,m.ben.peer,id);
 m.state.control={request:async peer=>({received:peer===m.sara.peer})};await m.tasks.retryUndelivered();
 assert.equal(Number((await m.row(id,m.sara)).delivered),1);assert.equal(Number((await m.row(id,m.ben)).delivered),0);assert.equal((await m.row(id,m.ben)).answer,'Other');});
