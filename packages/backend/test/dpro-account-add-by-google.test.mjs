// D11 (owner, 2026-11-10): signing in with Google on the app adds the computer. Since ACCOUNT-ONLINE-01 (2026-12-14) it is trusted by itself; the other computers are told once.
import test from 'node:test';import assert from 'node:assert/strict';import {createDproHarness} from './fixtures/dpro-harness.mjs';
const h=await createDproHarness(),{peers,until}=h;test.after(()=>h.close());
async function connect(p){await p.request('connect-start',{kind:'connect'});await until(async()=> (await p.request('flow-status')).state==='ready');return p.request('connect-finish');}
// ACCOUNT-ONLINE-01 (owner, 2026-12-14): one sign-in. The computers trust each other by themselves, with no Keep and no number; the first one is told once and can Remove it.
test('the second computer is added by signing in, and the first one trusts it and is told once',async()=>{
 const [a,b]=peers;await connect(a);await connect(b);
 assert.equal((await b.request('status')).view.deviceStatus,'approved');
 const second=(await b.request('status')).view.deviceId;
 const told=await until(async()=>{await a.request('status');const n=(await a.request('notices')).filter(x=>JSON.parse(x.meta).join?.kind==='added');return n.length?n:false;});
 assert.equal(told.length,1);assert.equal(JSON.parse(told[0].meta).join.deviceId,second);
 const s=await a.request('status');
 assert.deepEqual(s.pairing?.addedWithCode??[],[]);assert.deepEqual(s.trust??[],[]);
 assert.ok(!(await a.request('notices')).some(x=>JSON.parse(x.meta).join?.kind==='joined'));
});
test('both computers trust each other with no question, so each can ask the other what it shares',async()=>{
 const [a,b]=peers,first=(await a.request('status')).view.deviceId,second=(await b.request('status')).view.deviceId;
 const fromB=await until(async()=>{await b.request('status');try{return await b.request('source',{deviceId:first});}catch(e){if(/account_peer_pin_required/.test(e.message))return false;throw e;}});
 assert.ok(fromB);
 const fromA=await until(async()=>{await a.request('status');try{return await a.request('source',{deviceId:second});}catch(e){if(/account_peer_pin_required/.test(e.message))return false;throw e;}});
 assert.ok(fromA);
 assert.deepEqual((await b.request('status')).trust??[],[]);
});
test('⋯ › Check the code: both computers show the same code for each other, and reading it changes nothing',async()=>{
 const [a,b]=peers,first=(await a.request('status')).view.deviceId,second=(await b.request('status')).view.deviceId;
 const onA=await a.request('device-code',{deviceId:second}),onB=await b.request('device-code',{deviceId:first});
 assert.equal(onA.code,onB.code);assert.match(onA.code,/^[A-Z0-9]{6,}$/);assert.equal(onA.deviceId,second);
 await assert.rejects(()=>a.request('device-code',{deviceId:first}),/account_peer_unavailable/,'never this computer itself');
 assert.deepEqual((await a.request('status')).trust??[],[]);
});
test('the computer added by signing in is never asked to keep itself',async()=>{
 const [,b]=peers,self=(await b.request('status')).view.deviceId;
 for(let i=0;i<3;i++){const s=await b.request('status');assert.ok(!(s.pairing?.addedWithCode??[]).some(a=>a.deviceId===self));await new Promise(r=>setTimeout(r,2100));}
});

