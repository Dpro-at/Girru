import type {Obs} from './obs.js';
import {transform,type Overlay} from './overlay.js';

type Peer=Pick<Obs,'call'>;
type Slot='screen'|'camera';
type Placement={sourceUuid:string;sceneItemId:number;box:NonNullable<Overlay['camera']>};
type Entry={sceneUuid:string;inputUuid?:string;kind:string;slots:Partial<Record<Slot,Placement>>};
type Address={url:string;width:number;height:number;shutdown:boolean};
// Ephemeral loopback URLs never go in the persistent scene book.
const lastPage=new WeakMap<Entry,Address>();
type Feed={screen?:string;camera?:string};
export type SceneBook=Entry[];
export interface ScenePage {
 url:string;
 waitForLoad:()=>Promise<void>;
 view:Overlay;
}

// The book lives in the host, never in the browser or a model response.
// Only UUIDs returned from our own creates are eligible for renewal or rollback.
export async function applyScenes(peer:Peer,book:SceneBook,pages:Map<string,ScenePage>,feeds:Feed){
 const {scenes}=await peer.call('GetSceneList');
 const fresh:Entry[]=[];
 const undo:Array<()=>Promise<unknown>>=[];
 const commit:Array<()=>void>=[];
 const obsolete:Array<{entry:Entry;placement:Placement}>=[];
 const createFeed=async(sceneUuid:string,sourceUuid:string,box:Placement['box'],replacing:boolean)=>{
  const {sceneItemId}=await peer.call('CreateSceneItem',{sceneUuid,sourceUuid,sceneItemEnabled:!replacing});
  if(!Number.isInteger(sceneItemId))throw Error('missing item');
  const item={sceneUuid,sceneItemId};
  if(replacing){
   undo.push(()=>peer.call('RemoveSceneItem',item));
   await peer.call('SetSceneItemIndex',{...item,sceneItemIndex:0});
  }
  await peer.call('SetSceneItemTransform',{...item,sceneItemTransform:transform(box,1)});
  if(replacing)await peer.call('SetSceneItemEnabled',{...item,sceneItemEnabled:true});
  return {sourceUuid,sceneItemId,box:[...box] as Placement['box']};
 };
 let step='create';
 try{
  for(const [kind,page] of pages){
   const address={url:page.url,width:page.view.width,height:page.view.height,shutdown:false};
   const existing=book.find(e=>e.kind===kind&&scenes.some((s:Entry)=>s.sceneUuid===e.sceneUuid));
   if(existing){
    if(!existing.inputUuid)throw Error('incomplete');
    step='renew';
    const previous=lastPage.get(existing);
    const update=(inputSettings:Address)=>peer.call('SetInputSettings',{inputUuid:existing.inputUuid,inputSettings,overlay:true});
    if(previous)undo.push(()=>update(previous));
    await update(address);
    const slots:Entry['slots']={};
    const sceneUuid=existing.sceneUuid;
    for(const slot of ['screen','camera'] as const){
     const old=existing.slots[slot],box=page.view[slot],source=feeds[slot];
     if(!page.view.privacy&&box&&source){
      if(old&&old.sourceUuid===source){
       const move=(rect:Placement['box'])=>peer.call('SetSceneItemTransform',{sceneUuid,sceneItemId:old.sceneItemId,sceneItemTransform:transform(rect,1)});
       undo.push(()=>move(old.box));
       await move(box);
       slots[slot]={...old,box:[...box]};
       continue;
      }
      slots[slot]=await createFeed(sceneUuid,source,box,true);
     }
     if(old)obsolete.push({entry:existing,placement:old});
    }
    commit.push(()=>{existing.slots=slots;lastPage.set(existing,address)});
    continue;
   }
   step='create';
   const {sceneUuid}=await peer.call('CreateScene',{sceneName:'Girru · '+kind});
   if(!sceneUuid)throw Error('missing UUID');
   const entry:Entry={kind,sceneUuid,slots:{}};fresh.push(entry);lastPage.set(entry,address);
   step='place';
   if(!page.view.privacy)for(const slot of ['screen','camera'] as const){
    const box=page.view[slot],sourceUuid=feeds[slot];
    if(!box||!sourceUuid)continue;
    entry.slots[slot]=await createFeed(sceneUuid,sourceUuid,box,false);
   }
   step='browser';
   const {inputUuid}=await peer.call('CreateInput',{sceneUuid,inputName:'Girru · '+sceneUuid,inputKind:'browser_source',inputSettings:{url:page.url,width:page.view.width,height:page.view.height,shutdown:false}});
   if(!inputUuid)throw Error('missing browser UUID');
   entry.inputUuid=inputUuid;
  }
  step='load';
  await Promise.all([...pages.values()].map(p=>p.waitForLoad()));
  step='cleanup';
  for(const {entry,placement} of obsolete){
   await peer.call('RemoveSceneItem',{sceneUuid:entry.sceneUuid,sceneItemId:placement.sceneItemId});
   undo.push(async()=>{Object.assign(placement,await createFeed(entry.sceneUuid,placement.sourceUuid,placement.box,true))});
  }
  for(const finish of commit)finish();
  book.push(...fresh);
 }catch{
  let failed=false;
  for(const revert of undo.reverse())try{await revert()}catch{failed=true}
  const left:Entry[]=[];
  for(const e of fresh.reverse()){
   try{await peer.call('RemoveScene',{sceneUuid:e.sceneUuid})}
   catch{left.push(e)}
  }
  book.push(...left);
  if(failed||left.length)throw Error('rollback_incomplete');
  throw Error(step==='load'?'look_not_loading':'obs_'+step+'_failed');
 }
}
