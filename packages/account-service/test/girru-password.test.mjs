// ACCOUNT-ONLINE-01: the Girru password. The service keeps only a check value and locked boxes; a computer added by Google alone is trusted only after the right password. Temporary metadata only.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {randomUUID,randomBytes} from 'node:crypto';
process.env.NODE_ENV='test';
const {AccountStore}=await import('../src/store.ts'),{AccountService}=await import('../src/service.ts'),{purgeMetadata}=await import('../src/retention.ts'),C=await import('../src/contracts.ts'),{accountProofBody}=await import('../src/proof.ts'),E=await import('../../backend/src/phone/protocol/e2e.ts');
const {createIdentity,signCommand,publicKeyText}=E;
const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'dpro-vault-')));let now=Date.now();
const store=new AccountStore({databasePath:path.join(root,'db','metadata.db'),epochRoot:path.join(root,'epoch'),initializeNewStore:true,confirmedIndependentRetention:true});
const verify=async(token,_c,nonce)=>{const d=JSON.parse(token);assert.equal(d.nonce,nonce);return {issuer:'https://accounts.google.com',subject:d.subject,verifiedAt:now,expiresAt:now+300000};};
const service=new AccountService({store,origin:'https://accounts.example.test/identity/v1',clientId:C.DEFAULT_GOOGLE_CLIENT_ID,verifyGoogle:verify,temporaryTestOnly:true,now:()=>now});
const peer=()=>({key:createIdentity(),sequence:0,session:null});
const command=(p,challenge,op,payload)=>signCommand(p.key,C.servicePeerId(service.origin),++p.sequence,accountProofBody(service.origin,challenge,op,payload));
async function login(p,subject,extra={}){const publicKey=publicKeyText(p.key.publicKey),{challenge}=service.googleChallenge({publicKey}),payload={publicKey,idToken:JSON.stringify({nonce:challenge,subject}),label:'Mac Mini',osFamily:'macos',appVersion:'1',confirmFirstDevice:true,addByGoogle:true,...extra},result=await service.googleExchange({challenge,command:command(p,challenge,'google.exchange',payload),...payload});p.session=result.session;return result;}
const request=(p,op,payload={})=>{const {challenge}=service.requestChallenge(p.session.accessToken,{publicKey:publicKeyText(p.key.publicKey),operation:op,bodyHash:C.digest(C.canonical(payload))});return service.execute(p.session.accessToken,op,{challenge,command:command(p,challenge,op,payload),payload});};
const machine=()=>randomBytes(32).toString('base64url');
const live=view=>view.devices.filter(d=>d.status!=='revoked');
import {createHash} from 'node:crypto';
test.after(()=>store.close());
const sha=h=>createHash('sha256').update(Buffer.from(h,'hex')).digest('hex');
const secret=()=>randomBytes(32).toString('hex'),salt=()=>randomBytes(16).toString('base64url'),box=()=>randomBytes(60).toString('base64url');
const kdf={name:'scrypt',n:65536,r:8,p:1};
function vaultFor(){const proof=secret(),recoveryProof=secret();return {proof,recoveryProof,payload:{kdf,salt:salt(),verifier:sha(proof),box:box(),recoverySalt:salt(),recoveryVerifier:sha(recoveryProof),recoveryBox:box(),confirmed:true}};}
const proven=(view,id)=>view.devices.find(d=>d.id===id).proven;

test('the first computer sets the password; only a check value and locked boxes are kept',async()=>{const a=peer();await login(a,'901');
  assert.deepEqual(request(a,'vault.status'),{set:false,proven:true});
  const v=vaultFor();assert.deepEqual(request(a,'vault.set',v.payload),{set:true});
  const row=JSON.parse(store.one("SELECT vault FROM accounts WHERE subject='901'").vault);
  assert.equal(row.verifier,v.payload.verifier);assert.ok(!JSON.stringify(row).includes(v.proof),'never the proof itself');
  const st=request(a,'vault.status');assert.equal(st.set,true);assert.equal(st.box,undefined,'the locked key only after the password');assert.equal(st.recoveryBox,v.payload.recoveryBox);
  assert.throws(()=>request(a,'vault.set',vaultFor().payload),/account_password_exists/);});

test('a computer added by Google alone is not trusted until the right password, then it is',async()=>{const a=peer(),b=peer();await login(a,'902');const v=vaultFor();request(a,'vault.set',v.payload);
  const bv=(await login(b,'902')).view;assert.equal(bv.deviceStatus,'approved');assert.equal(proven(bv,bv.deviceId),false);
  assert.equal(proven(request(a,'account.view'),bv.deviceId),false,'the other computer sees it is not trusted yet');
  assert.throws(()=>request(b,'vault.unlock',{proof:secret()}),/account_password_wrong/);
  assert.deepEqual(request(b,'vault.unlock',{proof:v.proof}),{box:v.payload.box});
  assert.equal(proven(request(a,'account.view'),bv.deviceId),true);});

test('a stolen Google sign-in cannot set the first password while the owner has another computer',async()=>{const a=peer(),thief=peer();await login(a,'903');await login(thief,'903');
  assert.throws(()=>request(thief,'vault.set',vaultFor().payload),/account_device_unconfirmed/);
  assert.deepEqual(request(a,'vault.set',vaultFor().payload),{set:true});});

test('five wrong passwords wait 15 minutes, twenty a day lock; wrong tries are counted even though the request fails',async()=>{const a=peer(),b=peer();await login(a,'904');const v=vaultFor();request(a,'vault.set',v.payload);await login(b,'904');
  for(let i=0;i<5;i++)assert.throws(()=>request(b,'vault.unlock',{proof:secret()}),/account_password_wrong/);
  assert.throws(()=>request(b,'vault.unlock',{proof:v.proof}),/account_password_wait/,'even the right one waits');
  /* 16 minutes later (moved on the row, so the 10-minute session stays valid in the test) */store.transaction(()=>store.run("UPDATE accounts SET vault_window_start=vault_window_start-16*60000 WHERE subject='904'"));assert.deepEqual(request(b,'vault.unlock',{proof:v.proof}),{box:v.payload.box});
  assert.ok(store.all("SELECT event FROM security_audit WHERE event='password.failed'").length>=5);});

test('the recovery key sets a new password and trusts the computer; the old password stops working',async()=>{const a=peer(),b=peer();await login(a,'905');const v=vaultFor();request(a,'vault.set',v.payload);const bid=(await login(b,'905')).view.deviceId;
  const proof=secret(),next={kdf,salt:salt(),verifier:sha(proof),box:box()};
  assert.throws(()=>request(b,'vault.recover',{recoveryProof:secret(),...next}),/account_password_wrong/);
  assert.deepEqual(request(b,'vault.recover',{recoveryProof:v.recoveryProof,...next}),{set:true});
  assert.equal(proven(request(a,'account.view'),bid),true);
  assert.throws(()=>request(a,'vault.unlock',{proof:v.proof}),/account_password_wrong/);
  assert.deepEqual(request(a,'vault.unlock',{proof}),{box:next.box});});

test('odd values are refused',async()=>{const a=peer();await login(a,'906');const bad=vaultFor().payload;
  for(const p of [{...bad,kdf:{...kdf,n:1024}},{...bad,salt:'x'},{...bad,box:'short'},{...bad,verifier:'zz'},{...bad,confirmed:false},{...bad,extra:1}])assert.throws(()=>request(a,'vault.set',p),/input|unexpected|invalid/);});
test('a computer added by Google alone cannot turn two-step on or off to make itself trusted',async()=>{const a=peer(),b=peer();await login(a,'907');request(a,'vault.set',vaultFor().payload);
  const bv=(await login(b,'907')).view;
  assert.throws(()=>request(b,'twofactor.setup'),/account_device_unconfirmed/);assert.throws(()=>request(b,'twofactor.enable',{code:'123456'}),/account_device_unconfirmed/);
  assert.equal(proven(request(a,'account.view'),bv.deviceId),false);});
test('starting fresh with Google keeps the Girru password; the new computer must pass it',async()=>{const a=peer(),fresh=peer();await login(a,'908');const v=vaultFor();request(a,'vault.set',v.payload);
  const publicKey=publicKeyText(fresh.key.publicKey),{challenge}=service.googleChallenge({publicKey});
  const payload={publicKey,idToken:JSON.stringify({nonce:challenge,subject:'908'}),label:'Fresh',osFamily:'macos',appVersion:'1',confirmFirstDevice:true,resetAccount:true,resetConfirmation:'START A NEW DEVICE GROUP'};
  const r=await service.googleExchange({challenge,command:command(fresh,challenge,'google.exchange',payload),...payload});fresh.session=r.session;
  assert.equal(r.view.deviceStatus,'approved');assert.equal(proven(r.view,r.view.deviceId),false,'not trusted until the password');
  const s=request(fresh,'vault.status');assert.equal(s.set,true,'the password survived the reset');
  assert.throws(()=>request(fresh,'vault.set',vaultFor().payload),/account_password_exists/);
  assert.equal(request(fresh,'people.me').confirmed,false,'not the trusted first computer yet');
  assert.throws(()=>request(fresh,'twofactor.setup'),/account_device_unconfirmed/,'alone on the account, it still cannot use two-step to trust itself');
  assert.equal(store.one('SELECT a.bootstrap_device_id b FROM accounts a JOIN devices d ON d.account_id=a.id WHERE d.id=?',r.view.deviceId).b,null);
  assert.deepEqual(request(fresh,'vault.unlock',{proof:v.proof}),{box:v.payload.box});
  assert.equal(proven(request(fresh,'account.view'),r.view.deviceId),true);
  assert.equal(request(fresh,'people.me').confirmed,true,'after the password it is the first computer again');
  assert.equal(store.one('SELECT a.bootstrap_device_id b FROM accounts a JOIN devices d ON d.account_id=a.id WHERE d.id=?',r.view.deviceId).b,r.view.deviceId);});

test('changing the password needs the old one; the same box stays openable by the recovery key; a new recovery key replaces the old',async()=>{const a=peer();await login(a,'909');const v=vaultFor();request(a,'vault.set',v.payload);
  assert.equal(typeof request(a,'vault.status').changedAt,'number');
  const np=secret(),next={kdf,salt:salt(),verifier:sha(np),box:box()};
  assert.throws(()=>request(a,'vault.change',{proof:secret(),...next}),/account_password_wrong/);
  assert.deepEqual(request(a,'vault.change',{proof:v.proof,...next}),{set:true});
  assert.throws(()=>request(a,'vault.unlock',{proof:v.proof}),/account_password_wrong/,'the old password stops working');
  assert.deepEqual(request(a,'vault.unlock',{proof:np}),{box:next.box});
  assert.equal(request(a,'vault.status').recoveryBox,v.payload.recoveryBox,'the recovery key is not touched by a change');
  const rp=secret(),rk={recoverySalt:salt(),recoveryVerifier:sha(rp),recoveryBox:box()};
  assert.throws(()=>request(a,'vault.rekey',{proof:v.proof,...rk}),/account_password_wrong/);
  assert.deepEqual(request(a,'vault.rekey',{proof:np,...rk}),{set:true});
  assert.equal(request(a,'vault.status').recoveryBox,rk.recoveryBox);
  const again={kdf,salt:salt(),verifier:sha(secret()),box:box()};
  assert.throws(()=>request(a,'vault.recover',{recoveryProof:v.recoveryProof,...again}),/account_password_wrong/,'the old recovery key stops working');
  assert.deepEqual(request(a,'vault.recover',{recoveryProof:rp,...again}),{set:true});
  assert.throws(()=>request(a,'vault.change',{proof:np,...next,extra:1}),/account_input_invalid|exact/);});

test('NEWPC-PLACES-01: the place list is kept sealed; only a trusted computer (or one that proved the password) reads or writes it',async()=>{const a=peer(),b=peer();await login(a,'910');
  assert.throws(()=>request(a,'places.set',{box:box()}),/account_password_not_set/,'no list before a Girru password');
  const v=vaultFor();request(a,'vault.set',v.payload);
  assert.deepEqual(request(a,'places.get'),{box:null,changedAt:null});
  const sealed=randomBytes(300).toString('base64url');assert.deepEqual(request(a,'places.set',{box:sealed}),{saved:true});
  assert.throws(()=>request(a,'places.set',{box:'not base64 !'}),/account_input_invalid/);
  assert.throws(()=>request(a,'places.set',{box:sealed,extra:1}),/account_/);
  await login(b,'910');
  assert.throws(()=>request(b,'places.get'),/account_device_unconfirmed/,'Google alone cannot read the list');
  assert.throws(()=>request(b,'places.set',{box:box()}),/account_device_unconfirmed/,'Google alone cannot replace the list');
  request(b,'vault.unlock',{proof:v.proof});
  assert.equal(request(b,'places.get').box,sealed,'after the password the new computer gets the sealed list');
  assert.ok(!JSON.stringify(store.one("SELECT places FROM accounts WHERE subject='910'")).includes('host'),'the service keeps only the sealed box');});

test('a refused request still uses up its challenge, so refusals never fill the 16 open challenges',async()=>{const a=peer();await login(a,'911');
  const key=publicKeyText(a.key.publicKey),open=()=>Number(store.one('SELECT COUNT(*) n FROM challenges WHERE public_key=?',key).n);
  for(let i=0;i<20;i++)assert.throws(()=>request(a,'places.set',{box:box()}),/account_password_not_set/);
  assert.equal(open(),0,'no challenge left behind');
  assert.deepEqual(request(a,'vault.status'),{set:false,proven:true},'later requests still work');});

test('a request refused before it runs (sign-in no longer valid) also uses up its challenge',async()=>{const a=peer();const s=await login(a,'912');
  const key=publicKeyText(a.key.publicKey),payload={},{challenge}=service.requestChallenge(a.session.accessToken,{publicKey:key,operation:'vault.status',bodyHash:C.digest(C.canonical(payload))});
  assert.throws(()=>service.execute('not-a-token','vault.status',{challenge,command:'x',payload}));
  assert.equal(Number(store.one('SELECT COUNT(*) n FROM challenges WHERE public_key=?',key).n),0);});
