// Bug fix: an existing Girru account signing in with Google on the setup screen goes straight in. No Terms page.
import test from 'node:test';import assert from 'node:assert/strict';
import {googleTermsApp} from './helpers/google-terms-app.mjs';
const t=await googleTermsApp({accountExists:true});
test.after(()=>t.close());
test('existing Girru account: Google sign-in on the setup screen needs no Terms and records no acceptance',async()=>{
 const {flow,setupToken}=await t.verifiedSetupFlow();
 assert.equal((await t.call('status',flow)).json().requiresAccountCreation,false);
 const r=await t.call('finish',{...flow,setupToken});
 assert.equal(r.statusCode,200,r.body);assert.ok(r.json().token);assert.equal(r.json().user.role,'owner');
 assert.equal(t.count('SELECT COUNT(*) n FROM user_legal_acceptances'),0);
});
