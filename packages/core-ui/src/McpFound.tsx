// MCP-ONE-01 (boards MO1, MO2a): where connections come from, and the one "Found, not added" place.
// The list is read again on every visit (Claude, Claude Desktop, Codex, Gemini, Antigravity, project
// .mcp.json files and Store apps), so there is nothing to scan by hand. Adding saves it off; every
// write goes through the owner-only /api/mcp-import routes. Secret values never reach this window.
import {useCallback,useEffect,useRef,useState,useSyncExternalStore} from 'react';
import type {KeyboardEvent as ReactKeyboardEvent,MouseEvent as ReactMouseEvent} from 'react';
import type {SessionClient} from './session';
import type {FoundList,FoundRow,FoundSource} from './mcp-import-contract.js';
import type {ConnectorSource} from './connectors-contract.js';
import {UiIcon,type UiIconName} from './ui-icons';
import {ContextMenu,IconButton,Notice,Tile,useMenu,type MenuItem} from './desktop-ui';
import {canRevealFolder,revealFolder} from './chat-actions';
import { tr, trn } from './i18n';
import {McpTile} from './McpTile';
import type {ConnectorsController} from './connectors';

const CODING=['Claude','Claude Desktop','Codex','Gemini','Antigravity'];
const iconOf=(origin:string):UiIconName=>origin==='Store app'||origin.endsWith(' plugin')?'store':origin==='Girru'?'sparkle':origin==='Project'?'folder':'code';
/** A path with ~ for the home folder, so the line stays short. */
export const shortPath=(file:string)=>file.replace(/^(\/Users\/[^/]+|\/home\/[^/]+|[A-Za-z]:\\Users\\[^\\]+)(?=[/\\])/,'~');
const dirOf=(file:string)=>file.replace(/[/\\][^/\\]*$/,'')||file;
const words=(issue:string)=>issue==='inline_secret_requires_manual_setup'?tr('mcp.foundIssueSecretInCommand'):issue==='url_credentials_require_manual_setup'?tr('mcp.foundIssueSecretInAddress'):tr('mcp.foundIssueCannotCopy');
const sourceName=(s:{origin:string;appName?:string|null})=>(s.origin==='Store app'||s.origin.endsWith(' plugin'))&&s.appName?(s.origin==='Store app'?s.appName:`${s.origin} · ${s.appName}`):s.origin;

/** Small chips that say where a connection came from (Claude, Codex, a Store app…). */
export function SourceChips({sources,max=3}:{sources:readonly {origin:string;appName?:string|null}[];max?:number}){
 const names=[...new Set(sources.map(sourceName))];
 if(!names.length)return null;
 return <span className="mcp-sources" aria-label={tr('mcp.from', { join: String(names.join(', ')) })}>{names.slice(0,max).map(n=><span key={n} className="mcp-source-chip"><Tile name={n} size={12}/>{n}</span>)}{names.length>max&&<span className="mcp-source-chip">+{names.length-max}</span>}</span>;
}

/** "Where it comes from" in a connection's inspector: each app and file, with Show in Finder. */
export function WhereItComesFrom({sources}:{sources:readonly (ConnectorSource|FoundSource)[]}){
 const reveal=canRevealFolder(),finder=typeof navigator!=='undefined'&&navigator.platform.startsWith('Win')?tr('mcp.showInExplorer'):tr('mcp.showInFinder');
 return <section className="mcp-block" aria-label={tr('mcp.whereItComesFrom')}><h4>{tr('mcp.whereItComesFrom')}</h4>
  {sources.length?<ul className="mcp-where">{sources.map(s=><li key={`${s.origin}:${s.file}:${s.key}:${s.project??''}`}>
   <UiIcon name={iconOf(s.origin)} size={14}/><span className="mcp-where-text"><strong>{sourceName(s as FoundSource)}</strong>{s.file?<small dir="ltr" title={s.file}>{shortPath(s.file)}{s.key&&s.origin!=='Girru'?` · ${s.key}`:''}</small>:<small>{tr('mcp.addedByGirru')}</small>}</span>
   {reveal&&s.file&&<IconButton icon="folder" label={finder} onClick={()=>revealFolder(dirOf(s.file))}/>}
  </li>)}</ul>:<p className="fine-print">{tr('mcp.addedHereByHand')}</p>}
  {sources.some(s=>s.file)&&<p className="fine-print">{tr('mcp.girruKeepsItsOwnCopy')}</p>}
 </section>;
}

async function rpc<T>(client:SessionClient,method:string,path:string,body?:unknown):Promise<T>{const r=await client.request({method,path,...(body===undefined?{}:{body})} as never);if(r.status!==200)throw Error((r.body as {code?:string})?.code??'unavailable');return r.body as T;}

/** The found list for the MCP place and its badge; read when the place becomes active. */
export function useFoundMcp(client:SessionClient,active:boolean){
 const [list,setList]=useState<FoundList|null>(null),[phase,setPhase]=useState<'loading'|'ready'|'error'>('loading');
 const load=useCallback(async()=>{try{setList(await rpc<FoundList>(client,'GET','/api/mcp-import/found'));setPhase('ready');}catch{setPhase('error');}},[client]);
 useEffect(()=>{if(active)void load();},[active,load]);
 return {list,phase,reload:load,fresh:list?.rows.filter(r=>r.state==='new').length??0};
}

const stateWords:Record<FoundRow['state'],string>={new:'mcp.foundStateNew',added:'mcp.foundStateAdded',manual:'mcp.foundStateManual',hidden:'mcp.foundStateHidden'};
const failure=(code:string)=>code==='name_conflict'?tr('mcp.foundFailNameConflict'):code==='preview_changed'?tr('mcp.foundFailPreviewChanged'):tr('mcp.foundFailOther');

/** MO2a · Found, not added: one list across every place, selected row's details beside it. */
const idle=()=>()=>{},none=()=>null;
export function McpFoundPlace({client,found,controller,onAdded,onOpen,onAddByHand,query=''}:{client:SessionClient;found:ReturnType<typeof useFoundMcp>;controller?:ConnectorsController;onAdded:()=>void|Promise<void>;onOpen:(id:string)=>void;onAddByHand:()=>void;query?:string}){
 const {list,phase,reload}=found;
 const [selected,setSelected]=useState(''),[showHidden,setShowHidden]=useState(false),[keys,setKeys]=useState<'save'|'leave'>('save'),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const [toast,setToast]=useState<{id:number;text:string;undo:boolean}|null>(null),undoRef=useRef<(()=>Promise<void>)|null>(null),listRef=useRef<HTMLUListElement>(null),{menu,at,close}=useMenu();
 const q=query.trim().toLowerCase();
 const rows=(list?.rows??[]).filter(r=>(showHidden||r.state!=='hidden')&&`${r.name} ${r.target??''} ${r.sources.map(sourceName).join(' ')}`.toLowerCase().includes(q))
  .sort((a,b)=>(a.state==='added'?1:0)-(b.state==='added'?1:0)||a.name.localeCompare(b.name));
 const girru=(list?.girru??[]).filter(g=>`${g.title} ${g.name}`.toLowerCase().includes(q));
 const row=rows.find(r=>r.key===selected),memory=selected.startsWith('girru:')?girru.find(g=>'girru:'+g.name===selected):undefined;
 useEffect(()=>{if(!selected&&rows[0])setSelected(rows[0].key);},[rows.length]);
 useEffect(()=>{setKeys('save');setNotice('');},[selected]);
 const add=async(r:FoundRow)=>{if(busy)return;setBusy(true);setNotice('');try{const x=await rpc<{id:string;duplicate:boolean}>(client,'POST','/api/mcp-import/found/add',{key:r.key,keepSecrets:keys==='save'});setNotice(x.duplicate?tr('mcp.alreadyInYourConnectionsThis'):tr('mcp.addedOffTurnItOn'));await reload();onAdded();}catch(e){setNotice(failure(e instanceof Error?e.message:''));}finally{setBusy(false);}};
 const cs=useSyncExternalStore(controller?.subscribe??idle,controller?.getSnapshot??none,controller?.getSnapshot??none);
 const serverOf=(r:FoundRow)=>r.serverId?cs?.servers.find(x=>x.id===r.serverId):undefined;
 // MCP-ICONS-01 (board MI): one switch. On = added and turned on at once; off = kept, off. Undo takes a new one back out.
 const turn=async(r:FoundRow,on:boolean)=>{
  if(busy||!controller)return;
  const now=serverOf(r);
  if(now){setNotice('');await (on?controller.enable(now.id):controller.disable(now.id));await reload();return;}
  if(!on)return;
  setBusy(true);setNotice('');
  try{
   const x=await rpc<{id:string;duplicate:boolean}>(client,'POST','/api/mcp-import/found/add',{key:r.key,keepSecrets:keys==='save'});
   await onAdded();await controller.load();await controller.enable(x.id);await reload();
   if(!x.duplicate){undoRef.current=async()=>{await controller.remove(x.id);await reload();};setToast({id:Date.now(),text:`${r.name} is on.`,undo:true});}
  }catch(e){setNotice(failure(e instanceof Error?e.message:''));}finally{setBusy(false);}
 };
 const Switch=({r}:{r:FoundRow})=>{const srv=serverOf(r),on=!!srv?.enabled,working=busy||cs?.busy===srv?.id&&!!srv;return <button type="button" role="switch" className="ag-switch mcp-found-switch" aria-checked={on} aria-label={`${r.name} ${on?'on':'off'}`} disabled={working||!controller} onClick={()=>void turn(r,!on)}><i/></button>;};
 const hide=async(r:FoundRow,hidden:boolean)=>{try{await rpc(client,'POST','/api/mcp-import/found/hide',{key:r.key,hidden});await reload();if(hidden){undoRef.current=async()=>{await rpc(client,'POST','/api/mcp-import/found/hide',{key:r.key,hidden:false});await reload();};setToast({id:Date.now(),text:`${r.name} is hidden.`,undo:true});}}catch{setNotice(tr('mcp.thatDidNotWorkTry'));}};
 const undo=async()=>{const run=undoRef.current;undoRef.current=null;setToast(null);if(run)await run();};
 const actions=(r:FoundRow):MenuItem[]=>[...(r.state==='new'?[{label:controller?'Turn on':'Add (off)',icon:(controller?'power':'plus') as 'plus',run:()=>void (controller?turn(r,true):add(r)),disabled:busy}]:[]),...(r.state==='added'&&r.serverId?[{label:tr('mcp.openInConnections'),icon:'link' as const,run:()=>onOpen(r.serverId!)}]:[]),...(r.state==='manual'?[{label:tr('mcp.addByHand'),icon:'pencil' as const,run:onAddByHand}]:[]),
  ...(r.state==='hidden'?[{label:tr('mcp.showAgain'),icon:'eye' as const,run:()=>void hide(r,false)}]:r.state!=='added'?[{label:tr('mcp.donTShowAgain'),icon:'eye' as const,run:()=>void hide(r,true)}]:[])];
 const more=(e:ReactMouseEvent|ReactKeyboardEvent)=>at(e,[{label:tr('mcp.lookAgain'),icon:'refresh',run:()=>void reload()},'sep',{label:tr('mcp.showHidden'),checked:showHidden,run:()=>setShowHidden(v=>!v)}]);
 const move=(e:ReactKeyboardEvent<HTMLButtonElement>,r:FoundRow|null)=>{
  if(r&&(e.key==='ContextMenu'||e.shiftKey&&e.key==='F10')){at(e,actions(r));return;}
  if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return;e.preventDefault();const all=[...(listRef.current?.querySelectorAll<HTMLButtonElement>('.mcp-row')??[])],i=all.indexOf(e.currentTarget),next=e.key==='Home'?0:e.key==='End'?all.length-1:(i+(e.key==='ArrowDown'?1:-1)+all.length)%all.length;all[next]?.focus();all[next]?.click();
 };
 const coding=[...new Set((list?.rows??[]).flatMap(r=>r.sources.map(s=>s.origin)).filter(o=>CODING.includes(o)))];
 return <section className="mcp-desk mcp-has-detail" aria-label={tr('mcp.foundNotAdded')} onKeyDown={e=>{if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='z'&&undoRef.current){e.preventDefault();void undo();}}}>
  <header className="dk-toolbar"><div className="dk-title"><h2>{tr('mcp.foundNotAdded')}</h2><span className="dk-sub">{coding.length?tr('mcp.inYourProjectsAndStore', { join: String(coding.join(', ')) }):tr('mcp.inYourCodingAppsYour')}</span></div><span className="dk-toolbar-gap"/>
   <IconButton icon="refresh" label={tr('mcp.lookAgain')} disabled={phase==='loading'&&!list} onClick={()=>void reload()}/>
   <IconButton icon="more" label={tr('mcp.more')} onClick={more}/>
  </header>
  {notice&&<p className="mcp-status" role="status">{notice}</p>}
  <div className="mcp-panes"><div className="mcp-list-pane">
   {!list&&phase==='loading'&&<p className="dk-empty" role="status">{tr('mcp.looking')}</p>}
   {!list&&phase==='error'&&<div className="dk-empty"><p>{tr('mcp.theListCouldNotBe')}</p><button type="button" onClick={()=>void reload()}>{tr('mcp.tryAgain')}</button></div>}
   {list&&<ul className="mcp-rows" ref={listRef} aria-label={tr('mcp.connectionsFoundInOtherPlaces')}>
    {girru.map(g=><li key={g.name}><button type="button" className="mcp-row" aria-pressed={selected==='girru:'+g.name} onKeyDown={e=>move(e,null)} onClick={()=>setSelected('girru:'+g.name)}><span className="service-tile mcp-girru-tile" aria-hidden="true"><UiIcon name="brain" size={18}/></span><span className="mcp-row-text"><strong>{g.title}</strong><small>{trn('mcp.girruIn', { join: g.apps.join(', ') })}</small></span><small className="mcp-state" data-tone="ok"><span className="mcp-dot" aria-hidden="true"/>{tr('mcp.girruSOwn')}</small></button></li>)}
    {rows.map(r=>{const switchable=!!controller&&(r.state==='new'||r.state==='added');return <li key={r.key} className={switchable?'mcp-row-wrap':undefined}><button type="button" className="mcp-row" aria-pressed={selected===r.key} onKeyDown={e=>move(e,r)} onClick={()=>setSelected(r.key)} onContextMenu={e=>{setSelected(r.key);at(e,actions(r));}}>
     <McpTile client={client} name={r.name} icon={r.icon} color={r.color} size={32}/><span className="mcp-row-text"><strong>{r.name}</strong><SourceChips sources={r.sources}/></span>
     {!switchable&&<small className="mcp-state" data-tone={r.state==='added'?'ok':r.state==='manual'?'warn':'off'}><span className="mcp-dot" aria-hidden="true"/>{tr(stateWords[r.state])}</small>}</button>{switchable&&<Switch r={r}/>}</li>;})}
   </ul>}
   {list&&!rows.length&&!girru.length&&<div className="dk-empty"><UiIcon name="search" size={24}/><p>{q?tr('mcp.nothingFoundWithThatName'):tr('mcp.nothingNewConnectionsYouSet')}</p></div>}
  </div>
  <aside className="mcp-inspector" aria-label={tr('mcp.selectedFoundConnection')}>
   {memory?<div className="dk-insp"><div className="dk-insp-head"><span className="service-tile mcp-girru-tile" aria-hidden="true"><UiIcon name="brain" size={20}/></span><div><h3>{memory.title}</h3><p className="fine-print">{trn('mcp.girruSOwnConnection', { name: memory.name })}</p></div></div>
     <p className="mcp-purpose">{trn('mcp.girruGivesYourCodingApps', { join: memory.apps.join(', ') })}</p>
     <p className="fine-print">{tr('mcp.changeWhereItIsWritten')}</p></div>
   :row?<div className="dk-insp"><div className="dk-insp-head"><McpTile client={client} name={row.name} icon={row.icon} color={row.color} size={36}/><div className="mcp-insp-name"><h3>{row.name}</h3><p className="fine-print">{row.transport==='stdio'?tr('mcp.programOnThisComputer'):row.transport?tr('mcp.webAddress'):tr('mcp.setUpByHand')} · {stateWords[row.state].toLowerCase()}</p></div><span className="dk-insp-icons"><IconButton icon="more" label={tr('mcp.moreActionsFor', { name: String(row.name) })} onClick={e=>at(e,actions(row))}/></span></div>
     {row.target&&<dl className="mcp-facts"><div><dt>{row.transport==='stdio'?tr('mcp.command'):tr('mcp.address')}</dt><dd><code dir="ltr">{row.target}</code></dd></div>{row.secretNames.length>0&&<div><dt>{tr('mcp.secrets')}</dt><dd>{trn('mcp.valuesHidden', { join: row.secretNames.join(', ') })}</dd></div>}</dl>}
     {row.state==='manual'&&<div className="mcp-next" data-tone="warn" role="status"><p>{trn('mcp.girruCannotCopyItAdd', { words: words(row.issue??'') })}</p><button type="button" className="primary" onClick={onAddByHand}>{tr('mcp.addByHand')}</button></div>}
     {row.state==='new'&&<div className="mcp-next" data-tone="off"><p>{row.sources.length>1?tr('mcp.foundInPlacesItIs', { length: String(row.sources.length) }):controller?'Switching it on adds it to your connections and connects it. No agent gets its tools until you choose agents.':tr('mcp.addingSavesItOffNothing')}</p>
      {row.secretNames.length>0&&<fieldset className="mcp-key-choice"><legend>{tr('mcp.its')} {row.secretNames.length===1?'secret':'secrets'}</legend>
       <label className="check"><input type="radio" name="mcp-keys" checked={keys==='save'} onChange={()=>setKeys('save')}/>{tr('mcp.saveInSavedKeys')}</label>
       <label className="check"><input type="radio" name="mcp-keys" checked={keys==='leave'} onChange={()=>setKeys('leave')}/>{tr('mcp.leaveItIAddIt')}</label></fieldset>}
      {controller?<label className="ag-switch-label mcp-found-on"><Switch r={row}/>{busy?'Turning on…':'On'}</label>:<button type="button" className="primary" disabled={busy} onClick={()=>void add(row)}>{busy?tr('mcp.adding'):'Add (off)'}</button>}</div>}
     {row.state==='added'&&row.serverId&&<div className="mcp-next" data-tone="ok"><p>{tr('mcp.itIsInYourConnections')}</p>{controller&&<label className="ag-switch-label mcp-found-on"><Switch r={row}/>{serverOf(row)?.enabled?'On':'Off'}</label>}<button type="button" onClick={()=>onOpen(row.serverId!)}>{tr('mcp.openInConnections')}</button></div>}
     {row.state==='hidden'&&<div className="mcp-next" data-tone="off"><p>{tr('mcp.hiddenItStaysOutOf')}</p><button type="button" onClick={()=>void hide(row,false)}>{tr('mcp.showAgain')}</button></div>}
     <WhereItComesFrom sources={row.sources}/>
    </div>
   :<div className="dk-empty"><UiIcon name="link" size={24}/><p>{tr('mcp.selectOneToSeeWhere')}</p></div>}
  </aside></div>
  <ContextMenu menu={menu} onClose={close}/>
  <Notice toast={toast} onUndo={()=>void undo()} onDone={id=>setToast(t=>t?.id===id?null:t)}/>
 </section>;
}
