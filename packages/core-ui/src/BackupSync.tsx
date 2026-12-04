import {useCallback,useEffect,useState} from 'react';
import type {SessionClient} from './session';
import {UiIcon} from './ui-icons';
import {ContextMenu,Sheet,useMenu} from './desktop-ui';
import {backupWhen,lastSyncWords} from './SettingsBackups';
import type {SyncStatus} from './SettingsBackups';
export type {SyncStatus};

export type SyncOrigin={computer:string;instance:string};
type PlaceBackup={id:string;createdAt:string;origin:SyncOrigin|null};
export type SyncResult={result:'off'|'up-to-date'}|{result:'sent';backupId:string}|{result:'brought';backupId:string;from:SyncOrigin|null;undoId:string;restarting:boolean}|{result:'both-changed';there:PlaceBackup|null;here:{computer:string}};

const lower=(t:string)=>t.charAt(0).toLowerCase()+t.slice(1);
/** Read the sync once, again every 5 minutes and when the window comes back. */
export function useSyncStatus(client:SessionClient,enabled:boolean){
 const [s,setS]=useState<SyncStatus|null>(null);
 const load=useCallback(async()=>{const r=await client.request({method:'GET',path:'/api/backups/sync'});if(r.status===200)setS(r.body as SyncStatus);},[client]);
 useEffect(()=>{
  if(!enabled){setS(null);return;}
  let stopped=false;const look=()=>{if(!stopped)void load().catch(()=>{});};
  look();const t=window.setInterval(look,300_000);window.addEventListener('focus',look);
  return()=>{stopped=true;window.clearInterval(t);window.removeEventListener('focus',look);};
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
 const [busy,setBusy]=useState(false),[said,setSaid]=useState(''),[choose,setChoose]=useState<{there:PlaceBackup|null}|null>(null),[restarting,setRestarting]=useState<null|{from:string;restarting:boolean}>(null);
 const {menu,at,close}=useMenu();
 useEffect(()=>{if(!said)return;const t=window.setTimeout(()=>setSaid(''),6000);return()=>window.clearTimeout(t);},[said]);
 const sync=async(keep?:'here'|'there')=>{
  if(busy)return;setBusy(true);setSaid('');
  try{
   const r=await client.request({method:'POST',path:'/api/backups/sync',body:keep?{keep}:{}});
   if(r.status!==200){setSaid((r.body as {error?:string})?.error??'The sync did not work.');return;}
   const x=r.body as SyncResult;
   if(x.result==='both-changed'){setChoose({there:x.there});return;}
   setChoose(null);
   if(x.result==='brought'){setRestarting({from:x.from?.computer??'your other computer',restarting:x.restarting});return;}
   setSaid(x.result==='sent'?'Synced':'Up to date');
  }catch{setSaid('The sync did not work.');}
  finally{setBusy(false);void load().catch(()=>{});}
 };
 if(!s?.place)return null;
 const tip=s.error?`Sync: ${s.place.label} could not be reached (${s.error.message}). Press to try again.`
  :s.newer&&!s.newer.bothChanged?`Sync now: newer data from ${s.newer.origin?.computer??'another computer'} is waiting · ${lastSyncWords(s)}`
  :`Sync now: brings the latest if there is one, or sends this computer’s, and tells your other computers to sync · ${lastSyncWords(s)}`;
 return <>
  <button type="button" className="status-item footer-sync" data-busy={busy||s.running||undefined} title={tip} aria-label={tip} onClick={()=>void sync()}
   onContextMenu={e=>{e.stopPropagation();at(e,[{label:'Sync now',icon:'refresh',run:()=>void sync()},'sep',{label:'Sync settings…',icon:'gear',run:onOpenBackups}]);}}>
   <UiIcon name="refresh" size={13}/>{said&&<span role="status">{said}</span>}{(s.error||s.newer)&&<span className={s.error?'footer-warn-dot':'footer-new-dot'} aria-hidden="true"/>}
  </button>
  <ContextMenu menu={menu} onClose={close}/>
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
