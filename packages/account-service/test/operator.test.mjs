// The operator door: one private Unix socket, two operations (delete one account, remove one computer), never on the network.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import http from 'node:http';import os from 'node:os';import path from 'node:path';
process.env.NODE_ENV='test';
const {listenAccountService}=await import('../src/server.ts'),{listenOperator}=await import('../src/operator.ts'),C=await import('../src/contracts.ts'),E=await import('../../backend/src/phone/protocol/e2e.ts');
const posix={skip:process.platform==='win32'};
const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'girru-op-'))),db=path.join(root,'db'),sock=path.join(db,'operator.sock');
const now=Date.now(),verifyGoogle=async(token,_client,nonce)=>{const d=JSON.parse(token);assert.equal(d.nonce,nonce);return {issuer:'https://accounts.google.com',subject:d.subject,verifiedAt:now,expiresAt:now+300000};};
const runtime=await listenAccountService({databasePath:path.join(db,'a.db'),epochRoot:path.join(root,'epoch'),port:0,initializeNewStore:true,confirmedIndependentRetention:true,temporaryTestOnly:true,verifyGoogle});
const operator=process.platform==='win32'?null:await listenOperator(sock,runtime.service);
test.after(async()=>{await operator?.close();await runtime.close();fs.rmSync(root,{recursive:true,force:true});});
const {service,store}=runtime;
async function join(subject,extra={}){const key=E.createIdentity(),publicKey=E.publicKeyText(key.publicKey),{challenge}=service.googleChallenge({publicKey});
  const {accountProofBody}=await import('../src/proof.ts'),payload={publicKey,idToken:JSON.stringify({nonce:challenge,subject}),label:'PC '+subject,osFamily:'windows',appVersion:'1.7.0',confirmFirstDevice:true,...extra};
  await service.googleExchange({challenge,...payload,command:E.signCommand(key,C.servicePeerId(service.origin),1,accountProofBody(service.origin,challenge,'google.exchange',payload))});
  return store.one('SELECT * FROM accounts WHERE subject=?',subject);}
const call=(body,{method='POST',url='/accounts/delete',type='application/json'}={})=>new Promise((resolve,reject)=>{const r=http.request({socketPath:sock,method,path:url,headers:{'content-type':type}},res=>{let t='';res.on('data',c=>t+=c);res.on('end',()=>resolve({status:res.statusCode,body:JSON.parse(t)}));});r.on('error',reject);r.end(typeof body==='string'?body:JSON.stringify(body));});
const order=a=>({accountId:a.id,createdAt:a.created_at,confirmation:'DELETE THIS ACCOUNT'});
const count=(t,id)=>store.one(`SELECT COUNT(*) n FROM ${t} WHERE account_id=?`,id).n;

test('deletes exactly one account and everything held about it; the service keeps working',posix,async()=>{
  const a=await join('1'),b=await join('2');
  assert.ok(count('devices',a.id)&&count('sessions',a.id));
  assert.deepEqual(await call(order(a)),{status:200,body:{deleted:true}});
  for(const t of ['devices','sessions','spent_refresh','device_freshness','people_profiles'])assert.equal(count(t,a.id),0,t);
  assert.equal(store.one('SELECT COUNT(*) n FROM accounts').n,1);assert.ok(count('devices',b.id));
  assert.equal(store.one("SELECT COUNT(*) n FROM security_audit WHERE event='account.deleted_by_operator' AND account_id=?",a.id).n,1);
  assert.equal((await call(order(a))).status,404);
  store.assertFresh();
  const back=await join('1');assert.notEqual(back.id,a.id,'the same person can sign up again');
});
test('refuses a wrong creation time, a missing confirmation, extra fields, other routes and big bodies',posix,async()=>{
  const a=await join('3'),o=order(a);
  assert.equal((await call({...o,createdAt:o.createdAt+1})).body.code,'account_not_found');
  assert.equal((await call({...o,accountId:"x' OR 1=1"})).body.code,'account_not_found');
  assert.equal((await call({...o,confirmation:'yes'})).body.code,'account_deletion_confirmation_required');
  assert.equal((await call({...o,all:true})).status,403);
  assert.equal((await call('not json')).status,403);
  assert.equal((await call(o,{type:'text/plain'})).status,403);
  assert.equal((await call(o,{url:'/accounts'})).status,404);
  assert.equal((await call({...o,confirmation:'x'.repeat(5000)}).catch(()=>({status:403}))).status,403);
  assert.ok(store.one('SELECT id FROM accounts WHERE id=?',a.id));
});
test('the public listener has no operator route',posix,async()=>{
  const a=await join('4'),r=await fetch(service.origin.replace('/identity/v1','')+'/accounts/delete',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(order(a))}).catch(()=>null);
  assert.ok(!r||r.status>=400);assert.ok(store.one('SELECT id FROM accounts WHERE id=?',a.id));
});
test('the socket is private, and refuses an open directory or a file in its place',posix,async()=>{
  assert.equal(fs.lstatSync(sock).mode&0o777,0o600);
  const open=path.join(root,'open');fs.mkdirSync(open);fs.chmodSync(open,0o755);
  await assert.rejects(listenOperator(path.join(open,'o.sock'),service),/directory_refused/);
  const file=path.join(db,'kept.txt');fs.writeFileSync(file,'keep');
  await assert.rejects(listenOperator(file,service),/socket_refused/);assert.equal(fs.readFileSync(file,'utf8'),'keep');
  await assert.rejects(listenOperator('relative.sock',service),/configuration_invalid/);
});
test('removes one computer and ends its sessions; the others stay, and nothing outside its account can be named',posix,async()=>{
  const a=await join('5');await join('5',{addByGoogle:true});const b=await join('6');
  const mine=store.all("SELECT * FROM devices WHERE account_id=? AND status='approved'",a.id),other=store.one('SELECT * FROM devices WHERE account_id=?',b.id);
  assert.equal(mine.length,2);
  const o={accountId:a.id,deviceId:mine[0].id,confirmation:'REMOVE THIS COMPUTER'},url='/devices/remove';
  assert.equal((await call({...o,confirmation:'yes'},{url})).status,403);
  assert.equal((await call({...o,deviceId:other.id},{url})).status,404);
  assert.deepEqual(await call(o,{url}),{status:200,body:{removed:true}});
  assert.equal(store.one('SELECT status FROM devices WHERE id=?',mine[0].id).status,'revoked');
  assert.equal(store.one('SELECT status FROM devices WHERE id=?',mine[1].id).status,'approved');
  assert.equal(store.one('SELECT status FROM devices WHERE id=?',other.id).status,'approved');
  assert.equal(store.one('SELECT COUNT(*) n FROM sessions WHERE device_id=? AND revoked_at IS NULL',mine[0].id).n,0);
  assert.ok(store.one('SELECT COUNT(*) n FROM sessions WHERE device_id=? AND revoked_at IS NULL',mine[1].id).n);
  assert.equal(store.one('SELECT registry_version v FROM accounts WHERE id=?',a.id).v>a.registry_version,true);
  assert.equal((await call(o,{url})).status,404);
});
