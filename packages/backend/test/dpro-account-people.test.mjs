process.env.GIRRU_TEST_PAIRING_ONLY='1';
// CP17: the desktop reaches the account service's people operations through the owner-only runtime.
import test from 'node:test';import assert from 'node:assert/strict';import {createDproHarness} from './fixtures/dpro-harness.mjs';
const h=await createDproHarness(),{peers,until}=h;test.after(()=>h.close());
test('your ID, nickname and an empty people list come from the account service',async()=>{
 const [a]=peers;await a.request('connect-start',{kind:'connect'});await until(async()=>(await a.request('flow-status')).state==='ready');await a.request('connect-finish');
 const me=await a.request('people',{action:'me'});
 assert.match(me.publicId,/^GR-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
 assert.deepEqual(await a.request('people',{action:'nickname',nickname:'Owner.One'}),{publicId:me.publicId,nickname:'owner.one'});
 assert.deepEqual(await a.request('people',{action:'find',query:me.publicId}),{found:false});
 assert.deepEqual(await a.request('people',{action:'list'}),{people:[],blocked:[]});
 assert.deepEqual(await a.request('people',{action:'requests'}),{incoming:[],outgoing:[]});
 await assert.rejects(()=>a.request('people',{action:'other'}),/input_invalid/);
 await assert.rejects(()=>a.request('people',{action:'me',secret:'x'}),/input_invalid/);
});
// Signing in again must never leave Computers waiting: nothing else chooses a workspace for the owner any more.
test('a signed-in computer without a workspace starts by itself, once, and keeps its ID while signed out',async()=>{
 const [,b]=peers;await b.request('connect-start',{kind:'connect'});await until(async()=>(await b.request('flow-status')).state==='ready');await b.request('connect-finish');
 const waiting=await b.request('status');
 if(waiting.view.deviceStatus!=='approved'){const [a]=peers,c=JSON.parse(Buffer.from(waiting.enrollmentCode.slice(waiting.enrollmentCode.indexOf(':')+1),'base64url').toString());await a.request('approve-device',{code:waiting.enrollmentCode,comparisonCode:c.comparisonCode,confirmed:true});await until(async()=>(await b.request('status')).view.deviceStatus==='approved');}
 assert.equal((await b.request('status')).active,false);
 await Promise.all([b.request('resume'),b.request('resume'),b.request('resume')]);
 const ready=await b.request('status');assert.equal(ready.active,true);assert.equal(ready.startProblem,null);assert.equal(ready.workspaces.length,1);assert.equal(ready.workspaces[0].mode,'independent');
 const me=await b.request('people',{action:'me'});assert.deepEqual((await b.request('status')).person,{publicId:me.publicId,nickname:me.nickname});
 await b.request('signout');const out=await b.request('status');assert.equal(out.connected,false);assert.equal(out.active,false);assert.equal(out.person.publicId,me.publicId);
});
test('a page that reconnects while the owner signs out never brings the account back',async()=>{
 const [,b]=peers;await b.request('connect-start',{kind:'connect'});await until(async()=>(await b.request('flow-status')).state==='ready');await b.request('connect-finish');await b.request('resume');
 assert.equal((await b.request('status')).active,true);
 // The account service answers slowly: the page asks again in the middle of the sign-out.
 await b.request('slow-cloud',{ms:400});
 const out=b.request('signout');await new Promise(r=>setTimeout(r,250));const again=[0,1].map(()=>b.request('resume').then(()=>'connected',e=>String(e.message)));
 await out;for(const r of await Promise.all(again))assert.match(r,/account_sign_in_required/);
 const s=await b.request('status');assert.equal(s.connected,false);assert.equal(s.active,false);
});
test('after an account recovery nothing starts by itself: the owner still chooses the workspace',async()=>{
 const [a]=peers;await a.request('choose',{mode:'independent',label:'Mine',confirmed:true});
 await a.request('resume');assert.equal((await a.request('status')).active,true);
 await a.request('connect-start',{kind:'recover'});assert.equal((await a.request('status')).active,false);
 await a.request('resume');assert.equal((await a.request('status')).active,false,'a waiting recovery stays frozen while the page keeps asking');
 await until(async()=>(await a.request('flow-status')).state==='ready');await a.request('connect-finish');
 await a.request('resume');const s=await a.request('status');
 assert.equal(s.active,false);assert.equal(s.startProblem,'account_workspace_choice_required');assert.ok(s.workspaces.every(w=>w.state==='needs_review'));
});
