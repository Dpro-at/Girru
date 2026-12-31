import {test} from 'node:test';
import assert from 'node:assert/strict';
import {WebSocketServer} from 'ws';
import {randomUUID,createHash} from 'node:crypto';
import {once} from 'node:events';
import {Obs} from '../src/services/live/obs.ts';
import {overlay,transform} from '../src/services/live/overlay.ts';
test('OBS v5 proof on ephemeral loopback only',async t=>{
 const w=new WebSocketServer({host:'127.0.0.1',port:0});t.after(()=>w.close());
 await once(w,'listening');
 const pw=randomUUID(),sha=x=>createHash('sha256').update(x).digest('base64');
 let empty=false;
 w.on('connection',ws=>{
 const salt=randomUUID(),challenge=randomUUID(),send=(op,d)=>ws.send(JSON.stringify({op,d}));
 send(0,{rpcVersion:1,authentication:empty?null:{salt,challenge}});
 ws.on('message',message=>{
 const {op,d}=JSON.parse(message);
 if(op===1){if(d.authentication!==sha(sha(pw+salt)+challenge))return ws.close(4009);send(2,{negotiatedRpcVersion:1});if(d.eventSubscriptions&8)send(5,{eventType:'InputMuteStateChanged',eventData:{inputMuted:true}})}
 if(op===6){assert.equal(d.requestType,'GetSceneList');send(7,{...d,requestStatus:{result:true},responseData:{scenes:['One']}});send(5,{eventType:'CurrentProgramSceneChanged',eventData:{sceneName:'One'}});ws.close()}
 });
 });
 const port=w.address().port;
 await assert.rejects(new Obs().connect(randomUUID(),port),/authentication/);
 empty=true;await assert.rejects(new Obs().connect(pw,port),/password-required/);empty=false;
 const obs=new Obs(),events=[],lost=once(obs,'lost');obs.on('status',(...e)=>events.push(e));
 await obs.connect(pw,port);await assert.rejects(obs.call('GetInputSettings'));
 assert.deepEqual((await obs.call('GetSceneList')).scenes,['One']);await lost;assert.equal(events[0][1].inputMuted,true);assert.equal(events[1][1].sceneName,'One');await assert.rejects(obs.call('GetSceneList'));
});
test('same local overlay URL follows state and converts source positions',async t=>{
 const view={width:1920,height:1080,screen:[378,277,1164,655],camera:[1566,177,290,355],title:'A',privacy:false,art:Buffer.alloc(1)};
 const page=await overlay(()=>view);t.after(page.close);
 await assert.rejects(page.waitForLoad(15),/look_not_loading/);
 assert.match(await (await fetch(page.url)).text(),/canvas/);
 assert.equal((await (await fetch(page.url+'state')).json()).title,'A');
 await assert.rejects(page.waitForLoad(20),/look_not_loading/);
 assert.equal((await fetch(page.url+'painted')).status,404);
 await fetch(page.url+'painted',{headers:{'X-Live-Frame':'drawn'}});
 await page.waitForLoad(20);
 view.privacy=true;assert.equal((await (await fetch(page.url+'state')).json()).privacy,true);
 assert.equal(transform(view.screen,.5).boundsWidth,582);
 assert.equal((await fetch(new URL('/',page.url))).status,404);
});

import {applyScenes} from '../src/services/live/scene-plan.ts';
test('apply rolls back only new scenes, flags missing requests and stages owned scenes',async()=>{
 const book=[],calls=[],scenes=[{sceneUuid:'other'}];
 const peer={async call(method,d){
  calls.push([method,d]);
  if(method==='GetSceneList')return {scenes};
  if(method==='CreateScene'){const s={sceneUuid:randomUUID()};scenes.push(s);return s}
  if(method==='CreateSceneItem')return {sceneItemId:calls.length};
  if(method==='CreateInput')return {inputUuid:randomUUID()};
  if(method==='RemoveScene')scenes.splice(scenes.findIndex(s=>s.sceneUuid===d.sceneUuid),1);
  return {};
 }};
 let missing=true;
 const pages=new Map(['Starting','Live','Guest','Break','Ending','Privacy'].map(kind=>[kind,{url:'local',view:{privacy:kind==='Privacy',camera:[0,0,50,50]},async waitForLoad(){if(missing)throw Error()}}]));
 await assert.rejects(applyScenes(peer,book,pages,{camera:'fake'}),/look_not_loading/);
 assert.deepEqual(scenes,[{sceneUuid:'other'}]);assert.equal(book.length,0);
 assert.equal(calls.filter(([m])=>m==='CreateSceneItem').length,5);
 missing=false;
 await applyScenes(peer,book,pages,{});await applyScenes(peer,book,pages,{});
 assert.equal(scenes.length,7);
 assert.ok(!calls.some(([m])=>m==='SetInputSettings'));
});
test('stage replacement before switching, including a persisted scene book',async()=>{
 const {PretendPeer}=await import('./live-peer.mjs');
 const peer=new PretendPeer();
 let book=[];
 const run=page=>applyScenes(peer,book,new Map([['Live',page]]),{screen:'window',camera:'lens'});
 const voxel={url:'first',view:{width:1920,height:1080,screen:[378,277,1164,655],camera:[1566,177,290,355]},async waitForLoad(){}};
 await run(voxel);
 book=structuredClone(book);
 const live=peer.current=book[0].sceneUuid;
 const podcast={url:'second',view:{width:1920,height:1080,camera:[120,170,560,560]},async waitForLoad(){
  assert.equal(peer.current,live);
  assert.equal(peer.scenes.length,2);
  peer.requests.push('painted');
 }};
 await assert.rejects(run({...podcast,async waitForLoad(){throw Error()}}),/look_not_loading/);
 assert.equal(peer.current,live);assert.equal(peer.scenes.length,1);
 assert.ok(!peer.requests.includes('SetCurrentProgramScene'));
 await run(podcast);
 assert.equal(peer.current,book[0].sceneUuid);assert.notEqual(peer.current,live);
 assert.ok(peer.requests.indexOf('painted')<peer.requests.indexOf('SetCurrentProgramScene'));
 assert.ok(peer.requests.indexOf('SetCurrentProgramScene')<peer.requests.lastIndexOf('RemoveScene'));
 assert.equal(book[0].slots.camera.box[2],560);assert.equal(book[0].slots.screen,undefined);
 await run(voxel);
 assert.equal(book.length,1);assert.equal(peer.scenes.length,1);
 assert.equal(book[0].slots.screen.sourceUuid,'window');
 assert.ok(!peer.requests.includes('SetInputSettings'));
});

test('owner route with a pretend peer, scoped sources, private book, event-only on-air state',async t=>{
 const {default:Fastify}=await import('fastify');
 const {registerObs}=await import('../src/api/routes/genvr-obs.ts');
 const {LiveControl}=await import('../src/services/live/control.ts');
 const {PretendPeer}=await import('./live-peer.mjs');
 const peer=new PretendPeer(),app=Fastify();t.after(()=>app.close());
 let role='user',book=[],saved=false;
 app.addHook('onRequest',async req=>{req.authUser={id:'review-owner',role}});
 await registerObs(app,()=>new LiveControl({peer,read:()=>'',save:()=>{saved=true},book:async()=>book,keep:async b=>{book=structuredClone(b)},work:async()=>({design:{mode:'wide'}}),
  pages:async()=>new Map(['Starting','Live','Guest','Break','Ending','Privacy'].map(kind=>[kind,{url:'local',view:{privacy:kind==='Privacy',camera:[0,0,50,50]},close(){},async waitForLoad(){}}]))}));
 const call=(payload,remoteAddress='127.0.0.1')=>app.inject({method:'POST',url:'/api/genvr/obs',remoteAddress,payload});
 assert.equal((await call({action:'status'})).statusCode,403);
 role='owner';
 assert.equal((await call({action:'status'},'192.0.2.1')).statusCode,403);
 assert.equal((await call({action:'StartStream'})).statusCode,400);
 assert.equal((await call({action:'connect'})).json().state,'needs_password');
 const login=await call({action:'connect',password:randomUUID()});
 assert.equal(login.json().state,'connected');assert.ok(saved);assert.equal(login.json().password,undefined);
 const mic=login.json().sources.find(s=>s.slot==='mic').id;
 const apply={action:'apply',id:randomUUID(),revision:1,mic};
 assert.equal((await call({...apply,camera:mic})).statusCode,409);
 assert.equal((await call(apply)).statusCode,200);assert.equal(book.length,6);
 assert.equal((await call({action:'scene',scene:'Live'})).json().scene,'Live');
 assert.equal((await call({action:'agent_scene',scene:'Guest',id:apply.id})).json().scene,'Guest');
 assert.equal((await call({action:'operator',button:'mute'})).json().muted,true);
 assert.equal((await call({action:'operator',button:'record'})).json().recording,true);
 await call({action:'operator',button:'stop_record'});
 const confirmation=(await call({action:'confirm',intent:'start'})).json().confirmation;
 const start={action:'execute',intent:'start',confirmation};
 peer.live=true;assert.equal((await call(start)).json().onAir,true);
 assert.equal((await call(start)).statusCode,409);
 peer.emit('status','StreamStateChanged',{outputActive:true});
 assert.equal((await call({action:'status'})).json().onAir,true);
 assert.equal((await call({action:'operator',button:'cover'})).json().scene,'Privacy');
 assert.equal((await call({action:'agent_scene',scene:'Live',id:apply.id})).statusCode,409);
 peer.close();assert.equal((await call({action:'status'})).json().state,'closed');
});

test('a locked Vault does not block OBS: the typed password works and is only not remembered',async()=>{
 const {LiveControl}=await import('../src/services/live/control.ts');const {PretendPeer}=await import('./live-peer.mjs');
 let open=false,kept='';const locked=()=>{if(!open)throw Error('vault_locked')};
 const control=new LiveControl({peer:new PretendPeer(),read:()=>{locked();return kept},save:p=>{locked();kept=p},book:async()=>[],keep:async()=>{},work:async()=>{throw Error()},pages:async()=>new Map()});
 const first=await control.run({action:'connect'});assert.equal(first.state,'needs_password');assert.equal(first.remembered,false);
 const typed=randomUUID(),on=await control.run({action:'connect',password:typed});
 assert.equal(on.state,'connected');assert.equal(on.remembered,false);assert.equal(kept,'');assert.ok(!JSON.stringify(on).includes(typed));
 control.close();
 open=true;const two=new LiveControl({peer:new PretendPeer(),read:()=>kept,save:p=>{kept=p},book:async()=>[],keep:async()=>{},work:async()=>{throw Error()},pages:async()=>new Map()});
 assert.equal((await two.run({action:'connect',password:typed})).remembered,true);assert.equal(kept,typed);two.close();
});

test('fade waits for the replacement browser texture outside the program canvas',async()=>{
 const {PretendPeer}=await import('./live-peer.mjs');
 const peer=new PretendPeer(),book=[];
 peer.requireWarm=true;
 const apply=()=>applyScenes(peer,book,new Map(['Live','Guest'].map(kind=>[kind,{
  url:'local',view:{width:1920,height:1080,privacy:false},async waitForLoad(){}
 }])),{});
 await apply();
 assert.equal(peer.extras.size,0);
 assert.equal(peer.draws.size,0);
 peer.current=book[0].sceneUuid;
 await apply();
 assert.equal(peer.current,book[0].sceneUuid);
 assert.equal(peer.draws.size,1);
 assert.equal(peer.draws.get(book[0].inputUuid),3);
 assert.equal(peer.extras.size,0);
 const old=peer.current;
 peer.neverDraw=true;
 await assert.rejects(apply(),/look_not_loading/);
 assert.equal(peer.current,old);
 assert.equal(peer.extras.size,0);
 assert.equal(peer.scenes.length,2);
});

test('changing the program during warmup cancels the planned cut and cleans the temporary item',async()=>{
 const {PretendPeer}=await import('./live-peer.mjs');
 const peer=new PretendPeer(),book=[];
 peer.width=1080;peer.height=1920;
 const apply=()=>applyScenes(peer,book,new Map([['Live',{url:'local',view:{width:1080,height:1920},async waitForLoad(){}}]]),{});
 await apply();
 const previous=peer.current=book[0].sceneUuid;
 const call=peer.call.bind(peer);
 peer.call=async(method,d)=>{
  const response=await call(method,d);
  if(method==='GetSourceScreenshot'&&peer.draws.get(d.sourceUuid)===3)peer.current='manual';
  return response;
 };
 await assert.rejects(apply(),/obs_renew_failed/);
 assert.equal(peer.current,'manual');
 assert.equal(book[0].sceneUuid,previous);
 assert.equal(peer.extras.size,0);
 assert.equal(peer.scenes.length,1);
 assert.ok(!peer.requests.includes('SetCurrentProgramScene'));
});

test('the OBS password is typed once: kept until Girru closes, then in the Vault as soon as it is open',async()=>{
 const {LiveControl}=await import('../src/services/live/control.ts');const {PretendPeer}=await import('./live-peer.mjs');
 let vault='none',kept='';const need=()=>{if(vault!=='open')throw Error('vault_locked')};
 const typed=randomUUID(),host=()=>({peer:new PretendPeer(),read:()=>{need();return kept},save:p=>{need();kept=p},vault:()=>({state:vault,kept:!!kept}),book:async()=>[],keep:async()=>{},work:async()=>{throw Error()},pages:async()=>new Map()});
 const asks=[],one=host(),connect=one.peer.connect.bind(one.peer);one.peer.connect=async p=>{asks.push(p);return connect(p)};
 const control=new LiveControl(one),first=await control.run({action:'connect',password:typed});
 assert.deepEqual([first.state,first.vault,first.saved,first.remembered],['connected','none',true,false]);
 one.peer.emit('lost');assert.equal((await control.run({action:'status'})).state,'closed');
 assert.equal((await control.run({action:'connect'})).state,'connected');assert.deepEqual(asks,[typed,typed]);assert.equal(kept,'');
 vault='open';const after=await control.run({action:'status'});assert.equal(after.remembered,true);assert.equal(kept,typed);assert.ok(!JSON.stringify(after).includes(typed));control.close();
 vault='locked';const next=new LiveControl(host()),shut=await next.run({action:'connect'});assert.deepEqual([shut.state,shut.saved,shut.vault],['needs_password',true,'locked']);
 vault='open';assert.equal((await next.run({action:'connect'})).state,'connected');next.close();
 const wrong=host();wrong.peer.connect=async()=>{throw Error('authentication')};
 const bad=new LiveControl(wrong);assert.equal((await bad.run({action:'connect',password:'old'})).state,'wrong_password');assert.equal(kept,typed);bad.close();
});
