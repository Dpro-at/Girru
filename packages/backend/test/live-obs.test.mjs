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
 await page.waitForLoad(20);
 view.privacy=true;assert.equal((await (await fetch(page.url+'state')).json()).privacy,true);
 assert.equal(transform(view.screen,.5).boundsWidth,582);
 assert.equal((await fetch(new URL('/',page.url))).status,404);
});

import {applyScenes} from '../src/services/live/scene-plan.ts';
test('apply rolls back only new scenes, flags missing requests and renews by owned UUID',async()=>{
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
 assert.deepEqual(calls.filter(([m])=>m==='SetInputSettings').map(([,d])=>d.inputUuid),book.map(e=>e.inputUuid));
});
test('Block Valley to Podcast reuses camera, rolls back failed load and restores screen when needed',async()=>{
 const book=[],calls=[],sceneUuid=randomUUID();
 const peer={async call(method,d){
  calls.push({method,...d});
  if(method==='GetSceneList')return {scenes:[{sceneUuid}]};
  if(method==='CreateScene')return {sceneUuid};
  if(method==='CreateInput')return {inputUuid:'browser'};
  if(method==='CreateSceneItem')return {sceneItemId:calls.length};
  return {};
 }};
 const voxel={url:'first',view:{width:1920,height:1080,screen:[378,277,1164,655],camera:[1566,177,290,355]},async waitForLoad(){}};
 const podcast={url:'second',view:{width:1920,height:1080,camera:[120,170,560,560]},async waitForLoad(){}};
 const run=page=>applyScenes(peer,book,new Map([['Live',page]]),{screen:'window',camera:'lens'});
 await run(voxel);
 const camera=book[0].slots.camera.sceneItemId,screen=book[0].slots.screen.sceneItemId;
 await assert.rejects(run({...podcast,async waitForLoad(){throw Error()}}),/look_not_loading/);
 assert.equal(calls.at(-1).inputSettings.url,'first');
 assert.equal(calls.at(-2).sceneItemTransform.positionX,1566);
 assert.ok(!calls.some(c=>c.method==='RemoveSceneItem'));
 await run(podcast);
 assert.equal(calls.at(-1).sceneItemId,screen);
 assert.equal(calls.at(-2).sceneItemId,camera);
 assert.equal(calls.at(-2).sceneItemTransform.boundsWidth,560);
 assert.equal(book[0].slots.screen,undefined);
 await run(voxel);
 assert.equal(book.length,1);assert.equal(book[0].slots.camera.sceneItemId,camera);
 assert.equal(book[0].slots.screen.sourceUuid,'window');
 assert.ok(calls.some(c=>c.method==='SetSceneItemIndex'&&c.sceneItemIndex===0));
});
