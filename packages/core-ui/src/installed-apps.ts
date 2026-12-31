import {useEffect,useState} from 'react';
import type {SessionClient} from './session';
/** The ids of the apps added to Girru (`app:seo`, `app:content-planner`…), read again when the window comes back or an app is added or removed. */
export function useInstalledApps(client:SessionClient,owner:boolean,refresh?:unknown):ReadonlySet<string>{
 const [ids,setIds]=useState<ReadonlySet<string>>(new Set());
 useEffect(()=>{if(!owner){setIds(new Set());return;}let live=true;
  const load=async()=>{try{const r=await client.request({method:'GET',path:'/api/apps'} as never);if(live&&r.status===200)setIds(new Set(((r.body as {items?:{id:string}[]}).items??[]).map(x=>x.id)));}catch{/* what was read before stays */}};
  void load();window.addEventListener('focus',load);window.addEventListener('girru:apps-changed',load);
  return()=>{live=false;window.removeEventListener('focus',load);window.removeEventListener('girru:apps-changed',load);};
 },[client,owner,refresh]);
 return ids;
}
