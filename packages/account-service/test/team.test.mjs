// TEAM-ACCESS-01: invite by a one-person link; the service keeps a check value, never the link secret, the number, projects or keys.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {randomUUID,randomBytes} from 'node:crypto';
process.env.NODE_ENV='test';
const {AccountStore}=await import('../src/store.ts'),{AccountService}=await import('../src/service.ts'),{purgeMetadata}=await import('../src/retention.ts'),C=await import('../src/contracts.ts'),{accountProofBody}=await import('../src/proof.ts'),E=await import('../../backend/src/phone/protocol/e2e.ts');
const {createIdentity,signCommand,publicKeyText}=E;
const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'dpro-team-')));let now=Date.now();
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
const hex=()=>randomBytes(32).toString('hex'),pub=()=>randomBytes(1200).toString('base64url');
const check=t=>createHash('sha256').update(t).digest('hex');
const invite=(owner)=>{const proof=hex();const r=request(owner,'team.invite',{claimCheck:check(proof)});return {...r,proof};};
const keyed=(p)=>{request(p,'team.key',{publicKey:pub()});return p;};

test('a link is held by the first account that proves it; the owner lets it in once and both are in People',async()=>{
  const owner=peer(),sara=peer(),thief=peer();await login(owner,'951');await login(sara,'952');await login(thief,'953');keyed(owner);
  const inv=invite(owner);assert.ok(inv.expiresAt-now>=3*24*3600_000-1000);
  const row=store.one('SELECT * FROM team_invites WHERE id=?',inv.inviteId);assert.ok(!JSON.stringify(row).includes(inv.proof),'never the proof itself');
  assert.throws(()=>request(sara,'team.claim',{inviteId:inv.inviteId,claimProof:inv.proof}),/account_team_key_missing/);keyed(sara);keyed(thief);
  assert.throws(()=>request(sara,'team.claim',{inviteId:inv.inviteId,claimProof:hex()}),/account_team_invite_unknown/);
  assert.throws(()=>request(owner,'team.claim',{inviteId:inv.inviteId,claimProof:inv.proof}),/account_team_own_invite/);
  const c=request(sara,'team.claim',{inviteId:inv.inviteId,claimProof:inv.proof});assert.equal(c.state,'claimed');assert.ok(c.ownerFingerprint);
  assert.throws(()=>request(thief,'team.claim',{inviteId:inv.inviteId,claimProof:inv.proof}),/account_team_invite_taken/);
  const seen=request(owner,'team.invites').invites.find(i=>i.inviteId===inv.inviteId);assert.equal(seen.state,'claimed');assert.match(seen.memberFingerprint,/^[a-f0-9]{64}$/);assert.match(seen.memberId,/^GR-/);assert.ok(seen.memberPublicKey.length>40,'the owner gets the public key to lock project keys for her');
  assert.deepEqual(request(sara,'team.state',{inviteId:inv.inviteId}),{state:'claimed',handover:null},'nothing before the owner lets in');
  const j=request(owner,'team.confirm',{inviteId:inv.inviteId,letIn:true,handover:'c2VhbGVk'});assert.equal(j.state,'joined');assert.equal(j.memberFingerprint,seen.memberFingerprint);
  assert.deepEqual(request(sara,'team.state',{inviteId:inv.inviteId}),{state:'joined',handover:'c2VhbGVk'});
  assert.deepEqual(request(sara,'team.state',{inviteId:inv.inviteId}),{state:'joined',handover:null},'the sealed handover is given once');
  assert.equal(request(owner,'people.list').people.length,1,'added to each other\'s People');
  assert.equal(request(sara,'team.memberships').teams[0].state,'joined');
  request(owner,'team.remove',{inviteId:inv.inviteId,confirmed:true});assert.equal(request(owner,'people.list').people.length,0,'the People link the team made goes with it');assert.equal(request(sara,'team.memberships').teams[0].state,'removed','her computers learn to wipe it');});

test('a wrong number closes the link for good; cancel and 3 days end it too',async()=>{
  const owner=peer(),p=peer();await login(owner,'954');await login(p,'955');keyed(owner);keyed(p);
  const a=invite(owner);request(p,'team.claim',{inviteId:a.inviteId,claimProof:a.proof});
  assert.deepEqual(request(owner,'team.confirm',{inviteId:a.inviteId,letIn:false,handover:null}),{state:'closed'});
  assert.throws(()=>request(p,'team.claim',{inviteId:a.inviteId,claimProof:a.proof}),/account_team_invite_ended/);
  const b=invite(owner);request(owner,'team.cancel',{inviteId:b.inviteId});assert.throws(()=>request(p,'team.claim',{inviteId:b.inviteId,claimProof:b.proof}),/account_team_invite_ended/);
  const c=invite(owner);now+=3*24*3600_000+1;await login(owner,'954');await login(p,'955');assert.throws(()=>request(p,'team.claim',{inviteId:c.inviteId,claimProof:c.proof}),/account_team_invite_ended/);
  assert.equal(request(owner,'team.invites').invites.length,0);});

test('a computer added by Google alone cannot invite or claim; the account key is set once',async()=>{
  const a=peer(),b=peer();await login(a,'956');await login(b,'956');
  for(const [op,body] of [['team.invite',{claimCheck:check(hex())}],['team.invites',{}],['team.memberships',{}],['team.state',{inviteId:'00000000-0000-4000-8000-000000000000'}],['team.leave',{inviteId:'00000000-0000-4000-8000-000000000000',confirmed:true}]])assert.throws(()=>request(b,op,body),/account_device_unconfirmed/,op);
  const k=pub();request(a,'team.key',{publicKey:k});assert.throws(()=>request(a,'team.key',{publicKey:pub()}),/account_team_key_exists/);
  assert.deepEqual(request(a,'team.key',{publicKey:k}),{fingerprint:createHash('sha256').update(k).digest('hex')});
  assert.throws(()=>request(a,'team.invite',{claimCheck:'nothex'}),/account_input_invalid/);});
