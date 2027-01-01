import {createContext,useCallback,useContext,useEffect,useState,type ReactNode} from 'react';
import type {SessionClient} from './session';
import {UiIcon} from './ui-icons';
import {createPortal} from 'react-dom';
import {Sheet} from './desktop-ui';
import {initial} from './memory-desktop';
import {tr} from './i18n';

/**
 * TEAM-ACCESS-01, board ST2u (approved 2026-12-14): the owner's company as its own workspace on a member's computer.
 * Screen 3: the Girru password the first time it opens. Screen 8: removed. Screen 10: the footer when the owner's
 * server does not answer. Screens 5–6: the workspaces in the name menu, switching (asks first when work is running).
 */
export interface CompanyView{company:boolean;ownerName?:string|null;state?:'needs_password'|'on'|'removed';lastAt?:number|null;problem?:string|null;projects?:number;levels?:Record<string,'read'|'write'>}

async function call(client:SessionClient,path:string,body?:unknown){
 const r=await client.request(body===undefined?{method:'GET',path}:{method:'POST',path,body});
 if(r.status!==200)throw Error((r.body as {code?:string})?.code??'team_operation_refused');
 return r.body as any;
}
export const companyName=(name:string|null|undefined)=>name?tr('team-company.ownersCompany',{name}):tr('team-company.theCompany');
const letter=(name:string|null|undefined)=>initial(name||'');
export function CompanyTile({name,size=22}:{name:string|null|undefined;size?:number}){
 return <span className="team-company-tile" style={{width:size,height:size,fontSize:Math.round(size*0.45)}} aria-hidden="true">{letter(name)}</span>;
}

/** The company of this workspace (null = an ordinary workspace), read every half minute. */
export function useCompany(client:SessionClient,on:boolean):[CompanyView|null,()=>void]{
 const [view,setView]=useState<CompanyView|null>(null);
 const load=useCallback(()=>{if(!on){setView(null);return;}void call(client,'/api/team/company').then((v:CompanyView)=>setView(v.company?v:null)).catch(()=>{});},[client,on]);
 useEffect(()=>{load();if(!on)return;const t=setInterval(load,30000);return()=>clearInterval(t);},[load,on]);
 return [view,load];
}

/** Screen 3 and screen 8: what stands before the workspace in a company workspace. Null = open the workspace. */
export function CompanyGate({client,company,onChanged}:{client:SessionClient;company:CompanyView;onChanged:()=>void}):ReactNode{
 const [password,setPassword]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null);
 const name=company.ownerName;
 if(company.state==='removed')return <div className="team-company-page"><CompanyTile name={name} size={56}/>
  <h2>{tr('team-company.noLongerIn',{company:companyName(name)})}</h2><p className="fine-print">{tr('team-company.removedText')}</p>
  <button type="button" className="primary" onClick={()=>void backToMine()}>{tr('team-company.backToMyWork')}</button></div>;
 if(company.state!=='needs_password')return null;
 const start=async()=>{setBusy(true);setError(null);try{await call(client,'/api/team/company/start',{password});setPassword('');onChanged();}
  catch(e){const c=e instanceof Error?e.message:'';setError(c==='account_password_wrong'?tr('team-company.passwordWrong'):tr('team-company.couldNotConnect'));}finally{setBusy(false);}};
 return <div className="team-company-page">
  <Sheet title={tr('team-company.connectTo',{company:companyName(name)})} onClose={()=>void backToMine()}
   actions={<button type="button" className="primary" disabled={!password||busy} onClick={()=>void start()}>{tr('team-company.connect')}</button>}>
   <div className="team-company-head"><CompanyTile name={name} size={36}/><span>{companyName(name)}</span></div>
   <label className="team-field"><span>{tr('team-company.yourPassword')}</span>
    <input type="password" autoFocus autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&password&&!busy)void start();}}/></label>
   {error&&<p className="fine-print team-error" role="alert">{error}</p>}
  </Sheet></div>;
}
async function backToMine(){
 const list=await window.dproApp?.workspaces?.().catch(()=>[])??[];
 const mine=list.find(w=>w.kind==='own');
 if(mine)await window.dproApp?.switchWorkspace?.(mine.id);
}

/** Screens 4 and 10: the footer says which company this is, and when its server does not answer. */
export function CompanyFooterStatus({company}:{company:CompanyView}){
 const away=!!company.problem;
 return <span className={`status-item team-company-status${away?' team-company-away':''}`} role="status">
  {away?<UiIcon name="alert" size={13}/>:<CompanyTile name={company.ownerName} size={16}/>}
  {away?tr('team-company.cantReach',{company:companyName(company.ownerName)}):tr('team-company.upToDate',{company:companyName(company.ownerName)})}</span>;
}

type Workspace={id:string;kind:'own'|'company';name:string|null;open:boolean};
/** Screens 5–6: the workspaces at the top of the name menu (desktop app only). */
export function WorkspaceMenu({client,onPicked}:{client:SessionClient;onPicked:()=>void}){
 const [list,setList]=useState<Workspace[]>([]),[asking,setAsking]=useState<{to:Workspace;running:number}|null>(null),[switching,setSwitching]=useState<Workspace|null>(null);
 useEffect(()=>{let live=true;void window.dproApp?.workspaces?.().then(l=>{if(live)setList(l??[]);}).catch(()=>{});return()=>{live=false;};},[]);
 if(list.length<2&&!switching)return null;
 const label=(w:Workspace)=>w.kind==='own'?tr('team-company.myWork'):companyName(w.name);
 const go=async(w:Workspace)=>{setAsking(null);setSwitching(w);onPicked();const ok=await window.dproApp?.switchWorkspace?.(w.id).catch(()=>false);if(!ok)setSwitching(null);};
 const pick=async(w:Workspace)=>{
  if(w.open){onPicked();return;}
  let running=0;try{const r=await client.request({method:'GET',path:'/api/runs?place=running&limit=50'});running=(r.body as {counts?:{running?:number}})?.counts?.running??0;}catch{/* unknown: switch */}
  if(running>0)setAsking({to:w,running});else void go(w);
 };
 return <>
  <p className="section-label dk-label">{tr('team-company.workspaces')}</p>
  {list.map((w,i)=><button key={w.id} type="button" className="team-workspace-item" aria-current={w.open?'true':undefined} onClick={()=>void pick(w)}>
   {w.kind==='own'?<UiIcon name="person" size={15}/>:<CompanyTile name={w.name}/>}<span>{label(w)}</span>
   {w.open&&<UiIcon name="check" size={13}/>}{i<9&&<kbd>{navigator.platform.toLowerCase().includes('mac')?`⌃⌘${i+1}`:`Ctrl+Alt+${i+1}`}</kbd>}</button>)}
  <hr/>
  {asking&&createPortal(<Sheet title={tr('team-company.workIsRunning',{count:asking.running})} onClose={()=>setAsking(null)}
   actions={<><button type="button" onClick={()=>setAsking(null)}>{tr('team-company.stay')}</button><button type="button" className="primary" onClick={()=>void go(asking.to)}>{tr('team-company.switchAndStop')}</button></>}>
   <p>{tr('team-company.workIsRunningText',{place:label(list.find(w=>w.open)??asking.to)})}</p></Sheet>,document.body)}
  {switching&&createPortal(<div className="team-switching" role="status"><CompanyTile name={switching.kind==='own'?null:switching.name} size={64}/><b>{tr('team-company.opening',{place:label(switching)})}</b><span className="team-switching-bar" aria-hidden="true"><span/></span></div>,document.body)}
 </>;
}

/** Screen 9: a project shared with Read only: the writing box gives way to one quiet line. */
export function ReadOnlyLine({company}:{company:CompanyView}){
 return <div className="team-read-only" role="note"><UiIcon name="eye" size={15}/>{tr('team-company.readOnly',{name:company.ownerName||tr('team-company.theOwner')})}</div>;
}

/** The company of this workspace for pages deep inside it (the chat's writing box). */
export const CompanyContext=createContext<CompanyView|null>(null);
export const useCompanyHere=()=>useContext(CompanyContext);
