import {useCallback,useEffect,useRef,useState} from 'react';
import type {KeyboardEvent} from 'react';
import type {SessionClient} from './session';
import {UiIcon} from './ui-icons';
import type {UiIconName} from './ui-icons';
import {Sheet} from './desktop-ui';
import {canRevealFolder,revealFolder} from './chat-actions';

/** Settings › Backups says this when the sync place changes, so the footer sync button appears or goes at once. */
export const SYNC_CHANGED_EVENT='girru:sync-place-changed';
const announceSyncChange=()=>{if(typeof window!=='undefined')window.dispatchEvent(new Event(SYNC_CHANGED_EVENT));};

type Kind='daily'|'manual'|'before-update'|'before-restore';
export type Backup={id:string;kind:Kind;at:string;checked:boolean;size:number;parts:{data:boolean;audit:boolean;keys:boolean};keepUntil:string|null};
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
const DEST_LABELS:Record<DestType,string>={folder:'External drive or NAS folder',sftp:'SFTP server',webdav:'WebDAV',s3:'S3-compatible storage',gdrive:'Google Drive',dropbox:'Dropbox',onedrive:'OneDrive'};
const DEST_ICON:Record<DestType,UiIconName>={folder:'folder',sftp:'server',webdav:'globe',s3:'box',gdrive:'globe',dropbox:'globe',onedrive:'globe'};
/** One-line description shown beside each kind when adding a place. */
const DEST_DESC:Record<DestType,string>={folder:'A folder on a drive or a mounted share',sftp:'A server you reach over SSH',webdav:'A WebDAV address with a sign-in',s3:'S3, R2, B2, Wasabi, MinIO…',gdrive:'Sign-in stays on this computer',dropbox:'Sign-in stays on this computer',onedrive:'Sign-in stays on this computer'};
/** The last segment of a path — the folder's own name. */
export const base=(p:string)=>p.replace(/\/+$/,'').split('/').pop()||p;
/** The one status chip a place card shows. */
export function placeChip(st:DestStatus):{label:string;kind:'ok'|'warn'|'err'}{
 if(st.lastError)return {label:'Problem',kind:'err'};
 if(st.lastVerifiedAt)return {label:'✓ Checked',kind:'ok'};
 return {label:'Not sent',kind:'warn'};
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
 if(d>=start)return `Today ${time(d)}`;
 if(d.getTime()>=start.getTime()-DAY)return `Yesterday ${time(d)}`;
 return d.toLocaleDateString(undefined,{month:'short',day:'numeric',...(d.getFullYear()!==now.getFullYear()?{year:'numeric'}:{})});
}
const lower=(t:string)=>t.charAt(0).toLowerCase()+t.slice(1);
/** "synced 12 min ago from Mac Studio": the place card and the footer button's tooltip. */
export function lastSyncWords(s:Pick<SyncStatus,'lastSyncAt'|'lastSyncFrom'|'thisComputer'>,now=new Date()):string{
 if(!s.lastSyncAt)return 'not synced yet';
 const from=s.lastSyncFrom?.computer;
 return `synced ${lower(backupWhen(s.lastSyncAt,now))}${from?` from ${from===s.thisComputer?'this computer':from}`:''}`;
}
/** Sync is for places outside this computer: never a folder on this disk (an external drive or a network share is fine). */
export const canSync=(d:Pick<Destination,'type'|'folder'>)=>d.type!=='folder'||/^\/Volumes\//.test(d.folder)||/^\\\\/.test(d.folder)||/^\/(mnt|media)\//.test(d.folder);
/** When the next one runs: "now", "today 03:00", "tomorrow 03:00". */
export function nextWhen(at:string,now=new Date()){
 const d=new Date(at);if(d<=now)return 'now';
 const start=new Date(now);start.setHours(0,0,0,0);
 if(d.getTime()<start.getTime()+DAY)return `today ${time(d)}`;
 if(d.getTime()<start.getTime()+2*DAY)return `tomorrow ${time(d)}`;
 return d.toLocaleDateString(undefined,{month:'short',day:'numeric'});
}
export function backupKind(b:Backup,now=new Date()){
 if(b.kind==='before-update')return 'before an update';
 if(b.kind==='before-restore')return 'before a restore';
 if(b.kind==='manual')return 'by you';
 return new Date(b.at).getDay()===0&&now.getTime()-new Date(b.at).getTime()>14*DAY?'Sunday':'automatic';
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
 const [selected,setSelected]=useState(''),[sheet,setSheet]=useState<null|'restore'|'delete'|'folder'|'retention'|'addplace'>(null),[restarting,setRestarting]=useState<null|boolean>(null),[folderPlace,setFolderPlace]=useState<Destination|null>(null);
 const [dests,setDests]=useState<Destination[]>([]),[busyPlace,setBusyPlace]=useState('');
 const [sync,setSync]=useState<SyncStatus|null>(null),[undoSync,setUndoSync]=useState<null|{id:string;on:boolean}>(null);
 const list=useRef<HTMLDivElement>(null);
 const load=useCallback(async()=>{
  const r=await client.request({method:'GET',path:'/api/backups'});
  if(r.status!==200){setError('The backups could not be read.');return;}
  const s=r.body as BackupStatus;setStatus(s);setError('');
  if(s.available)setSelected(old=>s.backups.some(b=>b.id===old)?old:s.backups[0]?.id??'');
  const d=await client.request({method:'GET',path:'/api/backups/destinations'});
  if(d.status===200)setDests((d.body as {destinations:Destination[]}).destinations??[]);
  const y=await client.request({method:'GET',path:'/api/backups/sync'});
  if(y.status===200)setSync(y.body as SyncStatus);
 },[client]);
 useEffect(()=>{if(active)void load();},[active,load]);
 useEffect(()=>{if(!notice)return;const t=window.setTimeout(()=>{setNotice('');setUndoSync(null);},6000);return()=>window.clearTimeout(t);},[notice]);
 const backUp=async()=>{
  if(busy)return;setBusy(true);setNotice('');setError('');
  try{const r=await client.request({method:'POST',path:'/api/backups',body:{}});if(r.status!==200){setError(err(r,'The backup could not be made.'));return;}const b=(r.body as {backup:Backup}).backup;setNotice(b.checked?'Backed up and checked.':'Backed up, but a part did not pass its check.');setSelected(b.id);await load();}
  finally{setBusy(false);}
 };
 if(error&&!status)return <p role="alert">{error}</p>;
 if(!status)return <p role="status">Loading backups…</p>;
 if(!status.available)return <div className="backups" role="region" aria-label="Backups"><header className="settings-page-head"><h2 className="settings-page-title">Backups</h2><p className="settings-page-desc">{status.reason}.</p></header></div>;
 const s=status,b=s.backups.find(x=>x.id===selected)??null,now=new Date();
 const restore=async()=>{
  if(!b||busy)return;setBusy(true);setError('');
  try{const r=await client.request({method:'POST',path:`/api/backups/${encodeURIComponent(b.id)}/restore`});setSheet(null);if(r.status!==200){setError(err(r,'The restore could not start.'));return;}setRestarting((r.body as {restarting:boolean}).restarting);}
  finally{setBusy(false);}
 };
 const remove=async()=>{
  if(!b||busy)return;setBusy(true);setError('');
  try{const r=await client.request({method:'DELETE',path:`/api/backups/${encodeURIComponent(b.id)}`});setSheet(null);if(r.status!==200){setError(err(r,'The backup could not be deleted.'));return;}setNotice('Backup deleted.');await load();}
  finally{setBusy(false);}
 };
 const show=()=>{if(b)void client.request({method:'POST',path:`/api/backups/${encodeURIComponent(b.id)}/show`});};
 const pushPlace=async(id:string)=>{
  if(busyPlace)return;setBusyPlace(id);setError('');setNotice('');
  try{const r=await client.request({method:'POST',path:`/api/backups/destinations/${encodeURIComponent(id)}/push`});if(r.status!==200){setError(err(r,'The backup could not be sent to that place.'));}else{setNotice('Backup sent and checked at the place.');}await load();}
  finally{setBusyPlace('');}
 };
/** Board SB1: only one place syncs. Turning it on here turns it off on the other, with Undo. */
 const setPlaceSync=async(d:Destination,on:boolean,undoing=false)=>{
  if(busyPlace)return;setBusyPlace(d.id);setError('');
  try{
   const r=await client.request({method:'PUT',path:`/api/backups/destinations/${encodeURIComponent(d.id)}/sync`,body:{on}});
   if(r.status!==200){setError(err(r,on?'Sync could not be turned on for that place.':'Sync could not be turned off.'));return;}
   const {previous}=r.body as {syncId:string|null;previous:string|null};
   const was=dests.find(x=>x.id===previous);
   if(undoing){setNotice('Undone.');setUndoSync(null);}
   else{setNotice(on?(was&&was.id!==d.id?`Sync moved to “${d.label}” from “${was.label}”.`:`Sync is on for “${d.label}”. Your other computers can bring your data from there.`):`Sync is off. “${d.label}” keeps your backups.`);
    setUndoSync(on?(was&&was.id!==d.id?{id:was.id,on:true}:{id:d.id,on:false}):{id:d.id,on:true});}
   announceSyncChange();
   await load();
  }finally{setBusyPlace('');}
 };
 const undoPlaceSync=()=>{const u=undoSync;const d=u&&dests.find(x=>x.id===u.id);if(u&&d)void setPlaceSync(d,u.on,true);};
 const removePlace=async(id:string)=>{
  if(busyPlace)return;setBusyPlace(id);setError('');
  try{const r=await client.request({method:'DELETE',path:`/api/backups/destinations/${encodeURIComponent(id)}`});if(r.status!==200){setError(err(r,'That place could not be removed.'));return;}setNotice('Place removed. The backups already on it stay.');announceSyncChange();await load();}
  finally{setBusyPlace('');}
 };
 const onListKey=(e:KeyboardEvent)=>{
  const i=s.backups.findIndex(x=>x.id===selected);
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();const n=s.backups[Math.min(s.backups.length-1,Math.max(0,i+(e.key==='ArrowDown'?1:-1)))];if(n){setSelected(n.id);list.current?.querySelector<HTMLElement>(`[data-id="${n.id}"]`)?.focus();}}
  if((e.key==='Delete'||e.key==='Backspace')&&b){e.preventDefault();setSheet('delete');}
 };
 if(restarting!==null)return <div className="backups" role="region" aria-label="Backups"><div className="backups-restarting" role="status"><UiIcon name="undo" size={22}/><strong>Putting the backup in place…</strong><p>{restarting?'Girru stops, puts the backup in place and starts again. Then you sign in again.':'Girru puts the backup in place the next time it starts. Start Girru again to finish.'}</p></div></div>;
 const part=(icon:UiIconName,label:string,ok:boolean)=><li><UiIcon name={icon} size={13}/><span>{label}</span><small data-ok={ok||undefined}>{ok?'checked':'not checked'}</small></li>;
 return <div className="backups" role="region" aria-label="Backups">
  <header className="settings-page-head backups-head"><div><h2 className="settings-page-title">Backups</h2><p className="settings-page-desc">Your data, saved every day by itself.</p></div>
   <button type="button" className="primary" disabled={busy||s.running} onClick={()=>void backUp()} title="Back up now"><UiIcon name="shield" size={14}/>{busy||s.running?'Backing up…':'Back up now'}</button></header>
  {s.lastError&&<p className="backups-alert" role="alert"><UiIcon name="alert" size={14}/>The last backup failed ({backupWhen(s.lastError.at,now)}): {s.lastError.message}. Girru tries again within the hour, or back up now.</p>}
  {s.lastRestore&&!s.lastRestore.ok&&<p className="backups-alert" role="alert"><UiIcon name="alert" size={14}/>The last restore did not finish: {s.lastRestore.error}. Your data is in the backup made just before it.</p>}
  {error&&<p className="backups-alert" role="alert">{error}</p>}
  {notice&&<p role="status" className="backups-notice">{notice}{undoSync&&<> <button type="button" className="link-button" onClick={undoPlaceSync}>Undo</button></>}</p>}
  <div className="backups-props">
   <div className="backups-prop"><UiIcon name="refresh" size={14}/><span>Runs</span><strong>Every day {s.runsAt} · and before every update</strong></div>
   <div className="backups-prop backups-kept"><UiIcon name="folder" size={14}/><span>Kept in</span><strong>{base(s.folder)}<span className="backups-path" dir="ltr">{home(s.folder)}</span></strong><span className="backups-prop-acts">{canRevealFolder()&&<button type="button" className="link" onClick={()=>revealFolder(s.folder)}>Reveal</button>}<button type="button" className="link" onClick={()=>setSheet('folder')}>Change</button></span></div>
   {s.cloud&&<p className="backups-alert" role="alert"><UiIcon name="alert" size={14}/>This folder syncs to the cloud. Backups hold the keys to your saved secrets; choose a folder on this computer.</p>}
   <button type="button" className="backups-prop" onClick={()=>setSheet('retention')} title="Change how long backups are kept"><UiIcon name="history" size={14}/><span>Keeps</span><strong>{s.keeps.days} days + {s.keeps.sundays} Sundays</strong><UiIcon name="chevron" size={12}/></button>
  </div>
  <section className="backups-places" aria-label="Where backups go">
   <header className="backups-places-head"><h3>Where backups go</h3><button type="button" className="tool" onClick={()=>setSheet('addplace')} title="Add a place"><UiIcon name="plus" size={15}/>Add a place</button></header>
   <p className="fine-print">Add an off-site copy — a drive, a NAS, SFTP, WebDAV or S3. Each copy is encrypted here first, so the place only ever holds scrambled data.</p>
   <ul className="backups-places-list">
    <li className="backups-place"><span className="backups-place-ico"><UiIcon name="folder" size={16}/></span><div className="backups-place-main"><strong>This computer</strong><small dir="ltr">{base(s.folder)} · always on</small></div><span className="backups-chip-status is-base">Baseline</span></li>
    {dests.map(d=>{const chip=placeChip(d.status);return <li key={d.id} className="backups-place"><span className="backups-place-ico"><UiIcon name={DEST_ICON[d.type]} size={16}/></span>
     <div className="backups-place-main"><strong>{d.label}</strong><small dir="ltr">{placeLocation(d)}{d.sync&&sync?.place?.id===d.id?` · ${lastSyncWords(sync,now)}`:d.status.lastOkAt?` · sent ${lower(backupWhen(d.status.lastOkAt,now))}`:''}</small>{chip.kind==='err'&&<small className="backups-place-err">{d.status.lastError}</small>}</div>
     <span className={`backups-chip-status is-${chip.kind}`}>{chip.label}</span>
     <div className="backups-place-actions">
      {canSync(d)&&<label className="backups-sync" title={d.sync?'This place syncs your data between your computers':'Sync your data between your computers through this place (only one place syncs)'}><input type="checkbox" checked={!!d.sync} disabled={!!busyPlace} onChange={e=>void setPlaceSync(d,e.currentTarget.checked)}/>Sync</label>}
      <button type="button" className="tool" disabled={!!busyPlace} onClick={()=>void pushPlace(d.id)} title="Send the latest backup to this place">{busyPlace===d.id?'Sending…':'Send now'}</button>
      <details className="st-menu"><summary className="tool" title="More" aria-label="More"><UiIcon name="more" size={15}/></summary><div role="menu">{canChangeFolder(d)&&<button type="button" role="menuitem" disabled={!!busyPlace||!!d.sync} title={d.sync?'Turn Sync off before changing the folder':undefined} onClick={e=>{(e.currentTarget.closest('details') as HTMLDetailsElement).open=false;setFolderPlace(d);}}><UiIcon name="folder" size={14}/>Change folder…</button>}<button type="button" role="menuitem" disabled={!!busyPlace} onClick={e=>{(e.currentTarget.closest('details') as HTMLDetailsElement).open=false;void removePlace(d.id);}}><UiIcon name="trash" size={14}/>Remove this place…</button></div></details>
     </div></li>;})}
   </ul>
  </section>
  <div className="backups-panes">
   <div className="backups-list" ref={list} role="listbox" aria-label="Backups list" onKeyDown={onListKey}>
    {!s.backups.length?<div className="backups-empty"><UiIcon name="shield" size={24}/><p>No backup yet. Back up now, or Girru makes the first one at {s.runsAt}.</p></div>
     :s.backups.map(x=><button key={x.id} type="button" role="option" data-id={x.id} aria-selected={x.id===selected} tabIndex={x.id===selected?0:-1} className="backups-row" onClick={()=>setSelected(x.id)} onDoubleClick={()=>{setSelected(x.id);setSheet('restore');}}>
      <UiIcon name={x.checked?'shield':'alert'} size={14}/><strong>{backupWhen(x.at,now)}</strong><span>{backupKind(x,now)}</span><small>{size(x.size)}</small></button>)}
    {s.backups.length>0&&<p className="fine-print backups-foot">Last backup: {lower(backupWhen(s.backups[0].at,now))}{s.backups[0].checked?', checked':''}. Next: {nextWhen(s.next,now)}.</p>}
   </div>
   <aside className="backups-inspector" aria-label="Selected backup">
    {!b?<p className="fine-print">Choose a backup to see what is in it.</p>:<>
     <small className="backups-kind">Backup · {backupKind(b,now)}</small>
     <h3>{backupWhen(b.at,now)}</h3>
     <ul className="backups-parts">{part('database','Your data (agents, chats, tasks, memory)',b.parts.data)}{part('shield','The audit log',b.parts.audit)}{part('key','The keys that unlock your saved secrets',b.parts.keys)}</ul>
     <p className="fine-print">{size(b.size)}{b.keepUntil?` · kept until ${day(b.keepUntil)}`:' · kept as a Sunday backup'} · made while Girru was running (a consistent copy).</p>
     <div className="backups-actions">
      <button type="button" disabled={!b.checked||busy} onClick={()=>setSheet('restore')} title={b.checked?'Restore this backup':'This backup did not pass its check'}><UiIcon name="undo" size={14}/>Restore…</button>
      <button type="button" className="tool" onClick={show} title="Show in Finder" aria-label="Show in Finder"><UiIcon name="folder" size={15}/></button>
      <details className="st-menu"><summary className="tool" title="More" aria-label="More"><UiIcon name="more" size={15}/></summary><div role="menu"><button type="button" role="menuitem" onClick={e=>{(e.currentTarget.closest('details') as HTMLDetailsElement).open=false;setSheet('delete');}}><UiIcon name="trash" size={14}/>Delete this backup…</button></div></details>
     </div>
     <p className="fine-print backups-note">Restore puts your data back as it was at this time. Girru first backs up today, so a restore can be undone.</p>
    </>}
   </aside>
  </div>
  {sheet==='restore'&&b&&<Sheet title={`Restore the backup from ${lower(backupWhen(b.at,now))}?`} onClose={()=>setSheet(null)} actions={<><button type="button" onClick={()=>setSheet(null)}>Cancel</button><button type="button" className="primary" disabled={busy} onClick={()=>void restore()}><UiIcon name="undo" size={14}/>{busy?'Backing up…':'Back up and restore'}</button></>}>
   <p>Your data goes back to how it was then. Anything made after that (chats, tasks, memory) leaves your data — it stays in a backup Girru makes right now, so you can bring it back.</p>
   <ul className="backups-steps"><li>Girru backs up now.</li><li>Girru stops, puts this backup in place, and starts again.</li><li>You sign in again.</li></ul>
  </Sheet>}
  {sheet==='delete'&&b&&<Sheet title="Delete this backup?" onClose={()=>setSheet(null)} actions={<><button type="button" onClick={()=>setSheet(null)}>Cancel</button><button type="button" className="primary danger" disabled={busy} onClick={()=>void remove()}>Delete</button></>}>
   <p>The backup from {lower(backupWhen(b.at,now))} is deleted for good. Your data and the other backups stay.</p>
  </Sheet>}
  {sheet==='folder'&&<FolderSheet client={client} status={s} onClose={()=>setSheet(null)} onSaved={async()=>{setSheet(null);setNotice('New backups go to the new folder. The old ones stay where they are.');await load();}}/>}
  {sheet==='retention'&&<RetentionSheet client={client} status={s} onClose={()=>setSheet(null)} onSaved={async(days)=>{setSheet(null);setNotice(`Backups are now kept for ${days} days. Older ones are removed, but never your last ${Math.max(3,s.keeps.min)}.`);await load();}}/>}
  {folderPlace&&<PlaceFolderSheet client={client} place={folderPlace} onClose={()=>setFolderPlace(null)} onSaved={async()=>{setFolderPlace(null);setNotice('New backups go to the new folder. The old ones stay where they were.');await load();}}/>}
  {sheet==='addplace'&&<AddPlaceSheet client={client} onClose={()=>setSheet(null)} onSaved={async(label)=>{setSheet(null);setNotice(`Added “${label}”. Use “Send now” to copy your latest backup there.`);await load();}}/>}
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
    if(r.status!==200){setCloud('idle');setFlowId('');setError(err(r,'The sign-in could not be checked.'));return;}
    const b=r.body as {status:string;connectionId?:string;account?:string|null;error?:string;userCode?:string;verificationUri?:string};
    if(b.status==='connected'){setConnectionId(b.connectionId||'');setAccount(b.account||'');setCloud('connected');setFlowId('');setTest('idle');}
    else if(b.status==='error'){setCloud('idle');setFlowId('');setError(b.error||'Couldn’t connect — check the app id and try again.');}
    else{if(b.userCode)setUserCode(b.userCode);if(b.verificationUri)setVerifyUri(b.verificationUri);}
   }catch{/* transient; keep polling */}
  };
  const t=window.setInterval(()=>void tick(),1500);void tick();
  return()=>{stop=true;window.clearInterval(t);};
 },[cloud,flowId,client]);
 const connect=async()=>{
  if(busy||!appKey.trim())return;if(type==='gdrive'&&!appSecret.trim())return;setBusy(true);setError('');
  try{const body:Record<string,unknown>={provider:type,appKey:appKey.trim()};if(type==='gdrive')body.appSecret=appSecret.trim();
   const r=await client.request({method:'POST',path:'/api/backups/cloud/connect',body});if(r.status!==200){setError(err(r,'The sign-in could not be started.'));return;}setFlowId((r.body as {flowId:string}).flowId);setCloud('connecting');}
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
  try{const r=await client.request({method:'POST',path:'/api/backups/destinations/test',body:buildBody()});if(r.status!==200){setTest('idle');setError(err(r,'That place could not be reached.'));return;}setTest('ok');}
  finally{setBusy(false);}
 };
 const save=async()=>{
  if(!canSave||busy)return;setBusy(true);setError('');
  try{const r=await client.request({method:'POST',path:'/api/backups/destinations',body:buildBody()});if(r.status!==200){setTest('idle');setError(err(r,'That place could not be added.'));return;}{const d=(r.body as {destination:Destination}).destination;onSaved(d.label,d.id);}}
  finally{setBusy(false);}
 };
 const field=(k:string,span:string,props:Record<string,unknown>={})=><label className="backups-field"><span>{span}</span><input value={v(k)} onChange={set(k)} spellCheck={false} {...props}/></label>;
 const reassure=type==='folder'
  ?'Encrypted here before it leaves — the place only ever holds scrambled data. A cloud-synced folder is fine too.'
  :type==='dropbox'
  ?'Girru uploads only encrypted files — Dropbox can’t read them. Your sign-in stays in your vault on this computer.'
  :type==='gdrive'
  ?'Girru uploads only encrypted files — Drive can’t read them, and Girru only ever sees the files it creates. Your sign-in stays in your vault on this computer.'
  :type==='onedrive'
  ?'Girru uploads only encrypted files — OneDrive can’t read them, and Girru only ever touches its own app folder. Your sign-in stays in your vault on this computer.'
  :'Encrypted here before it leaves — the place only ever holds scrambled data; your sign-in is kept in your vault.';
 // A cloud place before it is connected has its own Connect button in the body, so the footer shows only Cancel.
 const cloudPending=isCloud(type)&&cloud!=='connected';
 const actions=step===1
  ?<><button type="button" onClick={onClose}>Cancel</button><button type="button" className="primary" onClick={()=>{setError('');setStep(2);}}>Next</button></>
  :<><button type="button" onClick={onClose}>Cancel</button>{!cloudPending&&<span className="backups-add-actions">{test==='ok'?<span className="backups-test-ok"><UiIcon name="check" size={13}/>Reachable</span>:<button type="button" disabled={busy||!canSave} onClick={()=>void runTest()}>{test==='checking'?'Checking…':'Test'}</button>}<button type="button" className="primary" disabled={busy||!canSave} onClick={()=>void save()}>{busy&&test!=='checking'?'Adding…':'Add place'}</button></span>}</>;
 return <Sheet title="Add a place for backups" onClose={onClose} actions={actions}>
  {step===1?<>
   <div className="backups-step">Step 1 of 2 — choose the kind of place</div>
   <div className="backups-kgroup">On your own storage</div>
   <div className="backups-kinds" role="radiogroup" aria-label="Kind of place">
    {DEST_DIRECT.map(t=><button key={t} type="button" role="radio" aria-checked={type===t} className="backups-kind" onClick={()=>pickType(t)}>
     <span className="backups-place-ico"><UiIcon name={DEST_ICON[t]} size={16}/></span>
     <span className="backups-kind-main"><b>{DEST_LABELS[t]}</b><small>{DEST_DESC[t]}</small></span>
     <span className="backups-kind-radio" aria-hidden="true"/></button>)}
   </div>
   <div className="backups-kgroup">Cloud — your own account, encrypted</div>
   <div className="backups-kinds" role="radiogroup" aria-label="Cloud place">
    {DEST_CLOUD_READY.map(t=><button key={t} type="button" role="radio" aria-checked={type===t} className="backups-kind" onClick={()=>pickType(t)}>
     <span className="backups-place-ico"><UiIcon name={DEST_ICON[t]} size={16}/></span>
     <span className="backups-kind-main"><b>{DEST_LABELS[t]}</b><small>{DEST_DESC[t]}</small></span>
     <span className="backups-kind-radio" aria-hidden="true"/></button>)}
   </div>
   {DEST_CLOUD_COMING.length>0&&<div className="backups-kind is-coming" aria-disabled="true">
    <span className="backups-place-ico"><UiIcon name="globe" size={16}/></span>
    <span className="backups-kind-main"><b>{DEST_CLOUD_COMING.map(t=>DEST_LABELS[t]).join(' · ')}</b><small>Arrives with Girru Connect — coming soon</small></span>
    <span className="backups-chip-status is-base">Coming</span></div>}
  </>:<>
   <button type="button" className="backups-back" onClick={()=>{setError('');setStep(1);}}><UiIcon name="chevron" size={13}/>Kinds</button>
   <div className="backups-step">Step 2 of 2 — {DEST_LABELS[type]}</div>
   {type==='folder'&&<div className="backups-fields">
    <label className="backups-field"><span>Folder</span><div className="backups-folderpick"><input value={v('folder')} onChange={set('folder')} autoFocus spellCheck={false} placeholder="/Volumes/My Drive/Girru" aria-label="Destination folder" onKeyDown={(e:KeyboardEvent)=>{if(e.key==='Enter'&&canSave)void save();}}/>{pick&&<button type="button" className="tool" onClick={()=>void choose()}>Choose…</button>}</div></label>
   </div>}
   {type==='sftp'&&<>
    {hosts&&hosts.length>0&&<>
     <div className="backups-kgroup" style={{marginTop:0}}>From your servers</div>
     <div className="backups-kinds">
      {hosts.map(h=><div key={h.alias} className="backups-kind backups-sshhost">
       <span className="backups-place-ico"><UiIcon name="server" size={16}/></span>
       <span className="backups-kind-main"><b>{h.alias}</b><small dir="ltr">{h.login?h.login+'@':''}{h.host||h.alias}{h.port&&h.port!==22?':'+h.port:''}{h.keyName?` · key ${h.keyName}`:''} · from ~/.ssh/config</small></span>
       <button type="button" className="tool" onClick={()=>useHost(h)}>Use</button></div>)}
     </div>
     <p className="fine-print">Found in your ~/.ssh/config — pick one to fill the fields, or type your own below.</p>
    </>}
    <div className="backups-kgroup">Where</div>
    <div className="backups-fields">
     {field('host','Host',{autoFocus:true,placeholder:'backup.example.com','aria-label':'SFTP host'})}
     <div className="backups-grid2">{field('port','Port',{type:'number',min:1,max:65535,'aria-label':'SFTP port'})}{field('path','Folder on the server (optional)',{placeholder:'/srv/backups or backups','aria-label':'Remote folder',title:'A full path starting with / or a folder inside your home folder'})}</div>
    </div>
    <div className="backups-kgroup">Sign-in</div>
    <div className="backups-fields">
     {field('username','User',{placeholder:'girru','aria-label':'SFTP user'})}
     <div className="backups-place-types" role="radiogroup" aria-label="How to sign in">
      <button type="button" role="radio" aria-checked={auth==='password'} className="backups-type" onClick={()=>{setAuth('password');setTest('idle');}}>Password</button>
      <button type="button" role="radio" aria-checked={auth==='key'} className="backups-type" onClick={()=>{setAuth('key');setTest('idle');}}>Private key</button>
     </div>
     {keyName&&<p className="fine-print">This server uses the key <code>{keyName}</code> from ~/.ssh. Paste it below, or use a password — Girru never reads your key files.</p>}
     {auth==='password'?field('password','Password',{type:'password','aria-label':'SFTP password',autoComplete:'off'}):<>
      <label className="backups-field"><span>Private key</span><textarea value={v('privateKey')} onChange={set('privateKey')} rows={4} spellCheck={false} placeholder="-----BEGIN OPENSSH PRIVATE KEY-----" aria-label="SFTP private key"/></label>
      {field('passphrase','Key passphrase (optional)',{type:'password','aria-label':'Key passphrase',autoComplete:'off'})}
     </>}
    </div>
   </>}
   {type==='webdav'&&<>
    <div className="backups-kgroup">Where</div>
    <div className="backups-fields">{field('url','Address',{autoFocus:true,placeholder:'https://dav.example.com/remote.php/dav/files/me','aria-label':'WebDAV address'})}</div>
    <div className="backups-kgroup">Sign-in</div>
    <div className="backups-fields"><div className="backups-grid2">{field('username','User',{'aria-label':'WebDAV user'})}{field('password','Password',{type:'password','aria-label':'WebDAV password',autoComplete:'off'})}</div></div>
   </>}
   {type==='s3'&&<>
    <div className="backups-kgroup">Where</div>
    <div className="backups-fields">
     {field('endpoint','Endpoint',{autoFocus:true,placeholder:'https://s3.eu-central-1.amazonaws.com','aria-label':'S3 endpoint'})}
     <div className="backups-grid2">{field('bucket','Bucket',{placeholder:'my-backups','aria-label':'S3 bucket'})}{field('region','Region',{placeholder:'us-east-1','aria-label':'S3 region'})}</div>
     {field('prefix','Folder in the bucket (optional)',{placeholder:'girru','aria-label':'S3 prefix'})}
    </div>
    <div className="backups-kgroup">Sign-in</div>
    <div className="backups-fields"><div className="backups-grid2">{field('accessKeyId','Access key ID',{'aria-label':'S3 access key id',autoComplete:'off'})}{field('secretAccessKey','Secret key',{type:'password','aria-label':'S3 secret key',autoComplete:'off'})}</div></div>
   </>}
   {isCloud(type)&&(cloud==='connected'?<>
    <div className="backups-kgroup" style={{marginTop:0}}>Connected</div>
    {account&&<div className="backups-acc"><span className="backups-dot" aria-hidden="true"/>{account} · signed in</div>}
    <label className="backups-field"><span>Folder</span><div className="backups-folder-static" dir="ltr">{type==='dropbox'?'Apps / Girru Backups':type==='onedrive'?'OneDrive / Apps / girru-offsite':'Google Drive / girru-offsite'}</div></label>
    <p className="fine-print">{type==='dropbox'?'Girru keeps your backups inside its own folder in your Dropbox — it can’t see anything else in your account.':type==='onedrive'?'Girru only ever touches its own app folder in your OneDrive — it can’t read anything else in your account.':'Girru only ever sees the backup files it creates in your Drive — it can’t read anything else in your account.'}</p>
   </>:cloud==='connecting'?<>
    <div className="backups-kgroup" style={{marginTop:0}}>Connecting</div>
    {type==='onedrive'?<>
     {userCode?<>
      <p className="backups-notice" role="status">Go to <code>{verifyUri?verifyUri.replace(/^https?:\/\//,''):'microsoft.com/devicelogin'}</code> and enter this code — this finishes on its own.</p>
      <div className="backups-devicecode" dir="ltr"><code aria-label="Device code">{userCode}</code></div>
      <button type="button" className="tool" onClick={()=>{try{void navigator.clipboard?.writeText(userCode);}catch{/* clipboard blocked; the code is on screen */}}}><UiIcon name="copy" size={14}/>Copy code</button>
     </>:<p className="backups-notice" role="status">Getting your sign-in code from Microsoft…</p>}
    </>:<p className="backups-notice" role="status">Opened your browser. Approve Girru there, then come back — this finishes on its own.</p>}
    <button type="button" className="tool backups-cancel-connect" onClick={cancelConnect}><UiIcon name="close" size={14}/>Cancel</button>
   </>:type==='dropbox'?<>
    <div className="backups-kgroup" style={{marginTop:0}}>Your Dropbox app key</div>
    <div className="backups-fields"><label className="backups-field"><span>App key</span><input value={appKey} onChange={e=>{setAppKey(e.target.value);setError('');}} autoFocus spellCheck={false} placeholder="e.g. 9x2k…" aria-label="Dropbox app key" autoComplete="off" onKeyDown={(e:KeyboardEvent)=>{if(e.key==='Enter'&&appKey.trim())void connect();}}/></label></div>
    <button type="button" className="link backups-help-toggle" aria-expanded={showHelp} onClick={()=>setShowHelp(h=>!h)}>How to get this (5 min, free)</button>
    {showHelp&&<ol className="backups-steps">
     <li>In your Dropbox account open <b>App Console → Create app</b>.</li>
     <li>Pick <b>Scoped access</b>, then <b>App folder</b> — Girru only ever touches its own folder.</li>
     <li>On <b>Permissions</b>, tick <code>files.content.read</code>, <code>files.content.write</code> and <code>files.metadata.read/write</code>.</li>
     <li>On <b>Settings</b>, add the redirect URI <code>{LOOPBACK_REDIRECT}</code>, then copy the <b>App key</b> here.</li>
    </ol>}
    <button type="button" className="primary backups-connect" disabled={busy||!appKey.trim()} onClick={()=>void connect()}><UiIcon name="link" size={14}/>Connect Dropbox</button>
    <div className="backups-reassure"><UiIcon name="lock" size={14}/><span>It’s your own Dropbox app — Girru keeps nothing on its servers.</span></div>
   </>:type==='onedrive'?<>
    <div className="backups-kgroup" style={{marginTop:0}}>Your Azure app (client) id</div>
    <div className="backups-fields"><label className="backups-field"><span>Application (client) ID</span><input value={appKey} onChange={e=>{setAppKey(e.target.value);setError('');}} autoFocus spellCheck={false} placeholder="00000000-0000-…" aria-label="Azure application client id" autoComplete="off" onKeyDown={(e:KeyboardEvent)=>{if(e.key==='Enter'&&appKey.trim())void connect();}}/></label></div>
    <button type="button" className="link backups-help-toggle" aria-expanded={showHelp} onClick={()=>setShowHelp(h=>!h)}>How to get this (5 min, free)</button>
    {showHelp&&<ol className="backups-steps">
     <li>Open <b>portal.azure.com</b> → <b>Microsoft Entra ID → App registrations → New registration</b> — it’s free.</li>
     <li>For <b>Supported account types</b>, pick <b>Personal Microsoft accounts</b>.</li>
     <li>Under <b>Authentication → Advanced settings</b>, turn on <b>Allow public client flows</b> (this enables the device code).</li>
     <li>Copy the <b>Application (client) ID</b> here. Girru asks only for the <code>Files.ReadWrite.AppFolder</code> scope — its own folder only.</li>
    </ol>}
    <button type="button" className="primary backups-connect" disabled={busy||!appKey.trim()} onClick={()=>void connect()}><UiIcon name="link" size={14}/>Connect OneDrive</button>
    <div className="backups-reassure"><UiIcon name="lock" size={14}/><span>It’s your own Azure app — Girru keeps nothing on its servers.</span></div>
   </>:<>
    <div className="backups-kgroup" style={{marginTop:0}}>Your Google OAuth client</div>
    <div className="backups-fields">
     <label className="backups-field"><span>Client ID</span><input value={appKey} onChange={e=>{setAppKey(e.target.value);setError('');}} autoFocus spellCheck={false} placeholder="…apps.googleusercontent.com" aria-label="Google client ID" autoComplete="off"/></label>
     <label className="backups-field"><span>Client secret</span><input type="password" value={appSecret} onChange={e=>{setAppSecret(e.target.value);setError('');}} spellCheck={false} placeholder="GOCSPX-…" aria-label="Google client secret" autoComplete="off" onKeyDown={(e:KeyboardEvent)=>{if(e.key==='Enter'&&appKey.trim()&&appSecret.trim())void connect();}}/></label>
    </div>
    <button type="button" className="link backups-help-toggle" aria-expanded={showHelp} onClick={()=>setShowHelp(h=>!h)}>How to get this (5 min, free)</button>
    {showHelp&&<ol className="backups-steps">
     <li>Open <b>console.cloud.google.com</b> and make (or pick) a project — it’s free.</li>
     <li>Under <b>APIs &amp; Services → OAuth consent screen</b>, choose <b>External</b> and add yourself as a test user.</li>
     <li>Under <b>Credentials → Create credentials → OAuth client ID</b>, pick <b>Desktop app</b>.</li>
     <li>Add the redirect URI <code>{LOOPBACK_REDIRECT}</code>, then copy the <b>Client ID</b> and <b>Client secret</b> here.</li>
     <li>Girru asks only for the <code>drive.file</code> scope — it can touch only the backup files it creates.</li>
    </ol>}
    <button type="button" className="primary backups-connect" disabled={busy||!appKey.trim()||!appSecret.trim()} onClick={()=>void connect()}><UiIcon name="link" size={14}/>Connect Google Drive</button>
    <div className="backups-reassure"><UiIcon name="lock" size={14}/><span>It’s your own Google app — Girru keeps nothing on its servers.</span></div>
   </>)}
   {!cloudPending&&<><label className="backups-field" style={{marginTop:'11px'}}><span>Name (optional)</span><input value={label} onChange={e=>setLabel(e.target.value)} placeholder={DEST_LABELS[type]} aria-label="Place name"/></label>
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
  if(!valid){setError(`Choose between ${min} and ${max} days.`);return;}
  setBusy(true);setError('');
  try{const r=await client.request({method:'PUT',path:'/api/backups/retention',body:{keepDays:clamped}});if(r.status!==200){setError(err(r,'That could not be saved.'));return;}onSaved((r.body as {keepDays:number}).keepDays);}
  finally{setBusy(false);}
 };
 return <Sheet title="How long to keep backups" onClose={onClose} actions={<><button type="button" onClick={onClose}>Cancel</button><button type="button" className="primary" disabled={busy||!valid} onClick={()=>void save()}>{busy?'Saving…':'Save'}</button></>}>
  <div className="backups-keepfor" role="group" aria-label="Keep backups for">
   {presets.map(p=><button key={p} type="button" className="backups-chip" aria-pressed={clamped===p} onClick={()=>setDays(p)}>{p} days</button>)}
  </div>
  <label className="backups-field"><span>Or a custom number of days</span><input type="number" min={min} max={max} value={Number.isFinite(days)?days:''} onChange={e=>setDays(e.target.value===''?NaN:Number(e.target.value))} onKeyDown={e=>{if(e.key==='Enter')void save();}} aria-label="Days to keep backups"/></label>
  <p className="fine-print">Backups older than this are removed on their own. Your newest {min} backups are always kept, and backups made before an update stay for {status.keeps.beforeUpdateDays} days.</p>
  {error&&<p className="backups-alert" role="alert">{error}</p>}
 </Sheet>;
}

function FolderSheet({client,status,onClose,onSaved}:{client:SessionClient;status:Extract<BackupStatus,{available:true}>;onClose:()=>void;onSaved:()=>void}){
 const [folder,setFolder]=useState(home(status.folder)),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const cloud=/(Library\/Mobile Documents|iCloud|Dropbox|Google Drive|OneDrive|CloudStorage|Box Sync)/i.test(folder);
 const save=async()=>{setBusy(true);setError('');try{const r=await client.request({method:'PUT',path:'/api/backups/folder',body:{folder}});if(r.status!==200){setError(err(r,'That folder cannot be used.'));return;}onSaved();}finally{setBusy(false);}};
 return <Sheet title="Where backups are kept" onClose={onClose} actions={<><button type="button" onClick={onClose}>Cancel</button><button type="button" className="primary" disabled={busy||!folder.trim()} onClick={()=>void save()}>Use this folder</button></>}>
  <label className="backups-field"><span>Folder</span><input autoFocus value={folder} onChange={e=>setFolder(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')void save();}} aria-label="Backup folder" spellCheck={false}/></label>
  <p className="fine-print">A folder on this computer, outside the data folder. Girru makes it if it is not there, and only you can open it.{status.folder!==status.defaultFolder&&<> <button type="button" className="link" onClick={()=>setFolder(home(status.defaultFolder))}>Use the usual folder</button></>}</p>
  {cloud&&<p className="backups-alert" role="alert"><UiIcon name="alert" size={14}/>This folder syncs to the cloud. Backups hold the keys to your saved secrets.</p>}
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
 sftp:{label:'Folder on the server',hint:'A full path such as /srv/backups, or a folder inside the user\u2019s home folder. Empty means the home folder.',placeholder:'/srv/backups'},
 s3:{label:'Folder in the bucket',hint:'Empty means the top of the bucket.',placeholder:'girru'},
 webdav:{label:'Address',hint:'The same server, with the folder you want at the end.',placeholder:'https://dav.example.com/remote.php/dav/files/me'},
 folder:{label:'Folder',hint:'A drive or NAS folder, outside the data folder.',placeholder:'/Volumes/Backup Drive'},
};
function PlaceFolderSheet({client,place,onClose,onSaved}:{client:SessionClient;place:Destination;onClose:()=>void;onSaved:()=>void}){
 const [folder,setFolder]=useState(placeFolderValue(place)),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const words=PLACE_FOLDER[place.type]??PLACE_FOLDER.folder,pick=place.type==='folder'?folderPicker():undefined;
 const required=place.type==='folder'||place.type==='webdav';
 const save=async()=>{setBusy(true);setError('');try{const r=await client.request({method:'PUT',path:`/api/backups/destinations/${encodeURIComponent(place.id)}/folder`,body:{folder:folder.trim()}});if(r.status!==200){setError(err(r,'That folder cannot be used.'));return;}onSaved();}finally{setBusy(false);}};
 const choose=async()=>{if(!pick)return;const got=await pick({multiple:false}).catch(()=>[] as string[]);if(got[0])setFolder(got[0]);};
 return <Sheet title={`Where \u201c${place.label}\u201d keeps backups`} onClose={onClose} actions={<><button type="button" onClick={onClose}>Cancel</button><button type="button" className="primary" disabled={busy||(required&&!folder.trim())} onClick={()=>void save()}>{busy?'Checking\u2026':'Use this folder'}</button></>}>
  <label className="backups-field"><span>{words.label}</span><div className="backups-folderpick"><input autoFocus value={folder} onChange={e=>setFolder(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!busy)void save();}} placeholder={words.placeholder} aria-label={words.label} spellCheck={false} dir="ltr"/>{pick&&<button type="button" className="tool" onClick={()=>void choose()}>Choose\u2026</button>}</div></label>
  <p className="fine-print">{words.hint} Girru checks the new folder before it is used; backups already sent stay in the old one.</p>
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
