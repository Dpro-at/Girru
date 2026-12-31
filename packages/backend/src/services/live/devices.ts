/**
 * LIVE-GIRRU-01: the computer's real screens, windows, cameras and microphones, so nobody has to build
 * sources in OBS first. OBS only tells what a device list holds through an input of that kind, so three
 * empty, disabled inputs live in an own "Probe" scene while the owner is choosing and go away after it.
 * They have no device set: no camera light, no open microphone, no recorded screen.
 */
import {randomUUID} from 'node:crypto';
import type {Obs} from './obs.js';
import {displays,type Display} from './displays.js';
import type {SceneBook} from './scene-plan.js';

type Peer=Pick<Obs,'call'>;
export type Slot='screen'|'camera'|'mic';
export type Device={id:string;name:string;slot:Slot;type:'display'|'window'|'system'|'camera'|'mic';/** Chosen, but not connected now. */gone?:true};
type Known=Device&{kind:string;settings:Record<string,unknown>};
type Source={slot:Slot;type:Device['type'];kind:string;/** Empty: OBS must not be asked, Girru reads it from the system. */list:string;/** Screens counted from 0; elsewhere 0 means nothing. */zero?:true;empty:Record<string,unknown>;settings:(value:string|number)=>Record<string,unknown>};
/** The camera's and the screen's own sound stay out: the microphone is chosen by itself. */
const sources:Source[]=[
 {slot:'screen',type:'display',kind:'screen_capture',list:'',empty:{type:1,window:0},settings:v=>({type:0,display_uuid:v})},
 {slot:'screen',type:'window',kind:'screen_capture',list:'window',empty:{type:1,window:0},settings:v=>({type:1,window:v})},
 {slot:'camera',type:'camera',kind:'macos-avcapture',list:'device',empty:{device:'',enable_audio:false},settings:v=>({device:v,enable_audio:false})},
 {slot:'mic',type:'mic',kind:'coreaudio_input_capture',list:'device_id',empty:{device_id:'girru-none'},settings:v=>({device_id:v})},
 // Windows
 {slot:'screen',type:'display',kind:'monitor_capture',list:'monitor_id',empty:{monitor_id:'girru-none'},settings:v=>({monitor_id:v})},
 {slot:'screen',type:'window',kind:'window_capture',list:'window',empty:{window:''},settings:v=>({window:v})},
 {slot:'camera',type:'camera',kind:'dshow_input',list:'video_device_id',empty:{},settings:v=>({video_device_id:v})},
 {slot:'mic',type:'mic',kind:'wasapi_input_capture',list:'device_id',empty:{device_id:'girru-none'},settings:v=>({device_id:v})},
 // Linux: X11 has lists; on Wayland only the desktop's own picker may choose, and it opens with the source.
 {slot:'screen',type:'display',kind:'xshm_input',list:'screen',zero:true,empty:{screen:-1},settings:v=>({screen:v})},
 {slot:'screen',type:'window',kind:'xcomposite_input',list:'capture_window',empty:{capture_window:''},settings:v=>({capture_window:v})},
 {slot:'screen',type:'system',kind:'pipewire-screen-capture-source',list:'',empty:{},settings:()=>({})},
 {slot:'camera',type:'camera',kind:'v4l2_input',list:'device_id',empty:{device_id:''},settings:v=>({device_id:v})},
 {slot:'mic',type:'mic',kind:'pulse_input_capture',list:'device_id',empty:{device_id:'girru-none'},settings:v=>({device_id:v})},
];
/** The computer's own sound, one source for all screens. */
const sounds=['sck_audio_capture','wasapi_output_capture','pulse_output_capture'];
/** macOS keeps an old window list beside the screen one: only the first kind of a place is asked. */
function offered(kinds:string[]){
 const of=(name:string)=>kinds.find(k=>k===name||k.startsWith(name+'_v')&&/^\d+$/.test(k.slice(name.length+2)));
 const mac=!!of('screen_capture');
 return sources.flatMap(s=>{const kind=of(s.kind);return kind&&!(mac&&s.kind==='window_capture')?[{...s,kind}]:[]});
}
export const PROBE='Probe',DEVICES='Devices';
const SOUND='sound';

export class Devices {
 private known=new Map<string,Known>();
 private probes=new Map<string,string>();
 private probe='';
 private home='';
 private made=new Map<string,string>();
 private work?:Promise<void>;
 private timer?:ReturnType<typeof setTimeout>;
 private last=0;
 /** The link broke while reading: OBS is not asked again until Girru starts anew. */
 private tripped=false;
 /** False until the first answer, so the page says "looking" instead of "nothing found". */
 ready=false;
 constructor(private peer:Peer,private book:()=>SceneBook,private keep:(book:SceneBook)=>Promise<void>,private screens:()=>Promise<Display[]>=displays){}
 list():Device[]{return [...this.known.values()].map(({id,name,slot,type,gone})=>({id,name,slot,type,...(gone?{gone}:{})}))}
 has(id:string,slot:Slot){return this.known.get(id)?.slot===slot}
 /** The device behind an input Girru made, so the choice still shows after it was put into OBS. */
 chosen(inputUuid:string){return [...this.made].find(([,uuid])=>uuid===inputUuid)?.[0]}
 forget(){if(this.work)this.tripped=true;clearTimeout(this.timer);this.known.clear();this.probes.clear();this.made.clear();this.probe='';this.home='';this.ready=false;this.last=0}
 /** Asked again and again while the owner chooses; never waits, so no click is held up. */
 look(){
  clearTimeout(this.timer);
  this.timer=setTimeout(()=>void this.done(),15000);this.timer.unref?.();
  if(this.tripped){this.ready=true;return}
  if(this.work||Date.now()-this.last<2500)return;
  this.work=this.read().catch(()=>{}).finally(()=>{this.ready=true;this.last=Date.now();this.work=undefined});
 }
 /** Before a change in OBS: no reading or cleaning in between. */
 async settled(){clearTimeout(this.timer);await this.work}
 /** The own empty inputs leave OBS as soon as nobody chooses any more. */
 async done(){
  clearTimeout(this.timer);await this.work;
  const book=this.book(),left=book.filter(e=>e.kind===PROBE);
  this.probe='';this.probes.clear();this.last=0;
  for(const entry of left)try{
   await this.peer.call('RemoveScene',{sceneUuid:entry.sceneUuid});
   book.splice(book.indexOf(entry),1);
  }catch{/* kept in the book, tried again at the next connect */}
  if(left.length)await this.keep(book).catch(()=>{});
 }
 private async scene(kind:string){
  const {sceneUuid}=await this.peer.call('CreateScene',{sceneName:`Girru · ${kind} · ${randomUUID().slice(0,8)}`});
  if(!sceneUuid)throw Error('missing UUID');
  this.book().push({kind,sceneUuid,slots:{}});
  await this.keep(this.book());
  return sceneUuid as string;
 }
 private async read(){
  const kinds=offered((await this.peer.call('GetInputKindList')).inputKinds??[]);
  if(!this.probe)this.probe=await this.scene(PROBE);
  const next=new Map<string,Known>();
  const add=(s:(typeof kinds)[number],name:string,value:string|number)=>{
   const settings=s.settings(value);
   const id=[...this.known.values()].find(d=>d.kind===s.kind&&d.type===s.type&&JSON.stringify(d.settings)===JSON.stringify(settings))?.id??randomUUID();
   next.set(id,{id,name,slot:s.slot,type:s.type,kind:s.kind,settings});
  };
  for(const s of kinds){
   if(this.tripped)return;
   try{
    if(s.type==='system'){add(s,'System',0);continue}
    if(!s.list){for(const d of await this.screens())add(s,d.name,d.uuid);continue}
    let input=this.probes.get(s.kind);
    if(!input){
     input=(await this.peer.call('CreateInput',{sceneUuid:this.probe,inputName:`Girru · ${s.kind} · ${randomUUID().slice(0,8)}`,inputKind:s.kind,inputSettings:s.empty,sceneItemEnabled:false})).inputUuid as string;
     if(!input)continue;
     this.probes.set(s.kind,input);
    }
    const {propertyItems=[]}=await this.peer.call('GetInputPropertiesListPropertyItems',{inputUuid:input,propertyName:s.list});
    let count=0;
    for(const item of propertyItems){
     const value=item?.itemValue,name=String(item?.itemName??'').trim().slice(0,120);
     if(!name||item.itemEnabled===false||!(typeof value==='string'&&value&&value!=='DUMMY'||typeof value==='number'&&(value>0||s.zero&&value===0))||++count>60)continue;
     add(s,name,value);
    }
   }catch{this.probes.delete(s.kind)}
  }
  if(this.tripped)return;
  // A chosen device that is unplugged stays in the list as gone and keeps its id, so it is itself again when it comes back.
  for(const id of this.made.keys()){const d=this.known.get(id);if(d&&!next.has(id))next.set(id,{...d,gone:true})}
  this.known=next;
 }
 /** Girru's own source for a chosen device. It enters muted; an unchanged choice keeps its source. */
 async make(id:string):Promise<string>{
  const device=this.known.get(id);if(!device)throw Error('source_missing');
  const existing=this.made.get(id);if(existing)return existing;
  // An earlier run's scene is not reused: tidy() removes it with its old sources after the change.
  const home=this.home||=await this.scene(DEVICES);
  const {inputUuid}=await this.peer.call('CreateInput',{sceneUuid:home,inputName:`Girru · ${device.name.slice(0,60)} · ${randomUUID().slice(0,8)}`,inputKind:device.kind,inputSettings:device.settings,sceneItemEnabled:true});
  if(!inputUuid)throw Error('source_missing');
  this.made.set(id,inputUuid);
  // A camera, and a screen outside the Mac, has no sound here and OBS refuses the mute; the rest must be closed.
  try{await this.peer.call('SetInputMute',{inputUuid,inputMuted:true})}catch{
   if(device.slot==='mic'||device.kind==='screen_capture'){await this.drop(id);throw Error('source_missing')}
  }
  return inputUuid;
 }
 /** One muted source for the computer's sound. Empty when this OBS has no such kind. */
 async sound():Promise<string>{
  const existing=this.made.get(SOUND);if(existing)return existing;
  const kinds:string[]=(await this.peer.call('GetInputKindList')).inputKinds??[];
  const inputKind=kinds.find(k=>sounds.some(s=>k===s||k.startsWith(s+'_v')));
  if(!inputKind)return '';
  const home=this.home||=await this.scene(DEVICES);
  const {inputUuid}=await this.peer.call('CreateInput',{sceneUuid:home,inputName:`Girru · Sound · ${randomUUID().slice(0,8)}`,inputKind,inputSettings:{},sceneItemEnabled:true});
  if(!inputUuid)return '';
  this.made.set(SOUND,inputUuid);
  try{await this.peer.call('SetInputMute',{inputUuid,inputMuted:true})}catch{await this.drop(SOUND);return ''}
  return inputUuid;
 }
 private async drop(id:string){
  const inputUuid=this.made.get(id);if(!inputUuid)return;
  this.made.delete(id);await this.peer.call('RemoveInput',{inputUuid}).catch(()=>{});
 }
 /** Scenes the owner deleted in OBS leave the book, so they never block a change or the removal. */
 async prune(){
  const {scenes}=await this.peer.call('GetSceneList'),book=this.book();
  const there=(uuid:string)=>scenes.some((s:{sceneUuid:string})=>s.sceneUuid===uuid),gone=book.filter(e=>!there(e.sceneUuid));
  if(this.home&&!there(this.home))this.home='';
  if(!gone.length)return;
  for(const entry of gone)book.splice(book.indexOf(entry),1);
  await this.keep(book);
 }
 /** After new scenes are in place: device scenes of an earlier run go, with the sources only they held. */
 async tidy(){
  const book=this.book();
  for(const entry of book.filter(e=>e.kind===DEVICES&&e.sceneUuid!==this.home))try{
   await this.peer.call('RemoveScene',{sceneUuid:entry.sceneUuid});book.splice(book.indexOf(entry),1);
  }catch{/* kept in the book for the next change */}
 }
 /** Sources Girru made and that are no longer chosen leave OBS; the owner's own are never touched. */
 async only(inputs:(string|undefined)[]){for(const [id,uuid] of [...this.made])if(!inputs.includes(uuid))await this.drop(id)}
 removed(){this.made.clear();this.home=''}
}
