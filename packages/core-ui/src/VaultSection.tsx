import {keyServices} from './provider-list.js';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import type {ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {ContextMenu,IconButton,Sheet,useMenu} from './desktop-ui';
import {UiIcon} from './ui-icons';
import type {UiIconName} from './ui-icons';
import {tr, dateLocale } from './i18n';
import type {SessionClient} from './session';
import type {Company} from './providers-contract.js';

/**
 * Girru Vault (VAULT-01, boards V1–V6): the owner's passwords, AI keys, SSH keys, database logins,
 * cards, notes and tokens, locked with a passphrase (and Touch ID on a Mac). Agents use items they
 * were given without seeing them; the owner answers their asks here.
 */
export type VaultKind='login'|'aikey'|'card'|'ssh'|'database'|'note'|'token';
export const VAULT_KINDS:VaultKind[]=['login','aikey','card','ssh','database','note','token'];
export interface VaultStatus{exists:boolean;unlocked:boolean;lockMinutes:number;lockOnSleep:boolean;touchId:boolean;touchIdNeedsPassphrase:boolean;recoveryCreatedAt:string|null;waitUntil:string|null;damaged:number;asks?:number;lockedNotice?:{agentId:string}|null}
interface Shared{to:string;canSee:boolean;version:number;at:string}
interface Received{from:string;fromName:string;canSee:boolean;state:'waiting'|'kept'}
export interface VaultItem{id:string;name:string;kind:VaultKind;fields:Record<string,string>;note:string;hint:string;agents:Record<string,'use'|'ask'>;createdAt:string;updatedAt:string;trashedAt:string|null;importedFrom:string|null;shared:Shared[];received:Received|null;host:string}
interface Ask{id:string;agentId:string;itemId:string;itemName:string;kind:'use'|'see';purpose:string}
interface Agent{id:string;name:string}
interface Person{id:string;name:string;kind:'computer'|'person';fingerprint:string}
interface Use{at:string;agentId:string;action:string;how:string}
type Res={status:number;body:Record<string,unknown>};
type Place=VaultKind|'all'|'shared'|'trash';

export const req=async(client:SessionClient,method:'GET'|'POST'|'PUT'|'DELETE',path:string,body?:Record<string,unknown>):Promise<Res>=>{
 try{const r=await client.request((body===undefined?{method,path}:{method,path,body}) as never);return {status:r.status,body:(r.body&&typeof r.body==='object'?r.body:{}) as Record<string,unknown>};}
 catch{return {status:0,body:{error:tr('vault.couldNotReach')}};}
};
const errOf=(r:Res)=>typeof r.body.error==='string'?r.body.error:tr('vault.somethingWentWrong');

/** The desktop app's Touch ID bridge (macOS); missing in a browser, on Windows and Linux. */
interface VaultBridge{touchId():Promise<{available:boolean;saved:boolean}>;saveQuickKey(k:string):Promise<boolean>;forgetQuickKey():Promise<boolean>;unlockWithTouchId(reason:string):Promise<string|null>;onSleep(cb:()=>void):()=>void}
export const vaultBridge=():VaultBridge|undefined=>typeof window==='undefined'?undefined:(window as unknown as {dproApp?:{vault?:VaultBridge}}).dproApp?.vault;
export function useTouchId(){
 const [t,setT]=useState({available:false,saved:false});
 const reload=useCallback(async()=>{const b=vaultBridge();if(!b){setT({available:false,saved:false});return;}try{setT(await b.touchId());}catch{setT({available:false,saved:false});}},[]);
 useEffect(()=>{void reload();},[reload]);
 return {...t,reload};
}

export const KIND_ICON:Record<VaultKind,UiIconName>={login:'person',aikey:'sparkle',card:'coin',ssh:'terminal',database:'database',note:'note',token:'key'};
export const kindLabel=(k:VaultKind)=>({login:tr('vault.kindLogin'),aikey:tr('vault.kindAikey'),card:tr('vault.kindCard'),ssh:tr('vault.kindSsh'),database:tr('vault.kindDatabase'),note:tr('vault.kindNote'),token:tr('vault.kindToken')})[k];
const placeLabel=(p:Place)=>p==='all'?tr('vault.placeAll'):p==='shared'?tr('vault.placeShared'):p==='trash'?tr('vault.placeTrash'):({login:tr('vault.placeLogins'),aikey:tr('vault.placeAikeys'),card:tr('vault.placeCards'),ssh:tr('vault.placeSsh'),database:tr('vault.placeDatabases'),note:tr('vault.placeNotes'),token:tr('vault.placeTokens')})[p];
const DETAILS:Record<VaultKind,string[]>={login:['site','user'],aikey:['provider','site'],card:['holder','expires'],ssh:['host','user','publicKey'],database:['engine','host','port','user','database'],note:[],token:['site','expires']};
const SECRETS:Record<VaultKind,string[]>={login:['password'],aikey:['key'],card:['number','code'],ssh:['privateKey'],database:['password'],note:['text'],token:['value']};
const fieldLabel=(f:string)=>({site:tr('vault.fSite'),user:tr('vault.fUser'),provider:tr('vault.fProvider'),holder:tr('vault.fHolder'),expires:tr('vault.fExpires'),host:tr('vault.fHost'),publicKey:tr('vault.fPublicKey'),engine:tr('vault.fEngine'),port:tr('vault.fPort'),database:tr('vault.fDatabase'),password:tr('vault.fPassword'),key:tr('vault.fKey'),number:tr('vault.fNumber'),code:tr('vault.fCode'),privateKey:tr('vault.fPrivateKey'),text:tr('vault.fText'),value:tr('vault.fValue')} as Record<string,string>)[f]??f;
const MULTILINE=new Set(['privateKey','text','publicKey']);
const PROVIDERS:Record<string,string>=Object.fromEntries(keyServices.map(s=>[s.id,s.name]));
const shownValue=(f:string,v:string)=>f==='provider'?(PROVIDERS[v]??(v==='other'?tr('vault.other'):v)):v;
const ago=(at:string)=>new Date(at).toLocaleString(dateLocale(),{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});

/** Copies a value and clears the clipboard after 60 seconds if it still holds it (V1). */
export async function copyForAMinute(value:string):Promise<boolean>{
 try{await navigator.clipboard.writeText(value);}catch{return false;}
 window.setTimeout(()=>{void navigator.clipboard.readText().then(t=>{if(t===value)return navigator.clipboard.writeText('');}).catch(()=>{});},60_000);
 return true;
}
/** A strong password from the system's random numbers (V4 "Make a password"). */
export function makePassword(length=20):string{
 const abc='ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789-_!#%+=';const out=new Uint32Array(length);crypto.getRandomValues(out);
 return Array.from(out,n=>abc[n%abc.length]).join('');
}

/** The Vault section: its own sidebar of places, the list and the inspector. */
export function VaultSection({client,active,sidebarSlot,onOpenSettings,onAttention}:{client:SessionClient;active:boolean;sidebarSlot?:HTMLElement|null;onOpenSettings:()=>void;onAttention?:(n:number)=>void}){
 const [status,setStatus]=useState<VaultStatus|null>(null);
 const [items,setItems]=useState<VaultItem[]>([]);
 const [asks,setAsks]=useState<Ask[]>([]);
 const [agents,setAgents]=useState<Agent[]>([]);
 const [place,setPlace]=useState<Place>('all');
 const [q,setQ]=useState('');
 const [sel,setSel]=useState<string|null>(null);
 const [sheet,setSheet]=useState<ReactNode>(null);
 const [toast,setToast]=useState<{text:string;undo?:()=>void}|null>(null);
 const {menu,at:openMenu,close:closeMenu}=useMenu();
 const touch=useTouchId();
 const close=()=>setSheet(null);

 const [stamp,setStamp]=useState(0);
 const load=useCallback(async()=>{
  const s=await req(client,'GET','/api/vault');if(s.status!==200)return;
  const st=s.body as unknown as VaultStatus;setStatus(st);
  onAttention?.((st.asks??0)+(st.lockedNotice&&!st.unlocked?1:0));
  if(!st.unlocked){setItems([]);setAsks([]);return;}
  const [i,a]=await Promise.all([req(client,'GET','/api/vault/items'),req(client,'GET','/api/vault/asks')]);
  if(i.status===200)setItems(i.body.items as VaultItem[]);if(a.status===200)setAsks(a.body.asks as Ask[]);setStamp(n=>n+1);
 },[client,onAttention]);
 useEffect(()=>{void load();const t=window.setInterval(()=>{if(document.visibilityState==='visible')void load();},active?5000:15000);return()=>window.clearInterval(t);},[load,active]);
 useEffect(()=>{if(active&&(status?.unlocked||status?.lockedNotice)&&!agents.length)void req(client,'GET','/api/vault/agents').then(r=>{if(r.status===200)setAgents(r.body.agents as Agent[]);});},[active,status?.unlocked,status?.lockedNotice,agents.length,client]);
 // V7: lock when the computer sleeps or its screen locks (desktop app).
 useEffect(()=>vaultBridge()?.onSleep(()=>{if(status?.lockOnSleep!==false)void req(client,'POST','/api/vault/lock',{reason:'sleep'}).then(load);}),[client,status?.lockOnSleep,load]);
 useEffect(()=>{if(!toast)return;const t=window.setTimeout(()=>setToast(null),6000);return()=>window.clearTimeout(t);},[toast]);

 const shown=useMemo(()=>items.filter(i=>place==='trash'?!!i.trashedAt:!i.trashedAt&&(place==='all'||(place==='shared'?!!i.received:i.kind===place))).filter(i=>!q||`${i.name} ${i.host} ${Object.values(i.fields).join(' ')}`.toLowerCase().includes(q.toLowerCase())),[items,place,q]);
 const item=items.find(i=>i.id===sel)??null;
 const agentName=(id:string)=>agents.find(a=>a.id===id)?.name??(id==='mcp'?tr('vault.mcpName'):id);
 const waiting=items.filter(i=>i.received?.state==='waiting'&&!i.trashedAt).length;

 const lock=useCallback(async()=>{await req(client,'POST','/api/vault/lock');setSel(null);await load();},[client,load]);
 const undoRef=useRef<(()=>void)|null>(null);
 const trash=async(i:VaultItem,trashed=true)=>{
  const r=await req(client,'POST',`/api/vault/items/${i.id}/trash`,{trashed});if(r.status!==200){setToast({text:errOf(r)});return;}
  await load();if(trashed){const undo=()=>{undoRef.current=null;void trash(i,false);};undoRef.current=undo;setToast({text:tr('vault.movedToTrash'),undo});}
 };
 const copy=async(i:VaultItem,field?:string)=>{
  const r=await req(client,'POST',`/api/vault/items/${i.id}/copy`,field?{field}:{});
  if(r.status!==200){setToast({text:errOf(r)});return;}
  setToast({text:await copyForAMinute(String(r.body.value??''))?tr('vault.copied'):tr('vault.couldNotCopy')});
 };
 // Keyboard like the system: ⌘N new item, ⌘L lock, Delete moves to the Trash.
 useEffect(()=>{
  if(!active||!status?.unlocked)return;
  const key=(e:KeyboardEvent)=>{
   const t=e.target as HTMLElement|null;if(sheet||t?.closest('input,textarea,select,[contenteditable]'))return;
   const mod=e.metaKey||e.ctrlKey;
   if(mod&&e.key.toLowerCase()==='n'){e.preventDefault();setSheet(<ItemSheet client={client} kind={place!=='all'&&place!=='shared'&&place!=='trash'?place:undefined} onClose={close} onSaved={id=>{close();setSel(id);void load();}}/>);}
   else if(mod&&e.key.toLowerCase()==='l'){e.preventDefault();void lock();}
   else if((e.key==='Delete'||e.key==='Backspace')&&item&&!item.trashedAt){e.preventDefault();void trash(item);}
   else if(mod&&!e.shiftKey&&e.key.toLowerCase()==='z'&&undoRef.current){e.preventDefault();undoRef.current();setToast(null);}
  };
  window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);
 });

 const nav=status?.unlocked?<nav className="dk-sidebar vault-places" aria-label={tr('vault.places')}>
  <p className="section-label dk-label"><span>{tr('vault.vault')}</span></p>
  {(['all',...VAULT_KINDS,'shared','trash'] as Place[]).map(p=><button key={p} type="button" className="nav-item dk-place" aria-current={place===p?'page':undefined} onClick={()=>{setPlace(p);setSel(null);}}>
   <UiIcon name={p==='all'?'list':p==='shared'?'inbox':p==='trash'?'trash':KIND_ICON[p]} size={15}/><span className="dk-place-name">{placeLabel(p)}</span>
   {p==='shared'&&waiting>0&&<span className="dk-count" aria-label={tr('vault.waitingCount',{count:waiting})}>{waiting}</span>}
  </button>)}
 </nav>:null;

 let body:ReactNode;
 if(!status)body=<p className="dk-empty" role="status">{tr('vault.opening')}</p>;
 else if(!status.exists)body=<div className="dk-empty vault-empty"><UiIcon name="lock" size={28}/><h2>{tr('vault.emptyTitle')}</h2><p>{tr('vault.emptyWords')}</p><button type="button" className="primary" onClick={()=>setSheet(<SetupSheet client={client} touchAvailable={touch.available} onClose={close} onDone={()=>{void touch.reload();void load();}}/>)}>{tr('vault.setUp')}</button></div>;
 else if(!status.unlocked)body=<LockedView client={client} status={status} touch={touch} agentName={agentName} onUnlocked={()=>void load()} onForgot={()=>setSheet(<RecoverSheet client={client} onClose={close} onDone={()=>{close();void load();}}/>)}/>;
 else body=<div className="vault-main">
  <header className="dk-toolbar">
   <div className="dk-title"><h2>{placeLabel(place)}</h2></div>
   <span className="dk-toolbar-gap"/>
   <label className="dk-search"><UiIcon name="search" size={13}/><input type="search" value={q} onChange={e=>setQ(e.target.value)} placeholder={tr('vault.search')} aria-label={tr('vault.search')}/></label>
   {place==='shared'&&<IconButton icon="download" label={tr('vault.receive')} onClick={()=>setSheet(<ReceiveSheet client={client} onClose={close} onDone={id=>{close();setSel(id);void load();}}/>)}/>}
   <IconButton icon="lock" label={tr('vault.lockNow')} shortcut="⌘L" onClick={()=>void lock()}/>
   <button type="button" className="primary" title={`${tr('vault.newItem')} (⌘N)`} onClick={()=>setSheet(<ItemSheet client={client} kind={place!=='all'&&place!=='shared'&&place!=='trash'?place:undefined} onClose={close} onSaved={id=>{close();setSel(id);void load();}}/>)}><UiIcon name="plus" size={14}/> {tr('vault.newItem')}</button>
  </header>
  {asks.length>0&&<div className="dk-ask vault-asks" role="alert"><UiIcon name="shield" size={14}/><span>{asks[0].kind==='see'?tr('vault.askSeeLine',{agent:agentName(asks[0].agentId),item:asks[0].itemName}):tr('vault.askUseLine',{agent:agentName(asks[0].agentId),item:asks[0].itemName})}{asks.length>1?` · ${tr('vault.moreAsks',{count:asks.length-1})}`:''}</span><button type="button" className="primary" onClick={()=>setSheet(<AskSheet client={client} ask={asks[0]} agentName={agentName(asks[0].agentId)} touch={touch} onClose={close} onDone={()=>{close();void load();}}/>)}>{tr('vault.answer')}</button></div>}
  {status.damaged>0&&<p className="dk-inline-notice" role="alert">{tr('vault.damaged')}</p>}
  <div className="dk-split">
   <div className="dk-list" role="listbox" aria-label={placeLabel(place)}>
    {!shown.length&&<div className="dk-empty"><p>{q?tr('vault.noMatch'):place==='trash'?tr('vault.trashEmpty'):place==='shared'?tr('vault.sharedEmpty'):tr('vault.placeEmpty')}</p></div>}
    {shown.map(i=><div key={i.id} className="dk-row" role="option" tabIndex={0} aria-selected={sel===i.id} onClick={()=>setSel(i.id)} onKeyDown={e=>{if(e.key==='Enter')setSel(i.id);}}
     onContextMenu={e=>{e.preventDefault();setSel(i.id);openMenu(e,[
      ...(i.trashedAt?[{label:tr('vault.putBack'),icon:'undo' as const,run:()=>void trash(i,false)}]:[
       {label:tr('vault.copy'),icon:'copy' as const,run:()=>void copy(i),disabled:!!i.received&&!i.received.canSee},
       {label:tr('vault.edit'),icon:'pencil' as const,run:()=>setSheet(<ItemSheet client={client} edit={i} onClose={close} onSaved={()=>{close();void load();}}/>)},
       'sep' as const,{label:tr('vault.moveToTrash'),icon:'trash' as const,shortcut:'⌫',danger:true,run:()=>void trash(i)}])]);}}>
     <span className="dk-row-icon"><UiIcon name={KIND_ICON[i.kind]} size={14}/></span>
     <span className="dk-row-text"><span className="dk-row-main">{i.name}</span><span className="dk-row-sub">{[i.hint,i.host,i.received?tr('vault.fromName',{name:i.received.fromName}):''].filter(Boolean).join(' · ')}</span></span>
     {i.received?.state==='waiting'&&<span className="dk-badge-pill">{tr('vault.new')}</span>}
    </div>)}
   </div>
   <aside className="dk-split-detail" aria-label={tr('vault.selected')}>{item?<Inspector client={client} item={item} stamp={stamp} agents={agents} agentName={agentName} touch={touch} onCopy={f=>void copy(item,f)} onTrash={()=>void trash(item)} onRestore={()=>void trash(item,false)} onSheet={setSheet} onChanged={()=>void load()} onGone={()=>{setSel(null);void load();}} onToast={text=>setToast({text})}/>:<p className="dk-empty">{tr('vault.selectOne')}</p>}</aside>
  </div>
  <p className="fine-print vault-foot"><button type="button" className="link" onClick={onOpenSettings}>{tr('vault.settingsLink')}</button></p>
 </div>;

 return <section className="vault-section dk-mem" aria-label={tr('vault.vault')} data-inline-sidebar={!sidebarSlot||undefined}>
  {nav&&(sidebarSlot?(active?createPortal(nav,sidebarSlot):null):nav)}
  {body}
  {sheet}
  <ContextMenu menu={menu} onClose={closeMenu}/>
  {toast&&<div className="vault-toast" role="status"><span>{toast.text}</span>{toast.undo&&<button type="button" className="link" onClick={()=>{toast.undo?.();setToast(null);}}>{tr('vault.undo')}</button>}</div>}
 </section>;
}

/** V3: the locked Vault. Passphrase or Touch ID; five wrong tries start a wait; Forgot opens the recovery code. */
function LockedView({client,status,touch,agentName,onUnlocked,onForgot}:{client:SessionClient;status:VaultStatus;touch:{available:boolean;saved:boolean};agentName:(id:string)=>string;onUnlocked:()=>void;onForgot:()=>void}){
 const [pass,setPass]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const field=useRef<HTMLInputElement>(null);
 useEffect(()=>{if(error){field.current?.focus();field.current?.select();}},[error]);
 const canTouch=status.touchId&&touch.available&&touch.saved&&!status.touchIdNeedsPassphrase;
 const unlock=async(body:Record<string,unknown>)=>{
  setBusy(true);setError('');const r=await req(client,'POST','/api/vault/unlock',body);setBusy(false);
  if(r.status===200){setPass('');onUnlocked();return;}
  setError(r.body.code==='wait'&&typeof r.body.until==='string'?tr('vault.waitUntil',{time:new Date(r.body.until).toLocaleTimeString(dateLocale(),{hour:'2-digit',minute:'2-digit'})}):errOf(r));
 };
 const viaTouch=async()=>{const k=await vaultBridge()?.unlockWithTouchId(tr('vault.touchReason'));if(k)await unlock({quickKey:k});};
 const tried=useRef(false);
 useEffect(()=>{if(canTouch&&!tried.current){tried.current=true;void viaTouch();}});
 return <div className="dk-empty vault-locked">
  <UiIcon name="lock" size={28}/><h2>{tr('vault.locked')}</h2>
  {status.lockedNotice&&<p className="dk-inline-notice" role="alert">{tr('vault.needsUnlock',{agent:agentName(status.lockedNotice.agentId)})}</p>}
  {status.touchIdNeedsPassphrase&&status.touchId&&<p className="fine-print">{tr('vault.weekly')}</p>}
  <form className="vault-unlock" onSubmit={e=>{e.preventDefault();if(pass)void unlock({passphrase:pass});}}>
   <input ref={field} type="password" autoFocus={!canTouch} autoComplete="current-password" value={pass} onChange={e=>setPass(e.target.value)} placeholder={tr('vault.passphrase')} aria-label={tr('vault.passphrase')} disabled={!!status.waitUntil&&Date.parse(status.waitUntil)>Date.now()}/>
   <button type="submit" className="primary" disabled={!pass||busy}>{tr('vault.unlock')}</button>
  </form>
  {canTouch&&<button type="button" onClick={()=>void viaTouch()}><UiIcon name="lock" size={14}/> {tr('vault.useTouchId')}</button>}
  {error&&<p className="dk-inline-notice" role="alert">{error}</p>}
  <button type="button" className="link" onClick={onForgot}>{tr('vault.forgot')}</button>
 </div>;
}

/** The recovery code, shown once: Copy, Save as file, Print, and a tick before Done (V2, V7). */
export function CodeStep({code,onDone}:{code:string;onDone:()=>void}){
 const [saved,setSaved]=useState(false),[note,setNote]=useState('');
 const text=`${tr('vault.codeFileTitle')}\n\n${code}\n\n${tr('vault.codeFileNote')}\n`;
 const save=()=>{const url=URL.createObjectURL(new Blob([text],{type:'text/plain'}));const a=document.createElement('a');a.href=url;a.download='Girru Vault recovery code.txt';a.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);};
 const print=()=>{const w=window.open('','_blank','width=480,height=360');if(!w)return;const pre=w.document.createElement('pre');pre.textContent=text;w.document.body.append(pre);w.print();w.close();};
 return <div className="vault-code">
  <p>{tr('vault.codeWords')}</p>
  <output className="vault-code-text" aria-label={tr('vault.recoveryCode')}>{code}</output>
  <div className="actions"><button type="button" onClick={()=>void copyForAMinute(code).then(ok=>setNote(ok?tr('vault.copied'):tr('vault.couldNotCopy')))}><UiIcon name="copy" size={14}/> {tr('vault.copy')}</button><button type="button" onClick={save}><UiIcon name="download" size={14}/> {tr('vault.saveFile')}</button><button type="button" onClick={print}>{tr('vault.print')}</button></div>
  {note&&<p className="fine-print" role="status">{note}</p>}
  <label className="dk-check"><input type="checkbox" checked={saved} onChange={e=>setSaved(e.target.checked)}/> {tr('vault.savedIt')}</label>
  <div className="actions"><button type="button" className="primary" disabled={!saved} onClick={onDone}>{tr('vault.done')}</button></div>
 </div>;
}

/** V2: set up. Passphrase twice, Touch ID tick, then the recovery code, then offer to bring in Girru's keys. */
export function SetupSheet({client,touchAvailable,onClose,onDone}:{client:SessionClient;touchAvailable:boolean;onClose:()=>void;onDone:()=>void}){
 const [a,setA]=useState(''),[b,setB]=useState(''),[useTouch,setUseTouch]=useState(touchAvailable),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [code,setCode]=useState(''),[step,setStep]=useState<'pass'|'code'|'keys'>('pass');
 const make=async()=>{
  if(a!==b){setError(tr('vault.notSame'));return;}
  setBusy(true);setError('');const r=await req(client,'POST','/api/vault/setup',{passphrase:a,touchId:useTouch&&touchAvailable});setBusy(false);
  if(r.status!==200){setError(errOf(r));return;}
  if(typeof r.body.quickKey==='string')await vaultBridge()?.saveQuickKey(r.body.quickKey);
  setA('');setB('');setCode(String(r.body.code??''));setStep('code');onDone();
 };
 if(step==='keys')return <ImportSheet client={client} first onClose={onClose} onDone={onClose}/>;
 return <Sheet title={step==='code'?tr('vault.recoveryCode'):tr('vault.setUp')} onClose={step==='code'?()=>undefined:onClose}>
  {step==='pass'?<form className="vault-form" onSubmit={e=>{e.preventDefault();void make();}}>
   <p>{tr('vault.passWords')}</p>
   <label className="dk-field"><span>{tr('vault.passphrase')}</span><input type="password" autoFocus autoComplete="new-password" value={a} onChange={e=>setA(e.target.value)}/></label>
   <label className="dk-field"><span>{tr('vault.passAgain')}</span><input type="password" autoComplete="new-password" value={b} onChange={e=>setB(e.target.value)}/></label>
   {touchAvailable&&<label className="dk-check"><input type="checkbox" checked={useTouch} onChange={e=>setUseTouch(e.target.checked)}/> {tr('vault.touchTick')}</label>}
   {error&&<p className="dk-inline-notice" role="alert">{error}</p>}
   <div className="actions"><button type="button" onClick={onClose}>{tr('vault.cancel')}</button><button type="submit" className="primary" disabled={!a||!b||busy}>{busy?tr('vault.making'):tr('vault.setUp')}</button></div>
  </form>:<CodeStep code={code} onDone={()=>{setCode('');setStep('keys');}}/>}
 </Sheet>;
}

/** V3: forgot the passphrase. The recovery code and a new passphrase. */
function RecoverSheet({client,onClose,onDone}:{client:SessionClient;onClose:()=>void;onDone:()=>void}){
 const [code,setCode]=useState(''),[a,setA]=useState(''),[b,setB]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const go=async()=>{if(a!==b){setError(tr('vault.notSame'));return;}setBusy(true);setError('');const r=await req(client,'POST','/api/vault/recover',{code,passphrase:a});setBusy(false);if(r.status!==200){setError(errOf(r));return;}onDone();};
 return <Sheet title={tr('vault.forgotTitle')} onClose={onClose}><form className="vault-form" onSubmit={e=>{e.preventDefault();void go();}}>
  <label className="dk-field"><span>{tr('vault.recoveryCode')}</span><input autoFocus autoComplete="off" spellCheck={false} value={code} onChange={e=>setCode(e.target.value)}/></label>
  <label className="dk-field"><span>{tr('vault.newPass')}</span><input type="password" autoComplete="new-password" value={a} onChange={e=>setA(e.target.value)}/></label>
  <label className="dk-field"><span>{tr('vault.passAgain')}</span><input type="password" autoComplete="new-password" value={b} onChange={e=>setB(e.target.value)}/></label>
  {error&&<p className="dk-inline-notice" role="alert">{error}</p>}
  <div className="actions"><button type="button" onClick={onClose}>{tr('vault.cancel')}</button><button type="submit" className="primary" disabled={!code||!a||busy}>{tr('vault.openVault')}</button></div>
 </form></Sheet>;
}

/** Touch ID or the passphrase, for Show and for "Show once" to an agent (V1, V5). */
function useConfirm(touch:{available:boolean;saved:boolean}){
 const [pass,setPass]=useState('');
 const field=<label className="dk-field"><span>{tr('vault.confirmPass')}</span><input type="password" autoComplete="current-password" value={pass} onChange={e=>setPass(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();e.currentTarget.closest('[role="dialog"]')?.querySelector<HTMLButtonElement>('.dk-sheet-actions button.primary:not(:disabled)')?.click();}}}/></label>;
 const proof=async():Promise<Record<string,string>|null>=>{
  if(touch.available&&touch.saved&&!pass){const k=await vaultBridge()?.unlockWithTouchId(tr('vault.touchShow'));return k?{quickKey:k}:null;}
  return pass?{passphrase:pass}:null;
 };
 return {field,proof,ready:(touch.available&&touch.saved)||!!pass,clear:()=>setPass('')};
}

/** V1 inspector: details, Show / Copy, the agents that may use it, last uses, Share, Edit, Trash. */
function Inspector({client,item,stamp,agents,agentName,touch,onCopy,onTrash,onRestore,onSheet,onChanged,onGone,onToast}:{client:SessionClient;item:VaultItem;stamp:number;agents:Agent[];agentName:(id:string)=>string;touch:{available:boolean;saved:boolean};onCopy:(field?:string)=>void;onTrash:()=>void;onRestore:()=>void;onSheet:(n:ReactNode)=>void;onChanged:()=>void;onGone:()=>void;onToast:(t:string)=>void}){
 const [secret,setSecret]=useState<Record<string,string>|null>(null);
 const [uses,setUses]=useState<Use[]>([]);
 const [checking,setChecking]=useState(false);
 const close=()=>onSheet(null);
 useEffect(()=>setSecret(null),[item.id,item.updatedAt]);
 useEffect(()=>{void req(client,'GET',`/api/vault/items/${item.id}/uses`).then(r=>{if(r.status===200)setUses(r.body.uses as Use[]);});},[client,item.id,item.updatedAt,stamp]);
 useEffect(()=>{if(!secret)return;const t=window.setTimeout(()=>setSecret(null),30_000);return()=>window.clearTimeout(t);},[secret]);
 // V9: the key of a model company from the Store: say that it is ready for replies, though the Vault itself locks as usual.
 const [ready,setReady]=useState(false);
 useEffect(()=>{setReady(false);if(item.kind!=='aikey'&&item.kind!=='token')return;let on=true;void req(client,'GET','/api/providers').then(r=>{if(on&&r.status===200)setReady((r.body.providers as Company[]).some(c=>c.vaultItem===item.id&&c.state==='ready'));});return()=>{on=false;};},[client,item.id,item.kind,item.updatedAt,stamp]);
 const canSee=!item.received||item.received.canSee;
 const grant=async(agentId:string,mode:'use'|'ask'|null)=>{const r=await req(client,'PUT',`/api/vault/items/${item.id}/agents`,{agentId,mode});if(r.status!==200)onToast(errOf(r));onChanged();};
 const check=async()=>{setChecking(true);const r=await req(client,'POST',`/api/vault/items/${item.id}/check`);setChecking(false);onToast(r.status===200&&r.body.works===true?tr('vault.keyWorks'):tr('vault.keyFails'));};
 const decide=async(keep:boolean)=>{const r=await req(client,'POST',`/api/vault/items/${item.id}/keep`,{keep});if(r.status!==200){onToast(errOf(r));return;}if(keep)onChanged();else onGone();};
 const given=Object.entries(item.agents);
 const free=agents.filter(a=>!(a.id in item.agents));
 if(item.trashedAt)return <div className="dk-insp"><div className="dk-insp-head"><UiIcon name={KIND_ICON[item.kind]} size={20}/><div><h3>{item.name}</h3><p className="fine-print">{tr('vault.inTrash')}</p></div></div>
  <div className="actions"><button type="button" onClick={onRestore}>{tr('vault.putBack')}</button><button type="button" className="danger" onClick={()=>onSheet(<Sheet title={tr('vault.deleteForever')} onClose={close} actions={<><button type="button" onClick={close}>{tr('vault.cancel')}</button><button type="button" className="danger" onClick={()=>void req(client,'DELETE',`/api/vault/items/${item.id}`).then(()=>{close();onGone();})}>{tr('vault.deleteForever')}</button></>}><p>{tr('vault.deleteWords',{name:item.name})}</p></Sheet>)}>{tr('vault.deleteForever')}</button></div></div>;
 return <div className="dk-insp vault-insp">
  <div className="dk-insp-head"><UiIcon name={KIND_ICON[item.kind]} size={20}/><div><h3>{item.name}</h3><p className="fine-print">{kindLabel(item.kind)}{item.received?` · ${tr('vault.fromName',{name:item.received.fromName})}`:''}</p></div>
   <span className="dk-insp-icons">
    {item.kind!=='card'&&<IconButton icon="send" label={tr('vault.share')} onClick={()=>onSheet(<ShareSheet client={client} item={item} onClose={close} onDone={()=>{onChanged();}}/>)} disabled={!!item.received}/>}
    {item.kind==='card'&&<IconButton icon="send" label={tr('vault.shareCard')} onClick={()=>onSheet(<ShareSheet client={client} item={item} onClose={close} onDone={()=>{onChanged();}}/>)} disabled={!!item.received}/>}
    <IconButton icon="pencil" label={tr('vault.edit')} onClick={()=>onSheet(<ItemSheet client={client} edit={item} onClose={close} onSaved={()=>{close();onChanged();}}/>)}/>
    <IconButton icon="trash" label={tr('vault.moveToTrash')} shortcut="⌫" onClick={onTrash}/>
   </span>
  </div>
  {item.received?.state==='waiting'&&<div className="dk-ask"><p>{tr('vault.sharedAsk',{name:item.received.fromName})} {item.received.canSee?'':tr('vault.useOnly')}</p><div className="actions"><button type="button" onClick={()=>void decide(false)}>{tr('vault.decline')}</button><button type="button" className="primary" onClick={()=>void decide(true)}>{tr('vault.keep')}</button></div></div>}
  {ready&&<p className="st-state" data-state="ready" title={tr('model-providers.readyLong')}><i aria-hidden="true"/>{tr('model-providers.readyUntil')}</p>}
  <dl className="dk-facts">
   {DETAILS[item.kind].filter(f=>item.fields[f]).map(f=><div key={f}><dt>{fieldLabel(f)}</dt><dd dir="auto">{shownValue(f,item.fields[f])}</dd></div>)}
   {SECRETS[item.kind].map(f=><div key={f} className="vault-secret"><dt>{fieldLabel(f)}</dt><dd>{secret?<code className="vault-shown">{secret[f]??''}</code>:<span className="vault-dots">{f===SECRETS[item.kind][0]&&item.hint?item.hint:'••••••••'}</span>}
    {canSee&&<span className="vault-secret-acts">
     {!secret&&<IconButton icon="eye" label={tr('vault.show')} onClick={()=>onSheet(<ShowSheet client={client} item={item} touch={touch} onClose={close} onShown={s=>{close();setSecret(s);}}/>)}/>}
     <IconButton icon="copy" label={tr('vault.copyField',{field:fieldLabel(f)})} onClick={()=>onCopy(f)}/>
    </span>}</dd></div>)}
  </dl>
  {!canSee&&<p className="fine-print">{tr('vault.useOnlyLong')}</p>}
  {item.note&&<p className="vault-note" dir="auto">{item.note}</p>}
  {item.kind==='aikey'&&<div className="actions"><button type="button" disabled={checking} onClick={()=>void check()} title={tr('vault.checkTitle')}>{checking?tr('vault.checking'):tr('vault.checkKey')}</button></div>}
  {item.kind!=='card'?<section className="vault-agents" aria-label={tr('vault.agentsTitle')}>
   <h4>{tr('vault.agentsTitle')}</h4>
   {!given.length&&<p className="fine-print">{tr('vault.noAgents')}</p>}
   {given.map(([id,mode])=><div key={id} className="vault-agent-row"><UiIcon name={id==='mcp'?'code':'person'} size={14}/><span>{agentName(id)}</span>
    <select value={mode} aria-label={tr('vault.howFor',{agent:agentName(id)})} onChange={e=>void grant(id,e.target.value as 'use'|'ask')}><option value="use">{tr('vault.modeUse')}</option><option value="ask">{tr('vault.modeAsk')}</option></select>
    <IconButton icon="close" label={tr('vault.takeAway',{agent:agentName(id)})} onClick={()=>void grant(id,null)}/></div>)}
   {free.length>0&&<select className="vault-add-agent" value="" aria-label={tr('vault.addAgent')} onChange={e=>{if(e.target.value)void grant(e.target.value,'ask');}}><option value="">{tr('vault.addAgent')}</option>{free.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select>}
  </section>:<p className="fine-print">{tr('vault.cardsNever')}</p>}
  {item.shared.length>0&&<section className="vault-agents"><h4>{tr('vault.sharedWith')}</h4>{item.shared.map(s=><div key={s.to} className="vault-agent-row"><UiIcon name="send" size={14}/><span>{s.to}</span><small>{s.canSee?tr('vault.canSee'):tr('vault.canUse')}</small><button type="button" className="link" onClick={()=>onSheet(<StopSheet client={client} item={item} person={s.to} onClose={close} onDone={()=>{onChanged();}}/>)}>{tr('vault.stopSharing')}</button></div>)}</section>}
  <section className="vault-uses"><h4>{tr('vault.lastUsed')}</h4>{uses.length?<p className="fine-print">{tr('vault.useLine',{who:uses[0].agentId==='owner'?tr('vault.you'):agentName(uses[0].agentId),when:ago(uses[0].at)})}</p>:<p className="fine-print">{tr('vault.neverUsed')}</p>}
   {uses.length>1&&<button type="button" className="link" onClick={()=>onSheet(<Sheet title={tr('vault.allUses',{name:item.name})} onClose={close} wide><ul className="vault-use-list">{uses.map((u,n)=><li key={n}><span>{ago(u.at)}</span><span>{u.agentId==='owner'?tr('vault.you'):agentName(u.agentId)}</span><span dir="auto">{u.action}</span><small>{u.how}</small></li>)}</ul></Sheet>)}>{tr('vault.showAllUses')}</button>}
  </section>
 </div>;
}

function ShowSheet({client,item,touch,onClose,onShown}:{client:SessionClient;item:VaultItem;touch:{available:boolean;saved:boolean};onClose:()=>void;onShown:(s:Record<string,string>)=>void}){
 const c=useConfirm(touch);const [error,setError]=useState('');
 const go=async()=>{const p=await c.proof();if(!p){setError(tr('vault.notConfirmed'));return;}const r=await req(client,'POST',`/api/vault/items/${item.id}/show`,p);c.clear();if(r.status!==200){setError(errOf(r));return;}onShown(r.body.secret as Record<string,string>);};
 return <Sheet title={tr('vault.showTitle',{name:item.name})} onClose={onClose} actions={<><button type="button" onClick={onClose}>{tr('vault.cancel')}</button><button type="button" className="primary" disabled={!c.ready} onClick={()=>void go()}>{touch.available&&touch.saved?tr('vault.showTouch'):tr('vault.show')}</button></>}>
  <p>{tr('vault.showWords')}</p>{!(touch.available&&touch.saved)&&c.field}{error&&<p className="dk-inline-notice" role="alert">{error}</p>}
 </Sheet>;
}

/** V5: an agent asks. Use: Don't allow / Allow once / Always for this agent. See: Don't allow / Show once (confirmed). */
function AskSheet({client,ask,agentName,touch,onClose,onDone}:{client:SessionClient;ask:Ask;agentName:string;touch:{available:boolean;saved:boolean};onClose:()=>void;onDone:()=>void}){
 const c=useConfirm(touch);const [error,setError]=useState('');
 const answer=async(a:string)=>{
  let proof:Record<string,string>={};
  if(a==='show'){const p=await c.proof();if(!p){setError(tr('vault.notConfirmed'));return;}proof=p;}
  const r=await req(client,'POST',`/api/vault/asks/${ask.id}`,{answer:a,...proof});c.clear();if(r.status!==200){setError(errOf(r));return;}onDone();
 };
 const see=ask.kind==='see';
 return <Sheet title={see?tr('vault.askSeeTitle',{agent:agentName}):tr('vault.askUseTitle',{agent:agentName})} onClose={onClose} actions={see?<><button type="button" onClick={()=>void answer('deny')}>{tr('vault.dontAllow')}</button><button type="button" className="primary" disabled={!c.ready} onClick={()=>void answer('show')}>{tr('vault.showOnce')}</button></>:<><button type="button" onClick={()=>void answer('deny')}>{tr('vault.dontAllow')}</button><button type="button" onClick={()=>void answer('always')}>{tr('vault.always',{agent:agentName})}</button><button type="button" className="primary" onClick={()=>void answer('once')}>{tr('vault.once')}</button></>}>
  <dl className="dk-facts"><div><dt>{tr('vault.item')}</dt><dd>{ask.itemName}</dd></div><div><dt>{tr('vault.for')}</dt><dd dir="auto">{ask.purpose||tr('vault.noReason')}</dd></div></dl>
  {see?<><p>{tr('vault.seeWords')}</p>{!(touch.available&&touch.saved)&&c.field}</>:<p className="fine-print">{tr('vault.useWords')}</p>}
  {error&&<p className="dk-inline-notice" role="alert">{error}</p>}
 </Sheet>;
}

/** V4: new item or edit. A kind picker (new only), the kind's short form, Make a password. */
function ItemSheet({client,kind:start,edit,onClose,onSaved}:{client:SessionClient;kind?:VaultKind;edit?:VaultItem;onClose:()=>void;onSaved:(id:string)=>void}){
 const [kind,setKind]=useState<VaultKind|null>(edit?.kind??start??null);
 const [name,setName]=useState(edit?.name??''),[fields,setFields]=useState<Record<string,string>>(edit?.fields??{}),[secret,setSecret]=useState<Record<string,string>>({}),[note,setNote]=useState(edit?.note??'');
 const [error,setError]=useState(''),[busy,setBusy]=useState(false);
 if(!kind)return <Sheet title={tr('vault.newItem')} onClose={onClose}><div className="vault-kinds" role="group" aria-label={tr('vault.pickKind')}>{VAULT_KINDS.map(k=><button key={k} type="button" className="library-tile" onClick={()=>setKind(k)}><span className="library-tile-icon" aria-hidden="true"><UiIcon name={KIND_ICON[k]} size={20}/></span><span className="library-tile-name">{kindLabel(k)}</span></button>)}</div></Sheet>;
 const save=async()=>{
  setBusy(true);setError('');
  const body:Record<string,unknown>={name,fields,note};
  const sec=Object.fromEntries(Object.entries(secret).filter(([,v])=>v));if(!edit||Object.keys(sec).length)body.secret=sec;
  const r=edit?await req(client,'PUT',`/api/vault/items/${edit.id}`,body):await req(client,'POST','/api/vault/items',{...body,kind});
  setBusy(false);setSecret({});if(r.status!==200){setError(errOf(r));return;}onSaved((r.body.item as VaultItem).id);
 };
 const locked=!!edit?.received&&!edit.received.canSee;
 return <Sheet title={edit?tr('vault.editTitle',{name:edit.name}):tr('vault.newKind',{kind:kindLabel(kind)})} onClose={onClose} wide={kind==='ssh'||kind==='note'}><form className="vault-form" onSubmit={e=>{e.preventDefault();void save();}}>
  <label className="dk-field"><span>{tr('vault.name')}</span><input autoFocus value={name} onChange={e=>setName(e.target.value)} placeholder={kind==='aikey'?'OpenAI':kind==='login'?tr('vault.namePh'):''}/></label>
  {DETAILS[kind].filter(f=>!(kind==='aikey'&&f==='site'&&fields.provider!=='other')).map(f=><label key={f} className="dk-field"><span>{fieldLabel(f)}</span>{f==='provider'?<select disabled={locked} value={fields[f]??''} onChange={e=>setFields({...fields,[f]:e.target.value})}><option value="">{tr('vault.pick')}</option>{[...Object.keys(PROVIDERS),'other'].map(p=><option key={p} value={p}>{shownValue('provider',p)}</option>)}</select>:MULTILINE.has(f)?<textarea disabled={locked} rows={3} spellCheck={false} value={fields[f]??''} onChange={e=>setFields({...fields,[f]:e.target.value})}/>:<input disabled={locked} spellCheck={false} value={fields[f]??''} onChange={e=>setFields({...fields,[f]:e.target.value})}/>}</label>)}
  {!locked&&SECRETS[kind].map(f=><label key={f} className="dk-field"><span>{fieldLabel(f)}{edit?` (${tr('vault.keepEmpty')})`:''}</span><span className="vault-secret-input">{MULTILINE.has(f)?<textarea rows={f==='text'?8:5} spellCheck={false} autoComplete="off" value={secret[f]??''} onChange={e=>setSecret({...secret,[f]:e.target.value})}/>:<input type="password" autoComplete="off" spellCheck={false} value={secret[f]??''} onChange={e=>setSecret({...secret,[f]:e.target.value})}/>}
   {(kind==='login'||kind==='database')&&f==='password'&&<button type="button" onClick={()=>setSecret({...secret,password:makePassword()})}>{tr('vault.makePassword')}</button>}</span></label>)}
  {kind!=='note'&&<label className="dk-field"><span>{tr('vault.note')}</span><textarea rows={2} value={note} onChange={e=>setNote(e.target.value)}/></label>}
  {kind==='card'&&<p className="fine-print">{tr('vault.cardWords')}</p>}
  {!edit&&kind!=='card'&&<p className="fine-print">{tr('vault.noAgentsYet')}</p>}
  {error&&<p className="dk-inline-notice" role="alert">{error}</p>}
  <div className="actions"><button type="button" onClick={onClose}>{tr('vault.cancel')}</button><button type="submit" className="primary" disabled={!name||busy}>{tr('vault.save')}</button></div>
 </form></Sheet>;
}

/** V6: share with my computers or a Girru contact. Each gets a sealed share file only their Vault opens. */
function ShareSheet({client,item,onClose,onDone}:{client:SessionClient;item:VaultItem;onClose:()=>void;onDone:()=>void}){
 const [people,setPeople]=useState<Person[]>([]),[address,setAddress]=useState<{address:string;fingerprint:string}|null>(null);
 const [pick,setPick]=useState<string[]>([]),[canSee,setCanSee]=useState(false),[files,setFiles]=useState<{to:string;name:string;file:string}[]>([]);
 const [adding,setAdding]=useState(false),[newAddr,setNewAddr]=useState(''),[newName,setNewName]=useState(''),[newKind,setNewKind]=useState<'computer'|'person'>('computer');
 const [error,setError]=useState('');
 const loadPeople=useCallback(async()=>{const r=await req(client,'GET','/api/vault/people');if(r.status===200)setPeople(r.body.people as Person[]);},[client]);
 useEffect(()=>{void loadPeople();void req(client,'GET','/api/vault/address').then(r=>{if(r.status===200)setAddress(r.body as {address:string;fingerprint:string});});},[client,loadPeople]);
 const add=async()=>{setError('');const r=await req(client,'POST','/api/vault/people',{address:newAddr.trim(),name:newName,kind:newKind});if(r.status!==200){setError(errOf(r));return;}setAdding(false);setNewAddr('');setNewName('');await loadPeople();setPick(p=>[...p,(r.body.person as Person).id]);};
 const share=async()=>{setError('');const r=await req(client,'POST',`/api/vault/items/${item.id}/share`,{people:pick,canSee});if(r.status!==200){setError(errOf(r));return;}setFiles(r.body.files as typeof files);onDone();};
 const saveFile=(f:{name:string;file:string})=>{const url=URL.createObjectURL(new Blob([f.file],{type:'text/plain'}));const a=document.createElement('a');a.href=url;a.download=`${item.name} for ${f.name}.girru-share`;a.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);};
 const allowed=people.filter(p=>item.kind!=='card'||p.kind==='computer');
 if(files.length)return <Sheet title={tr('vault.shareReady')} onClose={onClose} actions={<button type="button" className="primary" onClick={onClose}>{tr('vault.done')}</button>}>
  <p>{tr('vault.shareFilesWords')}</p>
  {files.map(f=><div key={f.to} className="vault-agent-row"><UiIcon name="file" size={14}/><span>{f.name}</span><button type="button" onClick={()=>void copyForAMinute(f.file)}>{tr('vault.copy')}</button><button type="button" onClick={()=>saveFile(f)}>{tr('vault.saveFile')}</button></div>)}
 </Sheet>;
 return <Sheet title={tr('vault.shareTitle',{name:item.name})} onClose={onClose} wide actions={<><button type="button" onClick={onClose}>{tr('vault.cancel')}</button><button type="button" className="primary" disabled={!pick.length} onClick={()=>void share()}>{tr('vault.makeShare')}</button></>}>
  {!allowed.length&&!adding&&<p className="fine-print">{item.kind==='card'?tr('vault.cardOwnOnly'):tr('vault.noPeople')}</p>}
  {allowed.map(p=><label key={p.id} className="dk-check"><input type="checkbox" checked={pick.includes(p.id)} onChange={e=>setPick(e.target.checked?[...pick,p.id]:pick.filter(x=>x!==p.id))}/> <UiIcon name={p.kind==='computer'?'laptop':'person'} size={14}/> {p.name} <small className="fine-print">{p.fingerprint}</small></label>)}
  {adding?<div className="vault-form">
   <label className="dk-field"><span>{tr('vault.theirAddress')}</span><textarea rows={3} spellCheck={false} value={newAddr} onChange={e=>setNewAddr(e.target.value)} placeholder="gva1:…"/></label>
   <label className="dk-field"><span>{tr('vault.name')}</span><input value={newName} onChange={e=>setNewName(e.target.value)}/></label>
   <div className="dk-segmented" role="group" aria-label={tr('vault.whoIs')}>{(['computer','person'] as const).map(k=><button key={k} type="button" aria-pressed={newKind===k} onClick={()=>setNewKind(k)}>{k==='computer'?tr('vault.myComputer'):tr('vault.aPerson')}</button>)}</div>
   <div className="actions"><button type="button" onClick={()=>setAdding(false)}>{tr('vault.cancel')}</button><button type="button" disabled={!newAddr.trim()} onClick={()=>void add()}>{tr('vault.add')}</button></div>
  </div>:<button type="button" className="link" onClick={()=>setAdding(true)}>{tr('vault.addPerson')}</button>}
  {item.kind!=='card'&&<label className="dk-check"><input type="checkbox" checked={canSee} onChange={e=>setCanSee(e.target.checked)}/> {tr('vault.letSee')}</label>}
  {address&&<p className="fine-print vault-address">{tr('vault.myAddress')} <button type="button" className="link" onClick={()=>void copyForAMinute(address.address)}>{tr('vault.copyAddress')}</button> · {address.fingerprint}</p>}
  {error&&<p className="dk-inline-notice" role="alert">{error}</p>}
 </Sheet>;
}

function StopSheet({client,item,person,onClose,onDone}:{client:SessionClient;item:VaultItem;person:string;onClose:()=>void;onDone:()=>void}){
 const [file,setFile]=useState(''),[error,setError]=useState('');
 const stop=async()=>{const r=await req(client,'POST',`/api/vault/items/${item.id}/share/stop`,{person});if(r.status!==200){setError(errOf(r));return;}setFile(String((r.body.file as {file?:string})?.file??''));onDone();};
 return <Sheet title={tr('vault.stopTitle',{name:person})} onClose={onClose} actions={file?<button type="button" className="primary" onClick={onClose}>{tr('vault.done')}</button>:<><button type="button" onClick={onClose}>{tr('vault.cancel')}</button><button type="button" className="danger" onClick={()=>void stop()}>{tr('vault.stopSharing')}</button></>}>
  {file?<><p>{tr('vault.stopFileWords')}</p><button type="button" onClick={()=>void copyForAMinute(file)}>{tr('vault.copy')}</button></>:<p>{tr('vault.stopWords')}</p>}
  {error&&<p className="dk-inline-notice" role="alert">{error}</p>}
 </Sheet>;
}

function ReceiveSheet({client,onClose,onDone}:{client:SessionClient;onClose:()=>void;onDone:(id:string)=>void}){
 const [text,setText]=useState(''),[error,setError]=useState('');
 const go=async()=>{setError('');const r=await req(client,'POST','/api/vault/receive',{file:text.trim()});if(r.status!==200){setError(errOf(r));return;}onDone(String(r.body.itemId??''));};
 return <Sheet title={tr('vault.receive')} onClose={onClose} actions={<><button type="button" onClick={onClose}>{tr('vault.cancel')}</button><button type="button" className="primary" disabled={!text.trim()} onClick={()=>void go()}>{tr('vault.open')}</button></>}>
  <p>{tr('vault.receiveWords')}</p>
  <textarea rows={5} spellCheck={false} value={text} onChange={e=>setText(e.target.value)} placeholder="gvs1:…" aria-label={tr('vault.shareFile')}/>
  <input type="file" accept=".girru-share,.txt" aria-label={tr('vault.openFile')} onChange={e=>{const f=e.target.files?.[0];if(f&&f.size<512_000)void f.text().then(setText);}}/>
  {error&&<p className="dk-inline-notice" role="alert">{error}</p>}
 </Sheet>;
}

/** V7: bring in the API keys Girru already keeps. Copies them; the old place keeps working (D8). */
export function ImportSheet({client,first,onClose,onDone}:{client:SessionClient;first?:boolean;onClose:()=>void;onDone:()=>void}){
 const [found,setFound]=useState<{source:string;name:string;kind:string;agents:string[];already:boolean}[]|null>(null);
 const [pick,setPick]=useState<string[]>([]),[keep,setKeep]=useState(true),[error,setError]=useState(''),[result,setResult]=useState('');
 useEffect(()=>{void req(client,'GET','/api/vault/import').then(r=>{if(r.status!==200){setError(errOf(r));setFound([]);return;}const f=r.body.found as NonNullable<typeof found>;if(first&&!f.some(x=>!x.already)){onClose();return;}setFound(f);setPick(f.filter(x=>!x.already).map(x=>x.source));});},[client]);
 const go=async()=>{const r=await req(client,'POST','/api/vault/import',{sources:pick,keepAgents:keep});if(r.status!==200){setError(errOf(r));return;}setResult(tr('vault.broughtIn',{count:Number(r.body.brought??0)}));};
 return <Sheet title={tr('vault.bringTitle')} onClose={onClose} actions={result?<button type="button" className="primary" onClick={onDone}>{tr('vault.done')}</button>:<><button type="button" onClick={onClose}>{first?tr('vault.later'):tr('vault.cancel')}</button><button type="button" className="primary" disabled={!pick.length} onClick={()=>void go()}>{tr('vault.bring')}</button></>}>
  {result?<p role="status">{result}</p>:found===null?<p role="status">{tr('vault.looking')}</p>:!found.length?<p>{tr('vault.noneFound')}</p>:<>
   <p>{tr('vault.bringWords')}</p>
   {found.map(f=><label key={f.source} className="dk-check"><input type="checkbox" disabled={f.already} checked={pick.includes(f.source)} onChange={e=>setPick(e.target.checked?[...pick,f.source]:pick.filter(x=>x!==f.source))}/> {f.name} {f.already?<small className="fine-print">{tr('vault.already')}</small>:f.agents.length?<small className="fine-print">{tr('vault.usedBy',{count:f.agents.length})}</small>:null}</label>)}
   <label className="dk-check"><input type="checkbox" checked={keep} onChange={e=>setKeep(e.target.checked)}/> {tr('vault.keepUsers')}</label>
  </>}
  {error&&<p className="dk-inline-notice" role="alert">{error}</p>}
 </Sheet>;
}

