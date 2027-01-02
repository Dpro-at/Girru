// The Computers page, service side: removed or only signed out, the version in use, the short view while waiting, 64 rows. Temporary metadata only.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {randomUUID,randomBytes} from 'node:crypto';import {createRequire} from 'node:module';
process.env.NODE_ENV='test';
const {AccountStore}=await import('../src/store.ts'),{AccountService}=await import('../src/service.ts'),{listenAccountService}=await import('../src/server.ts'),{purgeMetadata}=await import('../src/retention.ts'),C=await import('../src/contracts.ts'),{accountProofBody}=await import('../src/proof.ts'),E=await import('../../backend/src/phone/protocol/e2e.ts');
const {createIdentity,signCommand,publicKeyText}=E,DAY=86400000;
const temp=()=>fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'girru-computers-')));
let now=Date.now();
const verify=async(token,_c,nonce)=>{const d=JSON.parse(token);assert.equal(d.nonce,nonce);return {issuer:'https://accounts.google.com',subject:d.subject,verifiedAt:now,expiresAt:now+300000};};
const openStore=(root,fresh=false)=>new AccountStore({databasePath:path.join(root,'db','metadata.db'),epochRoot:path.join(root,'epoch'),initializeNewStore:fresh,confirmedIndependentRetention:true});
const serviceOf=store=>new AccountService({store,origin:'https://accounts.example.test/identity/v1',clientId:C.DEFAULT_GOOGLE_CLIENT_ID,verifyGoogle:verify,temporaryTestOnly:true,secretKey:randomBytes(32),now:()=>now});
const root=temp(),store=openStore(root,true),service=serviceOf(store);
test.after(()=>store.close());
const peer=()=>({key:createIdentity(),sequence:0,session:null});
const keyOf=p=>publicKeyText(p.key.publicKey);
const command=(p,challenge,op,payload,origin=service.origin)=>signCommand(p.key,C.servicePeerId(origin),++p.sequence,accountProofBody(origin,challenge,op,payload));
async function login(p,subject,extra={},options,s=service){const publicKey=keyOf(p),{challenge}=s.googleChallenge({publicKey}),payload={publicKey,idToken:JSON.stringify({nonce:challenge,subject}),label:'Studio Mac',osFamily:'macos',appVersion:'1.8.0',confirmFirstDevice:true,...extra},result=await s.googleExchange({challenge,command:command(p,challenge,'google.exchange',payload),...payload},options);p.session=result.session;p.view=result.view;return result;}
const request=(p,op,payload={},options,s=service)=>{const {challenge}=s.requestChallenge(p.session.accessToken,{publicKey:keyOf(p),operation:op,bodyHash:C.digest(C.canonical(payload))});return s.execute(p.session.accessToken,op,{challenge,command:command(p,challenge,op,payload),payload},options);};
function refresh(p,options,s=service){const payload={refreshToken:p.session.refreshToken,publicKey:keyOf(p)},{challenge}=s.refreshChallenge(payload),r=s.refresh({challenge,command:command(p,challenge,'session.refresh',payload),...payload},options);p.session=r.session;return r;}
const about=(p,over={})=>({accountId:p.view.id,deviceId:p.view.deviceId,publicKey:keyOf(p),...over});
const ask=(p,body=about(p),signer=p,s=service)=>{const {challenge}=s.standingChallenge(body);return s.standing({...body,challenge,command:command(signer,challenge,'device.standing',body)});};
const remove=(p,target)=>request(p,'device.revoke',{deviceId:target.view.deviceId,confirmed:true});
async function pair(subject){const a=peer(),b=peer();await login(a,subject);await login(b,subject,{addByGoogle:true,label:'Laptop'});return [a,b];}

test('a removed computer learns it was removed and when; the installed codes stay as they are',async()=>{const [a,b]=await pair('1001');
  assert.deepEqual(ask(b),{standing:'active',at:null});
  now+=5000;remove(a,b);const when=now;now+=60000;
  assert.throws(()=>request(b,'account.view'),/^Error: account_session_expired$/,'through the access token');
  assert.throws(()=>refresh(b),/^Error: account_session_(expired|invalid|revoked)$/,'through the refresh token');
  assert.deepEqual(ask(b),{standing:'removed',at:when});
  assert.throws(()=>request(b,'account.view'),/account_session_/,'asking brings nothing back');
  assert.deepEqual(ask(a),{standing:'active',at:null});});

test('removal by the operator gives the same answer',async()=>{const [a,b]=await pair('1002');
  service.operatorRemoveDevice({confirmation:'REMOVE THIS COMPUTER',accountId:a.view.id,deviceId:b.view.deviceId});assert.deepEqual(ask(b),{standing:'removed',at:now});});

test('an ordinary end is never called a removal: sign-out, expiry, restore',async()=>{const [a,b]=await pair('1003');
  request(b,'session.logout');assert.equal(ask(b).standing,'active');
  now+=91*DAY;assert.throws(()=>request(a,'account.view'),/account_session_/);assert.equal(ask(a).standing,'active');
  const r=temp(),s1=openStore(r,true),v1=serviceOf(s1),c=peer();await login(c,'1',{},undefined,v1);
  s1.recoverAfterRestore('INVALIDATE ALL CLOUD SESSIONS');assert.deepEqual(ask(c,about(c),c,v1),{standing:'unknown',at:null},'every computer signs in again after a restore; nobody removed it');s1.close();});

test('the same computer signing in again replaces its row; the old row is not called removed',async()=>{const id=randomBytes(32).toString('base64url'),old=peer(),again=peer();
  await login(old,'1004',{machineId:id});now+=40000;await login(again,'1004',{machineId:id,addByGoogle:true});
  assert.equal(store.one('SELECT status FROM devices WHERE id=?',old.view.deviceId).status,'revoked');
  assert.deepEqual(ask(old),{standing:'unknown',at:null});
  store.transaction(()=>store.run("UPDATE devices SET approved_via='' WHERE id=?",old.view.deviceId));assert.equal(ask(old).standing,'unknown','also for rows from before the mark');});

test('a waiting computer that was refused is told refused, not removed',async()=>{const a=peer(),b=peer();await login(a,'1005');await login(b,'1005');
  assert.equal(b.view.deviceStatus,'pending');request(a,'device.deny',{deviceId:b.view.deviceId,confirmed:true});assert.deepEqual(ask(b),{standing:'refused',at:now});});

test('no one else can ask, and a stranger learns nothing',async()=>{const [a,b]=await pair('1006'),stranger=peer();await login(stranger,'1007');remove(a,b);
  assert.throws(()=>ask(b,about(b),stranger),/account_device_proof_invalid/,'signed with another key');
  assert.throws(()=>ask(b,about(b,{publicKey:keyOf(stranger)}),b),/account_device_proof_invalid/);
  for(const body of [about(b,{publicKey:keyOf(stranger)}),about(stranger,{accountId:b.view.id}),about(stranger,{deviceId:b.view.deviceId}),about(stranger,{deviceId:randomUUID()})])assert.deepEqual(ask(stranger,body),{standing:'unknown',at:null});
  for(const bad of [{...about(b),extra:1},about(b,{deviceId:'x'}),about(b,{publicKey:'x'}),null])assert.throws(()=>service.standingChallenge(bad));});

test('each question works once, for ten minutes, for exactly one computer',async()=>{const [a,b]=await pair('1008');
  const body=about(b),{challenge}=service.standingChallenge(body),given={...body,challenge,command:command(b,challenge,'device.standing',body)};
  assert.throws(()=>service.standing({...given,deviceId:a.view.deviceId}),/binding/);assert.equal(service.standing(given).standing,'active');assert.throws(()=>service.standing(given),/expired|consumed/);
  const late=service.standingChallenge(body).challenge;now+=C.RETENTION.challengeMs+1;assert.throws(()=>service.standing({...body,challenge:late,command:command(b,late,'device.standing',body)}),/expired/);
  const google=service.googleChallenge({publicKey:keyOf(b)}).challenge;assert.throws(()=>service.standing({...body,challenge:google,command:command(b,google,'device.standing',body)}),/expired/,'another kind of question cannot be used');
  now+=C.RETENTION.challengeMs+1;for(let i=0;i<4;i++)service.standingChallenge(body);assert.throws(()=>service.standingChallenge(body),/capacity/);await login(b,'1008');assert.equal(request(b,'account.view').deviceStatus,'approved','sign-in and requests still have room');});

test('many open questions never take the room of a sign-in',async()=>{now+=C.RETENTION.challengeMs+1;
  for(let i=0;i<256;i++){const p=peer();service.standingChallenge({accountId:randomUUID(),deviceId:randomUUID(),publicKey:keyOf(p)});}
  const p=peer();assert.throws(()=>service.standingChallenge({accountId:randomUUID(),deviceId:randomUUID(),publicKey:keyOf(p)}),/capacity/);await login(p,'1014');assert.equal(p.view.deviceStatus,'approved');
  now+=C.RETENTION.challengeMs+1;assert.equal(ask(p).standing,'active','the places are free again after ten minutes');});

test('a switched-off account is not a removal',async()=>{const p=peer();await login(p,'1015');store.transaction(()=>store.run("UPDATE accounts SET status='disabled' WHERE id=?",p.view.id));
  assert.throws(()=>request(p,'account.view'),/account_session_revoked/);assert.equal(ask(p).standing,'active');});

test('after 30 days, or with the account deleted, the answer is unknown',async()=>{const [a,b]=await pair('1009');remove(a,b);
  purgeMetadata(store,now+29*DAY);assert.equal(ask(b).standing,'removed');purgeMetadata(store,now+31*DAY);assert.deepEqual(ask(b),{standing:'unknown',at:null});});

test('the version follows the running app; older apps send none and keep the old date',async()=>{const a=peer();await login(a,'1010');const id=a.view.deviceId,mine=v=>v.devices.find(d=>d.id===id),beat=more=>mine(request(a,'presence.heartbeat',{connectionId:randomUUID(),...more}));
  const signed=now;assert.equal(mine(a.view).appVersionAt,signed);now+=1000;
  let d=beat({});assert.deepEqual([d.appVersion,d.appVersionAt],['1.8.0',signed],'nothing reported, nothing claimed');
  d=beat({appVersion:'1.9.0'});assert.deepEqual([d.appVersion,d.appVersionAt],['1.9.0',now]);const at=now;
  now+=3000;assert.equal(beat({appVersion:'1.9.0'}).appVersionAt,at,'no write at every heartbeat');
  now+=300000;assert.throws(()=>beat({appVersion:'1 9'}),/input/);assert.throws(()=>beat({version:'1.9.0'}),/input/);
  now+=DAY;refreshSession(a);assert.equal(beat({appVersion:'1.9.0'}).appVersionAt,now,'once a day again');});
function refreshSession(p){refresh(p);}

test('a waiting computer that asks for the short view sees only itself, on every way in',async()=>{const a=peer(),b=peer(),short={waitingOnly:true};await login(a,'1011');
  const joined=await login(b,'1011',{label:'New Mac'},short),only=v=>{assert.deepEqual(v.devices.map(d=>d.id),[b.view.deviceId]);assert.deepEqual(v.waiting,{claimed:false,authenticator:false});assert.ok(!JSON.stringify(v).includes(a.view.deviceId));};
  only(joined.view);only(request(b,'account.view',{},short));only(request(b,'presence.heartbeat',{connectionId:randomUUID()},short));only(refresh(b,short).view);
  assert.equal(request(b,'account.view').devices.length,2,'installed apps keep the full list');
  const full=request(a,'account.view',{},short);assert.equal(full.devices.length,2,'an added computer always has the list');assert.equal(full.waiting,undefined);assert.deepEqual([...full.features],['version','standing','waiting','main']);});

test('64 computers: no current one is ever dropped, removed ones take no place, the 65th is refused clearly',async()=>{const a=peer();await login(a,'1012');const acc=a.view.id,old=now-60*DAY;
  const add=(n,status)=>store.transaction(()=>{for(let i=0;i<n;i++)store.run('INSERT INTO devices(id,account_id,public_key,label,os_family,app_version,status,device_epoch,registered_at,approved_by,enrollment_hash,enrollment_expires_at,revoked_at) VALUES(?,?,?,?,?,?,?,1,?,NULL,?,0,?)',randomUUID(),acc,randomUUID(),'PC','windows','1',status,old+i,'',status==='revoked'?now:0);});
  add(70,'revoked');add(5,'pending');add(57,'approved');let v=request(a,'account.view');assert.equal(v.devices.length,64);assert.equal(v.devices.filter(d=>d.status!=='revoked').length,63);assert.ok(v.devices.some(d=>d.id===a.view.deviceId));
  const last=peer();await login(last,'1012',{addByGoogle:true});v=request(a,'account.view');assert.equal(v.devices.length,64);assert.ok(v.devices.every(d=>d.status!=='revoked'));assert.ok(v.devices.some(d=>d.id===last.view.deviceId));
  const extra=peer();await assert.rejects(login(extra,'1012',{addByGoogle:true}),/^Error: account_device_capacity$/);await assert.rejects(login(extra,'1012'),/account_device_capacity/);
  remove(a,last);await login(extra,'1012',{addByGoogle:true});assert.equal(extra.view.deviceStatus,'approved','a removed one makes room');});

test('a database from before opens, gains the date column once and claims no version date',async()=>{const r=temp();let s=openStore(r,true);const a=peer();await login(a,'1013',{},undefined,serviceOf(s));s.close();
  const {DatabaseSync}=createRequire(import.meta.url)('node:sqlite'),db=new DatabaseSync(path.join(r,'db','metadata.db'));db.exec('ALTER TABLE devices DROP COLUMN app_version_at');db.close();
  s=openStore(r);const view=request(a,'account.view',{},undefined,serviceOf(s));assert.deepEqual([view.devices[0].appVersion,view.devices[0].appVersionAt],['1.8.0',null]);s.close();openStore(r).close();});

test('over HTTP: the header asks for the short view and the standing question takes no session',async()=>{const r=temp(),server=await listenAccountService({databasePath:path.join(r,'db','a.db'),epochRoot:path.join(r,'floor'),port:0,initializeNewStore:true,confirmedIndependentRetention:true,temporaryTestOnly:true,verifyGoogle:verify,now:()=>now});
  const post=async(url,body,headers={})=>{const res=await fetch(server.origin+url,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});return {status:res.status,body:await res.json()};};
  const enter=async(p,headers)=>{const publicKey=keyOf(p),{challenge}=(await post('/google/challenge',{publicKey})).body,payload={publicKey,idToken:JSON.stringify({nonce:challenge,subject:'1014'}),label:'Mac',osFamily:'macos',appVersion:'1',confirmFirstDevice:true},res=await post('/google/exchange',{challenge,command:command(p,challenge,'google.exchange',payload,server.origin),...payload},headers);assert.equal(res.status,200);p.view=res.body.view;return p;};
  try{await enter(peer());assert.equal((await enter(peer())).view.devices.length,2);const b=await enter(peer(),{[C.WAITING_VIEW_HEADER]:'1'});assert.equal(b.view.devices.length,1);
    const body=about(b),{challenge}=(await post('/device/standing/challenge',body)).body,res=await post('/device/standing',{...body,challenge,command:command(b,challenge,'device.standing',body,server.origin)});assert.deepEqual(res,{status:200,body:{standing:'active',at:null}});
    assert.equal((await post('/device/standing/challenge',body,{Authorization:'Bearer '+'a'.repeat(43)})).status,403);}finally{await server.close();}});
