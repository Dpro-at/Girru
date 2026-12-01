// A new email (not yet a Girru account) must accept the current Terms before its account is created.
import test from 'node:test';import assert from 'node:assert/strict';
import {googleTermsApp} from './helpers/google-terms-app.mjs';
const t=await googleTermsApp({accountExists:false});
test.after(()=>t.close());
test('new email: Google starts without Terms, but the account is created only with the current Terms accepted',async()=>{
 const {flow,setupToken}=await t.verifiedSetupFlow();
 assert.equal((await t.call('status',flow)).json().requiresAccountCreation,true);
 let r=await t.call('finish',{...flow,setupToken,confirmAccountCreation:true});
 assert.notEqual(r.statusCode,200);assert.equal(r.json().code,'google_policy_acceptance_required');
 assert.equal(t.count('SELECT COUNT(*) n FROM users WHERE email=?',t.email),0);
 r=await t.call('finish',{...flow,setupToken,confirmAccountCreation:true,legalAcceptance:{...t.legal.acceptance,version:'old'}});
 assert.notEqual(r.statusCode,200);assert.equal(t.count('SELECT COUNT(*) n FROM users WHERE email=?',t.email),0);
 r=await t.call('finish',{...flow,setupToken,confirmAccountCreation:true,legalAcceptance:t.legal.acceptance});
 assert.equal(r.statusCode,200,r.body);assert.ok(r.json().token);
 assert.equal(t.count('SELECT COUNT(*) n FROM user_legal_acceptances WHERE user_id=?',r.json().user.id),1);
});
