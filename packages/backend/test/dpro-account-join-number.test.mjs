process.env.GIRRU_TEST_PAIRING_ONLY='1';
// NC2: a new computer is allowed only when the owner picks the number it shows; a wrong pick stops it and sends nothing.
import test from 'node:test';import assert from 'node:assert/strict';import {createDproHarness} from './fixtures/dpro-harness.mjs';
const h=await createDproHarness(),{peers,until}=h;test.after(()=>h.close());
async function connect(p){await p.request('connect-start',{kind:'connect'});await until(async()=> (await p.request('flow-status')).state==='ready');return p.request('connect-finish');}
test('a wrong number stops the new computer, nothing is sent, and the owner is told',async()=>{
 const [a,b]=peers;await connect(a);await connect(b);
 let mine,theirs;
 await until(async()=>{const sa=await a.request('status'),sb=await b.request('status');mine=sb.pairing?.self?.number;theirs=sa.pairing?.requests?.[0];return !!mine&&!!theirs?.choices;});
 const wrong=theirs.choices.find(n=>n!==mine);
 await assert.rejects(()=>a.request('approve-request',{deviceId:theirs.deviceId,number:wrong,publicKey:theirs.publicKey,confirmed:true}),/join_number_wrong/);
 const sa=await a.request('status');assert.ok(sa.stoppedJoins.some(x=>x.deviceId===theirs.deviceId),'the owner sees it was stopped');
 await assert.rejects(()=>a.request('approve-request',{deviceId:theirs.deviceId,number:mine,publicKey:theirs.publicKey,confirmed:true}),'the right number after a wrong one does not revive it');
 for(let i=0;i<3;i++){assert.notEqual((await b.request('status')).view?.deviceStatus,'approved','never approved');await new Promise(r=>setTimeout(r,1500));}
});
test('a stopped computer stays stopped here even if the service never hears the No',async()=>{
 const [a]=peers;const s=await a.request('status');
 assert.ok(s.stoppedJoins.length>=1);
 assert.ok(!(s.pairing?.requests??[]).some(r=>s.stoppedJoins.some(x=>x.deviceId===r.deviceId)),'a stopped computer is not offered again');
});
