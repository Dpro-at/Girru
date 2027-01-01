import {warmBrowser} from './browser-frame.js';
import {randomUUID} from 'node:crypto';
import type {Obs} from './obs.js';
import {halves,transform,type Overlay} from './overlay.js';

type Peer=Pick<Obs,'call'>;
type Slot='screen'|'camera';
type Placement={sourceUuid:string;sceneItemId:number;box:NonNullable<Overlay['camera']>};
type Entry={sceneUuid:string;inputUuid?:string;kind:string;slots:Partial<Record<Slot,Placement>>;/** Every chosen screen or window; only the shown ones are visible. */screens?:Placement[];retired?:boolean};
type Feed={screen?:string;screens?:string[];shown?:string[];camera?:string;mic?:string;sound?:string};
export type SceneBook=Entry[];
export interface ScenePage {
 url:string;
 waitForLoad:()=>Promise<void>;
 view:Overlay;
}

/** One picture fills the place; two share it. */
function places(box:Placement['box'],shown:string[]){
 const pair=shown.length>1?halves(box):null;
 return (uuid:string)=>{const at=shown.indexOf(uuid);return at<0?null:pair?transform(pair[at],1,true):transform(box,1)};
}
/** Another screen on the running program: the new picture is up before the old one goes, so nothing turns black. */
export async function showScreens(peer:Peer,book:SceneBook,shown:string[]){
 for(const {sceneUuid,screens=[],retired} of book){
  if(retired||!screens.length)continue;
  const of=places(screens[0].box,shown);
  for(const on of [true,false])for(const {sourceUuid,sceneItemId} of screens){
   const sceneItemTransform=of(sourceUuid);
   if(!!sceneItemTransform!==on)continue;
   if(sceneItemTransform)await peer.call('SetSceneItemTransform',{sceneUuid,sceneItemId,sceneItemTransform});
   await peer.call('SetSceneItemEnabled',{sceneUuid,sceneItemId,sceneItemEnabled:on});
  }
 }
}
const clocks=new WeakMap<SceneBook,number>();

// Never reload an input behind a visible program. Stage the complete set, including
// during restart recovery. Acknowledgements come from the painted browser frames.
export async function applyScenes(peer:Peer,book:SceneBook,pages:Map<string,ScenePage>,feeds:Feed,keep?:(book:SceneBook)=>Promise<void>,/** False once the owner covered the stream: then nothing is switched any more. */still:()=>boolean=()=>true){
 const fresh:Entry[]=[];
 const chosen=feeds.screens??(feeds.screen?[feeds.screen]:[]);
 const shown=(feeds.shown??chosen.slice(0,1)).filter(u=>chosen.includes(u));
 const first=pages.values().next().value;
 const startedAt=first?.view.startedAt??clocks.get(book)??Date.now();
 for(const page of pages.values())page.view.startedAt=startedAt;
 clocks.set(book,startedAt);
 const batch=randomUUID().slice(0,8);
 const list=()=>peer.call('GetSceneList');
 const exists=(r:any,e:Entry)=>r.scenes.some((s:Entry)=>s.sceneUuid===e.sceneUuid);
 let step='create';
 const discard=async(entries:Entry[])=>{
  const kept:Entry[]=[];
  for(const entry of entries){
   try{
    const r=await list();
    if(!exists(r,entry))continue;
    if(r.currentProgramSceneUuid===entry.sceneUuid){kept.push(entry);continue}
    await peer.call('RemoveScene',{sceneUuid:entry.sceneUuid});
   }catch{kept.push(entry)}
  }
  return kept;
 };
 let switched=false;
 try{
  for(const [kind,page] of pages){
   step='create';
   const {sceneUuid}=await peer.call('CreateScene',{sceneName:'Girru · '+kind+' · '+batch});
   if(!sceneUuid)throw Error('missing UUID');
   const entry:Entry={kind,sceneUuid,slots:{},retired:true};
   fresh.push(entry);
   step='place';
   const put=async(sourceUuid:string,box:Placement['box'],sceneItemTransform:ReturnType<typeof transform>)=>{
    const {sceneItemId}=await peer.call('CreateSceneItem',{sceneUuid,sourceUuid,sceneItemEnabled:false});
    if(!Number.isInteger(sceneItemId))throw Error('missing item');
    await peer.call('SetSceneItemTransform',{sceneUuid,sceneItemId,sceneItemTransform});
    return {sourceUuid,sceneItemId,box};
   };
   if(!page.view.privacy){
    const {screen,camera}=page.view;
    if(screen&&chosen.length){
     const of=places(screen,shown);
     entry.screens=[];
     for(const uuid of chosen)entry.screens.push(await put(uuid,screen,of(uuid)??transform(screen,1)));
     entry.slots.screen=entry.screens.find(p=>p.sourceUuid===shown[0]);
    }
    if(camera&&feeds.camera)entry.slots.camera=await put(feeds.camera,camera,transform(camera,1));
   }
   // OBS mixes only sources of the scene on air: the microphone belongs to every scene but the cover.
   if(!page.view.privacy)for(const sourceUuid of [feeds.mic,feeds.sound])if(sourceUuid)await peer.call('CreateSceneItem',{sceneUuid,sourceUuid,sceneItemEnabled:true});
   step='browser';
   const {inputUuid}=await peer.call('CreateInput',{sceneUuid,inputName:'Girru · '+sceneUuid,inputKind:'browser_source',inputSettings:{url:page.url,width:page.view.width,height:page.view.height,shutdown:false}});
   if(!inputUuid)throw Error('missing browser UUID');
   entry.inputUuid=inputUuid;
  }
  step='load';
  await Promise.all([...pages.values()].map(p=>p.waitForLoad()));
  step='place';
  for(const entry of fresh)for(const item of [...(entry.screens??[]).filter(p=>shown.includes(p.sourceUuid)),...(entry.slots.camera?[entry.slots.camera]:[])]){
   await peer.call('SetSceneItemEnabled',{sceneUuid:entry.sceneUuid,sceneItemId:item.sceneItemId,sceneItemEnabled:true});
  }
  await keep?.([...book,...fresh]);
  step='renew';
  const listing=await list();
  const current=book.find(e=>e.sceneUuid===listing.currentProgramSceneUuid);
  const target=current&&fresh.find(e=>e.kind===current.kind);
  if(target){
   const transition=await peer.call('GetCurrentSceneTransition');
   const width=pages.get(target.kind)!.view.width;
   if(!target.inputUuid||!Number.isFinite(width)||width<=0)throw Error('missing input');
   step='load';
   await warmBrowser(peer,current.sceneUuid,target.inputUuid,width,async()=>{
    step='renew';
    const check=await list();
    if(!still()||check.currentProgramSceneUuid!==current.sceneUuid)throw Error('scene changed');
    await peer.call('SetCurrentProgramScene',{sceneUuid:target.sceneUuid});
    switched=true;
    // OBS acknowledges the command before a fade finishes. Retain the old sources throughout.
    const ms=Number(transition.transitionDuration);
    await new Promise(resolve=>setTimeout(resolve,Number.isFinite(ms)&&ms>0?ms+100:500));
   });
  }
 }catch{
  // A cleanup error after a successful cut must never roll back the new program.
  if(!switched){
   const left=await discard(fresh);
   book.push(...left);
   if(left.length)throw Error('rollback_incomplete');
   throw Error(still()&&step==='load'?'look_not_loading':'obs_'+(still()?step:'renew')+'_failed');
  }
 }
 const old=book.filter(e=>pages.has(e.kind));
 for(const entry of fresh)delete entry.retired;
 for(const entry of old)entry.retired=true;
 book.splice(0,book.length,...fresh,...book.filter(e=>!pages.has(e.kind)),...old);
 await keep?.(book).catch(()=>{});
 const retained=await discard(old);
 book.splice(0,book.length,...book.filter(e=>!old.includes(e)),...retained);
 return {switched,retained:retained.length};
}
