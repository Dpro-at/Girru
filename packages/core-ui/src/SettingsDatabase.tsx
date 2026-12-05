import {useCallback,useEffect,useRef,useState} from 'react';
import type {SessionClient} from './session';
import {UiIcon} from './ui-icons';
import type {UiIconName} from './ui-icons';
import {ContextMenu,Popover,Sheet,useMenu} from './desktop-ui';
import {AddPlaceSheet} from './SettingsBackups';

/**
 * REMOTE-DB-01, boards DB1–DB3: Settings › Database, the Link a server sheet and
 * the footer item. Girru keeps working on this computer's database; with a server
 * linked, every change also goes to the owner's own server (locked with their key),
 * and every computer they sign in on opens the same work.
 */
export type OnlineView={on:boolean;placeId:string|null;since:string|null;busy:boolean;waiting:number;lastSentAt:number|null;lastReceivedAt:number|null;problem:string|null;problemAt:number|null;needsUpdate:boolean;
 computers:{id:string;me:boolean;lastAt:number|null}[];place:{id:string;label:string;type:string;where:string}|null};
type Place={id:string;label:string;type:string;config:Record<string,string>};
type Power='root'|'sudo'|'limited';
export const ONLINE_CHANGED_EVENT='girru:online-changed';

const NEEDS_YOU=new Set(['online_wrong_key','online_file_damaged','online_missing_changes','online_key_missing']);
const clock=(ms:number|null)=>{if(!ms)return '';const d=new Date(ms),now=new Date();const t=d.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'});return d.toDateString()===now.toDateString()?`today ${t}`:`${d.toLocaleDateString([], {day:'numeric',month:'short'})} ${t}`;};

/** Board DB3: the one word for the state, quiet when all is well. Pure, for the tests. */
export function onlineState(v:Pick<OnlineView,'on'|'busy'|'waiting'|'problem'|'problemAt'|'lastSentAt'|'needsUpdate'>,online=true):{text:string;kind:'ok'|'busy'|'wait'|'warn'|'err';icon:UiIconName;tip:string}{
 if(v.needsUpdate)return {text:'Needs you',kind:'err',icon:'key',tip:'Another computer uses a newer Girru · update Girru to take its changes'};
 if(v.problem==='online_memory_encrypted')return {text:'Paused',kind:'warn',icon:'lock',tip:'Memory encryption is on here and its key stays on this computer · your work is not sent while it is on'};
 if(v.problem&&NEEDS_YOU.has(v.problem))return {text:'Needs you',kind:'err',icon:'key',tip:v.problem==='online_missing_changes'?'Some changes are missing on your server · open Settings › Database':'Your server holds work this computer cannot open · open Settings › Database'};
 if(!online&&v.waiting>0)return {text:`${v.waiting} waiting`,kind:'wait',icon:'upload',tip:`No internet · ${v.waiting} ${v.waiting===1?'change goes':'changes go'} out by themselves when it is back`};
 if(v.problem)return {text:'Not answering',kind:'warn',icon:'cloudOff',tip:`Your server is not answering${v.problemAt?' since '+clock(v.problemAt):''} · your work is safe here`};
 if(v.busy||v.waiting>0)return {text:'Sending…',kind:'busy',icon:'upload',tip:'Sending your work to your server'};
 return {text:'Online',kind:'ok',icon:'cloud',tip:v.lastSentAt?`Online · last change sent ${clock(v.lastSentAt)}`:'Online'};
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
const computerName=(c:{id:string;me:boolean},i:number)=>c.me?'This computer':`Another computer${i>1?' '+i:''}`;

const KEPT:[UiIconName,string][]=[['message','Chats'],['users','Agents'],['folder','Projects'],['check','Tasks'],['brain','Memory'],['gear','Settings shared by your computers']];

/** Board DB1: Settings › Database. */
export function SettingsDatabase({client,active=true}:{client:SessionClient;active?:boolean}){
 const [v,load]=useOnline(client,active,10_000);
 const [link,setLink]=useState(false),[unlock,setUnlock]=useState(false),[sheet,setSheet]=useState<null|'stop'|'key'>(null);
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const {menu,at,close}=useMenu();
 const sendNow=async()=>{setBusy(true);setError('');try{const r=await client.request({method:'POST',path:'/api/backups/online/send'});if(r.status!==200)setError(err(r,'Your work could not be sent.'));else setNotice('Sent');}catch{setError('Your work could not be sent.');}finally{setBusy(false);void load();changed();}};
 const check=async()=>{if(!v?.placeId)return;setBusy(true);setError('');try{const r=await client.request({method:'POST',path:'/api/backups/online/check',body:{placeId:v.placeId}});if(r.status!==200)setError(err(r,'Your server could not be checked.'));else setNotice('Your server answers and Girru can write there.');}catch{setError('Your server could not be checked.');}finally{setBusy(false);}};
 const stop=async()=>{setBusy(true);setError('');try{const r=await client.request({method:'DELETE',path:'/api/backups/online'});if(r.status!==200)setError(err(r,'That did not work.'));else{setSheet(null);setNotice('Your work is now only on this computer. What is on your server stays there.');}}catch{setError('That did not work.');}finally{setBusy(false);void load();changed();}};
 useEffect(()=>{if(!notice)return;const t=window.setTimeout(()=>setNotice(''),6000);return()=>window.clearTimeout(t);},[notice]);
 if(!v)return <div className="backups db-page" role="region" aria-label="Database"><p className="fine-print">Loading…</p></div>;
 const linked=v.on;
 const st=onlineState(v,typeof navigator==='undefined'||navigator.onLine);
 const others=v.computers.filter(c=>!c.me);
 return <div className="backups db-page" role="region" aria-label="Database">
  <header className="settings-page-head backups-head"><div><h2 className="settings-page-title">Database</h2><p className="settings-page-desc">{linked?<span className={`db-state is-${st.kind}`}><UiIcon name={st.icon} size={13}/>{st.tip}</span>:'Your chats, agents, projects, tasks and memory.'}</p></div>
   {linked&&<div className="db-head-acts"><button type="button" disabled={busy||v.busy} onClick={()=>void sendNow()} title="Send what is waiting and take other computers' changes now"><UiIcon name="refresh" size={14}/>{busy||v.busy?'Sending…':'Send now'}</button>
    <button type="button" className="tool" title="More" aria-label="More" onClick={e=>at(e,[{label:'Check the server',icon:'server',run:()=>void check()},{label:'Show the recovery key…',icon:'key',run:()=>setSheet('key')},'sep',{label:'Stop keeping online…',icon:'unlink',danger:true,run:()=>setSheet('stop')}])}><UiIcon name="more" size={15}/></button></div>}
  </header>
  {error&&<p className="backups-alert" role="alert"><UiIcon name="alert" size={14}/>{error}</p>}
  {notice&&<p role="status" className="backups-notice">{notice}</p>}
  {!linked?<div className="db-empty">
   <span className="db-empty-ico"><UiIcon name="database" size={26}/></span>
   <h3>Your work is only on this computer</h3>
   <p>Link your own server and Girru keeps your work online too, the moment it changes. Every computer you sign in on then opens the same work, and nothing is lost if this one breaks.</p>
   <button type="button" className="primary" onClick={()=>setLink(true)}><UiIcon name="link" size={14}/>Link a server…</button>
   <p className="fine-print">Any server you reach with SSH: a VPS, shared hosting or a managed server. No database to install: Girru only needs a folder there.</p>
   <button type="button" className="link-button" onClick={()=>setUnlock(true)}><UiIcon name="key" size={13}/>Your work is already online? Unlock it with your recovery key…</button>
  </div>:<>
   <ul className="backups-places-list db-rows">
    <li className="backups-place"><span className={`backups-place-ico db-ico is-${st.kind}`}><UiIcon name={st.icon} size={16}/></span><div className="backups-place-main"><strong>Online copy</strong><small>{st.kind==='ok'?`Up to date${v.lastSentAt?' · last change sent '+clock(v.lastSentAt):''}`:st.tip}</small></div></li>
    <li className="backups-place"><span className="backups-place-ico"><UiIcon name="server" size={16}/></span><div className="backups-place-main"><strong>Your server</strong><small dir="ltr">{v.place?.where||v.place?.label||'Not found in Backups places'}</small></div></li>
    <li className="backups-place db-computers"><span className="backups-place-ico"><UiIcon name="screen" size={16}/></span><div className="backups-place-main"><strong>Your computers</strong>
     {v.computers.map((c,i)=><small key={c.id}><span className={`db-dot${c.me||(c.lastAt&&Date.now()-c.lastAt<86_400_000)?' is-on':''}`} aria-hidden="true"/>{computerName(c,i)} · {c.me?(v.waiting?`${v.waiting} ${v.waiting===1?'change':'changes'} waiting`:'all sent'):c.lastAt?`changes taken ${clock(c.lastAt)}`:'not seen yet'}</small>)}
     {!others.length&&<small className="fine-print">Sign in on another computer and it opens the same work.</small>}
    </div></li>
   </ul>
   <section className="db-kept" aria-label="Kept online"><h3>Kept online</h3><ul>{KEPT.map(([i,t])=><li key={t}><UiIcon name={i} size={13}/>{t}</li>)}</ul>
    <p className="fine-print"><strong>Stays on each computer:</strong> local AI models, folder access and this computer's sign-ins. Girru asks for them on each computer when needed.</p>
    <p className="fine-print"><UiIcon name="lock" size={12}/> Everything is locked with your key before it leaves this computer. Your server only stores locked data and cannot read it.</p>
   </section>
  </>}
  <ContextMenu menu={menu} onClose={close}/>
  {unlock&&<UnlockSheet client={client} onClose={()=>setUnlock(false)}/>}
  {link&&<LinkServerSheet client={client} onClose={()=>{setLink(false);void load();changed();}}/>}
  {sheet==='stop'&&<Sheet title="Stop keeping your work online?" onClose={()=>setSheet(null)} actions={<><button type="button" onClick={()=>setSheet(null)}>Cancel</button><button type="button" className="primary danger" disabled={busy} onClick={()=>void stop()}>Stop keeping online</button></>}>
   <p>Your work stays on this computer as it is. Changes no longer go to your server, and other computers no longer get this computer's changes. What is on your server is not deleted.</p>
  </Sheet>}
  {sheet==='key'&&<RecoveryKeySheet client={client} onClose={()=>setSheet(null)}/>}
 </div>;
}

/** DB2 step 4 and ⋯ › Show the recovery key: shown only on request; Save as a file writes it where the owner chooses. */
function RecoveryKeySheet({client,onClose,done}:{client:SessionClient;onClose:()=>void;done?:boolean}){
 const [key,setKey]=useState(''),[error,setError]=useState('');
 const show=async()=>{try{const r=await client.request({method:'GET',path:'/api/backups/online/recovery-key'});if(r.status!==200){setError(err(r,'The key could not be read.'));return;}setKey((r.body as {key:string}).key);}catch{setError('The key could not be read.');}};
 const save=async()=>{let k=key;if(!k){const r=await client.request({method:'GET',path:'/api/backups/online/recovery-key'});if(r.status!==200){setError(err(r,'The key could not be read.'));return;}k=(r.body as {key:string}).key;}
  const url=URL.createObjectURL(new Blob([`Girru recovery key\n\n${k}\n\nKeep this file safe. With it, your work online can be opened again if every computer is lost.\n`],{type:'text/plain'}));
  const a=document.createElement('a');a.href=url;a.download='Girru recovery key.txt';a.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);};
 return <Sheet title={done?'Your work is online':'Your recovery key'} onClose={onClose} actions={<button type="button" className="primary" onClick={onClose}>Done</button>}>
  {done&&<p>Sign in on another computer and it opens the same work. From now on every change goes online the moment you make it.</p>}
  <div className="db-key"><UiIcon name="key" size={16}/><div><strong>Your recovery key.</strong> Your other computers get the key by themselves. Only if every computer is lost do you need this key to open your work again.</div></div>
  {key?<code className="db-key-text" dir="ltr">{key}</code>:null}
  {error&&<p className="backups-alert" role="alert">{error}</p>}
  <div className="db-key-acts">{!key&&<button type="button" onClick={()=>void show()}><UiIcon name="eye" size={14}/>Show it</button>}<button type="button" onClick={()=>void save()}><UiIcon name="download" size={14}/>Save as a file…</button></div>
 </Sheet>;
}

/** The SFTP and folder places to choose a server from, with Add a server… (DB2 step 1, DB4 1b). */
function ServerPicker({places,pick,onPick,onAdd}:{places:Place[]|null;pick:string;onPick:(id:string)=>void;onAdd:()=>void}){
 if(places===null)return <p className="fine-print">Loading…</p>;
 return <div className="db-places" role="radiogroup" aria-label="Your server">
  {places.map(p=><label key={p.id} className="db-place"><input type="radio" name="db-place" checked={pick===p.id} onChange={()=>onPick(p.id)}/><UiIcon name={p.type==='sftp'?'server':'folder'} size={15}/><span><strong>{p.label}</strong><small dir="ltr">{p.type==='sftp'?`${p.config.username?p.config.username+'@':''}${p.config.host??''}`:p.config.folder??''}</small></span></label>)}
  <button type="button" className="db-place db-place-add" onClick={onAdd}><UiIcon name="plus" size={15}/><span><strong>Add a server…</strong><small>From your ~/.ssh/config, or type it in</small></span></button>
 </div>;
}
function useServerPlaces(client:SessionClient){
 const [places,setPlaces]=useState<Place[]|null>(null),[pick,setPick]=useState('');
 const loadPlaces=useCallback(async(select?:string)=>{const r=await client.request({method:'GET',path:'/api/backups/destinations'});const list=r.status===200?((r.body as {destinations:Place[]}).destinations??[]).filter(d=>d.type==='sftp'||d.type==='folder'):[];setPlaces(list);setPick(p=>select??(p||list[0]?.id||''));},[client]);
 useEffect(()=>{void loadPlaces().catch(()=>setPlaces([]));},[loadPlaces]);
 return {places,pick,setPick,loadPlaces};
}

/** The key as written in a saved key file or typed: 13 groups of 4 letters and digits. */
export function keyFromText(text:string):string{const m=/\b[0-9A-Za-z]{4}(?:[\s-]+[0-9A-Za-z]{4}){12}\b/.exec(text);return m?m[0].toUpperCase().replace(/[\s-]+/g,'-'):'';}

/**
 * Board DB4 1b: none of your other computers is on. Open Girru on one of them and this
 * computer gets the key by itself; or choose your server again and type the recovery key.
 */
export function UnlockSheet({client,onClose}:{client:SessionClient;onClose:()=>void}){
 const {places,pick,setPick,loadPlaces}=useServerPlaces(client);
 const [adding,setAdding]=useState(false),[key,setKey]=useState('');
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[done,setDone]=useState<null|{restarting:boolean}>(null);
 const file=useRef<HTMLInputElement>(null);
 const readFile=async(f:File|undefined)=>{if(!f)return;if(f.size>10_000){setError('That file is not a Girru key file.');return;}const k=keyFromText(await f.text());if(k){setKey(k);setError('');}else setError('No recovery key was found in that file.');};
 const unlock=async()=>{if(!pick||!key.trim())return;setBusy(true);setError('');
  try{const r=await client.request({method:'POST',path:'/api/backups/online/unlock',body:{placeId:pick,key:key.trim()}});
   if(r.status!==200){setError(err(r,'Your work could not be opened. Nothing on this computer changed.'));return;}
   setDone({restarting:(r.body as {restarting:boolean}).restarting});}
  catch{setError('Your work could not be opened. Nothing on this computer changed.');}
  finally{setBusy(false);}};
 if(adding)return <AddPlaceSheet client={client} start="sftp" onClose={()=>setAdding(false)} onSaved={(_l,id)=>{setAdding(false);void loadPlaces(id);}}/>;
 if(done)return <Sheet title="Everything is here" onClose={()=>{}}>
  <p>Your chats, agents, projects and memory came from your server. Girru puts them in place and starts again once; then you sign in again.</p>
  <p className="fine-print">{done.restarting?'Local AI models and folder access are set per computer; Girru asks when they are needed.':'Start Girru again to finish.'}</p>
 </Sheet>;
 return <Sheet title="Unlock your work" onClose={onClose} actions={<><button type="button" onClick={onClose}>Cancel</button><button type="button" className="primary" disabled={busy||!pick||!key.trim()} onClick={()=>void unlock()}>{busy?'Unlocking…':'Unlock'}</button></>}>
  <p>With a Girru account, your other computer allows this one and your work opens by itself. Without one, choose your server and type your recovery key.</p>
  <ServerPicker places={places} pick={pick} onPick={setPick} onAdd={()=>setAdding(true)}/>
  <label className="db-key-field"><span>Recovery key</span>
   <input type="text" dir="ltr" autoComplete="off" spellCheck={false} value={key} placeholder="XXXX-XXXX-XXXX-…" onChange={e=>setKey(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')void unlock();}}/>
  </label>
  <div className="db-key-acts"><button type="button" onClick={()=>file.current?.click()}><UiIcon name="folder" size={14}/>Open the saved key file…</button>
   <input ref={file} type="file" accept=".txt,text/plain" hidden onChange={e=>{void readFile(e.target.files?.[0]);e.target.value='';}}/></div>
  <p className="fine-print">This computer is backed up first, so you can undo it from Settings › Backups.</p>
  {error&&<p className="backups-alert" role="alert">{error}</p>}
 </Sheet>;
}

/** Board DB2: Link a server — one sheet, four steps. */
export function LinkServerSheet({client,onClose}:{client:SessionClient;onClose:()=>void}){
 const [step,setStep]=useState<1|2|3|4>(1);
 const {places,pick,setPick,loadPlaces}=useServerPlaces(client);
 const [adding,setAdding]=useState(false);
 const [checked,setChecked]=useState<{label:string;where:string;power:Power}|null>(null);
 const [ownUser,setOwnUser]=useState(true);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const checkServer=async()=>{if(!pick)return;setBusy(true);setError('');try{const r=await client.request({method:'POST',path:'/api/backups/online/check',body:{placeId:pick}});if(r.status!==200){setError(err(r,'Girru could not reach that server.'));return;}const c=r.body as {label:string;where:string;power:Power};setChecked(c);setOwnUser(c.power!=='limited');setStep(2);}catch{setError('Girru could not reach that server.');}finally{setBusy(false);}};
 const goOnline=async()=>{setBusy(true);setError('');
  try{
   let placeId=pick;
   if(checked&&checked.power!=='limited'&&ownUser){const r=await client.request({method:'POST',path:'/api/backups/online/own-user',body:{placeId}});if(r.status!==200){setError(err(r,'Girru could not make its own user. You can keep the sign-in you used instead.'));return;}placeId=(r.body as {placeId:string}).placeId;}
   const on=await client.request({method:'POST',path:'/api/backups/online',body:{placeId}});
   if(on.status!==200){setError(err(on,'Your work could not be kept online there.'));return;}
   changed();setStep(3);
   const full=await client.request({method:'POST',path:'/api/backups/online/full-copy'});
   if(full.status!==200){setError(err(full,'Your work is linked, but the first full copy did not finish. Girru sends your changes; press Send now later.'));}
   setStep(4);changed();
  }catch{setError('That did not work. Nothing on this computer changed.');}
  finally{setBusy(false);}
 };
 const dots=<div className="db-steps" aria-label={`Step ${step} of 4`}>{[1,2,3,4].map(i=><span key={i} data-on={i<=step||undefined}/>)}</div>;
 if(adding)return <AddPlaceSheet client={client} start="sftp" onClose={()=>setAdding(false)} onSaved={(_l,id)=>{setAdding(false);void loadPlaces(id);}}/>;
 if(step===4)return <RecoveryKeySheet client={client} onClose={onClose} done/>;
 if(step===3)return <Sheet title="Sending your work…" onClose={onClose} actions={<button type="button" onClick={onClose}>Keep working</button>}>
  {dots}<p>A full copy of your work — chats, agents, projects, tasks and memory — locked with your key. You can keep working; what you change now goes online right after.</p>
  <div className="db-progress" role="progressbar" aria-label="Sending your work"><span/></div>
  {error&&<p className="backups-alert" role="alert">{error}</p>}
 </Sheet>;
 if(step===2&&checked)return <Sheet title={`${checked.where||checked.label} is ready`} onClose={onClose} actions={<><button type="button" onClick={()=>{setStep(1);setError('');}}>Back</button><button type="button" className="primary" disabled={busy} onClick={()=>void goOnline()}>{busy?'Setting up…':'Use this server'}</button></>}>
  {dots}
  <ul className="db-checks"><li><UiIcon name="check" size={13}/>Reached the server and signed in{checked.power==='root'?' as root':''}</li><li><UiIcon name="check" size={13}/>Girru can write in its folder (girru-online)</li></ul>
  {checked.power!=='limited'&&<div className="db-own-user">
   <label><input type="radio" name="db-user" checked={ownUser} onChange={()=>setOwnUser(true)}/><span><strong>Give Girru its own user (recommended)</strong><small>This sign-in can do anything on this server. Girru makes the user girru-online that can only move files in its folder, with a new key. If a computer is ever stolen, nobody can use it to reach the rest of your server. Nothing else on the server changes.</small></span></label>
   <label><input type="radio" name="db-user" checked={!ownUser} onChange={()=>setOwnUser(false)}/><span><strong>Keep signing in as {checked.power==='root'?'root':'this user'}</strong></span></label>
  </div>}
  {error&&<p className="backups-alert" role="alert">{error}</p>}
 </Sheet>;
 return <Sheet title="Link your server" onClose={onClose} actions={<><button type="button" onClick={onClose}>Cancel</button><button type="button" className="primary" disabled={busy||!pick} onClick={()=>void checkServer()}>{busy?'Checking…':'Check the server'}</button></>}>
  {dots}<p>Girru signs in with SSH, the way you do. A VPS, shared hosting or a managed server all work. Girru only needs a folder there.</p>
  <ServerPicker places={places} pick={pick} onPick={setPick} onAdd={()=>setAdding(true)}/>
  <p className="fine-print">Your work goes into a folder named girru-online, next to your backups on that server.</p>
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
  <Popover open={open} onClose={()=>setOpen(false)} label="Your work online">
   <div className="db-panel">
    <p className={`db-panel-head is-${st.kind}`}><UiIcon name={st.icon} size={14}/><strong>{st.kind==='ok'?'Your work is online':st.kind==='warn'?'Your server is not answering':st.kind==='err'?'Your work online needs you':st.kind==='wait'?'Changes are waiting':'Sending your work'}</strong></p>
    <dl>
     <dt>Online copy</dt><dd>{v.lastSentAt?`Last updated ${clock(v.lastSentAt)}`:'Not sent yet'}</dd>
     {v.waiting>0&&<><dt>Waiting to send</dt><dd>{v.waiting} {v.waiting===1?'change':'changes'}</dd></>}
     <dt>Server</dt><dd dir="ltr">{v.place?.where||v.place?.label||''}</dd>
    </dl>
    <div className="db-panel-acts"><button type="button" onClick={()=>{setOpen(false);onOpenDatabase();}}>Open Settings › Database</button>{st.kind!=='ok'&&<button type="button" className="primary" disabled={busy} onClick={()=>void tryNow()}>{busy?'Trying…':'Try now'}</button>}</div>
   </div>
  </Popover>
 </>;
}
