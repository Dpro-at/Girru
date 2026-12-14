// D-ACCOUNT-ONLINE: one row per computer, and revoked computers leave after 30 days. Temporary metadata only.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {randomUUID,randomBytes} from 'node:crypto';
process.env.NODE_ENV='test';
const {AccountStore}=await import('../src/store.ts'),{AccountService}=await import('../src/service.ts'),{purgeMetadata}=await import('../src/retention.ts'),C=await import('../src/contracts.ts'),{accountProofBody}=await import('../src/proof.ts'),E=await import('../../backend/src/phone/protocol/e2e.ts');
const {createIdentity,signCommand,publicKeyText}=E;
const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'dpro-one-computer-')));let now=Date.now();
const store=new AccountStore({databasePath:path.join(root,'db','metadata.db'),epochRoot:path.join(root,'epoch'),initializeNewStore:true,confirmedIndependentRetention:true});
const verify=async(token,_c,nonce)=>{const d=JSON.parse(token);assert.equal(d.nonce,nonce);return {issuer:'https://accounts.google.com',subject:d.subject,verifiedAt:now,expiresAt:now+300000};};
const service=new AccountService({store,origin:'https://accounts.example.test/identity/v1',clientId:C.DEFAULT_GOOGLE_CLIENT_ID,verifyGoogle:verify,temporaryTestOnly:true,now:()=>now});
const peer=()=>({key:createIdentity(),sequence:0,session:null});
const command=(p,challenge,op,payload)=>signCommand(p.key,C.servicePeerId(service.origin),++p.sequence,accountProofBody(service.origin,challenge,op,payload));
async function login(p,subject,extra={}){const publicKey=publicKeyText(p.key.publicKey),{challenge}=service.googleChallenge({publicKey}),payload={publicKey,idToken:JSON.stringify({nonce:challenge,subject}),label:'Mac Mini',osFamily:'macos',appVersion:'1',confirmFirstDevice:true,addByGoogle:true,...extra},result=await service.googleExchange({challenge,command:command(p,challenge,'google.exchange',payload),...payload});p.session=result.session;return result;}
const request=(p,op,payload={})=>{const {challenge}=service.requestChallenge(p.session.accessToken,{publicKey:publicKeyText(p.key.publicKey),operation:op,bodyHash:C.digest(C.canonical(payload))});return service.execute(p.session.accessToken,op,{challenge,command:command(p,challenge,op,payload),payload});};
const machine=()=>randomBytes(32).toString('base64url');
const live=view=>view.devices.filter(d=>d.status!=='revoked');
test.after(()=>store.close());

test('the same computer signing in again replaces its old row; another computer stays',async()=>{const mac=machine(),laptop=machine(),first=peer(),other=peer(),again=peer();
  const one=await login(first,'111',{machineId:mac});await login(other,'111',{machineId:laptop});
  const two=await login(again,'111',{machineId:mac});
  assert.equal(two.view.deviceStatus,'approved');
  const rows=live(two.view);assert.equal(rows.length,2,'this Mac once, the laptop once');assert.ok(rows.some(d=>d.id===two.view.deviceId));assert.ok(!rows.some(d=>d.id===one.view.deviceId),'the old row of this Mac is gone');
  assert.throws(()=>request(first,'account.view'),/revoked|session/,'the old row can no longer act');
  const audit=store.all("SELECT event FROM security_audit WHERE event='device.replaced'");assert.equal(audit.length,1);});

test('an old row that is online now is a live install and is kept',async()=>{const mac=machine(),running=peer(),copy=peer();
  await login(running,'222',{machineId:mac});request(running,'presence.heartbeat',{connectionId:randomUUID()});
  const view=(await login(copy,'222',{machineId:mac})).view;assert.equal(live(view).length,2);});

test('no computer ID (dev copies, older apps): nothing is replaced',async()=>{const a=peer(),b=peer();await login(a,'333');const view=(await login(b,'333')).view;assert.equal(live(view).length,2);});

test('the computer ID is kept only as a hash bound to the account, and must be well formed',async()=>{const mac=machine();await login(peer(),'444',{machineId:mac});await login(peer(),'555',{machineId:mac});
  const hashes=store.all("SELECT machine_hash FROM devices WHERE machine_hash<>''").map(r=>r.machine_hash);assert.ok(!hashes.includes(mac),'never the raw ID');
  const two=store.all("SELECT d.machine_hash h FROM devices d JOIN accounts a ON a.id=d.account_id WHERE a.subject IN ('444','555')").map(r=>r.h);assert.equal(new Set(two).size,2,'two accounts cannot link one computer');
  await assert.rejects(()=>login(peer(),'666',{machineId:'short'}),/input/);});

test('revoked computers are deleted 30 days after they were revoked, with their sessions',async()=>{const mac=machine(),old=peer(),fresh=peer();const gone=(await login(old,'777',{machineId:mac})).view.deviceId;await login(fresh,'777',{machineId:mac});
  purgeMetadata(store,now+29*86400000);assert.ok(store.one('SELECT id FROM devices WHERE id=?',gone),'kept before 30 days');
  purgeMetadata(store,now+31*86400000);assert.equal(store.one('SELECT id FROM devices WHERE id=?',gone),undefined);assert.equal(Number(store.one('SELECT COUNT(*) n FROM sessions WHERE device_id=?',gone).n),0);
  assert.ok(store.one("SELECT id FROM devices WHERE status<>'revoked' AND id IN (SELECT id FROM devices WHERE account_id=(SELECT account_id FROM devices WHERE machine_hash<>'' LIMIT 1))")!==undefined);});
