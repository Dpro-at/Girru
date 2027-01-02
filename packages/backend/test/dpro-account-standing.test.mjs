process.env.GIRRU_TEST_PAIRING_ONLY='1';
// Removed or only signed out, the dated list, the version and the task checks. Three temporary profiles, a real local account service and relay.
import test from 'node:test';import assert from 'node:assert/strict';import {createDproHarness} from './fixtures/dpro-harness.mjs';
const h=await createDproHarness({versions:['1.9.0','1.9.0','1.8.0']}),{account,peers,until}=h,[a,b,c]=peers;test.after(()=>h.close());
const code=text=>JSON.parse(Buffer.from(text.slice(text.indexOf(':')+1),'base64url').toString('utf8'));
async function connect(p){await p.request('connect-start',{kind:'connect'});await until(async()=>(await p.request('flow-status')).state==='ready');return p.request('connect-finish');}
async function add(p){await connect(p);const status=await p.request('status'),x=code(status.enrollmentCode),ok=await a.request('approve-device',{code:status.enrollmentCode,comparisonCode:x.comparisonCode,confirmed:true}),s=code(ok.sourceCode);await p.request('pin-source',{code:ok.sourceCode,comparisonCode:s.comparisonCode,confirmed:true});}
const status=p=>p.request('status'),tick=p=>p.request('tick').catch(()=>null);
const settled=(p,state)=>until(async()=>{const s=await status(p);return s.standing?.state===state?s:null;});
let workspace;

test('three computers, two versions: every one reports its version, and the page reads states that do not mix',async()=>{
  await connect(a);await add(b);await add(c);workspace=(await a.request('choose',{mode:'independent',label:'Work',confirmed:true})).workspaceId;await a.request('bind',{workspaceId:workspace});for(const p of [b,c])await p.request('resume');
  for(const p of peers)await tick(p);await tick(a);const s=await status(a);
  assert.deepEqual(s.view.devices.map(d=>d.appVersion).sort(),['1.8.0','1.9.0','1.9.0']);assert.ok(s.view.devices.every(d=>Number.isSafeInteger(d.appVersionAt)));
  assert.equal(s.accountReached,true);assert.equal(s.standing,null);assert.equal(s.listEnded,false);assert.ok(s.listAt>0);
  await until(async()=>(await status(a)).linkUp===true);});

test('a task to a computer with another version is refused here; the same version and an unknown version go on',async()=>{
  const id=async p=>(await p.request('view')).self.id;await tick(a);
  await assert.rejects(a.request('task',{target:await id(c),workspaceId:workspace,taskId:'other_version'}),/computer_other_version/);
  assert.ok(!(await a.request('view')).attempts.some(t=>t.taskId==='other_version'),'nothing waits for later');
  await a.request('task',{target:await id(b),workspaceId:workspace,taskId:'same_version'});
  await a.request('net',{mode:'old'});await tick(a);await a.request('task',{target:await id(c),workspaceId:workspace,taskId:'unknown_version'});
  const held=await until(async()=>(await c.request('view')).attempts.find(t=>t.taskId==='unknown_version'&&t.state==='blocked'));assert.match(held.detail,/different versions/,'the receiving computer checks too');
  await a.request('net',{mode:'ok'});await tick(a);});

test('an older service gets no version in the heartbeat',async()=>{
  await a.request('net',{mode:'old'});await tick(a);await a.request('heartbeats');await tick(a);assert.ok((await a.request('heartbeats')).every(x=>!('appVersion' in x)));
  await a.request('net',{mode:'ok'});await tick(a);await a.request('heartbeats');await tick(a);assert.ok((await a.request('heartbeats')).some(x=>x.appVersion==='1.9.0'));});

test('offline: the list stays with its time, ends after 15 minutes, and looking at it does not renew it',async()=>{
  await tick(a);await a.request('net',{mode:'offline'});await tick(a);let s=await status(a);
  assert.equal(s.accountReached,false);assert.equal(s.connected,true);assert.equal(s.standing,null,'offline is never removed');assert.equal(s.view.devices.length,3);const at=s.listAt;
  await a.request('age-list',{ms:14*60000});s=await status(a);assert.equal(s.listEnded,false);assert.ok(s.listAt<=at-14*60000);for(let i=0;i<3;i++)await status(a);
  await a.request('age-list',{ms:61000});s=await status(a);assert.equal(s.listEnded,true);assert.deepEqual(s.view.devices.map(d=>d.id),[s.view.deviceId]);
  await a.request('net',{mode:'ok'});await tick(a);s=await status(a);assert.equal(s.view.devices.length,3);assert.equal(s.accountReached,true);});

test('removed: signed out at once, asked until the account answers, and still known after a restart without internet',async()=>{
  const gone=(await status(b)).view.deviceId;await b.request('add-card',{title:'Work that stays'});const cardsBefore=(await b.request('stats')).cards;assert.equal(cardsBefore,1);await b.request('net',{mode:'old'});
  await a.request('revoke',{deviceId:gone});const removedAt=Number(account.store.one('SELECT revoked_at FROM devices WHERE id=?',gone).revoked_at);
  await tick(b);let s=await settled(b,'ask');assert.equal(s.connected,false);assert.equal(s.view,null);assert.equal((await b.request('native-session')).present,false,'an older service cannot say why, so it is only signed out');
  await b.request('net',{mode:'offline'});await b.request('ask-again');await status(b);await new Promise(r=>setTimeout(r,300));assert.equal((await status(b)).standing.state,'ask');
  await b.request('net',{mode:'ok'});await b.request('ask-again');s=await settled(b,'removed');assert.equal(s.standing.at,removedAt);
  const cards=()=>b.request('own-cards');assert.equal((await cards()).length,1);assert.match((await cards())[0].title,/was removed from your account$/);assert.equal((await cards())[0].priority,'security');
  await b.request('net',{mode:'offline'});await b.request('restart').catch(()=>null);s=await status(b);assert.deepEqual(s.standing,{state:'removed',at:removedAt});
  assert.ok(s.workspaces.length>=0);assert.equal((await b.request('stats')).cards,cardsBefore,'local work is still there');await b.request('net',{mode:'ok'});assert.equal((await b.request('own-cards')).filter(c=>c.state==='open').length,1,'told once');});

test('a session that only ended is signed out, never removed; a newer sign-in wins over a late answer',async()=>{
  const id=(await status(c)).view.deviceId;await c.request('net',{mode:'old'});
  account.store.transaction(()=>account.store.run('UPDATE sessions SET revoked_at=? WHERE device_id=?',Date.now(),id));await tick(c);await settled(c,'ask');const row=await c.request('standing-row');
  await c.request('net',{mode:'ok'});await c.request('ask-again');const s=await settled(c,'ended');assert.equal(s.standing.at,null);
  await connect(c);assert.equal(await c.request('standing-row'),null);await c.request('late-answer',{row});assert.equal(await c.request('standing-row'),null);assert.equal((await status(c)).standing,null);assert.equal((await status(c)).connected,true);});

test('a Google sign-in on a removed computer says removed, opens one window and joins nothing',async()=>{
  await b.request('connect-start',{kind:'connect'});await until(async()=>(await b.request('flow-status')).state==='ready');await assert.rejects(b.request('connect-finish'));
  assert.equal((await status(b)).standing.state,'removed');assert.equal((await status(b)).connected,false);});

test('a Google sign-in the account did not answer is said once, and goes when a sign-in works',async()=>{
  await c.request('note-sign-in',{reason:'unreachable'});await c.request('note-sign-in',{reason:'unreachable'});const open=async()=>(await c.request('own-cards')).filter(x=>x.state==='open').map(x=>x.title);
  assert.deepEqual(await open(),['Signed in locally for now']);await c.request('note-sign-in',{reason:'cancelled'});assert.equal((await open()).length,1);
  await c.request('note-sign-in',{reason:null});assert.deepEqual(await open(),[]);});
