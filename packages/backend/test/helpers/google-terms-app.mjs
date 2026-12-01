// Shared fixture for the "Terms only for a new Girru account" tests. Each test file gets its own temp install
// (no owner yet). The native Google broker is stubbed; whether Google says the email is already a Girru account
// is set per file through `accountExists`. Local SQL, setup token, routes and legal-policy checks stay real.
import assert from 'node:assert/strict';
import {mkdtempSync,realpathSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';import {randomBytes} from 'node:crypto';
import {legalFixture} from './legal-policy-fixture.mjs';
export async function googleTermsApp({accountExists}){
 process.env.NODE_ENV='test';
 const root=realpathSync(mkdtempSync(join(tmpdir(),'google-terms-fixture-')));process.env.HOME=root;process.env.AGENT_PLAYER_DATA_DIR=join(root,'data');process.env.AGENT_PLAYER_CONFIG_DIR=join(root,'config');process.env.DATABASE_PATH=join(root,'app.db');process.env.JWT_SECRET=randomBytes(64).toString('hex');process.env.ENCRYPTION_KEY=randomBytes(32).toString('hex');
 const {getDatabase,closeDatabase}=await import('../../src/db/database.ts');const db=getDatabase();await db.initialize();
 const {GoogleAccountProvider}=await import('../../src/auth/google-proof.ts'),{GoogleAccountFlows}=await import('../../src/auth/google-account-flows.ts'),{googleAuthRoutes}=await import('../../src/api/routes/google-auth.ts'),{registerAuthGate}=await import('../../src/auth/auth-gate.ts'),{issueSetupToken}=await import('../../src/auth/setup-token.ts'),{PublishedLegalPolicies}=await import('../../src/auth/legal-policy.ts'),{default:Fastify}=await import('fastify');
 let resolveConsent;const email='terms-owner@example.test';
 const channel={request:async op=>{if(op==='auth-cancel'){resolveConsent?.(null);return {cancelled:true};}assert.equal(op,'auth-login');return new Promise(resolve=>{resolveConsent=()=>resolve({issuer:'https://accounts.google.com',subject:'246813579',email,emailVerified:true,verifiedAt:Date.now(),expiresAt:Date.now()+300000});});}};
 // What the Girru account service would answer for this email: an existing account, or a new one.
 class Flows extends GoogleAccountFlows {accountExists(f){return !!f.proof&&accountExists;}}
 const legal=legalFixture(),flows=new Flows(new GoogleAccountProvider(channel,{localFixtureOnly:true})),app=Fastify();registerAuthGate(app);await app.register(googleAuthRoutes,{flows,policies:new PublishedLegalPolicies(legal.fetcher)});await app.ready();
 const call=(op,body)=>app.inject({method:'POST',url:'/api/auth/google/'+op,payload:body});
 const nonce=()=>randomBytes(32).toString('base64url');
 async function verifiedSetupFlow(){const setupToken=issueSetupToken(),clientNonce=nonce(),r=await call('start',{kind:'setup',clientNonce,setupToken,unifiedWelcome:true});assert.equal(r.statusCode,200,r.body);const flow={flowId:r.json().flowId,clientNonce};resolveConsent();await new Promise(resolve=>setImmediate(resolve));return {flow,setupToken};}
 const count=(sql,...args)=>db.prepare(sql).get(...args).n;
 async function close(){await app.close();await (await import('../../src/onboarding/discovery.ts')).stopFirstRunDiscovery();await (await import('../../src/services/discovery-fs.ts')).discoveryFs.close();closeDatabase();}
 return {app,call,legal,email,verifiedSetupFlow,count,close};
}
