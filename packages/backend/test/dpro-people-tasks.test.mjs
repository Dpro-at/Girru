process.env.GIRRU_TEST_PAIRING_ONLY='1';
// CP17 D: two different Girru accounts link, then one sends a task to the other through the real relay.
// Nothing runs until the receiver allows it; only the answer goes back.
import test from 'node:test';import assert from 'node:assert/strict';import {createDproHarness} from './fixtures/dpro-harness.mjs';
const h=await createDproHarness({subjects:['111111','222222','333333']}),{peers,until}=h;test.after(()=>h.close());
const [mohamed,sara,stranger]=peers;
async function connect(p){await p.request('connect-start',{kind:'connect'});await until(async()=>(await p.request('flow-status')).state==='ready');return p.request('connect-finish');}
let link;
test('two accounts link with the 90-second code',async()=>{
 for(const p of [mohamed,sara,stranger])await connect(p);
 const [m,s]=[await mohamed.request('people',{action:'me'}),await sara.request('people',{action:'me'})];
 await sara.request('people',{action:'nickname',nickname:'sara.dev'});
 assert.equal((await mohamed.request('people',{action:'find',query:'sara.dev'})).found,true);
 await mohamed.request('people',{action:'request',publicId:s.publicId});
 const incoming=(await sara.request('people',{action:'requests'})).incoming[0];
 assert.equal(incoming.person.publicId,m.publicId);
 assert.equal((await sara.request('people',{action:'accept',linkId:incoming.linkId,code:incoming.code,confirmed:true})).linked,true);
 link=(await mohamed.request('people',{action:'list'})).people[0];
 assert.equal(link.person.nickname,'sara.dev');
 await sara.request('people',{action:'list'});
});
test('a task to a person waits for their Allow; Decline goes back to the sender',async()=>{
 const sent=await until(async()=>{try{return await mohamed.request('people',{action:'send',linkId:link.linkId,text:'Say which branch you are on.'});}catch{return null;}});
 assert.equal(sent.sent,true);
 const waiting=await until(async()=>(await sara.request('people',{action:'tasks'})).tasks.find(t=>t.id===sent.taskId&&t.state==='waiting'));
 assert.equal(waiting.direction,'in');assert.equal(waiting.person.name,(await mohamed.request('people',{action:'me'})).publicId);
 assert.equal(waiting.text,'Say which branch you are on.');
 assert.equal((await mohamed.request('people',{action:'tasks'})).tasks[0].state,'waiting');
 await assert.rejects(()=>sara.request('people',{action:'allow',taskId:sent.taskId}),/input_invalid/,'Allow needs an explicit confirmation');
 assert.deepEqual(await sara.request('people',{action:'decline-task',taskId:sent.taskId}),{declined:true});
 await until(async()=>(await mohamed.request('people',{action:'tasks'})).tasks.find(t=>t.id===sent.taskId)?.state==='declined');
});
test('Allow starts it in the receiver\'s own chat; nothing goes back until the receiver sends the answer',async()=>{
 const sent=await until(async()=>{try{return await mohamed.request('people',{action:'send',linkId:link.linkId,text:'Report the date.'});}catch{return null;}});
 await until(async()=>(await sara.request('people',{action:'tasks'})).tasks.find(t=>t.id===sent.taskId));
 // The fixture has no model: the run ends one way or another and leaves a draft for the receiver to check.
 await assert.rejects(()=>sara.request('people',{action:'allow',taskId:sent.taskId,confirmed:true}),/project_required/,'the receiver picks the project');
 const {projects}=await sara.request('people',{action:'task-setup'});
 assert.equal((await sara.request('people',{action:'allow',taskId:sent.taskId,projectId:projects[0].id,confirmed:true})).always,false);
 await until(async()=>(await sara.request('people',{action:'tasks'})).tasks.find(t=>t.id===sent.taskId)?.state==='review',180000);/* No model in the fixture: the run takes 30–60 s to end. */
 assert.equal((await mohamed.request('people',{action:'tasks'})).tasks.find(t=>t.id===sent.taskId).state,'waiting','no answer leaves by itself');
 await assert.rejects(()=>sara.request('people',{action:'send-answer',taskId:sent.taskId,text:'x'}),/input_invalid/);
 await sara.request('people',{action:'send-answer',taskId:sent.taskId,text:'Today is Wednesday. sk-ant-api03-'+'a'.repeat(90),confirmed:true});
 const back=await until(async()=>{const t=(await mohamed.request('people',{action:'tasks'})).tasks.find(x=>x.id===sent.taskId);return t?.state==='done'?t:null;});
 assert.match(back.answer,/^Today is Wednesday\./);assert.ok(!back.answer.includes('a'.repeat(90)),'secrets are removed before the answer leaves');
});
test('someone not linked cannot send a task; the link is needed both ways',async()=>{
 await assert.rejects(()=>stranger.request('people',{action:'send',linkId:link.linkId,text:'hello'}),/unavailable/);
 await sara.request('people',{action:'remove',linkId:link.linkId,confirmed:true});
 await assert.rejects(()=>mohamed.request('people',{action:'send',linkId:link.linkId,text:'still there?'}),/unavailable/);
});
