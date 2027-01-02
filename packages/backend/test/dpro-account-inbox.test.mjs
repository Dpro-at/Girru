process.env.GIRRU_TEST_PAIRING_ONLY='1';
// The Inbox between two own computers through the real account service, relay and HTTP route.
import test from 'node:test';import assert from 'node:assert/strict';import {createDproHarness} from './fixtures/dpro-harness.mjs';
const h=await createDproHarness(),{peers,until}=h;test.after(()=>h.close());
const [a,b]=peers,people=(p,action,more={})=>p.request('people',{action,...more});
async function connect(p){await p.request('connect-start',{kind:'connect'});await until(async()=>(await p.request('flow-status')).state==='ready');return p.request('connect-finish');}
const code=text=>JSON.parse(Buffer.from(text.slice(text.indexOf(':')+1),'base64url').toString('utf8'));
let idB,thread;
const texts=async(p,threadId)=>(await people(p,'inbox-messages',{threadId})).messages.map(m=>[m.direction,m.text,m.state]);
const open=(p,more)=>people(p,'inbox-open',more).then(r=>r.thread);

test('two approved computers write to each other, personally and to an agent',async()=>{
 await connect(a);await connect(b);
 const status=await b.request('status'),c=code(status.enrollmentCode),approved=await a.request('approve-device',{code:status.enrollmentCode,comparisonCode:c.comparisonCode,confirmed:true}),source=code(approved.sourceCode);
 await b.request('pin-source',{code:approved.sourceCode,comparisonCode:source.comparisonCode,confirmed:true});
 idB=(await b.request('status')).view.deviceId;
 thread=await open(a,{deviceId:idB});await people(a,'inbox-send',{threadId:thread.id,text:'hello from a'});
 const there=await until(async()=>(await people(b,'inbox')).threads.find(t=>t.kind==='device'&&t.last?.text==='hello from a'));
 await people(b,'inbox-send',{threadId:there.id,text:'hello from b'});
 await until(async()=>(await texts(a,thread.id)).some(x=>x[1]==='hello from b'));
 const agents=await until(async()=>{const r=await people(a,'inbox-agents',{deviceId:idB});return r.live&&r;});assert.ok(agents.agents.some(x=>x.agentId==='dpro_fixture_worker'));
 const agent=await open(a,{deviceId:idB,agentId:'dpro_fixture_worker'});assert.equal(agent.kind,'device-agent');await people(a,'inbox-send',{threadId:agent.id,text:'for the agent'});
 await until(async()=>(await people(b,'inbox')).threads.some(t=>t.as?.agentId==='dpro_fixture_worker'));
 assert.equal((await b.request('stats')).effects,0,'no agent was started');
});
test('the HTTP route takes the Inbox and the friends chat fields, and still refuses others',async()=>{
 const {url,token}=await a.request('http'),post=body=>fetch(url+'/api/computers/account/people',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(body)});
 const read=await post({action:'inbox-messages',threadId:thread.id,looking:true});assert.equal(read.status,200);assert.ok((await read.json()).messages.length>=2);
 assert.equal((await post({action:'messages',publicId:'GR-AAAA-BBBB',looking:true})).status,200);
 assert.equal((await (await post({action:'inbox',user:'x'})).json()).code,'account_input_invalid');
});
test('a removed computer gets nothing more; what is here can still be read',async()=>{
 await a.request('revoke',{deviceId:idB});
 await assert.rejects(()=>people(a,'inbox-send',{threadId:thread.id,text:'after'}),/computer_unavailable/);
 assert.ok((await texts(a,thread.id)).length>=2);
});
test('signed out, the Inbox can be read but not written',async()=>{
 await a.request('signout');assert.ok((await texts(a,thread.id)).length>=2);
 await assert.rejects(()=>people(a,'inbox-send',{threadId:thread.id,text:'x'}),/sign_in_required/);
});
