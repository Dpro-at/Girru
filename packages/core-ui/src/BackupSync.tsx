import {useCallback,useEffect,useRef,useState} from 'react';
import type {SessionClient} from './session';
import {UiIcon} from './ui-icons';
import {ContextMenu,Sheet,useMenu} from './desktop-ui';
import {backupWhen,lastSyncWords,SYNC_CHANGED_EVENT} from './SettingsBackups';
import type {SyncStatus} from './SettingsBackups';
import {UnlockSheet} from './SettingsDatabase';
export type {SyncStatus};

export type SyncOrigin={computer:string;instance:string};
type PlaceBackup={id:string;createdAt:string;origin:SyncOrigin|null};
export type SyncResult={result:'off'|'up-to-date'|'standby'}|{result:'other-active';computer:string;at:string;lastSyncAt:string|null;stale:boolean}|{result:'other-unreachable';computer:string;lastSyncAt:string|null}|{result:'sent';backupId:string}|{result:'brought';backupId:string;from:SyncOrigin|null;undoId:string;restarting:boolean}|{result:'both-changed';there:PlaceBackup|null;here:{computer:string}};

const lower=(t:string)=>t.charAt(0).toLowerCase()+t.slice(1);
/** Read the sync once, again every 5 minutes and when the window comes back. */
export function useSyncStatus(client:SessionClient,enabled:boolean){
 const [s,setS]=useState<SyncStatus|null>(null);
 const load=useCallback(async()=>{const r=await client.request({method:'GET',path:'/api/backups/sync'});if(r.status===200)setS(r.body as SyncStatus);},[client]);
 useEffect(()=>{
  if(!enabled){setS(null);return;}
  let stopped=false;const look=()=>{if(!stopped)void load().catch(()=>{});};
  look();const t=window.setInterval(look,300_000);window.addEventListener('focus',look);window.addEventListener(SYNC_CHANGED_EVENT,look);
  return()=>{stopped=true;window.clearInterval(t);window.removeEventListener('focus',look);window.removeEventListener(SYNC_CHANGED_EVENT,look);};
 },[enabled,load]);
 return [s,load] as const;
}

/**
 * Board SB1: the refresh button beside Memory helper. It shows only while a place
 * syncs. One press brings the latest if another computer sent newer data, or sends
 * this computer's. Hover says when and from which computer; a yellow dot means the
 * place could not be reached. When both changed, the owner chooses (board SB3b).
 */
export function FooterSyncButton({client,onOpenBackups}:{client:SessionClient;onOpenBackups:()=>void}){
 const [s,load]=useSyncStatus(client,true);
 const [move,setMove]=useState<null|{computer:string;lastSyncAt:string|null;unreachable:boolean}>(null),asked=useRef('');
 const [busy,setBusy]=useState(false),[said,setSaid]=useState(''),[choose,setChoose]=useState<{there:PlaceBackup|null}|null>(null),[restarting,setRestarting]=useState<null|{from:string;restarting:boolean}>(null);
 const {menu,at,close}=useMenu();
 useEffect(()=>{if(!said)return;const t=window.setTimeout(()=>setSaid(''),6000);return()=>window.clearTimeout(t);},[said]);
 // SB3a: when another computer works, ask once each time Girru opens (not after Not now).
 useEffect(()=>{const o=s?.otherActive;if(!o||s?.standby||asked.current===o.computer+o.at.slice(0,10))return;asked.current=o.computer+o.at.slice(0,10);setMove({computer:o.computer,lastSyncAt:o.lastSyncAt,unreachable:o.stale});},[s?.otherActive?.computer,s?.standby]);
 const sync=async(keep?:'here'|'there',moveBody?:{move:true;force?:true}|{standby:true})=>{
  if(busy)return;setBusy(true);setSaid('');
  try{
   const r=await client.request({method:'POST',path:'/api/backups/sync',body:moveBody??(keep?{keep}:{})});
   if(moveBody&&'standby' in moveBody){setMove(null);setSaid('Working on its own');return;}
   if(r.status!==200){setSaid((r.body as {error?:string})?.error??'The sync did not work.');return;}
   const x=r.body as SyncResult;
   if(x.result==='both-changed'){setMove(null);setChoose({there:x.there});return;}
   if(x.result==='other-active'){setMove({computer:x.computer,lastSyncAt:x.lastSyncAt,unreachable:x.stale});return;}
   if(x.result==='other-unreachable'){setMove({computer:x.computer,lastSyncAt:x.lastSyncAt,unreachable:true});return;}
   setChoose(null);setMove(null);
   if(x.result==='standby'){setSaid('Not syncing (Not now)');return;}
   if(x.result==='brought'){setRestarting({from:x.from?.computer??'your other computer',restarting:x.restarting});return;}
   setSaid(moveBody?'Work moved here':x.result==='sent'?'Synced':'Up to date');
  }catch{setSaid('The sync did not work.');}
  finally{setBusy(false);void load().catch(()=>{});}
 };
 if(!s?.place)return null;
 const o=s.otherActive;
 const tip=o?`${o.computer} is working on your Girru · press to move work here`:s.standby?'This computer works on its own (Not now) · press to move work here':s.error?`Sync: ${s.place.label} could not be reached (${s.error.message}). Press to try again.`
  :s.newer&&!s.newer.bothChanged?`Sync now: newer data from ${s.newer.origin?.computer??'another computer'} is waiting · ${lastSyncWords(s)}`
  :`Sync now: brings the latest if there is one, or sends this computer’s, and tells your other computers to sync · ${lastSyncWords(s)}`;
 return <>
  <button type="button" className="status-item footer-sync" data-busy={busy||s.running||undefined} title={tip} aria-label={tip} onClick={()=>{if(o||s.standby){setMove({computer:o?.computer??'your other computer',lastSyncAt:o?.lastSyncAt??null,unreachable:!!o?.stale});return;}void sync();}}
   onContextMenu={e=>{e.stopPropagation();at(e,[{label:'Sync now',icon:'refresh',run:()=>void sync()},'sep',{label:'Sync settings…',icon:'gear',run:onOpenBackups}]);}}>
   <UiIcon name="refresh" size={13}/>{said&&<span role="status">{said}</span>}{(s.error||s.newer||o)&&<span className={s.error?'footer-warn-dot':'footer-new-dot'} aria-hidden="true"/>}
  </button>
  <ContextMenu menu={menu} onClose={close}/>
  {move&&!choose&&<MoveWorkSheet {...move} busy={busy} onMove={force=>void sync(undefined,force?{move:true,force:true}:{move:true})} onNotNow={()=>void sync(undefined,{standby:true})}/>}
  {choose&&<BothChangedSheet there={choose.there} here={s.thisComputer} busy={busy} onKeep={k=>void sync(k)} onClose={()=>setChoose(null)}/>}
  {restarting&&<Sheet title={`Bringing your data from ${restarting.from}`} onClose={()=>setRestarting(null)}><p>{restarting.restarting?'Girru backs up this computer first, puts the synced data in place and starts again. Then you sign in again.':'Girru puts the synced data in place the next time it starts. Start Girru again to finish.'}</p></Sheet>}
 </>;
}

/** Board SB3b: both computers changed. One choice; the other is kept as a backup, so nothing is lost. */
export function BothChangedSheet({there,here,busy,onKeep,onClose}:{there:PlaceBackup|null;here:string;busy:boolean;onKeep:(k:'here'|'there')=>void;onClose:()=>void}){
 const [pick,setPick]=useState<'here'|'there'>('here');
 const other=there?.origin?.computer??'Your other computer';
 return <Sheet title="Both computers changed" onClose={onClose} actions={<><button type="button" onClick={onClose}>Not now</button><button type="button" className="primary" disabled={busy} onClick={()=>onKeep(pick)}>{busy?'Syncing…':pick==='here'?'Keep this computer':`Keep ${other}`}</button></>}>
  <p>Which one do you want to keep working with? The other is kept as a backup in Settings › Backups.</p>
  <div className="sync-choice" role="radiogroup" aria-label="Keep">
   <button type="button" role="radio" aria-checked={pick==='here'} onClick={()=>setPick('here')}><strong>This computer</strong><small>{here}</small></button>
   <button type="button" role="radio" aria-checked={pick==='there'} onClick={()=>setPick('there')}><strong>{other}</strong><small>{there?`Sent ${lower(backupWhen(there.createdAt))}`:''}</small></button>
  </div>
 </Sheet>;
}

/** SB2: fired by the join screen the moment the other computer says Allow. */
export const COMPUTER_JOINED_EVENT='girru:computer-joined';
type JoinFrom={deviceId:string;label:string};
type JoinStep={from:JoinFrom;phase:'bringing'|'waiting'|'failed'|'restarting';note?:string};
type JoinAnswer={result:'brought';from:SyncOrigin|null;restarting:boolean}|{result:'wait'|'unavailable'}|{result:'none';reason:'sync_off'|'nothing_to_bring'};

/**
 * Board SB2c/SB2d: right after your first computer said Allow, this new computer brings
 * your data by itself (the newest sync, through the existing restore) and starts again.
 * While the first computer is still sending its newest data, it waits. Nothing to ask:
 * it is always the latest. When the first computer does not sync, nothing shows.
 */
export function JoinBring({client}:{client:SessionClient}){
 const [step,setStep]=useState<JoinStep|null>(null),[unlock,setUnlock]=useState(false);
 const look=useCallback(async()=>{const r=await client.request({method:'GET',path:'/api/backups/join'});const f=r.status===200?(r.body as {from:JoinFrom|null}).from:null;if(f)setStep(s=>s??{from:f,phase:'bringing'});},[client]);
 useEffect(()=>{void look().catch(()=>{});const on=()=>{void look().catch(()=>{});};window.addEventListener(COMPUTER_JOINED_EVENT,on);return()=>window.removeEventListener(COMPUTER_JOINED_EVENT,on);},[look]);
 const asking=step?.phase==='bringing'||step?.phase==='waiting';
 useEffect(()=>{
  if(!step||!asking)return;
  let stopped=false,tries=0;const until=Date.now()+5*60_000;let timer=0;
  const again=(ms:number)=>{if(!stopped)timer=window.setTimeout(()=>void go(),ms);};
  const go=async()=>{
   let x:JoinAnswer|null=null;
   try{const r=await client.request({method:'POST',path:'/api/backups/join',body:{deviceId:step.from.deviceId,confirmed:true}});x=r.status===200?r.body as JoinAnswer:{result:'unavailable'};}catch{x={result:'unavailable'};}
   if(stopped)return;
   if(x.result==='brought'){setStep({from:step.from,phase:'restarting',note:x.restarting?'':'Start Girru again to finish.'});return;}
   if(x.result==='none'){setStep(null);return;}
   if(Date.now()>until){setStep({from:step.from,phase:'failed',note:`${step.from.label} did not finish sending your data in time.`});return;}
   if(x.result==='wait'){setStep(s=>s&&s.phase!=='waiting'?{...s,phase:'waiting'}:s);again(3000);return;}
   if(++tries>=4){setStep({from:step.from,phase:'failed',note:`${step.from.label} could not be reached. Keep Girru open there and try again.`});return;}
   again(5000);
  };
  void go();
  return()=>{stopped=true;window.clearTimeout(timer);};
 },[step?.phase,step?.from.deviceId,client]);
 if(unlock)return <UnlockSheet client={client} onClose={()=>setUnlock(false)}/>;
 if(!step)return null;
 if(step.phase==='failed')return <Sheet title="Your data did not come over" onClose={()=>setStep(null)} actions={<><button type="button" onClick={()=>setStep(null)}>Not now</button><button type="button" onClick={()=>{setStep(null);setUnlock(true);}}>Use your recovery key…</button><button type="button" className="primary" onClick={()=>setStep({from:step.from,phase:'bringing'})}>Try again</button></>}>
  <p>{step.note}</p><p className="fine-print">Nothing changed on this computer. You can also bring it later from Settings › Backups on {step.from.label}.</p>
 </Sheet>;
 if(step.phase==='restarting')return <Sheet title="Your data is here" onClose={()=>{}}>
  <p>{`Agents, projects, memory and chats from ${step.from.label}. Girru puts them in place and starts again once; then you sign in again.`}</p>
  <p className="fine-print">{step.note||'Local AI models and folder access stay per computer; Girru asks for them when needed.'}</p>
 </Sheet>;
 return <Sheet title="Bringing your data…" onClose={()=>{}}>
  <p role="status">{step.phase==='waiting'?`Waiting for ${step.from.label}. If Girru there asks about this computer, press Keep; then it sends its newest data first.`:`From ${step.from.label}. Girru restarts once at the end.`}</p>
 </Sheet>;
}

const clock=(iso:string|null)=>{if(!iso)return '';const d=new Date(iso);return Number.isNaN(d.getTime())?'':d.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'});};
/**
 * Board SB3a: one computer works at a time. Another one is working: move the work here
 * (it sends its newest data first, then this computer brings it), or Not now (this
 * computer works on its own and does not sync). When it is off or does not answer,
 * the last sync can be used instead; what was changed there since stays there.
 */
export function MoveWorkSheet({computer,lastSyncAt,unreachable,busy,onMove,onNotNow}:{computer:string;lastSyncAt:string|null;unreachable:boolean;busy:boolean;onMove:(force:boolean)=>void;onNotNow:()=>void}){
 const at=clock(lastSyncAt),since=lastSyncAt?lower(backupWhen(lastSyncAt)):'';
 return <Sheet title={`Girru is open on ${computer}`} onClose={onNotNow} actions={<><button type="button" disabled={busy} onClick={onNotNow}>Not now</button>
  <button type="button" className="primary" disabled={busy} onClick={()=>onMove(unreachable)}>{busy?'Moving…':unreachable?(at?`Use the sync from ${at} and work here`:'Use the last sync and work here'):'Move work here'}</button></>}>
  {unreachable
   ?<p>{`${computer} is off or does not answer. You can work here with its last sync${since?` (${since})`:''}; anything changed there since then stays on ${computer}.`}</p>
   :<p>{`${since?`Its last sync was ${since}. `:''}Move your work here? ${computer} sends its newest data first, then this computer brings it.`}</p>}
  <p className="fine-print">Not now: this computer works on its own and does not sync until you move work here.</p>
 </Sheet>;
}
