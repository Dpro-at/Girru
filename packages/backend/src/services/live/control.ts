import {createHash,randomUUID} from 'node:crypto';
import {z} from 'zod';
import {Obs} from './obs.js';
import {applyScenes,showScreens,type SceneBook} from './scene-plan.js';
import {Devices,PROBE,type Slot} from './devices.js';
import {makePages,scenes,type Page,type Sources,type Work} from './program.js';
const source=z.string().uuid().optional();
export const command=z.discriminatedUnion('action',[
 z.strictObject({action:z.literal('status'),choosing:z.literal(true).optional()}),
 z.strictObject({action:z.literal('connect'),password:z.string().min(1).max(256).optional()}),
 z.strictObject({action:z.literal('apply'),id:z.string().uuid(),revision:z.number().int().positive(),screens:z.array(z.string().uuid()).max(6).optional(),camera:source,mic:source}),
 z.strictObject({action:z.literal('update'),id:z.string().uuid(),revision:z.number().int().positive()}),
 z.strictObject({action:z.literal('show'),screens:z.array(z.string().uuid()).min(1).max(2)}),
 z.strictObject({action:z.literal('agent_show'),id:z.string().uuid(),screens:z.array(z.string().uuid()).min(1).max(2)}),
 z.strictObject({action:z.literal('agent_scene'),id:z.string().uuid(),scene:z.enum(['Starting','Live','Guest','Break','Ending'])}),
 z.strictObject({action:z.literal('scene'),scene:z.enum(scenes)}),
 z.strictObject({action:z.literal('confirm'),intent:z.enum(['start','end','remove','record'])}),
 z.strictObject({action:z.literal('execute'),intent:z.enum(['start','end','remove','record']),confirmation:z.string().uuid()}),
 z.strictObject({action:z.literal('operator'),button:z.enum(['mute','unmute','record','stop_record','cover','sound_on','sound_off'])}),
 z.strictObject({action:z.literal('other'),id:z.string().uuid(),on:z.boolean()})
]);
export type Command=z.infer<typeof command>;
export type Host={
 peer:Obs;
 read:()=>string;
 save:(password:string)=>void;
 vault?:()=>{state:'open'|'locked'|'none';kept:boolean};
 book:()=>Promise<SceneBook>;
 keep:(book:SceneBook)=>Promise<void>;
 work:(id:string,revision:number)=>Promise<Work>;
 /** The newest saved revision of a Live. */
 latest?:(id:string)=>Promise<number>;
 pages:typeof makePages;
 displays?:()=>Promise<{name:string;uuid:string}[]>;
 platform?:string;
};
/** A sound set in OBS's own audio settings: it plays in every scene, also outside Girru's. */
type Everywhere={uuid:string;name:string;mic:boolean;desktop:boolean;on:boolean};
type Input={inputUuid:string;inputName:string;inputKind:string};
/** What viewers can see of a saved look; which scene the editor shows is not part of it. */
const seal=({kit,design}:Work)=>createHash('sha256').update(JSON.stringify({...design,scene:undefined,kit})).digest('hex');
export class LiveControl {
 private state='closed';
 private pages=new Map<string,Page>();
 private book:SceneBook=[];
 private inputs:Input[]=[];
 private sources:Sources={};
 private applied='';
 private sealed='';
 private newest={revision:0,seal:''};
 private startedAt=Date.now();
 private recording=false;
 private resetClock(start:number){
  this.startedAt=start;
  for(const page of this.pages.values())page.view.startedAt=start;
 }
 private onAir=false;
 private muted=true;
 /** The computer's sound: Girru's own source, or the one OBS already has for all scenes. */
 private sound='';
 private soundOn=false;
 private everywhere:Everywhere[]=[];
 /** Sounds OBS mixes into every scene that were on when the cover came; they return with the uncovering. */
 private hushed:string[]=[];
 /** A start that was given up. OBS cannot cancel while it is still connecting, so a late one is ended at once. */
 private refused=0;
 /** 'asked' until OBS says it is starting, then 'ours'. A second start in OBS is somebody else's and is never stopped. */
 private start:''|'asked'|'ours'='';
 /** Counts the covers. Whatever began before the newest one may not change the picture or open a sound any more. */
 private covers=0;
 private covering=0;
 private get covered(){return this.current==='Privacy'||this.covering>0}
 private current='';
 private busy=false;
 private remembered=true;
 /** Typed or read once, then OBS stays ready until Girru closes. Never in an answer, a log or a file. */
 private held='';
 private confirmation?:{id:string;until:number;intent:string;version:string;scene:string};
 private devices:Devices;
 constructor(private host:Host){
  this.devices=new Devices(host.peer,()=>this.book,b=>host.keep(b),host.displays);
  host.peer.on('lost',()=>{if(this.state==='connected')this.state='closed';this.confirmation=undefined;this.inputs=[];this.refused=0;this.start='';this.devices.forget()});
  host.peer.on('status',(type,d)=>{
   if(type==='StreamStateChanged'){
    if(/STARTING$/.test(d.outputState??'')){
     this.start=this.start==='asked'?'ours':'';
     if(!this.start)this.refused=0;
    }
    if(d.outputActive&&this.start==='ours'&&Date.now()<this.refused)void host.peer.call('StopStream').catch(()=>{});
    if(!d.outputActive&&/STOPPED$/.test(d.outputState??'')){this.refused=0;if(this.start==='ours')this.start=''}
    if(d.outputActive&&!this.onAir)this.resetClock(Date.now());
    this.onAir=d.outputActive===true;
   }
   if(type==='RecordStateChanged'&&d.outputActive&&!this.recording&&!this.onAir)this.resetClock(Date.now());
   if(type==='RecordStateChanged')this.recording=d.outputActive===true;
   if(type==='CurrentProgramSceneChanged'){
    this.current=this.book.find(e=>e.sceneUuid===d.sceneUuid)?.kind||'';
    if(this.current!=='Privacy'&&!this.covering)this.hushed=[];
   }
   if(type==='InputMuteStateChanged')for(const e of this.everywhere)if(e.uuid===d.inputUuid)e.on=d.inputMuted===false;
   if(type==='InputMuteStateChanged'&&this.sound&&d.inputUuid===this.sound)this.soundOn=d.inputMuted===false;
   if(type==='InputMuteStateChanged'&&this.sources.mic&&d.inputUuid===this.sources.mic)this.muted=d.inputMuted===true;
  });
 }
 close(){this.host.peer.close();for(const p of this.pages.values())p.close()}
 /** For the chat: a screen by its name; a window title can say who or what is open, so it stays here. */
 private label(uuid:string,place:number){
  const id=this.devices.chosen(uuid),d=id&&this.devices.list().find(x=>x.id===id);
  return d&&d.type==='display'?d.name.slice(0,120):`${d&&d.type==='window'?'window':'source'} ${place}`;
 }
 /** What is known now, without touching OBS. */
 now(){
  const found=this.devices.list(),names=(type:string)=>found.filter(d=>d.type===type).map(d=>d.name);
  return {state:this.state,applied:this.applied,scene:this.current,recording:this.recording,onAir:this.onAir,muted:this.muted,mic:!!this.sources.mic,screens:(this.sources.screens??[]).map((uuid,i)=>({name:this.label(uuid,i+1),shown:!!this.sources.shown?.includes(uuid)})),...(this.sound?{sound:this.soundOn}:{}),others:this.others().filter(e=>e.on).length,
   ...(this.devices.ready?{devices:{screens:names('display'),cameras:names('camera'),microphones:names('mic')}}:{})};
 }
 /** Sounds of OBS itself that no other switch of Girru shows. */
 private others(){return this.everywhere.filter(e=>e.uuid!==this.sound&&e.uuid!==this.sources.mic)}
 private async listen(){
  const {peer}=this.host,names=await peer.call('GetSpecialInputs') as Record<string,string|null>;
  const special=Object.entries(names).filter((e):e is [string,string]=>typeof e[1]==='string'&&!!e[1]);
  if(!special.length){this.everywhere=[];return}
  const inputs=(await peer.call('GetInputList')).inputs as Input[],found:Everywhere[]=[];
  for(const [key,name] of special){
   const uuid=inputs.find(i=>i.inputName===name)?.inputUuid;
   if(uuid)found.push({uuid,name:name.slice(0,120),mic:key.startsWith('mic'),desktop:key==='desktop1',on:(await peer.call('GetInputMute',{inputUuid:uuid})).inputMuted!==true});
  }
  this.everywhere=found;
 }
 private async mute(uuid:string,off:boolean){
  await this.host.peer.call('SetInputMute',{inputUuid:uuid,inputMuted:off});
  this.hushed=this.hushed.filter(u=>u!==uuid);
  for(const e of this.everywhere)if(e.uuid===uuid)e.on=!off;
  if(uuid===this.sound)this.soundOn=!off;
  if(uuid===this.sources.mic)this.muted=off;
 }
 private async hush(){
  const done=await Promise.allSettled(this.everywhere.filter(e=>e.on).map(async e=>{await this.mute(e.uuid,true);this.hushed.push(e.uuid)}));
  if(done.some(d=>d.status==='rejected'))throw Error('sound_not_covered');
 }
 /** When the stream or the recording began; the page counts from here. */
 private since(){return this.onAir||this.recording?{since:this.startedAt}:{}}
 private status(){
  // Typed while the Vault was locked or missing: kept there as soon as it is open.
  if(this.held&&!this.remembered&&this.state==='connected'&&this.host.vault?.().state==='open')try{this.host.save(this.held);this.remembered=true}catch{/* tried again with the next status */}
  const vault=this.host.vault?.();
  // Own OBS sources first, then the computer's devices. A chosen device shows as the device, not as Girru's source.
  const own=(uuid:string)=>this.devices.chosen(uuid)??uuid,{camera,mic,screens=[],shown=[]}=this.sources;
  const chosen={...(camera?{camera:own(camera)}:{}),...(mic?{mic:own(mic)}:{}),screens:screens.map(own),shown:shown.map(own)};
  return {state:this.state,...((this.host.platform??process.platform)==='darwin'?{}:{preview:true}),others:this.others().map(e=>({id:e.uuid,name:e.name,mic:e.mic,on:e.on})),applied:this.applied,scene:this.current,recording:this.recording,onAir:this.onAir,muted:this.muted,remembered:this.remembered,...this.since(),
   ...(vault?{vault:vault.state,saved:!!this.held||vault.kept}:{}),
   selected:chosen,...(this.sound?{sound:this.soundOn}:{}),looking:this.state==='connected'&&!this.devices.ready,
   sources:[...this.inputs.map(i=>({id:i.inputUuid,name:i.inputName.slice(0,120),slot:this.slot(i)})),...this.devices.list()]};
 }
 private slot(i:Input){
  const k=i.inputKind;
  if(/audio_input|wasapi_input|input_capture_audio|coreaudio_input|pulse_input|alsa_input/.test(k))return 'mic';
  if(/avcapture|av_capture|dshow_input|v4l2_input|video_capture|camera/.test(k))return 'camera';
  if(/screen_capture|display_capture|monitor_capture|window_capture|game_capture|xshm_input|xcomposite|pipewire/.test(k))return 'screen';
  return '';
 }
 private async scene(kind:string,owner=true){
  const sceneUuid=this.book.find(e=>!e.retired&&e.kind===kind)?.sceneUuid;
  if(!sceneUuid||!this.applied)throw Error('apply_first');
  const {peer}=this.host,turn=this.covers;
  if(kind!=='Privacy'){
   // Only the owner's own uncovering brings sounds back, never an agent or a change made in OBS.
   const back=owner&&this.current==='Privacy'?this.hushed:[];
   await peer.call('SetCurrentProgramScene',{sceneUuid});
   if(turn!==this.covers){this.hushed=[...new Set([...back,...this.hushed])];return}
   this.hushed=[];
   await this.unhush(back,turn);
   return;
  }
  // The cover scene has no sound of Girru's, but a sound OBS mixes into every scene would go on behind it.
  // The known ones go quiet first without holding back the picture; then OBS is asked again for all of them.
  const quiet=this.hush().catch(()=>{});
  await peer.call('SetCurrentProgramScene',{sceneUuid});
  await quiet;
  try{await this.listen();await this.hush()}catch{throw Error('sound_not_covered')}
 }
 private async unhush(back:string[],turn=this.covers){
  for(const [i,uuid] of back.entries()){
   // Covered again meanwhile: the rest stays quiet and is remembered for the next uncovering.
   if(turn!==this.covers){this.hushed=[...new Set([...this.hushed,...back.slice(i)])];return}
   await this.mute(uuid,false).catch(()=>{/* taken out of OBS meanwhile */});
  }
 }
 /** Works at any time, also while another action runs, and outranks it. */
 private async cover(){
  this.covers++;this.covering++;
  try{await this.scene('Privacy')}finally{this.covering--}
 }
 /** The chosen screens behind the ids the page knows. */
 private async show(ids:string[]){
  if(!this.applied)throw Error('apply_first');
  const uuids=ids.map(id=>this.sources.screens?.find(u=>(this.devices.chosen(u)??u)===id));
  if(uuids.some(u=>!u)||new Set(uuids).size!==uuids.length)throw Error('source_missing');
  await showScreens(this.host.peer,this.book,uuids as string[]);
  this.sources={...this.sources,shown:uuids as string[],screen:uuids[0]};
  await this.host.keep(this.book);
 }
 /** OBS says yes before it has reached the platform. Only a running stream counts; a late one is stopped, so nothing goes out unseen. */
 private async started(){
  const {peer}=this.host;
  this.refused=0;this.start='asked';
  // A lost answer to the start is no proof that nothing started: keep looking, then stop.
  const taken=await peer.call('StartStream').then(()=>true,()=>false);
  for(const until=Date.now()+this.patience;Date.now()<until;){
   if(this.onAir||(await peer.call('GetStreamStatus').catch(()=>null))?.outputActive===true){this.onAir=true;this.start='';return}
   await new Promise(resolve=>setTimeout(resolve,250));
  }
  // Only a start OBS itself announced after ours is stopped; one the owner made in OBS goes on.
  const ours=(this.start as string)==='ours';
  if(!ours)this.start='';
  else this.refused=Date.now()+30000;
  if(ours)await peer.call('StopStream').catch(()=>{/* OBS also refuses this when nothing runs, so the state decides */});
  const now=await peer.call('GetStreamStatus').catch(()=>null);
  throw Error(now?.outputActive===false&&(ours||!taken)?'stream_not_started':'stream_unsure');
 }
 /** Builds the scenes beside the old ones and switches only when they are ready. */
 private async place(work:Work,sources:Sources){
  const hushed=this.hushed,turn=this.covers;
  const pages=await this.host.pages(work,sources);
  for(const page of pages.values())page.view.startedAt=this.startedAt;
  try{await applyScenes(this.host.peer,this.book,pages,sources,b=>this.host.keep(b),()=>turn===this.covers)}
  catch(e){for(const p of pages.values())p.close();await this.host.keep(this.book);throw e}
  for(const p of this.pages.values())p.close();
  this.pages=pages;
  await this.host.keep(this.book);
  const listing=await this.host.peer.call('GetSceneList');
  const on=this.book.find(e=>e.sceneUuid===listing.currentProgramSceneUuid);
  this.current=on?.kind||'';
  // Covered while the new scenes were made: the old cover is still on air, the new one takes over.
  const fresh=on?.retired&&on.kind==='Privacy'&&this.book.find(e=>!e.retired&&e.kind==='Privacy');
  if(fresh)await this.host.peer.call('SetCurrentProgramScene',{sceneUuid:fresh.sceneUuid});
  // The new cover is still the cover: what it silenced comes back only when the owner uncovers.
  if(this.current==='Privacy')this.hushed=[...new Set([...hushed,...this.hushed])];
 }
 /** How long a platform may take to answer. */
 patience=10000;
 async run(c:Command){return {...await this.act(c),...await this.newer().catch(()=>({}))}}
 /** The look was changed after it went into OBS: viewers still see the old one. */
 private async newer(){
  const [id,rev]=this.applied.split('@');
  if(!id||!this.host.latest||this.busy)return {};
  const revision=await this.host.latest(id);
  if(!revision||revision===Number(rev))return {};
  if(revision!==this.newest.revision)this.newest={revision,seal:seal(await this.host.work(id,revision))};
  return this.newest.seal===this.sealed?{}:{newer:revision};
 }
 private async act(c:Command){
  if(c.action==='status'){
   if(c.choosing&&this.state==='connected'&&!this.busy)this.devices.look();
   return this.status();
  }
  if(c.action==='operator'&&c.button==='cover'){
   if(this.state!=='connected')throw Error('offline');
   await this.cover();
   return this.status();
  }
  if(this.busy||this.covering&&c.action==='scene')throw Error('busy');
  this.busy=true;
  const {peer}=this.host;
  try{
   if(c.action==='connect'){
    if(this.state==='connected')return this.status();
    // A locked Vault never blocks OBS: the owner types the password, and it is only not remembered.
    let password=c.password||this.held;
    if(!password)try{password=this.host.read()}catch{this.remembered=false}
    if(!password){this.state='needs_password';return this.status()}
    try{await peer.connect(password)}catch(error){
     const cause=(error as Error).message;
     if(cause==='authentication')this.held='';
     this.state=cause==='authentication'?'wrong_password':cause==='password-required'?'no_password':'server_off';
     return this.status();
    }
    this.held=password;
    try{
     if(c.password)try{this.host.save(password);this.remembered=true}catch{this.remembered=false}
     if(!this.book.length)this.book=await this.host.book();
     // Leftover empty inputs of an earlier run that ended while choosing.
     if(this.book.some(e=>e.kind===PROBE))await this.devices.done();
     const listing=await peer.call('GetSceneList');
     this.current=this.book.find(e=>e.sceneUuid===listing.currentProgramSceneUuid)?.kind||'';
     if(this.current!=='Privacy')this.hushed=[];
     if(this.book.some(e=>!listing.scenes.some((s:{sceneUuid:string})=>s.sceneUuid===e.sceneUuid)))this.applied='';
     this.inputs=(await peer.call('GetInputList')).inputs.filter((i:Input)=>i.inputUuid&&!i.inputName.startsWith('Girru · ')&&this.slot(i));
     const stream=await peer.call('GetStreamStatus'),record=await peer.call('GetRecordStatus');
     this.onAir=stream.outputActive===true;
     this.recording=record.outputActive===true;
     const duration=this.onAir?stream.outputDuration:this.recording?record.outputDuration:null;
     if(Number.isFinite(duration))this.resetClock(Date.now()-duration);
     if(this.sources.mic)this.muted=(await peer.call('GetInputMute',{inputUuid:this.sources.mic})).inputMuted===true;
     if(this.sound)try{this.soundOn=(await peer.call('GetInputMute',{inputUuid:this.sound})).inputMuted===false}catch{this.sound='';this.soundOn=false}
     await this.listen();
     this.state='connected';
    }catch(error){peer.close();throw error}
    return this.status();
   }
   if(this.state!=='connected')throw Error('offline');
   if(c.action==='agent_scene'){
    if(!this.applied.startsWith(c.id+'@'))throw Error('version_changed');
    const turn=this.covers,listing=await peer.call('GetSceneList');
    const current=this.book.find(e=>e.sceneUuid===listing.currentProgramSceneUuid);
    if(!current||current.kind==='Privacy'||current.retired||turn!==this.covers)throw Error('choose_scene');
    await this.scene(c.scene,false);
   }else if(c.action==='show')await this.show(c.screens);
   else if(c.action==='agent_show'){
    if(!this.applied.startsWith(c.id+'@'))throw Error('version_changed');
    if(this.covered)throw Error('choose_scene');
    await this.show(c.screens);
   }else if(c.action==='update'){
    // The same screens, camera and sounds with the newest look; an open stream keeps running.
    if(!this.applied.startsWith(c.id+'@'))throw Error('version_changed');
    await this.devices.settled();
    const work=await this.host.work(c.id,c.revision);
    const video=await peer.call('GetVideoSettings'),wide=work.design.mode==='wide';
    if(video.baseWidth!==(wide?1920:1080)||video.baseHeight!==(wide?1080:1920))throw Error('canvas_size');
    await this.place(work,this.sources);
    this.applied=c.id+'@'+c.revision;this.sealed=seal(work);this.confirmation=undefined;
   }else if(c.action==='apply'){
    await this.devices.settled();await this.devices.prune();
    const picks:[Slot,string][]=[...[...new Set(c.screens??[])].map(id=>['screen',id] as [Slot,string]),...(['camera','mic'] as const).flatMap(slot=>c[slot]?[[slot,c[slot]!] as [Slot,string]]:[])];
    for(const [slot,id] of picks)if(!this.devices.has(id,slot)&&!this.inputs.some(i=>i.inputUuid===id&&this.slot(i)===slot))throw Error('source_missing');
    const work=await this.host.work(c.id,c.revision);
    const video=await peer.call('GetVideoSettings');
    const wide=work.design.mode==='wide';
    if(video.baseWidth!==(wide?1920:1080)||video.baseHeight!==(wide?1080:1920))throw Error('canvas_size');
    const sources:Sources={},before=this.sources;
    const used=(s:Sources)=>[...(s.screens??[]),s.camera,s.mic,s.sound];
    let sound='',soundOn=false;
    try{
     for(const [slot,id] of picks){
      const uuid=this.devices.has(id,slot)?await this.devices.make(id):id;
      if(slot==='screen')(sources.screens??=[]).push(uuid);else sources[slot]=uuid;
     }
     if(sources.screens){
      const kept=(before.shown??[]).filter(u=>sources.screens!.includes(u));
      sources.shown=kept.length?kept:sources.screens.slice(0,1);
      sources.screen=sources.shown[0];
     }
     // OBS on Windows and Linux often mixes the computer's sound into every scene already: then that one is switched, never doubled.
     await this.listen();
     sound=this.everywhere.find(e=>e.desktop)?.uuid??'';
     if(!sound){sound=await this.devices.sound().catch(()=>'');if(sound)sources.sound=sound}
     if(sound)soundOn=(await peer.call('GetInputMute',{inputUuid:sound})).inputMuted===false;
    }
    catch{await this.devices.only(used(before));throw Error('source_missing')}
    const muted=sources.mic?(await peer.call('GetInputMute',{inputUuid:sources.mic})).inputMuted===true:true;
    try{await this.place(work,sources)}
    catch(e){await this.devices.only(used(before));await this.host.keep(this.book);throw e}
    this.sources=sources;this.muted=muted;this.sound=sound;this.soundOn=soundOn;
    // A cover in the meantime may have closed them.
    for(const e of this.everywhere){if(e.uuid===sound)this.soundOn=e.on;if(e.uuid===sources.mic)this.muted=!e.on}
    await this.devices.only(used(sources));await this.devices.tidy();await this.devices.done();
    this.applied=c.id+'@'+c.revision;this.sealed=seal(work);
    this.confirmation=undefined;
    await this.host.keep(this.book);
   }else if(c.action==='scene')await this.scene(c.scene);
   else if(c.action==='operator'){
    if(c.button==='record'||c.button==='stop_record'){
     if(!this.applied)throw Error('apply_first');
     await peer.call(c.button==='record'?'StartRecord':'StopRecord');
    }else if(c.button==='sound_on'||c.button==='sound_off'){
     if(!this.sound)throw Error('source_missing');
     if(this.covered)throw Error('choose_scene');
     await this.mute(this.sound,c.button==='sound_off');
    }else{
     if(!this.sources.mic)throw Error('source_missing');
     if(c.button==='unmute'&&this.covered)throw Error('choose_scene');
     await this.mute(this.sources.mic,c.button==='mute');
     // Mute means nobody hears him: a microphone OBS mixes in by itself goes quiet too. Opening opens only the chosen one.
     if(c.button==='mute'){
      await this.listen();
      for(const e of this.others())if(e.mic&&e.on)await this.mute(e.uuid,true);
      // Muted behind the cover stays muted after it.
      this.hushed=this.hushed.filter(uuid=>uuid!==this.sources.mic&&!this.everywhere.some(e=>e.uuid===uuid&&e.mic));
     }
    }
   }else if(c.action==='other'){
    if(!this.others().some(e=>e.uuid===c.id))throw Error('source_missing');
    if(c.on&&this.covered)throw Error('choose_scene');
    await this.mute(c.id,!c.on);
   }else if(c.action==='confirm'){
    if(c.intent==='start'&&(!this.current||this.onAir||this.current==='Privacy'))throw Error('choose_scene');
    if(c.intent!=='end'&&!this.applied)throw Error('apply_first');
    if(c.intent==='record'&&this.recording)throw Error('output_active');
    if(c.intent==='start'||c.intent==='record')await this.listen();
    const id=randomUUID();
    this.confirmation={intent:c.intent,id,until:Date.now()+120000,version:this.applied,scene:this.current};
    return {...this.status(),confirmation:id};
   }else if(c.action==='execute'){
    const check=this.confirmation;this.confirmation=undefined;
    if(!check||check.id!==c.confirmation||check.intent!==c.intent||check.version!==this.applied||check.scene!==this.current||Date.now()>check.until)throw Error('confirm_again');
    if(c.intent==='remove'){
     if(this.onAir||this.recording)throw Error('output_active');
     await this.devices.done();await this.devices.prune();
     for(const entry of [...this.book]){
      await peer.call('RemoveScene',{sceneUuid:entry.sceneUuid});
      this.book=this.book.filter(e=>e!==entry);await this.host.keep(this.book);
     }
     if(this.current==='Privacy')await this.unhush(this.hushed);
     this.hushed=[];
     for(const p of this.pages.values())p.close();
     this.pages.clear();this.applied='';this.current='';this.sources={};this.sound='';this.soundOn=false;this.devices.removed();
    }else if(c.intent==='record')await peer.call('StartRecord');
    else{
     if(c.intent==='start'&&(!this.current||this.onAir))throw Error('choose_scene');
     if(c.intent==='start')await this.started();else await peer.call('StopStream');
    }
   }
   return this.status();
  }finally{this.busy=false}
 }
}
