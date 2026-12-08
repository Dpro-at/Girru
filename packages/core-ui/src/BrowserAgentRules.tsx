import {useEffect,useState} from 'react';
import { AgentFace } from './AgentFace';
import type {SessionClient} from './session';
import {BROWSER_APP_PATH,type AgentRules} from './browser-app-contract.js';
import {PreferenceGroup,PreferenceRow} from './Preferences';
import {UiIcon} from './ui-icons';
import { tr, trn } from './i18n';

type Agent={id:string;name:string;department:string};
const DEFAULT:AgentRules={use:true,signins:'own',sites:'all',siteList:[],ask:{form:true,pay:true,post:true},afterTask:'keep'};
const KEY=/^[A-Za-z0-9_-]{1,80}$/;
/** "https://www.Notion.so/x" → "notion.so"; null when it is not a web site. */
export function siteFrom(text:string){const t=text.trim().toLowerCase();if(!t)return null;try{const u=new URL(/^https?:\/\//.test(t)?t:'https://'+t);return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(u.hostname)?u.hostname.replace(/^www\./,''):null;}catch{return null;}}
const line=(a:Agent,r:AgentRules)=>[a.department,!r.use?tr('browser.mayNotUseTheBrowser'):r.signins==='team'?(a.department?tr('browser.sharesWithDepartmentTeam', { department: a.department }):tr('browser.sharesWithItsTeam')):r.signins==='owner'?tr('browser.usesYourSignIns'):tr('browser.ownSignIns')].filter(Boolean).join(' · ');

/**
 * BROWSER-IN-01 (board BR4): Settings › Apps › Browser › Agents and work. Only Girru agents are listed; the rules
 * follow the agent whatever program it thinks with. Select an agent, its rules show beside the list. Changes save by
 * themselves and reach the agent at once. Agents can read their own rules, never change them.
 */
export function BrowserAgentRules({client,focus}:{client:SessionClient;focus?:string|null}){
 const [agents,setAgents]=useState<Agent[]|null>(null),[all,setAll]=useState<Record<string,AgentRules>>({}),[selected,setSelected]=useState<string|null>(focus??null),[note,setNote]=useState(''),[site,setSite]=useState('');
 const call=async(body:Record<string,unknown>)=>{const r=await client.request({method:'POST',path:BROWSER_APP_PATH,body} as never);if(r.status!==200)throw Error();return r.body as Record<string,unknown>;};
 useEffect(()=>{let alive=true;void (async()=>{try{const [team,rules]=await Promise.all([client.request({method:'GET',path:'/api/agents'} as never),call({action:'agent-rules'})]);if(!alive)return;const list=team.status===200&&Array.isArray((team.body as {agents?:unknown}).agents)?((team.body as {agents:{id:string;name?:string;department?:string|null;subAgentOf?:string|null}[]}).agents).filter(a=>KEY.test(a.id)&&!a.subAgentOf).map(a=>({id:a.id,name:a.name||tr('browser.agent'),department:a.department||''})):[];setAgents(list);setAll((rules.agentRules as Record<string,AgentRules>)||{});setSelected(s=>s&&list.some(a=>a.id===s)?s:list[0]?.id??null);}catch{if(alive){setAgents([]);setNote(tr('browser.agentsAndWorkOpenInDesktop'));}}})();return()=>{alive=false;};},[client]);
 useEffect(()=>{if(focus)setSelected(focus);},[focus]);
 const agent=agents?.find(a=>a.id===selected)||null;
 const rules=agent?all[agent.id]??DEFAULT:DEFAULT;
 const save=async(change:Partial<AgentRules>)=>{if(!agent)return;const next={...rules,...change,ask:{...rules.ask,...(change.ask||{})}};if(next.signins==='owner')next.sites='only';const before=all;setAll(a=>({...a,[agent.id]:next}));setNote('');try{const v=await call({action:'set-agent-rules',agentKey:agent.id,rules:next});setAll(v.agentRules as Record<string,AgentRules>);}catch{setAll(before);setNote(tr('browser.thisRuleCouldNotBeSaved'));}};
 const addSite=()=>{const s=siteFrom(site);if(!s){setNote(tr('browser.enterASiteLikeNotion'));return;}setSite('');if(!rules.siteList.includes(s))void save({siteList:[...rules.siteList,s]});};
 if(!agents)return <p className="settings-page-desc" role="status">{tr('browser.readingYourAgents')}</p>;
 if(!agents.length)return <p className="settings-page-desc">{note||tr('browser.noAgentsYetAgentsYou')}</p>;
 return <div className="browser-rules">
  <nav className="browser-rules-list" aria-label={tr('browser.agents')}>{agents.map(a=><button key={a.id} type="button" aria-current={a.id===selected||undefined} onClick={()=>{setSelected(a.id);setNote('');}}><AgentFace className="browser-rules-avatar" name={a.name} agentId={a.id} size={32}/><span><b>{a.name}</b><small>{line(a,all[a.id]??DEFAULT)}</small></span></button>)}</nav>
  {agent&&<div className="browser-rules-detail" aria-label={tr('browser.sBrowserRules', { name: String(agent.name) })}>
   <p className="settings-page-desc">{agent.department?`${agent.department} · `:''}{trn('browser.theseRulesFollowWhateverIt', { name: agent.name })}</p>
   <PreferenceGroup title={tr('browser.browser')}>
    <PreferenceRow title={tr('browser.mayUseTheBrowser', { name: String(agent.name) })} description={tr('browser.offTheAgentSBrowser')}>
     <button type="button" role="switch" className="ag-switch" aria-checked={rules.use} aria-label={tr('browser.mayUseTheBrowser', { name: String(agent.name) })} onClick={()=>void save({use:!rules.use})}/>
    </PreferenceRow>
   </PreferenceGroup>
   {rules.use&&<>
    <PreferenceGroup title={tr('browser.signIns')}>
     <div className="browser-rules-choice" role="radiogroup" aria-label={tr('browser.signIns')}>
      {([['own',tr('browser.itsOwn'),tr('browser.separateFromYouAndEvery')],['team',tr('browser.sharedWithItsTeam'),agent.department?tr('browser.departmentAgentsUseTheSame', { department: agent.department }):tr('browser.agentsOfTheSameDepartment')],['owner',tr('browser.usesYours'),tr('browser.yourAccountsYouPickThe')]] as const).map(([value,title,desc])=><button key={value} type="button" role="radio" aria-checked={rules.signins===value} onClick={()=>void save({signins:value})}><span className="browser-rules-dot" aria-hidden="true"/><span><b>{title}</b><small>{desc}</small></span></button>)}
     </div>
    </PreferenceGroup>
    <PreferenceGroup title={tr('browser.sites')}>
     <PreferenceRow title={tr('browser.mayOpen')} description={rules.signins==='owner'?tr('browser.withYourSignInsOnly'):tr('browser.publicWebSitesOnlyNever')}>
      <select aria-label={tr('browser.mayOpen')} value={rules.sites} disabled={rules.signins==='owner'} onChange={e=>void save({sites:e.target.value as AgentRules['sites']})}><option value="all">{tr('browser.allSites')}</option><option value="only">{tr('browser.onlyTheseSites')}</option></select>
     </PreferenceRow>
     {rules.sites==='only'&&<div className="browser-rules-sites">
      {rules.siteList.map(s=><span key={s} className="browser-rules-site">{s}<button type="button" className="tool" aria-label={tr('browser.remove', { s: String(s) })} title={tr('browser.remove2')} onClick={()=>void save({siteList:rules.siteList.filter(x=>x!==s)})}><UiIcon name="close" size={11}/></button></span>)}
      <form onSubmit={e=>{e.preventDefault();addSite();}}><input aria-label={tr('browser.addASite')} placeholder={tr('browser.addASiteLikeNotion')} value={site} onChange={e=>setSite(e.target.value)}/><button type="submit">{tr('browser.add')}</button></form>
     </div>}
    </PreferenceGroup>
    <PreferenceGroup title={tr('browser.askMeBefore')}>
     {([['form',tr('browser.sendingAForm')],['pay',tr('browser.payingOrBuying')],['post',tr('browser.postingOrPublishing')]] as const).map(([k,title])=><PreferenceRow key={k} title={title}>
      <button type="button" role="switch" className="ag-switch" aria-checked={rules.ask[k]} aria-label={tr('browser.askMeBefore2', { toLowerCase: String(title.toLowerCase()) })} onClick={()=>void save({ask:{...rules.ask,[k]:!rules.ask[k]}})}/>
     </PreferenceRow>)}
    </PreferenceGroup>
    <PreferenceGroup title={tr('browser.afterATask')}>
     <PreferenceRow title={tr('browser.signInsAndSiteData')} description={rules.signins==='own'?tr('browser.clearForgetsThemWhenThe'):tr('browser.keptTheyAreSharedWith')}>
      <select aria-label={tr('browser.signInsAndSiteData')} value={rules.signins==='own'?rules.afterTask:'keep'} disabled={rules.signins!=='own'} onChange={e=>void save({afterTask:e.target.value as AgentRules['afterTask']})}><option value="keep">{tr('browser.keep')}</option><option value="clear">{tr('browser.clearWhenItsTabCloses')}</option></select>
     </PreferenceRow>
    </PreferenceGroup>
   </>}
   {note&&<p className="settings-page-desc" role="status">{note}</p>}
  </div>}
 </div>;
}
