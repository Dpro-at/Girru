import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import type {AgentsController,PublicAgent} from './agents';
import type {PartDone} from './agent-card';
import type {SessionClient} from './session';
import {Avatar,ContextMenu,IconButton,Sheet,useMenu} from './desktop-ui';
import type {MenuItem} from './desktop-ui';
import {UiIcon} from './ui-icons';
import type {UiIconName} from './ui-icons';
import {TEMPLATES_PATH} from './specialty-contract.js';
import { tr, dateLocale } from './i18n';

type GrantsView={version:number;grants:{tool:string}[];available?:{name:string;description:string;requiresApproval:boolean;allowedByServer:boolean;execClass:boolean}[]};
type Work={id:string;kind:'helper'|'quick';agentId:string|null;status:'running'|'waiting'|'finished'|'failed';summary:string|null;sessionId:string|null;createdAt:string|null};
const QUICK=['quick_helper','quick_helper_result'],TEAM=['team_list','team_delegate','team_results'];
/** A tool name in plain words ("memory_search" → "Memory search"). */
export const toolWords=(name:string)=>{const t=name.replace(/^mcp(?::[^:]+:|__[a-z0-9-]+__)/,'').replace(/[_:.-]+/g,' ').trim();return t?t[0].toUpperCase()+t.slice(1):name;};
const when=(iso:string|null)=>{if(!iso)return '';const d=new Date(iso);if(Number.isNaN(d.getTime()))return '';const today=new Date().toDateString()===d.toDateString();return today?d.toLocaleTimeString(dateLocale(),{hour:'2-digit',minute:'2-digit'}):d.toLocaleDateString(dateLocale(),{month:'short',day:'numeric'});};
const STATE:Record<Work['status'],{word:string;icon:UiIconName;tone:string}>={running:{get word(){return tr('agent-sub-agents.working');},icon:'play',tone:'sa-run'},waiting:{get word(){return tr('agent-sub-agents.waitsForYou');},icon:'alert',tone:'sa-wait'},finished:{get word(){return tr('agent-sub-agents.finished');},icon:'check',tone:'sa-done'},failed:{get word(){return tr('agent-sub-agents.didNotFinish');},icon:'close',tone:'sa-fail'}};

async function readGrants(client:Pick<SessionClient,'request'>,id:string):Promise<GrantsView|null>{
 try{const r=await client.request({method:'GET',path:`/api/agents/${id}/tool-grants`} as never);return r.status===200?r.body as GrantsView:null;}catch{return null;}
}
async function writeGrants(client:Pick<SessionClient,'request'>,id:string,g:GrantsView,next:string[],extra:{parentAgentId?:null}={}):Promise<boolean>{
 try{const r=await client.request({method:'PUT',path:`/api/agents/${id}/tool-grants`,body:{grants:[...new Set(next)],expectedVersion:g.version,keepScopes:true,...extra}} as never);return r.status===200;}catch{return false;}
}

/**
 * SA1: an agent's sub-agents — helpers that work only for it and never get
 * more than it may do — the quick helper switch, and the work it gave them.
 */
export function AgentSubAgents({client,agentId,agents,onDone,onOpenAgent}:{client:SessionClient;agentId:string;agents:AgentsController;onDone:PartDone;onOpenAgent?:(id:string)=>void}){
 const n=useSyncExternalStore(agents.subscribe,agents.getSnapshot,agents.getSnapshot);
 const me=n.agents.find(a=>a.id===agentId);
 const subs=n.agents.filter(a=>a.subAgentOf===agentId),people=n.agents.filter(a=>a.manager===agentId&&a.placed!=='sub');
 const [grants,setGrants]=useState<GrantsView|null|undefined>(),[work,setWork]=useState<Work[]|null|undefined>(),[picked,setPicked]=useState<string|null>(null),[adding,setAdding]=useState(false),[removing,setRemoving]=useState<PublicAgent|null>(null),[busy,setBusy]=useState(false);
 const menu=useMenu();
 const loadGrants=()=>readGrants(client,agentId).then(setGrants);
 const loadWork=async()=>{try{const r=await client.request({method:'GET',path:`/api/agents/${agentId}/sub-agent-work`} as never);setWork(r.status===200?(r.body as {work:Work[]}).work:null);}catch{setWork(null);}};
 useEffect(()=>{setGrants(undefined);setWork(undefined);void loadGrants();void loadWork();if(!n.agents.length)void agents.list();},[agentId]);
 // Running work is read again every few seconds while the part is open.
 useEffect(()=>{if(!work?.some(w=>w.status==='running'))return;const t=setInterval(()=>void loadWork(),5000);return()=>clearInterval(t);},[work]);
 if(me?.placed==='sub')return <section className="ag-part sa-part" aria-label={tr('agent-sub-agents.subAgents')}><h3>{tr('agent-sub-agents.subAgents')}</h3><p className="ag-muted">{me.name??tr('agent-sub-agents.thisAgent')} {tr('agent-sub-agents.isItselfASubAgent')} {n.agents.find(a=>a.id===me.subAgentOf)?.name??tr('agent-sub-agents.anotherAgent')}{tr('agent-sub-agents.aSubAgentCannotHave')}</p></section>;
 const granted=new Set(grants?.grants.map(g=>g.tool)??[]);
 const has=(list:string[])=>list.every(t=>granted.has(t));
 const serverOff=(t:string)=>grants?.available?.find(x=>x.name===t)?.allowedByServer===false;
 async function switchTools(list:string[],on:boolean,word:string){
  if(!grants||busy)return;setBusy(true);
  const before=[...granted],next=on?[...before,...list]:before.filter(t=>!list.includes(t));
  const ok=await writeGrants(client,agentId,grants,next);setBusy(false);
  if(!ok){onDone(tr('agent-sub-agents.nothingWasChangedReadAgain'));void loadGrants();return;}
  const fresh=await readGrants(client,agentId);setGrants(fresh);
  onDone(on?tr('agent-sub-agents.switchedOn',{word}):tr('agent-sub-agents.switchedOff',{word}),async()=>{const g=await readGrants(client,agentId);if(g&&await writeGrants(client,agentId,g,before))setGrants(await readGrants(client,agentId));});
 }
 async function makeFull(a:PublicAgent){
  const g=await readGrants(client,a.id);
  if(!g||!await writeGrants(client,a.id,g,g.grants.map(x=>x.tool),{parentAgentId:null})){onDone(tr('agent-sub-agents.stillASubAgentTryAgain',{name:a.name??tr('agent-sub-agents.it')}));return;}
  await agents.list();onDone(tr('agent-sub-agents.nowANormalTeamMember',{name:a.name??tr('agent-sub-agents.it')}));
 }
 async function stop(w:Work){
  try{const r=await client.request({method:'POST',path:`/api/agents/${agentId}/sub-agent-work/${w.id}/stop`} as never);onDone(r.status===200?tr('agent-sub-agents.theQuickHelperStops'):tr('agent-sub-agents.itHadAlreadyFinished'));}catch{onDone(tr('agent-sub-agents.nothingWasSent'));}
  void loadWork();
 }
 const items=(a:PublicAgent):MenuItem[]=>[...(onOpenAgent?[{label:tr('agent-sub-agents.open'),icon:'contact' as UiIconName,run:()=>onOpenAgent(a.id)}]:[]),{label:tr('agent-sub-agents.makeAFullAgent'),icon:'user-plus',run:()=>void makeFull(a)},'sep',{label:tr('agent-sub-agents.removeSubAgent'),icon:'trash',danger:true,run:()=>setRemoving(a)}];
 const selected=work?.find(w=>w.id===picked);
 const teamOff=(subs.length>0||people.length>0)&&grants&&!has(TEAM);
 return <section className="ag-part sa-part" aria-label={tr('agent-sub-agents.subAgents')}>
  <div className="ag-head-row"><h3>{tr('agent-sub-agents.subAgents')}</h3><button type="button" className="primary ag-main-button" disabled={!me} onClick={()=>setAdding(true)}><UiIcon name="plus" size={14}/>{tr('agent-sub-agents.addSubAgent')}</button></div>
  <h4>{tr('agent-sub-agents.itsHelpers')}</h4>
  {subs.length?<div className="sa-helpers">{subs.map(a=><div key={a.id} className="sa-helper" onContextMenu={e=>{e.preventDefault();menu.at(e,items(a));}}>
    <Avatar agentId={a.id} name={a.name??'?'} size={32}/><span className="sa-helper-text"><b><bdi>{a.name??tr('agent-sub-agents.helper')}</bdi></b><small>{[a.description?.split('\n')[0]?.slice(0,80),a.provider==='ollama'?tr('agent-sub-agents.onThisComputer'):a.model].filter(Boolean).join(' · ')}</small></span>
    <span className="sa-state">{work?.some(w=>w.agentId===a.id&&w.status==='running')?tr('agent-sub-agents.working'):tr('agent-sub-agents.ready')}</span>
    <IconButton icon="more" label={tr('agent-sub-agents.moreFor', { value: String(a.name??tr('agent-sub-agents.thisHelper')) })} onClick={e=>menu.at(e,items(a))}/>
   </div>)}</div>:<p className="ag-muted">{tr('agent-sub-agents.noHelpersYetAHelper')} {me?.name??tr('agent-sub-agents.thisAgent2')}{tr('agent-sub-agents.andNeverGetsMoreThan')}</p>}
  {teamOff&&<p className="sa-note"><UiIcon name="info" size={14}/><span>{me?.name??tr('agent-sub-agents.thisAgent')} {tr('agent-sub-agents.cannotGiveWorkYet')}{serverOff('team_delegate')?tr('agent-sub-agents.thisComputerDoesNotLet'):''}</span>{!serverOff('team_delegate')&&<button type="button" disabled={busy} onClick={()=>void switchTools(TEAM,true,tr('agent-sub-agents.givingWork'))}>{tr('agent-sub-agents.letItGiveWork')}</button>}</p>}
  <label className="sa-quick"><span className="sa-quick-icon"><UiIcon name="pulse" size={15}/></span><span className="sa-helper-text"><b>{tr('agent-sub-agents.quickHelper')}</b><small>{tr('agent-sub-agents.forLightWorkLookUp')}</small></span>
   <input type="checkbox" role="switch" aria-label={tr('agent-sub-agents.allowAQuickHelper')} checked={!!grants&&has(QUICK)} disabled={!grants||busy} onChange={e=>void switchTools(QUICK,e.target.checked,tr('agent-sub-agents.quickHelper'))}/></label>
  {grants===null&&<p className="ag-muted" role="status">{tr('agent-sub-agents.whatItMayUseCould')} <button type="button" className="link-button" onClick={()=>void loadGrants()}>{tr('agent-sub-agents.tryAgain')}</button></p>}
  <h4>{tr('agent-sub-agents.workGivenToSubAgents')}</h4>
  {work===undefined?<p className="ag-muted" role="status">{tr('agent-sub-agents.readingTheWork')}</p>:work===null?<p className="ag-muted" role="status">{tr('agent-sub-agents.theWorkCouldNotBe')} <button type="button" className="link-button" onClick={()=>void loadWork()}>{tr('agent-sub-agents.tryAgain')}</button></p>:!work.length?<p className="ag-muted">{tr('agent-sub-agents.nothingYetWhen')} {me?.name??tr('agent-sub-agents.itLower')} {tr('agent-sub-agents.givesAHelperWorkIt')}</p>:
   <div className="sa-work" role="listbox" aria-label={tr('agent-sub-agents.workGivenToSubAgents')}>{work.map(w=>{const st=STATE[w.status],who=w.kind==='quick'?tr('agent-sub-agents.quickHelper'):n.agents.find(a=>a.id===w.agentId)?.name??tr('agent-sub-agents.aHelper');
    return <button type="button" role="option" key={w.id} aria-selected={picked===w.id} className="sa-work-row" onClick={()=>setPicked(picked===w.id?null:w.id)}>
     <span className={`sa-dot ${st.tone}`}><UiIcon name={st.icon} size={12}/></span>
     <span className="sa-helper-text"><span>{w.summary??(w.status==='waiting'?tr('agent-sub-agents.waitsForYouToAllow'):w.status==='running'?tr('agent-sub-agents.workingOnIt'):tr('agent-sub-agents.noAnswerText'))}</span><small>{who}{w.createdAt?` · ${when(w.createdAt)}`:''}</small></span>
     <span className="sa-state">{st.word}</span></button>;})}</div>}
  {selected&&<div className="sa-detail" aria-label={tr('agent-sub-agents.selectedWork')}>
   <p><b>{STATE[selected.status].word}</b> · {selected.kind==='quick'?tr('agent-sub-agents.quickHelperOnThisComputer'):n.agents.find(a=>a.id===selected.agentId)?.name??tr('agent-sub-agents.aHelper')}</p>
   {selected.summary&&<p dir="auto">{selected.summary}</p>}
   <p className="ag-muted">{selected.kind==='quick'?tr('agent-sub-agents.readOnlyStopsAfter5'):tr('agent-sub-agents.stopsAfter4MinutesOr')} {tr('agent-sub-agents.aFinishedAnswerIsThe')}</p>
   {selected.kind==='quick'&&selected.status==='running'&&<button type="button" onClick={()=>void stop(selected)}><UiIcon name="stop" size={12}/>{tr('agent-sub-agents.stop')}</button>}
  </div>}
  {adding&&me&&<AddSubAgentSheet client={client} agents={agents} parent={me} onClose={()=>setAdding(false)} onAdded={(id,text)=>{setAdding(false);onDone(text,async()=>{await agents.remove(id);});}}/>}
  {removing&&<Sheet title={tr('agent-sub-agents.remove', { value: String(removing.name??'this helper') })} onClose={()=>setRemoving(null)} actions={<><button type="button" onClick={()=>setRemoving(null)}>{tr('agent-sub-agents.cancel')}</button><button type="button" className="primary ag-danger" onClick={()=>{const a=removing;setRemoving(null);void agents.remove(a.id).then(r=>onDone(r.notice));}}>{tr('agent-sub-agents.remove2')}</button></>}><p>{tr('agent-sub-agents.itLeavesForGoodThis')}</p></Sheet>}
  <ContextMenu menu={menu.menu} onClose={menu.close}/>
 </section>;
}

/**
 * SA1 sheet: a helper for one agent. Filled for you — the name from its job,
 * "Copy of it", the tools that do not need approval. Only the agent's own
 * tools are offered; the server checks it again.
 */
export function AddSubAgentSheet({client,agents,parent,onClose,onAdded}:{client:SessionClient;agents:AgentsController;parent:PublicAgent;onClose:()=>void;onAdded:(id:string,notice:string)=>void}){
 const [name,setName]=useState(''),[startsAs,setStartsAs]=useState<'copy'|'specialty'|'empty'>('copy'),[specialty,setSpecialty]=useState(''),[description,setDescription]=useState(''),[tools,setTools]=useState<string[]>([]),[offer,setOffer]=useState<GrantsView['available']|null>(),[specialties,setSpecialties]=useState<{id:string;name:string}[]>([]),[busy,setBusy]=useState(false),[problem,setProblem]=useState('');
 const first=useRef(true);
 useEffect(()=>{void readGrants(client,parent.id).then(g=>{if(!g){setOffer(null);return;}const mine=new Set(g.grants.map(x=>x.tool));const list=(g.available??[]).filter(t=>mine.has(t.name));
   setOffer(list);if(first.current){first.current=false;setTools(list.filter(t=>!t.requiresApproval&&!t.execClass&&![...QUICK,...TEAM].includes(t.name)).map(t=>t.name));}});
  void client.request({method:'GET',path:TEMPLATES_PATH} as never).then(r=>{if(r.status===200)setSpecialties(((r.body as {templates?:{id:string;name:string}[]}).templates??[]).slice(0,500));}).catch(()=>{});},[client,parent.id]);
 const ready=!busy&&offer!==undefined&&(startsAs!=='specialty'||!!specialty);
 async function add(){
  if(!ready)return;setBusy(true);setProblem('');
  const r=await agents.addSubAgent(parent.id,{startsAs,tools,...(name.trim()?{name:name.trim()}:{}),...(startsAs==='specialty'?{specialtyId:specialty}:{}),...(startsAs==='empty'&&description.trim()?{description:description.trim()}:{})});
  setBusy(false);if(r.ok&&r.id)onAdded(r.id,r.notice);else setProblem(r.notice);
 }
 const starts:{key:'copy'|'specialty'|'empty';title:string;text:string;icon:UiIconName}[]=[{key:'copy',title:tr('agent-sub-agents.copyOfIt'),text:tr('agent-sub-agents.sameJobAndPersonality'),icon:'copy'},{key:'specialty',title:tr('agent-sub-agents.aSpecialty'),text:tr('agent-sub-agents.oneFromLibrary'),icon:'layers'},{key:'empty',title:tr('agent-sub-agents.empty'),text:tr('agent-sub-agents.writeItsJobYourself'),icon:'file'}];
 return <Sheet title={tr('agent-sub-agents.aHelperFor', { value: String(parent.name??'this agent') })} onClose={onClose} actions={<><button type="button" onClick={onClose}>{tr('agent-sub-agents.cancel')}</button><button type="button" className="primary" disabled={!ready} onClick={()=>void add()}>{busy?tr('agent-sub-agents.adding'):tr('agent-sub-agents.addSubAgent')}</button></>}>
  <div className="sa-sheet">
   <label className="ag-field">{tr('agent-sub-agents.name')}<input value={name} maxLength={60} placeholder={tr('agent-sub-agents.girruPicksANewName')} onChange={e=>setName(e.target.value)}/></label>
   <span className="ag-field">{tr('agent-sub-agents.startsAs')}</span>
   <div className="sa-starts" role="radiogroup" aria-label={tr('agent-sub-agents.startsAs')}>{starts.map(s=><button type="button" role="radio" aria-checked={startsAs===s.key} key={s.key} className="sa-start" onClick={()=>setStartsAs(s.key)}><UiIcon name={s.icon} size={16}/><b>{s.title}</b><small>{s.text}</small></button>)}</div>
   {startsAs==='specialty'&&<label className="ag-field">{tr('agent-sub-agents.specialty')}<select value={specialty} onChange={e=>setSpecialty(e.target.value)}><option value="">{tr('agent-sub-agents.chooseOne')}</option>{specialties.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
   {startsAs==='empty'&&<label className="ag-field">{tr('agent-sub-agents.itsJob')}<textarea rows={3} maxLength={1000} value={description} onChange={e=>setDescription(e.target.value)} placeholder={tr('agent-sub-agents.whatItDoesForIts')}/></label>}
   <span className="ag-field">{tr('agent-sub-agents.whatItMayDoOnly')} {parent.name??tr('agent-sub-agents.itsAgent')} {tr('agent-sub-agents.itselfMayDo')}</span>
   {offer===undefined?<p className="ag-muted" role="status">{tr('agent-sub-agents.readingWhat')} {parent.name??'it'} {tr('agent-sub-agents.mayUse')}</p>:offer===null?<p className="ag-muted" role="status">{tr('agent-sub-agents.whatItMayUseCould')}</p>:!offer.length?<p className="ag-muted">{parent.name??tr('agent-sub-agents.thisAgent')} {tr('agent-sub-agents.hasNoToolsToShare')}</p>:
    <div className="sa-tools">{offer.map(t=><label key={t.name} className="sa-tool" title={t.description}><input type="checkbox" checked={tools.includes(t.name)} onChange={()=>setTools(v=>v.includes(t.name)?v.filter(x=>x!==t.name):[...v,t.name])}/><span>{toolWords(t.name)}</span>{(t.requiresApproval||t.execClass)&&<small>{tr('agent-sub-agents.asksYouEachTime')}</small>}</label>)}</div>}
   <p className="ag-muted">{tr('agent-sub-agents.itCanNeverDoMore')} {parent.name??tr('agent-sub-agents.itsAgent')}{tr('agent-sub-agents.whatItsAgentMustAsk')}</p>
   {problem&&<p className="ag-alert" role="alert">{problem}</p>}
  </div>
 </Sheet>;
}
