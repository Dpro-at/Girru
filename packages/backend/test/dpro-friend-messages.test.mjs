process.env.GIRRU_TEST_PAIRING_ONLY='1';
// Two friends write to each other through the real account service and relay. Messages stay on the two main computers.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createDproHarness} from './fixtures/dpro-harness.mjs';
const h=await createDproHarness({subjects:['111111','222222','333333']}),{peers,until}=h;test.after(()=>h.close());
const [mohamed,sara,stranger]=peers,people=(p,action,more={})=>p.request('people',{action,...more});
async function connect(p){await p.request('connect-start',{kind:'connect'});await until(async()=>(await p.request('flow-status')).state==='ready');return p.request('connect-finish');}
let m,s,link,back;
const texts=async(p,who)=>(await people(p,'messages',{publicId:who})).messages.map(x=>[x.direction,x.text,x.state]);
const bytes=i=>Buffer.concat(['messages.db','messages.db-journal'].map(f=>path.join(h.root,'profile-'+i,'data','friends',f)).filter(f=>fs.existsSync(f)).map(f=>fs.readFileSync(f)));
test('friends write both ways; the order stays and a new message is counted and told without its text',async()=>{
 for(const p of peers)await connect(p);
 m=await people(mohamed,'me');s=await people(sara,'me');
 await people(mohamed,'request',{publicId:s.publicId});const ask=(await people(sara,'requests')).incoming[0];
 await people(sara,'accept',{linkId:ask.linkId,code:ask.code,confirmed:true});
 link=(await people(mohamed,'list')).people[0];back=(await people(sara,'list')).people[0];
 assert.equal((await people(mohamed,'main')).here,true,'the only computer is the main one');
 for(const text of ['Hi Sara, violet-comet-77','second','third'])await people(mohamed,'send-message',{linkId:link.linkId,text});
 await until(async()=>(await texts(sara,m.publicId)).length===3);
 assert.deepEqual(await texts(sara,m.publicId),[['in','Hi Sara, violet-comet-77','received'],['in','second','received'],['in','third','received']]);
 await until(async()=>(await texts(mohamed,s.publicId)).every(x=>x[2]==='delivered'));
 const list=await people(sara,'chats');assert.equal(list.unread,3);assert.equal(list.chats[0].last.text,'third');
 const notes=await sara.request('friend-notices');assert.ok(notes.length>=1);assert.ok(!JSON.stringify(notes).includes('violet-comet-77'));assert.ok(!JSON.stringify(notes).includes('third'));
 await people(sara,'messages',{publicId:m.publicId,looking:true});assert.equal((await people(sara,'chats')).unread,0);
 await people(sara,'send-message',{linkId:back.linkId,text:'مرحبا 👋'});
 await until(async()=>(await texts(mohamed,s.publicId)).some(x=>x[1]==='مرحبا 👋'));
});
test('messages are not in the work database, not readable in their file and not on the account service',async()=>{
 const word='violet-comet-77';
 for(const i of [0,1]){assert.ok(bytes(i).length>0);assert.ok(!bytes(i).includes(word));
  for(const f of fs.readdirSync(path.join(h.root,'profile-'+i)).filter(f=>f.startsWith('app.db')))assert.ok(!fs.readFileSync(path.join(h.root,'profile-'+i,f)).includes(word),f);}
 for(const f of fs.readdirSync(path.join(h.root,'server')))assert.ok(!fs.readFileSync(path.join(h.root,'server',f)).includes(word),f);
 const {isLocalTable}=await import('../src/services/online/changes.ts');assert.equal(typeof isLocalTable,'function');
 assert.ok(!/friends/.test(fs.readFileSync(new URL('../src/services/backups.ts',import.meta.url),'utf8')),'the backup does not take the friends folder');
});
test('Delete for me stays here; Delete for both removes the own message on both, never the friend\'s',async()=>{
 const mine=(await people(mohamed,'messages',{publicId:s.publicId})).messages,find=t=>mine.find(x=>x.text===t);
 await people(mohamed,'delete-message',{publicId:s.publicId,messageId:find('second').id,mine:true,both:false});
 await people(mohamed,'delete-message',{publicId:s.publicId,messageId:find('third').id,mine:true,both:true});
 await assert.rejects(()=>people(mohamed,'delete-message',{publicId:s.publicId,messageId:find('مرحبا 👋').id,mine:false,both:true}),/input_invalid/);
 await until(async()=>!(await texts(sara,m.publicId)).some(x=>x[1]==='third'));
 assert.ok((await texts(sara,m.publicId)).some(x=>x[1]==='second'));
 assert.deepEqual((await texts(mohamed,s.publicId)).map(x=>x[1]),['Hi Sara, violet-comet-77','مرحبا 👋']);
});
test('text rules, and someone who is not a friend cannot write',async()=>{
 for(const text of ['','   ','x'.repeat(4001),'a\u0000b',5])await assert.rejects(()=>people(mohamed,'send-message',{linkId:link.linkId,text}),/friends_text/);
 await assert.rejects(()=>people(stranger,'send-message',{linkId:link.linkId,text:'hello'}),/unavailable/);
 const seen=await texts(sara,m.publicId);assert.ok(!seen.some(x=>x[1]==='hello'));
});
test('a friend who is off gets it later; signed out, the messages are still here to read and delete',async()=>{
 await sara.request('signout');
 const local=await texts(sara,m.publicId);assert.ok(local.length>=2);
 await assert.rejects(()=>people(sara,'send-message',{linkId:back.linkId,text:'x'}),/sign_in_required/);
 await people(mohamed,'send-message',{linkId:link.linkId,text:'for later'});
 assert.equal((await texts(mohamed,s.publicId)).at(-1)[2],'waiting');
 await connect(sara);
 await until(async()=>(await texts(sara,m.publicId)).some(x=>x[1]==='for later'),90000);
});
test('after a friend is removed nothing more leaves, and the old messages stay until they are deleted',async()=>{
 await people(sara,'remove',{linkId:back.linkId,confirmed:true});
 await assert.rejects(async()=>{for(let i=0;i<80;i++){await people(mohamed,'send-message',{linkId:link.linkId,text:'still there?'});await new Promise(r=>setTimeout(r,100));}},/unavailable/);
 await until(async()=>!(await texts(mohamed,s.publicId)).some(x=>x[2]==='waiting'));
 assert.ok(!(await texts(sara,m.publicId)).some(x=>x[1]==='still there?'));
 await assert.rejects(()=>people(sara,'clear-chat',{publicId:m.publicId}),/input_invalid/);
 await people(sara,'clear-chat',{publicId:m.publicId,confirmed:true});assert.deepEqual((await people(sara,'chats')).chats,[]);
});
