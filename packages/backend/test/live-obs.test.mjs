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
 if(op===1){if(d.authentication!==sha(sha(pw+salt)+challenge))return ws.close(4009);send(2,{negotiatedRpcVersion:1})}
 if(op===6){assert.equal(d.requestType,'GetSceneList');send(7,{...d,requestStatus:{result:true},responseData:{scenes:['One']}});send(5,{eventType:'CurrentProgramSceneChanged',eventData:{sceneName:'One'}});ws.close()}
 });
 });
 const port=w.address().port;
 await assert.rejects(new Obs().connect(randomUUID(),port),/authentication/);
 empty=true;await assert.rejects(new Obs().connect(pw,port),/password-required/);empty=false;
 const obs=new Obs(),event=once(obs,'status'),lost=once(obs,'lost');
 await obs.connect(pw,port);await assert.rejects(obs.call('GetInputSettings'));
 assert.deepEqual((await obs.call('GetSceneList')).scenes,['One']);assert.equal((await event)[1].sceneName,'One');await lost;await assert.rejects(obs.call('GetSceneList'));
});
test('same local overlay URL follows state and converts source positions',async t=>{
 const view={width:1920,height:1080,screen:[378,277,1164,655],camera:[1566,177,290,355],title:'A',privacy:false,art:Buffer.alloc(1)};
 const page=await overlay(()=>view);t.after(page.close);
 assert.match(await (await fetch(page.url)).text(),/canvas/);
 assert.equal((await (await fetch(page.url+'state')).json()).title,'A');
 view.privacy=true;assert.equal((await (await fetch(page.url+'state')).json()).privacy,true);
 assert.equal(transform(view.screen,.5).boundsWidth,582);
 assert.equal((await fetch(new URL('/',page.url))).status,404);
});
