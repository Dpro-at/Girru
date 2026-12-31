import {warmBrowser} from './browser-frame.js';
import {randomUUID} from 'node:crypto';
import type {Obs} from './obs.js';
import {transform,type Overlay} from './overlay.js';

type Peer=Pick<Obs,'call'>;
type Slot='screen'|'camera';
type Placement={sourceUuid:string;sceneItemId:number;box:NonNullable<Overlay['camera']>};
type Entry={sceneUuid:string;inputUuid?:string;kind:string;slots:Partial<Record<Slot,Placement>>;retired?:boolean};
type Feed={screen?:string;camera?:string;mic?:string};
export type SceneBook=Entry[];
export interface ScenePage {
 url:string;
 waitForLoad:()=>Promise<void>;
 view:Overlay;
}

const clocks=new WeakMap<SceneBook,number>();

// Never reload an input behind a visible program. Stage the complete set, including
// during restart recovery. Acknowledgements come from the painted browser frames.
export async function applyScenes(peer:Peer,book:SceneBook,pages:Map<string,ScenePage>,feeds:Feed,keep?:(book:SceneBook)=>Promise<void>){
 const fresh:Entry[]=[];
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
   if(!page.view.privacy)for(const slot of ['screen','camera'] as const){
    const box=page.view[slot],sourceUuid=feeds[slot];
    if(!box||!sourceUuid)continue;
    const {sceneItemId}=await peer.call('CreateSceneItem',{sceneUuid,sourceUuid,sceneItemEnabled:false});
    if(!Number.isInteger(sceneItemId))throw Error('missing item');
    await peer.call('SetSceneItemTransform',{sceneUuid,sceneItemId,sceneItemTransform:transform(box,1)});
    entry.slots[slot]={sourceUuid,sceneItemId,box};
   }
   // OBS mixes only sources of the scene on air: the microphone belongs to every scene but the cover.
   if(!page.view.privacy&&feeds.mic)await peer.call('CreateSceneItem',{sceneUuid,sourceUuid:feeds.mic,sceneItemEnabled:true});
   step='browser';
   const {inputUuid}=await peer.call('CreateInput',{sceneUuid,inputName:'Girru · '+sceneUuid,inputKind:'browser_source',inputSettings:{url:page.url,width:page.view.width,height:page.view.height,shutdown:false}});
   if(!inputUuid)throw Error('missing browser UUID');
   entry.inputUuid=inputUuid;
  }
  step='load';
  await Promise.all([...pages.values()].map(p=>p.waitForLoad()));
  step='place';
  for(const entry of fresh)for(const item of Object.values(entry.slots)){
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
    if(check.currentProgramSceneUuid!==current.sceneUuid)throw Error('scene changed');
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
   throw Error(step==='load'?'look_not_loading':'obs_'+step+'_failed');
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
