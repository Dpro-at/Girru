// D11 (owner, 2026-11-10): signing in with Google on the app adds the computer. Since ACCOUNT-ONLINE-01 (2026-12-14) it is trusted by itself after the Girru password; the other computers are told once.
import test from 'node:test';import assert from 'node:assert/strict';import {createDproHarness} from './fixtures/dpro-harness.mjs';
const h=await createDproHarness(),{peers,until}=h;test.after(()=>h.close());
async function connect(p){await p.request('connect-start',{kind:'connect'});await until(async()=> (await p.request('flow-status')).state==='ready');return p.request('connect-finish');}
// ACCOUNT-ONLINE-01 (owner, 2026-12-14): one sign-in and the required Girru password. The first computer sets it; a computer added with Google is trusted only after the right password, with no Keep and no number; the first one is told once and can Remove it.
test('the first computer must set the Girru password, and gets a recovery key once',async()=>{
 const [a]=peers;await connect(a);
 const need=await until(async()=>(await a.request('status')).password??false);assert.deepEqual(need,{set:false,needed:'set',changedAt:null});
 await assert.rejects(()=>a.request('password-set',{password:'short',confirmed:true}),/account_password_short/);
 const r=await a.request('password-set',{password:'a long girru password',confirmed:true});assert.equal(r.set,true);assert.match(r.recoveryKey,/^([0-9A-Z]{4}-){12}[0-9A-Z]{4}$/);
 {const pw=(await a.request('status')).password;assert.equal(typeof pw.changedAt,'number','when the password was set');assert.deepEqual({...pw,changedAt:0},{set:true,needed:null,changedAt:0});}
});
test('a computer added with Google waits for the password: not trusted, no question on the first; the right password trusts it and the first is told once',async()=>{
 const [a,b]=peers;await connect(b);
 assert.equal((await b.request('status')).view.deviceStatus,'approved');
 const second=(await b.request('status')).view.deviceId;
 {const pw=await until(async()=>(await b.request('status')).password??false);assert.deepEqual({...pw,changedAt:0},{set:true,needed:'unlock',changedAt:0});}
 for(let i=0;i<2;i++){const s=await a.request('status');assert.ok(!(s.trust??[]).some(t=>t.deviceId===second),'no Is it yours? question');assert.ok(!(await a.request('notices')).some(x=>JSON.parse(x.meta).join?.deviceId===second));await new Promise(r=>setTimeout(r,2100));}
 await assert.rejects(()=>b.request('password-unlock',{password:'not the password'}),/account_password_wrong/);
 assert.deepEqual(await b.request('password-unlock',{password:'a long girru password'}),{unlocked:true});
 {const pw=(await b.request('status')).password;assert.deepEqual({...pw,changedAt:0},{set:true,needed:null,changedAt:0});}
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

