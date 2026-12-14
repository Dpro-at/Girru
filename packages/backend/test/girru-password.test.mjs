// ACCOUNT-ONLINE-01: the Girru password is stretched and checked on this computer; the service gets only a check value and locked boxes.
import test from 'node:test';import assert from 'node:assert/strict';
const P=await import('../src/accounts/girru-password.ts');
test('round trip',async()=>{const v=await P.newPasswordVault('correct horse battery','acc1');assert.match(v.recoveryKey,/^([0-9A-Z]{4}-){12}[0-9A-Z]{4}$/);
 const k=await P.passwordKeys('correct horse battery',v.payload.salt,v.payload.kdf);assert.equal(k.verifier,v.payload.verifier);assert.deepEqual(P.openBox(k.wrap,v.payload.box,'acc1'),v.accountKey);
 const bad=await P.passwordKeys('wrong password here',v.payload.salt,v.payload.kdf);assert.notEqual(bad.verifier,v.payload.verifier);assert.throws(()=>P.openBox(bad.wrap,v.payload.box,'acc1'));
 assert.throws(()=>P.openBox(k.wrap,v.payload.box,'acc2'),'bound to the account');
 assert.deepEqual(P.parseRecoveryKey(v.recoveryKey.toLowerCase().replace(/-/g,' ')),P.parseRecoveryKey(v.recoveryKey));
 const r=await P.rewrapWithRecovery(v.recoveryKey,v.payload.recoverySalt,v.payload.recoveryBox,'a brand new password','acc1');assert.equal(r.payload.recoveryProof,P.recoveryKeys(v.recoveryKey,v.payload.recoverySalt).proof);assert.deepEqual(r.accountKey,v.accountKey);
 await assert.rejects(()=>P.rewrapWithRecovery(P.formatRecoveryKey(Buffer.alloc(32,7)),v.payload.recoverySalt,v.payload.recoveryBox,'a brand new password','acc1'),/account_recovery_key_wrong/);
 await assert.rejects(()=>P.newPasswordVault('short','acc1'),/account_password_short/);
 assert.equal(v.payload.box.length,80);assert.equal(v.payload.salt.length,22);});
test('the work key comes from the account key: the same on every computer of the owner, different per account, never the account key itself',async()=>{const v=await P.newPasswordVault('correct horse battery','acc1');
 const k=await P.passwordKeys('correct horse battery',v.payload.salt,v.payload.kdf),opened=P.openBox(k.wrap,v.payload.box,'acc1');
 const a=P.workKeyFrom(v.accountKey,'acc1'),b=P.workKeyFrom(opened,'acc1');assert.equal(a.length,32);assert.deepEqual(a,b);
 assert.notDeepEqual(P.workKeyFrom(v.accountKey,'acc2'),a);assert.notDeepEqual(a,v.accountKey);assert.throws(()=>P.workKeyFrom(Buffer.alloc(16),'acc1'));});
