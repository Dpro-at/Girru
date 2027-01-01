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
 const id=n=>r.sources.find(s=>s.name===n).id,pick={screens:[id('Second')],camera:id('Test camera'),mic:id('AirPods')};
 const apply={action:'apply',id:randomUUID(),revision:1};
 await assert.rejects(c.run({...apply,camera:pick.mic}),/source_missing/);
 const done=await c.run({...apply,...pick});assert.deepEqual(done.selected,{...pick,shown:pick.screens});assert.equal(done.muted,true);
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
 const id=n=>r.sources.find(s=>s.name===n).id;await c.run({action:'apply',id:randomUUID(),revision:1,screens:[id('HDMI-1')]});
 assert.deepEqual(peer.given.map(g=>[g.inputKind,g.inputSettings]),[['xshm_input_v2',{screen:0}]],'a screen without sound is fine unmuted');c.close();
});
test('the page gate lets the device list through',async()=>{
 const {allowedGenVR,genvrResponse}=await import('../../core-ui/src/genvr-contract.js').then(m=>m.default??m);const route='/api/genvr/obs';
 assert.equal(allowedGenVR('POST',route,{action:'status',choosing:true}),true);assert.equal(allowedGenVR('POST',route,{action:'status',choosing:1}),false);assert.equal(allowedGenVR('POST',route,{action:'other',id:randomUUID(),on:true}),true);assert.equal(allowedGenVR('POST',route,{action:'other',id:'x',on:true}),false);
 const id=randomUUID(),out=genvrResponse(route,200,{state:'connected',looking:true,sources:[{id,name:'A',slot:'screen',type:'display',x:1},{id,name:'B',slot:'screen',type:'other'}]});
 assert.equal(out.looking,true);assert.deepEqual(out.sources,[{id,name:'A',slot:'screen',type:'display'},{id,name:'B',slot:'screen'}]);
});

test('several screens: all are ready, one shows, two share the place, and one that is unplugged comes back as itself',async()=>{
 const peer=new Fresh();peer.kinds=[...peer.kinds,'sck_audio_capture'];peer.screens.push({name:'Second',uuid:'d-2'});const {c,book}=make(peer);await c.run({action:'connect'});const r=await look(c);
 const id=n=>r.sources.find(s=>s.name===n).id,[one,two,game]=['32G2WG8','Second','[Game] Level 1'].map(id),work=randomUUID();
 const seen=[],call=peer.call.bind(peer);let last=0;const on=new Map(),at=new Map();
 peer.call=async(m,d={})=>{const a=await call(m,d);if(m==='CreateSceneItem')last=a.sceneItemId;if(m==='SetSceneItemEnabled'){on.set(d.sceneItemId,d.sceneItemEnabled);seen.push(d.sceneItemEnabled)}if(m==='SetSceneItemTransform')at.set(d.sceneItemId,d.sceneItemTransform);return a};
 const done=await c.run({action:'apply',id:work,revision:1,screens:[one,two,game]});assert.deepEqual(done.selected,{screens:[one,two,game],shown:[one]});assert.equal(done.sound,false,'computer sound starts off');assert.ok(last);
 const live=book().find(e=>e.kind==='Live').screens,state=()=>live.map(p=>on.get(p.sceneItemId)===true);assert.deepEqual(state(),[true,false,false]);
 seen.length=0;assert.deepEqual((await c.run({action:'show',screens:[two]})).selected.shown,[two]);assert.deepEqual(state(),[false,true,false]);assert.equal(seen[0],true,'the new one is up before the old one goes');
 await c.run({action:'agent_show',id:work,screens:[one,game]});assert.deepEqual(state(),[true,false,true]);assert.deepEqual(c.now().screens,[{name:'32G2WG8',shown:true},{name:'Second',shown:false},{name:'window 3',shown:true}],'no window title for the chat');
 const [a,b]=[at.get(live[0].sceneItemId),at.get(live[2].sceneItemId)];assert.ok(b.positionY>=a.positionY+a.boundsHeight||b.positionX>=a.positionX+a.boundsWidth);assert.equal(a.boundsType,'OBS_BOUNDS_SCALE_INNER');
 await assert.rejects(c.run({action:'show',screens:[randomUUID()]}),/source_missing/);await assert.rejects(c.run({action:'agent_show',id:randomUUID(),screens:[one]}),/version_changed/);
 assert.equal((await c.run({action:'operator',button:'sound_on'})).sound,true);
 const again=await c.run({action:'apply',id:work,revision:2,screens:[one,game]});assert.deepEqual(again.selected.shown,[one,game],'what is shown stays through a new look');assert.equal(again.sound,true);
 peer.screens.shift();await c.run({action:'status',choosing:true});await wait(2600);await c.run({action:'status',choosing:true});await wait(20);
 assert.equal((await c.run({action:'status'})).sources.find(s=>s.id===one).gone,true);
 peer.screens.unshift({name:'32G2WG8',uuid:'d-1'});await wait(2550);await c.run({action:'status',choosing:true});await wait(20);
 assert.equal((await c.run({action:'status'})).sources.find(s=>s.id===one).gone,undefined);c.close();
});
test('sound that OBS already mixes everywhere is switched, not doubled',async()=>{
 const peer=new Fresh();peer.kinds=[...peer.kinds,'wasapi_output_capture'];const desk=randomUUID(),call=peer.call.bind(peer);
 peer.call=async(m,d)=>m==='GetSpecialInputs'?{desktop1:'Desktop Audio'}:m==='GetInputList'?{inputs:[{inputUuid:desk,inputName:'Desktop Audio',inputKind:'wasapi_output_capture'}]}:call(m,d);
 const {c}=make(peer);await c.run({action:'connect'});const r=await c.run({action:'apply',id:randomUUID(),revision:1});assert.equal(r.sound,true);assert.ok(!peer.given.length);
 assert.equal((await c.run({action:'operator',button:'sound_off'})).sound,false);assert.equal(peer.muted.get(desk),true); await c.run({action:'operator',button:'sound_on'});const order=[];const c2=peer.call.bind(peer);peer.call=async(m,d)=>{if(/^Set(InputMute|CurrentProgramScene)$/.test(m))order.push(m);return c2(m,d)};
 await c.run({action:'scene',scene:'Live'});order.length=0;assert.equal((await c.run({action:'operator',button:'cover'})).sound,false);assert.equal(peer.muted.get(desk),true);assert.deepEqual(order,['SetInputMute','SetCurrentProgramScene'],'silent before covered');
 await assert.rejects(c.run({action:'operator',button:'sound_on'}),/choose_scene/);assert.equal((await c.run({action:'scene',scene:'Live'})).sound,true);assert.equal(peer.muted.get(desk),false);
 peer.close();peer.muted.set(desk,true);assert.equal((await c.run({action:'connect'})).sound,false,'read again after a lost link');peer.muted.set(desk,false);peer.close();assert.equal((await c.run({action:'connect'})).sound,true);
 c.close();
});
const onAir=(outputActive,outputState)=>['status','StreamStateChanged',{outputActive,outputState:'OBS_WEBSOCKET_OUTPUT_'+outputState}];
test('a stream that does not start is said so and stopped, never shown as on air',async()=>{
 const peer=new Fresh(),{c}=make(peer);c.patience=20;await c.run({action:'connect'});await c.run({action:'apply',id:randomUUID(),revision:1});await c.run({action:'scene',scene:'Live'});
 const start=async()=>c.run({action:'execute',intent:'start',confirmation:(await c.run({action:'confirm',intent:'start'})).confirmation});
 await assert.rejects(start(),/stream_not_started/);assert.ok(peer.requests.includes('StopStream'));assert.equal(c.now().onAir,false);
 const stops=()=>peer.requests.filter(m=>m==='StopStream').length,n=stops();peer.emit(...onAir(true,'STARTED'));assert.equal(stops(),n+1,'a late one is ended');peer.emit(...onAir(false,'STOPPED'));
 const plain=peer.call.bind(peer);peer.call=async(m,d)=>{if(m==='GetStreamStatus')throw Error('lost');return plain(m,d)};await assert.rejects(start(),/stream_unsure/);peer.call=plain;
 peer.live=true;const on=await start();assert.equal(on.onAir,true);assert.ok(Number.isInteger(on.since));c.close();
});
test('a stream the owner starts in OBS is never stopped by a failed start of Girru',async()=>{
 const peer=new Fresh(),{c}=make(peer);c.patience=20;await c.run({action:'connect'});await c.run({action:'apply',id:randomUUID(),revision:1});await c.run({action:'scene',scene:'Live'});
 const start=async()=>c.run({action:'execute',intent:'start',confirmation:(await c.run({action:'confirm',intent:'start'})).confirmation});
 const stops=()=>peer.requests.filter(m=>m==='StopStream').length;
 // After the failure, with and without OBS saying that the first one ended.
 for(const said of [true,false]){
  await assert.rejects(start(),/stream_not_started/);const n=stops();if(said)peer.emit(...onAir(false,'STOPPED'));
  peer.emit(...onAir(false,'STARTING'));peer.emit(...onAir(true,'STARTED'));assert.equal(stops(),n);assert.equal(c.now().onAir,true);peer.emit(...onAir(false,'STOPPED'));
 }
 // He presses Start in OBS while Girru still waits for its own, or was first: nothing is stopped either.
 let n=stops();c.patience=400;const wait1=start();setTimeout(()=>peer.emit(...onAir(false,'STARTING')),100);await assert.rejects(wait1,/stream_unsure/);assert.equal(stops(),n);peer.emit(...onAir(false,'STOPPED'));
 c.patience=20;peer.quiet=true;await assert.rejects(start(),/stream_unsure/);assert.equal(stops(),n);peer.emit(...onAir(true,'STARTED'));assert.equal(stops(),n);c.close();
});
test('the cover works while anything else runs and nothing older brings the picture or a sound back',async()=>{
 const peer=new Fresh(),[desk,mic]=[randomUUID(),randomUUID()],plain=peer.call.bind(peer);let hold;
 peer.call=async(m,d={})=>{
  if(hold&&hold.when(m,d)){const h=hold;hold=undefined;h.reached();await h.go}
  return m==='GetSpecialInputs'?{desktop1:'Desktop Audio',mic1:'Mic/Aux'}:m==='GetInputList'?{inputs:[[desk,'Desktop Audio'],[mic,'Mic/Aux']].map(([inputUuid,inputName])=>({inputUuid,inputName,inputKind:'wasapi_input_capture'}))}:plain(m,d);
 };
 const stopAt=when=>{let reached,release;const at=new Promise(r=>{reached=r}),go=new Promise(r=>{release=r});hold={when,reached,go};return {at,release}};
 const {c,book}=make(peer),id=randomUUID(),cover={action:'operator',button:'cover'};await c.run({action:'connect'});
 await assert.rejects(c.run(cover),/apply_first/);await c.run({action:'apply',id,revision:1});await c.run({action:'scene',scene:'Live'});peer.emit(...onAir(true,'STARTED'));
 const silent=()=>assert.deepEqual([peer.muted.get(desk),peer.muted.get(mic)],[true,true]),program=()=>book().find(e=>e.sceneUuid===peer.current)?.kind;
 // A new look: while the scenes are made, while its picture warms up, right before the switch and during the fade.
 let warm=false;const steps=[[m=>m==='CreateScene',true],[m=>m==='GetSourceActive',true],[m=>{if(m==='GetSourceScreenshot')warm=true;return warm&&m==='GetSceneList'},true],[m=>m==='RemoveSceneItem',false]];
 let revision=1;
 for(const [when,refused] of steps){
  warm=false;const h=stopAt(when),change=c.run({action:'update',id,revision:++revision}).then(()=>'',e=>e.message);await h.at;
  await assert.rejects(c.run({action:'show',screens:[randomUUID()]}),/busy/);
  const r=await c.run(cover);assert.equal(r.scene,'Privacy');assert.equal(r.onAir,true);silent();
  h.release();const said=await change;assert.ok(!refused||!said||/obs_renew_failed/.test(said),said);
  assert.equal(program(),'Privacy','step '+revision);assert.equal(c.now().scene,'Privacy');silent();
  await c.run({action:'scene',scene:'Live'});assert.equal(program(),'Live');assert.deepEqual([peer.muted.get(desk),peer.muted.get(mic)],[false,false],'the sounds come back only with his uncovering');
 }
 // A scene the agent asked for just before.
 let h=stopAt(m=>m==='GetSceneList');const agent=c.run({action:'agent_scene',id,scene:'Guest'});await h.at;await c.run(cover);h.release();await assert.rejects(agent,/choose_scene/);assert.equal(program(),'Privacy');
 // Covered again while uncovering opens the sounds one by one.
 h=stopAt((m,d)=>m==='SetInputMute'&&d.inputMuted===false);const back=c.run({action:'scene',scene:'Live'});await h.at;await c.run(cover);h.release();await back;await c.run(cover);
 assert.equal(program(),'Privacy');silent();await c.run({action:'scene',scene:'Live'});assert.deepEqual([peer.muted.get(desk),peer.muted.get(mic)],[false,false]);
 // While a start waits for the platform.
 peer.emit(...onAir(false,'STOPPED'));c.patience=300;const start=c.run({action:'execute',intent:'start',confirmation:(await c.run({action:'confirm',intent:'start'})).confirmation}).catch(e=>e.message);
 await wait(20);assert.equal((await c.run(cover)).scene,'Privacy');assert.match(await start,/stream_not_started/);c.close();
});
test('a Girru scene deleted by hand in OBS blocks neither the next change nor the removal',async()=>{
 const peer=new Fresh(),plain=peer.call.bind(peer);
 // OBS refuses to remove, or to add to, a scene that is not there.
 peer.call=async(m,d={})=>{if((m==='RemoveScene'||m==='CreateInput')&&!peer.scenes.some(s=>s.sceneUuid===d.sceneUuid))throw Error('obs-request-failed');return plain(m,d)};
 const {c,book}=make(peer),id=randomUUID(),drop=kind=>{const e=book().find(e=>e.kind===kind);assert.ok(e,kind);peer.scenes=peer.scenes.filter(s=>s.sceneUuid!==e.sceneUuid)};
 peer.scenes.push({sceneUuid:'his-own'});await c.run({action:'connect'});const r=await look(c),mic=r.sources.find(s=>s.name==='AirPods').id,screen=r.sources.find(s=>s.name==='32G2WG8').id;
 await c.run({action:'apply',id,revision:1,mic});drop('Devices');await c.run({action:'apply',id,revision:2,mic,screens:[screen]});assert.equal(book().filter(e=>e.kind==='Devices').length,1);
 drop('Guest');drop('Devices');const {confirmation}=await c.run({action:'confirm',intent:'remove'});assert.equal((await c.run({action:'execute',intent:'remove',confirmation})).applied,'');
 assert.deepEqual(book(),[]);assert.deepEqual(peer.scenes,[{sceneUuid:'his-own'}]);c.close();
});
test('microphones OBS mixes into every scene are named, muted with Mute, silent under the cover and never opened by it',async()=>{
 const peer=new Fresh(),[desk,own,second]=[randomUUID(),randomUUID(),randomUUID()],call=peer.call.bind(peer);let refuse='';
 peer.call=async(m,d)=>{if(m==='SetInputMute'&&d.inputUuid===refuse)throw Error('no');return m==='GetSpecialInputs'?{desktop1:'Desktop Audio',desktop2:null,mic1:'Mic/Aux',mic2:'Desk mic'}:m==='GetInputList'?{inputs:[[desk,'Desktop Audio'],[own,'Mic/Aux'],[second,'Desk mic']].map(([inputUuid,inputName])=>({inputUuid,inputName,inputKind:'wasapi_input_capture'}))}:call(m,d)};
 const {c,book}=make(peer);await c.run({action:'connect'});let r=await c.run({action:'apply',id:randomUUID(),revision:1,mic:own});await c.run({action:'scene',scene:'Live'});
 assert.deepEqual(r.others,[{id:second,name:'Desk mic',mic:true,on:true}],'the chosen one and the computer sound have their own switch');assert.equal(c.now().others,1);assert.ok(!JSON.stringify(c.now()).includes('Desk mic'));
 r=await c.run({action:'operator',button:'cover'});assert.deepEqual([desk,own,second].map(u=>peer.muted.get(u)),[true,true,true]);assert.equal(r.muted,true);
 await assert.rejects(c.run({action:'operator',button:'unmute'}),/choose_scene/);await assert.rejects(c.run({action:'other',id:second,on:true}),/choose_scene/);
 r=await c.run({action:'scene',scene:'Live'});assert.deepEqual([desk,own,second].map(u=>peer.muted.get(u)),[false,false,false]);
 await c.run({action:'operator',button:'cover'});await c.run({action:'operator',button:'mute'});r=await c.run({action:'scene',scene:'Live'});assert.deepEqual([desk,own,second].map(u=>peer.muted.get(u)),[false,true,true],'muted behind the cover stays muted');
 r=await c.run({action:'other',id:second,on:true});assert.equal(r.others[0].on,true);
 const work=c.now().applied.split('@')[0],guest=book().find(e=>e.kind==='Guest').sceneUuid;await c.run({action:'operator',button:'cover'});peer.current=guest;peer.emit('status','CurrentProgramSceneChanged',{sceneUuid:guest});
 await c.run({action:'agent_scene',id:work,scene:'Live'});await c.run({action:'scene',scene:'Live'});assert.deepEqual([desk,second].map(u=>peer.muted.get(u)),[true,true],'uncovered in OBS itself: nothing is opened later');
 await c.run({action:'operator',button:'sound_on'});await c.run({action:'other',id:second,on:true});await c.run({action:'operator',button:'cover'});peer.close();peer.current=guest;await c.run({action:'connect'});await c.run({action:'scene',scene:'Live'});assert.equal(peer.muted.get(second),true,'nor after a lost link');await c.run({action:'other',id:second,on:true});assert.equal((await c.run({action:'operator',button:'mute'})).others[0].on,false);await assert.rejects(c.run({action:'other',id:desk,on:true}),/source_missing/);
 peer.muted.set(second,false);r=await c.run({action:'confirm',intent:'record'});assert.equal(r.others[0].on,true,'read again for the check');
 r=await c.run({action:'execute',intent:'record',confirmation:r.confirmation});assert.equal(r.recording,true);await assert.rejects(c.run({action:'confirm',intent:'record'}),/output_active/);
 refuse=second;await assert.rejects(c.run({action:'operator',button:'cover'}),/sound_not_covered/);assert.equal(c.now().scene,'Privacy','the picture is covered all the same');c.close();
});
test('controlling OBS is marked as a preview outside the Mac',async()=>{
 for(const platform of ['win32','linux','darwin']){const c=new LiveControl({peer:new Fresh(),platform,read:()=>'x',save(){}});assert.equal((await c.run({action:'status'})).preview,platform==='darwin'?undefined:true);c.close()}
});

test('a look changed after it went into OBS is said, and one press shows it with the same screens and sounds, also on air',async()=>{
 const peer=new Fresh();peer.lists.device=[{itemName:'Test camera',itemValue:'cam'}];const {c}=make(peer),id=randomUUID();
 let saved={revision:1,kit:'podcast',design:{mode:'wide',scene:'Live',ink:''}};
 c.host.latest=async()=>saved.revision;c.host.work=async(_i,r)=>{if(r!==saved.revision)throw Error('version_changed');return structuredClone(saved)};
 await c.run({action:'connect'});const r=await look(c),of=n=>r.sources.find(s=>s.name===n).id;
 const first=await c.run({action:'apply',id,revision:1,screens:[of('32G2WG8')],camera:of('Test camera'),mic:of('AirPods')});assert.equal(first.newer,undefined);
 await c.run({action:'scene',scene:'Live'});await c.run({action:'operator',button:'unmute'});
 // Only another scene in the editor: nothing viewers would miss.
 saved={...saved,revision:2,design:{...saved.design,scene:'Guest'}};assert.equal((await c.run({action:'status'})).newer,undefined);
 saved={...saved,revision:3,design:{...saved.design,ink:'#ffffff'}};assert.equal((await c.run({action:'status'})).newer,3);
 await assert.rejects(c.run({action:'update',id:randomUUID(),revision:3}),/version_changed/);await assert.rejects(c.run({action:'update',id,revision:2}),/version_changed/);
 peer.emit('status','StreamStateChanged',{outputActive:true});const given=peer.given.map(g=>g.inputUuid),old=peer.current;
 const next=await c.run({action:'update',id,revision:3});
 assert.deepEqual([next.newer,next.onAir,next.muted,next.scene,next.applied],[undefined,true,false,'Live',id+'@3']);
 assert.deepEqual(next.selected,first.selected);assert.deepEqual(peer.given.map(g=>g.inputUuid),given,'no device is opened again');assert.notEqual(peer.current,old);
 saved={...saved,revision:4,kit:'pixel'};assert.equal((await c.run({action:'status'})).newer,4,'another look with the same design');
 // Changed while covered: the cover stays.
 await c.run({action:'operator',button:'cover'});saved={...saved,revision:5,design:{...saved.design,ink:'#000000'}};
 assert.equal((await c.run({action:'update',id,revision:5})).scene,'Privacy');
 peer.emit('status','CurrentProgramSceneChanged',{sceneUuid:peer.current});assert.equal(c.now().scene,'Privacy');
 // A look that does not load leaves the old one on air and still says so.
 saved={...saved,revision:6,design:{...saved.design,ink:'#111111'}};c.host.pages=async()=>{throw Error('runtime_missing')};
 await assert.rejects(c.run({action:'update',id,revision:6}),/runtime_missing/);assert.equal((await c.run({action:'status'})).newer,6);c.close();
});
