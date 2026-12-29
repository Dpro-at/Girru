import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import type {SessionClient} from './session';
import {UiIcon} from './ui-icons';
import {allowedPlanner} from './content-planner-contract.js';
import {hostAppResponse} from './store-host-app-contract.js';
import {tr} from './i18n';
type State={installed:boolean;enabled:boolean;ready:boolean;needsRestart:boolean;clientHash:string|null};
type AppMount={update:(props:unknown)=>void;unmount:()=>void};
const base='/api/store/apps/content-planner/';
/** Content Planner's page comes with the Store app. The page may ask only for the planner's own routes. */
export function StoreContentPlannerView({client,active,sidebarSlot,onBack,onOpenStore}:{client:SessionClient;active:boolean;sidebarSlot?:HTMLElement|null;onBack:()=>void;onOpenStore:()=>void}){
 const session=useSyncExternalStore(client.subscribe,client.getSnapshot,client.getSnapshot),owner=session.user?.id;
 const [state,setState]=useState<State|null>(null),[failed,setFailed]=useState(false),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),node=useRef<HTMLDivElement>(null),mounted=useRef<{app:AppMount;client:unknown}|null>(null),now=useRef({active,sidebarSlot});
 now.current={active,sidebarSlot};
 useEffect(()=>{if(!active)return;let live=true;const read=async()=>{try{const r=await client.request({method:'GET',path:base+'status'} as never),v=hostAppResponse(base+'status',r.status,r.body);if(!live)return;if(r.status!==200)throw Error('unavailable');setState(v);}catch{if(live)setState(s=>s);}};void read();const timer=setInterval(()=>void read(),5000);return()=>{live=false;clearInterval(timer);};},[client,active,session.epoch,owner]);
 const usable=!!(state?.installed&&state.enabled&&state.ready&&!state.needsRestart&&state.clientHash)&&!failed;
 useEffect(()=>{if(!usable||!node.current)return;let closed=false;const epoch=session.epoch;
  const current=()=>{const s=client.getSnapshot();return !closed&&s.phase==='authenticated'&&s.user?.role==='owner'&&s.user.id===owner&&s.epoch===epoch;};
  const port=Object.freeze({request:async(r:{method:string;path:string;body?:unknown},signal?:AbortSignal)=>{if(!current()||!allowedPlanner(r.method,r.path,r.body))throw Error('This request is outside the planner.');return client.request({method:r.method,path:r.path,...(r.body===undefined?{}:{body:r.body})} as never,signal);}});
  const css=document.createElement('link');css.rel='stylesheet';css.href='/store-apps/content-planner/client.css';document.head.append(css);
  const url='/store-apps/content-planner/client.js?v='+state!.clientHash;
  void import(/* @vite-ignore */ /* webpackIgnore: true */ url).then(m=>{if(!current()||!node.current)return;if(typeof m.mount!=='function')throw Error('Invalid page.');mounted.current={app:m.mount(node.current,{client:port,...now.current}),client:port};}).catch(()=>{if(!closed)setFailed(true);});
  return()=>{closed=true;const m=mounted.current;mounted.current=null;css.remove();if(m)queueMicrotask(()=>m.app.unmount());};
 },[client,usable,state?.clientHash,session.epoch,owner]);
 // The planner stays as it was when another section is open; only its sidebar comes and goes.
 useEffect(()=>{const m=mounted.current;m?.app.update({client:m.client,active,sidebarSlot});},[active,sidebarSlot]);
 const enable=async()=>{setBusy(true);try{const r=await client.request({method:'POST',path:base+'activation',body:{enabled:true}} as never),v=hostAppResponse(base+'activation',r.status,r.body);if(r.status!==200)throw Error('unavailable');setNotice(v.restart==='auto'?tr('store.girruIsStartingAgain'):tr('store.restartGirruToFinish'));setState(s=>s?{...s,enabled:true,needsRestart:true}:s);}catch{setNotice(tr('store.plannerCouldNotBeTurnedOn'));}finally{setBusy(false);}};
 if(usable)return <div ref={node} className="store-app-renderer"/>;
 return <div className="apps-empty"><UiIcon name="calendar" size={28}/><h3>{failed?tr('store.plannerIsUnavailable'):!state?tr('store.readingPlanner'):!state.installed?tr('store.getPlanner'):!state.enabled?tr('store.plannerIsTurnedOff'):state.needsRestart?tr('store.restartGirruToFinish2'):tr('store.plannerIsUnavailable')}</h3><p role={notice?'status':undefined}>{notice||tr('store.plannerInOneSentence')}</p>{state?.installed&&!state.enabled?<button className="primary" disabled={busy} onClick={()=>void enable()}>{tr('store.turnOnPlanner')}</button>:failed?<button className="primary" onClick={()=>setFailed(false)}>{tr('store.tryAgain')}</button>:<button className="primary" onClick={onOpenStore}>{tr('store.openInStore')}</button>}<button onClick={onBack}>{tr('store.backToApps')}</button></div>;
}
