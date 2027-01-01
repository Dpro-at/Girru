import {useState,useRef,useEffect} from 'react';
import {tr} from './i18n';
import {IconPick} from './IconPick';
import {UiIcon} from './ui-icons';
import type {SessionClient} from './session';
import {liveRequest} from './genvr-live';
import {UnlockSheet} from './companies';
import {SetupSheet,useTouchId} from './VaultSection';
const program='OBS Studio';
// Device and window names keep their own order inside an Arabic page.
const apart=(name:string)=>`\u2068${name}\u2069`;
const mark=<svg width="20" height="20" fill="currentColor" role="img" viewBox="0 0 24 24"><title>{program}</title><path d="M12,24C5.383,24,0,18.617,0,12S5.383,0,12,0s12,5.383,12,12S18.617,24,12,24z M12,1.109 C5.995,1.109,1.11,5.995,1.11,12C1.11,18.005,5.995,22.89,12,22.89S22.89,18.005,22.89,12C22.89,5.995,18.005,1.109,12,1.109z M6.182,5.99c0.352-1.698,1.503-3.229,3.05-3.996c-0.269,0.273-0.595,0.483-0.844,0.78c-1.02,1.1-1.48,2.692-1.199,4.156 c0.355,2.235,2.455,4.06,4.732,4.028c1.765,0.079,3.485-0.937,4.348-2.468c1.848,0.063,3.645,1.017,4.7,2.548 c0.54,0.799,0.962,1.736,0.991,2.711c-0.342-1.295-1.202-2.446-2.375-3.095c-1.135-0.639-2.529-0.802-3.772-0.425 c-1.56,0.448-2.849,1.723-3.293,3.293c-0.377,1.25-0.216,2.628,0.377,3.772c-0.825,1.429-2.315,2.449-3.932,2.756 c-1.244,0.261-2.551,0.059-3.709-0.464c1.036,0.302,2.161,0.355,3.191-0.011c1.381-0.457,2.522-1.567,3.024-2.935 c0.556-1.49,0.345-3.261-0.591-4.54c-0.7-1.007-1.803-1.717-3.002-1.969c-0.38-0.068-0.764-0.098-1.148-0.134 c-0.611-1.231-0.834-2.66-0.528-3.996L6.182,5.99z"/></svg>;
type Slot='screen'|'camera'|'mic';
const slotIcon={screen:'device-desktop',camera:'meeting-camera',mic:'mic'} as const;
type Found={id:string;name:string;slot:Slot;type?:'display'|'window'|'system';gone?:boolean};
type Picks={camera?:string;mic?:string;screens?:string[]};
/** Red LIVE while viewers see it, a quiet REC while only this computer records: never the same sign for both. */
function OnAir({onAir,since}:{onAir:boolean;since?:number}){
 const [now,tick]=useState(Date.now());
 useEffect(()=>{const t=setInterval(()=>tick(Date.now()),1000);return ()=>clearInterval(t)},[]);
 const s=Math.max(0,Math.floor((now-(since??now))/1000)),two=(n:number)=>String(n).padStart(2,'0');
 return <span className={onAir?'live-sign on-air':'live-sign'} title={tr(onAir?'genvr.obsOnAirHint':'genvr.obsRecHint')}><UiIcon name={onAir?'broadcast':'record'} size={15}/><b>{tr(onAir?'genvr.obsLive':'genvr.obsRecBadge')}</b><time dir="ltr">{`${s>=3600?Math.floor(s/3600)+':':''}${two(Math.floor(s/60)%60)}:${two(s%60)}`}</time></span>;
}
type Report={preview?:boolean;/** A saved look viewers do not see yet. */newer?:number;others?:{id:string;name:string;mic:boolean;on:boolean}[];selected?:Picks&{shown?:string[]};since?:number;sound?:boolean;state:string;applied:string;scene:string;recording:boolean;onAir:boolean;muted:boolean;remembered?:boolean;vault?:'open'|'locked'|'none';saved?:boolean;looking?:boolean;confirmation?:string;sources:Found[]};
const sceneIcon={Starting:'hourglass',Live:'broadcast',Guest:'users',Break:'pause',Ending:'flag'} as const;
type Intent='start'|'end'|'remove'|'record';
type Request={action:string;[key:string]:unknown};
type Props={client:SessionClient;demo:false|(()=>Promise<unknown>);id:string;bridge:{current:((action:string)=>unknown)|null};onScene:(s:string)=>void};
export function LiveObs({bridge,onScene,id,client,demo}:Props){
 const [report,set]=useState<Report>({state:'closed',applied:'',onAir:false,recording:false,scene:'',muted:true,sources:[]});
 const [sources,choose]=useState<Picks>({});
 const [silentOk,leaveSilent]=useState(false);
 const [error,warn]=useState(''),[busy,wait]=useState(false);
 const [intent,confirm]=useState<Intent|null>(null),[proof,prove]=useState('');
 const dialog=useRef<HTMLDialogElement>(null),password=useRef<HTMLInputElement>(null);
 const [setup,configure]=useState(false),[open,show]=useState(false);
 const connected=report.state==='connected',applied=!!report.applied,covered=report.scene==='Privacy';
 const [version,versionOf]=useState<{id:string;name:string;revision:number}>();
 const [refresh,reload]=useState(0);
 const editing=connected&&(!applied||setup);
 useEffect(()=>{
  let stale=false;
  versionOf(undefined);
  if(open&&editing&&id)void liveRequest(client,'GET',id).then(row=>{if(!stale)versionOf({id,name:row.name,revision:row.revision})}).catch(()=>{if(!stale)warn(tr('genvr.obsSave'))});
  return ()=>{stale=true};
 },[open,editing,id,client,refresh]);
 const [gate,guard]=useState<'unlock'|'setup'|null>(null),[other,change]=useState(false),touch=useTouchId();
 const typing=!report.saved||other||report.state==='wrong_password';
 const running=useRef(false),covers=useRef(0),reading=useRef<Promise<unknown>|undefined>(undefined);
 function panel(){show(true);if(!dialog.current?.open)dialog.current?.showModal()}
 /** The password is typed once: a kept one connects by itself, a locked Vault is opened first. */
 async function start(){
  panel();
  const now=await call({action:'status'});
  if(now&&now.state==='closed'&&now.saved)await link();
 }
 async function link(){
  const value=password.current?.value;
  if(password.current)password.current.value='';
  if(!value&&report.state==='needs_password'&&report.saved&&report.vault==='locked'){vaultFirst('unlock');return}
  const next=await call({action:'connect',...(value?{password:value}:{})});
  if(next?.state==='connected')change(false);
 }
 /** The Vault's own window comes alone; this one closes for it and comes back after it. */
 function vaultFirst(kind:'unlock'|'setup'){dialog.current?.close();guard(kind)}
 async function afterVault(){
  guard(null);panel();
  if(!connected)await call({action:'connect'});else await call({action:'status'});
 }
 async function call(body:Request){
  const poll=body.action==='status',cover=body.action==='operator'&&body.button==='cover';
  // Cover never waits for anything, and a press made before it does not undo it.
  const turn=cover?++covers.current:covers.current;
  // A press never gets lost because the page is just reading the state.
  if(!poll&&!cover&&reading.current)await reading.current;
  if(turn!==covers.current)return;
  if(running.current&&!cover){if(!poll)warn(tr('genvr.obsFail'));return}
  if(!cover)running.current=true;
  let read=()=>{};
  if(poll)reading.current=new Promise<void>(done=>{read=done});
  if(!poll&&!cover)wait(true);
  if(!poll)warn('');
  try{
   const r=await client.request({method:'POST',path:'/api/genvr/obs',body} as never);
   if(r.status!==200){
    const reason=(r.body as {code?:string})?.code;
    if(reason==='version_changed'&&body.action==='apply'){
     reload(n=>n+1);
     warn(tr('genvr.obsRevision'));
     return;
    }
    if(!poll)warn(reason==='stream_unsure'?tr('genvr.obsUnsure'):reason==='sound_not_covered'?tr('genvr.obsSoundLeft'):reason==='stream_not_started'?tr('genvr.obsNotStarted'):reason==='vault_locked'?tr('genvr.obsVault'):reason==='look_not_loading'?tr('genvr.obsNoLoad'):reason==='canvas_size'?tr('genvr.obsCanvas'):reason==='version_changed'?tr('genvr.obsSave'):reason==='choose_scene'&&covered?tr('genvr.obsCovered'):tr('genvr.obsFail'));
    return;
   }
   const next=r.body as Report;
   if(turn!==covers.current)return next;
   if(body.action==='connect'||(poll&&!connected))choose({camera:next.selected?.camera,mic:next.selected?.mic,screens:next.selected?.screens});
   set(next);
   if(body.action==='apply')configure(false);
   if(body.action==='scene'&&typeof body.scene==='string')onScene(body.scene);
   if(body.action==='operator'&&body.button==='cover')onScene('Privacy');
   return next;
  }catch{warn(tr('genvr.obsFail'))}
  finally{if(!cover){running.current=false;if(poll){reading.current=undefined;read()}else wait(false)}}
 }
 useEffect(()=>{
  if(!open&&!connected)return;
  // While he chooses, Girru keeps reading the computer's devices, so a new one appears by itself.
  const ask=()=>void call({action:'status',...(open&&editing&&!demo?{choosing:true}:{})});
  if(open&&editing)ask();
  const timer=setInterval(ask,2000);
  return ()=>clearInterval(timer);
 },[open,connected,editing,client]);
 useEffect(()=>{
  bridge.current=async action=>{
   if(action==='status'){const r=await call({action});if(!r)throw Error();return {state:r.state,applied:!!r.applied,onAir:r.onAir,covered:r.scene==='Privacy',recording:r.recording,microphone:r.selected?.mic?(r.muted?'closed':'open'):'none',newLook:!!r.newer,otherSounds:r.others?.filter(o=>o.on).length??0,screens:(r.selected?.screens??[]).map((s,i)=>({place:i+1,name:(d=>d?.type==='display'?d.name:`${d?.type==='window'?'window':'source'} ${i+1}`)(r.sources.find(x=>x.id===s)),shown:!!r.selected?.shown?.includes(s)})),simulation:!!demo}}
   if(typeof action==='string'&&/^show:[1-6](,[1-6])?$/.test(action)){
    const screens=action.slice(5).split(',').map(n=>report.selected?.screens?.[Number(n)-1]);
    if(!id||screens.some(s=>!s)||!await call({action:'agent_show',id,screens}))throw Error(covered?'covered':'');
    return {requested:true};
   }
   if(typeof action==='string'&&/^program:(Starting|Live|Guest|Break|Ending)$/.test(action)){
    const scene=action.slice(8);
    if(!id||!await call({action:'agent_scene',scene,id}))throw Error(covered?'covered':'');
    onScene(scene);
    return {requested:true};
   }
   if(action==='cover'){if(!await call({action:'operator',button:'cover'}))throw Error();return {requested:true}}
   if(action!=='ask_apply'&&action!=='ask_remove')throw Error();
   configure(action==='ask_apply'&&!(applied&&report.newer));panel();
   if(action==='ask_remove'&&applied)await ask('remove');
   return {state:'pending_approval'};
  };
  return ()=>{bridge.current=null};
 });
 function worry(r:Report){const s=r.selected,gone=[...(s?.shown??[]),s?.camera,s?.mic].some(v=>v&&r.sources.find(x=>x.id===v)?.gone);return r.muted||!s?.mic||!s?.shown?.length||gone||!!r.others?.some(o=>o.on)}
 async function ask(value:Intent){
  const next=await call({action:'confirm',intent:value});
  if(!next?.confirmation)return;
  // A recording with nothing to warn about starts at once.
  if(value==='record'&&!worry(next)){await call({action:'execute',intent:value,confirmation:next.confirmation});return}
  prove(next.confirmation);confirm(value);
 }
 async function apply(){
  if(!version||version.id!==id){warn(tr('genvr.obsSave'));return}
  try{
   const has=(v?:string)=>!!v&&report.sources.some(s=>s.id===v&&!s.gone);
   const here={...(has(sources.camera)?{camera:sources.camera}:{}),...(has(sources.mic)?{mic:sources.mic}:{}),screens:(sources.screens??[]).filter(has)};
   const result=await call({action:'apply',id,revision:version.revision,...here});
   if(result&&!result.onAir&&!result.recording&&!result.scene)await call({action:'scene',scene:'Starting'});
  }catch{warn(tr('genvr.obsSave'))}
 }
 const dock=connected&&applied&&!intent&&!setup;
 useEffect(()=>{
  const el=dialog.current;
  if(!el||!open)return;
  if(dock&&el.matches(':modal')){el.close();el.show()}
  else if(!dock&&!el.matches(':modal')){el.close();el.showModal()}
 },[dock,open]);
 const active=connected&&(report.onAir||report.recording);
 useEffect(()=>{if(!active)leaveSilent(false)},[active]);
 const silent=active&&!!report.selected?.mic&&report.muted&&!covered&&!silentOk&&!report.others?.some(o=>o.mic&&o.on);
 const list=sources.screens??[],of=(v:string)=>report.sources.find(s=>s.id===v);
 const iconOf=(s?:Found)=>s?.type==='window'?'window' as const:'device-desktop' as const;
 const nameOf=(s?:Found)=>s?.type==='system'?tr('genvr.obsSystem'):s?.name?apart(s.name):tr('genvr.obsGone');
 const live=report.selected?.screens??[],shown=report.selected?.shown??[];
 /** One picture, or its neighbour beside it. */
 const pair=shown.length>1?shown:live.length>1?[shown[0]??live[0],live.find(v=>v!==(shown[0]??live[0]))!]:[];
 const say=(icon:Parameters<typeof UiIcon>[0]['name'],title:string,hint:string,warnIt=false,action?:React.ReactNode)=><div className={warnIt?'genvr-obs-row warn':'genvr-obs-row'} key={title+hint}><UiIcon name={icon} size={17}/><span><b>{title}</b><small>{hint}</small></span>{action??<UiIcon name={warnIt?'alert':'check'} size={15}/>}</div>;
 const heard=(o:{id:string;name:string;mic:boolean;on:boolean})=><button key={o.id} className="genvr-obs-sound" role="switch" disabled={covered} aria-checked={o.on} onClick={()=>void call({action:'other',id:o.id,on:!o.on})}><UiIcon name={o.mic?'mic':'speaker'} size={16}/><span>{apart(o.name)}<small>{tr('genvr.obsEverywhere')}</small></span><i/></button>;
 /** What viewers will see and hear, said before anything starts. */
 const picked=report.selected,cam=picked?.camera?of(picked.camera):undefined,mike=picked?.mic?of(picked.mic):undefined;
 const check=<div className="genvr-obs-check">
 {say('play',tr('genvr.obsFrom',{scene:report.scene||tr('genvr.obsNone')}),tr('genvr.obsFromHint'),!report.scene)}
 {shown.length?shown.map(v=>{const s=of(v),gone=!s||!!s.gone;return say(iconOf(s),nameOf(s),tr(gone?'genvr.obsGone':'genvr.obsShown'),gone)}):say('device-desktop',tr('genvr.obsNoShown'),tr('genvr.obsNoShownHint'),true)}
 {picked?.camera&&say('meeting-camera',nameOf(cam),tr(!cam||cam.gone?'genvr.obsGone':'genvr.obsCam'),!cam||!!cam.gone)}
 {!picked?.mic?say('mic-off',tr('genvr.obsMicNone'),tr('genvr.obsSilent'),true):!mike||mike.gone?say('mic-off',nameOf(mike),tr('genvr.obsGone'),true):report.muted?say('mic-off',tr('genvr.obsSilentHint'),tr('genvr.obsSilent'),true,<button onClick={e=>{if(e.nativeEvent.isTrusted)void call({action:'operator',button:'unmute'})}}><UiIcon name="mic" size={14}/>{tr('genvr.obsOpenMic')}</button>):say('mic',mike.name,tr('genvr.obsHeard'))}
 {report.sound!==undefined&&say('speaker',tr('genvr.obsSound'),tr(report.sound?'genvr.obsSoundHint':'genvr.obsSoundOff'))}
 {report.others?.map(heard)}
 {intent==='start'&&<div className="genvr-obs-row">{mark}<span><b>{tr('genvr.obsAccount')}</b><small>{tr('genvr.obsAccountHint')}</small></span></div>}
 </div>;
 /** Outside every disabled group: covering must work while something else is still running. */
 const shield=<button disabled={busy&&covered} onClick={()=>void call(covered?{action:'scene',scene:'Live'}:{action:'operator',button:'cover'})}><UiIcon name={covered?'eye':'shield'} size={15}/>{covered?tr('genvr.obsReveal'):tr('genvr.obsCover')}</button>;
 const main=!connected?tr('genvr.obsLink'):report.onAir?tr('genvr.obsAir'):!applied?tr('genvr.obsPut'):tr('genvr.obsPanel');
 return <>
 <button className={active?"genvr-obs-trigger active":"genvr-obs-trigger"} aria-label={active?`${tr(report.onAir?'genvr.obsAir':'genvr.obsRec')} · ${tr('genvr.obsPanel')}`:undefined} onClick={()=>void start()}>{mark}{active?<OnAir onAir={report.onAir} since={report.since}/>:demo?tr('genvr.obsDemo'):dock?(report.onAir?tr('genvr.obsAir'):tr('genvr.obsPanel')):main}</button>
 <dialog ref={dialog} className={dock?"genvr-obs dock":"genvr-obs"} onClose={()=>{if(dialog.current?.open)return;show(false);confirm(null);if(password.current)password.current.value=''}}>
 <header><b>{mark} {active&&dock?<OnAir onAir={report.onAir} since={report.since}/>:main}</b><button aria-label={tr('genvr.obsClose')} onClick={()=>dialog.current?.close()}><UiIcon name="close" size={15}/></button></header>
 {demo&&<p>{tr('genvr.obsNotice')}</p>}
 {error&&<p role="alert">{error}</p>}
 {connected&&!intent&&report.remembered===false&&<div className="genvr-obs-keep"><p className="fine-print" role="status">{report.vault==='none'?tr('genvr.obsNoVault'):tr('genvr.obsVault')}</p>
 {report.vault&&report.vault!=='open'&&<button onClick={()=>vaultFirst(report.vault==='none'?'setup':'unlock')}><UiIcon name="lock" size={14}/>{report.vault==='none'?tr('vault.setUp'):tr('model-providers.unlockVault')}</button>}</div>}
 {silent&&!intent&&<div className="genvr-obs-silent" role="alert"><UiIcon name="mic-off" size={18}/><span><b>{tr('genvr.obsSilent')}</b><small>{tr('genvr.obsSilentHint')}</small></span>
 <button onClick={()=>leaveSilent(true)}><UiIcon name="mic-off" size={14}/>{tr('genvr.obsLeave')}</button><button className="primary" onClick={e=>{if(e.nativeEvent.isTrusted)void call({action:'operator',button:'unmute'})}}><UiIcon name="mic" size={14}/>{tr('genvr.obsOpenMic')}</button></div>}
 {!connected?<fieldset disabled={busy}><p>{tr('genvr.obsSetup')}</p>
 {report.state==='closed'&&applied&&<p role="alert">{tr('genvr.obsDisconnect')}</p>}
 {report.state!=='closed'&&<p role="status">{report.state==='wrong_password'?tr('genvr.obsWrong'):report.state==='no_password'?tr('genvr.obsAuth'):report.state==='server_off'?tr('genvr.obsOffline'):report.saved?tr('genvr.obsKept'):tr('genvr.obsOnce')}</p>}
 {report.preview&&<p className="fine-print">{tr('genvr.obsPreview')}</p>}
 {!demo&&report.state==='closed'&&<p className="fine-print">{report.saved?tr('genvr.obsKept'):tr('genvr.obsOnce')}</p>}
 {!demo&&typing&&<label>{tr('genvr.obsPassword')}<input type="password" autoComplete="off" maxLength={256} ref={password}/></label>}
 <button className="primary" onClick={()=>void link()}><UiIcon name="link" size={15}/>{demo?tr('genvr.obsConnect'):tr('genvr.obsLink')}</button>
 {!demo&&!typing&&<button onClick={()=>change(true)}><UiIcon name="key" size={15}/>{tr('genvr.obsOther')}</button>}</fieldset>:
 intent?<fieldset disabled={busy}><p>{intent==='remove'?tr('genvr.obsDelete'):intent==='start'?tr('genvr.obsReady'):intent==='record'?tr('genvr.obsReadyRec'):tr('genvr.obsEnd')}</p>
 {(intent==='start'||intent==='record')&&check}
 <button onClick={()=>confirm(null)}><UiIcon name="close" size={15}/>{tr('genvr.obsCancel')}</button>
 <button className="primary" onClick={e=>{if(!e.nativeEvent.isTrusted)return;if(intent==='start'||intent==='record')leaveSilent(report.muted);void call({action:'execute',intent,confirmation:proof});confirm(null)}}><UiIcon name={intent==='start'?'broadcast':intent==='record'?'record':intent==='end'?'stop':'trash'} size={15}/>{tr(intent==='start'?'genvr.obsStart':intent==='record'?'genvr.obsRec':'genvr.obsConfirm')}</button></fieldset>:
 !applied||setup?<fieldset disabled={busy}><p>{tr('genvr.obsInputs')}</p>
 <h4>{tr('genvr.obsScreens')}</h4>
 {list.map((v,i)=>{const s=of(v),gone=!s||s.gone;return <div className="genvr-obs-row" key={v}><UiIcon name={iconOf(s)} size={17}/><span><b>{nameOf(s)}</b>{(gone||i===0&&list.length>1)&&<small>{tr(gone?'genvr.obsGone':'genvr.obsFirst')}</small>}</span>
 <button aria-label={`${tr('genvr.obsTakeOut')}: ${nameOf(s)}`} title={tr('genvr.obsTakeOut')} onClick={()=>choose({...sources,screens:list.filter(x=>x!==v)})}><UiIcon name="close" size={14}/></button></div>})}
 {list.length<6&&report.sources.some(s=>s.slot==='screen'&&!s.gone&&!list.includes(s.id))&&<IconPick add label={tr('genvr.obsAdd')} value="" onPick={v=>choose({...sources,screens:[...list,v]})} options={report.sources.filter(s=>s.slot==='screen'&&!s.gone&&!list.includes(s.id)).map(s=>({value:s.id,name:nameOf(s),icon:iconOf(s)}))}/>}
 {!report.sources.some(s=>s.slot==='screen')&&!demo&&<small>{tr(report.looking?'genvr.obsLooking':'genvr.obsNoScreen')}</small>}
 {(['camera','mic'] as const).map(slot=><label key={slot}><span className="genvr-obs-name"><UiIcon name={slotIcon[slot]} size={17}/>{slot==='camera'?tr('genvr.obsCam'):tr('genvr.obsMic')}</span>
 <IconPick label={slot==='camera'?tr('genvr.obsCam'):tr('genvr.obsMic')} value={sources[slot]||''} onPick={v=>choose({...sources,[slot]:v||undefined})}
  options={[{value:'',name:tr('genvr.obsNone'),icon:'close'},...report.sources.filter(s=>s.slot===slot).map(s=>({value:s.id,name:s.gone?`${apart(s.name)} · ${tr('genvr.obsGone')}`:apart(s.name),icon:slotIcon[slot]}))]}/>
 {!report.sources.some(s=>s.slot===slot)&&!demo&&<small>{report.looking?tr('genvr.obsLooking'):tr(slot==='camera'?'genvr.obsNoCam':'genvr.obsNoMic')}</small>}</label>)}
 {!demo&&sources.mic&&<p className="fine-print">{tr('genvr.obsMicClosed')}</p>}
 <p>{version?version.name+' · v'+version.revision:tr('genvr.obsSave')}</p>
 <p className="fine-print">{[...Object.keys(sceneIcon),'Privacy'].join(' · ')}</p>
 <button className="primary" disabled={!version||version.id!==id} onClick={()=>void apply()}><UiIcon name="arrow-up" size={15}/>{demo?tr('genvr.obsApply'):tr('genvr.obsPut')}</button>
 {applied&&<button onClick={()=>configure(false)}><UiIcon name="close" size={15}/>{tr('genvr.obsCancel')}</button>}</fieldset>:
 <><fieldset disabled={busy}>
 {report.newer&&<div className="genvr-obs-keep"><p role="status">{tr('genvr.obsOldLook')}</p>
 <button onClick={()=>void call({action:'update',id:report.applied.split('@')[0],revision:report.newer})}><UiIcon name="arrow-up" size={15}/>{tr('genvr.obsNewLook')}</button></div>}
 <h3 aria-live="polite">{report.scene||tr('genvr.obsChoose')}</h3>
 {live.length>0&&<><h4>{tr('genvr.obsShown')}</h4><div className="genvr-obs-shown">
 {live.map(v=>{const s=of(v),on=shown.length===1&&shown[0]===v;return <button key={v} aria-pressed={on} disabled={covered} onClick={()=>void call({action:'show',screens:[v]})}><UiIcon name={iconOf(s)} size={16}/><span>{nameOf(s)}{s?.gone&&<small>{tr('genvr.obsGone')}</small>}</span>{on&&<UiIcon name="check" size={14}/>}</button>})}
 {pair.length===2&&<button aria-pressed={shown.length===2} disabled={covered} onClick={()=>void call({action:'show',screens:pair})}><UiIcon name="split" size={16}/><span>{tr('genvr.obsPair')}<small>{pair.map(v=>nameOf(of(v))).join(' · ')}</small></span>{shown.length===2&&<UiIcon name="check" size={14}/>}</button>}</div></>}
 {report.sound!==undefined&&<button className="genvr-obs-sound" role="switch" disabled={covered} aria-checked={report.sound} onClick={()=>void call({action:'operator',button:report.sound?'sound_off':'sound_on'})}><UiIcon name="speaker" size={16}/><span>{tr('genvr.obsSound')}<small>{tr('genvr.obsSoundHint')}</small></span><i/></button>}
 {!!report.others?.length&&<><h4>{tr('genvr.obsOthers')}</h4>{report.others.map(heard)}</>}
 <section>{(['Starting','Live','Guest','Break','Ending'] as const).map(s=><button disabled={covered} key={s} aria-pressed={report.scene===s} onClick={()=>void call({action:'scene',scene:s})}><UiIcon name={sceneIcon[s]} size={15}/>{s}</button>)}</section>
 </fieldset><section>
 {shield}
 <button disabled={busy||!report.selected?.mic||covered&&report.muted} onClick={()=>void call({action:'operator',button:report.muted?'unmute':'mute'})}><UiIcon name={report.muted?'mic':'mic-off'} size={15}/>{report.muted?tr('genvr.obsUnmute'):tr('genvr.obsMute')}</button>
 <button disabled={busy} onClick={()=>void(report.recording?call({action:'operator',button:'stop_record'}):ask('record'))}><UiIcon name={report.recording?'stop':'record'} size={15}/>{demo?(report.recording?tr('genvr.obsStop'):tr('genvr.obsRecord')):report.recording?tr('genvr.obsStopRec'):tr('genvr.obsRec')}</button>
 </section><fieldset disabled={busy}><section>
 <button onClick={()=>configure(true)}><UiIcon name="sliders" size={15}/>{tr('genvr.obsInputs')}</button>
 {demo&&<button onClick={()=>{void demo().then(()=>call({action:'status'}))}}>{tr('genvr.obsLost')}</button>}
 <button disabled={report.onAir||report.recording} onClick={()=>void ask('remove')}><UiIcon name="trash" size={15}/>{demo?tr('genvr.obsRemove'):tr('genvr.obsDelete')}</button>
 {!demo&&<button disabled={!report.onAir&&(!report.scene||covered)} className="primary" onClick={()=>void ask(report.onAir?'end':'start')}><UiIcon name={report.onAir?'stop':'broadcast'} size={15}/>{report.onAir?tr('genvr.obsEnd'):tr('genvr.obsStart')}</button>}
 </section></fieldset>
 </>}
 {active&&applied&&!covered&&(!!intent||setup)&&<section>{shield}</section>}
 </dialog>
 {gate==='unlock'&&<UnlockSheet client={client} name="OBS" onClose={()=>{guard(null);panel()}} onDone={()=>void afterVault()}/>}
 {gate==='setup'&&<SetupSheet client={client} touchAvailable={touch.available} onDone={()=>{}} onClose={()=>void afterVault()}/>}</>
}
