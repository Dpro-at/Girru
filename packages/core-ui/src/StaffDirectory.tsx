import type {CardTab} from './agent-card';
import { useAgentVoiceLine } from './AgentVoicePart';
import {modelDisplayName} from './model-names';
import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import type {KeyboardEvent as ReactKeyboardEvent,MouseEvent as ReactMouseEvent} from 'react';
import type {AgentsController,PublicAgent} from './agents';
import {Avatar,ContextMenu,IconButton,Notice,Popover,Sheet,useMenu} from './desktop-ui';
import type {MenuItem} from './desktop-ui';
import {UiIcon} from './ui-icons';
import type {UiIconName} from './ui-icons';
import {departmentIcon,departmentName,departmentTone,personalityColour,ROLE_CARDS,roleWord,tileStyle} from './agent-look';
import {permissionLine,useAgentFacts,useFaces,forgetFacts,retryFacts} from './agent-facts';
import {PersonalityMark} from './PersonalityLibrary';
import {useLibraryEntries,type Profile} from './personality-library';
import {OrgChart} from './OrgChart';
import {ExportAgentSheet,ImportAgentSheet,useAgentPackages} from './AgentNotes';
import {AddSubAgentSheet} from './AgentSubAgents';
import {canMoveUnder,underOf} from './org-chart';
import {CHART_PREFS_PATH,type ChartPrefs} from './chart-prefs-contract.js';
import { tr, trn } from './i18n';
import {isPhoneShell} from './phone-terminal-keys';

type Toast={id:number;text:string;undo:boolean}|null;
type View='list'|'chart';
// The chosen view and folded branches: kept while the app runs and saved per person (/api/me/agents-chart; no browser storage).
const kept:{view:View;folded:Set<string>}={view:'list',folded:new Set()};
/** List order: each sub-agent right under the agent it belongs to. */
function withHelpers(list:readonly PublicAgent[]):PublicAgent[]{
 const subs=list.filter(a=>a.subAgentOf&&list.some(b=>b.id===a.subAgentOf));const rest=list.filter(a=>!subs.includes(a));
 return rest.flatMap(a=>[a,...subs.filter(x=>x.subAgentOf===a.id)]);
}
/** A department's icon on its colour tile (sidebar, list, pickers). */
export function DepartmentTile({department,size=18}:{department?:string|null;size?:number}){
 return <span className="ag-tile" aria-hidden="true" style={{...tileStyle(departmentTone(department)),inlineSize:size,blockSize:size}}><UiIcon name={departmentIcon(department)} size={Math.round(size*.62)}/></span>;
}
/** An agent's round avatar with the small face of its personality (the same face the library draws). */
export function AgentFace({agent,face,profile,size=32}:{agent:Pick<PublicAgent,'name'>&{id?:string};face?:string|null;profile?:Profile;size?:number}){
 const colour=personalityColour(face);
 return <span className="ag-face"><Avatar agentId={agent.id} name={agent.name??'?'} size={size}/>{face!==undefined&&(profile?<span className="ag-face-mark" title={face??undefined}><PersonalityMark profile={profile} size={15}/></span>:<span className="ag-face-mark" title={face??tr('staff-directory.noPersonalityFromTheLibrary')} style={{color:colour,boxShadow:`0 0 0 1px ${colour}88`}}><UiIcon name="smile" size={10}/></span>)}</span>;
}

/**
 * AG1: the staff as a quiet list (avatar with its personality face, name and
 * job, department tile) and the selected agent on the right with what makes
 * it. Owner actions live in the ⋯ and right-click menus; Remove confirms once.
 */
export function StaffDirectory({controller,department,query='',notice,hired,onOpen,onMemory,onHire,onCompany,onChat}:{controller:AgentsController;department:string;query?:string;notice?:{id:number;text:string}|null;hired?:{id:number;agentId:string;name:string}|null;onDepartment?:(d:string)=>void;onOpen:(id:string,section?:CardTab)=>void;onMemory?:(id:string)=>void;onHire?:()=>void;onCompany?:()=>void;onChat?:(id:string)=>void}){
 const s=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot);
 // Phone phase 1: the team is read only on the phone (hiring, editing and moving stay on the computer); faces and details still show.
 const viewer=!!onHire,owner=viewer&&!isPhoneShell(),hire=owner?onHire:undefined;
 // STORE-MAP-01 P5c: Export agent… / Import agent… (⇧⌘I) only while agent packages are on.
 const packages=useAgentPackages(controller.client as never,owner),[importing,setImporting]=useState(false),[exporting,setExporting]=useState<{id:string;name:string}|null>(null);
 useEffect(()=>{if(!packages)return;const on=(e:KeyboardEvent)=>{if((e.metaKey||e.ctrlKey)&&e.shiftKey&&e.key.toLowerCase()==='i'&&!document.querySelector('dialog[open]')){e.preventDefault();setImporting(true);}};window.addEventListener('keydown',on);return()=>window.removeEventListener('keydown',on);},[packages]);
 const [role,setRole]=useState('all'),[sort,setSort]=useState('name'),[selected,setSelected]=useState<string|null>(null),[showing,setShowing]=useState(false),[removing,setRemoving]=useState<PublicAgent|null>(null),[toast,setToast]=useState<Toast>(null),[busy,setBusy]=useState(false);
 const [view,setViewState]=useState<View>(kept.view),[folded,setFolded]=useState<Set<string>>(()=>new Set(kept.folded)),[picking,setPicking]=useState(false),[addingTo,setAddingTo]=useState<PublicAgent|null>(null);
 const undo=useRef<(()=>void|Promise<void>)|null>(null);
 // The person's chart choices (Settings-free): read once, each change saved (a short pause first, so zooming is one save).
 const [saved,setSaved]=useState<Pick<ChartPrefs,'mode'|'lines'|'zoom'>|null>(null),pending=useRef<Partial<ChartPrefs>>({}),saveTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
 useEffect(()=>{const c=controller.client;if(!c||!onHire)return;let gone=false;
  void c.request({method:'GET',path:CHART_PREFS_PATH} as never).then(r=>{if(gone||r.status!==200)return;const p=(r.body as {chart:ChartPrefs}).chart;setViewState(p.view);kept.view=p.view;const f=new Set(p.folded);setFolded(f);kept.folded=f;setSaved({mode:p.mode,lines:p.lines,zoom:p.zoom});}).catch(()=>{});
  return()=>{gone=true;};},[controller.client,!!onHire]);
 function savePrefs(patch:Partial<ChartPrefs>){
  const c=controller.client;if(!c||!onHire)return;pending.current={...pending.current,...patch};
  if(saveTimer.current)clearTimeout(saveTimer.current);
  saveTimer.current=setTimeout(()=>{const body=pending.current;pending.current={};saveTimer.current=null;void c.request({method:'PUT',path:CHART_PREFS_PATH,body} as never).catch(()=>{});},500);
 }
 const setView=(v:View)=>{setViewState(v);kept.view=v;savePrefs({view:v});};
 const fold=(id:string)=>setFolded(f=>{const n=new Set(f);if(n.has(id))n.delete(id);else n.add(id);kept.folded=n;savePrefs({folded:[...n].slice(0,500)});return n;});
 const rows=useRef<HTMLDivElement>(null);const menu=useMenu(),toolsMenu=useMenu();
 useEffect(()=>{if(notice)setToast({id:notice.id,text:notice.text,undo:false});},[notice?.id]);
 // FR4b: a new hire is selected and the notice offers Undo (removes the agent again).
 useEffect(()=>{if(!hired)return;setSelected(hired.agentId);say(`${hired.name} joined the team`,async()=>{const r=await controller.remove(hired.agentId);setToast({id:Date.now(),text:r.ok?`${hired.name} was removed`:r.notice,undo:false});if(r.ok)setSelected(null);});},[hired?.id]);
 const q=query.trim().toLowerCase();
  const shown=withHelpers(s.agents.filter(a=>(department==='all'||(department==='main'?a.isPrimary:department==='none'?!a.department:a.department===department))&&(role==='all'||a.role===role)&&(!q||[a.name,a.department,roleWord(a.role),a.description].some(x=>x?.toLowerCase().includes(q)))).sort((a,b)=>Number(!!b.isPrimary)-Number(!!a.isPrimary)||(sort==='department'?(a.department??'~').localeCompare(b.department??'~'):sort==='role'?roleWord(a.role).localeCompare(roleWord(b.role)):0)||(a.name??'').localeCompare(b.name??'')));
 const faces=useFaces(controller.client,shown.map(a=>a.id),viewer&&!!controller.client),library=useLibraryEntries(controller.client,viewer);
 const agent=shown.find(a=>a.id===selected);
 const say=(text:string,run?:()=>void|Promise<void>)=>{undo.current=run??null;setToast({id:Date.now(),text,undo:!!run});};
 const runUndo=()=>{const u=undo.current;undo.current=null;setToast(null);if(u)void u();};
 /** OC2: change who an agent reports to, with Undo (the notice and ⌘Z). */
 async function moveUnder(id:string,target:string|null){
  if(busy)return;setBusy(true);const r=await controller.setReportsTo(id,target);setBusy(false);
  if(r.ok)say(r.notice,async()=>{const back=await controller.setReportsTo(id,r.before??null);setToast({id:Date.now(),text:back.ok?tr('staff-directory.changeUndone'):back.notice,undo:false});});else say(r.notice);
 }
 /** Chart › By department: move to another department, with Undo. */
 async function moveToDepartment(id:string,department:string|null){
  if(busy)return;setBusy(true);const r=await controller.setDepartment(id,department);setBusy(false);
  if(r.ok)say(r.notice,async()=>{const back=await controller.setDepartment(id,r.before??null);setToast({id:Date.now(),text:back.ok?tr('staff-directory.changeUndone'):back.notice,undo:false});});else say(r.notice);
 }
 // ⌘Z undoes the last move while the staff page is shown (not inside a text field or sheet).
 useEffect(()=>{const on=(e:KeyboardEvent)=>{const t=e.target as HTMLElement|null;if(!(e.metaKey||e.ctrlKey)||e.shiftKey||e.key.toLowerCase()!=='z'||!undo.current||!page.current?.offsetParent)return;if(t&&(t.closest('textarea,[contenteditable="true"],dialog')||(t instanceof HTMLInputElement&&!['radio','checkbox','button'].includes(t.type))))return;e.preventDefault();runUndo();};window.addEventListener('keydown',on);return()=>window.removeEventListener('keydown',on);},[]);
 async function act(kind:'main'|'copy'|'remove',a:PublicAgent){
  if(busy)return;setBusy(true);
  const r=kind==='main'?await controller.setPrimary(a.id):kind==='copy'?await controller.duplicate(a.id):await controller.remove(a.id);
  setBusy(false);say(r.notice);
  if(r.ok&&controller.client)forgetFacts(controller.client,a.id);
  if(r.ok&&kind==='copy'&&r.id)setSelected(r.id);if(r.ok&&kind==='remove')setSelected(null);
 }
 const kids=(a:PublicAgent)=>s.agents.some(x=>x.manager===a.id);
 const items=(a:PublicAgent):MenuItem[]=>[...(owner?[{label:tr('staff-directory.open'),icon:'contact' as UiIconName,shortcut:'Enter',run:()=>onOpen(a.id)}]:[]),...(onChat?[{label:tr('staff-directory.chat'),icon:'message' as UiIconName,run:()=>onChat(a.id)}]:[]),
  ...(owner?['sep' as const,{label:tr('staff-directory.reportsTo'),icon:'org' as UiIconName,shortcut:'⌘R',disabled:busy||a.placed==='main'||a.placed==='sub'||a.placed==='none',run:()=>{setSelected(a.id);setPicking(true);}},{label:tr('staff-directory.addSubAgent'),icon:'sub-agent' as UiIconName,disabled:a.placed==='sub'||a.placed==='none',run:()=>setAddingTo(a)}]:[]),
  ...(view==='chart'&&kids(a)?[{label:folded.has(a.id)?tr('staff-directory.showTheAgentsUnderIt'):tr('staff-directory.hideTheAgentsUnderIt'),icon:'chevron' as UiIconName,shortcut:'Space',run:()=>fold(a.id)}]:[]),
  ...(owner?['sep' as const,{label:tr('staff-directory.makeMainAgent'),icon:'sparkle' as UiIconName,disabled:!!a.isPrimary||busy,run:()=>void act('main',a)},{label:tr('staff-directory.duplicate'),icon:'copy' as UiIconName,disabled:busy,run:()=>void act('copy',a)}]:[]),
  ...(onMemory?[{label:tr('staff-directory.savedMemories'),icon:'brain' as UiIconName,run:()=>onMemory(a.id)}]:[]),
  ...(owner&&packages&&controller.client?[{label:tr('staff-directory.exportAgent'),icon:'download' as UiIconName,run:()=>setExporting({id:a.id,name:a.name??'agent'})}]:[]),
  ...(owner?['sep' as const,{label:tr('staff-directory.removeAgent'),icon:'trash' as UiIconName,danger:true,shortcut:'⌫',disabled:busy,run:()=>setRemoving(a)}]:[])];
 function select(id:string){setSelected(id);}
 // ⌘F and ⌘N work anywhere on the staff page while it is shown and no sheet is open (not only inside the list).
 const page=useRef<HTMLElement>(null);
 useEffect(()=>{const on=(e:KeyboardEvent)=>{if(!(e.metaKey||e.ctrlKey)||e.altKey||e.shiftKey||!page.current?.offsetParent||document.querySelector('dialog[open],[role="dialog"]'))return;const k=e.key.toLowerCase();
  if(k==='f'){e.preventDefault();document.getElementById('ag-staff-search')?.focus();}else if(k==='n'&&hire){e.preventDefault();hire();}
  else if(k==='r'&&hire&&selectedRef.current){e.preventDefault();setPicking(true);}};window.addEventListener('keydown',on);return()=>window.removeEventListener('keydown',on);},[onHire]);
 const selectedRef=useRef<string|null>(null);selectedRef.current=selected;
 function key(e:ReactKeyboardEvent){
  const mod=e.metaKey||e.ctrlKey;
  if(e.key==='Escape'&&!menu.menu)setSelected(null);
 }
 function rowKey(e:ReactKeyboardEvent<HTMLButtonElement>,a:PublicAgent){
  if(e.key==='Enter'&&owner){e.preventDefault();onOpen(a.id);}
  if((e.key==='F10'&&e.shiftKey)||e.key==='ContextMenu'){select(a.id);menu.at(e,items(a));}
  if((e.key==='Delete'||e.key==='Backspace')&&owner){e.preventDefault();setRemoving(a);}
 }
 function move(e:ReactKeyboardEvent){if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;e.preventDefault();const at=shown.findIndex(a=>a.id===selected),n=e.key==='Home'?0:e.key==='End'?shown.length-1:Math.max(0,Math.min(shown.length-1,at+(e.key==='ArrowDown'?1:-1)));if(shown[n]){select(shown[n].id);rows.current?.querySelectorAll<HTMLButtonElement>('[role=option]')[n]?.focus();}}
 const title=department==='all'?tr('staff-directory.allStaff'):department==='main'?tr('staff-directory.mainAgent'):departmentName(department==='none'?null:department);
 return <section ref={page} className="ag-staff" aria-label={tr('staff-directory.staffDirectory')} onKeyDown={key}>
 <div className="ag-list-pane">
  <header className="ag-toolbar"><h2>{title}</h2>
   <span className="oc-switch" role="group" aria-label={tr('staff-directory.view')}><button type="button" aria-pressed={view==='list'} title={tr('staff-directory.list')} onClick={()=>setView('list')}><UiIcon name="list" size={13}/>{tr('staff-directory.list')}</button><button type="button" aria-pressed={view==='chart'} title={tr('staff-directory.chartWhoReportsToWhom')} onClick={()=>setView('chart')}><UiIcon name="org" size={13}/>{tr('staff-directory.chart')}</button></span>
   <span className="ag-anchor" data-popover-anchor><IconButton icon="filter" label={tr('staff-directory.show')} pressed={showing||role!=='all'||sort!=='name'} onClick={()=>setShowing(v=>!v)}/>
    <Popover open={showing} onClose={()=>setShowing(false)} label={tr('staff-directory.show')}><div className="ag-show"><label>{tr('staff-directory.role')}<select aria-label={tr('staff-directory.staffRole')} value={role} onChange={e=>setRole(e.target.value)}><option value="all">{tr('staff-directory.everyRole')}</option>{ROLE_CARDS.map(r=><option key={r.key} value={r.key}>{r.label}</option>)}</select></label><label>{tr('staff-directory.sortBy')}<select aria-label={tr('staff-directory.sortStaff')} value={sort} onChange={e=>setSort(e.target.value)}><option value="name">{tr('staff-directory.name')}</option><option value="department">{tr('staff-directory.department')}</option><option value="role">{tr('staff-directory.role')}</option></select></label><button type="button" className="ghost" disabled={s.phase==='listing'} onClick={()=>{if(controller.client)forgetFacts(controller.client);void controller.list();}}><UiIcon name="refresh" size={14}/>{tr('staff-directory.readTheTeamAgain')}</button></div></Popover></span>
   {(onCompany||owner&&packages)&&<span className="ag-anchor" data-popover-anchor><IconButton icon="more" label={tr('staff-directory.moreTeamActions')} onClick={e=>toolsMenu.at(e,[...(onCompany?[{label:tr('staff-directory.planABiggerCompany'),icon:'building' as UiIconName,run:onCompany}]:[]),...(owner&&packages?[{label:tr('staff-directory.importAgent'),icon:'download' as UiIconName,shortcut:'⇧⌘I',run:()=>setImporting(true)}]:[])])}/><ContextMenu menu={toolsMenu.menu} onClose={toolsMenu.close}/></span>}
   {exporting&&controller.client&&<ExportAgentSheet client={controller.client as never} agentId={exporting.id} name={exporting.name} onClose={()=>setExporting(null)} onDone={say}/>}
   {importing&&controller.client&&<ImportAgentSheet client={controller.client as never} onClose={()=>setImporting(false)} onImported={(id,_name,note)=>{setImporting(false);void controller.list().then(()=>setSelected(id));say(note);}}/>}
   {hire&&<button type="button" className="primary ag-main-button" title={tr('staff-directory.hireAnAgentN')} onClick={hire}><UiIcon name="plus" size={14}/>{tr('staff-directory.hireAgent')}</button>}
  </header>
  {view==='chart'&&s.agents.length>0?<OrgChart agents={s.agents.filter(a=>department==='all'||department==='main'||(department==='none'?!a.department:a.department===department)||a.placed==='main')} selected={selected} query={query} owner={owner} folded={folded} onFold={fold}
    onSelect={select} onOpen={id=>{if(owner)onOpen(id);}} onMenu={(e,a)=>menu.at(e as never,items(a))} onMove={(id,target)=>void moveUnder(id,target)} onDepartment={(id,d)=>void moveToDepartment(id,d)} saved={saved} onPrefs={savePrefs}/>:
  <div className="ag-rows" ref={rows} role="listbox" aria-label={tr('staff-directory.staff')} onKeyDown={move}>
   {shown.map(a=><button type="button" key={a.id} role="option" aria-selected={selected===a.id} tabIndex={selected===a.id||!agent&&shown[0]?.id===a.id?0:-1} className="ag-row" onClick={()=>select(a.id)} onDoubleClick={()=>{if(owner)onOpen(a.id);}} onKeyDown={e=>rowKey(e,a)} onContextMenu={(e:ReactMouseEvent)=>{select(a.id);menu.at(e,items(a));}}>
    <AgentFace agent={a} face={owner?faces[a.id]:undefined} profile={owner&&faces[a.id]?library?.find(e=>e.profile.name===faces[a.id])?.profile:undefined}/>
    <span className="ag-row-text"><span className="ag-row-name">{a.subAgentOf&&<UiIcon name="sub-agent" size={12}/>}<bdi>{a.name??tr('staff-directory.nameUnavailable')}</bdi>{a.isPrimary&&<span className="ag-tag">{tr('staff-directory.mainAgent')}</span>}</span><span className="ag-row-sub">{a.isPrimary?tr('staff-directory.talksToYouFirst'):a.subAgentOf?tr('staff-directory.subAgentOf', { value: String(s.agents.find(x=>x.id===a.subAgentOf)?.name??'its agent') }):roleWord(a.role)}</span></span>
    <span className="ag-row-dept">{a.department&&<><DepartmentTile department={a.department}/>{departmentName(a.department)}</>}</span>
    {owner&&<span role="button" tabIndex={-1} className="ag-row-open" aria-label={tr('staff-directory.agentSettings',{name:a.name??''})} title={tr('staff-directory.agentSettingsTip')} onClick={e=>{e.stopPropagation();onOpen(a.id);}} onDoubleClick={e=>e.stopPropagation()}><UiIcon name="gear" size={15}/></span>}
   </button>)}
   {/* FR4d: only the Main agent so far: one sentence and one action. */}
   {s.phase==='ready'&&s.agents.length===1&&s.agents[0].isPrimary&&hire&&!q&&<div className="ag-empty ag-empty-alone"><UiIcon name="users" size={28}/><p><b>{s.agents[0].name??tr('staff-directory.yourMainAgent')} {tr('staff-directory.worksAloneSoFar')}</b><br/>{tr('staff-directory.hireAColleagueForOne')} {s.agents[0].name??tr('staff-directory.yourMainAgent')} {tr('staff-directory.handsThemTasks')}</p><button type="button" className="primary" onClick={onHire}>{tr('staff-directory.hireAgent')}</button></div>}
   {!shown.length&&<div className="ag-empty"><UiIcon name="users" size={28}/><p>{s.phase==='listing'||s.phase==='idle'?tr('staff-directory.loadingTheTeam'):s.phase==='error'?tr('staff-directory.theTeamCouldNotBe'):s.agents.length?tr('staff-directory.noOneHereMatches'):tr('staff-directory.hireYourFirstAgent')}</p>{s.phase==='error'&&<button type="button" onClick={()=>void controller.list()}>{tr('staff-directory.tryAgain')}</button>}{s.phase==='ready'&&!s.agents.length&&onHire&&<button type="button" className="primary" onClick={onHire}>{tr('staff-directory.hireAgent')}</button>}</div>}
  </div>}
 </div>
 <aside className="ag-inspector" aria-label={tr('staff-directory.selectedAgent')}>{agent?<Inspector controller={controller} agent={agent} owner={viewer} canOpen={owner} onOpen={onOpen} onChat={onChat} onMenu={e=>menu.at(e,items(agent))} onClose={()=>setSelected(null)}
   picking={picking} onPick={v=>setPicking(v)} onMove={target=>{setPicking(false);void moveUnder(agent.id,target);}}/>:<div className="ag-empty"><UiIcon name="avatar" size={28}/><p>{tr('staff-directory.selectAStaffMemberTo')}</p></div>}</aside>
 <ContextMenu menu={menu.menu} onClose={menu.close}/>
 {removing&&<Sheet title={tr('staff-directory.remove', { value: String(removing.name??'this agent') })} onClose={()=>setRemoving(null)} actions={<><button type="button" onClick={()=>setRemoving(null)}>{tr('staff-directory.cancel')}</button><button type="button" className="primary ag-danger" disabled={busy||!!removing.isPrimary&&s.agents.length>1} onClick={()=>{const a=removing;setRemoving(null);void act('remove',a);}}>{tr('staff-directory.remove2')}</button></>}>
  <p>{removing.isPrimary&&s.agents.length>1?tr('staff-directory.thisIsTheMainAgent'):tr('staff-directory.itLeavesTheTeamFor')}</p>
  {!removing.isPrimary&&<RemoveEffects agent={removing} agents={s.agents}/>}</Sheet>}
 {addingTo&&controller.client&&<AddSubAgentSheet client={controller.client} agents={controller} parent={addingTo} onClose={()=>setAddingTo(null)} onAdded={(id,text)=>{setAddingTo(null);setSelected(id);say(text,async()=>{const r=await controller.remove(id);setToast({id:Date.now(),text:r.ok?tr('staff-directory.changeUndone'):r.notice,undo:false});});}}/>}
 <Notice toast={toast} onUndo={runUndo} onDone={id=>setToast(t=>t?.id===id?null:t)}/>
 </section>;
}

/** What removing an agent does to the chart (said in the one question before it goes). */
function RemoveEffects({agent,agents}:{agent:PublicAgent;agents:readonly PublicAgent[]}){
 const people=agents.filter(a=>a.manager===agent.id&&a.placed!=='sub'),subs=agents.filter(a=>a.subAgentOf===agent.id);
 const up=agents.find(a=>a.id===agent.manager)?.name??tr('staff-directory.itsManager');
 if(!people.length&&!subs.length)return null;
 return <ul className="oc-effects">{people.length>0&&<li>{people.length===1?tr('staff-directory.nameMoves', { name: String(people[0].name??tr('staff-directory.oneAgentName')) }):tr('staff-directory.agentsMove', { length: String(people.length) })} {trn('staff-directory.upTo', { up: up })}</li>}{subs.length>0&&<li>{tr('staff-directory.itsSubAgent')}{subs.length>1?'s':''} {subs.map(x=>x.name??'helper').join(', ')} {subs.length>1?'are':'is'} {tr('staff-directory.removedWithIt')}</li>}</ul>;
}

/** OC2: the short "Reports to" picker (inspector, ⌘R). Agents under it are left out: that would be a circle. */
function ReportsToPicker({agent,agents,onMove,onClose}:{agent:PublicAgent;agents:readonly PublicAgent[];onMove:(target:string|null)=>void;onClose:()=>void}){
 const [q,setQ]=useState('');
 const below=underOf(agent.id,agents);
 const list=agents.filter(a=>a.id!==agent.id&&a.placed!=='sub'&&a.placed!=='none'&&a.id!=='small-local-agent'&&(!q.trim()||(a.name??'').toLowerCase().includes(q.trim().toLowerCase()))).slice(0,60);
 return <div className="oc-picker">
  <label className="dk-search"><UiIcon name="search" size={12}/><input autoFocus type="search" aria-label={tr('staff-directory.findAnAgent')} placeholder={tr('staff-directory.findAnAgent')} value={q} onChange={e=>setQ(e.target.value)} onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();onClose();}}}/></label>
  <div role="listbox" aria-label={tr('staff-directory.reportsTo2')}>{list.map(a=>{const off=below.has(a.id)||!canMoveUnder(agent,a,agents)&&agent.manager!==a.id;
   return <button type="button" role="option" key={a.id} aria-selected={agent.manager===a.id} disabled={off} title={below.has(a.id)?tr('staff-directory.isUnder', { value: String(a.name??'It'), value2: String(agent.name??'this agent') }):undefined} onClick={()=>onMove(a.id)}><Avatar name={a.name??'?'} size={18}/><span className="oc-pick-name"><bdi>{a.name??tr('staff-directory.agent')}</bdi></span>{agent.manager===a.id&&<UiIcon name="check" size={13}/>}{a.placed==='main'&&<small>{tr('staff-directory.mainAgent2')}</small>}</button>;})}</div>
  {agent.placed==='set'&&<button type="button" className="ghost" onClick={()=>onMove(null)}>{tr('staff-directory.letGirruPlaceIt')}</button>}
 </div>;
}

function Inspector({controller,agent,owner,canOpen=owner,onOpen,onChat,onMenu,onClose,picking,onPick,onMove}:{controller:AgentsController;agent:PublicAgent;owner:boolean;canOpen?:boolean;onClose:()=>void;onOpen:(id:string,section?:CardTab)=>void;onChat?:(id:string)=>void;onMenu:(e:ReactMouseEvent)=>void;picking:boolean;onPick:(v:boolean)=>void;onMove:(target:string|null)=>void}){
 const facts=useAgentFacts(controller.client,agent.id,owner&&!!controller.client);
 const all=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot).agents;
 const manager=all.find(a=>a.id===agent.manager),subs=all.filter(a=>a.subAgentOf===agent.id),movableHere=canOpen&&(owner&&(agent.placed==='set'||agent.placed==='auto'));
 const voiceLine=useAgentVoiceLine(controller.client,agent.id,owner);
 const rows:{icon:UiIconName;title:string;text:string;section:CardTab}[]=facts?[
  {icon:'smile',title:tr('staff-directory.personality'),text:facts.personality?`${facts.personality.name} · ${facts.personality.linked?tr('staff-directory.followsLibraryChanges'):tr('staff-directory.itsOwnCopy')}`:tr('staff-directory.itsOwnSettings'),section:'persona'},
  ...(voiceLine?[{icon:'waveform' as UiIconName,title:tr('agent-voice.voice'),text:voiceLine,section:'voice' as CardTab}]:[]),
  {icon:'layers',title:tr('staff-directory.specialties'),text:facts.specialties.map(x=>x.name).join(' · ')||tr('staff-directory.noSpecialtyYet'),section:'skills'},
  {icon:'star',title:tr('staff-directory.skills'),text:facts.inherited+facts.extra?tr('staff-directory.skillsFromSpecialtiesExtra',{inherited:facts.inherited,extra:facts.extra}):tr('staff-directory.noSkillsYet'),section:'skills'},
  {icon:'lock',title:tr('staff-directory.permissions'),text:permissionLine(facts.modes),section:'permissions'},
  {icon:'cpu',title:tr('staff-directory.answersWith'),text:agent.model?`${modelDisplayName(agent.model)}${agent.provider==='claude'?(modelDisplayName(agent.model).startsWith('Claude')?'':' · Claude'):` · ${tr('staff-directory.onThisComputer')}`}`:tr('staff-directory.theDefaultModel'),section:'profile'},
 ]:[];
 return <div className="ag-insp">
  <div className="ag-insp-head"><span className="ag-insp-back"><IconButton icon="arrow-left" label={tr('staff-directory.backToTheList')} onClick={onClose}/></span><Avatar agentId={agent.id} live name={agent.name??'?'} size={72}/><span><b><bdi>{agent.name??tr('staff-directory.agent')}</bdi></b><small>{roleWord(agent.role)} · {departmentName(agent.department)}</small></span></div>
  <div className="ag-insp-actions">{canOpen&&<button type="button" onClick={()=>onOpen(agent.id)}>{tr('staff-directory.open')}</button>}{onChat&&<button type="button" onClick={()=>onChat(agent.id)}>{tr('staff-directory.chat')}</button>}<IconButton icon="more" label={tr('staff-directory.moreForThisAgent')} onClick={onMenu}/></div>
  <p className="ag-insp-text" dir="auto">{agent.description||tr('staff-directory.noResponsibilitiesYet')}</p>
  <hr/>
  {agent.placed&&agent.placed!=='none'&&agent.placed!=='main'&&<span className="ag-anchor oc-reports" data-popover-anchor>
   <button type="button" className="ag-fact" disabled={!movableHere} title={agent.placed==='sub'?tr('staff-directory.aSubAgentStaysWith'):undefined} onClick={()=>onPick(!picking)}><UiIcon name="arrow-up" size={16}/><span><small>{agent.placed==='sub'?tr('staff-directory.subAgentOf2'):tr('staff-directory.reportsTo2')}</small><span>{manager?<><Avatar name={manager.name??'?'} size={14}/> <bdi>{manager.name??tr('staff-directory.agent')}</bdi>{agent.placed==='auto'?tr('staff-directory.placedByGirru'):''}</>:tr('staff-directory.nobodyYet')}</span></span><UiIcon name="chevron" size={12}/></button>
   <Popover open={picking&&movableHere} onClose={()=>onPick(false)} label={tr('staff-directory.reportsTo2')}><ReportsToPicker agent={agent} agents={all} onMove={onMove} onClose={()=>onPick(false)}/></Popover></span>}
  {owner&&agent.placed!=='sub'&&agent.placed!=='none'&&<button type="button" className="ag-fact" disabled={!canOpen} onClick={()=>{if(canOpen)onOpen(agent.id,'subs');}}><UiIcon name="sub-agent" size={16}/><span><small>{tr('staff-directory.subAgents')}</small><span>{subs.length?subs.map(x=>x.name??'helper').join(' · '):tr('staff-directory.noneYet')}</span></span><UiIcon name="chevron" size={12}/></button>}
  {!owner?<p className="ag-muted">{tr('staff-directory.onlyTheOwnerSeesAnd')}</p>:facts===undefined?<p className="ag-muted" role="status">{tr('staff-directory.readingWhatMakesIt')}</p>:facts===null?<p className="ag-muted" role="status">{tr('staff-directory.whatMakesItCouldNot')} <button type="button" className="link-button" onClick={()=>retryFacts(controller.client,agent.id)}>{tr('staff-directory.tryAgain')}</button></p>:
   rows.map(r=><button type="button" key={r.title} className="ag-fact" disabled={!canOpen} onClick={()=>{if(canOpen)onOpen(agent.id,r.section);}}><UiIcon name={r.icon} size={16}/><span><small>{r.title}</small><span dir="auto">{r.text}</span></span><UiIcon name="chevron" size={12}/></button>)}
  {canOpen&&<small className="ag-hint">{tr('staff-directory.doubleClickOrEnterOpens')}</small>}
 </div>;
}
