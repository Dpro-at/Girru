import {useCallback,useEffect,useRef,useState} from 'react';
import type {SessionClient} from './session';
import {UiIcon} from './ui-icons';
import type {UiIconName} from './ui-icons';
import {ContextMenu,Popover,Sheet,useMenu} from './desktop-ui';
import {AddPlaceSheet} from './SettingsBackups';
import { tr, trn, dateLocale } from './i18n';
import {useAccountStatus} from './ComputerJoin';

/**
 * REMOTE-DB-01, boards DB1–DB3: Settings › Database, the Link a server sheet and
 * the footer item. Girru keeps working on this computer's database; with a server
 * linked, every change also goes to the owner's own server (locked with their key),
 * and every computer they sign in on opens the same work.
 */
export type OnlineView={on:boolean;placeId:string|null;since:string|null;busy:boolean;waiting:number;lastSentAt:number|null;lastReceivedAt:number|null;problem:string|null;problemAt:number|null;needsUpdate:boolean;
 computers:{id:string;me:boolean;lastAt:number|null}[];place:{id:string;label:string;type:string;where:string}|null;/** KEEP-ONLINE: the key comes from the Girru password (no separate recovery key). */keyFrom?:'password'};
type Place={id:string;label:string;type:string;config:Record<string,string>};
type Power='root'|'sudo'|'limited';
export const ONLINE_CHANGED_EVENT='girru:online-changed';

const NEEDS_YOU=new Set(['online_wrong_key','online_file_damaged','online_missing_changes','online_key_missing']);
const clock=(ms:number|null)=>{if(!ms)return '';const d=new Date(ms),now=new Date();const t=d.toLocaleTimeString(dateLocale(), {hour:'2-digit',minute:'2-digit'});return d.toDateString()===now.toDateString()?tr('settings-database.todayAt',{time:t}):`${d.toLocaleDateString(dateLocale(), {day:'numeric',month:'short'})} ${t}`;};

/** Board DB3: the one word for the state, quiet when all is well. Pure, for the tests. */
export function onlineState(v:Pick<OnlineView,'on'|'busy'|'waiting'|'problem'|'problemAt'|'lastSentAt'|'needsUpdate'>,online=true):{text:string;kind:'ok'|'busy'|'wait'|'warn'|'err';icon:UiIconName;tip:string}{
 if(v.needsUpdate)return {text:tr('settings-database.stateNeedsYou'),kind:'err',icon:'key',tip:tr('settings-database.tipAnotherComputerUsesNewerGirru')};
 if(v.problem==='online_memory_encrypted')return {text:tr('settings-database.statePaused'),kind:'warn',icon:'lock',tip:tr('settings-database.tipMemoryEncryptionIsOn')};
 if(v.problem&&NEEDS_YOU.has(v.problem))return {text:tr('settings-database.stateNeedsYou'),kind:'err',icon:'key',tip:v.problem==='online_missing_changes'?tr('settings-database.tipSomeChangesAreMissing'):tr('settings-database.tipServerHoldsWorkCannotOpen')};
 if(!online&&v.waiting>0)return {text:tr('settings-database.stateWaiting',{count:v.waiting}),kind:'wait',icon:'upload',tip:tr('settings-database.tipNoInternetChangesGoOut',{count:v.waiting})};
 if(v.problem)return {text:tr('settings-database.stateNotAnswering'),kind:'warn',icon:'cloudOff',tip:v.problemAt?tr('settings-database.tipServerNotAnsweringSince',{since:clock(v.problemAt)}):tr('settings-database.tipServerNotAnswering')};
 if(v.busy||v.waiting>0)return {text:tr('settings-database.stateSending'),kind:'busy',icon:'upload',tip:tr('settings-database.tipSendingYourWork')};
 return {text:tr('settings-database.stateOnline'),kind:'ok',icon:'cloud',tip:v.lastSentAt?tr('settings-database.tipOnlineLastChangeSent',{time:clock(v.lastSentAt)}):tr('settings-database.stateOnline')};
}

export function useOnline(client:SessionClient,enabled:boolean,every=15_000){
 const [v,setV]=useState<OnlineView|null>(null);
 const load=useCallback(async()=>{const r=await client.request({method:'GET',path:'/api/backups/online'});if(r.status===200)setV(r.body as OnlineView);},[client]);
 useEffect(()=>{
  if(!enabled){setV(null);return;}
  let stopped=false;const look=()=>{if(!stopped)void load().catch(()=>{});};
  look();const t=window.setInterval(look,every);window.addEventListener('focus',look);window.addEventListener(ONLINE_CHANGED_EVENT,look);
  return()=>{stopped=true;window.clearInterval(t);window.removeEventListener('focus',look);window.removeEventListener(ONLINE_CHANGED_EVENT,look);};
 },[enabled,load,every]);
 return [v,load] as const;
}
const changed=()=>window.dispatchEvent(new Event(ONLINE_CHANGED_EVENT));
const err=(r:{body:unknown},fallback:string)=>(r.body as {error?:string})?.error??fallback;
const computerName=(c:{id:string;me:boolean},i:number)=>c.me?tr('settings-database.thisComputer'):i>1?tr('settings-database.anotherComputerNumber',{number:String(i)}):tr('settings-database.anotherComputer');

const KEPT:[UiIconName,string][]=[['message','settings-database.keptChats'],['users','settings-database.keptAgents'],['folder','settings-database.keptProjects'],['check','settings-database.keptTasks'],['brain','settings-database.keptMemory'],['gear','settings-database.keptSettingsShared']];

/** Board DB1: Settings › Database. */
export function SettingsDatabase({client,active=true}:{client:SessionClient;active?:boolean}){
 const [v,load]=useOnline(client,active,10_000);
 const [link,setLink]=useState(false),[unlock,setUnlock]=useState(false),[sheet,setSheet]=useState<null|'stop'|'key'>(null);
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const {menu,at,close}=useMenu();
 const sendNow=async()=>{setBusy(true);setError('');try{const r=await client.request({method:'POST',path:'/api/backups/online/send'});if(r.status!==200)setError(err(r,tr('settings-database.errYourWorkCouldNotBeSent')));else setNotice(tr('settings-database.sent'));}catch{setError(tr('settings-database.yourWorkCouldNotBe'));}finally{setBusy(false);void load();changed();}};
 const check=async()=>{if(!v?.placeId)return;setBusy(true);setError('');try{const r=await client.request({method:'POST',path:'/api/backups/online/check',body:{placeId:v.placeId}});if(r.status!==200)setError(err(r,tr('settings-database.errYourServerCouldNotBeChecked')));else setNotice(tr('settings-database.yourServerAnswersAndGirru'));}catch{setError(tr('settings-database.yourServerCouldNotBe'));}finally{setBusy(false);}};
 const stop=async()=>{setBusy(true);setError('');try{const r=await client.request({method:'DELETE',path:'/api/backups/online'});if(r.status!==200)setError(err(r,tr('settings-database.thatDidNotWork')));else{setSheet(null);setNotice(tr('settings-database.yourWorkIsNowOnly'));}}catch{setError(tr('settings-database.thatDidNotWork'));}finally{setBusy(false);void load();changed();}};
 useEffect(()=>{if(!notice)return;const t=window.setTimeout(()=>setNotice(''),6000);return()=>window.clearTimeout(t);},[notice]);
 if(!v)return <div className="backups db-page" role="region" aria-label={tr('settings-database.database')}><p className="fine-print">{tr('settings-database.loading')}</p></div>;
 const linked=v.on;
 const st=onlineState(v,typeof navigator==='undefined'||navigator.onLine);
 const others=v.computers.filter(c=>!c.me);
 return <div className="backups db-page" role="region" aria-label={tr('settings-database.database')}>
  <header className="settings-page-head backups-head"><div><h2 className="settings-page-title">{tr('settings-database.database')}</h2><p className="settings-page-desc">{linked?<span className={`db-state is-${st.kind}`}><UiIcon name={st.icon} size={13}/>{st.tip}</span>:tr('settings-database.yourChatsAgentsProjectsTasks')}</p></div>
   {linked&&<div className="db-head-acts"><button type="button" disabled={busy||v.busy} onClick={()=>void sendNow()} title={tr('settings-database.sendWhatIsWaitingAnd')}><UiIcon name="refresh" size={14}/>{busy||v.busy?tr('settings-database.sending'):tr('settings-database.sendNow')}</button>
    <button type="button" className="tool" title={tr('settings-database.more')} aria-label={tr('settings-database.more')} onClick={e=>at(e,[{label:tr('settings-database.checkTheServer'),icon:'server',run:()=>void check()},...(v.keyFrom==='password'?[]:[{label:tr('settings-database.showTheRecoveryKey'),icon:'key' as const,run:()=>setSheet('key')}]),'sep',{label:tr('settings-database.stopKeepingOnline'),icon:'unlink',danger:true,run:()=>setSheet('stop')}])}><UiIcon name="more" size={15}/></button></div>}
  </header>
  {error&&<p className="backups-alert" role="alert"><UiIcon name="alert" size={14}/>{error}</p>}
  {notice&&<p role="status" className="backups-notice">{notice}</p>}
  {!linked?<div className="db-empty">
   <span className="db-empty-ico"><UiIcon name="database" size={26}/></span>
   <h3>{tr('settings-database.yourWorkIsOnlyOn')}</h3>
   <p>{tr('settings-database.keepYourWorkOnYourServer')}</p>
   <button type="button" className="primary" onClick={()=>setLink(true)}><UiIcon name="link" size={14}/>{tr('settings-database.keepMyWorkOnline')}</button>
   <p className="fine-print">{tr('settings-database.anyServerYouReachWith')}</p>
   <button type="button" className="link-button" onClick={()=>setUnlock(true)}><UiIcon name="key" size={13}/>{tr('settings-database.yourWorkIsAlreadyOnline2')}</button>
  </div>:<>
   <ul className="backups-places-list db-rows">
    <li className="backups-place"><span className={`backups-place-ico db-ico is-${st.kind}`}><UiIcon name={st.icon} size={16}/></span><div className="backups-place-main"><strong>{tr('settings-database.onlineCopy')}</strong><small>{st.kind==='ok'?tr('settings-database.upToDate', { value: String(v.lastSentAt?' · last change sent '+clock(v.lastSentAt):'') }):st.tip}</small></div></li>
    <li className="backups-place"><span className="backups-place-ico"><UiIcon name="server" size={16}/></span><div className="backups-place-main"><strong>{tr('settings-database.yourServer')}</strong><small dir="ltr">{v.place?.where||v.place?.label||tr('settings-database.notFoundInBackupsPlaces')}</small></div></li>
    <li className="backups-place db-computers"><span className="backups-place-ico"><UiIcon name="screen" size={16}/></span><div className="backups-place-main"><strong>{tr('settings-database.yourComputers')}</strong>
     {v.computers.map((c,i)=><small key={c.id}><span className={`db-dot${c.me||(c.lastAt&&Date.now()-c.lastAt<86_400_000)?' is-on':''}`} aria-hidden="true"/>{computerName(c,i)} · {c.me?(v.waiting?tr('settings-database.changesWaiting', { count: v.waiting }):tr('settings-database.allSent')):c.lastAt?tr('settings-database.changesTaken', { clock: String(clock(c.lastAt)) }):tr('settings-database.notSeenYet')}</small>)}
     {!others.length&&<small className="fine-print">{tr('settings-database.signInOnAnotherComputer')}</small>}
    </div></li>
   </ul>
   <section className="db-kept" aria-label={tr('settings-database.keptOnline')}><h3>{tr('settings-database.keptOnline')}</h3><ul>{KEPT.map(([i,t])=><li key={t}><UiIcon name={i} size={13}/>{tr(t)}</li>)}</ul>
    <p className="fine-print">{trn('settings-database.localAiModelsFolderAccess', { strong: <strong>{tr('settings-database.staysOnEachComputer')}</strong> })}</p>
    <p className="fine-print"><UiIcon name="lock" size={12}/> {tr('settings-database.everythingIsLockedWithYour')}</p>
   </section>
  </>}
  <ContextMenu menu={menu} onClose={close}/>
  {unlock&&<UnlockSheet client={client} onClose={()=>setUnlock(false)}/>}
  {link&&<LinkServerSheet client={client} onClose={()=>{setLink(false);void load();changed();}}/>}
  {sheet==='stop'&&<Sheet title={tr('settings-database.stopKeepingYourWorkOnline')} onClose={()=>setSheet(null)} actions={<><button type="button" onClick={()=>setSheet(null)}>{tr('settings-database.cancel')}</button><button type="button" className="primary danger" disabled={busy} onClick={()=>void stop()}>{tr('settings-database.stopKeepingOnline2')}</button></>}>
   <p>{tr('settings-database.yourWorkStaysOnThis')}</p>
  </Sheet>}
  {sheet==='key'&&<RecoveryKeySheet client={client} onClose={()=>setSheet(null)}/>}
 </div>;
}

/** DB2 step 4 and ⋯ › Show the recovery key: shown only on request; Save as a file writes it where the owner chooses. */
function RecoveryKeySheet({client,onClose,done}:{client:SessionClient;onClose:()=>void;done?:boolean}){
 const [key,setKey]=useState(''),[error,setError]=useState('');
 const show=async()=>{try{const r=await client.request({method:'GET',path:'/api/backups/online/recovery-key'});if(r.status!==200){setError(err(r,tr('settings-database.theKeyCouldNotBe')));return;}setKey((r.body as {key:string}).key);}catch{setError(tr('settings-database.theKeyCouldNotBe'));}};
 const save=async()=>{let k=key;if(!k){const r=await client.request({method:'GET',path:'/api/backups/online/recovery-key'});if(r.status!==200){setError(err(r,tr('settings-database.theKeyCouldNotBe')));return;}k=(r.body as {key:string}).key;}
  const url=URL.createObjectURL(new Blob([`Girru recovery key\n\n${k}\n\nKeep this file safe. With it, your work online can be opened again if every computer is lost.\n`],{type:'text/plain'}));
  const a=document.createElement('a');a.href=url;a.download='Girru recovery key.txt';a.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);};
 return <Sheet title={done?tr('settings-database.yourWorkIsOnline'):tr('settings-database.yourRecoveryKey')} onClose={onClose} actions={<button type="button" className="primary" onClick={onClose}>{tr('settings-database.done')}</button>}>
  {done&&<p>{tr('settings-database.signInOnAnotherComputer2')}</p>}
  <div className="db-key"><UiIcon name="key" size={16}/><div>{trn('settings-database.yourOtherComputersGetThe', { strong: <strong>{tr('settings-database.yourRecoveryKey2')}</strong> })}</div></div>
  {key?<code className="db-key-text" dir="ltr">{key}</code>:null}
  {error&&<p className="backups-alert" role="alert">{error}</p>}
  <div className="db-key-acts">{!key&&<button type="button" onClick={()=>void show()}><UiIcon name="eye" size={14}/>{tr('settings-database.showIt')}</button>}<button type="button" onClick={()=>void save()}><UiIcon name="download" size={14}/>{tr('settings-database.saveAsAFile')}</button></div>
 </Sheet>;
}

/** The SFTP and folder places to choose a server from, with Add a server… (DB2 step 1, DB4 1b). */
function ServerPicker({places,pick,onPick,onAdd}:{places:Place[]|null;pick:string;onPick:(id:string)=>void;onAdd:()=>void}){
 if(places===null)return <p className="fine-print">{tr('settings-database.loading')}</p>;
 return <div className="db-places" role="radiogroup" aria-label={tr('settings-database.yourServer')}>
  {places.map(p=><label key={p.id} className="db-place"><input type="radio" name="db-place" checked={pick===p.id} onChange={()=>onPick(p.id)}/><UiIcon name={p.type==='sftp'?'server':'folder'} size={15}/><span><strong>{p.label}</strong><small dir="ltr">{p.type==='sftp'?`${p.config.username?p.config.username+'@':''}${p.config.host??''}`:p.config.folder??''}</small></span></label>)}
  <button type="button" className="db-place db-place-add" onClick={onAdd}><UiIcon name="plus" size={15}/><span><strong>{tr('settings-database.addAServer')}</strong><small>{tr('settings-database.fromYourSshConfigOr')}</small></span></button>
 </div>;
}
function useServerPlaces(client:SessionClient){
 const [places,setPlaces]=useState<Place[]|null>(null),[pick,setPick]=useState('');
 const loadPlaces=useCallback(async(select?:string)=>{const r=await client.request({method:'GET',path:'/api/backups/destinations'});const list=r.status===200?((r.body as {destinations:Place[]}).destinations??[]).filter(d=>d.type==='sftp'||d.type==='folder'):[];setPlaces(list);setPick(p=>select??(p||list[0]?.id||''));},[client]);
 useEffect(()=>{void loadPlaces().catch(()=>setPlaces([]));},[loadPlaces]);
 return {places,pick,setPick,loadPlaces};
}

/** KEEP-ONLINE: the Girru password field (DB1 corrected 2026-12-14): typed once; it makes the key on this computer only. */
function PasswordField({value,onChange,onEnter}:{value:string;onChange:(v:string)=>void;onEnter:()=>void}){
 return <label className="db-key-field"><span>{tr('settings-database.girruPassword')}</span>
  <input type="password" autoComplete="current-password" spellCheck={false} value={value} onChange={e=>onChange(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')onEnter();}}/>
 </label>;
}

/** The key as written in a saved key file or typed: 13 groups of 4 letters and digits. */
export function keyFromText(text:string):string{const m=/\b[0-9A-Za-z]{4}(?:[\s-]+[0-9A-Za-z]{4}){12}\b/.exec(text);return m?m[0].toUpperCase().replace(/[\s-]+/g,'-'):'';}

/**
 * Board DB4 1b: none of your other computers is on. Open Girru on one of them and this
 * computer gets the key by itself; or choose your server again and type the recovery key.
 */
export function UnlockSheet({client,onClose}:{client:SessionClient;onClose:()=>void}){
 const {places,pick,setPick,loadPlaces}=useServerPlaces(client);
 const [adding,setAdding]=useState(false),[key,setKey]=useState(''),[password,setPassword]=useState('');
 const account=useAccountStatus(client);const [olderKey,setOlderKey]=useState(false);
 const withPassword=account?.password?.set===true&&!olderKey;
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[done,setDone]=useState<null|{restarting:boolean}>(null);
 const file=useRef<HTMLInputElement>(null);
 const readFile=async(f:File|undefined)=>{if(!f)return;if(f.size>10_000){setError(tr('settings-database.thatFileIsNotA'));return;}const k=keyFromText(await f.text());if(k){setKey(k);setError('');}else setError(tr('settings-database.noRecoveryKeyWasFound'));};
 const unlock=async()=>{if(!pick||(withPassword?!password:!key.trim()))return;setBusy(true);setError('');
  try{const r=await client.request({method:'POST',path:'/api/backups/online/unlock',body:withPassword?{placeId:pick,password}:{placeId:pick,key:key.trim()}});
   if(r.status!==200){setError(err(r,tr('settings-database.errYourWorkCouldNotBeOpened')));return;}
   setDone({restarting:(r.body as {restarting:boolean}).restarting});}
  catch{setError(tr('settings-database.yourWorkCouldNotBe2'));}
  finally{setBusy(false);}};
 if(adding)return <AddPlaceSheet client={client} start="sftp" onClose={()=>setAdding(false)} onSaved={(_l,id)=>{setAdding(false);void loadPlaces(id);}}/>;
 if(!done&&withPassword&&places!==null&&places.length===0)return <AccountPlacesSheet client={client} onClose={onClose} onAdd={()=>setAdding(true)}/>;
 if(done)return <Sheet title={tr('settings-database.everythingIsHere')} onClose={()=>{}}>
  <p>{tr('settings-database.yourChatsAgentsProjectsAnd')}</p>
  <p className="fine-print">{done.restarting?tr('settings-database.localAiModelsAndFolder'):tr('settings-database.startGirruAgainToFinish')}</p>
 </Sheet>;
 return <Sheet title={tr('settings-database.unlockYourWork')} onClose={onClose} actions={<><button type="button" onClick={onClose}>{tr('settings-database.cancel')}</button><button type="button" className="primary" disabled={busy||!pick||(withPassword?!password:!key.trim())} onClick={()=>void unlock()}>{busy?tr('settings-database.unlocking'):tr('settings-database.unlock')}</button></>}>
  <p>{withPassword?tr('settings-database.unlockWithPassword'):tr('settings-database.withAGirruAccountYour')}</p>
  <ServerPicker places={places} pick={pick} onPick={setPick} onAdd={()=>setAdding(true)}/>
  {withPassword?<><PasswordField value={password} onChange={setPassword} onEnter={()=>void unlock()}/>
   <button type="button" className="link-button" onClick={()=>{setOlderKey(true);setError('');}}>{tr('settings-database.useOlderRecoveryKey')}</button></>:<>
  {account?.password?.set===true&&<button type="button" className="link-button" onClick={()=>{setOlderKey(false);setError('');}}>{tr('settings-database.usePasswordInstead')}</button>}
  <label className="db-key-field"><span>{tr('settings-database.recoveryKey')}</span>
   <input type="text" dir="ltr" autoComplete="off" spellCheck={false} value={key} placeholder={tr('settings-database.xxxxXxxxXxxx')} onChange={e=>setKey(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')void unlock();}}/>
  </label>
  <div className="db-key-acts"><button type="button" onClick={()=>file.current?.click()}><UiIcon name="folder" size={14}/>{tr('settings-database.openTheSavedKeyFile')}</button>
   <input ref={file} type="file" accept=".txt,text/plain" hidden onChange={e=>{void readFile(e.target.files?.[0]);e.target.value='';}}/></div></>}
  <p className="fine-print">{tr('settings-database.thisComputerIsBackedUp')}</p>
  {error&&<p className="backups-alert" role="alert">{error}</p>}
 </Sheet>;
}

type AccountPlace={id:string;type:string;label:string;where:string;online:boolean;canOpen:boolean;signIn:'server'|'none'};
/**
 * NEWPC-PLACES-01 (Mohamed, 2026-12-14): a new computer knows where the work is. The Girru password opens the
 * place list kept (sealed) in the account; the owner signs in to the server once and the work comes from it.
 * No other computer has to be on. The server sign-in stays in this computer's vault.
 */
function AccountPlacesSheet({client,onClose,onAdd}:{client:SessionClient;onClose:()=>void;onAdd:()=>void}){
 const [password,setPassword]=useState(''),[list,setList]=useState<AccountPlace[]|null>(null),[pick,setPick]=useState('');
 const [serverPassword,setServerPassword]=useState(''),[useKey,setUseKey]=useState(false),[privateKey,setPrivateKey]=useState(''),[passphrase,setPassphrase]=useState('');
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[done,setDone]=useState<null|{restarting:boolean}>(null);
 const place=list?.find(p=>p.id===pick);
 const openList=async()=>{if(!password||busy)return;setBusy(true);setError('');
  try{const r=await client.request({method:'POST',path:'/api/backups/account-places/open',body:{password}});
   if(r.status!==200){setError(err(r,tr('settings-database.placesCouldNotOpen')));return;}
   const got=((r.body as {places:AccountPlace[]}).places??[]).sort((a,b)=>Number(b.online)-Number(a.online));setList(got);setPick(got.find(p=>p.canOpen)?.id??'');}
  catch{setError(tr('settings-database.placesCouldNotOpen'));}finally{setBusy(false);}};
 const signedIn=!place||place.signIn==='none'||(useKey?!!privateKey.trim():!!serverPassword);
 const bring=async()=>{if(!place||!signedIn||busy)return;setBusy(true);setError('');
  try{const a=await client.request({method:'POST',path:'/api/backups/account-places/adopt',body:place.signIn==='none'?{placeId:place.id}:useKey?{placeId:place.id,privateKey,...(passphrase?{passphrase}:{})}:{placeId:place.id,password:serverPassword}});
   if(a.status!==200){setError(err(a,tr('settings-database.placeSignInFailed')));return;}
   const u=await client.request({method:'POST',path:'/api/backups/online/unlock',body:{placeId:(a.body as {placeId:string}).placeId,password}});
   if(u.status!==200){setError(err(u,tr('settings-database.errYourWorkCouldNotBeOpened')));return;}
   setServerPassword('');setPrivateKey('');setPassphrase('');setDone({restarting:(u.body as {restarting:boolean}).restarting});}
  catch{setError(tr('settings-database.yourWorkCouldNotBe2'));}finally{setBusy(false);}};
 if(done)return <Sheet title={tr('settings-database.everythingIsHere')} onClose={()=>{}}>
  <p>{tr('settings-database.yourChatsAgentsProjectsAnd')}</p>
  <p className="fine-print">{done.restarting?tr('settings-database.localAiModelsAndFolder'):tr('settings-database.startGirruAgainToFinish')}</p>
 </Sheet>;
 if(list===null)return <Sheet title={tr('settings-database.openYourWork')} onClose={onClose} actions={<><button type="button" onClick={onClose}>{tr('settings-database.cancel')}</button><button type="button" className="primary" disabled={busy||!password} onClick={()=>void openList()}>{busy?tr('settings-database.working'):tr('settings-database.continue')}</button></>}>
  <p>{tr('settings-database.typeGirruPasswordPlaces')}</p>
  <PasswordField value={password} onChange={setPassword} onEnter={()=>void openList()}/>
  {error&&<p className="backups-alert" role="alert">{error}</p>}
 </Sheet>;
 return <Sheet title={tr('settings-database.openYourWork')} onClose={onClose} actions={<><button type="button" onClick={onClose}>{tr('settings-database.cancel')}</button><button type="button" className="primary" disabled={busy||!place?.canOpen||!signedIn} onClick={()=>void bring()}>{busy?tr('settings-database.working'):tr('settings-database.openYourWork')}</button></>}>
  <p>{list.length?tr('settings-database.yourWorkIsOn'):tr('settings-database.noPlacesInAccount')}</p>
  <div className="db-places" role="radiogroup" aria-label={tr('settings-database.yourServer')}>
   {list.map(p=><label key={p.id} className="db-place" aria-disabled={!p.canOpen||undefined}><input type="radio" name="account-place" disabled={!p.canOpen} checked={pick===p.id} onChange={()=>setPick(p.id)}/><UiIcon name={p.type==='sftp'?'server':p.type==='folder'?'folder':'cloud'} size={15}/><span><strong>{p.label}</strong><small dir="ltr">{p.where}</small>{p.online&&<small>{tr('settings-database.yourWorkOnlineHere')}</small>}{!p.canOpen&&<small>{tr('settings-database.backupsOnlyHere')}</small>}</span></label>)}
   <button type="button" className="db-place db-place-add" onClick={onAdd}><UiIcon name="plus" size={15}/><span><strong>{tr('settings-database.addAServer')}</strong><small>{tr('settings-database.fromYourSshConfigOr')}</small></span></button>
  </div>
  {place?.signIn==='server'&&(useKey?<>
   <label className="db-key-field"><span>{tr('settings-database.serverKey')}</span><textarea dir="ltr" rows={4} spellCheck={false} autoComplete="off" value={privateKey} onChange={e=>setPrivateKey(e.target.value)}/></label>
   <label className="db-key-field"><span>{tr('settings-database.keyPassphrase')}</span><input type="password" autoComplete="off" value={passphrase} onChange={e=>setPassphrase(e.target.value)}/></label>
   <button type="button" className="link-button" onClick={()=>setUseKey(false)}>{tr('settings-database.useServerPassword')}</button></>:<>
   <label className="db-key-field"><span>{tr('settings-database.serverPassword', {label: place.label})}</span><input type="password" autoComplete="off" spellCheck={false} value={serverPassword} onChange={e=>setServerPassword(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')void bring();}}/></label>
   <button type="button" className="link-button" onClick={()=>setUseKey(true)}>{tr('settings-database.useServerKey')}</button></>)}
  <p className="fine-print"><UiIcon name="lock" size={12}/> {tr('settings-database.serverSignInStaysHere')}</p>
  {error&&<p className="backups-alert" role="alert">{error}</p>}
 </Sheet>;
}

/** Board DB2: Link a server — one sheet, four steps. */
export function LinkServerSheet({client,onClose}:{client:SessionClient;onClose:()=>void}){
 const [step,setStep]=useState<1|2|3|4>(1);
 /* KEEP-ONLINE: with a Girru password the key comes from it (typed once here); an account without one keeps the older recovery key. */
 const account=useAccountStatus(client);const withPassword=account?.password?.set===true;const [password,setPassword]=useState('');
 const {places,pick,setPick,loadPlaces}=useServerPlaces(client);
 const [adding,setAdding]=useState(false);
 const [checked,setChecked]=useState<{label:string;where:string;power:Power}|null>(null);
 const [ownUser,setOwnUser]=useState(true);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const checkServer=async()=>{if(!pick)return;setBusy(true);setError('');try{const r=await client.request({method:'POST',path:'/api/backups/online/check',body:{placeId:pick}});if(r.status!==200){setError(err(r,tr('settings-database.girruCouldNotReachThat')));return;}const c=r.body as {label:string;where:string;power:Power};setChecked(c);setOwnUser(c.power!=='limited');setStep(2);}catch{setError(tr('settings-database.girruCouldNotReachThat'));}finally{setBusy(false);}};
 const goOnline=async()=>{setBusy(true);setError('');
  try{
   let placeId=pick;
   if(checked&&checked.power!=='limited'&&ownUser){const r=await client.request({method:'POST',path:'/api/backups/online/own-user',body:{placeId}});if(r.status!==200){setError(err(r,tr('settings-database.errGirruCouldNotMakeItsOwnUser')));return;}placeId=(r.body as {placeId:string}).placeId;}
   const on=await client.request({method:'POST',path:'/api/backups/online',body:withPassword?{placeId,password}:{placeId}});
   if(on.status!==200){setError(err(on,tr('settings-database.errYourWorkCouldNotBeKeptOnline')));return;}
   setPassword('');changed();setStep(3);
   const full=await client.request({method:'POST',path:'/api/backups/online/full-copy'});
   if(full.status!==200){setError(err(full,tr('settings-database.errFirstFullCopyDidNotFinish')));}
   setStep(4);changed();
  }catch{setError(tr('settings-database.thatDidNotWorkNothing'));}
  finally{setBusy(false);}
 };
 const dots=<div className="db-steps" aria-label={tr('settings-database.stepOf4', { step: String(step) })}>{[1,2,3,4].map(i=><span key={i} data-on={i<=step||undefined}/>)}</div>;
 if(adding)return <AddPlaceSheet client={client} start="sftp" onClose={()=>setAdding(false)} onSaved={(_l,id)=>{setAdding(false);void loadPlaces(id);}}/>;
 if(step===4)return withPassword?<Sheet title={tr('settings-database.yourWorkIsOnline')} onClose={onClose} actions={<button type="button" className="primary" onClick={onClose}>{tr('settings-database.done')}</button>}>
  <p>{tr('settings-database.signInOnAnotherComputer2')}</p><p className="fine-print"><UiIcon name="lock" size={12}/> {tr('settings-database.openedWithYourPassword')}</p>
 </Sheet>:<RecoveryKeySheet client={client} onClose={onClose} done/>;
 if(step===3)return <Sheet title={tr('settings-database.sendingYourWork')} onClose={onClose} actions={<button type="button" onClick={onClose}>{tr('settings-database.keepWorking')}</button>}>
  {dots}<p>{tr('settings-database.aFullCopyOfYour')}</p>
  <div className="db-progress" role="progressbar" aria-label={tr('settings-database.sendingYourWork2')}><span/></div>
  {error&&<p className="backups-alert" role="alert">{error}</p>}
 </Sheet>;
 if(step===2&&checked)return <Sheet title={tr('settings-database.isReady', { value: String(checked.where||checked.label) })} onClose={onClose} actions={<><button type="button" onClick={()=>{setStep(1);setError('');}}>{tr('settings-database.back')}</button><button type="button" className="primary" disabled={busy||(withPassword&&!password)} onClick={()=>void goOnline()}>{busy?tr('settings-database.settingUp'):tr('settings-database.useThisServer')}</button></>}>
  {dots}
  <ul className="db-checks"><li><UiIcon name="check" size={13}/>{tr('settings-database.reachedTheServerAndSigned')}{checked.power==='root'?tr('settings-database.asRoot'):''}</li><li><UiIcon name="check" size={13}/>{tr('settings-database.girruCanWriteInIts')}</li></ul>
  {checked.power!=='limited'&&<div className="db-own-user">
   <label><input type="radio" name="db-user" checked={ownUser} onChange={()=>setOwnUser(true)}/><span><strong>{tr('settings-database.giveGirruItsOwnUser')}</strong><small>{tr('settings-database.thisSignInCanDo')}</small></span></label>
   <label><input type="radio" name="db-user" checked={!ownUser} onChange={()=>setOwnUser(false)}/><span><strong>{tr('settings-database.keepSigningInAs')} {checked.power==='root'?'root':tr('settings-database.thisUser')}</strong></span></label>
  </div>}
  {withPassword&&<><PasswordField value={password} onChange={setPassword} onEnter={()=>{if(password&&!busy)void goOnline();}}/><p className="fine-print"><UiIcon name="lock" size={12}/> {tr('settings-database.girruPasswordLocks')}</p></>}
  {error&&<p className="backups-alert" role="alert">{error}</p>}
 </Sheet>;
 return <Sheet title={tr('settings-database.linkYourServer')} onClose={onClose} actions={<><button type="button" onClick={onClose}>{tr('settings-database.cancel')}</button><button type="button" className="primary" disabled={busy||!pick} onClick={()=>void checkServer()}>{busy?tr('settings-database.checking'):tr('settings-database.checkTheServer')}</button></>}>
  {dots}<p>{tr('settings-database.girruSignsInWithSsh')}</p>
  <ServerPicker places={places} pick={pick} onPick={setPick} onAdd={()=>setAdding(true)}/>
  <p className="fine-print">{tr('settings-database.yourWorkGoesIntoA')}</p>
  {error&&<p className="backups-alert" role="alert">{error}</p>}
 </Sheet>;
}

/** Board DB3: one footer item while a server is linked; a click opens the small panel. */
export function FooterOnline({client,onOpenDatabase}:{client:SessionClient;onOpenDatabase:()=>void}){
 const [v,load]=useOnline(client,true,15_000);
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false);
 const [net,setNet]=useState(typeof navigator==='undefined'||navigator.onLine);
 useEffect(()=>{const on=()=>setNet(navigator.onLine);window.addEventListener('online',on);window.addEventListener('offline',on);return()=>{window.removeEventListener('online',on);window.removeEventListener('offline',on);};},[]);
 if(!v?.on)return null;
 const st=onlineState(v,net);
 const tryNow=async()=>{setBusy(true);try{await client.request({method:'POST',path:'/api/backups/online/send'});}catch{/* the state says it */}finally{setBusy(false);void load();}};
 return <>
  <button type="button" className={`status-item footer-online is-${st.kind}`} title={st.tip} aria-label={st.tip} onClick={()=>setOpen(o=>!o)}><UiIcon name={st.icon} size={13}/><span>{st.text}</span></button>
  <Popover open={open} onClose={()=>setOpen(false)} label={tr('settings-database.yourWorkOnline')}>
   <div className="db-panel">
    <p className={`db-panel-head is-${st.kind}`}><UiIcon name={st.icon} size={14}/><strong>{st.kind==='ok'?tr('settings-database.yourWorkIsOnline'):st.kind==='warn'?tr('settings-database.yourServerIsNotAnswering'):st.kind==='err'?tr('settings-database.yourWorkOnlineNeedsYou'):st.kind==='wait'?tr('settings-database.changesAreWaiting'):tr('settings-database.sendingYourWork2')}</strong></p>
    <dl>
     <dt>{tr('settings-database.onlineCopy')}</dt><dd>{v.lastSentAt?tr('settings-database.lastUpdated', { clock: String(clock(v.lastSentAt)) }):tr('settings-database.notSentYet')}</dd>
     {v.waiting>0&&<><dt>{tr('settings-database.waitingToSend')}</dt><dd>{v.waiting} {v.waiting===1?'change':'changes'}</dd></>}
     <dt>{tr('settings-database.server')}</dt><dd dir="ltr">{v.place?.where||v.place?.label||''}</dd>
    </dl>
    <div className="db-panel-acts"><button type="button" onClick={()=>{setOpen(false);onOpenDatabase();}}>{tr('settings-database.openSettingsDatabase')}</button>{st.kind!=='ok'&&<button type="button" className="primary" disabled={busy} onClick={()=>void tryNow()}>{busy?tr('settings-database.trying'):tr('settings-database.tryNow')}</button>}</div>
   </div>
  </Popover>
 </>;
}
