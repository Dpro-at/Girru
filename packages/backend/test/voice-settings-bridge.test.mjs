// VOICE-SETTINGS-02 (Q-VOICE-MCP): agents reach Settings › Voice through the backend, owner only,
// forwarded unchanged to the desktop app's own server on this computer. Throwaway DB, fake target, no network.
// Run: node --import tsx --test test/voice-settings-bridge.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
const dir=mkdtempSync(join(tmpdir(),'ap-voice-bridge-'));
process.env.DATABASE_PATH=join(dir,'test.db');process.env.JWT_SECRET=randomBytes(64).toString('hex');process.env.ENCRYPTION_KEY=randomBytes(32).toString('hex');
const {getDatabase,closeDatabase}=await import('../src/db/database.ts');const db=getDatabase();await db.initialize();
for(const [id,role] of [['owner1','owner'],['member','user']])db.prepare("INSERT INTO users(id,email,username,password_hash,role,status,email_verified) VALUES(?,?,?,?,?,'active',1)").run(id,id+'@example.invalid',id,'x',role);
const {generateToken}=await import('../src/auth/jwt.ts');
const {registerAuthGate}=await import('../src/auth/auth-gate.ts');
const {voiceSettingsBridgeRoutes,voiceTarget}=await import('../src/api/routes/voice-settings-bridge.ts');
const {default:Fastify}=await import('fastify');
const calls=[];
const send=async(url,init)=>{calls.push({url:String(url),init});return {status:200,text:JSON.stringify({ok:true})};};
const app=Fastify();registerAuthGate(app);await app.register(voiceSettingsBridgeRoutes({target:()=>new URL('http://127.0.0.1:45555/'),send}));await app.ready();
const auth=id=>({authorization:'Bearer '+generateToken(id,1)});
test.after(async()=>{await app.close();closeDatabase();});
test('the owner reaches the desktop app’s voice settings; the request goes unchanged to this computer only',async()=>{
 const r=await app.inject({method:'POST',url:'/api/settings/voice',headers:auth('owner1'),payload:{action:'rename',voiceId:'abc',name:'Noor'}});
 assert.equal(r.statusCode,200);assert.deepEqual(r.json(),{ok:true});
 const c=calls.at(-1);assert.equal(c.url,'http://127.0.0.1:45555/api/settings/voice');assert.equal(c.init.method,'POST');
 assert.equal(c.init.headers.Origin,'http://127.0.0.1:45555');assert.match(c.init.headers.Authorization,/^Bearer /);assert.deepEqual(JSON.parse(c.init.body),{action:'rename',voiceId:'abc',name:'Noor'});
 assert.equal((await app.inject({method:'GET',url:'/api/settings/voice',headers:auth('owner1')})).statusCode,200);
});
test('members and signed-out callers never reach it',async()=>{
 const n=calls.length;
 assert.equal((await app.inject({method:'GET',url:'/api/settings/voice',headers:auth('member')})).statusCode,403);
 assert.equal((await app.inject({method:'GET',url:'/api/settings/voice'})).statusCode,401);
 assert.equal(calls.length,n);
});
test('only a loopback address is ever a target',()=>{
 assert.equal(voiceTarget('http://127.0.0.1:41522')?.origin,'http://127.0.0.1:41522');
 for(const bad of ['https://example.invalid','http://10.0.0.2:41522','http://127.0.0.1:41522/x','http://user@127.0.0.1:1','',undefined])assert.equal(voiceTarget(bad),null,String(bad));
});
test('P59: the chat’s live voice is forwarded the same way, owner only (the phone’s live talk)',async()=>{
 const r=await app.inject({method:'POST',url:'/api/chat/voice',headers:auth('owner1'),payload:{action:'speak',text:'Hello',voiceId:'v1',language:'en'}});
 assert.equal(r.statusCode,200);const c=calls.at(-1);assert.equal(c.url,'http://127.0.0.1:45555/api/chat/voice');assert.deepEqual(JSON.parse(c.init.body),{action:'speak',text:'Hello',voiceId:'v1',language:'en'});
 assert.equal((await app.inject({method:'GET',url:'/api/chat/voice',headers:auth('owner1')})).statusCode,200);assert.equal(calls.at(-1).init.method,'GET');
 const n=calls.length;assert.equal((await app.inject({method:'GET',url:'/api/chat/voice',headers:auth('member')})).statusCode,403);assert.equal(calls.length,n);
});
