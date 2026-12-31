// The computer's real devices in the OBS window. Pretend OBS only, no socket, no camera, no recording.
import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';import {setTimeout as wait} from 'node:timers/promises';
import {PretendPeer} from './live-peer.mjs';
const {LiveControl}=await import('../src/services/live/control.ts');
const MAC={kinds:['browser_source','screen_capture','window_capture','macos-avcapture','macos-avcapture-fast','coreaudio_input_capture'],
 lists:{window:[{itemName:'[Game] Level 1',itemValue:4211},{itemName:'',itemValue:9}],device:[],device_id:[{itemName:'Default',itemValue:'default'},{itemName:'AirPods',itemValue:'air'}]}};
/** A fresh OBS: nothing made yet; it answers device lists and keeps every input it is given. */
class Fresh extends PretendPeer{
 inputs=[];screens=[{name:'32G2WG8',uuid:'d-1'}];given=[];muted=new Map();removedInputs=[];lists=structuredClone(MAC.lists);kinds=MAC.kinds;fail=false;
 async call(method,d={}){
  if(method==='GetInputKindList')return {inputKinds:this.kinds};
  if(method==='GetInputPropertiesListPropertyItems'){assert.ok(!['display_uuid','application'].includes(d.propertyName),'asking a Mac OBS for this list ends it');const g=this.given.find(x=>x.inputUuid===d.inputUuid);assert.ok(g);if(!this.lists[d.propertyName])throw Error('none');return {propertyItems:this.lists[d.propertyName]}}
  if(method==='RemoveInput'){this.given=this.given.filter(x=>x.inputUuid!==d.inputUuid);this.removedInputs.push(d.inputUuid);return {}}
  if(method==='RemoveScene')this.given=this.given.filter(x=>x.sceneUuid!==d.sceneUuid);
  if(method==='GetInputMute')return {inputMuted:this.muted.get(d.inputUuid)??false};
  if(method==='SetInputMute'&&this.silent?.includes(this.given.find(g=>g.inputUuid===d.inputUuid)?.inputKind))throw Error('no audio');
  if(method==='SetInputMute')this.muted.set(d.inputUuid,d.inputMuted);
  if(method==='CreateSceneItem'){(this.items??=[]).push({...d});if(this.fail)throw Error('no')}
  if(method==='CreateInput'&&d.inputKind!=='browser_source'){const g={...d,inputUuid:randomUUID()};this.given.push(g);return {inputUuid:g.inputUuid}}
  return super.call(method,d);
 }
}
const make=(peer,saved=[])=>{let book=saved;const c=new LiveControl({peer,displays:async()=>peer.screens,read:()=>'x',save(){},book:async()=>structuredClone(book),keep:async b=>{book=structuredClone(b)},work:async()=>({design:{mode:'wide'}}),
 pages:async(_w,s)=>new Map(['Starting','Live','Guest','Break','Ending','Privacy'].map(kind=>[kind,{url:'local',view:{width:1920,height:1080,privacy:kind==='Privacy',...(kind==='Live'&&s.camera?{camera:[0,0,50,50]}:{}),...(kind==='Live'&&s.screen?{screen:[0,0,90,90]}:{})},close(){},async waitForLoad(){}}]))});return {c,book:()=>book}};
const look=async c=>{let r;for(let i=0;i<40;i++){r=await c.run({action:'status',choosing:true});if(!r.looking)return r;await wait(5)}throw Error('still looking')};
const names=(r,slot)=>r.sources.filter(s=>s.slot===slot).map(s=>s.name);

test('a fresh OBS without sources still offers the real devices, and a missing camera is a plain empty list',async()=>{
 const peer=new Fresh(),{c,book}=make(peer);
 assert.deepEqual((await c.run({action:'connect'})).sources,[]);
 assert.equal((await c.run({action:'status'})).looking,true);assert.equal(peer.given.length,0,'plain status makes nothing in OBS');
 const r=await look(c);
 assert.deepEqual(names(r,'screen'),['32G2WG8','[Game] Level 1']);assert.deepEqual(names(r,'camera'),[]);assert.deepEqual(names(r,'mic'),['Default','AirPods']);
 assert.deepEqual(c.now().devices,{screens:['32G2WG8'],cameras:[],microphones:['Default','AirPods']},'no window titles for the chat');
 // Empty probes only: disabled, nothing captured, no camera or microphone opened.
 assert.equal(peer.given.length,3);for(const g of peer.given){assert.equal(g.sceneItemEnabled,false);assert.ok(!Object.values(g.inputSettings).some(v=>['d-1','air','default',4211].includes(v)))}
 assert.equal(book().filter(e=>e.kind==='Probe').length,1);
 c.close();
});

test('Girru makes its own muted sources for the choice, keeps them on the next change and removes only its own',async()=>{
 const peer=new Fresh();peer.lists.device=[{itemName:'Test camera',itemValue:'cam'}];peer.screens.push({name:'Second',uuid:'d-2'});
 const {c,book}=make(peer);await c.run({action:'connect'});const r=await look(c);
 assert.deepEqual(names(r,'screen').slice(0,2),['32G2WG8','Second']);
 const id=n=>r.sources.find(s=>s.name===n).id,pick={screen:id('Second'),camera:id('Test camera'),mic:id('AirPods')};
 const apply={action:'apply',id:randomUUID(),revision:1};
 await assert.rejects(c.run({...apply,camera:pick.mic}),/source_missing/);
 const done=await c.run({...apply,...pick});assert.deepEqual(done.selected,pick);assert.equal(done.muted,true);
 assert.equal(peer.given.length,3,'the probes are gone');assert.ok(!book().some(e=>e.kind==='Probe'));
 const of=k=>peer.given.find(g=>g.inputKind===k);
 assert.deepEqual(of('screen_capture').inputSettings,{type:0,display_uuid:'d-2'});assert.deepEqual(of('macos-avcapture').inputSettings,{device:'cam',enable_audio:false});assert.deepEqual(of('coreaudio_input_capture').inputSettings,{device_id:'air'});
 for(const g of peer.given)assert.equal(peer.muted.get(g.inputUuid),true);
 // The microphone is in every scene but the cover.
 assert.equal(peer.items.filter(i=>i.sourceUuid===of('coreaudio_input_capture').inputUuid).length,5);
 const cam=of('macos-avcapture').inputUuid,mic=of('coreaudio_input_capture').inputUuid;
 await c.run({action:'operator',button:'unmute'});
 const again=await c.run({...apply,revision:2,camera:pick.camera,mic:pick.mic});
 assert.equal(of('macos-avcapture').inputUuid,cam);assert.equal(of('coreaudio_input_capture').inputUuid,mic);assert.equal(again.muted,false,'an open microphone stays open');assert.equal(of('screen_capture'),undefined);
 const confirmation=(await c.run({action:'confirm',intent:'remove'})).confirmation;await c.run({action:'execute',intent:'remove',confirmation});
 assert.equal(peer.given.length,0);assert.equal(peer.scenes.length,0);assert.deepEqual(book(),[]);c.close();
});

test('new and unplugged devices follow by themselves, ids stay, and a failed change leaves nothing behind',async()=>{
 const peer=new Fresh(),{c}=make(peer);await c.run({action:'connect'});const one=await look(c),air=one.sources.find(s=>s.name==='AirPods').id;
 peer.lists.device=[{itemName:'iPhone',itemValue:'ip'}];peer.lists.device_id.shift();await wait(2550);
 await c.run({action:'status',choosing:true});await wait(20);const two=await c.run({action:'status'});
 assert.deepEqual(names(two,'camera'),['iPhone']);assert.deepEqual(names(two,'mic'),['AirPods']);assert.equal(two.sources.find(s=>s.name==='AirPods').id,air);
 peer.fail=true;await assert.rejects(c.run({action:'apply',id:randomUUID(),revision:1,mic:air}));
 assert.ok(!peer.given.some(g=>g.inputSettings.device_id==='air'));c.close();
});

test('what an earlier run left is cleaned: probes at connect, old device sources after the next change',async()=>{
 const peer=new Fresh();const probe=randomUUID(),old=randomUUID();peer.scenes.push({sceneUuid:probe},{sceneUuid:old},{sceneUuid:'his-own'});
 peer.given.push({sceneUuid:old,inputKind:'macos-avcapture',inputUuid:'old-camera',inputSettings:{}});peer.inputs=[{inputUuid:'old-camera',inputName:'Girru · Cam · 1',inputKind:'macos-avcapture'}];
 const {c,book}=make(peer,[{kind:'Probe',sceneUuid:probe,slots:{}},{kind:'Devices',sceneUuid:old,slots:{}}]);
 const r=await c.run({action:'connect'});assert.deepEqual(r.sources,[],'an own source is not offered as his');assert.ok(!peer.scenes.some(s=>s.sceneUuid===probe));
 const l=await look(c);await c.run({action:'apply',id:randomUUID(),revision:1,mic:l.sources.find(s=>s.name==='AirPods').id});
 assert.ok(!peer.scenes.some(s=>s.sceneUuid===old));assert.ok(peer.scenes.some(s=>s.sceneUuid==='his-own'));assert.equal(book().filter(e=>e.kind==='Devices').length,1);c.close();
});

test('Windows kinds with a version are found too',async()=>{
 const peer=new Fresh();peer.kinds=['monitor_capture','window_capture','dshow_input','wasapi_input_capture_v2'];peer.lists={monitor_id:[{itemName:'Display 1',itemValue:'m'}],window:[{itemName:'[game.exe]: Game',itemValue:'g'}],video_device_id:[{itemName:'Webcam',itemValue:'w'}],device_id:[{itemName:'Mic',itemValue:'x'}]};
 const {c}=make(peer);await c.run({action:'connect'});const r=await look(c);
 assert.deepEqual([names(r,'screen'),names(r,'camera'),names(r,'mic')],[['Display 1','[game.exe]: Game'],['Webcam'],['Mic']]);c.close();
});

test('a link that breaks while reading is not tried again, and screens of one model are numbered',async()=>{
 const peer=new Fresh(),{c}=make(peer);let asked=0;const call=peer.call.bind(peer);
 peer.call=async(m,d)=>{if(m==='GetInputPropertiesListPropertyItems'){asked++;peer.emit('lost');throw Error('gone')}return call(m,d)};
 await c.run({action:'connect'});await c.run({action:'status',choosing:true});await wait(20);const before=asked;assert.ok(before>0);
 await c.run({action:'connect'});const r=await look(c);await wait(20);assert.equal(asked,before);assert.deepEqual(r.sources,[]);c.close();
 const {named}=await import('../src/services/live/displays.ts');const id=n=>`89FE13B4-00CC-410A-B397-3086AF64C26${n}`;
 assert.deepEqual(named([{name:'A',uuid:id(1)},{name:'A',uuid:id(2)},{name:'B',uuid:id(3)},{name:'x',uuid:'no'}]).map(d=>d.name),['A (1)','A (2)','B']);
});

test('Linux on X11 lists screens from 0, windows, cameras and microphones; Wayland offers its own picker',async()=>{
 const peer=new Fresh();peer.kinds=['xshm_input_v2','xcomposite_input','pipewire-screen-capture-source','v4l2_input','pulse_input_capture'];peer.silent=['xshm_input_v2','v4l2_input'];
 peer.lists={screen:[{itemName:'[Select]',itemValue:-1},{itemName:'HDMI-1',itemValue:0},{itemName:'DP-1',itemValue:1}],capture_window:[{itemName:'Game',itemValue:'7\r\nGame\r\ng'}],device_id:[{itemName:'Dev',itemValue:'d'}]};
 const {c}=make(peer);await c.run({action:'connect'});const r=await look(c);
 assert.deepEqual(names(r,'screen'),['HDMI-1','DP-1','Game','System']);assert.deepEqual(names(r,'camera'),['Dev']);assert.deepEqual(names(r,'mic'),['Dev']);
 assert.ok(!peer.given.some(g=>g.inputKind.startsWith('pipewire')),'the system picker opens only after his choice');
 const id=n=>r.sources.find(s=>s.name===n).id;await c.run({action:'apply',id:randomUUID(),revision:1,screen:id('HDMI-1')});
 assert.deepEqual(peer.given.map(g=>[g.inputKind,g.inputSettings]),[['xshm_input_v2',{screen:0}]],'a screen without sound is fine unmuted');c.close();
});
test('the page gate lets the device list through',async()=>{
 const {allowedGenVR,genvrResponse}=await import('../../core-ui/src/genvr-contract.js').then(m=>m.default??m);const route='/api/genvr/obs';
 assert.equal(allowedGenVR('POST',route,{action:'status',choosing:true}),true);assert.equal(allowedGenVR('POST',route,{action:'status',choosing:1}),false);
 const id=randomUUID(),out=genvrResponse(route,200,{state:'connected',looking:true,sources:[{id,name:'A',slot:'screen',type:'display',x:1},{id,name:'B',slot:'screen',type:'other'}]});
 assert.equal(out.looking,true);assert.deepEqual(out.sources,[{id,name:'A',slot:'screen',type:'display'},{id,name:'B',slot:'screen'}]);
});
