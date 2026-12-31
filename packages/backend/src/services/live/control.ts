import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {Obs} from './obs.js';
import {applyScenes,type SceneBook} from './scene-plan.js';
import {makePages,scenes,type Page,type Sources,type Work} from './program.js';
const source=z.string().uuid().optional();
export const command=z.discriminatedUnion('action',[
 z.strictObject({action:z.literal('status')}),
 z.strictObject({action:z.literal('connect'),password:z.string().min(1).max(256).optional()}),
 z.strictObject({action:z.literal('apply'),id:z.string().uuid(),revision:z.number().int().positive(),screen:source,camera:source,mic:source}),
 z.strictObject({action:z.literal('agent_scene'),id:z.string().uuid(),scene:z.enum(['Starting','Live','Guest','Break','Ending'])}),
 z.strictObject({action:z.literal('scene'),scene:z.enum(scenes)}),
 z.strictObject({action:z.literal('confirm'),intent:z.enum(['start','end','remove'])}),
 z.strictObject({action:z.literal('execute'),intent:z.enum(['start','end','remove']),confirmation:z.string().uuid()}),
 z.strictObject({action:z.literal('operator'),button:z.enum(['mute','unmute','record','stop_record','cover'])})
]);
export type Command=z.infer<typeof command>;
export type Host={
 peer:Obs;
 read:()=>string;
 save:(password:string)=>void;
 book:()=>Promise<SceneBook>;
 keep:(book:SceneBook)=>Promise<void>;
 work:(id:string,revision:number)=>Promise<Work>;
 pages:typeof makePages;
};
type Input={inputUuid:string;inputName:string;inputKind:string};
export class LiveControl {
 private state='closed';
 private pages=new Map<string,Page>();
 private book:SceneBook=[];
 private inputs:Input[]=[];
 private sources:Sources={};
 private applied='';
 private startedAt=Date.now();
 private recording=false;
 private resetClock(start:number){
  this.startedAt=start;
  for(const page of this.pages.values())page.view.startedAt=start;
 }
 private onAir=false;
 private muted=true;
 private current='';
 private busy=false;
 private remembered=true;
 private confirmation?:{id:string;until:number;intent:string;version:string;scene:string};
 constructor(private host:Host){
  host.peer.on('lost',()=>{if(this.state==='connected')this.state='closed';this.confirmation=undefined;this.inputs=[]});
  host.peer.on('status',(type,d)=>{
   if(type==='StreamStateChanged'){
    if(d.outputActive&&!this.onAir)this.resetClock(Date.now());
    this.onAir=d.outputActive===true;
   }
   if(type==='RecordStateChanged'&&d.outputActive&&!this.recording&&!this.onAir)this.resetClock(Date.now());
   if(type==='RecordStateChanged')this.recording=d.outputActive===true;
   if(type==='CurrentProgramSceneChanged')this.current=this.book.find(e=>e.sceneUuid===d.sceneUuid)?.kind||'';
   if(type==='InputMuteStateChanged'&&this.sources.mic&&d.inputUuid===this.sources.mic)this.muted=d.inputMuted===true;
  });
 }
 close(){this.host.peer.close();for(const p of this.pages.values())p.close()}
 /** What is known now, without touching OBS. */
 now(){return {state:this.state,applied:this.applied,scene:this.current,recording:this.recording,onAir:this.onAir,muted:this.muted}}
 private status(){
  return {state:this.state,applied:this.applied,scene:this.current,recording:this.recording,onAir:this.onAir,muted:this.muted,remembered:this.remembered,
   selected:this.sources,sources:this.inputs.map(i=>({id:i.inputUuid,name:i.inputName.slice(0,120),slot:this.slot(i)}))};
 }
 private slot(i:Input){
  const k=i.inputKind;
  if(/audio_input|input_capture_audio|coreaudio_input|pulse_input|alsa_input/.test(k))return 'mic';
  if(/av_capture|dshow_input|v4l2_input|video_capture|camera/.test(k))return 'camera';
  if(/screen_capture|window_capture|game_capture|xcomposite|pipewire/.test(k))return 'screen';
  return '';
 }
 private async scene(kind:string){
  const sceneUuid=this.book.find(e=>!e.retired&&e.kind===kind)?.sceneUuid;
  if(!sceneUuid||!this.applied)throw Error('apply_first');
  await this.host.peer.call('SetCurrentProgramScene',{sceneUuid});
 }
 async run(c:Command){
  if(c.action==='status')return this.status();
  if(this.busy)throw Error('busy');
  this.busy=true;
  const {peer}=this.host;
  try{
   if(c.action==='connect'){
    if(this.state==='connected')return this.status();
    // A locked Vault never blocks OBS: the owner types the password, and it is only not remembered.
    let password=c.password||'';
    if(!password)try{password=this.host.read()}catch{this.remembered=false}
    if(!password){this.state='needs_password';return this.status()}
    try{await peer.connect(password)}catch(error){
     const cause=(error as Error).message;
     this.state=cause==='authentication'?'wrong_password':cause==='password-required'?'no_password':'server_off';
     return this.status();
    }
    try{
     if(c.password)try{this.host.save(password);this.remembered=true}catch{this.remembered=false}
     if(!this.book.length)this.book=await this.host.book();
     const listing=await peer.call('GetSceneList');
     this.current=this.book.find(e=>e.sceneUuid===listing.currentProgramSceneUuid)?.kind||'';
     if(this.book.some(e=>!listing.scenes.some((s:{sceneUuid:string})=>s.sceneUuid===e.sceneUuid)))this.applied='';
     this.inputs=(await peer.call('GetInputList')).inputs.filter((i:Input)=>i.inputUuid&&this.slot(i));
     const stream=await peer.call('GetStreamStatus'),record=await peer.call('GetRecordStatus');
     this.onAir=stream.outputActive===true;
     this.recording=record.outputActive===true;
     const duration=this.onAir?stream.outputDuration:this.recording?record.outputDuration:null;
     if(Number.isFinite(duration))this.resetClock(Date.now()-duration);
     if(this.sources.mic)this.muted=(await peer.call('GetInputMute',{inputUuid:this.sources.mic})).inputMuted===true;
     this.state='connected';
    }catch(error){peer.close();throw error}
    return this.status();
   }
   if(this.state!=='connected')throw Error('offline');
   if(c.action==='agent_scene'){
    if(!this.applied.startsWith(c.id+'@'))throw Error('version_changed');
    const listing=await peer.call('GetSceneList');
    const current=this.book.find(e=>e.sceneUuid===listing.currentProgramSceneUuid);
    if(!current||current.kind==='Privacy'||current.retired)throw Error('choose_scene');
    await this.scene(c.scene);
   }else if(c.action==='apply'){
    const sources:Sources={};
    for(const slot of ['screen','camera','mic'] as const){
     if(!c[slot])continue;
     if(!this.inputs.some(i=>i.inputUuid===c[slot]&&this.slot(i)===slot))throw Error('source_missing');
     sources[slot]=c[slot];
    }
    const work=await this.host.work(c.id,c.revision);
    const video=await peer.call('GetVideoSettings');
    const wide=work.design.mode==='wide';
    if(video.baseWidth!==(wide?1920:1080)||video.baseHeight!==(wide?1080:1920))throw Error('canvas_size');
    const muted=sources.mic?(await peer.call('GetInputMute',{inputUuid:sources.mic})).inputMuted===true:true;
    const pages=await this.host.pages(work,sources);
    for(const page of pages.values())page.view.startedAt=this.startedAt;

    try{
     await applyScenes(peer,this.book,pages,sources,b=>this.host.keep(b));
    }
    catch(e){for(const p of pages.values())p.close();await this.host.keep(this.book);throw e}
    for(const p of this.pages.values())p.close();
    this.pages=pages;this.sources=sources;this.muted=muted;
    this.applied=c.id+'@'+c.revision;
    this.confirmation=undefined;
    await this.host.keep(this.book);
    const listing=await peer.call('GetSceneList');
    this.current=this.book.find(e=>e.sceneUuid===listing.currentProgramSceneUuid)?.kind||'';
   }else if(c.action==='scene')await this.scene(c.scene);
   else if(c.action==='operator'){
    if(c.button==='cover')await this.scene('Privacy');
    else if(c.button==='record'||c.button==='stop_record'){
     if(!this.applied)throw Error('apply_first');
     await peer.call(c.button==='record'?'StartRecord':'StopRecord');
    }else{
     if(!this.sources.mic)throw Error('source_missing');
     await peer.call('SetInputMute',{inputUuid:this.sources.mic,inputMuted:c.button==='mute'});
    }
   }else if(c.action==='confirm'){
    if(c.intent==='start'&&(!this.current||this.onAir||this.current==='Privacy'))throw Error('choose_scene');
    if(c.intent!=='end'&&!this.applied)throw Error('apply_first');
    const id=randomUUID();
    this.confirmation={intent:c.intent,id,until:Date.now()+15000,version:this.applied,scene:this.current};
    return {...this.status(),confirmation:id};
   }else if(c.action==='execute'){
    const check=this.confirmation;this.confirmation=undefined;
    if(!check||check.id!==c.confirmation||check.intent!==c.intent||check.version!==this.applied||check.scene!==this.current||Date.now()>check.until)throw Error('confirm_again');
    if(c.intent==='remove'){
     if(this.onAir||this.recording)throw Error('output_active');
     for(const entry of [...this.book]){
      await peer.call('RemoveScene',{sceneUuid:entry.sceneUuid});
      this.book=this.book.filter(e=>e!==entry);await this.host.keep(this.book);
     }
     for(const p of this.pages.values())p.close();
     this.pages.clear();this.applied='';this.current='';this.sources={};
    }else{
     if(c.intent==='start'&&(!this.current||this.onAir))throw Error('choose_scene');
     await peer.call(c.intent==='start'?'StartStream':'StopStream');
    }
   }
   return this.status();
  }finally{this.busy=false}
 }
}
