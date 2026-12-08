import {useCallback,useEffect,useRef,useState,type RefObject} from 'react';
import type {SessionClient} from './session';
import {SKILLS_PATH} from './skill-library-contract.js';
import {validAgentId} from './agent-id.js';
import {UiIcon,type UiIconName} from './ui-icons';
import {Avatar,ContextMenu,IconButton,Notice,Popover,Sheet,useMenu,type MenuItem} from './desktop-ui';
import {SkillFilesView} from './SkillFilesView';
import {publisherSources} from './PublisherSources';
import {skillLook,skillSource,skillTitle,SOURCE_ORDER} from './skill-display';
import { tr, trn } from './i18n';
type Skill={id:string;name:string;description:string;version:string;revision:number;origin:string};
type Source={id:string;name:string;description:string;origin:string;location?:string};
type Scan={id:string;status:string;visited:number;skipped:number;limited:boolean;sources:Source[]};
type File={path:string;content:string};
type Preview={name:string;hash:string;redactions:number;omitted:number;files:File[];existing:{id:string;hash:string;identical:boolean}|null};
type Agent={id:string;name:string};
export type SkillPlace='installed'|'in-use'|'catalogue'|'apps'|'found';
async function rpc<T>(client:SessionClient,method:string,path:string,body?:unknown):Promise<T>{const r=await client.request({method,path,...(body===undefined?{}:{body})} as never);if(r.status!==200)throw Error((r.body as {code?:string})?.code??'skill_unavailable');return r.body as T;}
const message=(e:unknown)=>e instanceof Error&&e.message==='preview_changed'?'The files changed on this computer. Select it again to read the latest files.':e instanceof Error&&e.message==='version_conflict'?'This skill changed elsewhere. Select it again before updating.':e instanceof Error&&e.message==='forbidden'?'Only the owner can read skill files and add skills.':e instanceof Error&&e.message==='too_many'?'An agent can have up to 50 skills. Take one back first.':'Skills could not be loaded or saved. Try again.';
/** A skill's coloured tile with its own icon. */
export function SkillTile({name,size=30,icon}:{name:string;size?:number;icon?:UiIconName}){const look=skillLook(name);return <span className="sk-tile" aria-hidden="true" style={{inlineSize:size,blockSize:size,color:look.colour,background:`color-mix(in srgb, ${look.colour} 16%, transparent)`}}><UiIcon name={icon??look.icon} size={Math.round(size*.5)}/></span>;}
/** Give a skill to an agent, or take it back, without touching the agent's other skills. */
export async function setAgentSkill(client:SessionClient,agentId:string,skillId:string,give:boolean){
 const now=await rpc<{selected:string[];revision:number}>(client,'GET',`${SKILLS_PATH}/agents/${agentId}`);
 const selected=give?[...new Set([...now.selected,skillId])]:now.selected.filter(x=>x!==skillId);if(selected.length>50)throw Error('too_many');
 if(selected.length===now.selected.length&&selected.every(x=>now.selected.includes(x)))return;
 await rpc(client,'PUT',`${SKILLS_PATH}/agents/${agentId}`,{selected,revision:now.revision});
}
/** "Where skills come from…": the publishers people can read about. Opening it adds nothing. */
export function WhereSkillsComeFrom({onClose}:{onClose:()=>void}){
 return <Sheet title={tr('skills.whereSkillsComeFrom')} onClose={onClose} actions={<button type="button" className="primary" onClick={onClose}>{tr('skills.done')}</button>}>
  <p className="sk-muted">{tr('skills.placesThatPublishSkillsReading')}</p>
  <ul className="sk-sources">{publisherSources.filter(s=>s.kind==='skill').map(s=><li key={s.id}><UiIcon name="globe" size={15}/><span><a className="publisher-link" href={s.url} target="_blank" rel="noopener noreferrer">{s.name}</a><small>{s.publisher}</small><span>{s.note}</span></span></li>)}</ul>
 </Sheet>;
}
/** Give the selected skill to agents (or take it back); each change is saved at once and can be undone. */
function GiveSheet({client,skill,agents,users,onClose,onChanged}:{client:SessionClient;skill:Skill;agents:Agent[];users:string[];onClose:()=>void;onChanged:(agentId:string,give:boolean)=>void}){
 const [busy,setBusy]=useState(''),[notice,setNotice]=useState('');
 const toggle=async(agent:Agent)=>{if(busy)return;const give=!users.includes(agent.id);setBusy(agent.id);setNotice('');try{await setAgentSkill(client,agent.id,skill.id,give);onChanged(agent.id,give);}catch(e){setNotice(message(e));}finally{setBusy('');}};
 return <Sheet title={tr('skills.giveToAnAgent', { skillTitle: String(skillTitle(skill.name)) })} onClose={onClose} actions={<button type="button" className="primary" onClick={onClose}>{tr('skills.done')}</button>}>
  <p className="sk-muted">{tr('skills.agentsUseItFromTheir')}</p>
  {notice&&<p className="sk-alert" role="alert">{notice}</p>}
  {!agents.length?<p className="sk-muted">{tr('skills.noAgentsYetMakeOne')}</p>:<ul className="sk-give">{agents.map(a=>{const has=users.includes(a.id);return <li key={a.id}><Avatar agentId={a.id} name={a.name} size={22}/><span>{a.name}</span><button type="button" aria-pressed={has} disabled={!!busy} title={has?tr('skills.takeBackFrom', { name: String(a.name) }):tr('skills.giveTo', { name: String(a.name) })} onClick={()=>void toggle(a)}>{busy===a.id?tr('skills.saving'):has?<><UiIcon name="check" size={13}/>{tr('skills.hasIt')}</>:tr('skills.give')}</button></li>;})}</ul>}
 </Sheet>;
}

/** SK1: Installed skills and the ones in use by agents — a quiet list grouped by where each came from,
 *  the selected skill on the right, its files in their own view (SK2). */
export function SkillsWorkspace({client,active=true,view='installed',query,searchRef,onOpenAgents,onPlace,onWhereFrom}:{client:SessionClient;active?:boolean;view?:'installed'|'in-use'|'discover';query?:string;searchRef?:RefObject<HTMLInputElement|null>;onOpenAgents?:()=>void;onPlace?:(place:SkillPlace)=>void;onWhereFrom?:()=>void;onDiscover?:()=>void}){
 if(view==='discover')return <SkillAppsPlace client={client} active={active} query={query} searchRef={searchRef} onPlace={onPlace}/>;
 return <InstalledSkills client={client} active={active} inUse={view==='in-use'} query={query} searchRef={searchRef} onOpenAgents={onOpenAgents} onPlace={onPlace} onWhereFrom={onWhereFrom}/>;
}
function InstalledSkills({client,active,inUse,query:outer,searchRef,onOpenAgents,onPlace,onWhereFrom}:{client:SessionClient;active:boolean;inUse:boolean;query?:string;searchRef?:RefObject<HTMLInputElement|null>;onOpenAgents?:()=>void;onPlace?:(place:SkillPlace)=>void;onWhereFrom?:()=>void}){
 const [skills,setSkills]=useState<Skill[]>([]),[phase,setPhase]=useState<'loading'|'ready'|'error'>('loading'),[usage,setUsage]=useState<Record<string,string[]>|null>(null),[agents,setAgents]=useState<Agent[]>([]),[ownQuery,setOwnQuery]=useState(''),[source,setSource]=useState(''),[onlyUsed,setOnlyUsed]=useState(false),[sort,setSort]=useState<'source'|'name'>('source'),[selected,setSelected]=useState(''),[files,setFiles]=useState<File[]|null>(null),[reading,setReading]=useState(false),[filesError,setFilesError]=useState(''),[open,setOpen]=useState(false),[give,setGive]=useState(false),[filter,setFilter]=useState(false),[where,setWhere]=useState(false),[notice,setNotice]=useState(''),[toast,setToast]=useState<{id:number;text:string;undo:boolean;agentId:string;give:boolean;skillId:string}|null>(null),[removing,setRemoving]=useState<Skill|null>(null),[removeNote,setRemoveNote]=useState(''),[removeBusy,setRemoveBusy]=useState(false);
 const ownSearch=useRef<HTMLInputElement>(null),search=searchRef??ownSearch,list=useRef<HTMLDivElement>(null),sequence=useRef(0),{menu,at,close}=useMenu();
 const query=outer??ownQuery;
 const load=useCallback(async()=>{setPhase(p=>p==='ready'?p:'loading');try{const r=await rpc<{skills:Skill[]}>(client,'GET',SKILLS_PATH);setSkills(r.skills);setPhase('ready');}catch(e){setNotice(message(e));setPhase('error');}
  // Who uses each skill and the agents' names are owner reads; without them the list still works.
  try{const u=await rpc<{usage:{skillId:string;agentIds:string[]}[]}>(client,'GET',SKILLS_PATH+'/usage');setUsage(Object.fromEntries(u.usage.map(x=>[x.skillId,x.agentIds])));}catch{setUsage(null);}
  try{const a=await rpc<{agents:{id:string;name?:string}[]}>(client,'GET','/api/agents');setAgents(a.agents.filter(x=>validAgentId(x.id)&&x.id!=='small-local-agent').map(x=>({id:x.id,name:x.name||'Unnamed agent'})));}catch{setAgents([]);}
 },[client]);
 useEffect(()=>{if(active)void load();},[active,load]);
 const names=(ids:string[]|undefined)=>(ids??[]).map(id=>agents.find(a=>a.id===id)?.name).filter((x):x is string=>!!x);
 const users=(id:string)=>usage?.[id]??[];
 const q=query.trim().toLowerCase();
 const shown=skills.filter(s=>(!inUse||users(s.id).length>0)&&(!onlyUsed||users(s.id).length>0)&&(!source||skillSource(s.origin).key===source)&&(!q||`${skillTitle(s.name)} ${s.name} ${s.description} ${skillSource(s.origin).line} ${names(users(s.id)).join(' ')}`.toLowerCase().includes(q)));
 const ordered=[...shown].sort((a,b)=>sort==='source'?SOURCE_ORDER.indexOf(skillSource(a.origin).key)-SOURCE_ORDER.indexOf(skillSource(b.origin).key)||skillTitle(a.name).localeCompare(skillTitle(b.name)):skillTitle(a.name).localeCompare(skillTitle(b.name)));
 const item=skills.find(s=>s.id===selected),present=[...new Set(skills.map(s=>skillSource(s.origin)))].filter((s,i,all)=>all.findIndex(x=>x.key===s.key)===i).sort((a,b)=>SOURCE_ORDER.indexOf(a.key)-SOURCE_ORDER.indexOf(b.key));
 const select=async(id:string)=>{const seq=++sequence.current;setSelected(id);setFiles(null);setFilesError('');setReading(true);try{const r=await rpc<{skill:Skill;files:File[]}>(client,'GET',`${SKILLS_PATH}/items/${id}`);if(seq!==sequence.current)return false;setFiles(r.files);setSkills(old=>old.map(x=>x.id===id?r.skill:x));return true;}catch(e){if(seq===sequence.current)setFilesError(e instanceof Error&&e.message==='forbidden'?'Only the owner can open its files.':'Its files could not be read.');return false;}finally{if(seq===sequence.current)setReading(false);}};
 const deselect=()=>{sequence.current++;setSelected('');setFiles(null);setOpen(false);};
 useEffect(()=>{if(selected&&!ordered.some(s=>s.id===selected))deselect();},[q,source,onlyUsed,inUse,skills.length]);
 useEffect(()=>{if(!active){setOpen(false);setGive(false);close();}},[active]);
 const changed=(skillId:string,agentId:string,given:boolean)=>setUsage(old=>{const now=old?.[skillId]??[];return {...(old??{}),[skillId]:given?[...new Set([...now,agentId])]:now.filter(x=>x!==agentId)};});
 const onChanged=(agentId:string,given:boolean)=>{if(!item)return;changed(item.id,agentId,given);const who=agents.find(a=>a.id===agentId)?.name??'the agent';setToast({id:Date.now(),text:given?`Given to ${who}.`:`Taken back from ${who}.`,undo:true,agentId,give:given,skillId:item.id});};
 const undo=async()=>{const t=toast;if(!t)return;setToast(null);try{await setAgentSkill(client,t.agentId,t.skillId,!t.give);changed(t.skillId,t.agentId,!t.give);}catch(e){setNotice(message(e));}};
 const sourcePlace=(s:Skill):SkillPlace|null=>{const k=skillSource(s.origin).key;return k==='catalogue'?'catalogue':['claude','codex','shared','project'].includes(k)?'apps':null;};
 const canGive=!!usage&&!!item;
 // Remove from Girru: the owner only, only while no agent has it, after one question (it cannot be undone). Never offered through MCP.
 const owner=typeof client.getSnapshot==='function'&&client.getSnapshot().user?.role==='owner',removable=(s:Skill)=>owner&&!!usage&&users(s.id).length===0;
 const remove=async()=>{const s=removing;if(!s||removeBusy)return;setRemoveBusy(true);setRemoveNote('');try{await rpc(client,'DELETE',`${SKILLS_PATH}/items/${s.id}`,{revision:s.revision,confirmed:true});setRemoving(null);if(selected===s.id)deselect();setSkills(old=>old.filter(x=>x.id!==s.id));setToast({id:Date.now(),text:`${skillTitle(s.name)} removed from Girru.`,undo:false,agentId:'',give:false,skillId:s.id});}
  catch(e){const code=e instanceof Error?e.message:'';setRemoveNote(code==='skill_in_use'?'An agent or a specialty uses it now. Take it back first, then remove it.':code==='version_conflict'?'It changed since you looked. Reload and check again.':'It could not be removed. Try again.');}finally{setRemoveBusy(false);}};
 const openFiles=(s:Skill)=>{if(s.id===selected&&files)setOpen(true);else void select(s.id).then(ok=>{if(ok)setOpen(true);});};
 const itemMenu=(s:Skill):MenuItem[]=>[{label:tr('skills.openItsFiles'),icon:'open',shortcut:'Enter',run:()=>openFiles(s)},{label:tr('skills.giveToAnAgent2'),icon:'user-give',shortcut:'⌘G',disabled:!usage,run:()=>{if(s.id!==selected)void select(s.id);setGive(true);}},...(onPlace&&sourcePlace(s)?[{label:tr('skills.checkItsSourceForAn'),icon:'refresh' as UiIconName,run:()=>onPlace(sourcePlace(s)!)}]:[]),...(onOpenAgents?['sep' as const,{label:tr('skills.openAgents'),icon:'users' as UiIconName,run:onOpenAgents}]:[]),...(owner?['sep' as const,{label:users(s.id).length?tr('skills.removeFromGirruAnAgent'):tr('skills.removeFromGirru'),icon:'trash' as UiIconName,disabled:!removable(s),run:()=>{setRemoveNote('');setRemoving(s);}}]:[])];
 const moreMenu:MenuItem[]=[{label:tr('skills.sortBySource'),checked:sort==='source',run:()=>setSort('source')},{label:tr('skills.sortByName'),checked:sort==='name',run:()=>setSort('name')},'sep',{label:tr('skills.reload'),icon:'refresh',run:()=>{setNotice('');void load();}},{label:tr('skills.clearFilters'),icon:'eraser',disabled:!source&&!onlyUsed&&!ownQuery,run:()=>{setSource('');setOnlyUsed(false);setOwnQuery('');}},'sep',{label:tr('skills.whereSkillsComeFrom2'),icon:'globe',run:()=>onWhereFrom?onWhereFrom():setWhere(true)}];
 const step=(by:number|'first'|'last')=>{if(!ordered.length)return;const i=ordered.findIndex(s=>s.id===selected),next=by==='first'?0:by==='last'?ordered.length-1:Math.max(0,Math.min(ordered.length-1,i<0?0:i+by));const s=ordered[next];void select(s.id);list.current?.querySelector<HTMLButtonElement>(`[data-id="${s.id}"]`)?.focus();};
 const giveSheet=give&&item&&usage?<GiveSheet client={client} skill={item} agents={agents} users={users(item.id)} onClose={()=>setGive(false)} onChanged={onChanged}/>:null;
 const notices=<Notice toast={toast} onUndo={()=>void undo()} onDone={id=>setToast(t=>t?.id===id?null:t)}/>;
 if(open&&item&&files)return <><SkillFilesView title={skillTitle(item.name)} sub={`${skillSource(item.origin).line} · version ${item.version}`} files={files} onBack={()=>{setOpen(false);queueMicrotask(()=>list.current?.querySelector<HTMLButtonElement>(`[data-id="${item.id}"]`)?.focus());}} onGive={canGive?()=>setGive(true):undefined}/>{giveSheet}{notices}</>;
 let group='';
 return <section className="sk-place" aria-label={inUse?tr('skills.skillsInUseByAgents'):tr('skills.centralSkills')} onKeyDown={e=>{if(!active)return;const mod=e.metaKey||e.ctrlKey;if(mod&&e.key.toLowerCase()==='f'){e.preventDefault();search.current?.focus();return;}if(mod&&e.key.toLowerCase()==='g'&&canGive){e.preventDefault();setGive(true);return;}if(mod&&!e.shiftKey&&e.key.toLowerCase()==='z'&&toast?.undo&&!(e.target as HTMLElement).closest('input,textarea')){e.preventDefault();void undo();return;}if(e.key==='Escape'&&selected&&!menu)deselect();}}>
  <div className="sk-main-pane">
   <header className="sk-toolbar"><h2>{inUse?tr('skills.inUseByAgents'):tr('skills.installed')}</h2>{outer===undefined&&<label className="dk-search sk-own-search"><UiIcon name="search" size={13}/><input ref={ownSearch} type="search" aria-label={tr('skills.searchSkills')} placeholder={tr('skills.searchSkills')} value={ownQuery} onChange={e=>setOwnQuery(e.target.value)}/></label>}<span className="sk-gap"/>
    <span className="sk-anchor" data-popover-anchor><IconButton icon="filter" label={tr('skills.showFromOneSourceOr')} pressed={!!source||onlyUsed} onClick={()=>setFilter(v=>!v)}/><Popover open={filter} onClose={()=>setFilter(false)} label={tr('skills.show')}><div className="sk-show"><label>{tr('skills.from')}<select value={source} onChange={e=>setSource(e.target.value)}><option value="">{tr('skills.everySource')}</option>{present.map(s=><option key={s.key} value={s.key}>{s.group}</option>)}</select></label>{!inUse&&<label className="sk-check"><input type="checkbox" checked={onlyUsed} disabled={!usage} onChange={e=>setOnlyUsed(e.target.checked)}/>{tr('skills.onlySkillsInUse')}</label>}</div></Popover></span>
    <IconButton icon="more" label={tr('skills.moreSortReloadWhereSkills')} onClick={e=>at(e,moreMenu)}/>
   </header>
   {notice&&<p className="sk-notice" role="status">{notice}</p>}
   <div ref={list} className="sk-list" role="listbox" aria-label={inUse?tr('skills.skillsInUse'):tr('skills.installedSkills')} onKeyDown={e=>{if(e.target instanceof HTMLInputElement)return;const mod=e.metaKey||e.ctrlKey;if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();step(e.key==='ArrowDown'?1:-1);}else if(e.key==='Home'||e.key==='End'){e.preventDefault();step(e.key==='Home'?'first':'last');}else if(e.key==='Enter'&&item&&!mod){e.preventDefault();openFiles(item);}else if((e.key==='ContextMenu'||e.shiftKey&&e.key==='F10')&&item){at(e,itemMenu(item));}}}>
    {phase==='loading'?<div className="sk-empty" role="status"><p>{tr('skills.loadingSkills')}</p></div>:phase==='error'?<div className="sk-empty"><p>{tr('skills.skillsCouldNotBeLoaded')}</p><button type="button" onClick={()=>{setNotice('');void load();}}>{tr('skills.loadAgain')}</button></div>:!ordered.length?<div className="sk-empty"><UiIcon name={inUse?'users':'book'} size={28}/><p>{q||source||onlyUsed?tr('skills.noSkillsMatch'):inUse?tr('skills.noAgentHasASkill'):tr('skills.noSkillsInGirruYet')}</p>{!q&&!source&&!onlyUsed&&onPlace&&(inUse?<button type="button" onClick={()=>onPlace('installed')}>{tr('skills.openInstalled')}</button>:<button type="button" onClick={()=>onPlace('apps')}>{tr('skills.lookInMyCodingApps')}</button>)}</div>
    :ordered.map(s=>{const src=skillSource(s.origin),head=sort==='source'&&src.group!==group?src.group:'';group=src.group;const who=names(users(s.id));return <div key={s.id} className="sk-row-wrap">{head&&<p className="sk-group"><UiIcon name={src.icon} size={13}/>{head}</p>}<button type="button" data-id={s.id} className="sk-row" role="option" aria-selected={selected===s.id} onClick={()=>void select(s.id)} onDoubleClick={()=>openFiles(s)} onContextMenu={e=>{if(s.id!==selected)void select(s.id);at(e,itemMenu(s));}}><SkillTile name={s.name}/><span className="sk-row-text"><span className="sk-row-name">{skillTitle(s.name)}</span><span className="sk-row-sub">{s.description||src.line}</span></span>{who.length>0&&<span className="sk-faces" aria-label={tr('skills.usedBy', { join: String(who.join(', ')) })}>{who.slice(0,3).map(n=><Avatar key={n} name={n} size={22}/>)}{who.length>3&&<span className="sk-more">+{who.length-3}</span>}</span>}</button></div>;})}
   </div>
  </div>
  <aside className="sk-inspector" aria-label={tr('skills.selectedSkill')}>{!item?<div className="sk-empty"><UiIcon name="book" size={30}/><p>{tr('skills.selectASkillToSee')}</p><small>{tr('skills.moveEnterOpensItsFiles')}</small></div>:<div className="sk-insp">
   <header className="sk-insp-head"><IconButton icon="arrow-left" label={tr('skills.backToSkills')} onClick={deselect}/><SkillTile name={item.name} size={46}/><span><b>{skillTitle(item.name)}</b><small>{trn('skills.version2', { line: skillSource(item.origin).line, version: item.version })}</small></span></header>
   {item.description&&<p className="sk-insp-text">{item.description}</p>}
   <div className="sk-insp-actions"><button type="button" className="primary sk-main" title={tr('skills.giveToAnAgentG')} disabled={!canGive} onClick={()=>setGive(true)}>{tr('skills.giveToAnAgent2')}</button><IconButton icon="open" label={tr('skills.openItsFiles')} shortcut="Enter" disabled={!files} onClick={()=>setOpen(true)}/><IconButton icon="more" label={tr('skills.moreForThisSkill')} onClick={e=>at(e,itemMenu(item))}/></div>
   <hr/>
   <div className="sk-fact"><UiIcon name="users" size={16}/><span><small>{tr('skills.usedBy2')}</small><span>{!usage?tr('skills.onlyTheOwnerCanSee'):names(users(item.id)).length?names(users(item.id)).join(', '):tr('skills.noAgentYet')}</span></span></div>
   <div className="sk-fact"><UiIcon name="file" size={16}/><span><small>{tr('skills.itsFiles')}</small><span>{reading?tr('skills.reading'):filesError?filesError:files?tr('skills.openWithEnter', { value: String(files.length>1?`Main guide and ${files.length-1} ${files.length-1===1?'note':'notes'}`:'Main guide') }):''}</span></span></div>
   {filesError&&!reading&&<button type="button" className="sk-link" onClick={()=>void select(item.id)}>{tr('skills.tryAgain')}</button>}
   <div className="sk-fact"><UiIcon name="shield" size={16}/><span><small>{tr('skills.permissions')}</small><span>{tr('skills.noneAgentsKeepTheirOwn')}</span></span></div>
   <p className="sk-hint">{tr('skills.aSkillIsWrittenGuidance')}</p>
  </div>}</aside>
  <ContextMenu menu={menu} onClose={close}/>
  {giveSheet}
  {removing&&<Sheet title={tr('skills.removeFromGirru2', { skillTitle: String(skillTitle(removing.name)) })} onClose={()=>{if(!removeBusy)setRemoving(null);}} actions={<><button type="button" disabled={removeBusy} onClick={()=>setRemoving(null)}>{tr('skills.cancel')}</button><button type="button" className="primary danger" disabled={removeBusy} onClick={()=>void remove()}>{removeBusy?tr('skills.removing'):tr('skills.remove')}</button></>}><p>{tr('skills.noAgentOrSpecialtyUses')}</p>{removeNote&&<p className="sk-warn" role="alert">{removeNote}</p>}</Sheet>}
  {where&&<WhereSkillsComeFrom onClose={()=>setWhere(false)}/>}
  {notices}
 </section>;
}

const APP_COLOUR:Record<string,string>={claude:'#D97757',codex:'#9AA4B2',shared:'#6FD3C7',project:'#9DBBFF',other:'#9AA4B2'};
/** SK3b: skill packages from coding apps on this computer. New ones say Add, changed ones say Update.
 *  Nothing in those folders changes; only Markdown files are copied into Girru. */
export function SkillAppsPlace({client,active=true,query:outer,searchRef,onPlace}:{client:SessionClient;active?:boolean;query?:string;searchRef?:RefObject<HTMLInputElement|null>;onPlace?:(place:SkillPlace)=>void}){
 const [skills,setSkills]=useState<Skill[]>([]),[scan,setScan]=useState<Scan|null>(null),[looked,setLooked]=useState<Date|null>(null),[preview,setPreview]=useState<Preview|null>(null),[selected,setSelected]=useState(''),[busy,setBusy]=useState(false),[reading,setReading]=useState(false),[notice,setNotice]=useState(''),[ownQuery,setOwnQuery]=useState(''),[open,setOpen]=useState(false),[usage,setUsage]=useState<Record<string,string[]>>({}),[source,setSource]=useState(''),[sort,setSort]=useState<'source'|'name'>('source'),[filter,setFilter]=useState(false);
 const ownSearch=useRef<HTMLInputElement>(null),search=searchRef??ownSearch,list=useRef<HTMLDivElement>(null),sequence=useRef(0),lock=useRef(false),started=useRef(false),{menu,at,close}=useMenu();
 const query=(outer??ownQuery).trim().toLowerCase();
 const reload=useCallback(async()=>{try{setSkills((await rpc<{skills:Skill[]}>(client,'GET',SKILLS_PATH)).skills);}catch{/* the chips fall back to Add */}try{const u=await rpc<{usage:{skillId:string;agentIds:string[]}[]}>(client,'GET',SKILLS_PATH+'/usage');setUsage(Object.fromEntries(u.usage.map(x=>[x.skillId,x.agentIds])));}catch{setUsage({});}},[client]);
 const look=useCallback(async()=>{if(lock.current)return;lock.current=true;setBusy(true);setNotice('');setLooked(null);sequence.current++;setPreview(null);setSelected('');try{setScan(await rpc<Scan>(client,'POST',SKILLS_PATH+'/scan',{}));}catch(e){setNotice(message(e));}finally{lock.current=false;setBusy(false);}},[client]);
 // Automatic first: opening the place looks once; "Look again" repeats it.
 useEffect(()=>{if(!active)return;void reload();if(!started.current){started.current=true;void look();}},[active,reload,look]);
 useEffect(()=>{if(!active||!scan||scan.status!=='scanning')return;let stopped=false,running=false;const timer=setInterval(()=>{if(running)return;running=true;void rpc<Scan>(client,'GET',`${SKILLS_PATH}/scans/${scan.id}`).then(r=>{if(!stopped)setScan(r);}).catch(e=>{if(!stopped)setNotice(message(e));}).finally(()=>{running=false;});},1000);return()=>{stopped=true;clearInterval(timer);};},[active,client,scan?.id,scan?.status]);
 useEffect(()=>{if(scan&&scan.status!=='scanning')setLooked(new Date());},[scan?.id,scan?.status]);
 // Old Import view parity: one source at a time, sorted by source (app) or by name.
 const byTitle=(a:Source,b:Source)=>skillTitle(a.name).localeCompare(skillTitle(b.name));
 const sources=(scan?.sources??[]).filter(s=>(!source||skillSource(s.origin).key===source)&&(!query||`${skillTitle(s.name)} ${s.name} ${s.description} ${s.location??''}`.toLowerCase().includes(query))).sort((a,b)=>sort==='source'?SOURCE_ORDER.indexOf(skillSource(a.origin).key)-SOURCE_ORDER.indexOf(skillSource(b.origin).key)||byTitle(a,b):byTitle(a,b));
 const present=(scan?.sources??[]).map(s=>skillSource(s.origin)).filter((s,i,all)=>all.findIndex(x=>x.key===s.key)===i).sort((a,b)=>SOURCE_ORDER.indexOf(a.key)-SOURCE_ORDER.indexOf(b.key));
 const item=scan?.sources.find(s=>s.id===selected),installed=(name:string)=>skills.find(s=>s.name===name);
 const state=(s:Source):'add'|'update'|'have'=>{if(s.id===selected&&preview)return !preview.existing?'add':preview.existing.identical?'have':'update';return installed(s.name)?'have':'add';};
 const select=async(id:string)=>{if(busy||!scan)return false;const seq=++sequence.current;setSelected(id);setPreview(null);setNotice('');setReading(true);try{const p=await rpc<Preview>(client,'POST',SKILLS_PATH+'/preview',{scanId:scan.id,sourceId:id});if(seq!==sequence.current)return false;setPreview(p);return true;}catch(e){if(seq===sequence.current)setNotice(message(e));return false;}finally{if(seq===sequence.current)setReading(false);}};
 const deselect=()=>{sequence.current++;setSelected('');setPreview(null);};
 useEffect(()=>{if(selected&&!sources.some(s=>s.id===selected))deselect();},[source,query]);
 // Update replaces the files only through the explicit Update button shown with its explanation (replaceHash).
 const add=async(update:boolean)=>{if(!scan||!preview||busy)return;const p=preview;setBusy(true);setNotice('');try{const r=await rpc<{skill:Skill;duplicate:boolean}>(client,'POST',SKILLS_PATH+'/import',{scanId:scan.id,sourceId:selected,hash:p.hash,...(update&&p.existing&&!p.existing.identical?{replaceHash:p.existing.hash}:{})});await reload();setPreview({...p,existing:{id:r.skill.id,hash:p.hash,identical:true}});setNotice(r.duplicate?tr('skills.alreadyInGirruNothingWas'):update?tr('skills.updatedAgentsThatHaveIt'):tr('skills.addedToGirruItStays'));}catch(e){setNotice(message(e));}finally{setBusy(false);}};
 const appOf=(s:Source)=>skillSource(s.origin),fromLine=(s:Source)=>[appOf(s).app??appOf(s).line,(s.location??'').replace(/\/?SKILL\.md$/i,'')].filter(Boolean).join(' · ');
 const step=(by:number|'first'|'last')=>{if(!sources.length||busy)return;const i=sources.findIndex(s=>s.id===selected),next=by==='first'?0:by==='last'?sources.length-1:Math.max(0,Math.min(sources.length-1,i<0?0:i+by));const s=sources[next];void select(s.id);list.current?.querySelector<HTMLButtonElement>(`[data-id="${s.id}"]`)?.focus();};
 if(open&&item&&preview)return <SkillFilesView title={skillTitle(preview.name)} sub={`${fromLine(item)} · not changed by Girru`} files={preview.files} onBack={()=>setOpen(false)}/>;
 const st=item?state(item):'add',agentsWith=preview?.existing?(usage[preview.existing.id]??[]).length:0;
 const scanning=busy&&!scan||scan?.status==='scanning';
 const status=scanning?'Looking on this computer…':scan?.status==='error'?'The look did not finish. Look again.':looked?`Looked ${Date.now()-looked.getTime()<60000?'just now':'at '+looked.toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'})}`:'';
 const rowMenu=(s:Source):MenuItem[]=>[{label:tr('skills.readItsFiles'),icon:'open',shortcut:'Enter',run:()=>{if(s.id===selected&&preview)setOpen(true);else void select(s.id).then(ok=>{if(ok)setOpen(true);});}},{label:tr('skills.lookAgain'),icon:'refresh',shortcut:'⌘R',run:()=>void look()}];
 const chip={add:'Add',update:'Update',have:'In Girru'};
 const moreMenu:MenuItem[]=[{label:tr('skills.sortBySource'),checked:sort==='source',run:()=>setSort('source')},{label:tr('skills.sortByName'),checked:sort==='name',run:()=>setSort('name')},'sep',{label:tr('skills.lookAgain'),icon:'refresh',shortcut:'⌘R',disabled:busy,run:()=>void look()},{label:tr('skills.clearFilters'),icon:'eraser',disabled:!source&&!ownQuery,run:()=>{setSource('');setOwnQuery('');}}];
 let group='';
 return <section className="sk-place" aria-label={tr('skills.skillsFromMyCodingApps')} onKeyDown={e=>{if(!active)return;const mod=e.metaKey||e.ctrlKey;if(mod&&e.key.toLowerCase()==='f'){e.preventDefault();search.current?.focus();return;}if(mod&&e.key.toLowerCase()==='r'){e.preventDefault();void look();return;}if(e.key==='Escape'&&selected&&!menu)deselect();}}>
  <div className="sk-main-pane">
   <header className="sk-toolbar"><h2>{tr('skills.fromMyCodingApps')}</h2>{status&&<span className="sk-status" role="status">{!scanning&&scan?.status!=='error'&&<UiIcon name="check" size={13}/>}{status}{scan&&scan.skipped>0?tr('skills.couldNotBeRead', { value: String(scan.skipped===1?'1 place':`${scan.skipped} places`) }):''}{scan?.limited?tr('skills.onlyPartOfThisComputer'):''}</span>}{outer===undefined&&<label className="dk-search sk-own-search"><UiIcon name="search" size={13}/><input ref={ownSearch} type="search" aria-label={tr('skills.searchSkills')} placeholder={tr('skills.searchSkills')} value={ownQuery} onChange={e=>setOwnQuery(e.target.value)}/></label>}<span className="sk-gap"/><IconButton icon="refresh" label={tr('skills.lookAgain')} shortcut="⌘R" disabled={scanning} onClick={()=>void look()}/>
    <span className="sk-anchor" data-popover-anchor><IconButton icon="filter" label={tr('skills.showFromOneApp')} pressed={!!source} onClick={()=>setFilter(v=>!v)}/><Popover open={filter} onClose={()=>setFilter(false)} label={tr('skills.show')}><div className="sk-show"><label>{tr('skills.from')}<select value={source} onChange={e=>setSource(e.target.value)}><option value="">{tr('skills.everyApp')}</option>{present.map(s=><option key={s.key} value={s.key}>{s.group}</option>)}</select></label></div></Popover></span>
    <IconButton icon="more" label={tr('skills.moreSortLookAgainClear')} onClick={e=>at(e,moreMenu)}/></header>
   {notice&&<p className="sk-notice" role="status">{notice}</p>}
   <div ref={list} className="sk-list" role="listbox" aria-label={tr('skills.skillPackagesFoundInCoding')} onKeyDown={e=>{if(e.target instanceof HTMLInputElement)return;if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();step(e.key==='ArrowDown'?1:-1);}else if(e.key==='Home'||e.key==='End'){e.preventDefault();step(e.key==='Home'?'first':'last');}else if(e.key==='Enter'&&preview){e.preventDefault();setOpen(true);}else if((e.key==='ContextMenu'||e.shiftKey&&e.key==='F10')&&item)at(e,rowMenu(item));}}>
    {!sources.length?<div className="sk-empty"><UiIcon name="code" size={28}/><p>{query||source?tr('skills.noSkillPackagesMatch'):scanning?tr('skills.lookingForSkillPackagesFrom'):scan?tr('skills.noSkillPackagesFoundIn'):tr('skills.girruLooksForSkillPackages')}</p>{!scanning&&!query&&!source&&<button type="button" onClick={()=>void look()}>{tr('skills.lookAgain')}</button>}{source&&<button type="button" onClick={()=>setSource('')}>{tr('skills.showEveryApp')}</button>}</div>
    :sources.map(s=>{const k=state(s),colour=APP_COLOUR[appOf(s).key]??APP_COLOUR.other,head=sort==='source'&&appOf(s).group!==group?appOf(s).group:'';group=appOf(s).group;return <div key={s.id} className="sk-row-wrap">{head&&<p className="sk-group"><UiIcon name={appOf(s).icon} size={13}/>{head}</p>}<button type="button" data-id={s.id} className="sk-row" role="option" aria-selected={selected===s.id} disabled={busy} onClick={()=>void select(s.id)} onContextMenu={e=>{if(s.id!==selected)void select(s.id);at(e,rowMenu(s));}}><span className="sk-tile" aria-hidden="true" style={{inlineSize:28,blockSize:28,color:colour,background:`color-mix(in srgb, ${colour} 14%, transparent)`}}><UiIcon name={appOf(s).icon} size={14}/></span><span className="sk-row-text"><span className="sk-row-name">{skillTitle(s.name)}</span><span className="sk-row-sub">{fromLine(s)}</span></span><span className="sk-chip" data-state={k}>{chip[k]}</span></button></div>;})}
   </div>
  </div>
  <aside className="sk-inspector" aria-label={tr('skills.selectedPackage')}>{!item?<div className="sk-empty"><UiIcon name="code" size={30}/><p>{tr('skills.selectAPackageToRead')}</p><small>{tr('skills.nothingInYourFoldersChanges')}</small></div>:<div className="sk-insp">
   <header className="sk-insp-head"><IconButton icon="arrow-left" label={tr('skills.backToTheList')} onClick={deselect}/><SkillTile name={item.name} size={40}/><span><b>{skillTitle(item.name)}</b><small>{fromLine(item)}</small></span></header>
   {item.description&&<p className="sk-insp-text">{item.description}</p>}
   {reading?<p className="sk-muted" role="status">{tr('skills.readingItsFiles')}</p>:!preview?<><p className="sk-muted">{tr('skills.itsFilesCouldNotBe')}</p><button type="button" className="sk-link" onClick={()=>void select(item.id)}>{tr('skills.tryAgain')}</button></>:<>
    <p className="sk-insp-text">{st==='add'?tr('skills.notInGirruYet'):st==='have'?tr('skills.theSameAsTheOne'):tr('skills.aDifferentCopyThanThe')}</p>
    {st==='update'&&<div className="sk-box">{tr('skills.updatingReplacesItsFiles')}{agentsWith?tr('skills.forTheThatItOn', { value: String(agentsWith===1?'agent':`${agentsWith} agents`), value2: String(agentsWith===1?'has':'have') }):''}{tr('skills.theOldFilesAreKept')}</div>}
    <div className="sk-insp-actions">{st==='add'&&<button type="button" className="primary sk-main" disabled={busy} onClick={()=>void add(false)}>{busy?tr('skills.adding'):tr('skills.add2')}</button>}{st==='update'&&<><button type="button" className="primary sk-main" disabled={busy} onClick={()=>void add(true)}>{busy?tr('skills.updating'):tr('skills.update')}</button><button type="button" disabled={busy} onClick={()=>{deselect();setNotice(tr('skills.keptTheCopyInGirru'));}}>{tr('skills.keepMine')}</button></>}{st==='have'&&onPlace&&<button type="button" onClick={()=>onPlace('installed')}>{tr('skills.openInInstalled')}</button>}</div>
    <button type="button" className="sk-link" onClick={()=>setOpen(true)}>{st==='update'?tr('skills.readTheNewFilesFirst'):tr('skills.readItsFiles')}</button>
    <p className="sk-hint">{tr('skills.markdownOnly')}{preview.redactions>0?` ${tr('skills.secretsHidden', { count: preview.redactions })}`:''}{preview.omitted>0?tr('skills.leftOut', { value: String(preview.omitted===1?'1 script or link was':`${preview.omitted} scripts or links were`) }):tr('skills.scriptsAndLinksAreNever')} {tr('skills.itStartsUnassignedYouGive')}</p>
   </>}
  </div>}</aside>
  <ContextMenu menu={menu} onClose={close}/>
 </section>;
}
