import {useEffect,useState,useSyncExternalStore} from 'react';
import {TOOL_GROUPS,toolGroup,toolGroupLabel} from './agent-card';
import type {AgentCardController,PartDone,Permissions} from './agent-card';
import {requestTitle} from './ApprovalPage';
import {permissionCategories} from './hire-contract.js';
import type {Connector} from './connectors-contract.js';
import {Sheet} from './desktop-ui';
import {AgentPaths} from './AgentPaths';
import {UiIcon} from './ui-icons';
import type {UiIconName} from './ui-icons';
import { initial } from './memory-desktop';
import { tr, trn } from './i18n';

export const ACTIONS:Record<string,{label:string;icon:UiIconName}>={browser:{get label() { return tr('agent.useTheBrowser'); },icon:'globe'},network:{get label() { return tr('agent.reachTheInternet'); },icon:'wifi'},message:{get label() { return tr('agent.sendMessages'); },icon:'send'},delete:{get label() { return tr('agent.deleteThings'); },icon:'trash'},install:{get label() { return tr('agent.installSoftware'); },icon:'download'},money:{get label() { return tr('agent.spendMoney'); },icon:'coin'},settings:{get label() { return tr('agent.changeSettings'); },icon:'gear'}};
const MODES=[['off','agent.never'],['ask','agent.askMe'],['allow','agent.allow']] as const;
type Before={p?:Pick<Permissions,'memoryRead'|'memoryWrite'|'sharedMemory'|'modes'>;g?:readonly string[]};
const snapshot=(card:AgentCardController):Before=>{const s=card.getSnapshot();return {p:s.permissions&&structuredClone({memoryRead:s.permissions.memoryRead,memoryWrite:s.permissions.memoryWrite,sharedMemory:s.permissions.sharedMemory,modes:s.permissions.modes}),g:s.grants&&[...s.grants.granted]};};

/**
 * Saves a permission change at once (expected versions, kept tool limits).
 * Allowing money, installs or deleting asks once; the answer is sent as confirmRisky.
 */
export function usePermissionSave(card:AgentCardController,onDone:PartDone){
 const [asking,setAsking]=useState<{text:string;before:Before;categories:string[]}|null>(null);
 async function save(text:string,before:Before,confirmed:boolean){
  const risky=card.newlyRisky();
  if(risky.length&&!confirmed){setAsking({text,before,categories:risky});return;}
  await card.savePermissions(card.riskyAllowed());
  if(card.getSnapshot().saved==='Permissions saved.')onDone(text,()=>commit(()=>card.restorePermissions(before.p,before.g),tr('agent.changeUndone')));
 }
 function commit(edit:()=>void,text:string){
  const s=card.getSnapshot();if(s.phase==='saving'||!s.permissionDraft||!s.grants)return;
  const before=snapshot(card);edit();if(!card.permissionsChanged())return;void save(text,before,false);
 }
 const ask=asking&&<Sheet title={tr('agent.letItDoThisWithout')} onClose={()=>{card.discardPermissions();setAsking(null);}} actions={<><button type="button" onClick={()=>{card.discardPermissions();setAsking(null);}}>{tr('agent.cancel')}</button><button type="button" className="primary" onClick={()=>{const a=asking;setAsking(null);void save(a.text,a.before,true);}}>{tr('agent.allow')}</button></>}>
  <p>{asking.categories.map(c=>ACTIONS[c]?.label??c).join(', ')} {tr('agent.willRunWithoutAskingYou')}</p></Sheet>;
 return {commit,ask};
}

/** MC3: what the agent may do (three choices per action) and which connection tools it may use. */
export function AgentPermissions({card,name,onDone,onOpenMcp,onOpenBrowser}:{card:AgentCardController;name?:string;onDone:PartDone;onOpenMcp?:()=>void;onOpenBrowser?:()=>void}){
 const s=useSyncExternalStore(card.subscribe,card.getSnapshot,card.getSnapshot);
 const {commit,ask}=usePermissionSave(card,onDone);
 const [servers,setServers]=useState<Connector[]|null>(null),[failed,setFailed]=useState(false),[open,setOpen]=useState<string|null>(null),[retry,setRetry]=useState(0);
 useEffect(()=>{let live=true;setFailed(false);void card.client.request({method:'GET',path:'/api/mcp/servers'} as never).then(r=>{if(!live)return;if(r.status!==200)throw Error();setServers((r.body as {servers:Connector[]}).servers);}).catch(()=>{if(live)setFailed(true);});return()=>{live=false;};},[card,retry]);
 const d=s.permissionDraft,g=s.grants,gd=s.grantDraft??[];
 if(!d||!g)return s.notice?<div className="ag-part"><p role="status">{s.notice}</p><button type="button" onClick={()=>void card.reloadPermissions()}>{tr('agent.readAgain')}</button></div>:<p className="ag-muted" role="status">{tr('agent.readingPermissions')}</p>;
 const busy=s.phase==='saving',reserved=s.agentId==='small-local-agent';
 const builtIn=g.available.filter(t=>!t.name.startsWith('mcp__'));
 return <div className="ag-part ag-perms">
  {s.notice&&<p className="ag-alert" role="alert">{s.notice} <button type="button" className="link-button" onClick={()=>void card.reloadPermissions()}>{tr('agent.loadLatest')}</button></p>}
  <AgentPaths key={s.agentId} client={card.client as never} agentId={s.agentId} name={name??s.agent?.name??''} onDone={onDone}/>
  <section aria-label={tr('agent.whatItMayDo')} className="ag-perm-col"><h3>{tr('agent.whatItMayDo')}</h3>
   {permissionCategories.map(c=><div key={c} className="ag-action"><UiIcon name={ACTIONS[c]?.icon??'tool'} size={15}/><span>{ACTIONS[c]?.label??c}</span>
    <span className="dk-segmented" role="radiogroup" aria-label={ACTIONS[c]?.label??c}>{MODES.map(([m,key])=>{const label=tr(key);return <button type="button" key={m} role="radio" aria-checked={d.modes[c]===m} aria-pressed={d.modes[c]===m} disabled={busy} onClick={()=>commit(()=>card.setMode(c,m),tr('agent.permissionToastChoice',{label:ACTIONS[c]?.label??c,choice:label}))}>{label}</button>;})}</span></div>)}
   <small className="ag-muted">{tr('agent.askMeSendsARequest')}</small>
   {!!s.permissions?.always?.length&&<div className="ag-always"><h4>{tr('agent.alwaysAllowedInYourChat')}</h4>{s.permissions.always.map(tool=><div key={tool} className="ag-action"><UiIcon name="check" size={15}/><span>{requestTitle(tool,null)}</span><button type="button" className="link-button" disabled={busy} onClick={()=>void card.askAgain(tool)}>{tr('agent.askMeAgain')}</button></div>)}</div>}
  </section>
  <section aria-label={tr('agent.connectionsAndTools')} className="ag-perm-col"><div className="ag-head-row"><h3>{tr('agent.connectionsItMayUse')}</h3>{onOpenMcp&&<button type="button" className="link-button" onClick={onOpenMcp}>{tr('agent.mcpConnections')}</button>}{onOpenBrowser&&<button type="button" className="link-button" onClick={onOpenBrowser}>{tr('agent.browserSettings')}</button>}</div>
   {failed?<p role="status">{tr('agent.connectionsCouldNotBeRead')} <button type="button" className="link-button" onClick={()=>setRetry(n=>n+1)}>{tr('agent.tryAgain')}</button></p>:!servers?<p className="ag-muted" role="status">{tr('agent.loadingConnections')}</p>:!servers.length?<p className="ag-muted">{tr('agent.noConnectionsYetAddOne')}</p>:
   servers.map(server=>{const prefix=`mcp__${server.name}__`,tools=g.available.filter(t=>t.name.startsWith(prefix)),usable=tools.filter(t=>t.allowedByServer),on=tools.filter(t=>gd.includes(t.name)),state=!on.length?0:on.length>=usable.length?1:.5;
    return <div key={server.id} className="ag-server"><div className="ag-server-head"><span className="ag-letter" aria-hidden="true">{initial(server.name)}</span>
     <button type="button" className="ag-server-name" aria-expanded={open===server.id} disabled={!tools.length} onClick={()=>setOpen(o=>o===server.id?null:server.id)}><span>{server.name}</span><small>{!usable.length?(server.enabled?tr('agent.noToolsFoundYet'):tr('agent.offTurnItOnIn')):state===1?tr('agent.allTools', { length: String(usable.length) }):state===0?'off':tr('agent.ofTools', { length: String(on.length), length2: String(usable.length) })}{server.sources?.length?tr('agent.from2', { join: String([...new Set(server.sources.map(x=>x.origin))].join(', ')) }):''}</small></button>
     <button type="button" role="switch" className="ag-switch" data-state={state===.5?'some':undefined} aria-checked={state===1?true:state===0?false:'mixed'} aria-label={tr('agent.forThisAgent', { name: String(server.name) })} disabled={busy||reserved||(!usable.length&&!on.length)} onClick={()=>commit(()=>card.setTools(tools.map(t=>t.name),state!==1),tr(state===1?'agent.serverTurnedOff':'agent.serverTurnedOn',{name:server.name}))}><i/></button></div>
     {open===server.id&&<div className="ag-chips">{tools.map(t=><label key={t.name} className="ag-chip" data-on={gd.includes(t.name)||undefined} title={t.description}><input type="checkbox" checked={gd.includes(t.name)} disabled={busy||reserved||(!t.allowedByServer&&!gd.includes(t.name))} onChange={()=>commit(()=>card.toggleTool(t.name),tr(gd.includes(t.name)?'agent.toolTurnedOff':'agent.toolTurnedOn',{name:t.name.slice(prefix.length)}))}/>{t.name.slice(prefix.length)}{t.requiresApproval&&<small>{tr('agent.asksFirst')}</small>}</label>)}</div>}
    </div>;})}
   <small className="ag-muted">{tr('agent.newOrChangedToolsStay')}</small>
  </section>
  <details className="ag-details ag-wide"><summary>{trn('agent.builtInTools', { small: <small>{tr('agent.countOfTotalOn',{on:builtIn.filter(t=>gd.includes(t.name)).length,total:builtIn.length})}</small> })}</summary>
   {TOOL_GROUPS.filter(x=>x!=='Connectors').map(group=>{const tools=builtIn.filter(t=>toolGroup(t.name)===group);if(!tools.length)return null;const on=tools.filter(t=>gd.includes(t.name)).length;
    return <div key={group} className="tool-group"><div className="tool-group-head"><span className="tool-group-name">{toolGroupLabel(group)}</span><span className="fine-print">{tr('agent.countOfTotalOn',{on,total:tools.length})}</span><button type="button" className="ghost-action" disabled={busy} onClick={()=>commit(()=>card.setTools(tools.map(t=>t.name),on<tools.length),tr(on<tools.length?'agent.groupAllOn':'agent.groupAllOff',{group}))}>{on<tools.length?tr('agent.turnAllOn'):tr('agent.turnAllOff')}</button></div>
     <div className="ag-chips">{tools.map(t=><label key={t.name} className="ag-chip" data-on={gd.includes(t.name)||undefined} title={t.description}><input type="checkbox" checked={gd.includes(t.name)} disabled={busy||(!t.allowedByServer&&!gd.includes(t.name))} onChange={()=>commit(()=>card.toggleTool(t.name),tr(gd.includes(t.name)?'agent.toolTurnedOff':'agent.toolTurnedOn',{name:t.name}))}/><code>{t.name}</code>{t.requiresApproval&&<small>{tr('agent.asksFirst')}</small>}{!t.allowedByServer&&<small>{tr('agent.offOnThisServer')}</small>}</label>)}</div></div>;})}
  </details>
  {ask}
 </div>;
}
