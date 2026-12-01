import {useEffect,useState} from 'react';
import type {SessionClient} from './session';
import {BROWSER_APP_PATH,type AgentRules} from './browser-app-contract.js';
import {PreferenceGroup,PreferenceRow} from './Preferences';
import {UiIcon} from './ui-icons';

type Agent={id:string;name:string;department:string};
const DEFAULT:AgentRules={use:true,signins:'own',sites:'all',siteList:[],ask:{form:true,pay:true,post:true},afterTask:'keep'};
const AVATAR=['#E7A35B','#6BC6A3','#C59BF0','#F28DB2','#9DBBFF','#E6C35C'];
const colour=(id:string)=>AVATAR[[...id].reduce((n,c)=>n+c.charCodeAt(0),0)%AVATAR.length];
const KEY=/^[A-Za-z0-9_-]{1,80}$/;
/** "https://www.Notion.so/x" → "notion.so"; null when it is not a web site. */
export function siteFrom(text:string){const t=text.trim().toLowerCase();if(!t)return null;try{const u=new URL(/^https?:\/\//.test(t)?t:'https://'+t);return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(u.hostname)?u.hostname.replace(/^www\./,''):null;}catch{return null;}}
const line=(a:Agent,r:AgentRules)=>[a.department,!r.use?'may not use the Browser':r.signins==='team'?`shares with ${a.department||'its'} team`:r.signins==='owner'?'uses your sign-ins':'own sign-ins'].filter(Boolean).join(' · ');

/**
 * BROWSER-IN-01 (board BR4): Settings › Apps › Browser › Agents and work. Only Girru agents are listed; the rules
 * follow the agent whatever program it thinks with. Select an agent, its rules show beside the list. Changes save by
 * themselves and reach the agent at once. Agents can read their own rules, never change them.
 */
export function BrowserAgentRules({client,focus}:{client:SessionClient;focus?:string|null}){
 const [agents,setAgents]=useState<Agent[]|null>(null),[all,setAll]=useState<Record<string,AgentRules>>({}),[selected,setSelected]=useState<string|null>(focus??null),[note,setNote]=useState(''),[site,setSite]=useState('');
 const call=async(body:Record<string,unknown>)=>{const r=await client.request({method:'POST',path:BROWSER_APP_PATH,body} as never);if(r.status!==200)throw Error();return r.body as Record<string,unknown>;};
 useEffect(()=>{let alive=true;void (async()=>{try{const [team,rules]=await Promise.all([client.request({method:'GET',path:'/api/agents'} as never),call({action:'agent-rules'})]);if(!alive)return;const list=team.status===200&&Array.isArray((team.body as {agents?:unknown}).agents)?((team.body as {agents:{id:string;name?:string;department?:string|null;subAgentOf?:string|null}[]}).agents).filter(a=>KEY.test(a.id)&&!a.subAgentOf).map(a=>({id:a.id,name:a.name||'Agent',department:a.department||''})):[];setAgents(list);setAll((rules.agentRules as Record<string,AgentRules>)||{});setSelected(s=>s&&list.some(a=>a.id===s)?s:list[0]?.id??null);}catch{if(alive){setAgents([]);setNote('Agents and work open in the Girru desktop app, with Browser open once.');}}})();return()=>{alive=false;};},[client]);
 useEffect(()=>{if(focus)setSelected(focus);},[focus]);
 const agent=agents?.find(a=>a.id===selected)||null;
 const rules=agent?all[agent.id]??DEFAULT:DEFAULT;
 const save=async(change:Partial<AgentRules>)=>{if(!agent)return;const next={...rules,...change,ask:{...rules.ask,...(change.ask||{})}};if(next.signins==='owner')next.sites='only';const before=all;setAll(a=>({...a,[agent.id]:next}));setNote('');try{const v=await call({action:'set-agent-rules',agentKey:agent.id,rules:next});setAll(v.agentRules as Record<string,AgentRules>);}catch{setAll(before);setNote('This rule could not be saved. Try again.');}};
 const addSite=()=>{const s=siteFrom(site);if(!s){setNote('Enter a site, like notion.so.');return;}setSite('');if(!rules.siteList.includes(s))void save({siteList:[...rules.siteList,s]});};
 if(!agents)return <p className="settings-page-desc" role="status">Reading your agents…</p>;
 if(!agents.length)return <p className="settings-page-desc">{note||'No agents yet. Agents you hire show here, each with its own Browser rules.'}</p>;
 return <div className="browser-rules">
  <nav className="browser-rules-list" aria-label="Agents">{agents.map(a=><button key={a.id} type="button" aria-current={a.id===selected||undefined} onClick={()=>{setSelected(a.id);setNote('');}}><span className="browser-rules-avatar" style={{background:colour(a.id)}} aria-hidden="true">{a.name.slice(0,1).toUpperCase()}</span><span><b>{a.name}</b><small>{line(a,all[a.id]??DEFAULT)}</small></span></button>)}</nav>
  {agent&&<div className="browser-rules-detail" aria-label={`${agent.name}’s Browser rules`}>
   <p className="settings-page-desc">{agent.department?`${agent.department} · `:''}these rules follow {agent.name}, whatever it thinks with.</p>
   <PreferenceGroup title="Browser">
    <PreferenceRow title={`${agent.name} may use the Browser`} description="Off: the agent’s Browser tool says the owner has not allowed it.">
     <button type="button" role="switch" className="ag-switch" aria-checked={rules.use} aria-label={`${agent.name} may use the Browser`} onClick={()=>void save({use:!rules.use})}/>
    </PreferenceRow>
   </PreferenceGroup>
   {rules.use&&<>
    <PreferenceGroup title="Sign-ins">
     <div className="browser-rules-choice" role="radiogroup" aria-label="Sign-ins">
      {([['own','Its own','Separate from you and every other agent.'],['team','Shared with its team',agent.department?`${agent.department} agents use the same sign-ins.`:'Agents of the same department use the same sign-ins.'],['owner','Uses yours','Your accounts. You pick the sites, one by one.']] as const).map(([value,title,desc])=><button key={value} type="button" role="radio" aria-checked={rules.signins===value} onClick={()=>void save({signins:value})}><span className="browser-rules-dot" aria-hidden="true"/><span><b>{title}</b><small>{desc}</small></span></button>)}
     </div>
    </PreferenceGroup>
    <PreferenceGroup title="Sites">
     <PreferenceRow title="May open" description={rules.signins==='owner'?'With your sign-ins, only the sites you list.':'Public web sites only, never this computer or your network.'}>
      <select aria-label="May open" value={rules.sites} disabled={rules.signins==='owner'} onChange={e=>void save({sites:e.target.value as AgentRules['sites']})}><option value="all">All sites</option><option value="only">Only these sites</option></select>
     </PreferenceRow>
     {rules.sites==='only'&&<div className="browser-rules-sites">
      {rules.siteList.map(s=><span key={s} className="browser-rules-site">{s}<button type="button" className="tool" aria-label={`Remove ${s}`} title="Remove" onClick={()=>void save({siteList:rules.siteList.filter(x=>x!==s)})}><UiIcon name="close" size={11}/></button></span>)}
      <form onSubmit={e=>{e.preventDefault();addSite();}}><input aria-label="Add a site" placeholder="Add a site, like notion.so" value={site} onChange={e=>setSite(e.target.value)}/><button type="submit">Add</button></form>
     </div>}
    </PreferenceGroup>
    <PreferenceGroup title="Ask me before">
     {([['form','Sending a form'],['pay','Paying or buying'],['post','Posting or publishing']] as const).map(([k,title])=><PreferenceRow key={k} title={title}>
      <button type="button" role="switch" className="ag-switch" aria-checked={rules.ask[k]} aria-label={`Ask me before ${title.toLowerCase()}`} onClick={()=>void save({ask:{...rules.ask,[k]:!rules.ask[k]}})}/>
     </PreferenceRow>)}
    </PreferenceGroup>
    <PreferenceGroup title="After a task">
     <PreferenceRow title="Sign-ins and site data" description={rules.signins==='own'?'Clear forgets them when the agent’s tab closes.':'Kept: they are shared with others.'}>
      <select aria-label="Sign-ins and site data" value={rules.signins==='own'?rules.afterTask:'keep'} disabled={rules.signins!=='own'} onChange={e=>void save({afterTask:e.target.value as AgentRules['afterTask']})}><option value="keep">Keep</option><option value="clear">Clear when its tab closes</option></select>
     </PreferenceRow>
    </PreferenceGroup>
   </>}
   {note&&<p className="settings-page-desc" role="status">{note}</p>}
  </div>}
 </div>;
}
