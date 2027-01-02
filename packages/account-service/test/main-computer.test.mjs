// The main computer: where friends' messages and tasks go. It never changes by itself.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {createHash,randomBytes} from 'node:crypto';
process.env.NODE_ENV='test';
const {AccountStore}=await import('../src/store.ts'),{AccountService}=await import('../src/service.ts'),C=await import('../src/contracts.ts'),{accountProofBody}=await import('../src/proof.ts'),E=await import('../../backend/src/phone/protocol/e2e.ts');
const {createIdentity,signCommand,publicKeyText}=E;
const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'girru-main-')));
let now=Date.UTC(2027,0,1,12,0,0);
const store=new AccountStore({databasePath:path.join(root,'db','metadata.db'),epochRoot:path.join(root,'epoch'),initializeNewStore:true,confirmedIndependentRetention:true});
const service=new AccountService({store,origin:'https://accounts.example.test/identity/v1',clientId:C.DEFAULT_GOOGLE_CLIENT_ID,secretKey:Buffer.alloc(32,7),verifyGoogle:async(token,_c,nonce)=>{const d=JSON.parse(token);assert.equal(d.nonce,nonce);return {issuer:'https://accounts.google.com',subject:d.subject,verifiedAt:now,expiresAt:now+300000};},temporaryTestOnly:true,now:()=>now});
test.after(()=>{service.close();store.close();});
const peer=()=>({key:createIdentity(),sequence:0,session:null});
const command=(p,ch,op,payload)=>signCommand(p.key,C.servicePeerId(service.origin),++p.sequence,accountProofBody(service.origin,ch,op,payload));
async function login(p,subject,extra={}){const publicKey=publicKeyText(p.key.publicKey),{challenge}=service.googleChallenge({publicKey}),payload={publicKey,idToken:JSON.stringify({nonce:challenge,subject}),label:'A computer',osFamily:'macos',appVersion:'1',confirmFirstDevice:true,...extra},r=await service.googleExchange({challenge,command:command(p,challenge,'google.exchange',payload),...payload});p.session=r.session;p.id=r.view.deviceId;return r;}
function request(p,op,payload={}){const {challenge}=service.requestChallenge(p.session.accessToken,{publicKey:publicKeyText(p.key.publicKey),operation:op,bodyHash:C.digest(C.canonical(payload))});return service.execute(p.session.accessToken,op,{challenge,command:command(p,challenge,op,payload),payload});}
const mac=peer(),pc=peer(),sara=peer();
const secret=randomBytes(32),proof=secret.toString('hex'),verifier=createHash('sha256').update(secret).digest('hex'),t=(n,l)=>randomBytes(n).toString('base64url').slice(0,l);
const confirmPc=()=>store.transaction(()=>store.run("UPDATE devices SET approved_via='kept' WHERE id=?",pc.id));

test('the only confirmed computer is the main one, and a second computer never moves it',async()=>{
  const r=await login(mac,'1');assert.ok(r.view.features.includes('main'));
  const first=request(mac,'people.main');
  assert.deepEqual([first.state,first.deviceId,first.second],['set',mac.id,null]);
  await login(pc,'1',{addByGoogle:true});
  assert.deepEqual(request(mac,'people.main').computers,[mac.id],'a Google sign-in alone is not confirmed');
  assert.throws(()=>request(pc,'main.choose',{deviceId:pc.id,confirmed:true}),/unconfirmed/);
  assert.throws(()=>request(mac,'main.choose',{deviceId:pc.id,confirmed:true}),/main_unavailable/);
  confirmPc();
  const both=request(pc,'people.main');assert.equal(both.deviceId,mac.id);assert.equal(both.computers.length,2);
});
test('a change needs a fresh Google sign-in and a second proof; wrong passwords count',async()=>{
  assert.throws(()=>request(pc,'main.choose',{deviceId:pc.id,confirmed:true}),/second_required/);
  request(mac,'vault.set',{kdf:{name:'scrypt',n:16384,r:8,p:1},salt:t(20,22),verifier,box:t(70,80),recoverySalt:t(20,22),recoveryVerifier:verifier,recoveryBox:t(70,80),confirmed:true});
  assert.equal(request(pc,'people.main').second,'password');
  assert.throws(()=>request(pc,'main.choose',{deviceId:pc.id,confirmed:true}),/second_required/);
  assert.throws(()=>request(pc,'main.choose',{deviceId:pc.id,confirmed:true,proof:'0'.repeat(64)}),/password_wrong/);
  now+=6*60000;
  assert.throws(()=>request(pc,'main.choose',{deviceId:pc.id,confirmed:true,proof}),/fresh_google/);
  await login(pc,'1',{addByGoogle:true});
  const r=request(pc,'main.choose',{deviceId:pc.id,confirmed:true,proof});
  assert.deepEqual([r.state,r.deviceId,r.changedAt],['set',pc.id,now]);
  assert.ok(store.one("SELECT 1 FROM security_audit WHERE event='main.changed' AND device_id=?",pc.id));
});
test('a friend learns only which key to send to; a removed main computer is asked about, never replaced',async()=>{
  await login(sara,'2');await login(mac,'1');
  const mine=request(mac,'people.me'),asked=request(sara,'people.request',{publicId:mine.publicId});
  request(mac,'people.accept',{linkId:asked.linkId,code:request(mac,'people.requests').incoming[0].code,confirmed:true});
  const seen=request(sara,'people.list').people[0];
  assert.deepEqual(seen.computers.filter(c=>c.main).map(c=>c.publicKey),[publicKeyText(pc.key.publicKey)]);
  for(const c of seen.computers)assert.deepEqual(Object.keys(c).filter(k=>k!=='main').sort(),['presence','publicKey']);
  request(mac,'device.revoke',{deviceId:pc.id,confirmed:true});
  const gone=request(mac,'people.main');assert.deepEqual([gone.state,gone.deviceId],['gone',null]);
  assert.equal(request(sara,'people.list').people[0].computers.some(c=>c.main),false);
  assert.throws(()=>request(mac,'main.choose',{deviceId:mac.id,confirmed:true}),/second_required/);
  assert.equal(request(mac,'main.choose',{deviceId:mac.id,confirmed:true,proof}).deviceId,mac.id);
});
test('with two-step sign-in on, the Girru password alone never changes the main computer',async()=>{
  const T=await import('../../backend/src/auth/verification/totp.ts'),codeNow=s=>T.hotp(T.decodeSecret(s),BigInt(Math.floor(now/30000)));
  const next=peer();await login(next,'1',{addByGoogle:true});store.transaction(()=>store.run("UPDATE devices SET approved_via='kept' WHERE id=?",next.id));
  const {secret:own}=request(mac,'twofactor.setup');request(mac,'twofactor.enable',{code:codeNow(own)});now+=30000;
  assert.equal(request(mac,'people.main').second,'code');
  const before=request(mac,'people.main').deviceId,other=before===mac.id?next:mac;
  assert.throws(()=>request(mac,'main.choose',{deviceId:other.id,confirmed:true,proof}),/second_required/);
  assert.equal(request(mac,'people.main').deviceId,before);
  assert.equal(request(mac,'main.choose',{deviceId:other.id,confirmed:true,code:codeNow(own)}).deviceId,other.id);
});
