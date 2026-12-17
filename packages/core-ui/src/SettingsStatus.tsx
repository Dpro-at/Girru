import {useCallback,useEffect,useState} from 'react';
import type {KeyboardEvent as ReactKeyboardEvent} from 'react';
import {ContextMenu,IconButton,useMenu} from './desktop-ui';
import {UiIcon} from './ui-icons';
import type {UiIconName} from './ui-icons';
import {tr, dateLocale } from './i18n';
import type {SessionClient} from './session';

/** Settings › Security › Status (QSL-01 Q11, boards S1–S7). Read only: each fix lives in its own place. */
export type SecurityState='protected'|'needs_you'|'off'|'weaker'|'not_yet'|'failed';
export interface SecurityRow{id:string;state:SecurityState;words:string;open?:string;details?:Array<[string,string]>}
export interface SecurityStatus{summary:'protected'|'needs_you'|'failed';checkedAt:string|null;items:SecurityRow[]}

const ROW:Record<string,{icon:UiIconName;name:string;about:string}>={
 check:{icon:'alert',name:'security-status.rowCheck',about:'security-status.aboutCheck'},
 keys:{icon:'key',name:'security-status.rowKeys',about:'security-status.aboutKeys'},
 data:{icon:'database',name:'security-status.rowData',about:'security-status.aboutData'},
 backups:{icon:'download',name:'security-status.rowBackups',about:'security-status.aboutBackups'},
 computers:{icon:'laptop',name:'security-status.rowComputers',about:'security-status.aboutComputers'},
 phones:{icon:'phone',name:'security-status.rowPhones',about:'security-status.aboutPhones'},
 store:{icon:'store',name:'security-status.rowStore',about:'security-status.aboutStore'},
 vault:{icon:'lock',name:'security-status.rowVault',about:'security-status.aboutVault'},
 memory:{icon:'brain',name:'security-status.rowMemory',about:'security-status.aboutMemory'},
};
const STATE:Record<SecurityState,{word:string;icon:UiIconName}>={
 protected:{word:'security-status.stateProtected',icon:'check'},needs_you:{word:'security-status.stateNeedsYou',icon:'alert'},
 off:{word:'security-status.stateOff',icon:'minus'},weaker:{word:'security-status.stateWeaker',icon:'info'},
 not_yet:{word:'security-status.stateNotYet',icon:'minus'},failed:{word:'security-status.stateFailed',icon:'alert'},
};
/** Settings places a row opens (the place's own settings). */
const PLACE_NAME:Record<string,string>={keys:'app.savedKeys',backups:'app.backups',computers:'app.computers',phone:'app.phone',vault:'footer.vault',memory:'app.memory'};

export async function readSecurityStatus(client:SessionClient,opts:{details?:boolean;check?:boolean}={}):Promise<SecurityStatus|null>{
 const q=opts.details?'?details=1':'';
 try{const r=await client.request((opts.check?{method:'POST',path:'/api/security/status/check'+q}:{method:'GET',path:'/api/security/status'+q}) as never);return r.status===200?r.body as unknown as SecurityStatus:null;}catch{return null;}
}
/** True when the Status place should carry its dot: something needs the owner or a check failed. */
export const statusNeedsOwner=(s:SecurityStatus|null)=>!!s&&s.summary!=='protected';

const when=(iso:string|null)=>{if(!iso)return '';const d=new Date(iso);const today=new Date().toDateString()===d.toDateString();return today?d.toLocaleTimeString(dateLocale(),{hour:'2-digit',minute:'2-digit'}):d.toLocaleString(dateLocale(),{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});};
const detailText=(row:SecurityRow)=>[tr(ROW[row.id]?.name??row.id)+': '+tr(STATE[row.state].word)+' — '+row.words,...(row.details??[]).map(([a,b])=>`  ${a}: ${b}`)].join('\n');

export function SettingsStatus({client,onOpenPlace,onChanged}:{client:SessionClient;onOpenPlace?:(place:string)=>void;onChanged?:(s:SecurityStatus)=>void}){
 const [status,setStatus]=useState<SecurityStatus|null>(null);
 const [error,setError]=useState(false);
 const [checking,setChecking]=useState(false);
 const [sel,setSel]=useState<string|null>(null);
 const [experts,setExperts]=useState(false);
 const [notice,setNotice]=useState('');
 const {menu,at:openMenu,close:closeMenu}=useMenu();
 const take=useCallback((s:SecurityStatus|null)=>{if(!s){setError(true);return;}setError(false);setStatus(s);onChanged?.(s);setSel(v=>v&&s.items.some(i=>i.id===v)?v:(s.items.find(i=>i.state==='failed'||i.state==='needs_you')??s.items[0])?.id??null);},[onChanged]);
 const load=useCallback(async()=>take(await readSecurityStatus(client,{details:true})),[client,take]);
 useEffect(()=>{void load();},[load]);
 const check=async()=>{setChecking(true);const started=Date.now();const s=await readSecurityStatus(client,{details:true,check:true});await new Promise(r=>setTimeout(r,Math.max(0,600-(Date.now()-started))));setChecking(false);take(s);};
 const copy=async(text:string)=>{try{await navigator.clipboard.writeText(text);setNotice(tr('security-status.copied'));setTimeout(()=>setNotice(''),2500);}catch{/* clipboard refused */}};
 const report=()=>status?[tr('security-status.pageLabel')+' — '+when(status.checkedAt),...status.items.map(detailText)].join('\n'):'';
 const toggleExperts=()=>setExperts(v=>!v);
 const row=status?.items.find(i=>i.id===sel)??null;
 const open=(r:SecurityRow)=>{if(r.open)onOpenPlace?.(r.open);};
 const keys=(e:ReactKeyboardEvent)=>{
  if(!status)return;const i=status.items.findIndex(x=>x.id===sel);
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();const n=status.items[Math.min(status.items.length-1,Math.max(0,i+(e.key==='ArrowDown'?1:-1)))];if(n)setSel(n.id);}
  else if(e.key==='Enter'&&row)open(row);
  else if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='c'&&row&&!window.getSelection()?.toString()){e.preventDefault();void copy(detailText(row));}
  else if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='r'){e.preventDefault();void check();}
 };
 if(error&&!status)return <p className="dk-inline-notice" role="alert">{tr('security-status.couldNotRead')} <button type="button" className="link-button" onClick={()=>void load()}>{tr('security-status.checkAgain')}</button></p>;
 if(!status)return null;
 const needs=status.items.filter(i=>i.state==='needs_you').length,weaker=status.items.filter(i=>i.state==='weaker'||i.state==='not_yet').length;
 const at=when(status.checkedAt);
 const head=checking?{icon:'refresh' as const,tone:'busy',title:tr('security-status.headChecking'),sub:tr('security-status.subChecking')}
  :status.summary==='failed'?{icon:'alert' as const,tone:'failed',title:tr('security-status.headFailed'),sub:tr('security-status.subChecked',{when:at})}
  :status.summary==='needs_you'?{icon:'alert' as const,tone:'needs',title:tr('security-status.headNeedsYou',{count:needs}),sub:tr('security-status.subNeedsYou',{when:at})}
  :{icon:'shield' as const,tone:'ok',title:tr('security-status.headProtected'),sub:weaker?tr('security-status.subWeaker',{count:weaker,when:at}):tr('security-status.subChecked',{when:at})};
 return <section className="sec-status" aria-label={tr('security-status.pageLabel')} onKeyDown={keys}>
  <header className="sec-status-head" data-tone={head.tone}>
   <UiIcon name={head.icon} size={24}/>
   <div><h3>{head.title}</h3><p>{head.sub}</p></div>
   <IconButton icon="refresh" label={`${tr('security-status.checkNow')} (⌘R)`} disabled={checking} onClick={()=>void check()}/>
   <IconButton icon="more" label={tr('security-status.more')} onClick={e=>openMenu(e,[{label:tr('security-status.copyReport'),icon:'copy',run:()=>void copy(report())}])}/>
  </header>
  {notice&&<p className="dk-inline-notice" role="status">{notice}</p>}
  <div className="dk-split sec-status-split">
   <div className="dk-list" role="listbox" aria-label={tr('security-status.pageLabel')} aria-busy={checking}>
    {status.items.map(i=>{const r=ROW[i.id];const s=STATE[i.state];return <div key={i.id} className="dk-row sec-row" role="option" tabIndex={sel===i.id?0:-1} aria-selected={sel===i.id}
     onClick={()=>setSel(i.id)} onDoubleClick={()=>open(i)}
     onContextMenu={e=>{setSel(i.id);openMenu(e,[...(i.open?[{label:tr('security-status.open',{place:tr(PLACE_NAME[i.open]??i.open)}),icon:'open' as const,run:()=>open(i)}]:[]),{label:tr('security-status.copyDetails'),icon:'copy',shortcut:'⌘C',run:()=>void copy(detailText(i))},{label:tr('security-status.checkNow'),icon:'refresh',shortcut:'⌘R',run:()=>void check()}]);}}>
     <span className="dk-row-icon"><UiIcon name={r?.icon??'shield'} size={16}/></span>
     <span className="dk-row-text"><span className="dk-row-main">{tr(r?.name??i.id)}</span><span className="dk-row-sub">{i.words}</span></span>
     <span className="sec-state" data-state={i.state}><UiIcon name={s.icon} size={13}/>{tr(s.word)}</span>
    </div>;})}
   </div>
   <aside className="dk-split-detail">
    {row&&<div className="dk-insp sec-insp">
     <div className="dk-insp-head"><UiIcon name={ROW[row.id]?.icon??'shield'} size={18}/><h3>{tr(ROW[row.id]?.name??row.id)}</h3></div>
     <span className="sec-state" data-state={row.state}><UiIcon name={STATE[row.state].icon} size={13}/>{tr(STATE[row.state].word)}</span>
     <p>{row.id==='keys'&&row.state!=='protected'?tr('security-status.aboutKeysFile'):tr(ROW[row.id]?.about??'')}</p>
     <p className="sec-insp-words">{row.words}</p>
     {(row.state==='needs_you'||row.state==='failed')&&<div className="sec-insp-actions">
      {row.id==='check'?<><button type="button" className="primary" disabled={checking} onClick={()=>void check()}>{tr('security-status.checkAgain')}</button><button type="button" onClick={()=>onOpenPlace?.('backups')}>{tr('security-status.openShort',{place:tr('app.backups')})}</button></>
      :row.open&&<button type="button" className="primary" onClick={()=>open(row)}>{tr('security-status.openShort',{place:tr(PLACE_NAME[row.open]??row.open)})}</button>}
     </div>}
     {row.details&&<div className="sec-experts">
      <button type="button" className="link-button sec-disclose" aria-expanded={experts} onClick={toggleExperts}><UiIcon name={experts?'chevron-down':'chevron'} size={12}/>{tr('security-status.experts')}</button>
      {experts&&<><dl className="dk-facts">{row.details.map(([a,b])=><div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}</dl>
       <button type="button" onClick={()=>void copy(detailText(row))}>{tr('security-status.copyDetails')}</button></>}
     </div>}
     {row.open&&row.state!=='needs_you'&&<button type="button" onClick={()=>open(row)}>{tr('security-status.openShort',{place:tr(PLACE_NAME[row.open]??row.open)})}</button>}
    </div>}
   </aside>
  </div>
  {menu&&<ContextMenu menu={menu} onClose={closeMenu}/>}
 </section>;
}

/** The footer's Settings dot (board S2): something needs the owner or a check failed. Looks again every 10 minutes and on focus. */
export function useSecurityAlert(client:SessionClient,owner:boolean){
 const [alert,setAlert]=useState(false);
 useEffect(()=>{
  if(!owner){setAlert(false);return;}
  let stopped=false;
  const look=()=>{void readSecurityStatus(client).then(s=>{if(!stopped&&s)setAlert(statusNeedsOwner(s));});};
  look();const t=window.setInterval(look,600_000);window.addEventListener('focus',look);
  return()=>{stopped=true;window.clearInterval(t);window.removeEventListener('focus',look);};
 },[client,owner]);
 return alert;
}
