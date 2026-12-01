import test from 'node:test';import assert from 'node:assert/strict';
import {PublishedLegalPolicies} from '../src/auth/legal-policy.ts';
import {legalFixture} from './helpers/legal-policy-fixture.mjs';
test('published approved text is hash-verified; explicit acceptance is server-timestamped',async()=>{
 const f=legalFixture(),policies=new PublishedLegalPolicies(f.fetcher);const policy=await policies.load();assert.equal(policy.contentSha256,f.acceptance.contentSha256);const receipt=await policies.accept(f.acceptance);assert.equal(receipt.version,'test.1');assert.ok(Number.isFinite(Date.parse(receipt.acceptedAt)));assert.equal('documents' in receipt,false);
 for(const acceptance of [undefined,{...f.acceptance,accepted:false},{...f.acceptance,version:'old'},{...f.acceptance,extra:true}])await assert.rejects(policies.accept(acceptance));
});
test('draft, future, tampered, changed-version and foreign-URL policies fail closed',async()=>{
 for(const mutate of [f=>{f.manifest.status='draft';},f=>{f.manifest.effectiveAt='2999-01-01';},f=>{f.content.documents.terms.sections[0].paragraphs[0]='Changed';},f=>{f.content.version='old';},f=>{f.manifest.contentUrl='https://example.com/policy';}]){const f=legalFixture();mutate(f);await assert.rejects(new PublishedLegalPolicies(f.fetcher).load());}
});
test('publication change during load is refused; an unreachable site with no bundled copy is refused',async()=>{
 const f=legalFixture();let manifestReads=0;
 await assert.rejects(new PublishedLegalPolicies(async url=>{if(url.endsWith('/policy.json')&&++manifestReads>1)return new Response(JSON.stringify({...f.manifest,version:'new'}),{headers:{'Content-Type':'application/json'}});return f.fetcher(url);}).load());
 for(const response of [new Response('Unavailable',{status:503}),new Response('{}',{headers:{'Content-Type':'text/html'}})])await assert.rejects(new PublishedLegalPolicies(async()=>response.clone(),()=>null).load());
});
test('an unreachable site falls back to the verified bundled copy; a reachable bad policy never does',async()=>{
 const f=legalFixture(),bundled={manifest:f.manifest,content:f.content};
 const offline=[async()=>{throw new TypeError('fetch failed');},async()=>new Response('Unavailable',{status:503}),async()=>new Response('<html>',{headers:{'Content-Type':'text/html'}})];
 for(const fetcher of offline){const policies=new PublishedLegalPolicies(fetcher,()=>bundled);const policy=await policies.load();assert.equal(policy.contentSha256,f.acceptance.contentSha256);const receipt=await policies.accept(f.acceptance);assert.equal(receipt.version,f.manifest.version);}
 // The bundled copy passes the same checks as the live one.
 const tampered=structuredClone(bundled);tampered.content.documents.terms.sections[0].paragraphs[0]='Changed';
 await assert.rejects(new PublishedLegalPolicies(offline[0],()=>tampered).load(),/google_policy_changed/);
 await assert.rejects(new PublishedLegalPolicies(offline[0],()=>({manifest:{...f.manifest,status:'draft'},content:f.content})).load(),/google_policy_unavailable/);
 // A site that answers with a draft or changed policy is refused even with a good bundled copy.
 const draft=legalFixture();draft.manifest.status='draft';
 await assert.rejects(new PublishedLegalPolicies(draft.fetcher,()=>bundled).load(),/google_policy_unavailable/);
 let reads=0;await assert.rejects(new PublishedLegalPolicies(async url=>{if(url.endsWith('/policy.json')&&++reads>1)return new Response(JSON.stringify({...f.manifest,version:'new'}),{headers:{'Content-Type':'application/json'}});return f.fetcher(url);},()=>bundled).load(),/google_policy_changed/);
});
test('the policy copy shipped with the app passes every live check',async()=>{
 const {readFileSync}=await import('node:fs');const {verifyLegalPolicy,LEGAL_SNAPSHOT_FILE}=await import('../src/auth/legal-policy.ts');
 const bundled=JSON.parse(readFileSync(LEGAL_SNAPSHOT_FILE,'utf8'));const policy=verifyLegalPolicy(bundled.manifest,bundled.content);
 assert.equal(policy.termsUrl,'https://girru.dev/terms/');assert.match(policy.contentSha256,/^[a-f0-9]{64}$/);
});
