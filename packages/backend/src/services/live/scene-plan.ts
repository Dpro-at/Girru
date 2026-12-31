import type {Obs} from './obs.js';
import {transform,type Overlay} from './overlay.js';

type Peer=Pick<Obs,'call'>;
type Entry={sceneUuid:string;inputUuid?:string;kind:string};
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
 let step='create';
 try{
  for(const [kind,page] of pages){
   const existing=book.find(e=>e.kind===kind&&scenes.some((s:Entry)=>s.sceneUuid===e.sceneUuid));
   if(existing){
    if(!existing.inputUuid)throw Error('incomplete');
    step='renew';
    await peer.call('SetInputSettings',{inputUuid:existing.inputUuid,inputSettings:{url:page.url},overlay:true});
    continue;
   }
   step='create';
   const {sceneUuid}=await peer.call('CreateScene',{sceneName:'Girru · '+kind});
   if(!sceneUuid)throw Error('missing UUID');
   const entry:Entry={kind,sceneUuid};fresh.push(entry);
   step='place';
   if(!page.view.privacy)for(const slot of ['screen','camera'] as const){
    const box=page.view[slot],sourceUuid=feeds[slot];
    if(!box||!sourceUuid)continue;
    const {sceneItemId}=await peer.call('CreateSceneItem',{sceneUuid,sourceUuid});
    await peer.call('SetSceneItemTransform',{sceneUuid,sceneItemId,sceneItemTransform:transform(box,1)});
   }
   step='browser';
   const {inputUuid}=await peer.call('CreateInput',{sceneUuid,inputName:'Girru · '+sceneUuid,inputKind:'browser_source',inputSettings:{url:page.url,width:page.view.width,height:page.view.height,shutdown:false}});
   if(!inputUuid)throw Error('missing browser UUID');
   entry.inputUuid=inputUuid;
  }
  step='load';
  await Promise.all([...pages.values()].map(p=>p.waitForLoad()));
  book.push(...fresh);
 }catch{
  const left:Entry[]=[];
  for(const e of fresh.reverse()){
   try{await peer.call('RemoveScene',{sceneUuid:e.sceneUuid})}
   catch{left.push(e)}
  }
  book.push(...left);
  if(left.length)throw Error('rollback_incomplete');
  throw Error(step==='load'?'look_not_loading':'obs_'+step+'_failed');
 }
}
