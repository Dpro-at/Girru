process.env.GIRRU_TEST_PAIRING_ONLY='1';
// B2: a second computer joins after a Yes on the first one (both show the same pictures), a third joins with the account's authenticator code.
import test from 'node:test';import assert from 'node:assert/strict';import {createDproHarness} from './fixtures/dpro-harness.mjs';
const T=await import('../src/auth/verification/totp.ts');
const h=await createDproHarness(),{peers,until}=h;test.after(()=>h.close());
async function connect(p){await p.request('connect-start',{kind:'connect'});await until(async()=> (await p.request('flow-status')).state==='ready');return p.request('connect-finish');}
test('Yes on the first computer adds the second; both computed the same pictures without carrying a code',async()=>{
 const [a,b]=peers;await connect(a);await connect(b);
 assert.equal((await b.request('status')).view.deviceStatus,'pending');
 let mine,theirs;
 await until(async()=>{const sa=await a.request('status'),sb=await b.request('status');mine=sb.pairing?.self?.number;theirs=sa.pairing?.requests?.[0];return !!mine&&!!theirs?.choices;});
 assert.ok(Number.isInteger(mine)&&mine>=10&&mine<=99);assert.equal(theirs.code,undefined,'the screens never get the code itself');assert.equal(theirs.choices.length,3);assert.ok(theirs.choices.includes(mine),'the number it shows is one of the three');assert.equal(new Set(theirs.choices).size,3);
 await assert.rejects(()=>a.request('approve-request',{deviceId:theirs.deviceId,number:mine,publicKey:theirs.publicKey,confirmed:false}));
 await assert.rejects(()=>a.request('approve-request',{deviceId:theirs.deviceId,comparisonCode:'0'.repeat(12),publicKey:theirs.publicKey,confirmed:true}),'the old one-click Yes is refused');
 assert.deepEqual(await a.request('approve-request',{deviceId:theirs.deviceId,number:mine,publicKey:theirs.publicKey,confirmed:true}),{approved:true});
 await until(async()=>{const s=await b.request('status');return s.view?.deviceStatus==='approved'&&s.pairing?.self===null;});
});
test('the account authenticator code adds a third computer, and the first computer is told',async()=>{
 const [a,,c]=peers;
 assert.deepEqual(await a.request('twofactor',{action:'status'}),{enabled:false,available:true});
 const {secret}=await a.request('twofactor',{action:'setup'});const now=()=>T.hotp(T.decodeSecret(secret),BigInt(Math.floor(Date.now()/30000)));
 assert.deepEqual(await a.request('twofactor',{action:'enable',code:now()}),{enabled:true});
 await connect(c);assert.equal((await c.request('status')).view.deviceStatus,'pending');
 await new Promise(r=>setTimeout(r,31000-Date.now()%30000));
 await assert.rejects(()=>c.request('join-with-code',{code:'000000',confirmed:true}));
 assert.deepEqual(await c.request('join-with-code',{code:now(),confirmed:true}),{joined:true});
 assert.equal((await c.request('status')).view.deviceStatus,'approved');
 const cid=(await c.request('status')).view.deviceId;let item;await until(async()=>{item=((await a.request('status')).pairing?.addedWithCode??[]).find(x=>x.deviceId===cid);return !!item;});
 let cCheck;await until(async()=>(cCheck=(await c.request('status')).pairing?.thisComputerCheck));/* the joined computer learns its check code a moment later on a slow runner */const cNumber=(await c.request('status')).pairing.thisComputerNumber;assert.equal(item.checkCode,cCheck,'Keep also shows the full check code (its key had no commit-reveal)');assert.ok(item.choices.includes(cNumber),'the joined computer shows one of the three numbers');
 await assert.rejects(()=>a.request('keep-added',{deviceId:cid,publicKey:item.publicKey,checkCode:cCheck,confirmed:true}),'the old code-only Keep is refused');
 await assert.rejects(()=>a.request('keep-added',{deviceId:cid,publicKey:item.publicKey,number:cNumber,confirmed:true}),'the number alone is not enough to keep a computer that joined on the service’s word');
 assert.deepEqual(await a.request('keep-added',{deviceId:cid,publicKey:item.publicKey,number:cNumber,checkCode:cCheck,confirmed:true}),{kept:true},'only Keep with the number it shows pins a computer added with the code');
 await until(async()=>!((await a.request('status')).pairing?.addedWithCode??[]).some(x=>x.deviceId===cid));
});
test('NC2: the three numbers always hold the right one, never two close ones, and stay the same for one code',async()=>{
 const P=await import('../src/accounts/protocol.ts');
 for(let i=0;i<500;i++){const code=P.digest(String(i)).slice(0,12),n=P.joinNumber(code),c=P.joinChoices(code);assert.ok(n>=10&&n<=99);assert.equal(c.length,3);assert.ok(c.includes(n));for(const x of c)for(const y of c)if(x!==y)assert.ok(Math.abs(x-y)>=5);assert.deepEqual(P.joinChoices(code),c);}
 const at=new Set();for(let i=0;i<300;i++){const code=P.digest('p'+i).slice(0,12);at.add(P.joinChoices(code).indexOf(P.joinNumber(code)));}assert.equal(at.size,3,'the right number is not always in the same place');
});
