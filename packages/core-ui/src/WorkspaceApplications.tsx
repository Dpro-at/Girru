import {useCallback,useEffect,useRef,useState,useSyncExternalStore} from 'react';
import type {SessionClient} from './session';
import {UiIcon} from './ui-icons';
import {ContextMenu,useMenu} from './desktop-ui';
import type {MenuItem} from './desktop-ui';
import {WORKSPACE_APPS_PATH,type WorkspaceApp} from './apps-contract.js';
import { tr, trn } from './i18n';

export const builtinApps=[{id:'terminal',name:'Terminal',icon:'terminal',get summary() { return tr('workspace.commandSessionsOnThisComputer'); }},{id:'genvr',name:'GenVR',icon:'box',get summary() { return tr('workspace.virtualWorldsAndConnectedExperiences'); }},{id:'code',name:'Code',icon:'code',get summary() { return tr('workspace.theProjectEditorBesideYour'); }}] as const;
// Getters: the words are read when shown, in the chosen language.
const kinds={get builtin(){return tr('workspace.kindBuiltIn');},get mcp(){return tr('workspace.kindMcpConnection');},get api(){return tr('workspace.kindAccountConnection');},get added(){return tr('workspace.kindAddedApp');}};
const states:Record<WorkspaceApp['state'],string>={get included(){return tr('workspace.stateIncluded');},get disabled(){return tr('workspace.stateOff');},get connected(){return tr('workspace.stateConnected');},get connecting(){return tr('workspace.stateConnecting');},get disconnected(){return tr('workspace.stateDisconnected');},get attention(){return tr('workspace.stateNeedsAttention');},get not_connected(){return tr('workspace.stateAccountNotConnected');},get expired(){return tr('workspace.stateConnectAgain');}};
const icon=(app:WorkspaceApp)=>app.id==='app:seo'?'send':app.id==='app:content-planner'?'calendar':app.id==='app:trading'?'chart':app.id==='terminal'?'terminal':app.id==='trading'?'chart':app.id==='genvr'?'box':app.id==='code'?'code':(app.id==='browser'||app.id==='app:browser')?'globe':app.kind==='added'?'puzzle':'layers';
// Status dot only when it says something: green connected, amber needs you.
const dot=(app:WorkspaceApp)=>app.state==='connected'?'ready':['attention','expired','disconnected'].includes(app.state)?'warn':undefined;
type TileHandlers={open:()=>void;onAccountConnections:()=>void;onPermissions:()=>void;footer?:MenuItem|null;canOpen?:boolean;remove?:()=>void};
/** Only owners can pin app tiles; Store Browser uses the canonical footer identity. */
export function workspaceFooterItem(owner:boolean,id:string,item?:(id:string)=>MenuItem|null):MenuItem|null{
 return owner?(item?.(id==='app:seo'?'marketing':['app:browser','app:trading','app:content-planner'].includes(id)?id.slice(4):id)??null):null;
}
/** Right-click on a tile (A3): the same actions as its inspector and ⋯ menu, with the same owner-only gates. MCP connections are not apps: they live in Settings › MCP connections. */
export function tileActions(app:Pick<WorkspaceApp,'id'|'kind'|'name'>&Partial<Pick<WorkspaceApp,'runtime'|'removable'>>,{owner}:{owner:boolean;busy?:boolean},h:TileHandlers):MenuItem[]{
 if(app.kind==='mcp')return [];
 // SA6: an added app (from the Store or a folder) has no page of its own: its tools are for agents.
 if(app.kind==='added'&&(app.id==='browser'||app.id==='app:browser'))return [{label:tr('workspace.openBrowser'),icon:'globe',run:h.open,disabled:h.canOpen===false},...(owner&&h.footer?['sep' as const,h.footer]:[])];
 if(app.id==='app:seo')return [{label:tr('workspace.openMarketing'),icon:'send',run:h.open},...(owner&&h.footer?['sep' as const,h.footer]:[]),...(owner&&h.remove?['sep' as const,{label:tr('workspace.remove'),icon:'trash' as const,run:h.remove}]:[])];
 if(app.id==='app:trading'||app.id==='app:content-planner')return [{label:app.id==='app:trading'?tr('workspace.openTrading'):tr('workspace.openContentPlanner'),icon:app.id==='app:trading'?'chart':'calendar',run:h.open},...(owner&&h.footer?['sep' as const,h.footer]:[]),...(owner&&h.remove?['sep' as const,{label:tr('workspace.remove'),icon:'trash' as const,run:h.remove}]:[])];
 if(app.id==='app:agent-connect')return [{label:tr('workspace.openAgentConnect'),icon:'message',run:h.open},...(owner&&h.remove?['sep' as const,{label:tr('workspace.remove'),icon:'trash' as const,run:h.remove}]:[])];
 if(app.kind==='added')return owner&&h.remove?[{label:tr('workspace.agentPermissions'),icon:'shield',run:h.onPermissions},'sep',{label:tr('workspace.remove'),icon:'trash',run:h.remove}]:[];
 const items:MenuItem[]=[{label:tr('workspace.open', { name: String(app.name) }),icon:'open',run:h.open,disabled:h.canOpen===false}];
 if(!owner)return items;
 if(app.id==='genvr')items.push({label:tr('workspace.accountConnection'),icon:'contact',run:h.onAccountConnections});
 if(app.id==='terminal'||app.id==='genvr')items.push({label:tr('workspace.agentPermissions'),icon:'shield',run:h.onPermissions});
 if(app.id==='genvr'&&app.removable&&h.remove)items.push('sep',{label:tr('workspace.remove'),icon:'trash',run:h.remove});
 if(h.footer)items.push('sep',h.footer);
 return items;
}
const publicApp:WorkspaceApp={id:'genvr',name:'GenVR',kind:'api',version:null,get summary() { return tr('workspace.virtualWorldsAndConnectedExperiences'); },state:'included',sourceId:'genvr',permissions:[],tools:0,removable:false};
/** Code is in the server's app list; it opens only where the desktop app has the editor. */
export const codeElsewhere=()=>tr('workspace.opensInTheGirruDesktop');
const stateOf=(app:WorkspaceApp,canCode:boolean,codeMissing=false)=>app.id==='genvr'&&app.runtime==='missing'?tr('workspace.stateNotInstalled'):app.id==='trading'?tr('workspace.stateIncludedPreview'):app.id==='code'&&codeMissing?tr('workspace.stateNotInstalled'):app.id==='code'&&!canCode?tr('workspace.stateDesktopAppOnly'):app.kind==='added'?(app.origin==='private'?tr('workspace.statePrivate'):tr('workspace.stateFromTheAppStore')):states[app.state];

/** My apps (AA1): the installed apps as big icons, like a launcher. MCP connections are not listed here (Settings › MCP connections). */
export function WorkspaceApplications({client,active,query,refresh,onOpen,onCode,codeMissing=false,onBrowser,onAccountConnections,onPermissions,footerItem,onRemove}:{client:SessionClient;codeMissing?:boolean;active:boolean;query:string;refresh:number;onOpen:(id:'channels'|'terminal'|'genvr'|'trading'|'content-planner'|'security'|'marketing')=>void;onCode?:()=>void;onBrowser?:()=>void;onAccountConnections:()=>void;onPermissions:()=>void;footerItem?:(id:string)=>MenuItem|null;onRemove?:(app:WorkspaceApp)=>void}){
 const [hostState,setHostState]=useState<{id:string;enabled:boolean;ready:boolean}|null>(null),[hostBusy,setHostBusy]=useState(false),[hostMessage,setHostMessage]=useState('');
 const owner=useSyncExternalStore(client.subscribe,client.getSnapshot,client.getSnapshot).user?.role==='owner';
 const [items,setItems]=useState<WorkspaceApp[]>([]),[phase,setPhase]=useState<'loading'|'ready'|'error'>('loading'),[selected,setSelected]=useState('');
 const {menu:tileMenu,at,close}=useMenu();
 const sequence=useRef(0),list=useRef<HTMLDivElement>(null);
 const load=useCallback(async()=>{
  const seq=++sequence.current;setPhase('loading');
  try{const result=await client.request({method:'GET',path:WORKSPACE_APPS_PATH} as never);if(seq!==sequence.current)return;if(result.status!==200)throw Error('unavailable');setItems((result.body as {items:WorkspaceApp[]}).items.filter(x=>x.kind!=='mcp'));setPhase('ready');}
  catch{if(seq===sequence.current){setItems([]);setPhase('error');}}
 },[client]);
 useEffect(()=>{if(active&&owner)void load();return()=>{sequence.current++;};},[active,owner,load,refresh]);
 const rows=(owner?items:[publicApp]).filter(x=>`${x.name} ${x.summary}`.toLowerCase().includes(query.trim().toLowerCase()));
 const app=(!owner||phase==='ready')?rows.find(x=>x.id===selected):undefined;
 const hostId=app?.origin==='store'&&['app:call-center','app:trading','app:content-planner','browser','app:browser'].includes(app.id)?(app.id.replace(/^app:/,'')):null;
 const currentHost=useRef(hostId);currentHost.current=hostId;
 useEffect(()=>{let live=true;setHostState(null);setHostMessage('');if(active&&owner&&hostId)void client.request({method:'GET',path:`/api/store/apps/${hostId}/status`} as never).then(r=>{if(live&&r.status===200)setHostState({id:hostId,...r.body as {enabled:boolean;ready:boolean}});}).catch(()=>{if(live)setHostMessage(tr('workspace.appStatusCouldNotBeRead'));});return()=>{live=false;};},[active,owner,hostId,client,refresh]);
 const activateHost=async()=>{if(!hostState||hostBusy)return;const current=hostState;setHostBusy(true);setHostMessage('');try{const r=await client.request({method:'POST',path:`/api/store/apps/${current.id}/activation`,body:{enabled:!current.enabled}} as never);if(r.status!==200)throw Error('unavailable');if(currentHost.current!==current.id)return;setHostState({...current,enabled:!current.enabled});setHostMessage(tr('workspace.restartGirruToFinishChanging'));}catch{setHostMessage(tr('workspace.theAppCouldNotBeChanged'));}finally{setHostBusy(false);}};
 const open=(item:WorkspaceApp)=>{if(item.id==='app:seo'){onOpen('marketing');}else if(item.id==='app:trading'){onOpen('trading');}else if(item.id==='app:content-planner'){onOpen('content-planner');}else if(item.id==='app:agent-connect'){onOpen('channels');}else if((item.id==='browser'||item.id==='app:browser')){onBrowser?.();}else if(item.id==='code'){onCode?.();}else if(item.id==='app:waf-security'){onOpen('security');}else if(item.id==='terminal'||item.id==='trading'||item.id==='genvr')onOpen(item.id);};
 const contextFor=(e:React.MouseEvent|React.KeyboardEvent,x:WorkspaceApp)=>{const items=tileActions(x,{owner},{open:()=>open(x),onAccountConnections,onPermissions,footer:workspaceFooterItem(owner,x.id,footerItem),canOpen:(x.id==='browser'||x.id==='app:browser')?!!onBrowser:x.id!=='code'||!!onCode,remove:onRemove?()=>onRemove(x):undefined});setSelected(x.id);if(items.length)at(e,items);};
 const ordered=rows;
 const move=(e:React.KeyboardEvent<HTMLDivElement>)=>{if(!['ArrowDown','ArrowUp','ArrowLeft','ArrowRight','Home','End'].includes(e.key)||!ordered.length)return;e.preventDefault();const index=ordered.findIndex(x=>x.id===selected),step=e.key==='ArrowDown'||e.key==='ArrowRight'?1:-1,next=e.key==='Home'?0:e.key==='End'?ordered.length-1:Math.max(0,Math.min(ordered.length-1,index+step));setSelected(ordered[next].id);list.current?.querySelectorAll<HTMLButtonElement>('[role=option]')[next]?.focus();};
 const menu=(items:{label:string;run:()=>void;disabled?:boolean}[])=>items.length?<details className="st-menu apps-more"><summary className="tool" aria-label={tr('workspace.moreFor', { name: String(app?.name) })} title={tr('workspace.more')}><UiIcon name="more" size={15}/></summary><div role="menu">{items.map(x=><button key={x.label} type="button" role="menuitem" aria-label={x.label.replace(/…$/,'')} disabled={x.disabled} onClick={e=>{(e.currentTarget.closest('details') as HTMLDetailsElement|null)?.removeAttribute('open');x.run();}}>{x.label}</button>)}</div></details>:null;
 return <><div className="apps-panes" data-selected={!!app} onKeyDown={e=>{if(e.defaultPrevented)return;if(e.shiftKey&&e.key==='F10'&&selected==='trading'){e.preventDefault();e.currentTarget.querySelector<HTMLElement>('summary[aria-label="Paper setup actions"]')?.click();}}}>
 <div className="apps-list apps-launcher">
 {owner&&phase==='loading'&&<p className="apps-empty" role="status">{tr('workspace.readingApplications')}</p>}
 {owner&&phase==='error'?<div className="apps-empty" role="alert"><p>{tr('workspace.applicationsCouldNotBeLoaded')}</p><button onClick={()=>void load()}>{tr('workspace.tryAgain')}</button></div>:<div ref={list} role="listbox" aria-label={tr('workspace.applications')} aria-orientation="horizontal" onKeyDown={move}>{rows.length>0&&<div role="group" aria-label={tr('workspace.installed')} className="apps-group"><div className="apps-tiles">{rows.map(x=><button key={x.id} role="option" tabIndex={selected===x.id||!ordered.some(row=>row.id===selected)&&x===ordered[0]?0:-1} aria-selected={selected===x.id} className="apps-tile" data-app={x.id} title={tr('workspace.doubleClickToOpen')} onClick={()=>setSelected(x.id)} onDoubleClick={()=>open(x)} onContextMenu={e=>contextFor(e,x)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();setSelected(x.id);open(x);}else if(e.key==='ContextMenu'||e.shiftKey&&e.key==='F10'&&x.id!=='trading'){contextFor(e,x);}}}><span className="apps-tile-icon" aria-hidden="true"><UiIcon name={icon(x)} size={26}/>{dot(x)&&<i data-state={dot(x)}/>}</span><span className="apps-tile-name">{x.name}</span><small>{stateOf(x,!!onCode,codeMissing)}</small></button>)}</div></div>}</div>}
 {(!owner||phase==='ready')&&!rows.length&&<div className="apps-empty"><p>{query?tr('workspace.noAppMatchesYourSearch'):tr('workspace.noAppsInstalledYet')}</p></div>}
 </div>
 <aside className="apps-inspector" aria-label={tr('workspace.selectedApplication')}><button className="apps-back" onClick={()=>setSelected('')}><UiIcon name="arrow-left" size={15}/>{tr('workspace.backToApps')}</button>
 {app?<><div className="apps-inspector-head"><span className="apps-tile-icon" data-app={app.id} aria-hidden="true"><UiIcon name={icon(app)} size={22}/></span><div><h3>{app.name}</h3><p className="apps-inspector-line">{kinds[app.kind]} · {stateOf(app,!!onCode,codeMissing)}</p></div></div><p>{app.summary}</p>
 {app.kind==='added'?<><div className="apps-actions">{hostState&&<button disabled={hostBusy||!hostState.ready&&!hostState.enabled} onClick={()=>void activateHost()}>{hostState.enabled?tr('workspace.turnOff'):tr('workspace.turnOn')}</button>}{app.id==='app:seo'&&<button className="primary" onClick={()=>open(app)}><UiIcon name="chart" size={15}/>{tr('workspace.openMarketing')}</button>}{app.id==='app:trading'&&<button className="primary" onClick={()=>onOpen('trading')}>{tr('workspace.openTrading')}</button>}{app.id==='app:content-planner'&&<button className="primary" onClick={()=>onOpen('content-planner')}><UiIcon name="calendar" size={15}/>{tr('workspace.openContentPlanner')}</button>}{app.id==='app:agent-connect'&&<button className="primary" onClick={()=>onOpen('channels')}>{tr('workspace.openAgentConnect')}</button>}{app.id==='app:waf-security'&&<button className="primary" onClick={()=>open(app)}><UiIcon name="shield" size={15}/>{trn('workspace.open', { name: app.name })}</button>}{(app.id==='browser'||app.id==='app:browser')&&<button className="primary" disabled={!onBrowser} onClick={()=>onBrowser?.()}><UiIcon name="globe" size={15}/>{tr('workspace.openBrowser')}</button>}{owner&&onRemove&&<button onClick={()=>onRemove(app)}><UiIcon name="trash" size={15}/>{tr('workspace.remove')}</button>}{owner&&menu([{label:tr('workspace.agentPermissions'),run:onPermissions}])}</div><p className="fine-print">{app.origin==='private'?tr('workspace.itCanOnlyMakeIts'):tr('workspace.itsToolsAreForYour')}</p></>

 :<div className="apps-actions"><button className="primary" disabled={app.id==='code'&&!onCode} title={app.id==='code'&&!onCode?codeElsewhere():undefined} onClick={()=>open(app)}><UiIcon name={(app.id==='code'&&codeMissing||app.id==='genvr'&&app.runtime==='missing')?'download':icon(app)} size={15}/>{app.id==='genvr'&&app.runtime==='missing'?tr('workspace.getGenvr'):app.id==='code'&&codeMissing?tr('workspace.getCode'):tr('workspace.open', { name: String(app.name) })}</button>{owner&&menu([...(app.id==='genvr'?[{label:tr('workspace.accountConnection'),run:onAccountConnections}]:[]),...(app.id==='terminal'||app.id==='genvr'?[{label:tr('workspace.agentPermissions'),run:onPermissions}]:[]),...(app.id==='genvr'&&app.removable&&onRemove?[{label:tr('workspace.remove'),run:()=>onRemove(app)}]:[])])}</div>}
 {app.id==='code'&&!onCode&&<p className="fine-print">{codeElsewhere()}.</p>}
 {hostMessage&&<p role="status" className="fine-print">{hostMessage}</p>}
 {owner&&<section className="apps-may" aria-label={tr('workspace.whatItMayDo')}><h4>{tr('workspace.whatItMayDo')}</h4>{app.permissions.length?<ul>{app.permissions.map(x=><li key={x}>{x}</li>)}</ul>:<p className="fine-print">{tr('workspace.nothingListed')}</p>}<p className="fine-print">{tr('workspace.addingAnAppNeverGives')}</p></section>}
 </>:<p className="apps-empty">{tr('workspace.chooseAnAppToOpen')}</p>}
 </aside></div>
 <ContextMenu menu={tileMenu} onClose={close}/>
 </>;
}
