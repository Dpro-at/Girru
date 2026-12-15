// TEAM-ACCESS-01: the team key pair comes from the account key (same on every computer), locks for one account only,
// signs; the invite link's number depends on who claimed it. No network.
import test from 'node:test';import assert from 'node:assert/strict';import {randomBytes} from 'node:crypto';
const T=await import('../src/team/identity.ts');
test('the same account key gives the same key pair; another account does not',()=>{const k=randomBytes(32);
  const a=T.teamIdentity(k,'acc1'),b=T.teamIdentity(k,'acc1'),c=T.teamIdentity(k,'acc2');
  assert.equal(a.publicKey,b.publicKey);assert.notEqual(a.publicKey,c.publicKey);assert.match(a.fingerprint,/^[a-f0-9]{64}$/);
  assert.ok(a.publicKey.length<6000,'fits the account service limit');
  const p=T.teamPublic(a.publicKey,a.fingerprint);assert.throws(()=>T.teamPublic(a.publicKey,c.fingerprint),/team_key_changed/);
  const sealed=T.sealFor(p,Buffer.from('project key'),'team/p1/sara');assert.equal(T.openFor(b,sealed,'team/p1/sara').toString(),'project key');
  assert.throws(()=>T.openFor(c,sealed,'team/p1/sara'),'another account cannot open it');assert.throws(()=>T.openFor(a,sealed,'team/p2/sara'),/team_sealed_invalid/,'bound to its context');
  const sig=T.signTeam(a,'access','list v1');T.verifyTeam(p,'access','list v1',sig);assert.throws(()=>T.verifyTeam(p,'access','list v2',sig));assert.throws(()=>T.verifyTeam(T.teamPublic(c.publicKey),'access','list v1',sig));});
test('the link: the service gets a check only; the number changes with who claimed it',()=>{const s=T.newInviteSecret(),id='0b8d7f1e-1111-4222-8333-944455556666';
  const link=T.inviteLink(id,s);assert.match(link,/^https:\/\/girru\.net\/join#/);const back=T.parseInviteLink(link);assert.equal(back.inviteId,id);assert.ok(back.secret.equals(s));
  assert.notEqual(T.claimCheck(s),T.claimProof(s));assert.throws(()=>T.parseInviteLink('https://girru.net/join#nope'),/team_link_invalid/);
  const n=T.inviteNumber(s,'a'.repeat(64));assert.ok(n>=0&&n<100);assert.equal(n,T.inviteNumber(s,'a'.repeat(64)));
  const others=new Set(Array.from({length:30},(_,i)=>T.inviteNumber(s,String(i).padStart(64,'0'))));assert.ok(others.size>5,'other accounts see other numbers');
  const ch=T.numberChoices(n);assert.equal(ch.length,3);assert.ok(ch.includes(n));assert.equal(new Set(ch).size,3);
  for(let i=0;i<300;i++){const c=T.numberChoices(i%100);assert.equal(c.length,3);assert.ok(c.includes(i%100));assert.equal(new Set(c).size,3);assert.ok(c.every(x=>Number.isInteger(x)&&x>=0&&x<100));}
  const place=[0,0,0];for(let i=0;i<3000;i++)place[T.numberChoices(42).indexOf(42)]++;assert.ok(place.every(c=>c>800),`right number spread over all places: ${place}`);});
test('a changed Girru password keeps the same team key (the account key does not change)',async()=>{const P=await import('../src/accounts/girru-password.ts');
  const v=await P.newPasswordVault('correct horse battery','acc9'),before=T.teamIdentity(v.accountKey,'acc9').publicKey;
  const c=await P.rewrapWithPassword(v.accountKey,'a brand new phrase','acc9'),k=await P.passwordKeys('a brand new phrase',c.salt,c.kdf);
  assert.equal(T.teamIdentity(P.openBox(k.wrap,c.box,'acc9'),'acc9').publicKey,before);});
test('team keys are NIST category 5 (ML-KEM-1024, ML-DSA-87); a weaker signature or an old key is refused',async()=>{
  const S=await import('../src/security/qsl/signatures.ts'),{ALG}=await import('../src/security/qsl/algorithms.ts');
  const me=T.teamIdentity(randomBytes(32),'acc9');
  assert.equal(me.sign.alg,'ED25519+MLDSA87');assert.equal(me.kem.mlkem.asymmetricKeyType,'ml-kem-1024');
  assert.equal(Buffer.from(me.publicKey,'base64url')[0],2,'key format 2');
  const pub=T.teamPublic(me.publicKey,me.fingerprint);
  T.verifyTeam(pub,'part','m',T.signTeam(me,'part','m'));
  const weak=S.generateCompositeKeyPair(ALG.ED25519_MLDSA65);
  assert.throws(()=>T.verifyTeam(pub,'part','m',S.signComposite(weak.privateKey,'team.part','m')));
  const old=Buffer.from(me.publicKey,'base64url');old[0]=1;
  assert.throws(()=>T.teamPublic(old.toString('base64url')),/team_key_invalid/);
  assert.equal(T.openFor(me,T.sealFor(pub,Buffer.from('hi'),'ctx'),'ctx').toString(),'hi');
});
