const legal=require('../../backend/test/helpers/legal-policy-fixture.mjs').legalFixture();
require('./load.cjs');
const test=require('node:test'),assert=require('node:assert/strict');const {SessionClient}=require('../src/session.ts');
const user={id:'temporary-google-user',email:'temporary@example.test',username:'Temporary',role:'owner'},nonce='n'.repeat(43),challenge='c'.repeat(43);
function fixture({delay=0,mfa=false,setup=false,requiresAccountCreation}={}){const calls=[];let started=0,finishes=0;const transport=async r=>{calls.push(r);if(r.path==='/api/auth/google/policy')return {status:200,body:legal.policy};if(r.path==='/api/setup/status')return {status:200,body:{setupRequired:setup,setupComplete:!setup,message:setup?'Setup required':'Setup already completed'}};if(r.path==='/api/auth/google/start'){started=Date.now();return {status:200,body:{flowId:'disposable-flow'}};}if(r.path==='/api/auth/google/status')return {status:200,body:{state:Date.now()-started>=delay?'ready':'waiting',requiresAccountCreation}};if(r.path==='/api/auth/google/finish'){finishes++;if(mfa&&finishes===1)return {status:200,body:{verificationRequired:true,challenge,nonce,verificationMethod:'totp',expiresAt:Date.now()+60000}};return {status:200,body:{user,token:'temporary-token',deviceToken:'d'.repeat(43)}};}if(r.path==='/api/auth/me')return {status:200,body:{user}};return {status:200,body:{cancelled:true}};};return {client:new SessionClient({mock:transport,live:transport}),calls};}
test('Google sign-in longer than one bridge request uses bounded start/poll/finish without URL secrets',async()=>{const {client,calls}=fixture({delay:11000});client.selectMode('live');await client.discoverSetup();await client.loginGoogle();assert.equal(client.getSnapshot().phase,'authenticated');assert.ok(calls.filter(r=>r.path==='/api/auth/google/status').length>10);assert.equal(calls.some(r=>r.path.includes('?')),false);assert.equal(JSON.stringify(calls).includes('idToken'),false);});
test('Google account keeps existing local authenticator policy without asking for Google password',async()=>{const {client,calls}=fixture({mfa:true});client.selectMode('live');await client.discoverSetup();await client.loginGoogle();assert.equal(client.getSnapshot().phase,'verifying');assert.equal(client.getSnapshot().verification.provider,'google');await client.completeVerification('','123456');assert.equal(client.getSnapshot().phase,'authenticated');const finish=calls.filter(r=>r.path==='/api/auth/google/finish').at(-1);assert.equal(finish.body.password,undefined);assert.equal(finish.body.verification.challenge,challenge);});
test('first-run Google uses the same owner setup code and explicit local name',async()=>{const {client,calls}=fixture({setup:true});client.selectMode('live');await client.discoverSetup();await client.loginGoogle({setupToken:'s'.repeat(43),name:'Temporary owner',workspaceType:'individual'});await client.acceptLegalConsent();assert.equal(client.getSnapshot().phase,'authenticated');const start=calls.find(r=>r.path==='/api/auth/google/start');assert.equal(start.body.kind,'setup');assert.equal(start.body.setupToken,'s'.repeat(43));assert.equal(start.body.password,undefined);});

test('public Google transport accepts no bearer and finish receives only the local app cookie',async()=>{const {createSameOriginTransport}=require('../src/session.ts'),calls=[],transport=createSameOriginTransport('http://127.0.0.1:42771',async(url,options)=>{calls.push({url,options});return new Response(JSON.stringify(url.endsWith('/finish')?{user,token:'temporary-token',deviceToken:'d'.repeat(43)}:{flowId:'temporary-flow'}),{headers:{'Content-Type':'application/json'}});});await transport({method:'POST',path:'/api/auth/google/start',body:{kind:'signin',clientNonce:'n'.repeat(43),legalAcceptance:legal.acceptance},headers:{},signal:new AbortController().signal});await transport({method:'POST',path:'/api/auth/google/finish',body:{flowId:'temporary-flow',clientNonce:'n'.repeat(43)},headers:{},signal:new AbortController().signal});assert.equal(calls[0].options.headers.Authorization,undefined);assert.equal(calls[1].options.credentials,'same-origin');});
test('cancellation before start response sends the opaque nonce after the old request is aborted',async()=>{let release;const calls=[],transport=async r=>{calls.push(r);if(r.path==='/api/auth/google/policy')return {status:200,body:legal.policy};if(r.path==='/api/setup/status')return {status:200,body:{setupComplete:true,setupRequired:false,message:'Setup already completed'}};if(r.path==='/api/auth/google/start')return new Promise(resolve=>{release=()=>resolve({status:200,body:{flowId:'late-flow'}});});return {status:200,body:{cancelled:true}};},client=new SessionClient({live:transport});client.selectMode('live');await client.discoverSetup();const work=client.loginGoogle();await new Promise(r=>setImmediate(r));client.cancel();const cancellation=calls.find(r=>r.path==='/api/auth/google/cancel');assert.ok(cancellation);assert.equal(cancellation.body.flowId,undefined);assert.match(cancellation.body.clientNonce,/^[A-Za-z0-9_-]{43}$/);assert.equal(cancellation.signal.aborted,false);await client.discoverSetup();assert.equal(cancellation.signal.aborted,false);release();await work;assert.equal(client.getSnapshot().phase,'signed-out');assert.equal(calls.some(r=>r.path==='/api/auth/google/finish'),false);});
test('a Google account with no linked Girru account says so instead of a generic refusal',async()=>{for(const [code,notice] of [['google_account_not_linked','google-not-linked'],['google_flow_expired','unavailable']]){const transport=async r=>r.path==='/api/auth/google/policy'?{status:200,body:legal.policy}:r.path==='/api/setup/status'?{status:200,body:{setupRequired:false,setupComplete:true,message:'Setup already completed'}}:r.path==='/api/auth/google/start'?{status:200,body:{flowId:'disposable-flow'}}:r.path==='/api/auth/google/status'?{status:200,body:{state:'ready'}}:r.path==='/api/auth/google/finish'?{status:409,body:{code}}:{status:200,body:{}};const client=new SessionClient({mock:transport,live:transport});client.selectMode('live');await client.discoverSetup();await client.loginGoogle();assert.equal(client.getSnapshot().phase,'signed-out');assert.equal(client.getSnapshot().notice,notice);}});

// Terms gate: shown ONLY when Google says the email is not yet a Girru account. An existing account goes straight in.
test('unified Google welcome: an existing Girru account signs straight in with no Terms', async () => {
  const {client,calls}=fixture({setup:true,requiresAccountCreation:false});
  client.selectMode('live');await client.discoverSetup();
  await client.loginGoogle({setupToken:'s'.repeat(43),unifiedWelcome:true});
  assert.equal(client.getSnapshot().phase,'authenticated');
  assert.equal(client.getSnapshot().legalConsent,undefined);
  assert.equal(calls.some(call=>call.path==='/api/auth/google/policy'),false);
  assert.equal(calls.find(call=>call.path.endsWith('/start')).body.legalAcceptance,undefined);
  const finish=calls.find(call=>call.path.endsWith('/finish')).body;
  assert.equal(finish.legalAcceptance,undefined);assert.equal(finish.confirmAccountCreation,undefined);
});
test('unified Google welcome: a new email sees the Terms after Google and before the account is created', async () => {
  const {client,calls}=fixture({setup:true,requiresAccountCreation:true});
  client.selectMode('live');await client.discoverSetup();
  await client.loginGoogle({setupToken:'s'.repeat(43),unifiedWelcome:true});
  assert.equal(calls.find(call=>call.path.endsWith('/start')).body.legalAcceptance,undefined);
  assert.equal(client.getSnapshot().legalConsent.status,'ready');
  assert.equal(client.getSnapshot().legalConsent.newGoogleAccount,true);
  assert.equal(calls.some(call=>call.path.endsWith('/finish')),false);
  await client.acceptLegalConsent();
  assert.equal(client.getSnapshot().phase,'authenticated');
  assert.equal(client.getSnapshot().legalConsent,undefined);
  const finish=calls.find(call=>call.path.endsWith('/finish')).body;
  assert.equal(finish.confirmAccountCreation,true);
  assert.deepEqual(finish.legalAcceptance,legal.acceptance);
});
test('unified Google welcome: cancelling the Terms for a new email cancels the Google flow and creates nothing', async () => {
  const {client,calls}=fixture({setup:true,requiresAccountCreation:true});
  client.selectMode('live');await client.discoverSetup();
  await client.loginGoogle({setupToken:'s'.repeat(43),unifiedWelcome:true});
  client.cancelLegalConsent();
  assert.equal(client.getSnapshot().phase,'signed-out');assert.equal(client.getSnapshot().legalConsent,undefined);
  assert.equal(calls.some(call=>call.path.endsWith('/finish')),false);
  assert.equal(calls.find(call=>call.path.endsWith('/cancel')).body.flowId,'disposable-flow');
});
test('each way the Google window can end has its own notice, and nothing is sent to finish',async()=>{for(const [reason,notice] of [['cancelled','google-cancelled'],['refused','google-refused'],['unreachable','google-unreachable'],['attention','google-unfinished'],[undefined,'google-unfinished']]){const seen=[],transport=async r=>{seen.push(r.path);return r.path==='/api/auth/google/policy'?{status:200,body:legal.policy}:r.path==='/api/setup/status'?{status:200,body:{setupRequired:false,setupComplete:true,message:'Setup already completed'}}:r.path==='/api/auth/google/start'?{status:200,body:{flowId:'disposable-flow'}}:r.path==='/api/auth/google/status'?{status:200,body:{state:'failed',...(reason?{reason}:{})}}:{status:200,body:{}};};const client=new SessionClient({mock:transport,live:transport});client.selectMode('live');await client.discoverSetup();await client.loginGoogle();assert.equal(client.getSnapshot().phase,'signed-out');assert.equal(client.getSnapshot().notice,notice);assert.equal(seen.includes('/api/auth/google/finish'),false);}});
