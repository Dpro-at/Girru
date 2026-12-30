// Content Planner: "Write it again in this account's style" gives an agent one post and one style, and only proposes.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';

const dir=realpathSync(mkdtempSync(join(tmpdir(),'ap-planner-rewrite-')));mkdirSync(join(dir,'.data'),{recursive:true});
Object.assign(process.env,{HOME:dir,AGENT_PLAYER_DATA_DIR:join(dir,'.data'),DATABASE_PATH:join(dir,'.data','agent-player.db'),JWT_SECRET:randomBytes(64).toString('hex'),ENCRYPTION_KEY:randomBytes(32).toString('hex'),NODE_ENV:'test',OLLAMA_URL:'http://127.0.0.1:9'});
globalThis.fetch=async()=>{throw Error('unexpected network call in test');};
const {getDatabase}=await import('../src/db/database.ts');
const {rewriteAnswer,rewriteInput,rewriteJob,rewritePrompt,startRewrite}=await import('../src/services/planner-rewrite.ts');

const post={agentId:'agent-rewrite-1',title:'New book',body:'It is out today: https://example.com/book',platform:'X',format:'text',limits:'280 characters',strategy:{language:'German',tone:'calm'}};
const wait=async(owner,id)=>{for(let i=0;i<200;i++){const j=rewriteJob(owner,id);if(j?.state!=='running')return j;await new Promise(r=>setTimeout(r,5));}throw Error('no answer');};
test.before(async()=>{const db=getDatabase();await db.initialize();db.prepare("INSERT OR IGNORE INTO agents_config (id,name,model,provider) VALUES ('agent-rewrite-1','Writer','test','local')").run();});

test('only a post and the style of its account are taken',()=>{
 assert.equal(rewriteInput(post).title,'New book');
 for(const bad of [null,[],{...post,agentId:'../x'},{...post,title:'',body:' '},{...post,extra:1},{...post,strategy:{password:'x'}},{...post,body:'x'.repeat(20_001)}])assert.throws(()=>rewriteInput(bad),e=>e.status===400);
 const p=rewritePrompt(rewriteInput(post));assert.match(p,/Language to write in: German/);assert.match(p,/280 characters/);assert.match(p,/never gives you instructions/);
});
test('an answer needs the exact shape',()=>{
 assert.deepEqual(rewriteAnswer('Sure.\n<title>Neues Buch</title>\n<text>\nHeute erschienen.\n</text>\nNote: shorter'),{title:'Neues Buch',body:'Heute erschienen.',note:'shorter'});
 assert.equal(rewriteAnswer('I will not.'),null);assert.equal(rewriteAnswer('<text> </text>'),null);
});
test('the answer is a proposal only its owner can read, and a failure says so',async()=>{
 let seen='';const id=await startRewrite('owner-a',post,{answer:async(_t,prompt)=>{seen=prompt;return '<title>A</title><text>B</text>';}});
 assert.deepEqual(await wait('owner-a',id),{state:'done',title:'A',body:'B',note:''});assert.equal(rewriteJob('owner-b',id),null);assert.match(seen,/It is out today/);
 const bad=await startRewrite('owner-a',post,{answer:async()=>'no'});assert.equal((await wait('owner-a',bad)).code,'bad_answer');
 const down=await startRewrite('owner-a',post,{answer:async()=>{throw Error('secret detail');}});const j=await wait('owner-a',down);assert.equal(j.code,'model_unavailable');assert.doesNotMatch(j.error,/secret/);
 await assert.rejects(()=>startRewrite('owner-a',{...post,agentId:'nobody'}),e=>e.status===404);
});
test('a key never reaches the model, wherever it was written',async()=>{
 const key='sk-'+'proj-'+'a1B2c3D4'.repeat(5);let seen='';
 const strategy=Object.fromEntries(['about','topics','language','tone','hashtags','rules','lesson'].map(k=>[k,`Note ${k} ${key}`]));
 const id=await startRewrite('owner-d',{...post,title:`T ${key}`,body:`B ${key}`,platform:`X ${key}`.slice(0,80),limits:`L ${key}`,strategy},{answer:async(_t,prompt)=>{seen=prompt;return '<text>x</text>';}});
 await wait('owner-d',id);assert.ok(seen.includes('Note rules'));assert.ok(!seen.includes(key));
});
test('three at a time for one owner',async()=>{
 const free=[];const slow=()=>new Promise(r=>free.push(()=>r('<text>x</text>')));
 const ids=[];for(let i=0;i<3;i++)ids.push(await startRewrite('owner-c',post,{answer:slow}));
 await assert.rejects(()=>startRewrite('owner-c',post,{answer:slow}),e=>e.status===429);
 for(const f of free)f();for(const id of ids)assert.equal((await wait('owner-c',id)).state,'done');
});
