import {useCallback,useEffect,useRef,useState} from 'react';
import type {KeyboardEvent} from 'react';
import type {SessionClient} from './session';
import {UiIcon} from './ui-icons';
import {BringSheet,LostCodeSheet,MakeCodeSheet,readRecoveryStatus,RecoveryRow,RestoreWithCodeSheet,type RecoveryStatus} from './BackupRecovery';
import type {UiIconName} from './ui-icons';
import {Sheet} from './desktop-ui';
import {canRevealFolder,revealFolder} from './chat-actions';
import { tr, trn } from './i18n';

/** Settings › Backups says this when the sync place changes, so the footer sync button appears or goes at once. */
export const SYNC_CHANGED_EVENT='girru:sync-place-changed';
const announceSyncChange=()=>{if(typeof window!=='undefined')window.dispatchEvent(new Event(SYNC_CHANGED_EVENT));};

type Kind='daily'|'manual'|'before-update'|'before-restore';
export type Backup={id:string;kind:Kind;at:string;checked:boolean;size:number;parts:{data:boolean;audit:boolean;keys:boolean};keepUntil:string|null;madeOn?:string|null;needsCode?:boolean;sealed?:boolean};
export type DestType='folder'|'sftp'|'webdav'|'s3'|'gdrive'|'dropbox'|'onedrive';
export type DestStatus={lastPushAt:string|null;lastOkAt:string|null;lastError:string|null;lastErrorAt:string|null;lastVerifiedAt:string|null;backups:number};
/** One of the owner's SSH servers (from ~/.ssh/config discovery), offered in the SFTP step — names only. */
export type SshHost={alias:string;host:string|null;port:number|null;login:string|null;keyName:string|null};
export type Destination={id:string;type:DestType;label:string;folder:string;config:Record<string,string>;enabled:boolean;sync?:boolean;createdAt:string;status:DestStatus};
/** SYNC-BACKUP-01: what the footer button and the Backups page know about the sync. */
export type SyncStatus={place:{id:string;label:string;type:string}|null;lastSyncAt:string|null;lastSyncFrom:{computer:string;instance:string}|null;lastDirection:'sent'|'brought'|null;changed:boolean;
 newer:{id:string;createdAt:string;origin:{computer:string;instance:string}|null;bothChanged:boolean}|null;error:{message:string;at:string}|null;thisComputer:string;running:boolean;
 /** SB3a: another computer works now (stale: not seen for a while); standby: Not now was chosen. */
 otherActive?:{computer:string;at:string;lastSyncAt:string|null;stale:boolean}|null;standby?:boolean};
/** Self-hosted places the owner can add today, cloud places they can connect today (BYOC), and cloud places still to come. */
const DEST_DIRECT:DestType[]=['folder','sftp','webdav','s3'];
const DEST_CLOUD_READY:DestType[]=['dropbox','gdrive','onedrive'];
const DEST_CLOUD_COMING:DestType[]=[];
/** Places that connect through the sign-in flow (BYOC): Dropbox/Drive open the browser (loopback), OneDrive shows a device code. */
const CLOUD_CONNECT:DestType[]=['dropbox','gdrive','onedrive'];
const LOOPBACK_REDIRECT='http://localhost:53682/';
const DEST_LABELS:Record<DestType,string>={get folder(){return tr('settings-backups.destFolder');},get sftp(){return tr('settings-backups.destSftp');},webdav:'WebDAV',get s3(){return tr('settings-backups.destS3');},gdrive:'Google Drive',dropbox:'Dropbox',onedrive:'OneDrive'};
const DEST_ICON:Record<DestType,UiIconName>={folder:'folder',sftp:'server',webdav:'globe',s3:'box',gdrive:'globe',dropbox:'globe',onedrive:'globe'};
/** One-line description shown beside each kind when adding a place. */
const DEST_DESC:Record<DestType,string>={get folder(){return tr('settings-backups.descFolder');},get sftp(){return tr('settings-backups.descSftp');},get webdav(){return tr('settings-backups.descWebdav');},s3:'S3, R2, B2, Wasabi, MinIO…',get gdrive(){return tr('settings-backups.descSignInStaysHere');},get dropbox(){return tr('settings-backups.descSignInStaysHere');},get onedrive(){return tr('settings-backups.descSignInStaysHere');}};
/** The last segment of a path — the folder's own name. */
export const base=(p:string)=>p.replace(/\/+$/,'').split('/').pop()||p;
/** The one status chip a place card shows. */
export function placeChip(st:DestStatus):{label:string;kind:'ok'|'warn'|'err'}{
 if(st.lastError)return {label:tr('settings-backups.problem'),kind:'err'};
 if(st.lastVerifiedAt)return {label:tr('settings-backups.checked'),kind:'ok'};
 return {label:tr('settings-backups.notSent'),kind:'warn'};
}
/** The desktop folder picker when running inside the app; absent in a plain browser. */
const folderPicker=()=>typeof window==='undefined'?undefined:(window as unknown as {dproApp?:{chooseProjectFolders?:(o?:{multiple:boolean})=>Promise<string[]>}}).dproApp?.chooseProjectFolders;
/** A short, human line for where a place is, from its non-secret settings only. */
function placeLocation(d:Destination):string{
 const c=d.config||{};
 if(d.type==='folder')return home(d.folder||c.folder||'');
 if(d.type==='sftp')return `${c.username?c.username+'@':''}${c.host||''}${c.port&&c.port!=='22'?':'+c.port:''}${c.path?(c.path.startsWith('/')?'':'/')+c.path:''}`;
 if(d.type==='webdav')return c.url||'';
 if(d.type==='s3')return `${c.bucket||''}${c.endpoint?' · '+c.endpoint.replace(/^https?:\/\//,''):''}`;
 if(d.type==='dropbox')return c.account?`${c.account} · Apps/Girru Backups`:'Apps/Girru Backups';
 if(d.type==='gdrive')return c.account?`${c.account} · Google Drive/girru-offsite`:'Google Drive/girru-offsite';
 if(d.type==='onedrive')return c.account?`${c.account} · OneDrive/Apps/girru-offsite`:'OneDrive/Apps/girru-offsite';
 return DEST_LABELS[d.type];
}
export type BackupStatus={available:true;folder:string;cloud:boolean;defaultFolder:string;runsAt:string;keeps:{days:number;sundays:number;beforeUpdateDays:number;min:number;max:number;presets:number[]};running:boolean;last:Backup|null;next:string;lastError:{message:string;at:string}|null;lastRestore:{id:string;at:string;ok:boolean;error?:string}|null;backups:Backup[]}|{available:false;reason:string};

const DAY=86_400_000;
const time=(d:Date)=>d.toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'});
/** "Today 03:00", "Yesterday 03:00", "Oct 26". */
export function backupWhen(at:string,now=new Date()){
 const d=new Date(at),start=new Date(now);start.setHours(0,0,0,0);
 if(d>=start)return tr('settings-backups.todayAt',{time:time(d)});
 if(d.getTime()>=start.getTime()-DAY)return tr('settings-backups.yesterdayAt',{time:time(d)});
 return d.toLocaleDateString(undefined,{month:'short',day:'numeric',...(d.getFullYear()!==now.getFullYear()?{year:'numeric'}:{})});
}
const lower=(t:string)=>t.charAt(0).toLowerCase()+t.slice(1);
/** "synced 12 min ago from Mac Studio": the place card and the footer button's tooltip. */
export function lastSyncWords(s:Pick<SyncStatus,'lastSyncAt'|'lastSyncFrom'|'thisComputer'>,now=new Date()):string{
 if(!s.lastSyncAt)return tr('settings-backups.notSyncedYet');
 const from=s.lastSyncFrom?.computer;
 const when=lower(backupWhen(s.lastSyncAt,now));
 return from?tr('settings-backups.syncedWhenFrom',{when,from:from===s.thisComputer?tr('settings-backups.thisComputerLower'):from}):tr('settings-backups.syncedWhen',{when});
}
/** Sync is for places outside this computer: never a folder on this disk (an external drive or a network share is fine). */
export const canSync=(d:Pick<Destination,'type'|'folder'>)=>d.type!=='folder'||/^\/Volumes\//.test(d.folder)||/^\\\\/.test(d.folder)||/^\/(mnt|media)\//.test(d.folder);
/** When the next one runs: "now", "today 03:00", "tomorrow 03:00". */
export function nextWhen(at:string,now=new Date()){
 const d=new Date(at);if(d<=now)return tr('settings-backups.nextNow');
 const start=new Date(now);start.setHours(0,0,0,0);
 if(d.getTime()<start.getTime()+DAY)return tr('settings-backups.nextTodayAt',{time:time(d)});
 if(d.getTime()<start.getTime()+2*DAY)return tr('settings-backups.nextTomorrowAt',{time:time(d)});
 return d.toLocaleDateString(undefined,{month:'short',day:'numeric'});
}
export function backupKind(b:Backup,now=new Date()){
 if(b.kind==='before-update')return tr('settings-backups.kindBeforeAnUpdate');
 if(b.kind==='before-restore')return tr('settings-backups.kindBeforeARestore');
 if(b.kind==='manual')return tr('settings-backups.kindByYou');
 return new Date(b.at).getDay()===0&&now.getTime()-new Date(b.at).getTime()>14*DAY?tr('settings-backups.kindSunday'):tr('settings-backups.kindAutomatic');
}
const size=(n:number)=>n>=1e9?`${(n/1e9).toFixed(1)} GB`:n>=1e6?`${Math.round(n/1e6)} MB`:`${Math.max(1,Math.round(n/1e3))} KB`;
const day=(at:string)=>new Date(at).toLocaleDateString(undefined,{month:'short',day:'numeric'});
const home=(p:string)=>p.replace(/^\/Users\/[^/]+/,'~').replace(/^\/home\/[^/]+/,'~');
const err=(r:{status:number;body:unknown},fallback:string)=>{const b=r.body as {error?:string}|null;return b&&typeof b.error==='string'?b.error:fallback;};

/**
 * Settings › Backups (BACKUP-01, board Backup1): the daily backup at 03:00 and before
 * every update. One main button (Back up now), the list, the selected backup on the
 * right, and Restore — the one action that asks, because it replaces your data.
 */
export function SettingsBackups({client,active=true}:{client:SessionClient;active?:boolean}){
 const [status,setStatus]=useState<BackupStatus|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const [selected,setSelected]=useState(''),[sheet,setSheet]=useState<null|'restore'|'delete'|'folder'|'retention'|'addplace'|'makecode'|'makecodenow'|'lost'|'restorecode'|'bring'>(null),[restarting,setRestarting]=useState<null|boolean>(null),[folderPlace,setFolderPlace]=useState<Destination|null>(null);
 const [dests,setDests]=useState<Destination[]>([]),[busyPlace,setBusyPlace]=useState('');
 const [sync,setSync]=useState<SyncStatus|null>(null),[undoSync,setUndoSync]=useState<null|{id:string;on:boolean}>(null);
 const [recovery,setRecovery]=useState<RecoveryStatus|null>(null),askShown=useRef(false);
 const list=useRef<HTMLDivElement>(null);
 const load=useCallback(async()=>{
  const r=await client.request({method:'GET',path:'/api/backups'});
  if(r.status!==200){setError(tr('settings-backups.theBackupsCouldNotBe'));return;}
  const s=r.body as BackupStatus;setStatus(s);setError('');
  const rc=await readRecoveryStatus(client);setRecovery(rc);
  // An agent asked the owner to make a code (it never sees the code): open the sheet here.
  if(rc?.asked&&!askShown.current){askShown.current=true;setSheet(old=>old??'makecode');}
  if(s.available)setSelected(old=>s.backups.some(b=>b.id===old)?old:s.backups[0]?.id??'');
  const d=await client.request({method:'GET',path:'/api/backups/destinations'});
  if(d.status===200)setDests((d.body as {destinations:Destination[]}).destinations??[]);
  const y=await client.request({method:'GET',path:'/api/backups/sync'});
  if(y.status===200)setSync(y.body as SyncStatus);
 },[client]);
 useEffect(()=>{if(active)void load();},[active,load]);
 useEffect(()=>{if(!notice)return;const t=window.setTimeout(()=>{setNotice('');setUndoSync(null);},6000);return()=>window.clearTimeout(t);},[notice]);
 const backUp=async(after?:string)=>{
  if(busy)return;setBusy(true);setNotice('');setError('');
  try{const r=await client.request({method:'POST',path:'/api/backups',body:{}});if(r.status!==200){setError(err(r,tr('settings-backups.errBackupCouldNotBeMade')));return;}const b=(r.body as {backup:Backup}).backup;setNotice(b.checked?(after??(recovery&&!recovery.hasCode?tr('settings-backups.rcBackedUpMakeACode'):tr('settings-backups.backedUpAndChecked'))):tr('settings-backups.backedUpButAPart'));setSelected(b.id);await load();}
  finally{setBusy(false);}
 };
 if(error&&!status)return <p role="alert">{error}</p>;
 if(!status)return <p role="status">{tr('settings-backups.loadingBackups')}</p>;
 if(!status.available)return <div className="backups" role="region" aria-label={tr('settings-backups.backups')}><header className="settings-page-head"><h2 className="settings-page-title">{tr('settings-backups.backups')}</h2><p className="settings-page-desc">{status.reason}.</p></header></div>;
 const s=status,b=s.backups.find(x=>x.id===selected)??null,now=new Date();
 const restore=async()=>{
  if(!b||busy)return;setBusy(true);setError('');
  try{const r=await client.request({method:'POST',path:`/api/backups/${encodeURIComponent(b.id)}/restore`});setSheet(null);if(r.status!==200){setError(err(r,tr('settings-backups.errRestoreCouldNotStart')));return;}setRestarting((r.body as {restarting:boolean}).restarting);}
  finally{setBusy(false);}
 };
 const remove=async()=>{
  if(!b||busy)return;setBusy(true);setError('');
  try{const r=await client.request({method:'DELETE',path:`/api/backups/${encodeURIComponent(b.id)}`});setSheet(null);if(r.status!==200){setError(err(r,tr('settings-backups.errBackupCouldNotBeDeleted')));return;}setNotice(tr('settings-backups.backupDeleted'));await load();}
  finally{setBusy(false);}
 };
 const show=()=>{if(b)void client.request({method:'POST',path:`/api/backups/${encodeURIComponent(b.id)}/show`});};
 const pushPlace=async(id:string)=>{
  if(busyPlace)return;setBusyPlace(id);setError('');setNotice('');
  try{const r=await client.request({method:'POST',path:`/api/backups/destinations/${encodeURIComponent(id)}/push`});if(r.status!==200){setError(err(r,tr('settings-backups.errBackupCouldNotBeSent')));}else{setNotice(tr('settings-backups.backupSentAndCheckedAt'));}await load();}
  finally{setBusyPlace('');}
 };
/** Board SB1: only one place syncs. Turning it on here turns it off on the other, with Undo. */
 const setPlaceSync=async(d:Destination,on:boolean,undoing=false)=>{
  if(busyPlace)return;setBusyPlace(d.id);setError('');
  try{
   const r=await client.request({method:'PUT',path:`/api/backups/destinations/${encodeURIComponent(d.id)}/sync`,body:{on}});
   if(r.status!==200){setError(err(r,on?tr('settings-backups.errSyncCouldNotBeTurnedOn'):tr('settings-backups.errSyncCouldNotBeTurnedOff')));return;}
   const {previous}=r.body as {syncId:string|null;previous:string|null};
   const was=dests.find(x=>x.id===previous);
   if(undoing){setNotice(tr('settings-backups.undone'));setUndoSync(null);}
   else{setNotice(on?(was&&was.id!==d.id?tr('settings-backups.syncMovedToFrom', { label: String(d.label), label2: String(was.label) }):tr('settings-backups.syncIsOnForYour', { label: String(d.label) })):tr('settings-backups.syncIsOffKeepsYour', { label: String(d.label) }));
    setUndoSync(on?(was&&was.id!==d.id?{id:was.id,on:true}:{id:d.id,on:false}):{id:d.id,on:true});}
   announceSyncChange();
   await load();
  }finally{setBusyPlace('');}
 };
 const undoPlaceSync=()=>{const u=undoSync;const d=u&&dests.find(x=>x.id===u.id);if(u&&d)void setPlaceSync(d,u.on,true);};
 const removePlace=async(id:string)=>{
  if(busyPlace)return;setBusyPlace(id);setError('');
  try{const r=await client.request({method:'DELETE',path:`/api/backups/destinations/${encodeURIComponent(id)}`});if(r.status!==200){setError(err(r,tr('settings-backups.errPlaceCouldNotBeRemoved')));return;}setNotice(tr('settings-backups.placeRemovedTheBackupsAlready'));announceSyncChange();await load();}
  finally{setBusyPlace('');}
 };
 const onListKey=(e:KeyboardEvent)=>{
  const i=s.backups.findIndex(x=>x.id===selected);
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();const n=s.backups[Math.min(s.backups.length-1,Math.max(0,i+(e.key==='ArrowDown'?1:-1)))];if(n){setSelected(n.id);list.current?.querySelector<HTMLElement>(`[data-id="${n.id}"]`)?.focus();}}
  if((e.key==='Delete'||e.key==='Backspace')&&b){e.preventDefault();setSheet('delete');}
 };
 if(restarting!==null)return <div className="backups" role="region" aria-label={tr('settings-backups.backups')}><div className="backups-restarting" role="status"><UiIcon name="undo" size={22}/><strong>{tr('settings-backups.puttingTheBackupInPlace')}</strong><p>{restarting?tr('settings-backups.girruStopsPutsTheBackup'):tr('settings-backups.girruPutsTheBackupIn')}</p></div></div>;
 const part=(icon:UiIconName,label:string,ok:boolean)=><li><UiIcon name={icon} size={13}/><span>{label}</span><small data-ok={ok||undefined}>{ok?tr('settings-backups.partChecked'):tr('settings-backups.notChecked')}</small></li>;
 return <div className="backups" role="region" aria-label={tr('settings-backups.backups')}>
  <header className="settings-page-head backups-head"><div><h2 className="settings-page-title">{tr('settings-backups.backups')}</h2><p className="settings-page-desc">{tr('settings-backups.yourDataSavedEveryDay')}</p></div>
   <button type="button" className="primary" disabled={busy||s.running} onClick={()=>void backUp()} title={tr('settings-backups.backUpNow')}><UiIcon name="shield" size={14}/>{busy||s.running?tr('settings-backups.backingUp'):tr('settings-backups.backUpNow')}</button>
   <details className="st-menu"><summary className="tool" title={tr('settings-backups.more')} aria-label={tr('settings-backups.more')}><UiIcon name="more" size={15}/></summary><div role="menu"><button type="button" role="menuitem" onClick={e=>{(e.currentTarget.closest('details') as HTMLDetailsElement).open=false;setSheet('bring');}}><UiIcon name="download" size={14}/>{tr('settings-backups.rcBringFromAnother')}</button></div></details></header>
  {s.lastError&&<p className="backups-alert" role="alert"><UiIcon name="alert" size={14}/>{trn('settings-backups.theLastBackupFailedGirru', { backupWhen: backupWhen(s.lastError.at,now), message: s.lastError.message })}</p>}
  {s.lastRestore&&!s.lastRestore.ok&&<p className="backups-alert" role="alert"><UiIcon name="alert" size={14}/>{trn('settings-backups.theLastRestoreDidNot', { error: s.lastRestore.error })}</p>}
  {error&&<p className="backups-alert" role="alert">{error}</p>}
  {notice&&<p role="status" className="backups-notice">{notice}{undoSync&&<> <button type="button" className="link-button" onClick={undoPlaceSync}>{tr('settings-backups.undo')}</button></>}</p>}
  <div className="backups-props">
   <div className="backups-prop"><UiIcon name="refresh" size={14}/><span>{tr('settings-backups.runs')}</span><strong>{trn('settings-backups.everyDayAndBeforeEvery', { runsAt: s.runsAt })}</strong></div>
   <div className="backups-prop backups-kept"><UiIcon name="folder" size={14}/><span>{tr('settings-backups.keptIn')}</span><strong>{base(s.folder)}<span className="backups-path" dir="ltr">{home(s.folder)}</span></strong><span className="backups-prop-acts">{canRevealFolder()&&<button type="button" className="link" onClick={()=>revealFolder(s.folder)}>{tr('settings-backups.reveal')}</button>}<button type="button" className="link" onClick={()=>setSheet('folder')}>{tr('settings-backups.change')}</button></span></div>
   {s.cloud&&<p className="backups-alert" role="alert"><UiIcon name="alert" size={14}/>{tr('settings-backups.thisFolderSyncsToThe')}</p>}
   <button type="button" className="backups-prop" onClick={()=>setSheet('retention')} title={tr('settings-backups.changeHowLongBackupsAre')}><UiIcon name="history" size={14}/><span>{tr('settings-backups.keeps')}</span><strong>{trn('settings-backups.daysSundays', { days: s.keeps.days, sundays: s.keeps.sundays })}</strong><UiIcon name="chevron" size={12}/></button>
   {recovery&&<RecoveryRow status={recovery} onMake={()=>setSheet('makecode')} onLost={()=>setSheet('lost')}/>}
  </div>
  <section className="backups-places" aria-label={tr('settings-backups.whereBackupsGo')}>
   <header className="backups-places-head"><h3>{tr('settings-backups.whereBackupsGo')}</h3><button type="button" className="tool" onClick={()=>setSheet('addplace')} title={tr('settings-backups.addAPlace')}><UiIcon name="plus" size={15}/>{tr('settings-backups.addAPlace')}</button></header>
   <p className="fine-print">{tr('settings-backups.addAnOffSiteCopy')}</p>
   <ul className="backups-places-list">
    <li className="backups-place"><span className="backups-place-ico"><UiIcon name="folder" size={16}/></span><div className="backups-place-main"><strong>{tr('settings-backups.thisComputer')}</strong><small dir="ltr">{trn('settings-backups.alwaysOn', { base: base(s.folder) })}</small></div><span className="backups-chip-status is-base">{tr('settings-backups.baseline')}</span></li>
    {dests.map(d=>{const chip=placeChip(d.status);return <li key={d.id} className="backups-place"><span className="backups-place-ico"><UiIcon name={DEST_ICON[d.type]} size={16}/></span>
     <div className="backups-place-main"><strong>{d.label}</strong><small dir="ltr">{placeLocation(d)}{d.sync&&sync?.place?.id===d.id?` · ${lastSyncWords(sync,now)}`:d.status.lastOkAt?tr('settings-backups.sent', { lower: String(lower(backupWhen(d.status.lastOkAt,now))) }):''}</small>{chip.kind==='err'&&<small className="backups-place-err">{d.status.lastError}</small>}</div>
     <span className={`backups-chip-status is-${chip.kind}`}>{chip.label}</span>
     <div className="backups-place-actions">
      {canSync(d)&&<label className="backups-sync" title={d.sync?tr('settings-backups.thisPlaceSyncsYourData'):tr('settings-backups.syncYourDataBetweenYour')}><input type="checkbox" checked={!!d.sync} disabled={!!busyPlace} onChange={e=>void setPlaceSync(d,e.currentTarget.checked)}/>{tr('settings-backups.sync')}</label>}
      <button type="button" className="tool" disabled={!!busyPlace} onClick={()=>void pushPlace(d.id)} title={tr('settings-backups.sendTheLatestBackupTo')}>{busyPlace===d.id?tr('settings-backups.sending'):tr('settings-backups.sendNow')}</button>
      <details className="st-menu"><summary className="tool" title={tr('settings-backups.more')} aria-label={tr('settings-backups.more')}><UiIcon name="more" size={15}/></summary><div role="menu">{canChangeFolder(d)&&<button type="button" role="menuitem" disabled={!!busyPlace||!!d.sync} title={d.sync?tr('settings-backups.turnSyncOffBeforeChanging'):undefined} onClick={e=>{(e.currentTarget.closest('details') as HTMLDetailsElement).open=false;setFolderPlace(d);}}><UiIcon name="folder" size={14}/>{tr('settings-backups.changeFolder')}</button>}<button type="button" role="menuitem" disabled={!!busyPlace} onClick={e=>{(e.currentTarget.closest('details') as HTMLDetailsElement).open=false;void removePlace(d.id);}}><UiIcon name="trash" size={14}/>{tr('settings-backups.removeThisPlace')}</button></div></details>
     </div></li>;})}
   </ul>
  </section>
  <div className="backups-panes">
   <div className="backups-list" ref={list} role="listbox" aria-label={tr('settings-backups.backupsList')} onKeyDown={onListKey}>
    {!s.backups.length?<div className="backups-empty"><UiIcon name="shield" size={24}/><p>{trn('settings-backups.noBackupYetBackUp', { runsAt: s.runsAt })}</p><button type="button" className="link" onClick={()=>setSheet('bring')}>{tr('settings-backups.rcComingFromAnother')}</button></div>
     :s.backups.map(x=><button key={x.id} type="button" role="option" data-id={x.id} aria-selected={x.id===selected} tabIndex={x.id===selected?0:-1} className="backups-row" onClick={()=>setSelected(x.id)} onDoubleClick={()=>{setSelected(x.id);setSheet(x.needsCode?'restorecode':'restore');}}>
      <UiIcon name={x.checked?'shield':'alert'} size={14}/><strong>{backupWhen(x.at,now)}</strong><span>{x.needsCode&&x.madeOn?tr('settings-backups.rcFrom',{computer:x.madeOn}):backupKind(x,now)}</span><small>{size(x.size)}</small></button>)}
    {s.backups.length>0&&<p className="fine-print backups-foot">{trn('settings-backups.lastBackup', { lower: lower(backupWhen(s.backups[0].at,now)) })}{s.backups[0].checked?tr('settings-backups.checked2'):''}{trn('settings-backups.next', { nextWhen: nextWhen(s.next,now) })}</p>}
   </div>
   <aside className="backups-inspector" aria-label={tr('settings-backups.selectedBackup')}>
    {!b?<p className="fine-print">{tr('settings-backups.chooseABackupToSee')}</p>:<>
     <small className="backups-kind">{trn('settings-backups.backup', { backupKind: b.needsCode&&b.madeOn?tr('settings-backups.rcFrom',{computer:b.madeOn}):backupKind(b,now) })}</small>
     <h3>{backupWhen(b.at,now)}</h3>
     <ul className="backups-parts">{part('database',tr('settings-backups.partYourData'),b.parts.data)}{part('shield',tr('settings-backups.partTheAuditLog'),b.parts.audit)}{part('key',tr('settings-backups.partTheKeys'),b.parts.keys)}</ul>
     <p className="fine-print">{size(b.size)}{b.keepUntil?tr('settings-backups.keptUntil', { day: String(day(b.keepUntil)) }):tr('settings-backups.keptAsASundayBackup')} {tr('settings-backups.madeWhileGirruWasRunning')}</p>
     <div className="backups-actions">
      <button type="button" disabled={!b.checked||busy} onClick={()=>setSheet(b.needsCode?'restorecode':'restore')} title={b.checked?tr('settings-backups.restoreThisBackup'):tr('settings-backups.thisBackupDidNotPass')}><UiIcon name="undo" size={14}/>{tr('settings-backups.restore')}</button>
      <button type="button" className="tool" onClick={show} title={tr('settings-backups.showInFinder')} aria-label={tr('settings-backups.showInFinder')}><UiIcon name="folder" size={15}/></button>
      <details className="st-menu"><summary className="tool" title={tr('settings-backups.more')} aria-label={tr('settings-backups.more')}><UiIcon name="more" size={15}/></summary><div role="menu"><button type="button" role="menuitem" onClick={e=>{(e.currentTarget.closest('details') as HTMLDetailsElement).open=false;setSheet('delete');}}><UiIcon name="trash" size={14}/>{tr('settings-backups.deleteThisBackup')}</button></div></details>
     </div>
     {b.needsCode?<p className="fine-print backups-note"><UiIcon name="key" size={12}/> {tr('settings-backups.rcInspectorNeedsCode',{computer:b.madeOn??tr('settings-backups.rcAnotherComputer')})}</p>
      :b.sealed&&<p className="fine-print backups-note"><UiIcon name="lock" size={12}/> {tr('settings-backups.rcInspectorLocked')}</p>}
     <p className="fine-print backups-note">{tr('settings-backups.restorePutsYourDataBack')}</p>
    </>}
   </aside>
  </div>
  {sheet==='restore'&&b&&<Sheet title={tr('settings-backups.restoreTheBackupFrom', { lower: String(lower(backupWhen(b.at,now))) })} onClose={()=>setSheet(null)} actions={<><button type="button" onClick={()=>setSheet(null)}>{tr('settings-backups.cancel')}</button><button type="button" className="primary" disabled={busy} onClick={()=>void restore()}><UiIcon name="undo" size={14}/>{busy?tr('settings-backups.backingUp'):tr('settings-backups.backUpAndRestore')}</button></>}>
   <p>{tr('settings-backups.yourDataGoesBackTo')}</p>
   <ul className="backups-steps"><li>{tr('settings-backups.girruBacksUpNow')}</li><li>{tr('settings-backups.girruStopsPutsThisBackup')}</li><li>{tr('settings-backups.youSignInAgain')}</li></ul>
  </Sheet>}
  {sheet==='delete'&&b&&<Sheet title={tr('settings-backups.deleteThisBackup2')} onClose={()=>setSheet(null)} actions={<><button type="button" onClick={()=>setSheet(null)}>{tr('settings-backups.cancel')}</button><button type="button" className="primary danger" disabled={busy} onClick={()=>void remove()}>{tr('settings-backups.delete')}</button></>}>
   <p>{trn('settings-backups.theBackupFromIsDeleted', { lower: lower(backupWhen(b.at,now)) })}</p>
  </Sheet>}
  {sheet==='folder'&&<FolderSheet client={client} status={s} onClose={()=>setSheet(null)} onSaved={async()=>{setSheet(null);setNotice(tr('settings-backups.newBackupsGoToThe'));await load();}}/>}
  {sheet==='retention'&&<RetentionSheet client={client} status={s} onClose={()=>setSheet(null)} onSaved={async(days)=>{setSheet(null);setNotice(tr('settings-backups.backupsAreNowKeptFor', { days: String(days), max: String(Math.max(3,s.keeps.min)) }));await load();}}/>}
  {folderPlace&&<PlaceFolderSheet client={client} place={folderPlace} onClose={()=>setFolderPlace(null)} onSaved={async()=>{setFolderPlace(null);setNotice(tr('settings-backups.newBackupsGoToThe2'));await load();}}/>}
  {(sheet==='makecode'||sheet==='makecodenow')&&<MakeCodeSheet client={client} hasCode={sheet==='makecode'&&!!recovery?.hasCode} onClose={()=>{setSheet(null);void load();}} onDone={()=>{setSheet(null);void backUp(tr('settings-backups.rcSavedNotice'));}}/>}
  {sheet==='lost'&&<LostCodeSheet onClose={()=>setSheet(null)} onMake={()=>setSheet('makecodenow')}/>}
  {sheet==='restorecode'&&b&&<RestoreWithCodeSheet client={client} backup={b} when={lower(backupWhen(b.at,now))} onClose={()=>setSheet(null)} onRestarting={r=>{setSheet(null);setRestarting(r);}}/>}
  {sheet==='bring'&&<BringSheet client={client} onClose={()=>setSheet(null)} onBrought={async id=>{setSheet(null);setNotice(tr('settings-backups.rcBroughtNotice'));setSelected(id);await load();}}/>}
  {sheet==='addplace'&&<AddPlaceSheet client={client} onClose={()=>setSheet(null)} onSaved={async(label)=>{setSheet(null);setNotice(tr('settings-backups.addedUseSendNowTo', { label: String(label) }));await load();}}/>}
 </div>;
}

/**
 * Add a place backups are copied to (BACKUP-02), in two clear steps (board
 * backup-offsite/page-redesign): step 1 picks the kind from a grouped, iconed
 * list (self-hosted first; cloud shown dimmed as "coming"); step 2 shows only
 * that kind's fields, grouped Where / Sign-in, with a native Choose… folder
 * picker and a Test before Add. Each place's sign-in is sent once to be kept in
 * the vault and never shown again.
 */
export function AddPlaceSheet({client,onClose,onSaved,start}:{client:SessionClient;onClose:()=>void;onSaved:(label:string,id:string)=>void;start?:DestType}){
 const [step,setStep]=useState<1|2>(start?2:1);
 const [type,setType]=useState<DestType>(start??'folder'),[label,setLabel]=useState('');
 const [f,setF]=useState<Record<string,string>>({port:'22',region:'us-east-1'});
 const [auth,setAuth]=useState<'password'|'key'>('password');
 const [test,setTest]=useState<'idle'|'checking'|'ok'>('idle');
 const [hosts,setHosts]=useState<SshHost[]|null>(null),[keyName,setKeyName]=useState('');
 // Cloud "Connect" (Dropbox): the owner's app key, then a browser sign-in that resolves to an opaque connection id.
 const [appKey,setAppKey]=useState(''),[appSecret,setAppSecret]=useState(''),[cloud,setCloud]=useState<'idle'|'connecting'|'connected'>('idle'),[flowId,setFlowId]=useState('');
 const [connectionId,setConnectionId]=useState(''),[account,setAccount]=useState(''),[showHelp,setShowHelp]=useState(false);
 // Device-code (OneDrive): the short code + verification URL the owner enters while connecting.
 const [userCode,setUserCode]=useState(''),[verifyUri,setVerifyUri]=useState('');
 const isCloud=(t:DestType)=>CLOUD_CONNECT.includes(t);
 const [error,setError]=useState(''),[busy,setBusy]=useState(false);
 const v=(k:string)=>f[k]??'';
 const set=(k:string)=>(e:{target:{value:string}})=>{setF(s=>({...s,[k]:e.target.value}));setTest('idle');};
 const pickType=(t:DestType)=>{setType(t);setTest('idle');setError('');setCloud('idle');setFlowId('');setConnectionId('');setAccount('');setAppKey('');setAppSecret('');setUserCode('');setVerifyUri('');};
 // While connecting, poll the flow until the owner has approved in their browser (or it fails/cancels).
 useEffect(()=>{
  if(cloud!=='connecting'||!flowId)return;
  let stop=false;
  const tick=async()=>{
   try{const r=await client.request({method:'GET',path:`/api/backups/cloud/connect/${encodeURIComponent(flowId)}`});if(stop)return;
    if(r.status!==200){setCloud('idle');setFlowId('');setError(err(r,tr('settings-backups.errSignInCouldNotBeChecked')));return;}
    const b=r.body as {status:string;connectionId?:string;account?:string|null;error?:string;userCode?:string;verificationUri?:string};
    if(b.status==='connected'){setConnectionId(b.connectionId||'');setAccount(b.account||'');setCloud('connected');setFlowId('');setTest('idle');}
    else if(b.status==='error'){setCloud('idle');setFlowId('');setError(b.error||tr('settings-backups.couldnTConnectCheckThe'));}
    else{if(b.userCode)setUserCode(b.userCode);if(b.verificationUri)setVerifyUri(b.verificationUri);}
   }catch{/* transient; keep polling */}
  };
  const t=window.setInterval(()=>void tick(),1500);void tick();
  return()=>{stop=true;window.clearInterval(t);};
 },[cloud,flowId,client]);
 const connect=async()=>{
  if(busy||!appKey.trim())return;if(type==='gdrive'&&!appSecret.trim())return;setBusy(true);setError('');
  try{const body:Record<string,unknown>={provider:type,appKey:appKey.trim()};if(type==='gdrive')body.appSecret=appSecret.trim();
   const r=await client.request({method:'POST',path:'/api/backups/cloud/connect',body});if(r.status!==200){setError(err(r,tr('settings-backups.errSignInCouldNotBeStarted')));return;}setFlowId((r.body as {flowId:string}).flowId);setCloud('connecting');}
  finally{setBusy(false);}
 };
 const cancelConnect=()=>{const id=flowId;setCloud('idle');setFlowId('');setUserCode('');setVerifyUri('');if(id)void client.request({method:'POST',path:`/api/backups/cloud/connect/${encodeURIComponent(id)}/cancel`});};
 // The owner's own servers, loaded once when they reach the SFTP step.
 useEffect(()=>{if(type!=='sftp'||hosts!==null)return;void client.request({method:'GET',path:'/api/backups/ssh-hosts'}).then(r=>{setHosts(r.status===200?((r.body as {hosts:SshHost[]}).hosts??[]):[]);}).catch(()=>setHosts([]));},[type,hosts,client]);
 const useHost=(h:SshHost)=>{setF(s=>({...s,host:h.host||h.alias,port:h.port?String(h.port):'22',...(h.login?{username:h.login}:{})}));setKeyName(h.keyName||'');setTest('idle');};
 const pick=folderPicker();
 const choose=async()=>{try{const paths=await pick?.({multiple:false});if(paths&&paths[0]){setF(s=>({...s,folder:paths[0]}));setTest('idle');}}catch{/* keep what is typed */}};
 const canSave=
  type==='folder'?!!v('folder').trim():
  type==='sftp'?!!v('host').trim()&&!!v('username').trim()&&(auth==='password'?!!v('password'):!!v('privateKey')):
  type==='webdav'?!!v('url').trim()&&!!v('username').trim()&&!!v('password'):
  type==='s3'?!!v('endpoint').trim()&&!!v('bucket').trim()&&!!v('accessKeyId').trim()&&!!v('secretAccessKey'):
  isCloud(type)?cloud==='connected'&&!!connectionId:false;
 const buildBody=():Record<string,unknown>=>{
  const b:Record<string,unknown>={type};
  if(label.trim())b.label=label.trim();
  if(type==='folder')b.folder=v('folder').trim();
  if(type==='sftp'){b.host=v('host').trim();b.username=v('username').trim();if(v('port').trim())b.port=v('port').trim();if(v('path').trim())b.path=v('path').trim();if(auth==='password')b.password=v('password');else{b.privateKey=v('privateKey');if(v('passphrase'))b.passphrase=v('passphrase');}}
  if(type==='webdav'){b.url=v('url').trim();b.username=v('username').trim();b.password=v('password');}
  if(type==='s3'){b.endpoint=v('endpoint').trim();b.bucket=v('bucket').trim();if(v('region').trim())b.region=v('region').trim();if(v('prefix').trim())b.prefix=v('prefix').trim();b.accessKeyId=v('accessKeyId').trim();b.secretAccessKey=v('secretAccessKey');}
  if(isCloud(type)){b.connectionId=connectionId;if(account)b.account=account;}
  return b;
 };
 const runTest=async()=>{
  if(!canSave||busy)return;setBusy(true);setError('');setTest('checking');
  try{const r=await client.request({method:'POST',path:'/api/backups/destinations/test',body:buildBody()});if(r.status!==200){setTest('idle');setError(err(r,tr('settings-backups.errPlaceCouldNotBeReached')));return;}setTest('ok');}
  finally{setBusy(false);}
 };
 const save=async()=>{
  if(!canSave||busy)return;setBusy(true);setError('');
  try{const r=await client.request({method:'POST',path:'/api/backups/destinations',body:buildBody()});if(r.status!==200){setTest('idle');setError(err(r,tr('settings-backups.errPlaceCouldNotBeAdded')));return;}{const d=(r.body as {destination:Destination}).destination;onSaved(d.label,d.id);}}
  finally{setBusy(false);}
 };
 const field=(k:string,span:string,props:Record<string,unknown>={})=><label className="backups-field"><span>{span}</span><input value={v(k)} onChange={set(k)} spellCheck={false} {...props}/></label>;
 const reassure=type==='folder'
  ?tr('settings-backups.reassureFolder')
  :type==='dropbox'
  ?tr('settings-backups.reassureDropbox')
  :type==='gdrive'
  ?tr('settings-backups.reassureGdrive')
  :type==='onedrive'
  ?tr('settings-backups.reassureOnedrive')
  :tr('settings-backups.reassureOther');
 // A cloud place before it is connected has its own Connect button in the body, so the footer shows only Cancel.
 const cloudPending=isCloud(type)&&cloud!=='connected';
 const actions=step===1
  ?<><button type="button" onClick={onClose}>{tr('settings-backups.cancel')}</button><button type="button" className="primary" onClick={()=>{setError('');setStep(2);}}>{tr('settings-backups.next2')}</button></>
  :<><button type="button" onClick={onClose}>{tr('settings-backups.cancel')}</button>{!cloudPending&&<span className="backups-add-actions">{test==='ok'?<span className="backups-test-ok"><UiIcon name="check" size={13}/>{tr('settings-backups.reachable')}</span>:<button type="button" disabled={busy||!canSave} onClick={()=>void runTest()}>{test==='checking'?tr('settings-backups.checking'):tr('settings-backups.test')}</button>}<button type="button" className="primary" disabled={busy||!canSave} onClick={()=>void save()}>{busy&&test!=='checking'?tr('settings-backups.adding'):tr('settings-backups.addPlace')}</button></span>}</>;
 return <Sheet title={tr('settings-backups.addAPlaceForBackups')} onClose={onClose} actions={actions}>
  {step===1?<>
   <div className="backups-step">{tr('settings-backups.step1Of2Choose')}</div>
   <div className="backups-kgroup">{tr('settings-backups.onYourOwnStorage')}</div>
   <div className="backups-kinds" role="radiogroup" aria-label={tr('settings-backups.kindOfPlace')}>
    {DEST_DIRECT.map(t=><button key={t} type="button" role="radio" aria-checked={type===t} className="backups-kind" onClick={()=>pickType(t)}>
     <span className="backups-place-ico"><UiIcon name={DEST_ICON[t]} size={16}/></span>
     <span className="backups-kind-main"><b>{DEST_LABELS[t]}</b><small>{DEST_DESC[t]}</small></span>
     <span className="backups-kind-radio" aria-hidden="true"/></button>)}
   </div>
   <div className="backups-kgroup">{tr('settings-backups.cloudYourOwnAccountEncrypted')}</div>
   <div className="backups-kinds" role="radiogroup" aria-label={tr('settings-backups.cloudPlace')}>
    {DEST_CLOUD_READY.map(t=><button key={t} type="button" role="radio" aria-checked={type===t} className="backups-kind" onClick={()=>pickType(t)}>
     <span className="backups-place-ico"><UiIcon name={DEST_ICON[t]} size={16}/></span>
     <span className="backups-kind-main"><b>{DEST_LABELS[t]}</b><small>{DEST_DESC[t]}</small></span>
     <span className="backups-kind-radio" aria-hidden="true"/></button>)}
   </div>
   {DEST_CLOUD_COMING.length>0&&<div className="backups-kind is-coming" aria-disabled="true">
    <span className="backups-place-ico"><UiIcon name="globe" size={16}/></span>
    <span className="backups-kind-main"><b>{DEST_CLOUD_COMING.map(t=>DEST_LABELS[t]).join(' · ')}</b><small>{tr('settings-backups.arrivesWithGirruConnectComing')}</small></span>
    <span className="backups-chip-status is-base">{tr('settings-backups.coming')}</span></div>}
  </>:<>
   <button type="button" className="backups-back" onClick={()=>{setError('');setStep(1);}}><UiIcon name="chevron" size={13}/>{tr('settings-backups.kinds')}</button>
   <div className="backups-step">{trn('settings-backups.step2Of2', { value: DEST_LABELS[type] })}</div>
   {type==='folder'&&<div className="backups-fields">
    <label className="backups-field"><span>{tr('settings-backups.folder')}</span><div className="backups-folderpick"><input value={v('folder')} onChange={set('folder')} autoFocus spellCheck={false} placeholder="/Volumes/My Drive/Girru" aria-label={tr('settings-backups.destinationFolder')} onKeyDown={(e:KeyboardEvent)=>{if(e.key==='Enter'&&canSave)void save();}}/>{pick&&<button type="button" className="tool" onClick={()=>void choose()}>{tr('settings-backups.choose')}</button>}</div></label>
   </div>}
   {type==='sftp'&&<>
    {hosts&&hosts.length>0&&<>
     <div className="backups-kgroup" style={{marginTop:0}}>{tr('settings-backups.fromYourServers')}</div>
     <div className="backups-kinds">
      {hosts.map(h=><div key={h.alias} className="backups-kind backups-sshhost">
       <span className="backups-place-ico"><UiIcon name="server" size={16}/></span>
       <span className="backups-kind-main"><b>{h.alias}</b><small dir="ltr">{h.login?h.login+'@':''}{h.host||h.alias}{h.port&&h.port!==22?':'+h.port:''}{h.keyName?tr('settings-backups.key', { keyName: String(h.keyName) }):''} {tr('settings-backups.fromSshConfig')}</small></span>
       <button type="button" className="tool" onClick={()=>useHost(h)}>{tr('settings-backups.use')}</button></div>)}
     </div>
     <p className="fine-print">{tr('settings-backups.foundInYourSshConfig')}</p>
    </>}
    <div className="backups-kgroup">{tr('settings-backups.where')}</div>
    <div className="backups-fields">
     {field('host',tr('settings-backups.fieldHost'),{autoFocus:true,placeholder:'backup.example.com','aria-label':tr('settings-backups.fieldSftpHost')})}
     <div className="backups-grid2">{field('port',tr('settings-backups.fieldPort'),{type:'number',min:1,max:65535,'aria-label':tr('settings-backups.fieldSftpPort')})}{field('path',tr('settings-backups.fieldFolderOnServer'),{placeholder:'/srv/backups or backups','aria-label':tr('settings-backups.fieldRemoteFolder'),title:tr('settings-backups.aFullPathStartingWith')})}</div>
    </div>
    <div className="backups-kgroup">{tr('settings-backups.signIn')}</div>
    <div className="backups-fields">
     {field('username',tr('settings-backups.fieldUser'),{placeholder:'girru','aria-label':tr('settings-backups.fieldSftpUser')})}
     <div className="backups-place-types" role="radiogroup" aria-label={tr('settings-backups.howToSignIn')}>
      <button type="button" role="radio" aria-checked={auth==='password'} className="backups-type" onClick={()=>{setAuth('password');setTest('idle');}}>{tr('settings-backups.password')}</button>
      <button type="button" role="radio" aria-checked={auth==='key'} className="backups-type" onClick={()=>{setAuth('key');setTest('idle');}}>{tr('settings-backups.privateKey')}</button>
     </div>
     {keyName&&<p className="fine-print">{trn('settings-backups.serverUsesKeyFromSsh', { code: <code>{keyName}</code> })}</p>}
     {auth==='password'?field('password',tr('settings-backups.password'),{type:'password','aria-label':tr('settings-backups.fieldSftpPassword'),autoComplete:'off'}):<>
      <label className="backups-field"><span>{tr('settings-backups.privateKey')}</span><textarea value={v('privateKey')} onChange={set('privateKey')} rows={4} spellCheck={false} placeholder={tr('settings-backups.beginOpensshPrivateKey')} aria-label={tr('settings-backups.sftpPrivateKey')}/></label>
      {field('passphrase',tr('settings-backups.fieldKeyPassphraseOptional'),{type:'password','aria-label':tr('settings-backups.fieldKeyPassphrase'),autoComplete:'off'})}
     </>}
    </div>
   </>}
   {type==='webdav'&&<>
    <div className="backups-kgroup">{tr('settings-backups.where')}</div>
    <div className="backups-fields">{field('url',tr('settings-backups.address'),{autoFocus:true,placeholder:'https://dav.example.com/remote.php/dav/files/me','aria-label':tr('settings-backups.fieldWebdavAddress')})}</div>
    <div className="backups-kgroup">{tr('settings-backups.signIn')}</div>
    <div className="backups-fields"><div className="backups-grid2">{field('username',tr('settings-backups.fieldUser'),{'aria-label':tr('settings-backups.fieldWebdavUser')})}{field('password',tr('settings-backups.password'),{type:'password','aria-label':tr('settings-backups.fieldWebdavPassword'),autoComplete:'off'})}</div></div>
   </>}
   {type==='s3'&&<>
    <div className="backups-kgroup">{tr('settings-backups.where')}</div>
    <div className="backups-fields">
     {field('endpoint',tr('settings-backups.fieldEndpoint'),{autoFocus:true,placeholder:'https://s3.eu-central-1.amazonaws.com','aria-label':tr('settings-backups.fieldS3Endpoint')})}
     <div className="backups-grid2">{field('bucket',tr('settings-backups.fieldBucket'),{placeholder:'my-backups','aria-label':tr('settings-backups.fieldS3Bucket')})}{field('region',tr('settings-backups.fieldRegion'),{placeholder:'us-east-1','aria-label':tr('settings-backups.fieldS3Region')})}</div>
     {field('prefix',tr('settings-backups.fieldFolderInBucket'),{placeholder:'girru','aria-label':tr('settings-backups.fieldS3Prefix')})}
    </div>
    <div className="backups-kgroup">{tr('settings-backups.signIn')}</div>
    <div className="backups-fields"><div className="backups-grid2">{field('accessKeyId',tr('settings-backups.fieldAccessKeyId'),{'aria-label':tr('settings-backups.fieldS3AccessKeyId'),autoComplete:'off'})}{field('secretAccessKey',tr('settings-backups.fieldSecretKey'),{type:'password','aria-label':tr('settings-backups.fieldS3SecretKey'),autoComplete:'off'})}</div></div>
   </>}
   {isCloud(type)&&(cloud==='connected'?<>
    <div className="backups-kgroup" style={{marginTop:0}}>{tr('settings-backups.connected')}</div>
    {account&&<div className="backups-acc"><span className="backups-dot" aria-hidden="true"/>{trn('settings-backups.signedIn', { account: account })}</div>}
    <label className="backups-field"><span>{tr('settings-backups.folder')}</span><div className="backups-folder-static" dir="ltr">{type==='dropbox'?tr('settings-backups.appsGirruBackups'):type==='onedrive'?tr('settings-backups.onedriveAppsGirruOffsite'):tr('settings-backups.googleDriveGirruOffsite')}</div></label>
    <p className="fine-print">{type==='dropbox'?tr('settings-backups.girruKeepsYourBackupsInside'):type==='onedrive'?tr('settings-backups.girruOnlyEverTouchesIts'):tr('settings-backups.girruOnlyEverSeesThe')}</p>
   </>:cloud==='connecting'?<>
    <div className="backups-kgroup" style={{marginTop:0}}>{tr('settings-backups.connecting')}</div>
    {type==='onedrive'?<>
     {userCode?<>
      <p className="backups-notice" role="status">{tr('settings-backups.goTo')} <code>{verifyUri?verifyUri.replace(/^https?:\/\//,''):'microsoft.com/devicelogin'}</code> {tr('settings-backups.andEnterThisCodeThis')}</p>
      <div className="backups-devicecode" dir="ltr"><code aria-label={tr('settings-backups.deviceCode')}>{userCode}</code></div>
      <button type="button" className="tool" onClick={()=>{try{void navigator.clipboard?.writeText(userCode);}catch{/* clipboard blocked; the code is on screen */}}}><UiIcon name="copy" size={14}/>{tr('settings-backups.copyCode')}</button>
     </>:<p className="backups-notice" role="status">{tr('settings-backups.gettingYourSignInCode')}</p>}
    </>:<p className="backups-notice" role="status">{tr('settings-backups.openedYourBrowserApproveGirru')}</p>}
    <button type="button" className="tool backups-cancel-connect" onClick={cancelConnect}><UiIcon name="close" size={14}/>{tr('settings-backups.cancel')}</button>
   </>:type==='dropbox'?<>
    <div className="backups-kgroup" style={{marginTop:0}}>{tr('settings-backups.yourDropboxAppKey')}</div>
    <div className="backups-fields"><label className="backups-field"><span>{tr('settings-backups.appKey')}</span><input value={appKey} onChange={e=>{setAppKey(e.target.value);setError('');}} autoFocus spellCheck={false} placeholder="e.g. 9x2k…" aria-label={tr('settings-backups.dropboxAppKey')} autoComplete="off" onKeyDown={(e:KeyboardEvent)=>{if(e.key==='Enter'&&appKey.trim())void connect();}}/></label></div>
    <button type="button" className="link backups-help-toggle" aria-expanded={showHelp} onClick={()=>setShowHelp(h=>!h)}>{tr('settings-backups.howToGetThis5')}</button>
    {showHelp&&<ol className="backups-steps">
     <li>{trn('settings-backups.inYourDropboxAccountOpen', { b: <b>{tr('settings-backups.appConsoleCreateApp')}</b> })}</li>
     <li>{trn('settings-backups.pickThenGirruOnlyEver', { b: <b>{tr('settings-backups.scopedAccess')}</b>, b2: <b>{tr('settings-backups.appFolder')}</b> })}</li>
     <li>{trn('settings-backups.onTickDropboxScopes', { b: <b>{tr('settings-backups.permissions')}</b>, c1: <code>files.content.read</code>, c2: <code>files.content.write</code>, c3: <code>files.metadata.read/write</code> })}</li>
     <li>{trn('settings-backups.onAddRedirectThenCopy', { b: <b>{tr('settings-backups.settings')}</b>, uri: <code>{LOOPBACK_REDIRECT}</code>, key: <b>{tr('settings-backups.appKey')}</b> })}</li>
    </ol>}
    <button type="button" className="primary backups-connect" disabled={busy||!appKey.trim()} onClick={()=>void connect()}><UiIcon name="link" size={14}/>{tr('settings-backups.connectDropbox')}</button>
    <div className="backups-reassure"><UiIcon name="lock" size={14}/><span>{tr('settings-backups.itSYourOwnDropbox')}</span></div>
   </>:type==='onedrive'?<>
    <div className="backups-kgroup" style={{marginTop:0}}>{tr('settings-backups.yourAzureAppClientId')}</div>
    <div className="backups-fields"><label className="backups-field"><span>{tr('settings-backups.applicationClientId')}</span><input value={appKey} onChange={e=>{setAppKey(e.target.value);setError('');}} autoFocus spellCheck={false} placeholder="00000000-0000-…" aria-label={tr('settings-backups.azureApplicationClientId')} autoComplete="off" onKeyDown={(e:KeyboardEvent)=>{if(e.key==='Enter'&&appKey.trim())void connect();}}/></label></div>
    <button type="button" className="link backups-help-toggle" aria-expanded={showHelp} onClick={()=>setShowHelp(h=>!h)}>{tr('settings-backups.howToGetThis5')}</button>
    {showHelp&&<ol className="backups-steps">
     <li>{trn('settings-backups.openItSFree', { b: <b>portal.azure.com</b>, b2: <b>{tr('settings-backups.microsoftEntraIdAppRegistrations')}</b> })}</li>
     <li>{trn('settings-backups.forPick', { b: <b>{tr('settings-backups.supportedAccountTypes')}</b>, b2: <b>{tr('settings-backups.personalMicrosoftAccounts')}</b> })}</li>
     <li>{trn('settings-backups.underTurnOnThisEnables', { b: <b>{tr('settings-backups.authenticationAdvancedSettings')}</b>, b2: <b>{tr('settings-backups.allowPublicClientFlows')}</b> })}</li>
     <li>{trn('settings-backups.copyClientIdAppFolderScope', { b: <b>{tr('settings-backups.applicationClientId')}</b>, scope: <code>Files.ReadWrite.AppFolder</code> })}</li>
    </ol>}
    <button type="button" className="primary backups-connect" disabled={busy||!appKey.trim()} onClick={()=>void connect()}><UiIcon name="link" size={14}/>{tr('settings-backups.connectOnedrive')}</button>
    <div className="backups-reassure"><UiIcon name="lock" size={14}/><span>{tr('settings-backups.itSYourOwnAzure')}</span></div>
   </>:<>
    <div className="backups-kgroup" style={{marginTop:0}}>{tr('settings-backups.yourGoogleOauthClient')}</div>
    <div className="backups-fields">
     <label className="backups-field"><span>{tr('settings-backups.clientId')}</span><input value={appKey} onChange={e=>{setAppKey(e.target.value);setError('');}} autoFocus spellCheck={false} placeholder="…apps.googleusercontent.com" aria-label={tr('settings-backups.googleClientId')} autoComplete="off"/></label>
     <label className="backups-field"><span>{tr('settings-backups.clientSecret')}</span><input type="password" value={appSecret} onChange={e=>{setAppSecret(e.target.value);setError('');}} spellCheck={false} placeholder={tr('settings-backups.gocspx')} aria-label={tr('settings-backups.googleClientSecret')} autoComplete="off" onKeyDown={(e:KeyboardEvent)=>{if(e.key==='Enter'&&appKey.trim()&&appSecret.trim())void connect();}}/></label>
    </div>
    <button type="button" className="link backups-help-toggle" aria-expanded={showHelp} onClick={()=>setShowHelp(h=>!h)}>{tr('settings-backups.howToGetThis5')}</button>
    {showHelp&&<ol className="backups-steps">
     <li>{trn('settings-backups.openAndMakeOrPick', { b: <b>console.cloud.google.com</b> })}</li>
     <li>{trn('settings-backups.underChooseAndAddYourself', { b: <b>{tr('settings-backups.apisServicesOauthConsentScreen')}</b>, b2: <b>{tr('settings-backups.external')}</b> })}</li>
     <li>{trn('settings-backups.underPick', { b: <b>{tr('settings-backups.credentialsCreateCredentialsOauthClient')}</b>, b2: <b>{tr('settings-backups.desktopApp')}</b> })}</li>
     <li>{trn('settings-backups.addRedirectCopyIdAndSecret', { uri: <code>{LOOPBACK_REDIRECT}</code>, id: <b>{tr('settings-backups.clientId')}</b>, secret: <b>{tr('settings-backups.clientSecret')}</b> })}</li>
     <li>{trn('settings-backups.asksOnlyDriveFileScope', { scope: <code>drive.file</code> })}</li>
    </ol>}
    <button type="button" className="primary backups-connect" disabled={busy||!appKey.trim()||!appSecret.trim()} onClick={()=>void connect()}><UiIcon name="link" size={14}/>{tr('settings-backups.connectGoogleDrive')}</button>
    <div className="backups-reassure"><UiIcon name="lock" size={14}/><span>{tr('settings-backups.itSYourOwnGoogle')}</span></div>
   </>)}
   {!cloudPending&&<><label className="backups-field" style={{marginTop:'11px'}}><span>{tr('settings-backups.nameOptional')}</span><input value={label} onChange={e=>setLabel(e.target.value)} placeholder={DEST_LABELS[type]} aria-label={tr('settings-backups.placeName')}/></label>
   <div className="backups-reassure"><UiIcon name="lock" size={14}/><span>{reassure}</span></div></>}
  </>}
  {error&&<p className="backups-alert" role="alert">{error}</p>}
 </Sheet>;
}

/**
 * How long backups are kept (BACKUP-02 D4): the owner picks 3, 7 or 14 days, or a
 * custom number. The oldest beyond the window are removed automatically, but never
 * the newest few, so a restore is always there.
 */
function RetentionSheet({client,status,onClose,onSaved}:{client:SessionClient;status:Extract<BackupStatus,{available:true}>;onClose:()=>void;onSaved:(days:number)=>void}){
 const min=Math.max(3,status.keeps.min),max=status.keeps.max||3650,presets=status.keeps.presets.length?status.keeps.presets:[3,7,14];
 const [days,setDays]=useState(status.keeps.days),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const clamped=Number.isFinite(days)?Math.round(days):min;
 const valid=Number.isInteger(clamped)&&clamped>=min&&clamped<=max;
 const save=async()=>{
  if(!valid){setError(tr('settings-backups.chooseBetweenAndDays', { min: String(min), max: String(max) }));return;}
  setBusy(true);setError('');
  try{const r=await client.request({method:'PUT',path:'/api/backups/retention',body:{keepDays:clamped}});if(r.status!==200){setError(err(r,tr('settings-backups.errThatCouldNotBeSaved')));return;}onSaved((r.body as {keepDays:number}).keepDays);}
  finally{setBusy(false);}
 };
 return <Sheet title={tr('settings-backups.howLongToKeepBackups')} onClose={onClose} actions={<><button type="button" onClick={onClose}>{tr('settings-backups.cancel')}</button><button type="button" className="primary" disabled={busy||!valid} onClick={()=>void save()}>{busy?tr('settings-backups.saving'):tr('settings-backups.save')}</button></>}>
  <div className="backups-keepfor" role="group" aria-label={tr('settings-backups.keepBackupsFor')}>
   {presets.map(p=><button key={p} type="button" className="backups-chip" aria-pressed={clamped===p} onClick={()=>setDays(p)}>{p} days</button>)}
  </div>
  <label className="backups-field"><span>{tr('settings-backups.orACustomNumberOf')}</span><input type="number" min={min} max={max} value={Number.isFinite(days)?days:''} onChange={e=>setDays(e.target.value===''?NaN:Number(e.target.value))} onKeyDown={e=>{if(e.key==='Enter')void save();}} aria-label={tr('settings-backups.daysToKeepBackups')}/></label>
  <p className="fine-print">{trn('settings-backups.backupsOlderThanThisAre', { min: min, beforeUpdateDays: status.keeps.beforeUpdateDays })}</p>
  {error&&<p className="backups-alert" role="alert">{error}</p>}
 </Sheet>;
}

function FolderSheet({client,status,onClose,onSaved}:{client:SessionClient;status:Extract<BackupStatus,{available:true}>;onClose:()=>void;onSaved:()=>void}){
 const [folder,setFolder]=useState(home(status.folder)),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const cloud=/(Library\/Mobile Documents|iCloud|Dropbox|Google Drive|OneDrive|CloudStorage|Box Sync)/i.test(folder);
 const save=async()=>{setBusy(true);setError('');try{const r=await client.request({method:'PUT',path:'/api/backups/folder',body:{folder}});if(r.status!==200){setError(err(r,tr('settings-backups.errFolderCannotBeUsed')));return;}onSaved();}finally{setBusy(false);}};
 return <Sheet title={tr('settings-backups.whereBackupsAreKept')} onClose={onClose} actions={<><button type="button" onClick={onClose}>{tr('settings-backups.cancel')}</button><button type="button" className="primary" disabled={busy||!folder.trim()} onClick={()=>void save()}>{tr('settings-backups.useThisFolder')}</button></>}>
  <label className="backups-field"><span>{tr('settings-backups.folder')}</span><input autoFocus value={folder} onChange={e=>setFolder(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')void save();}} aria-label={tr('settings-backups.backupFolder')} spellCheck={false}/></label>
  <p className="fine-print">{tr('settings-backups.aFolderOnThisComputer')}{status.folder!==status.defaultFolder&&<> <button type="button" className="link" onClick={()=>setFolder(home(status.defaultFolder))}>{tr('settings-backups.useTheUsualFolder')}</button></>}</p>
  {cloud&&<p className="backups-alert" role="alert"><UiIcon name="alert" size={14}/>{tr('settings-backups.thisFolderSyncsToThe2')}</p>}
  {error&&<p className="backups-alert" role="alert">{error}</p>}
 </Sheet>;
}

/** Places whose folder the owner can change (the cloud ones keep their own app folder). */
export const canChangeFolder=(d:Pick<Destination,'type'>)=>d.type==='sftp'||d.type==='s3'||d.type==='webdav'||d.type==='folder';
/** The folder a place keeps backups in, as the owner edits it. */
export function placeFolderValue(d:Pick<Destination,'type'|'config'|'folder'>):string{
 const c=d.config||{};
 return d.type==='sftp'?c.path??'':d.type==='s3'?c.prefix??'':d.type==='webdav'?c.url??'':c.folder??d.folder??'';
}
const PLACE_FOLDER:Record<string,{label:string;hint:string;placeholder:string}>={
 sftp:{get label() { return tr('settings-backups.folderOnTheServer'); },get hint() { return tr('settings-backups.aFullPathSuchAs'); },placeholder:'/srv/backups'},
 s3:{get label() { return tr('settings-backups.folderInTheBucket'); },get hint() { return tr('settings-backups.emptyMeansTheTopOf'); },placeholder:'girru'},
 webdav:{get label() { return tr('settings-backups.address'); },get hint() { return tr('settings-backups.theSameServerWithThe'); },placeholder:'https://dav.example.com/remote.php/dav/files/me'},
 folder:{get label() { return tr('settings-backups.folder'); },get hint() { return tr('settings-backups.aDriveOrNasFolder'); },placeholder:'/Volumes/Backup Drive'},
};
function PlaceFolderSheet({client,place,onClose,onSaved}:{client:SessionClient;place:Destination;onClose:()=>void;onSaved:()=>void}){
 const [folder,setFolder]=useState(placeFolderValue(place)),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const words=PLACE_FOLDER[place.type]??PLACE_FOLDER.folder,pick=place.type==='folder'?folderPicker():undefined;
 const required=place.type==='folder'||place.type==='webdav';
 const save=async()=>{setBusy(true);setError('');try{const r=await client.request({method:'PUT',path:`/api/backups/destinations/${encodeURIComponent(place.id)}/folder`,body:{folder:folder.trim()}});if(r.status!==200){setError(err(r,tr('settings-backups.errFolderCannotBeUsed')));return;}onSaved();}finally{setBusy(false);}};
 const choose=async()=>{if(!pick)return;const got=await pick({multiple:false}).catch(()=>[] as string[]);if(got[0])setFolder(got[0]);};
 return <Sheet title={tr('settings-backups.whereKeepsBackups', { label: String(place.label) })} onClose={onClose} actions={<><button type="button" onClick={onClose}>{tr('settings-backups.cancel')}</button><button type="button" className="primary" disabled={busy||(required&&!folder.trim())} onClick={()=>void save()}>{busy?tr('settings-backups.checking'):tr('settings-backups.useThisFolder')}</button></>}>
  <label className="backups-field"><span>{words.label}</span><div className="backups-folderpick"><input autoFocus value={folder} onChange={e=>setFolder(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!busy)void save();}} placeholder={words.placeholder} aria-label={words.label} spellCheck={false} dir="ltr"/>{pick&&<button type="button" className="tool" onClick={()=>void choose()}>Choose\u2026</button>}</div></label>
  <p className="fine-print">{trn('settings-backups.girruChecksTheNewFolder', { hint: words.hint })}</p>
  {error&&<p className="backups-alert" role="alert">{error}</p>}
 </Sheet>;
}

/** The red dot on Settings in the footer: the owner's last backup failed. Looks every 10 minutes and on focus. */
export function useBackupAlert(client:SessionClient,owner:boolean){
 const [alert,setAlert]=useState(false);
 useEffect(()=>{
  if(!owner){setAlert(false);return;}
  let stopped=false;
  const look=()=>{void client.request({method:'GET',path:'/api/backups'}).then(r=>{if(stopped||r.status!==200)return;const s=r.body as BackupStatus;setAlert(s.available&&(!!s.lastError||(!!s.lastRestore&&!s.lastRestore.ok&&Date.now()-new Date(s.lastRestore.at).getTime()<DAY)));}).catch(()=>{});};
  look();const t=window.setInterval(look,600_000);window.addEventListener('focus',look);
  return()=>{stopped=true;window.clearInterval(t);window.removeEventListener('focus',look);};
 },[client,owner]);
 return alert;
}
